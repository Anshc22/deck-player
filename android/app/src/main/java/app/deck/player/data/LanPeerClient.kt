package app.deck.player.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetSocketAddress
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

data class UdpPeerBeacon(
    val peerId: String,
    val deviceName: String,
    val arch: String,
    val ips: List<String>,
    val port: Int,
    val fileCount: Int,
    val lastSeenAt: Long
)

/**
 * Compatible with Desktop Deck's `main-modules/lan-media.js` HTTP server & UDP 41973 beacons.
 */
class LanPeerClient(
    private val probeHttp: OkHttpClient = defaultProbeClient(),
    private val catalogHttp: OkHttpClient = defaultCatalogClient()
) {
    private val udpPeers = ConcurrentHashMap<String, UdpPeerBeacon>()
    private var udpJob: Job? = null
    private var udpSocket: DatagramSocket? = null

    fun startUdpListener(scope: CoroutineScope, onBeacon: (() -> Unit)? = null) {
        if (udpJob?.isActive == true) return
        udpJob = scope.launch(Dispatchers.IO) {
            try {
                val sock = DatagramSocket(null).apply {
                    reuseAddress = true
                    bind(InetSocketAddress(UDP_DISCOVERY_PORT))
                    soTimeout = 2500
                }
                udpSocket = sock
                val buf = ByteArray(4096)
                while (isActive) {
                    try {
                        val packet = DatagramPacket(buf, buf.size)
                        sock.receive(packet)
                        val raw = String(packet.data, packet.offset, packet.length, StandardCharsets.UTF_8)
                        val obj = runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: continue
                        if (obj["app"]?.jsonPrimitive?.contentOrNull != "deck-lan-v1") continue
                        val pid = obj["peerId"]?.jsonPrimitive?.contentOrNull?.take(64).orEmpty()
                        if (pid.isBlank()) continue
                        val senderIp = packet.address?.hostAddress.orEmpty()
                        val announced = (obj["ips"] as? JsonArray)
                            ?.mapNotNull { it.jsonPrimitive.contentOrNull }
                            .orEmpty()
                        val ips = (listOf(senderIp) + announced)
                            .filter { isPrivateLanHost(it) }
                            .distinct()
                            .take(8)
                        if (ips.isEmpty()) continue
                        val isNew = !udpPeers.containsKey(pid)
                        udpPeers[pid] = UdpPeerBeacon(
                            peerId = pid,
                            deviceName = obj["deviceName"]?.jsonPrimitive?.contentOrNull?.take(60) ?: "Deck PC",
                            arch = obj["arch"]?.jsonPrimitive?.contentOrNull?.take(20).orEmpty(),
                            ips = ips,
                            port = obj["port"]?.jsonPrimitive?.intOrNull ?: 0,
                            fileCount = obj["fileCount"]?.jsonPrimitive?.intOrNull ?: 0,
                            lastSeenAt = System.currentTimeMillis()
                        )
                        if (isNew) onBeacon?.invoke()
                    } catch (_: java.net.SocketTimeoutException) {
                        // Normal receive timeout; loop checks isActive
                    } catch (ce: CancellationException) {
                        throw ce
                    } catch (_: Throwable) {
                        // Ignore malformed UDP datagrams
                    }
                }
            } catch (_: Throwable) {
                // UDP port unavailable on this network/device; synced IPs still work fine
            } finally {
                runCatching { udpSocket?.close() }
                udpSocket = null
            }
        }
    }

    fun stopUdpListener() {
        udpJob?.cancel()
        udpJob = null
        runCatching { udpSocket?.close() }
        udpSocket = null
    }

    suspend fun probePeers(
        syncedPeers: List<SyncedLanPeerRecord>,
        aliases: Map<String, String>,
        accountTag: String
    ): List<OnlineLanPeer> = coroutineScope {
        val activePeers = syncedPeers
            .filter { !it.deleted && it.peerId.isNotBlank() }
            .associateBy { it.peerId }
            .values
            .toList()

        // Detect duplicate hostnames so we disambiguate with (ARM64)/(x64) just like Desktop Deck
        val nameCounts = activePeers.groupingBy { it.deviceName.trim().lowercase() }.eachCount()

        val results = activePeers.map { peer ->
            async(Dispatchers.IO) {
                probeSinglePeer(peer, aliases, accountTag, (nameCounts[peer.deviceName.trim().lowercase()] ?: 0) > 1)
            }
        }.awaitAll()

        results.sortedWith(compareByDescending<OnlineLanPeer> { it.online }.thenBy { it.displayName.lowercase() })
    }

    private suspend fun probeSinglePeer(
        peer: SyncedLanPeerRecord,
        aliases: Map<String, String>,
        accountTag: String,
        duplicateHostname: Boolean
    ): OnlineLanPeer {
        fun resolveDisplay(rawName: String, arch: String): String {
            val pidAlias = aliases[peer.peerId.lowercase()]
            if (!pidAlias.isNullOrBlank()) return pidAlias
            val nameAlias = aliases[rawName.trim().lowercase()]
            if (!nameAlias.isNullOrBlank() && !duplicateHostname) return nameAlias
            if (duplicateHostname && arch.isNotBlank()) {
                val tag = if (arch.equals("arm64", true)) "ARM64" else arch
                return "$rawName ($tag)"
            }
            return rawName.ifBlank { "Deck PC" }
        }

        val display = resolveDisplay(peer.deviceName, peer.arch)
        if (peer.token.isBlank() || peer.port <= 0) {
            return OnlineLanPeer(
                peerId = peer.peerId,
                deviceName = peer.deviceName,
                displayName = display,
                arch = peer.arch,
                online = false,
                error = "Open Deck on this PC once to sync its LAN session."
            )
        }
        if (accountTag.isNotBlank() && peer.accountTag.isNotBlank() && peer.accountTag != accountTag) {
            return OnlineLanPeer(
                peerId = peer.peerId,
                deviceName = peer.deviceName,
                displayName = display,
                arch = peer.arch,
                online = false,
                error = "Different Cloud Sync account."
            )
        }

        val now = System.currentTimeMillis()
        val udpMatch = udpPeers[peer.peerId]?.takeIf { (now - it.lastSeenAt) < 120_000L }
        val port = udpMatch?.port?.takeIf { it > 0 } ?: peer.port
        val candidateIps = LinkedHashSet<String>().apply {
            udpMatch?.ips?.filter { isPrivateLanHost(it) }?.let(::addAll)
            peer.ips.filter { isPrivateLanHost(it) }.let(::addAll)
        }.toList()

        if (candidateIps.isEmpty()) {
            return OnlineLanPeer(
                peerId = peer.peerId,
                deviceName = peer.deviceName,
                displayName = display,
                arch = peer.arch,
                online = false,
                error = "No LAN/Tailscale IP published."
            )
        }

        val winner = racePingIps(candidateIps, port, peer.token, accountTag)
            ?: return OnlineLanPeer(
                peerId = peer.peerId,
                deviceName = peer.deviceName,
                displayName = display,
                arch = peer.arch,
                online = false,
                error = "Offline or unreachable — open Deck on same Wi-Fi or Tailscale."
            )

        // Fetch catalog from winning IP
        val catReq = Request.Builder()
            .url("${winner.baseUrl}/lan/catalog")
            .addHeader("X-Deck-Token", peer.token)
            .apply { if (accountTag.isNotBlank()) addHeader("X-Deck-Account", accountTag) }
            .get()
            .build()

        return runCatching {
            catalogHttp.newCall(catReq).execute().use { resp ->
                if (!resp.isSuccessful) throw IllegalStateException("HTTP ${resp.code}")
                val text = resp.body?.string().orEmpty()
                val obj = SyncMerge.json.parseToJsonElement(text).jsonObject
                val items = parseCatalogItems(obj["items"] as? JsonArray)
                val liveName = obj["deviceName"]?.jsonPrimitive?.contentOrNull?.ifBlank { peer.deviceName } ?: peer.deviceName
                val liveArch = obj["arch"]?.jsonPrimitive?.contentOrNull?.ifBlank { peer.arch } ?: peer.arch
                OnlineLanPeer(
                    peerId = peer.peerId,
                    deviceName = liveName,
                    displayName = resolveDisplay(liveName, liveArch),
                    arch = liveArch,
                    online = true,
                    ip = winner.ip,
                    port = port,
                    baseUrl = winner.baseUrl,
                    token = peer.token,
                    accountTag = accountTag.ifBlank { peer.accountTag },
                    latencyMs = winner.latencyMs,
                    fileCount = items.size,
                    items = items
                )
            }
        }.getOrElse { e ->
            OnlineLanPeer(
                peerId = peer.peerId,
                deviceName = peer.deviceName,
                displayName = display,
                arch = peer.arch,
                online = false,
                error = "Catalog read failed: ${e.message}"
            )
        }
    }

    private data class PingHit(val ip: String, val baseUrl: String, val latencyMs: Long)

    private suspend fun racePingIps(
        ips: List<String>,
        port: Int,
        token: String,
        accountTag: String
    ): PingHit? = coroutineScope {
        val resultChannel = Channel<PingHit?>(ips.size)
        val jobs = ips.map { ip ->
            launch(Dispatchers.IO) {
                val t0 = System.currentTimeMillis()
                val base = "http://$ip:$port"
                val req = Request.Builder()
                    .url("$base/lan/ping")
                    .addHeader("X-Deck-Token", token)
                    .apply { if (accountTag.isNotBlank()) addHeader("X-Deck-Account", accountTag) }
                    .get()
                    .build()
                val hit = runCatching {
                    probeHttp.newCall(req).execute().use { resp ->
                        if (!resp.isSuccessful) return@use null
                        val body = resp.body?.string().orEmpty()
                        val ok = SyncMerge.json.parseToJsonElement(body).jsonObject["ok"]?.jsonPrimitive?.contentOrNull == "true"
                        if (ok) PingHit(ip, base, System.currentTimeMillis() - t0) else null
                    }
                }.getOrNull()
                resultChannel.trySend(hit)
            }
        }
        var winner: PingHit? = null
        repeat(ips.size) {
            val res = resultChannel.receive()
            if (res != null && winner == null) {
                winner = res
                jobs.forEach { it.cancel() }
                return@coroutineScope winner
            }
        }
        winner
    }

    private fun parseCatalogItems(arr: JsonArray?): List<LanCatalogItem> {
        if (arr == null) return emptyList()
        val out = ArrayList<LanCatalogItem>(arr.size)
        for (el in arr) {
            val obj = el as? JsonObject ?: continue
            val id = obj["id"]?.jsonPrimitive?.contentOrNull.orEmpty()
            if (id.isBlank()) continue
            val subs = (obj["subs"] as? JsonArray)?.mapNotNull { se ->
                val so = se as? JsonObject ?: return@mapNotNull null
                val name = so["name"]?.jsonPrimitive?.contentOrNull.orEmpty()
                if (name.isBlank()) return@mapNotNull null
                LanSubtitle(
                    name = name,
                    ext = so["ext"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    size = so["size"]?.jsonPrimitive?.longOrNull ?: 0L
                )
            }.orEmpty()
            out.add(
                LanCatalogItem(
                    id = id,
                    fileName = obj["fileName"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    ext = obj["ext"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    size = obj["size"]?.jsonPrimitive?.longOrNull ?: 0L,
                    mtimeMs = obj["mtimeMs"]?.jsonPrimitive?.longOrNull ?: 0L,
                    url = obj["url"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    title = obj["title"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    show = obj["show"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    season = obj["season"]?.jsonPrimitive?.intOrNull,
                    episode = obj["episode"]?.jsonPrimitive?.intOrNull,
                    epTag = obj["epTag"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    quality = obj["quality"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    subs = subs
                )
            )
        }
        return out
    }

    companion object {
        const val UDP_DISCOVERY_PORT = 41973

        private val IPV4_RE = Regex("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$")
        private val PRIVATE_DOMAIN_RE = Regex("\\.(?:local|lan|home|internal|ts\\.net)$", RegexOption.IGNORE_CASE)
        private val PRIVATE_IPV6_RE = Regex("^(?:fc|fd|fe[89ab])[0-9a-f]{2}:", RegexOption.IGNORE_CASE)

        fun isPrivateLanHost(rawHost: String?): Boolean {
            val h = rawHost?.trim()?.lowercase()?.removePrefix("[")?.removeSuffix("]").orEmpty()
            if (h.isEmpty()) return false
            if (h == "localhost" || h == "127.0.0.1" || h == "::1") return true
            if (PRIVATE_DOMAIN_RE.containsMatchIn(h)) return true
            val m = IPV4_RE.matchEntire(h)
            if (m != null) {
                val a = m.groupValues[1].toIntOrNull() ?: return false
                val b = m.groupValues[2].toIntOrNull() ?: return false
                val c = m.groupValues[3].toIntOrNull() ?: return false
                val d = m.groupValues[4].toIntOrNull() ?: return false
                if (a > 255 || b > 255 || c > 255 || d > 255) return false
                if (a == 10 || a == 127) return true
                if (a == 192 && b == 168) return true
                if (a == 172 && b in 16..31) return true
                if (a == 100 && b in 64..127) return true // Tailscale / CGNAT
                if (a == 169 && b == 254) return true
                return false
            }
            return PRIVATE_IPV6_RE.containsMatchIn(h)
        }

        fun encodeSegment(s: String): String =
            URLEncoder.encode(s, "UTF-8").replace("+", "%20")

        fun buildStreamUrl(
            baseUrl: String,
            fileId: String,
            fileName: String,
            clientName: String = "",
            clientId: String = "",
            sid: String = ""
        ): String {
            val base = "${baseUrl.trimEnd('/')}/lan/stream/${encodeSegment(fileId)}/${encodeSegment(fileName)}"
            val params = buildList {
                if (clientName.isNotBlank()) add("client=${encodeSegment(clientName)}")
                if (clientId.isNotBlank()) add("clientId=${encodeSegment(clientId)}")
                if (sid.isNotBlank()) add("sid=${encodeSegment(sid)}")
            }
            return if (params.isEmpty()) base else "$base?${params.joinToString("&")}"
        }

        fun sendStreamByeAsync(baseUrl: String, sid: String, token: String, accountTag: String) {
            if (baseUrl.isBlank() || sid.isBlank()) return
            val url = "${baseUrl.trimEnd('/')}/lan/stream-bye?sid=${encodeSegment(sid)}"
            val req = Request.Builder()
                .url(url)
                .apply {
                    if (token.isNotBlank()) addHeader("X-Deck-Token", token)
                    if (accountTag.isNotBlank()) addHeader("X-Deck-Account", accountTag)
                }
                .get()
                .build()
            runCatching {
                defaultProbeClient().newCall(req).enqueue(object : okhttp3.Callback {
                    override fun onFailure(call: okhttp3.Call, e: java.io.IOException) = Unit
                    override fun onResponse(call: okhttp3.Call, response: okhttp3.Response) { response.close() }
                })
            }
        }

        fun buildSubUrl(baseUrl: String, fileId: String, subName: String): String =
            "${baseUrl.trimEnd('/')}/lan/sub/${encodeSegment(fileId)}/${encodeSegment(subName)}"

        fun buildThumbUrl(baseUrl: String, fileId: String, token: String, accountTag: String): String {
            val q = buildString {
                append("?token=").append(encodeSegment(token))
                if (accountTag.isNotBlank()) append("&acct=").append(encodeSegment(accountTag))
            }
            return "${baseUrl.trimEnd('/')}/lan/thumb/${encodeSegment(fileId)}.jpg$q"
        }

        fun defaultProbeClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(1800, TimeUnit.MILLISECONDS)
            .readTimeout(1800, TimeUnit.MILLISECONDS)
            .build()

        fun defaultCatalogClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(3000, TimeUnit.MILLISECONDS)
            .readTimeout(6000, TimeUnit.MILLISECONDS)
            .build()
    }
}
