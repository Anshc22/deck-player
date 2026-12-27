package app.deck.player.data

import androidx.compose.runtime.Immutable
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import kotlin.random.Random

@Immutable
data class LiveChatMessage(
    val id: String,
    val author: String,
    val text: String,
    val colorHex: String = "",
    val badge: String = "",
    val timestampMs: Long = System.currentTimeMillis()
)

@Immutable
data class LiveChatState(
    val status: String = "Connecting…", // "Connecting…" | "Live" | "Disconnected" | error text
    val connected: Boolean = false,
    val messages: List<LiveChatMessage> = emptyList()
)

/**
 * Native 60-120 FPS Live Chat engine for Twitch (IRC WebSocket), Kick (Pusher WebSocket),
 * and YouTube Live (InnerTube `get_live_chat` poller) — matching Desktop Deck's direct
 * protocol clients without broken third-party WebView iframes or CSP/Cloudflare blocks.
 */
class LiveChatClient(
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .pingInterval(25, TimeUnit.SECONDS)
        .build()
) {
    private val _state = MutableStateFlow(LiveChatState())
    val state: StateFlow<LiveChatState> = _state.asStateFlow()

    private var activeWs: WebSocket? = null
    private var pollJob: Job? = null
    private val msgSeq = AtomicLong(1L)
    private val maxMessages = 250

    fun stop() {
        pollJob?.cancel()
        pollJob = null
        runCatching { activeWs?.close(1000, "closed") }
        activeWs = null
    }

    private fun appendMessages(newItems: List<LiveChatMessage>) {
        if (newItems.isEmpty()) return
        _state.update { cur ->
            val merged = (cur.messages + newItems).takeLast(maxMessages)
            cur.copy(status = "Live", connected = true, messages = merged)
        }
    }

    fun startTwitch(channelLogin: String) {
        stop()
        val login = channelLogin.trim().lowercase().removePrefix("#")
        if (login.isBlank()) {
            _state.value = LiveChatState(status = "Invalid Twitch channel", connected = false)
            return
        }
        _state.value = LiveChatState(status = "Connecting to Twitch #$login…", connected = false)
        val req = Request.Builder()
            .url("wss://irc-ws.chat.twitch.tv:443")
            .header("User-Agent", CHROME_UA)
            .build()
        activeWs = http.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val nick = "justinfan${Random.nextInt(10000, 99999)}"
                webSocket.send("CAP REQ :twitch.tv/tags twitch.tv/commands")
                webSocket.send("PASS SCHMOOPIIE")
                webSocket.send("NICK $nick")
                webSocket.send("JOIN #$login")
                _state.update { it.copy(status = "Live", connected = true) }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                val batch = ArrayList<LiveChatMessage>()
                for (rawLine in text.split("\r\n", "\n")) {
                    val line = rawLine.trim()
                    if (line.isEmpty()) continue
                    if (line.startsWith("PING")) {
                        webSocket.send(line.replaceFirst("PING", "PONG"))
                        continue
                    }
                    val parsed = parseTwitchIrcLine(line, msgSeq.incrementAndGet())
                    if (parsed != null) batch.add(parsed)
                }
                appendMessages(batch)
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                _state.update { it.copy(status = "Twitch chat disconnected (${t.message?.take(40) ?: "network"})", connected = false) }
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                _state.update { it.copy(status = "Disconnected", connected = false) }
            }
        })
    }

    fun startKick(slug: String, scope: CoroutineScope) {
        stop()
        val cleanSlug = slug.trim().lowercase()
        if (cleanSlug.isBlank()) {
            _state.value = LiveChatState(status = "Invalid Kick channel", connected = false)
            return
        }
        _state.value = LiveChatState(status = "Connecting to Kick $cleanSlug…", connected = false)
        pollJob = scope.launch(Dispatchers.IO) {
            val chatroomId = fetchKickChatroomId(cleanSlug)
            if (chatroomId == null) {
                _state.value = LiveChatState(status = "Could not load Kick chatroom for $cleanSlug", connected = false)
                return@launch
            }
            val wsReq = Request.Builder()
                .url("wss://ws-us2.pusher.com/app/32cbd69e4b950bf97679?protocol=7&client=js&version=8.4.0-rc2&flash=false")
                .header("User-Agent", CHROME_UA)
                .header("Origin", "https://kick.com")
                .build()
            activeWs = http.newWebSocket(wsReq, object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    val sub = """{"event":"pusher:subscribe","data":{"auth":"","channel":"chatrooms.$chatroomId.v2"}}"""
                    webSocket.send(sub)
                    _state.update { it.copy(status = "Live", connected = true) }
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    val parsed = parseKickPusherMessage(text, msgSeq.incrementAndGet())
                    if (parsed != null) appendMessages(listOf(parsed))
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    _state.update { it.copy(status = "Kick chat disconnected (${t.message?.take(40) ?: "network"})", connected = false) }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    _state.update { it.copy(status = "Disconnected", connected = false) }
                }
            })
        }
    }

    fun startYouTube(videoId: String, scope: CoroutineScope) {
        stop()
        val vid = videoId.trim()
        if (vid.isBlank()) {
            _state.value = LiveChatState(status = "Invalid YouTube video", connected = false)
            return
        }
        _state.value = LiveChatState(status = "Connecting to YouTube live chat…", connected = false)
        pollJob = scope.launch(Dispatchers.IO) {
            val boot = fetchYouTubeLiveChatBootstrap(vid)
            if (boot == null) {
                _state.value = LiveChatState(status = "Live chat unavailable for this video", connected = false)
                return@launch
            }
            _state.update { it.copy(status = "Live", connected = true) }
            var continuation = boot.continuation
            val seenIds = LinkedHashSet<String>()
            val jsonMedia = "application/json; charset=utf-8".toMediaType()
            while (isActive && continuation.isNotBlank()) {
                val reqBody = buildJsonObject {
                    put("context", buildJsonObject {
                        put("client", buildJsonObject {
                            put("clientName", "WEB")
                            put("clientVersion", "2.20250101.00.00")
                        })
                    })
                    put("continuation", continuation)
                }.toString()
                val req = Request.Builder()
                    .url("https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${boot.apiKey}")
                    .header("User-Agent", CHROME_UA)
                    .header("Origin", "https://www.youtube.com")
                    .header("Referer", "https://www.youtube.com/watch?v=$vid")
                    .post(reqBody.toRequestBody(jsonMedia))
                    .build()
                var nextWaitMs = 2500L
                val respText = runCatching {
                    http.newCall(req).execute().use { r -> if (r.isSuccessful) r.body?.string() else null }
                }.getOrNull()
                if (!respText.isNullOrBlank()) {
                    val parsed = parseYouTubeLiveChatResponse(respText, seenIds, msgSeq)
                    appendMessages(parsed.messages)
                    if (parsed.nextContinuation.isNotBlank()) continuation = parsed.nextContinuation
                    if (parsed.timeoutMs in 1200L..12000L) nextWaitMs = parsed.timeoutMs
                } else {
                    nextWaitMs = 4000L
                }
                delay(nextWaitMs)
            }
        }
    }

    private fun fetchKickChatroomId(slug: String): Int? {
        for (ver in listOf("v2", "v1")) {
            val req = Request.Builder()
                .url("https://kick.com/api/$ver/channels/$slug")
                .header("User-Agent", CHROME_UA)
                .header("Accept", "application/json")
                .get()
                .build()
            val id = runCatching {
                http.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use null
                    val body = resp.body?.string().orEmpty()
                    val obj = SyncMerge.json.parseToJsonElement(body).jsonObject
                    (obj["chatroom"] as? JsonObject)?.get("id")?.jsonPrimitive?.intOrNull
                }
            }.getOrNull()
            if (id != null && id > 0) return id
        }
        return null
    }

    private data class YtChatBootstrap(val apiKey: String, val continuation: String)

    private fun fetchYouTubeLiveChatBootstrap(videoId: String): YtChatBootstrap? {
        val req = Request.Builder()
            .url("https://www.youtube.com/watch?v=$videoId")
            .header("User-Agent", CHROME_UA)
            .header("Accept-Language", "en-US,en;q=0.9")
            .header("Cookie", "CONSENT=YES+1; SOCS=CAI")
            .get()
            .build()
        val html = runCatching {
            http.newCall(req).execute().use { resp -> if (resp.isSuccessful) resp.body?.string() else null }
        }.getOrNull() ?: return null
        val apiKey = Regex(""""INNERTUBE_API_KEY"\s*:\s*"([^"]+)"""").find(html)?.groupValues?.get(1) ?: return null
        val cont = Regex(""""liveChatRenderer".*?"continuation"\s*:\s*"([^"]+)"""", RegexOption.DOT_MATCHES_ALL)
            .find(html)?.groupValues?.get(1)
            ?: Regex(""""reloadContinuationData"\s*:\s*\{\s*"continuation"\s*:\s*"([^"]+)"""").find(html)?.groupValues?.get(1)
            ?: return null
        return YtChatBootstrap(apiKey, cont)
    }

    data class YtChatPollResult(
        val messages: List<LiveChatMessage>,
        val nextContinuation: String,
        val timeoutMs: Long
    )

    companion object {
        private const val CHROME_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"

        fun parseTwitchIrcLine(line: String, seqId: Long): LiveChatMessage? {
            if (!line.contains(" PRIVMSG #")) return null
            var tagsPart = ""
            var rest = line
            if (rest.startsWith("@")) {
                val sp = rest.indexOf(' ')
                if (sp <= 0) return null
                tagsPart = rest.substring(1, sp)
                rest = rest.substring(sp + 1)
            }
            val msgIdx = rest.indexOf(" :")
            if (msgIdx < 0) return null
            val text = rest.substring(msgIdx + 2).trim()
            if (text.isEmpty()) return null

            val tags = HashMap<String, String>()
            if (tagsPart.isNotEmpty()) {
                for (pair in tagsPart.split(';')) {
                    val eq = pair.indexOf('=')
                    if (eq > 0) tags[pair.substring(0, eq)] = pair.substring(eq + 1)
                }
            }
            val fallbackNick = rest.substringAfter(':').substringBefore('!').ifBlank { "viewer" }
            val author = tags["display-name"]?.takeIf { it.isNotBlank() } ?: fallbackNick
            val color = tags["color"].orEmpty()
            val rawBadges = tags["badges"].orEmpty()
            val badge = when {
                rawBadges.contains("broadcaster/") -> "HOST"
                rawBadges.contains("moderator/") -> "MOD"
                rawBadges.contains("vip/") -> "VIP"
                rawBadges.contains("subscriber/") -> "SUB"
                else -> ""
            }
            val id = tags["id"]?.takeIf { it.isNotBlank() } ?: "tw-$seqId"
            return LiveChatMessage(id = id, author = author, text = text, colorHex = color, badge = badge)
        }

        fun parseKickPusherMessage(rawFrame: String, seqId: Long): LiveChatMessage? {
            return runCatching {
                val frame = SyncMerge.json.parseToJsonElement(rawFrame).jsonObject
                val ev = frame["event"]?.jsonPrimitive?.contentOrNull.orEmpty()
                if (!ev.contains("ChatMessageEvent", ignoreCase = true)) return@runCatching null
                val dataStr = frame["data"]?.jsonPrimitive?.contentOrNull.orEmpty()
                if (dataStr.isBlank()) return@runCatching null
                val data = SyncMerge.json.parseToJsonElement(dataStr).jsonObject
                val content = data["content"]?.jsonPrimitive?.contentOrNull?.trim().orEmpty()
                if (content.isBlank()) return@runCatching null
                val sender = data["sender"] as? JsonObject
                val author = sender?.get("username")?.jsonPrimitive?.contentOrNull?.ifBlank { "kick_user" } ?: "kick_user"
                val ident = sender?.get("identity") as? JsonObject
                val color = ident?.get("color")?.jsonPrimitive?.contentOrNull.orEmpty()
                val badgesArr = ident?.get("badges") as? JsonArray
                val badge = badgesArr?.firstOrNull()?.let { (it as? JsonObject)?.get("type")?.jsonPrimitive?.contentOrNull }
                    ?.uppercase()?.take(6).orEmpty()
                val id = data["id"]?.jsonPrimitive?.contentOrNull ?: "kk-$seqId"
                LiveChatMessage(id = id, author = author, text = content, colorHex = color, badge = badge)
            }.getOrNull()
        }

        fun parseYouTubeLiveChatResponse(
            rawJson: String,
            seenIds: MutableSet<String>,
            seq: AtomicLong
        ): YtChatPollResult {
            val msgs = ArrayList<LiveChatMessage>()
            var nextCont = ""
            var timeoutMs = 2500L
            runCatching {
                val root = SyncMerge.json.parseToJsonElement(rawJson).jsonObject
                val lc = (root["continuationContents"] as? JsonObject)?.get("liveChatContinuation") as? JsonObject
                    ?: return@runCatching
                val conts = lc["continuations"] as? JsonArray
                if (conts != null) {
                    for (el in conts) {
                        val obj = el as? JsonObject ?: continue
                        val inner = (obj["invalidationContinuationData"] as? JsonObject)
                            ?: (obj["timedContinuationData"] as? JsonObject)
                            ?: (obj["reloadContinuationData"] as? JsonObject)
                            ?: continue
                        val c = inner["continuation"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        if (c.isNotBlank()) {
                            nextCont = c
                            timeoutMs = inner["timeoutMs"]?.jsonPrimitive?.intOrNull?.toLong() ?: 2500L
                            break
                        }
                    }
                }
                val actions = lc["actions"] as? JsonArray ?: return@runCatching
                for (a in actions) {
                    val add = (a as? JsonObject)?.get("addChatItemAction") as? JsonObject ?: continue
                    val item = add["item"] as? JsonObject ?: continue
                    val r = (item["liveChatTextMessageRenderer"] as? JsonObject)
                        ?: (item["liveChatPaidMessageRenderer"] as? JsonObject)
                        ?: continue
                    val id = r["id"]?.jsonPrimitive?.contentOrNull ?: "yt-${seq.incrementAndGet()}"
                    if (!seenIds.add(id)) continue
                    if (seenIds.size > 600) {
                        val iter = seenIds.iterator()
                        if (iter.hasNext()) { iter.next(); iter.remove() }
                    }
                    val author = (r["authorName"] as? JsonObject)?.get("simpleText")?.jsonPrimitive?.contentOrNull.orEmpty()
                        .ifBlank { "YouTube" }
                    val runs = (r["message"] as? JsonObject)?.get("runs") as? JsonArray ?: continue
                    val text = buildString {
                        for (runEl in runs) {
                            val ro = runEl as? JsonObject ?: continue
                            val t = ro["text"]?.jsonPrimitive?.contentOrNull
                            if (t != null) append(t)
                            else {
                                val em = (ro["emoji"] as? JsonObject)?.get("shortcuts")?.jsonArray
                                    ?.firstOrNull()?.jsonPrimitive?.contentOrNull
                                if (em != null) append(em)
                            }
                        }
                    }.trim()
                    if (text.isEmpty()) continue
                    msgs.add(LiveChatMessage(id = id, author = author, text = text, colorHex = "#FF5555"))
                }
            }
            return YtChatPollResult(msgs, nextCont, timeoutMs)
        }
    }
}
