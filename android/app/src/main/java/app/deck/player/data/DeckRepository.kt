package app.deck.player.data

import app.deck.player.crypto.DeckCrypto
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import java.io.File

/**
 * Single source of truth for Deck Android.
 * All JSON parsing, crypto, networking, and collection building runs off the main thread
 * on Dispatchers.Default / Dispatchers.IO so Compose stays locked at 60-120+ FPS.
 */
class DeckRepository(
    val syncClient: SupabaseSyncClient,
    val lanClient: LanPeerClient,
    val downloadManager: LanDownloadManager,
    val tvMazeClient: TvMazeClient
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val _uiState = MutableStateFlow(DeckUiState(syncStatus = syncClient.currentStatus()))
    val uiState: StateFlow<DeckUiState> = _uiState.asStateFlow()

    @Volatile
    private var latestEpisodesById: Map<String, TvEpisodeItem> = emptyMap()
    private var syncDebounceJob: Job? = null
    private var autoSyncJob: Job? = null

    init {
        scope.launch {
            downloadManager.tasks.collect { map ->
                _uiState.update { it.copy(downloads = map) }
            }
        }
        scope.launch {
            rebuildUiState()
            lanClient.startUdpListener(scope) {
                scope.launch { probeLanPeers() }
            }
            if (syncClient.currentStatus().let { it.signedIn && it.unlocked && it.enabled }) {
                syncNow(silent = true)
            }
            probeLanPeers()
            startAutoSyncLoop()
        }
    }

    private fun startAutoSyncLoop() {
        autoSyncJob?.cancel()
        autoSyncJob = scope.launch {
            while (true) {
                delay(90_000L)
                val st = syncClient.currentStatus()
                if (st.signedIn && st.unlocked && st.enabled) {
                    syncNow(silent = true)
                }
            }
        }
    }

    fun findEpisodeById(id: String): TvEpisodeItem? = latestEpisodesById[id]

    fun clearSnack() {
        _uiState.update { it.copy(snackMessage = null) }
    }

    fun postSnack(msg: String) {
        _uiState.update { it.copy(snackMessage = msg) }
    }

    fun configureSupabase(url: String, anonKey: String): OpResult {
        val r = syncClient.configure(url, anonKey)
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        return r
    }

    fun applyQuickConfig(jsonText: String): OpResult {
        val r = syncClient.applyQuickConfigJson(jsonText)
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        return r
    }

    suspend fun testConnection(): OpResult {
        val r = syncClient.testConnection()
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        return r
    }

    suspend fun signInPassword(email: String, password: String, create: Boolean = false): OpResult {
        val r = syncClient.signInPassword(email, password, create)
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        return r
    }

    suspend fun sendOtp(email: String): OpResult {
        val r = syncClient.sendOtp(email)
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        return r
    }

    suspend fun verifyOtp(email: String, code: String): OpResult {
        val r = syncClient.verifyOtp(email, code)
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        return r
    }

    suspend fun completeOAuthCallback(uriString: String): OpResult {
        val r = syncClient.completeOAuthCallback(uriString)
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        return r
    }

    suspend fun unlockPassphrase(passphrase: String): OpResult {
        val r = syncClient.unlockPassphrase(passphrase)
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(), snackMessage = if (r.ok) r.message else r.error) }
        if (r.ok) {
            syncNow(silent = false)
            probeLanPeers()
        }
        return r
    }

    suspend fun signOut(): OpResult {
        val r = syncClient.signOut()
        _uiState.update { it.copy(peers = emptyList(), syncStatus = syncClient.currentStatus(), snackMessage = r.message) }
        rebuildUiState()
        return r
    }

    suspend fun syncNow(force: Boolean = false, silent: Boolean = false): OpResult {
        _uiState.update { it.copy(syncStatus = syncClient.currentStatus(syncing = true)) }
        val r = syncClient.syncNow(force = force)
        _uiState.update {
            it.copy(
                syncStatus = syncClient.currentStatus(syncing = false),
                snackMessage = if (silent && r.ok) it.snackMessage else (if (r.ok) r.message else r.error)
            )
        }
        if (r.ok) {
            rebuildUiState()
            if ("history" in r.pulledBuckets || _uiState.value.peers.isEmpty()) {
                probeLanPeers()
            }
        }
        return r
    }

    suspend fun probeLanPeers() {
        val st = syncClient.currentStatus()
        if (!st.signedIn || st.userId.isBlank()) {
            _uiState.update { it.copy(peers = emptyList(), probingPeers = false) }
            return
        }
        _uiState.update { it.copy(probingPeers = true) }
        val syncedPeers = readSyncedLanPeers()
        val aliases = readDeviceAliases()
        val tag = DeckCrypto.lanAccountTag(st.userId)
        val probed = lanClient.probePeers(syncedPeers, aliases, tag)
        _uiState.update { it.copy(peers = probed, probingPeers = false) }
        rebuildUiState()
        // Lazily fetch TVMaze posters for discovered shows in background
        fetchMissingPostersAsync()
    }

    private fun fetchMissingPostersAsync() {
        val shows = _uiState.value.shows.filter { it.posterUrl.isNullOrBlank() }
        if (shows.isEmpty()) return
        scope.launch(Dispatchers.IO) {
            var anyFetched = false
            for (s in shows.take(20)) {
                val res = tvMazeClient.fetchPoster(s.name)
                if (res != null && res.posterUrl.isNotBlank()) anyFetched = true
            }
            if (anyFetched) rebuildUiState()
        }
    }

    suspend fun refreshDownloadedFiles() {
        rebuildUiState()
    }

    suspend fun deleteDownload(localPath: String) {
        val ok = withContext(Dispatchers.IO) { downloadManager.deleteDownloadedFile(localPath) }
        if (ok) {
            rebuildUiState()
            postSnack("Removed offline copy.")
        }
    }

    fun recordPlaybackProgress(originUrl: String, posSec: Long, durSec: Long, title: String) {
        if (originUrl.isBlank() || posSec < 2L) return
        scope.launch(Dispatchers.Default) {
            val key = resumeKeyFor(originUrl)
            val now = System.currentTimeMillis()
            val finished = durSec > 30L && posSec >= (durSec * 0.92).toLong()

            // Update deck_resume_v1
            val resRaw = syncClient.readLocalKey("deck_resume_v1").orEmpty()
            val resMap = runCatching { SyncMerge.json.parseToJsonElement(resRaw).jsonObject.toMutableMap() }
                .getOrDefault(mutableMapOf())
            if (finished) {
                resMap.remove(key)
            } else {
                resMap[key] = JsonObject(
                    buildMap {
                        put("t", JsonPrimitive(posSec))
                        put("ts", JsonPrimitive(now))
                        put("label", JsonPrimitive(title.take(80)))
                        if (durSec > 0L) put("dur", JsonPrimitive(durSec))
                        put("u", JsonPrimitive(originUrl))
                    }
                )
            }
            syncClient.writeLocalKey("deck_resume_v1", JsonObject(resMap).toString())

            // Update deck_watched_v1
            val wRaw = syncClient.readLocalKey("deck_watched_v1").orEmpty()
            val wMap = runCatching { SyncMerge.json.parseToJsonElement(wRaw).jsonObject.toMutableMap() }
                .getOrDefault(mutableMapOf())
            val prev = wMap[key] as? JsonObject
            val prevMax = prev?.get("max")?.jsonPrimitive?.longOrNull ?: 0L
            val prevFirst = prev?.get("first")?.jsonPrimitive?.longOrNull ?: now
            val prevDone = prev?.get("done")?.jsonPrimitive?.booleanOrNull == true
            wMap[key] = JsonObject(
                buildMap {
                    put("first", JsonPrimitive(prevFirst))
                    put("last", JsonPrimitive(now))
                    put("max", JsonPrimitive(maxOf(prevMax, posSec)))
                    if (durSec > 0L) put("dur", JsonPrimitive(durSec))
                    if (finished || prevDone) put("done", JsonPrimitive(true))
                }
            )
            syncClient.writeLocalKey("deck_watched_v1", JsonObject(wMap).toString())

            rebuildUiState()
            scheduleDebouncedSync()
        }
    }

    fun toggleWatched(originUrl: String, currentlyWatched: Boolean) {
        if (originUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val key = resumeKeyFor(originUrl)
            val now = System.currentTimeMillis()
            val wRaw = syncClient.readLocalKey("deck_watched_v1").orEmpty()
            val wMap = runCatching { SyncMerge.json.parseToJsonElement(wRaw).jsonObject.toMutableMap() }
                .getOrDefault(mutableMapOf())
            if (currentlyWatched) {
                wMap[key] = JsonObject(
                    mapOf(
                        "last" to JsonPrimitive(now),
                        "max" to JsonPrimitive(0),
                        "done" to JsonPrimitive(false),
                        "manualUnwatched" to JsonPrimitive(true)
                    )
                )
            } else {
                wMap[key] = JsonObject(
                    mapOf(
                        "first" to JsonPrimitive(now),
                        "last" to JsonPrimitive(now),
                        "done" to JsonPrimitive(true)
                    )
                )
            }
            syncClient.writeLocalKey("deck_watched_v1", JsonObject(wMap).toString())
            rebuildUiState()
            scheduleDebouncedSync()
        }
    }

    fun addOnlineItemToLibrary(url: String, title: String) {
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val raw = syncClient.readLocalKey("deck_yt_queue_v1").orEmpty()
            val obj = runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }.getOrNull()
            val items = (obj?.get("items") as? JsonArray)?.toMutableList() ?: mutableListOf()
            val exists = items.any { SyncMerge.itemKey(it).equals(cleanUrl, ignoreCase = true) }
            if (!exists) {
                val now = System.currentTimeMillis()
                items.add(
                    0,
                    JsonObject(
                        mapOf(
                            "url" to JsonPrimitive(cleanUrl),
                            "label" to JsonPrimitive(title.ifBlank { cleanUrl }),
                            "addedAt" to JsonPrimitive(now)
                        )
                    )
                )
                val next = JsonObject(
                    mapOf(
                        "items" to JsonArray(items),
                        "index" to JsonPrimitive(0),
                        "updatedAt" to JsonPrimitive(now)
                    )
                )
                syncClient.writeLocalKey("deck_yt_queue_v1", next.toString())
                rebuildUiState()
                postSnack("Added to Library.")
                scheduleDebouncedSync()
            } else {
                postSnack("Already in Library.")
            }
        }
    }

    fun removeFromLibrary(url: String) {
        scope.launch(Dispatchers.Default) {
            val raw = syncClient.readLocalKey("deck_yt_queue_v1").orEmpty()
            val obj = runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: return@launch
            val items = (obj["items"] as? JsonArray)?.filterNot {
                SyncMerge.itemKey(it).equals(url, ignoreCase = true)
            } ?: return@launch
            val next = JsonObject(
                mapOf(
                    "items" to JsonArray(items),
                    "index" to JsonPrimitive(0),
                    "updatedAt" to JsonPrimitive(System.currentTimeMillis())
                )
            )
            syncClient.writeLocalKey("deck_yt_queue_v1", next.toString())
            rebuildUiState()
            postSnack("Removed from Library.")
            scheduleDebouncedSync()
        }
    }

    fun addToQueue(url: String, title: String) {
        scope.launch(Dispatchers.Default) {
            val raw = syncClient.readLocalKey("deck_play_queue_v1").orEmpty()
            val obj = runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }.getOrNull()
            val items = (obj?.get("items") as? JsonArray)?.toMutableList() ?: mutableListOf()
            if (items.none { SyncMerge.itemKey(it).equals(url, ignoreCase = true) }) {
                items.add(
                    JsonObject(
                        mapOf(
                            "url" to JsonPrimitive(url),
                            "label" to JsonPrimitive(title.ifBlank { url }),
                            "addedAt" to JsonPrimitive(System.currentTimeMillis())
                        )
                    )
                )
                val next = JsonObject(
                    mapOf(
                        "items" to JsonArray(items),
                        "index" to JsonPrimitive(obj?.get("index")?.jsonPrimitive?.intOrNull ?: 0)
                    )
                )
                syncClient.writeLocalKey("deck_play_queue_v1", next.toString())
                rebuildUiState()
                postSnack("Added to Play Queue.")
                scheduleDebouncedSync()
            }
        }
    }

    private fun scheduleDebouncedSync() {
        val st = syncClient.currentStatus()
        if (!st.signedIn || !st.unlocked || !st.enabled) return
        syncDebounceJob?.cancel()
        syncDebounceJob = scope.launch {
            delay(2500L)
            syncNow(silent = true)
        }
    }

    private suspend fun rebuildUiState() = withContext(Dispatchers.Default) {
        val downloaded = downloadManager.scanDownloadedFiles()
        val downloadedByName = downloaded.associateBy { it.fileName.lowercase() }
        val downloadedById = downloaded.associateBy { it.fileId }
        val resumeMap = readJsonObject("deck_resume_v1")
        val watchedMap = readJsonObject("deck_watched_v1")

        fun lookupResume(vararg urls: String?): Pair<Long, Long> {
            for (u in urls) {
                if (u.isNullOrBlank()) continue
                val k = resumeKeyFor(u)
                val rec = (resumeMap[k] ?: resumeMap[u] ?: resumeMap[u.lowercase()]) as? JsonObject ?: continue
                val t = rec["t"]?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L
                val dur = rec["dur"]?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L
                if (t > 0L) return t to dur
            }
            return 0L to 0L
        }

        fun lookupWatched(vararg urls: String?): Boolean {
            for (u in urls) {
                if (u.isNullOrBlank()) continue
                val k = resumeKeyFor(u)
                val rec = (watchedMap[k] ?: watchedMap[u] ?: watchedMap[u.lowercase()]) as? JsonObject ?: continue
                if (rec["done"]?.jsonPrimitive?.booleanOrNull == true) return true
            }
            return false
        }

        // Build unified TV & Movies catalog from all Online PCs + Downloaded Offline Files
        val peers = _uiState.value.peers
        val epMap = LinkedHashMap<String, TvEpisodeItem>()

        for (peer in peers) {
            if (!peer.online) continue
            for (item in peer.items) {
                val parsed = parseMediaMeta(item.title.ifBlank { item.fileName }, item.fileName, item.show, item.season, item.episode, item.epTag)
                val localHit = downloadedById[item.id] ?: downloadedByName[item.fileName.lowercase()]
                val (resSec, durSec) = lookupResume(item.url, localHit?.originUrl)
                val watched = lookupWatched(item.url, localHit?.originUrl)
                val dedupeKey = item.fileName.lowercase().ifBlank { item.id }
                if (!epMap.containsKey(dedupeKey)) {
                    epMap[dedupeKey] = TvEpisodeItem(
                        id = item.id,
                        fileName = item.fileName,
                        title = cleanMediaTitle(item.title.ifBlank { item.fileName }),
                        show = parsed.show,
                        season = parsed.season,
                        episode = parsed.episode,
                        epTag = parsed.epTag,
                        quality = item.quality.ifBlank { parsed.quality },
                        size = item.size,
                        originUrl = item.url.ifBlank { localHit?.originUrl.orEmpty() },
                        peerId = peer.peerId,
                        peerName = peer.displayName,
                        streamUrl = LanPeerClient.buildStreamUrl(peer.baseUrl, item.id, item.fileName),
                        thumbUrl = LanPeerClient.buildThumbUrl(peer.baseUrl, item.id, peer.token, peer.accountTag),
                        token = peer.token,
                        accountTag = peer.accountTag,
                        baseUrl = peer.baseUrl,
                        remoteSubs = item.subs,
                        localPath = localHit?.localPath,
                        localSubs = localHit?.subs.orEmpty(),
                        resumeSec = resSec,
                        durationSec = durSec,
                        watched = watched
                    )
                }
            }
        }

        // Include downloaded files whose PC is currently offline
        for (dl in downloaded) {
            val dedupeKey = dl.fileName.lowercase()
            if (epMap.containsKey(dedupeKey)) continue
            val parsed = parseMediaMeta(dl.title, dl.fileName, dl.show, dl.season, dl.episode, dl.epTag)
            val (resSec, durSec) = lookupResume(dl.originUrl, "file://${dl.localPath}")
            val watched = lookupWatched(dl.originUrl, "file://${dl.localPath}")
            epMap[dedupeKey] = TvEpisodeItem(
                id = dl.fileId,
                fileName = dl.fileName,
                title = cleanMediaTitle(dl.title),
                show = parsed.show,
                season = parsed.season,
                episode = parsed.episode,
                epTag = parsed.epTag,
                quality = parsed.quality,
                size = dl.size,
                originUrl = dl.originUrl.ifBlank { "file://${dl.localPath}" },
                peerId = null,
                peerName = null,
                streamUrl = null,
                thumbUrl = null,
                token = null,
                accountTag = null,
                baseUrl = null,
                remoteSubs = emptyList(),
                localPath = dl.localPath,
                localSubs = dl.subs,
                resumeSec = resSec,
                durationSec = durSec,
                watched = watched
            )
        }

        val allEps = epMap.values.toList()
        latestEpisodesById = allEps.associateBy { it.id }

        val showGroupsMap = LinkedHashMap<String, MutableList<TvEpisodeItem>>()
        val movies = mutableListOf<TvEpisodeItem>()
        for (ep in allEps) {
            if (ep.show.isNotBlank() && (ep.season > 0 || ep.episode > 0 || ep.epTag.isNotBlank())) {
                showGroupsMap.getOrPut(ep.show.lowercase()) { mutableListOf() }.add(ep)
            } else {
                movies.add(ep)
            }
        }

        val shows = showGroupsMap.map { (key, list) ->
            val sorted = list.sortedWith(compareBy<TvEpisodeItem> { it.season }.thenBy { it.episode }.thenBy { it.fileName })
            val name = sorted.first().show
            val maze = tvMazeClient.getCached(name)?.takeUnless { it.miss }
            TvShowGroup(
                key = key,
                name = name,
                posterUrl = maze?.posterUrl?.takeIf { it.isNotBlank() },
                summary = maze?.summary?.takeIf { it.isNotBlank() },
                seasons = sorted.map { it.season }.distinct().sorted(),
                episodes = sorted,
                localCount = sorted.count { it.localPath != null },
                onlinePeerNames = sorted.mapNotNull { it.peerName }.distinct(),
                watchedCount = sorted.count { it.watched }
            )
        }.sortedBy { it.name.lowercase() }

        // Parse online collections from synced buckets
        val library = parseSavedList("deck_yt_queue_v1", resumeMap, watchedMap, isWrapperObject = true)
        val queue = parseSavedList("deck_play_queue_v1", resumeMap, watchedMap, isWrapperObject = true)
        val favorites = parseSavedList("deck_favorites_v1", resumeMap, watchedMap, isWrapperObject = false)
        val watchLater = parseSavedList("deck_watchlater_v1", resumeMap, watchedMap, isWrapperObject = false)
        val playlists = parsePlaylists(resumeMap, watchedMap)
        val history = parseHistory()
        val continueList = buildContinueWatching(resumeMap, allEps)

        _uiState.update {
            it.copy(
                syncStatus = syncClient.currentStatus(syncing = it.syncStatus.syncing),
                shows = shows,
                movies = movies.sortedBy { m -> m.title.lowercase() },
                continueWatching = continueList,
                library = library,
                queue = queue,
                favorites = favorites,
                watchLater = watchLater,
                playlists = playlists,
                history = history,
                downloadedFiles = downloaded,
                downloadedBytesTotal = downloaded.sumOf { d -> d.size }
            )
        }
    }

    private fun buildContinueWatching(
        resumeMap: JsonObject,
        allEps: List<TvEpisodeItem>
    ): List<ContinueItem> {
        val epByOrigin = allEps.associateBy { it.originUrl.lowercase() }
        val out = mutableListOf<ContinueItem>()
        for ((k, v) in resumeMap) {
            val obj = v as? JsonObject ?: continue
            val t = obj["t"]?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L
            val dur = obj["dur"]?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L
            val ts = obj["ts"]?.jsonPrimitive?.longOrNull ?: obj["at"]?.jsonPrimitive?.longOrNull ?: 0L
            if (t < 10L) continue
            if (dur > 30L && t >= dur - 15L) continue
            val url = obj["u"]?.jsonPrimitive?.contentOrNull?.ifBlank { null }
                ?: if (k.startsWith("yt:")) "https://www.youtube.com/watch?v=${k.removePrefix("yt:")}" else k
            val ep = epByOrigin[url.lowercase()]
            val plat = detectPlatform(url)
            if (plat == "local" && ep == null) continue // Local PC file not currently online/downloaded
            val label = ep?.title ?: cleanMediaTitle(obj["label"]?.jsonPrimitive?.contentOrNull.orEmpty().ifBlank { url })
            out.add(
                ContinueItem(
                    key = k,
                    url = url,
                    title = label,
                    platform = if (ep != null) (if (ep.localPath != null) "offline" else "lan") else plat,
                    thumbUrl = ep?.thumbUrl ?: youtubeThumb(url),
                    resumeSec = t,
                    durationSec = dur,
                    updatedAt = ts,
                    localPath = ep?.localPath,
                    streamUrl = ep?.streamUrl,
                    token = ep?.token,
                    accountTag = ep?.accountTag
                )
            )
        }
        return out.sortedByDescending { it.updatedAt }.take(24)
    }

    private fun parseSavedList(
        key: String,
        resumeMap: JsonObject,
        watchedMap: JsonObject,
        isWrapperObject: Boolean
    ): List<SavedMediaItem> {
        val raw = syncClient.readLocalKey(key) ?: return emptyList()
        val parsed = runCatching { SyncMerge.json.parseToJsonElement(raw) }.getOrNull() ?: return emptyList()
        val arr = if (isWrapperObject) {
            (parsed as? JsonObject)?.get("items") as? JsonArray
        } else {
            parsed as? JsonArray
        } ?: return emptyList()
        return arr.mapNotNull { el -> elementToSavedItem(el, resumeMap, watchedMap) }
    }

    private fun parsePlaylists(resumeMap: JsonObject, watchedMap: JsonObject): List<PlaylistGroup> {
        val raw = syncClient.readLocalKey("deck_playlists_v1") ?: return emptyList()
        val obj = runCatching { SyncMerge.json.parseToJsonElement(raw) as? JsonObject }.getOrNull() ?: return emptyList()
        return obj.map { (name, el) ->
            val items = (el as? JsonArray)?.mapNotNull { elementToSavedItem(it, resumeMap, watchedMap) }.orEmpty()
            PlaylistGroup(name = name, items = items)
        }.sortedBy { it.name.lowercase() }
    }

    private fun elementToSavedItem(
        el: JsonElement,
        resumeMap: JsonObject,
        watchedMap: JsonObject
    ): SavedMediaItem? {
        if (SyncMerge.isLocalMediaItem(el)) return null
        val url: String
        val title: String
        var thumb: String? = null
        var addedAt = 0L
        var sub = ""
        if (el is JsonPrimitive && el.isString) {
            url = el.content
            title = url
        } else if (el is JsonObject) {
            url = el["url"]?.jsonPrimitive?.contentOrNull.orEmpty()
            title = el["label"]?.jsonPrimitive?.contentOrNull
                ?: el["title"]?.jsonPrimitive?.contentOrNull
                ?: el["name"]?.jsonPrimitive?.contentOrNull
                ?: url
            thumb = el["thumb"]?.jsonPrimitive?.contentOrNull ?: el["thumbnail"]?.jsonPrimitive?.contentOrNull
            addedAt = el["addedAt"]?.jsonPrimitive?.longOrNull ?: el["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
            sub = el["channel"]?.jsonPrimitive?.contentOrNull ?: el["author"]?.jsonPrimitive?.contentOrNull ?: ""
        } else {
            return null
        }
        if (url.isBlank()) return null
        val rk = resumeKeyFor(url)
        val resObj = resumeMap[rk] as? JsonObject
        val wObj = watchedMap[rk] as? JsonObject
        val plat = detectPlatform(url)
        return SavedMediaItem(
            key = rk.ifBlank { url },
            url = url,
            title = title.ifBlank { url },
            subtitle = sub.ifBlank { plat.replaceFirstChar { it.uppercase() } },
            platform = plat,
            thumbUrl = thumb ?: youtubeThumb(url),
            addedAt = addedAt,
            resumeSec = resObj?.get("t")?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L,
            durationSec = resObj?.get("dur")?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L,
            watched = wObj?.get("done")?.jsonPrimitive?.booleanOrNull == true
        )
    }

    private fun parseHistory(): List<HistoryRow> {
        val raw = syncClient.readLocalKey("deck_history_v2") ?: return emptyList()
        val parsed = runCatching { SyncMerge.json.parseToJsonElement(raw) }.getOrNull() ?: return emptyList()
        val rows = mutableListOf<HistoryRow>()
        if (parsed is JsonObject) {
            val days = parsed["days"] as? JsonObject
            if (days != null) {
                val byUrl = LinkedHashMap<String, HistoryRow>()
                for ((_, dayEl) in days) {
                    val dayObj = dayEl as? JsonObject ?: continue
                    for ((entryKey, entryEl) in dayObj) {
                        val eo = entryEl as? JsonObject ?: continue
                        val url = eo["url"]?.jsonPrimitive?.contentOrNull ?: entryKey
                        val ms = eo["ms"]?.jsonPrimitive?.longOrNull ?: 0L
                        val last = eo["last"]?.jsonPrimitive?.longOrNull ?: eo["at"]?.jsonPrimitive?.longOrNull ?: 0L
                        val title = eo["title"]?.jsonPrimitive?.contentOrNull ?: url
                        val ch = eo["channel"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        val plat = eo["plat"]?.jsonPrimitive?.contentOrNull ?: detectPlatform(url)
                        val prev = byUrl[url]
                        if (prev == null) {
                            byUrl[url] = HistoryRow(url, url, cleanMediaTitle(title), ch, plat, ms, last, youtubeThumb(url))
                        } else {
                            byUrl[url] = prev.copy(
                                watchMs = prev.watchMs + ms,
                                lastAt = maxOf(prev.lastAt, last)
                            )
                        }
                    }
                }
                rows.addAll(byUrl.values)
            }
        } else if (parsed is JsonArray) {
            for (el in parsed) {
                val eo = el as? JsonObject ?: continue
                val url = eo["url"]?.jsonPrimitive?.contentOrNull ?: continue
                rows.add(
                    HistoryRow(
                        key = url,
                        url = url,
                        title = cleanMediaTitle(eo["title"]?.jsonPrimitive?.contentOrNull ?: url),
                        channel = eo["channel"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                        platform = eo["plat"]?.jsonPrimitive?.contentOrNull ?: detectPlatform(url),
                        watchMs = eo["ms"]?.jsonPrimitive?.longOrNull ?: 0L,
                        lastAt = eo["at"]?.jsonPrimitive?.longOrNull ?: eo["ts"]?.jsonPrimitive?.longOrNull ?: 0L,
                        thumbUrl = youtubeThumb(url)
                    )
                )
            }
        }
        return rows.sortedByDescending { it.lastAt }.take(150)
    }

    private fun readSyncedLanPeers(): List<SyncedLanPeerRecord> {
        val obj = readJsonObject("deck_lan_peers_v1")
        val out = mutableListOf<SyncedLanPeerRecord>()
        for ((pid, el) in obj) {
            val po = el as? JsonObject ?: continue
            val deleted = po["deleted"]?.jsonPrimitive?.booleanOrNull == true
            val ips = (po["ips"] as? JsonArray)?.mapNotNull { it.jsonPrimitive.contentOrNull }.orEmpty()
            out.add(
                SyncedLanPeerRecord(
                    peerId = po["peerId"]?.jsonPrimitive?.contentOrNull ?: pid,
                    deviceName = po["deviceName"]?.jsonPrimitive?.contentOrNull ?: "Deck PC",
                    arch = po["arch"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    ips = ips,
                    port = po["port"]?.jsonPrimitive?.intOrNull ?: 0,
                    token = po["token"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    accountTag = po["accountTag"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                    fileCount = po["fileCount"]?.jsonPrimitive?.intOrNull ?: 0,
                    updatedAt = po["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L,
                    deleted = deleted
                )
            )
        }
        return out
    }

    private fun readDeviceAliases(): Map<String, String> {
        val obj = readJsonObject("deck_device_aliases_v1")
        val out = HashMap<String, String>()
        for ((k, v) in obj) {
            val name = (v as? JsonObject)?.get("name")?.jsonPrimitive?.contentOrNull
                ?: (v as? JsonPrimitive)?.contentOrNull
            if (!name.isNullOrBlank()) out[k.lowercase()] = name
        }
        return out
    }

    private fun readJsonObject(key: String): JsonObject {
        val raw = syncClient.readLocalKey(key) ?: return JsonObject(emptyMap())
        return runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }
            .getOrDefault(JsonObject(emptyMap()))
    }

    companion object {
        private val YT_ID_RE = Regex("(?:youtube\\.com/(?:watch\\?.*v=|embed/|shorts/|live/)|youtu\\.be/)([A-Za-z0-9_-]{11})")
        private val SE_RE = Regex("\\bS(\\d{1,2})[ ._-]?E(\\d{1,3})\\b", RegexOption.IGNORE_CASE)
        private val X_RE = Regex("\\b(\\d{1,2})x(\\d{2,3})\\b", RegexOption.IGNORE_CASE)
        private val QUAL_RE = Regex("\\b(2160p|4K|1080p|720p|480p)\\b", RegexOption.IGNORE_CASE)

        data class ParsedMeta(
            val show: String,
            val season: Int,
            val episode: Int,
            val epTag: String,
            val quality: String
        )

        fun resumeKeyFor(url: String): String {
            val yt = YT_ID_RE.find(url)?.groupValues?.getOrNull(1)
            if (!yt.isNullOrBlank()) return "yt:$yt"
            return url
        }

        fun detectPlatform(url: String): String = when {
            url.contains("youtube.com", true) || url.contains("youtu.be", true) -> "youtube"
            url.contains("twitch.tv", true) -> "twitch"
            url.contains("kick.com", true) -> "kick"
            SyncMerge.isLocalMediaUrl(url) -> "local"
            else -> "web"
        }

        fun youtubeThumb(url: String): String? {
            val id = YT_ID_RE.find(url)?.groupValues?.getOrNull(1) ?: return null
            return "https://i.ytimg.com/vi/$id/hqdefault.jpg"
        }

        fun cleanMediaTitle(raw: String): String {
            return raw
                .replace(Regex("\\.(mkv|mp4|avi|mov|m4v|webm|ts)$", RegexOption.IGNORE_CASE), "")
                .replace(Regex("[._]+"), " ")
                .replace(Regex("\\s{2,}"), " ")
                .replace(Regex("\\s*[·•|]\\s*$"), "")
                .trim()
        }

        fun parseMediaMeta(
            title: String,
            fileName: String,
            providedShow: String,
            providedSeason: Int?,
            providedEp: Int?,
            providedTag: String
        ): ParsedMeta {
            val qual = QUAL_RE.find(fileName)?.groupValues?.getOrNull(1)?.uppercase().orEmpty()
            if (providedShow.isNotBlank() && (providedSeason != null || providedEp != null)) {
                val s = providedSeason ?: 1
                val e = providedEp ?: 0
                val tag = providedTag.ifBlank { if (e > 0) "S%02dE%02d".format(s, e) else "" }
                return ParsedMeta(providedShow, s, e, tag, qual)
            }
            val src = fileName.ifBlank { title }
            val m1 = SE_RE.find(src)
            if (m1 != null) {
                val s = m1.groupValues[1].toIntOrNull() ?: 1
                val e = m1.groupValues[2].toIntOrNull() ?: 0
                val show = providedShow.ifBlank {
                    cleanMediaTitle(src.substring(0, m1.range.first)).ifBlank { "TV Show" }
                }
                return ParsedMeta(show, s, e, "S%02dE%02d".format(s, e), qual)
            }
            val m2 = X_RE.find(src)
            if (m2 != null) {
                val s = m2.groupValues[1].toIntOrNull() ?: 1
                val e = m2.groupValues[2].toIntOrNull() ?: 0
                val show = providedShow.ifBlank {
                    cleanMediaTitle(src.substring(0, m2.range.first)).ifBlank { "TV Show" }
                }
                return ParsedMeta(show, s, e, "S%02dE%02d".format(s, e), qual)
            }
            return ParsedMeta(providedShow, providedSeason ?: 0, providedEp ?: 0, providedTag, qual)
        }
    }
}
