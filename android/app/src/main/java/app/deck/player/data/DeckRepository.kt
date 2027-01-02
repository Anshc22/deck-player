package app.deck.player.data

import app.deck.player.crypto.DeckCrypto
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
 * All JSON parsing, crypto, networking, stats aggregation, and universal search
 * execute off the main thread on Dispatchers.Default / Dispatchers.IO so Compose stays locked at 60-120+ FPS.
 */
class DeckRepository(
    val syncClient: SupabaseSyncClient,
    val lanClient: LanPeerClient,
    val downloadManager: LanDownloadManager,
    val tvMazeClient: TvMazeClient,
    val prefsStore: PreferencesStore,
    val platformMetaClient: PlatformMetaClient,
    private val cacheRootDir: File? = null,
    private val startBackgroundLoops: Boolean = true
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val rebuildMutex = Mutex()
    private val _uiState = MutableStateFlow(
        DeckUiState(
            syncStatus = syncClient.currentStatus(),
            prefs = prefsStore.load()
        )
    )
    val uiState: StateFlow<DeckUiState> = _uiState.asStateFlow()

    @Volatile
    private var latestEpisodesById: Map<String, TvEpisodeItem> = emptyMap()
    private var syncDebounceJob: Job? = null
    private var autoSyncJob: Job? = null

    init {
        if (startBackgroundLoops) {
            scope.launch {
                downloadManager.tasks.collect { map ->
                    _uiState.update { it.copy(downloads = map) }
                }
            }
            scope.launch {
                applySyncedSettingsFromBuckets()
                applySyncedAccountsAndCookies()
                rebuildUiState()
                lanClient.startUdpListener(scope) {
                    scope.launch { probeLanPeers() }
                }
                if (syncClient.currentStatus().let { it.signedIn && it.unlocked && it.enabled }) {
                    syncNow(silent = true)
                }
                probeLanPeers()
                launch { refreshLiveStatus() }
                warmMissingAvatarsAsync()
                startAutoSyncLoop()
            }
        }
    }

    private fun startAutoSyncLoop() {
        autoSyncJob?.cancel()
        autoSyncJob = scope.launch {
            while (true) {
                val sec = _uiState.value.prefs.autoSyncSec
                val waitMs = if (sec > 0) (sec.coerceAtLeast(120) * 1000L) else 300_000L
                delay(waitMs)
                if (_uiState.value.prefs.autoSyncSec <= 0) continue
                val st = syncClient.currentStatus()
                if (st.signedIn && st.unlocked && st.enabled) {
                    syncNow(silent = true)
                }
            }
        }
    }

    fun findEpisodeById(id: String): TvEpisodeItem? = latestEpisodesById[id]

    /**
     * Finds the next episode in the same TV show (same season next ep, or next season ep 1)
     * for Desktop-matching 10-second Auto-Next Episode playback.
     */
    fun findNextEpisode(currentEpisodeId: String): TvEpisodeItem? {
        val cur = latestEpisodesById[currentEpisodeId] ?: return null
        if (cur.show.isBlank()) return null
        val show = _uiState.value.shows.firstOrNull { it.key == cur.show.lowercase() } ?: return null
        val idx = show.episodes.indexOfFirst { it.id == currentEpisodeId }
        if (idx < 0 || idx + 1 >= show.episodes.size) return null
        return show.episodes[idx + 1]
    }

    fun updatePreferences(transform: (AppPreferences) -> AppPreferences) {
        val prev = _uiState.value.prefs
        val next = transform(prev)
        _uiState.update { it.copy(prefs = next) }
        scope.launch(Dispatchers.IO) {
            prefsStore.save(next)
            pushChangedSyncedSettings(prev, next)
        }
    }

    private fun pushChangedSyncedSettings(prev: AppPreferences, next: AppPreferences) {
        val settingDiffs = LinkedHashMap<String, String>()
        if (next.autoResume != prev.autoResume) settingDiffs["autoResume"] = next.autoResume.toString()
        if (next.highContrast != prev.highContrast) settingDiffs["highContrast"] = next.highContrast.toString()
        if (next.speedYoutube != prev.speedYoutube) settingDiffs["speedYoutube"] = next.speedYoutube.toString()
        if (next.speedLocal != prev.speedLocal) settingDiffs["speedLocal"] = next.speedLocal.toString()
        if (next.seekBackSeconds != prev.seekBackSeconds) {
            settingDiffs["seekBackSeconds"] = next.seekBackSeconds.toString()
            settingDiffs["seekSeconds"] = next.seekBackSeconds.toString()
        }
        if (next.seekFwdSeconds != prev.seekFwdSeconds) settingDiffs["seekFwdSeconds"] = next.seekFwdSeconds.toString()
        if (next.defaultQualityYoutube != prev.defaultQualityYoutube) settingDiffs["defaultQualityYoutube"] = next.defaultQualityYoutube
        if (next.defaultQualityTwitch != prev.defaultQualityTwitch) settingDiffs["defaultQualityTwitch"] = next.defaultQualityTwitch
        if (next.defaultQualityKick != prev.defaultQualityKick) settingDiffs["defaultQualityKick"] = next.defaultQualityKick
        if (next.notifyLive != prev.notifyLive) settingDiffs["notifyLive"] = next.notifyLive.toString()
        if (next.autoStartIfLive != prev.autoStartIfLive) settingDiffs["autoStartIfLive"] = next.autoStartIfLive.toString()
        if (next.chatReadOnly != prev.chatReadOnly) settingDiffs["chatReadOnly"] = next.chatReadOnly.toString()

        var anySynced = false
        if (settingDiffs.isNotEmpty()) {
            syncClient.writeSettingKeys(settingDiffs)
            anySynced = true
        }
        if (next.themePreset != prev.themePreset) {
            syncClient.writeLocalKey("deck_theme", next.themePreset)
            anySynced = true
        }
        if (next.watchedThresholdPct != prev.watchedThresholdPct) {
            syncClient.writeLocalKey("deck_watched_pct", next.watchedThresholdPct.toString())
            anySynced = true
        }
        if (anySynced) scheduleDebouncedSync()
    }

    fun applySyncedSettingsFromBuckets() {
        val settingsMap = syncClient.getLocalBucket("settings")
        val layoutsMap = syncClient.getLocalBucket("layouts")
        val resumeMap = syncClient.getLocalBucket("resume")
        if (settingsMap.isEmpty() && layoutsMap.isEmpty() && resumeMap.isEmpty()) return

        val cur = _uiState.value.prefs
        fun boolOf(k: String, fallback: Boolean): Boolean = when (settingsMap[k]?.trim()?.lowercase()) {
            "true", "1" -> true
            "false", "0" -> false
            else -> fallback
        }
        fun floatOf(k: String, fallback: Float): Float =
            settingsMap[k]?.trim()?.toFloatOrNull()?.takeIf { it in 0.25f..4.0f } ?: fallback
        fun intOf(k: String, fallback: Int, range: IntRange): Int =
            settingsMap[k]?.trim()?.toDoubleOrNull()?.toInt()?.takeIf { it in range } ?: fallback
        fun strOf(k: String, fallback: String): String =
            settingsMap[k]?.trim()?.takeIf { it.isNotBlank() } ?: fallback

        val remoteTheme = layoutsMap["deck_theme"]?.trim()?.takeIf { it.isNotBlank() } ?: cur.themePreset
        val remoteWatchedPct = resumeMap["deck_watched_pct"]?.trim()?.toIntOrNull()?.takeIf { it in 50..99 }
            ?: cur.watchedThresholdPct
        val seekFallback = intOf("seekSeconds", cur.seekBackSeconds, 3..60)
        val spdLocal = floatOf("speedLocal", cur.speedLocal)
        val next = cur.copy(
            themePreset = remoteTheme,
            highContrast = boolOf("highContrast", cur.highContrast),
            autoResume = boolOf("autoResume", cur.autoResume),
            speedYoutube = floatOf("speedYoutube", cur.speedYoutube),
            speedLocal = spdLocal,
            defaultSpeed = spdLocal,
            seekBackSeconds = intOf("seekBackSeconds", seekFallback, 3..60),
            seekFwdSeconds = intOf("seekFwdSeconds", seekFallback, 3..60),
            watchedThresholdPct = remoteWatchedPct,
            defaultQualityYoutube = strOf("defaultQualityYoutube", cur.defaultQualityYoutube),
            defaultQualityTwitch = strOf("defaultQualityTwitch", cur.defaultQualityTwitch),
            defaultQualityKick = strOf("defaultQualityKick", cur.defaultQualityKick),
            notifyLive = boolOf("notifyLive", cur.notifyLive),
            autoStartIfLive = boolOf("autoStartIfLive", cur.autoStartIfLive),
            chatReadOnly = boolOf("chatReadOnly", cur.chatReadOnly)
        )
        if (next != cur) {
            _uiState.update { it.copy(prefs = next) }
            prefsStore.save(next)
        }
    }

    fun applySyncedAccountsAndCookies(): Int {
        val oauthMap = WebCookieSync.parseOAuthBucket(syncClient.readRawBucketJson("secrets_oauth"))
        val ytCookies = WebCookieSync.parseCookieBucket(syncClient.readRawBucketJson("yt_cookies"))
        val twCookies = WebCookieSync.parseCookieBucket(syncClient.readRawBucketJson("twitch_cookies"))
        val kkCookies = WebCookieSync.parseCookieBucket(syncClient.readRawBucketJson("kick_cookies"))

        val allCookies = ArrayList<SyncedBrowserCookie>(ytCookies.size + twCookies.size + kkCookies.size)
        allCookies.addAll(ytCookies)
        allCookies.addAll(twCookies)
        allCookies.addAll(kkCookies)
        val applied = WebCookieSync.applyCookiesToWebView(allCookies)

        val cookiesByProvider = mapOf(
            "youtube" to ytCookies,
            "twitch" to twCookies,
            "kick" to kkCookies
        )
        val linked = buildList {
            for (prov in listOf("youtube", "twitch", "kick", "spotify")) {
                val oa = oauthMap[prov]
                val ck = cookiesByProvider[prov].orEmpty()
                if (oa == null && ck.isEmpty()) continue
                val name = oa?.displayName?.takeIf { it.isNotBlank() }
                    ?: WebCookieSync.extractDisplayNameFromCookies(prov, ck)
                add(
                    LinkedAccountInfo(
                        provider = prov,
                        displayName = name,
                        hasOAuth = oa != null,
                        hasWebSession = ck.isNotEmpty(),
                        cookieCount = ck.size
                    )
                )
            }
        }
        _uiState.update { it.copy(linkedAccounts = linked) }
        return applied
    }

    fun reapplySyncedBrowserCookies() {
        scope.launch(Dispatchers.IO) {
            val count = applySyncedAccountsAndCookies()
            postSnack(
                if (count > 0) "Applied $count synced browser cookies (YouTube / Twitch / Kick)."
                else "No synced browser sessions yet — sign in on Desktop Deck and sync."
            )
        }
    }

    fun getFileSubDelayMs(originUrl: String): Long {
        val k = resumeKeyFor(originUrl).lowercase()
        return _uiState.value.prefs.subDelaysMs[k] ?: 0L
    }

    fun setFileSubDelayMs(originUrl: String, delayMs: Long) {
        val k = resumeKeyFor(originUrl).lowercase()
        val clamped = delayMs.coerceIn(-3_600_000L, 3_600_000L)
        updatePreferences { p ->
            val map = p.subDelaysMs.toMutableMap()
            if (clamped == 0L) map.remove(k) else map[k] = clamped
            // Keep map bounded
            val trimmed = if (map.size > 300) map.entries.toList().takeLast(300).associate { it.key to it.value } else map
            p.copy(subDelaysMs = trimmed)
        }
    }

    fun setNowPlaying(np: NowPlayingState) {
        _uiState.update { it.copy(nowPlaying = np) }
    }

    fun isChannelUrl(url: String): Boolean {
        val clean = url.trim()
        if (clean.isBlank()) return false
        val lower = clean.lowercase()
        val plat = detectPlatform(clean)
        return when (plat) {
            "youtube" -> PlatformMetaClient.extractYouTubeVideoId(clean) == null &&
                (lower.contains("/@") || lower.contains("/channel/") || lower.contains("/c/") || lower.contains("/user/"))
            "twitch" -> PlatformMetaClient.extractTwitchLogin(clean) != null &&
                PlatformMetaClient.extractTwitchVodId(clean) == null &&
                !lower.contains("/clip/")
            "kick" -> PlatformMetaClient.extractKickSlug(clean) != null &&
                !lower.contains("/videos/") && !lower.contains("/video/")
            else -> false
        }
    }

    fun openChannelVods(url: String, title: String = "") {
        val clean = url.trim()
        if (clean.isBlank()) return
        val plat = detectPlatform(clean)
        val cachedAv = platformMetaClient.getCachedAvatar(clean)
            ?: _uiState.value.favorites.firstOrNull { it.url.equals(clean, ignoreCase = true) }?.avatarUrl
        val displayName = title.trim().ifBlank {
            platformMetaClient.getCachedChannelName(clean).orEmpty()
        }.ifBlank {
            when (plat) {
                "twitch" -> PlatformMetaClient.extractTwitchLogin(clean) ?: "Twitch Channel"
                "kick" -> PlatformMetaClient.extractKickSlug(clean) ?: "Kick Channel"
                else -> clean.substringAfterLast('/').removePrefix("@").ifBlank { "Channel" }
            }
        }
        val existingVods = _uiState.value.vods.filter {
            it.channelUrl.equals(clean, ignoreCase = true) ||
                (displayName.isNotBlank() && it.channelName.equals(displayName, ignoreCase = true) && it.platform == plat)
        }
        _uiState.update {
            it.copy(
                channelBrowser = ChannelBrowserSession(
                    url = clean,
                    name = displayName,
                    platform = plat,
                    avatarUrl = cachedAv,
                    vods = existingVods,
                    loading = true
                )
            )
        }
        refreshChannelBrowserVods(clean, displayName, plat)
    }

    fun refreshChannelBrowserVods(url: String, title: String, plat: String) {
        scope.launch(Dispatchers.IO) {
            val fav = SavedMediaItem(
                key = "$plat:$url",
                url = url,
                title = title,
                subtitle = plat,
                platform = plat,
                avatarUrl = platformMetaClient.getCachedAvatar(url)
            )
            val watchedMap = readJsonObject("deck_watched_v1")
            val resumeMap = readJsonObject("deck_resume_v1")
            val fetched = runCatching {
                platformMetaClient.fetchVodsForFavorites(listOf(fav)).map { v ->
                    val rk = resumeKeyFor(v.url)
                    val w = (watchedMap[rk] as? JsonObject)?.get("done")?.jsonPrimitive?.booleanOrNull == true
                    val res = (resumeMap[rk] as? JsonObject)?.get("t")?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L
                    v.copy(watched = w, resumeSec = res)
                }
            }.getOrDefault(emptyList())
            val av = fetched.firstOrNull { !it.avatarUrl.isNullOrBlank() }?.avatarUrl
                ?: platformMetaClient.getCachedAvatar(url)
            val resolvedName = fetched.firstOrNull { it.channelName.isNotBlank() }?.channelName ?: title
            _uiState.update { st ->
                val cur = st.channelBrowser ?: return@update st
                if (!cur.url.equals(url, ignoreCase = true)) return@update st
                st.copy(
                    channelBrowser = cur.copy(
                        name = resolvedName.ifBlank { cur.name },
                        avatarUrl = av ?: cur.avatarUrl,
                        vods = if (fetched.isNotEmpty()) fetched else cur.vods,
                        loading = false
                    )
                )
            }
        }
    }

    fun closeChannelVods() {
        _uiState.update { it.copy(channelBrowser = null) }
    }

    fun openEmbeddedPlayer(url: String, title: String, startSec: Long = 0L, forcePlayer: Boolean = false) {
        val clean = url.trim()
        if (clean.isBlank()) return
        val plat = detectPlatform(clean)
        if (!forcePlayer && isChannelUrl(clean)) {
            val live = _uiState.value.liveStatus[clean.lowercase()]
            val openLiveDirectly = live != null && live.isLive && (plat == "twitch" || plat == "kick")
            if (!openLiveDirectly) {
                openChannelVods(clean, title)
                return
            }
        }
        val t = title.ifBlank { clean }
        _uiState.update {
            it.copy(
                embeddedSession = EmbeddedSession(
                    url = clean,
                    title = t,
                    platform = plat,
                    startSec = startSec.coerceAtLeast(0L),
                    mode = "expanded"
                ),
                nowPlaying = NowPlayingState(
                    title = t,
                    subtitle = plat.replaceFirstChar { c -> c.uppercase() },
                    url = clean,
                    platform = plat,
                    thumbUrl = youtubeThumb(clean),
                    isNativeVideo = false
                )
            )
        }
    }

    fun setEmbeddedPlayerMode(mode: String) {
        _uiState.update { st ->
            val cur = st.embeddedSession ?: return@update st
            st.copy(embeddedSession = cur.copy(mode = mode))
        }
    }

    fun closeEmbeddedPlayer() {
        _uiState.update { st ->
            val cur = st.embeddedSession
            val clearNp = cur != null && st.nowPlaying?.url == cur.url
            st.copy(
                embeddedSession = null,
                nowPlaying = if (clearNp) null else st.nowPlaying
            )
        }
    }

    fun dismissNowPlaying() {
        _uiState.update { it.copy(nowPlaying = null, embeddedSession = null) }
    }

    fun clearSnack() {
        _uiState.update { it.copy(snackMessage = null) }
    }

    fun postSnack(msg: String) {
        _uiState.update { it.copy(snackMessage = msg) }
    }

    fun buildSetupJsonForExport(): String {
        val st = syncClient.currentStatus()
        if (!st.configured) return ""
        return """{"url":"${st.url}","email":"${st.email}"}"""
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
        _uiState.update {
            it.copy(
                peers = emptyList(),
                liveStatus = emptyMap(),
                nowPlaying = null,
                syncStatus = syncClient.currentStatus(),
                snackMessage = r.message
            )
        }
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
            if ("settings" in r.pulledBuckets || "layouts" in r.pulledBuckets || "resume" in r.pulledBuckets) {
                applySyncedSettingsFromBuckets()
            }
            applySyncedAccountsAndCookies()
            rebuildUiState()
            if ("history" in r.pulledBuckets || _uiState.value.peers.isEmpty()) {
                probeLanPeers()
            }
            if ("favorites" in r.pulledBuckets || _uiState.value.liveStatus.isEmpty()) {
                refreshLiveStatus()
            }
            warmMissingAvatarsAsync()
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
        fetchMissingPostersAsync()
    }

    suspend fun refreshLiveStatus() {
        val favs = _uiState.value.favorites
        if (favs.none { it.platform == "twitch" || it.platform == "kick" || it.platform == "youtube" }) return
        _uiState.update { it.copy(checkingLive = true) }
        val map = platformMetaClient.checkFavoritesLiveStatus(favs)
        _uiState.update { it.copy(liveStatus = map, checkingLive = false) }
        if (map.values.any { !it.avatarUrl.isNullOrBlank() }) {
            rebuildUiState()
        }
    }

    suspend fun refreshVods(force: Boolean = false) {
        if (!force && _uiState.value.vods.isNotEmpty()) return
        val favs = _uiState.value.favorites
        if (favs.isEmpty()) {
            _uiState.update { it.copy(vods = emptyList(), loadingVods = false) }
            return
        }
        _uiState.update { it.copy(loadingVods = true) }
        val watchedMap = readJsonObject("deck_watched_v1")
        val resumeMap = readJsonObject("deck_resume_v1")
        val fetched = platformMetaClient.fetchVodsForFavorites(favs).map { v ->
            val rk = resumeKeyFor(v.url)
            val w = (watchedMap[rk] as? JsonObject)?.get("done")?.jsonPrimitive?.booleanOrNull == true
            val res = (resumeMap[rk] as? JsonObject)?.get("t")?.jsonPrimitive?.doubleOrNull?.toLong() ?: 0L
            v.copy(watched = w, resumeSec = res)
        }
        _uiState.update { it.copy(vods = fetched, loadingVods = false) }
        rebuildUiState()
    }

    suspend fun searchYouTubeOnline(query: String, liveOnly: Boolean = false): List<DiscoveryItem> =
        platformMetaClient.searchYouTubeOnline(query, liveOnly)

    suspend fun browseTwitchLive(query: String = ""): List<DiscoveryItem> =
        platformMetaClient.browseTwitchLive(query)

    suspend fun browseKickLive(query: String = ""): List<DiscoveryItem> =
        platformMetaClient.browseKickLive(query)

    suspend fun runNetworkHealthProbe(connectionType: String = "Online") {
        _uiState.update { it.copy(testingNetwork = true) }
        val res = platformMetaClient.runNetworkHealthProbe(connectionType)
        _uiState.update { it.copy(networkHealth = res, testingNetwork = false) }
    }

    fun getShowIntroSec(showName: String): Int {
        val k = showName.trim().lowercase()
        if (k.isBlank()) return 85
        return _uiState.value.prefs.showIntroSec[k] ?: 85
    }

    fun setShowIntroSec(showName: String, sec: Int) {
        val k = showName.trim().lowercase()
        if (k.isBlank()) return
        val clamped = sec.coerceIn(15, 300)
        updatePreferences { p ->
            val map = p.showIntroSec.toMutableMap()
            map[k] = clamped
            p.copy(showIntroSec = map)
        }
        postSnack("Saved ${clamped}s intro marker for $showName.")
    }

    fun addMoment(
        url: String,
        title: String,
        timeSec: Long,
        note: String = "",
        channel: String = "",
        episodeId: String? = null
    ) {
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val arr = readJsonArray("deck_moments_v1").toMutableList()
            val id = "m-${System.currentTimeMillis()}-${(100..999).random()}"
            val obj = JsonObject(
                buildMap {
                    put("id", JsonPrimitive(id))
                    put("url", JsonPrimitive(cleanUrl))
                    put("title", JsonPrimitive(title.ifBlank { cleanUrl }))
                    put("channel", JsonPrimitive(channel))
                    put("plat", JsonPrimitive(detectPlatform(cleanUrl)))
                    put("t", JsonPrimitive(timeSec.coerceAtLeast(0L)))
                    put("note", JsonPrimitive(note.trim()))
                    put("at", JsonPrimitive(System.currentTimeMillis()))
                    if (!episodeId.isNullOrBlank()) put("episodeId", JsonPrimitive(episodeId))
                }
            )
            arr.add(0, obj)
            syncClient.writeLocalKey("deck_moments_v1", JsonArray(arr.take(400)).toString())
            rebuildUiState()
            postSnack("Saved moment at ${formatMomentSec(timeSec)}.")
            scheduleDebouncedSync()
        }
    }

    fun deleteMoment(momentId: String) {
        scope.launch(Dispatchers.Default) {
            val arr = readJsonArray("deck_moments_v1").filterNot {
                (it as? JsonObject)?.get("id")?.jsonPrimitive?.contentOrNull == momentId
            }
            syncClient.writeLocalKey("deck_moments_v1", JsonArray(arr).toString())
            rebuildUiState()
            postSnack("Deleted moment.")
            scheduleDebouncedSync()
        }
    }

    private fun parseMoments(): List<VideoMoment> {
        val arr = readJsonArray("deck_moments_v1")
        return arr.mapNotNull { el ->
            val o = el as? JsonObject ?: return@mapNotNull null
            val id = o["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            val url = o["url"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
            VideoMoment(
                id = id,
                url = url,
                title = o["title"]?.jsonPrimitive?.contentOrNull ?: url,
                channel = o["channel"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                platform = o["plat"]?.jsonPrimitive?.contentOrNull ?: detectPlatform(url),
                timeSec = o["t"]?.jsonPrimitive?.longOrNull ?: 0L,
                note = o["note"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                createdAt = o["at"]?.jsonPrimitive?.longOrNull ?: 0L,
                episodeId = o["episodeId"]?.jsonPrimitive?.contentOrNull
            )
        }.sortedByDescending { it.createdAt }
    }

    private fun formatMomentSec(sec: Long): String {
        val s = sec.coerceAtLeast(0L)
        val h = s / 3600L
        val m = (s % 3600L) / 60L
        val r = s % 60L
        return if (h > 0L) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
    }

    suspend fun fetchYouTubeVideoDetails(videoId: String): VideoDetails =
        platformMetaClient.fetchYouTubeVideoDetails(videoId)

    suspend fun resolveKickPlaybackUrl(url: String): String? =
        platformMetaClient.resolveKickPlaybackUrl(url)

    fun toggleWatchedOnline(url: String) {
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val rk = resumeKeyFor(cleanUrl)
            val map = readJsonObject("deck_watched_v1").toMutableMap()
            val prev = (map[rk] as? JsonObject)?.get("done")?.jsonPrimitive?.booleanOrNull == true
            val nextDone = !prev
            map[rk] = JsonObject(
                mapOf(
                    "done" to JsonPrimitive(nextDone),
                    "u" to JsonPrimitive(cleanUrl),
                    "at" to JsonPrimitive(System.currentTimeMillis())
                )
            )
            syncClient.writeLocalKey("deck_watched_v1", JsonObject(map).toString())
            _uiState.update { st ->
                st.copy(vods = st.vods.map { v -> if (v.url.equals(cleanUrl, true)) v.copy(watched = nextDone) else v })
            }
            rebuildUiState()
            postSnack(if (nextDone) "Marked watched." else "Marked unwatched.")
            scheduleDebouncedSync()
        }
    }

    fun renamePeer(peerId: String, rawDeviceName: String, newAlias: String) {
        val clean = newAlias.replace(Regex("[\\r\\n\\t]+"), " ").trim().take(40)
        scope.launch(Dispatchers.Default) {
            val map = readJsonObject("deck_device_aliases_v1").toMutableMap()
            val k1 = peerId.trim().lowercase()
            if (clean.isBlank()) {
                map.remove(k1)
            } else {
                val rec = JsonObject(
                    mapOf(
                        "name" to JsonPrimitive(clean),
                        "updatedAt" to JsonPrimitive(System.currentTimeMillis())
                    )
                )
                if (k1.isNotBlank()) map[k1] = rec
            }
            syncClient.writeLocalKey("deck_device_aliases_v1", JsonObject(map).toString())
            probeLanPeers()
            postSnack(if (clean.isBlank()) "Reset PC name." else "Renamed PC to $clean.")
            scheduleDebouncedSync()
        }
    }

    fun removeOfflinePeer(peerId: String) {
        val pid = peerId.trim()
        if (pid.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val map = readJsonObject("deck_lan_peers_v1").toMutableMap()
            map[pid] = JsonObject(
                mapOf(
                    "peerId" to JsonPrimitive(pid),
                    "deleted" to JsonPrimitive(true),
                    "updatedAt" to JsonPrimitive(System.currentTimeMillis())
                )
            )
            syncClient.writeLocalKey("deck_lan_peers_v1", JsonObject(map).toString())
            _uiState.update { st -> st.copy(peers = st.peers.filterNot { it.peerId == pid }) }
            postSnack("Removed offline PC from list.")
            scheduleDebouncedSync()
        }
    }

    fun clearAppCaches() {
        scope.launch(Dispatchers.IO) {
            val root = cacheRootDir ?: return@launch
            val coilDir = File(root, "coil_images")
            val tvCache = File(root, "tvmaze_cache.json")
            val avCache = File(root, "avatar_cache.json")
            runCatching { coilDir.deleteRecursively() }
            runCatching { tvCache.delete() }
            runCatching { avCache.delete() }
            rebuildUiState()
            postSnack("Cleared image & poster cache.")
        }
    }

    private fun fetchMissingPostersAsync() {
        val shows = _uiState.value.shows.filter { it.posterUrl.isNullOrBlank() }
        val movies = _uiState.value.movies.filter { it.posterUrl.isNullOrBlank() }
        if (shows.isEmpty() && movies.isEmpty()) return
        scope.launch(Dispatchers.IO) {
            var anyFetched = false
            for (s in shows.take(20)) {
                val res = tvMazeClient.fetchPoster(s.name)
                if (res != null && res.posterUrl.isNotBlank()) anyFetched = true
            }
            for (m in movies.take(20)) {
                val res = tvMazeClient.fetchMoviePoster(m.title)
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
            val threshold = (_uiState.value.prefs.watchedThresholdPct.coerceIn(50, 99)) / 100.0
            val finished = durSec > 30L && posSec >= (durSec * threshold).toLong()

            val resMap = readJsonObject("deck_resume_v1").toMutableMap()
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

            val wMap = readJsonObject("deck_watched_v1").toMutableMap()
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

            _uiState.update { st ->
                val np = st.nowPlaying
                if (np != null && np.url.equals(originUrl, true)) {
                    st.copy(nowPlaying = np.copy(resumeSec = posSec, durationSec = durSec))
                } else st
            }

            rebuildUiState()
            scheduleDebouncedSync()
        }
    }

    fun resetProgress(originUrl: String) {
        if (originUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val key = resumeKeyFor(originUrl)
            val resMap = readJsonObject("deck_resume_v1").toMutableMap()
            resMap.remove(key)
            resMap.remove(originUrl)
            syncClient.writeLocalKey("deck_resume_v1", JsonObject(resMap).toString())
            rebuildUiState()
            postSnack("Reset resume progress.")
            scheduleDebouncedSync()
        }
    }

    fun toggleWatched(originUrl: String, currentlyWatched: Boolean) {
        if (originUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val key = resumeKeyFor(originUrl)
            val now = System.currentTimeMillis()
            val wMap = readJsonObject("deck_watched_v1").toMutableMap()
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
            val resolved = if (title.isBlank()) platformMetaClient.resolveLinkMetadata(cleanUrl) else null
            val finalTitle = title.ifBlank { resolved?.title ?: cleanUrl }
            val raw = syncClient.readLocalKey("deck_yt_queue_v1").orEmpty()
            val obj = runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }.getOrNull()
            val items = (obj?.get("items") as? JsonArray)?.toMutableList() ?: mutableListOf()
            if (items.none { SyncMerge.itemKey(it).equals(cleanUrl, ignoreCase = true) }) {
                val now = System.currentTimeMillis()
                items.add(
                    0,
                    JsonObject(
                        buildMap {
                            put("url", JsonPrimitive(cleanUrl))
                            put("label", JsonPrimitive(finalTitle))
                            if (!resolved?.channel.isNullOrBlank()) put("channel", JsonPrimitive(resolved!!.channel))
                            if (!resolved?.thumbUrl.isNullOrBlank()) put("thumb", JsonPrimitive(resolved!!.thumbUrl!!))
                            put("addedAt", JsonPrimitive(now))
                        }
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
                postSnack("Saved \"$finalTitle\" to Library.")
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
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val resolved = if (title.isBlank()) platformMetaClient.resolveLinkMetadata(cleanUrl) else null
            val finalTitle = title.ifBlank { resolved?.title ?: cleanUrl }
            val raw = syncClient.readLocalKey("deck_play_queue_v1").orEmpty()
            val obj = runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }.getOrNull()
            val items = (obj?.get("items") as? JsonArray)?.toMutableList() ?: mutableListOf()
            if (items.none { SyncMerge.itemKey(it).equals(cleanUrl, ignoreCase = true) }) {
                items.add(
                    JsonObject(
                        mapOf(
                            "url" to JsonPrimitive(cleanUrl),
                            "label" to JsonPrimitive(finalTitle),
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
                removeTombstone("deck_cs_del_queue_v1", cleanUrl)
                rebuildUiState()
                postSnack("Added to Play Queue.")
                scheduleDebouncedSync()
            }
        }
    }

    fun removeFromQueue(url: String) {
        scope.launch(Dispatchers.Default) {
            val raw = syncClient.readLocalKey("deck_play_queue_v1").orEmpty()
            val obj = runCatching { SyncMerge.json.parseToJsonElement(raw).jsonObject }.getOrNull() ?: return@launch
            val items = (obj["items"] as? JsonArray)?.filterNot {
                SyncMerge.itemKey(it).equals(url, ignoreCase = true)
            } ?: return@launch
            val next = JsonObject(
                mapOf(
                    "items" to JsonArray(items),
                    "index" to JsonPrimitive((obj["index"]?.jsonPrimitive?.intOrNull ?: 0).coerceAtMost((items.size - 1).coerceAtLeast(0)))
                )
            )
            syncClient.writeLocalKey("deck_play_queue_v1", next.toString())
            recordTombstone("deck_cs_del_queue_v1", url)
            rebuildUiState()
            postSnack("Removed from Queue.")
            scheduleDebouncedSync()
        }
    }

    fun toggleFavorite(url: String, title: String) {
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val arr = readJsonArray("deck_favorites_v1").toMutableList()
            val idx = arr.indexOfFirst { SyncMerge.itemKey(it).equals(cleanUrl, ignoreCase = true) }
            if (idx >= 0) {
                arr.removeAt(idx)
                syncClient.writeLocalKey("deck_favorites_v1", JsonArray(arr).toString())
                recordTombstone("deck_cs_del_favorites_v1", cleanUrl)
                rebuildUiState()
                postSnack("Removed from Favorites.")
            } else {
                val resolved = if (title.isBlank()) platformMetaClient.resolveLinkMetadata(cleanUrl) else null
                val finalTitle = title.ifBlank { resolved?.title ?: cleanUrl }
                arr.add(
                    0,
                    JsonObject(
                        mapOf(
                            "url" to JsonPrimitive(cleanUrl),
                            "label" to JsonPrimitive(finalTitle),
                            "plat" to JsonPrimitive(detectPlatform(cleanUrl)),
                            "addedAt" to JsonPrimitive(System.currentTimeMillis())
                        )
                    )
                )
                syncClient.writeLocalKey("deck_favorites_v1", JsonArray(arr).toString())
                removeTombstone("deck_cs_del_favorites_v1", cleanUrl)
                rebuildUiState()
                postSnack("Added to Favorites.")
            }
            scheduleDebouncedSync()
        }
    }

    fun toggleWatchLater(url: String, title: String) {
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val arr = readJsonArray("deck_watchlater_v1").toMutableList()
            val idx = arr.indexOfFirst { SyncMerge.itemKey(it).equals(cleanUrl, ignoreCase = true) }
            if (idx >= 0) {
                arr.removeAt(idx)
                syncClient.writeLocalKey("deck_watchlater_v1", JsonArray(arr).toString())
                recordTombstone("deck_cs_del_watchlater_v1", cleanUrl)
                rebuildUiState()
                postSnack("Removed from Watch Later.")
            } else {
                val resolved = if (title.isBlank()) platformMetaClient.resolveLinkMetadata(cleanUrl) else null
                val finalTitle = title.ifBlank { resolved?.title ?: cleanUrl }
                arr.add(
                    0,
                    JsonObject(
                        mapOf(
                            "url" to JsonPrimitive(cleanUrl),
                            "label" to JsonPrimitive(finalTitle),
                            "addedAt" to JsonPrimitive(System.currentTimeMillis())
                        )
                    )
                )
                syncClient.writeLocalKey("deck_watchlater_v1", JsonArray(arr).toString())
                removeTombstone("deck_cs_del_watchlater_v1", cleanUrl)
                rebuildUiState()
                postSnack("Saved to Watch Later.")
            }
            scheduleDebouncedSync()
        }
    }

    fun createPlaylist(name: String) {
        val clean = name.trim().take(60)
        if (clean.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val map = readJsonObject("deck_playlists_v1").toMutableMap()
            if (!map.containsKey(clean)) {
                map[clean] = JsonArray(emptyList())
                syncClient.writeLocalKey("deck_playlists_v1", JsonObject(map).toString())
                rebuildUiState()
                postSnack("Created playlist \"$clean\".")
                scheduleDebouncedSync()
            }
        }
    }

    fun addToPlaylist(playlistName: String, url: String, title: String) {
        val cleanPl = playlistName.trim()
        val cleanUrl = url.trim()
        if (cleanPl.isBlank() || cleanUrl.isBlank()) return
        scope.launch(Dispatchers.Default) {
            val map = readJsonObject("deck_playlists_v1").toMutableMap()
            val list = (map[cleanPl] as? JsonArray)?.toMutableList() ?: mutableListOf()
            if (list.none { SyncMerge.itemKey(it).equals(cleanUrl, ignoreCase = true) }) {
                list.add(
                    JsonObject(
                        mapOf(
                            "url" to JsonPrimitive(cleanUrl),
                            "label" to JsonPrimitive(title.ifBlank { cleanUrl }),
                            "addedAt" to JsonPrimitive(System.currentTimeMillis())
                        )
                    )
                )
                map[cleanPl] = JsonArray(list)
                syncClient.writeLocalKey("deck_playlists_v1", JsonObject(map).toString())
                rebuildUiState()
                postSnack("Added to \"$cleanPl\".")
                scheduleDebouncedSync()
            }
        }
    }

    fun removeFromPlaylist(playlistName: String, url: String) {
        scope.launch(Dispatchers.Default) {
            val map = readJsonObject("deck_playlists_v1").toMutableMap()
            val list = (map[playlistName] as? JsonArray)?.filterNot {
                SyncMerge.itemKey(it).equals(url, ignoreCase = true)
            } ?: return@launch
            map[playlistName] = JsonArray(list)
            syncClient.writeLocalKey("deck_playlists_v1", JsonObject(map).toString())
            rebuildUiState()
            postSnack("Removed from \"$playlistName\".")
            scheduleDebouncedSync()
        }
    }

    fun deletePlaylist(playlistName: String) {
        scope.launch(Dispatchers.Default) {
            val map = readJsonObject("deck_playlists_v1").toMutableMap()
            if (map.remove(playlistName) != null) {
                syncClient.writeLocalKey("deck_playlists_v1", JsonObject(map).toString())
                rebuildUiState()
                postSnack("Deleted playlist \"$playlistName\".")
                scheduleDebouncedSync()
            }
        }
    }

    /**
     * Universal cross-platform search across TV Shows, Episodes, Movies, Saved Library,
     * Play Queue, Favorites, Watch Later, Playlists, and Watch History.
     */
    suspend fun searchAll(rawQuery: String): List<SearchResultItem> = withContext(Dispatchers.Default) {
        val q = rawQuery.trim().lowercase()
        if (q.isEmpty()) return@withContext emptyList()
        val st = _uiState.value
        val out = ArrayList<SearchResultItem>(64)

        for (s in st.shows) {
            if (s.name.lowercase().contains(q)) {
                val firstEp = s.episodes.firstOrNull { !it.watched } ?: s.episodes.firstOrNull()
                out.add(
                    SearchResultItem(
                        id = "show:${s.key}",
                        category = "tv",
                        title = s.name,
                        subtitle = "${s.episodes.size} eps · ${s.onlinePeerNames.joinToString(", ").ifBlank { "Offline" }}",
                        url = firstEp?.originUrl.orEmpty(),
                        platform = "local",
                        thumbUrl = s.posterUrl,
                        episodeId = firstEp?.id,
                        badge = "TV SHOW"
                    )
                )
            }
            for (ep in s.episodes) {
                if (ep.title.lowercase().contains(q) || ep.epTag.lowercase().contains(q) || ep.fileName.lowercase().contains(q)) {
                    out.add(
                        SearchResultItem(
                            id = "ep:${ep.id}",
                            category = "tv",
                            title = "${ep.epTag} · ${ep.title}".trimStart(' ', '·'),
                            subtitle = "${ep.show} · ${if (ep.localPath != null) "Offline" else ep.peerName ?: "PC"}",
                            url = ep.originUrl,
                            platform = "local",
                            thumbUrl = ep.thumbUrl ?: s.posterUrl,
                            episodeId = ep.id,
                            badge = if (ep.localPath != null) "OFFLINE" else "STREAM"
                        )
                    )
                }
            }
        }

        for (m in st.movies) {
            if (m.title.lowercase().contains(q) || m.fileName.lowercase().contains(q)) {
                out.add(
                    SearchResultItem(
                        id = "mov:${m.id}",
                        category = "movie",
                        title = m.title,
                        subtitle = if (m.localPath != null) "Offline movie" else "Stream · ${m.peerName ?: "PC"}",
                        url = m.originUrl,
                        platform = "local",
                        thumbUrl = m.thumbUrl,
                        episodeId = m.id,
                        badge = "MOVIE"
                    )
                )
            }
        }

        fun scanSaved(list: List<SavedMediaItem>, cat: String, badge: String) {
            for (it in list) {
                if (it.title.lowercase().contains(q) || it.subtitle.lowercase().contains(q) || it.url.lowercase().contains(q)) {
                    out.add(
                        SearchResultItem(
                            id = "$cat:${it.key}",
                            category = cat,
                            title = it.title,
                            subtitle = it.subtitle,
                            url = it.url,
                            platform = it.platform,
                            thumbUrl = it.thumbUrl,
                            badge = badge
                        )
                    )
                }
            }
        }
        scanSaved(st.library, "library", "LIBRARY")
        scanSaved(st.queue, "queue", "QUEUE")
        scanSaved(st.favorites, "favorites", "FAVORITE")
        scanSaved(st.watchLater, "playlists", "WATCH LATER")
        for (pl in st.playlists) {
            for (it in pl.items) {
                if (it.title.lowercase().contains(q) || pl.name.lowercase().contains(q)) {
                    out.add(
                        SearchResultItem(
                            id = "pl:${pl.name}:${it.key}",
                            category = "playlists",
                            title = it.title,
                            subtitle = "Playlist · ${pl.name}",
                            url = it.url,
                            platform = it.platform,
                            thumbUrl = it.thumbUrl,
                            badge = "PLAYLIST"
                        )
                    )
                }
            }
        }
        for (h in st.history) {
            if (h.title.lowercase().contains(q) || h.channel.lowercase().contains(q)) {
                out.add(
                    SearchResultItem(
                        id = "hist:${h.key}",
                        category = "history",
                        title = h.title,
                        subtitle = listOf(h.channel, h.platform.uppercase()).filter { it.isNotBlank() }.joinToString(" · "),
                        url = h.url,
                        platform = h.platform,
                        thumbUrl = h.thumbUrl,
                        badge = "HISTORY"
                    )
                )
            }
        }
        out.distinctBy { it.id }.take(80)
    }

    private fun recordTombstone(delKey: String, itemUrl: String) {
        val map = readJsonObject(delKey).toMutableMap()
        map[itemUrl] = JsonPrimitive(System.currentTimeMillis())
        syncClient.writeLocalKey(delKey, JsonObject(map).toString())
    }

    private fun removeTombstone(delKey: String, itemUrl: String) {
        val map = readJsonObject(delKey).toMutableMap()
        if (map.remove(itemUrl) != null) {
            syncClient.writeLocalKey(delKey, JsonObject(map).toString())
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

    private suspend fun rebuildUiState() = rebuildMutex.withLock {
        withContext(Dispatchers.Default) {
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
                val cachedMovie = tvMazeClient.getCachedMovie(ep.title)?.takeUnless { it.miss }
                movies.add(if (cachedMovie != null && cachedMovie.posterUrl.isNotBlank()) ep.copy(posterUrl = cachedMovie.posterUrl) else ep)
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

        val library = parseSavedList("deck_yt_queue_v1", resumeMap, watchedMap, isWrapperObject = true)
        val queue = parseSavedList("deck_play_queue_v1", resumeMap, watchedMap, isWrapperObject = true)
        val favorites = parseSavedList("deck_favorites_v1", resumeMap, watchedMap, isWrapperObject = false)
        val watchLater = parseSavedList("deck_watchlater_v1", resumeMap, watchedMap, isWrapperObject = false)
        val playlists = parsePlaylists(resumeMap, watchedMap)
        val moments = parseMoments()
        val history = parseHistory()
        val stats = computeHistoryStats(history, shows)
        val continueList = buildContinueWatching(resumeMap, allEps)
        val cacheBytes = computeCacheBytes()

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
                moments = moments,
                history = history,
                historyStats = stats,
                downloadedFiles = downloaded,
                downloadedBytesTotal = downloaded.sumOf { d -> d.size },
                cacheBytes = cacheBytes
            )
        }
        }
    }

    private fun computeCacheBytes(): Long {
        val root = cacheRootDir ?: return 0L
        fun dirSize(f: File): Long {
            if (!f.exists()) return 0L
            if (f.isFile) return f.length()
            return f.listFiles()?.sumOf { dirSize(it) } ?: 0L
        }
        return dirSize(File(root, "coil_images")) +
            dirSize(File(root, "tvmaze_cache.json")) +
            dirSize(File(root, "avatar_cache.json"))
    }

    private fun resolveKnownAvatar(url: String, channel: String, platform: String): String? {
        val st = _uiState.value.liveStatus
        val live = (st[url.lowercase()] ?: st[url])?.avatarUrl?.takeIf { PlatformMetaClient.isValidAvatarUrl(it) }
        if (live != null) return live
        val cached = platformMetaClient.getCachedAvatar(url)?.takeIf { PlatformMetaClient.isValidAvatarUrl(it) }
        if (cached != null) return cached
        if (channel.isNotBlank()) {
            val tv = tvMazeClient.getCached(channel)?.takeUnless { it.miss }?.posterUrl?.takeIf { it.isNotBlank() }
            if (tv != null) return tv
        }
        return null
    }

    private var avatarWarmJob: Job? = null

    private fun warmMissingAvatarsAsync() {
        if (!startBackgroundLoops) return
        if (avatarWarmJob?.isActive == true) return
        avatarWarmJob = scope.launch(Dispatchers.IO) {
            val st = _uiState.value
            val candidates = LinkedHashMap<String, String>()
            fun consider(url: String, plat: String, avatar: String?) {
                if (PlatformMetaClient.isValidAvatarUrl(avatar)) return
                if (url.isBlank() || !url.startsWith("http")) return
                if (plat != "youtube" && plat != "twitch" && plat != "kick") return
                if (platformMetaClient.getCachedAvatar(url) != null) return
                candidates.putIfAbsent(url, plat)
            }
            st.library.take(20).forEach { consider(it.url, it.platform, it.avatarUrl) }
            st.favorites.forEach { consider(it.url, it.platform, it.avatarUrl) }
            st.queue.take(12).forEach { consider(it.url, it.platform, it.avatarUrl) }
            st.watchLater.take(12).forEach { consider(it.url, it.platform, it.avatarUrl) }
            st.historyStats.topChannels.forEach { consider(it.url, it.platform, it.avatarUrl) }
            st.history.take(20).forEach { consider(it.url, it.platform, it.avatarUrl) }
            if (candidates.isEmpty()) return@launch
            // Resolve in parallel batches of 4 and refresh UI after each batch so avatars appear within ~1-2s
            for (chunk in candidates.entries.take(36).chunked(4)) {
                var batchUpdated = 0
                coroutineScope {
                    val hits = chunk.map { (url, plat) ->
                        async(Dispatchers.IO) {
                            runCatching { platformMetaClient.resolveChannelAvatar(url, plat) }.getOrNull()
                        }
                    }.awaitAll()
                    batchUpdated = hits.count { !it.isNullOrBlank() }
                }
                if (batchUpdated > 0) rebuildUiState()
            }
        }
    }

    private fun computeHistoryStats(
        history: List<HistoryRow>,
        shows: List<TvShowGroup> = emptyList()
    ): HistoryStatsSummary {
        if (history.isEmpty()) return HistoryStatsSummary()
        var total = 0L
        val byPlat = HashMap<String, Long>()
        val byChanMs = HashMap<String, Long>()
        val byChanPlat = HashMap<String, HashMap<String, Long>>()
        val byChanUrl = HashMap<String, String>()
        val byChanAvatar = HashMap<String, String>()
        val showPosters = shows.associate { it.name.lowercase() to it.posterUrl }
        for (h in history) {
            val ms = h.watchMs.coerceAtLeast(0L)
            total += ms
            val p = h.platform.ifBlank { "other" }
            byPlat[p] = (byPlat[p] ?: 0L) + ms
            val ch = h.channel.ifBlank { h.title.take(32) }
            if (ch.isNotBlank() && ms > 0L) {
                byChanMs[ch] = (byChanMs[ch] ?: 0L) + ms
                val pm = byChanPlat.getOrPut(ch) { HashMap() }
                pm[p] = (pm[p] ?: 0L) + ms
                if (h.url.isNotBlank() && !byChanUrl.containsKey(ch)) byChanUrl[ch] = h.url
                if (!h.avatarUrl.isNullOrBlank() && !byChanAvatar.containsKey(ch)) byChanAvatar[ch] = h.avatarUrl
            }
        }
        val top = byChanMs.entries
            .sortedByDescending { it.value }
            .take(5)
            .map { (ch, ms) ->
                val domPlat = byChanPlat[ch]?.maxByOrNull { it.value }?.key ?: "other"
                val repUrl = byChanUrl[ch].orEmpty()
                val av = byChanAvatar[ch]
                    ?: showPosters[ch.lowercase()]
                    ?: resolveKnownAvatar(repUrl, ch, domPlat)
                ChannelStat(
                    name = ch,
                    watchMs = ms,
                    platform = domPlat,
                    url = repUrl,
                    avatarUrl = av
                )
            }
        return HistoryStatsSummary(
            totalWatchMs = total,
            totalEntries = history.size,
            platformMs = byPlat.toList().sortedByDescending { it.second }.toMap(),
            topChannels = top
        )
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
            if (plat == "local" && ep == null) continue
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
                    episodeId = ep?.id,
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
        var avatar: String? = null
        var addedAt = 0L
        var publishedAt = 0L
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
            avatar = el["avatar"]?.jsonPrimitive?.contentOrNull ?: el["avatarUrl"]?.jsonPrimitive?.contentOrNull
            addedAt = el["addedAt"]?.jsonPrimitive?.longOrNull ?: el["updatedAt"]?.jsonPrimitive?.longOrNull ?: 0L
            publishedAt = el["publishedAt"]?.jsonPrimitive?.longOrNull
                ?: el["dateMs"]?.jsonPrimitive?.longOrNull
                ?: el["pubMs"]?.jsonPrimitive?.longOrNull
                ?: 0L
            sub = el["channel"]?.jsonPrimitive?.contentOrNull ?: el["author"]?.jsonPrimitive?.contentOrNull ?: ""
        } else {
            return null
        }
        if (url.isBlank()) return null
        val rk = resumeKeyFor(url)
        val resObj = resumeMap[rk] as? JsonObject
        val wObj = watchedMap[rk] as? JsonObject
        val plat = detectPlatform(url)
        val cachedChan = platformMetaClient.getCachedChannelName(url).orEmpty()
        val effectiveSub = sub.ifBlank { cachedChan }.ifBlank { plat.replaceFirstChar { it.uppercase() } }
        val resolvedAvatar = avatar?.takeIf { PlatformMetaClient.isValidAvatarUrl(it) }
            ?: resolveKnownAvatar(url, effectiveSub, plat)
        return SavedMediaItem(
            key = rk.ifBlank { url },
            url = url,
            title = title.ifBlank { url },
            subtitle = effectiveSub,
            platform = plat,
            thumbUrl = thumb ?: youtubeThumb(url),
            avatarUrl = resolvedAvatar,
            addedAt = addedAt,
            publishedAt = publishedAt,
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
                        val av = eo["avatar"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                            ?: resolveKnownAvatar(url, ch, plat)
                        val prev = byUrl[url]
                        if (prev == null) {
                            byUrl[url] = HistoryRow(url, url, cleanMediaTitle(title), ch, plat, ms, last, youtubeThumb(url), av)
                        } else {
                            byUrl[url] = prev.copy(
                                watchMs = prev.watchMs + ms,
                                lastAt = maxOf(prev.lastAt, last),
                                avatarUrl = prev.avatarUrl ?: av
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
                val ch = eo["channel"]?.jsonPrimitive?.contentOrNull.orEmpty()
                val plat = eo["plat"]?.jsonPrimitive?.contentOrNull ?: detectPlatform(url)
                val av = eo["avatar"]?.jsonPrimitive?.contentOrNull?.takeIf { it.isNotBlank() }
                    ?: resolveKnownAvatar(url, ch, plat)
                rows.add(
                    HistoryRow(
                        key = url,
                        url = url,
                        title = cleanMediaTitle(eo["title"]?.jsonPrimitive?.contentOrNull ?: url),
                        channel = ch,
                        platform = plat,
                        watchMs = eo["ms"]?.jsonPrimitive?.longOrNull ?: 0L,
                        lastAt = eo["at"]?.jsonPrimitive?.longOrNull ?: eo["ts"]?.jsonPrimitive?.longOrNull ?: 0L,
                        thumbUrl = youtubeThumb(url),
                        avatarUrl = av
                    )
                )
            }
        }
        return rows.sortedByDescending { it.lastAt }.take(200)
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

    private fun readJsonArray(key: String): JsonArray {
        val raw = syncClient.readLocalKey(key) ?: return JsonArray(emptyList())
        return runCatching { SyncMerge.json.parseToJsonElement(raw).jsonArray }
            .getOrDefault(JsonArray(emptyList()))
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

        fun detectPlatform(url: String): String {
            val resolved = PlatformMetaClient.unwrapDestinyBigscreen(url)
            return when {
                resolved.contains("youtube.com", true) || resolved.contains("youtu.be", true) -> "youtube"
                resolved.contains("twitch.tv", true) -> "twitch"
                resolved.contains("kick.com", true) -> "kick"
                resolved.contains("linkers.ooo", true) -> "linkers"
                resolved.contains("spotify.com", true) -> "spotify"
                resolved.contains("twitter.com", true) || resolved.contains("x.com/", true) -> "x"
                url.contains("destiny.gg", true) -> "dgg"
                resolved.contains("rumble.com", true) -> "rumble"
                SyncMerge.isLocalMediaUrl(url) -> "local"
                else -> "web"
            }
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
