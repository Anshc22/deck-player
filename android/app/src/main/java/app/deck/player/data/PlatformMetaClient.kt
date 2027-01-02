package app.deck.player.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

data class ResolvedLinkMeta(
    val title: String,
    val channel: String = "",
    val authorUrl: String = "",
    val thumbUrl: String? = null
)

@Serializable
data class CachedAvatarEntry(
    val url: String = "",
    val channelName: String = "",
    val fetchedAt: Long = 0L,
    val miss: Boolean = false
)

/**
 * Key-free metadata, disk-cached channel avatar/name resolver, live-channel checker
 * (YouTube, Twitch, Kick), VOD Browser fetcher, and YouTube chapter/details extractor.
 * Matches Desktop Deck's `main-modules/discovery.js` (`CONSENT=YES+1; SOCS=CAI`,
 * Twitch GQL, Kick `DeckPlayer/1.0`). Runs strictly on Dispatchers.IO.
 */
class PlatformMetaClient(
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(7, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .followRedirects(true)
        .build(),
    private val avatarCacheFile: File? = null
) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val twitchClientId = "kimne78kx3ncx6brgo4mv6wki5h1ko"
    private val avatarCache = ConcurrentHashMap<String, CachedAvatarEntry>()
    private val avatarTtlMs = 14L * 86_400_000L
    private val missTtlMs = 2L * 3_600_000L

    init {
        loadAvatarCache()
    }

    private fun loadAvatarCache() {
        val f = avatarCacheFile ?: return
        if (!f.exists()) return
        runCatching {
            val map = SyncMerge.json.decodeFromString<Map<String, CachedAvatarEntry>>(f.readText(StandardCharsets.UTF_8))
            // Evict any previously cached Google consent "G" icons or invalid URLs
            for ((k, v) in map) {
                if (v.url.isNotBlank() && !isValidAvatarUrl(v.url)) continue
                avatarCache[k] = v
            }
        }
    }

    private fun saveAvatarCache() {
        val f = avatarCacheFile ?: return
        runCatching {
            f.parentFile?.mkdirs()
            f.writeText(SyncMerge.json.encodeToString(avatarCache.toMap()), StandardCharsets.UTF_8)
        }
    }

    fun getCachedAvatar(key: String): String? {
        val clean = key.trim().lowercase()
        if (clean.isBlank()) return null
        val e = avatarCache[clean] ?: return null
        val age = System.currentTimeMillis() - e.fetchedAt
        if (age > (if (e.miss) missTtlMs else avatarTtlMs)) return null
        return if (e.miss || !isValidAvatarUrl(e.url)) null else e.url
    }

    fun getCachedChannelName(key: String): String? {
        val clean = key.trim().lowercase()
        if (clean.isBlank()) return null
        val e = avatarCache[clean] ?: return null
        return e.channelName.takeIf { it.isNotBlank() }
    }

    fun putCachedAvatar(key: String, avatarUrl: String?, channelName: String = "") {
        val clean = key.trim().lowercase()
        if (clean.isBlank()) return
        val u = avatarUrl.orEmpty().trim().takeIf { isValidAvatarUrl(it) }.orEmpty()
        val prev = avatarCache[clean]
        val finalName = channelName.trim().ifBlank { prev?.channelName.orEmpty() }
        val finalUrl = u.ifBlank { prev?.url?.takeIf { isValidAvatarUrl(it) }.orEmpty() }
        avatarCache[clean] = CachedAvatarEntry(
            url = finalUrl,
            channelName = finalName,
            fetchedAt = System.currentTimeMillis(),
            miss = finalUrl.isBlank()
        )
        saveAvatarCache()
    }

    suspend fun resolveChannelAvatar(url: String, platform: String): String? {
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return null
        getCachedAvatar(cleanUrl)?.let { return it }

        return withContext(Dispatchers.IO) {
            when (platform.lowercase()) {
                "twitch" -> {
                    val (av, name) = fetchTwitchAvatarAndName(cleanUrl)
                    putCachedAvatar(cleanUrl, av, name)
                    av
                }
                "kick" -> {
                    val (av, name) = fetchKickAvatarAndName(cleanUrl)
                    putCachedAvatar(cleanUrl, av, name)
                    av
                }
                "youtube", "youtube-channel" -> {
                    val (av, name) = fetchYouTubeAvatarAndName(cleanUrl)
                    putCachedAvatar(cleanUrl, av, name)
                    av
                }
                else -> null
            }
        }
    }

    private fun fetchYouTubePage(url: String): String? {
        val req = Request.Builder()
            .url(url)
            .addHeader("User-Agent", DESKTOP_UA)
            .addHeader("Accept-Language", "en-US,en;q=0.9")
            .addHeader("Cookie", YT_CONSENT_COOKIE)
            .get()
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                resp.body?.string()
            }
        }.getOrNull()
    }

    private fun fetchTwitchAvatarAndName(url: String): Pair<String?, String> {
        val login = extractTwitchLogin(url) ?: return null to ""
        val query = """query { user(login: "$login") { displayName profileImageURL(width: 150) } }"""
        val body = buildJsonObject { put("query", query) }.toString()
        val req = Request.Builder()
            .url("https://gql.twitch.tv/gql")
            .addHeader("Client-Id", twitchClientId)
            .post(body.toRequestBody(jsonMedia))
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null to ""
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val u = (root["data"] as? JsonObject)?.get("user") as? JsonObject ?: return@use null to ""
                val av = u["profileImageURL"]?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                val dn = u["displayName"]?.jsonPrimitive?.contentOrNull.orEmpty()
                av to dn
            }
        }.getOrDefault(null to "")
    }

    private fun fetchKickAvatarAndName(url: String): Pair<String?, String> {
        val slug = extractKickSlug(url) ?: return null to ""
        val req = Request.Builder()
            .url("https://kick.com/api/v2/channels/$slug")
            .addHeader("Accept", "application/json")
            .addHeader("User-Agent", KICK_UA)
            .get()
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null to ""
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val u = root["user"] as? JsonObject ?: return@use null to ""
                val av = u["profile_pic"]?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                val dn = u["username"]?.jsonPrimitive?.contentOrNull.orEmpty()
                av to dn
            }
        }.getOrDefault(null to "")
    }

    private suspend fun fetchYouTubeAvatarAndName(url: String): Pair<String?, String> {
        var channelUrl = url
        var authorName = ""
        val isVideo = url.contains("/watch", true) || url.contains("youtu.be/", true) || url.contains("/shorts/", true)
        if (isVideo) {
            val meta = resolveLinkMetadata(url)
            if (meta != null) {
                authorName = meta.channel
                if (meta.authorUrl.isNotBlank()) channelUrl = meta.authorUrl
            }
        }
        // Check if channelUrl itself already has a cached avatar
        if (channelUrl.isNotBlank()) {
            val cached = getCachedAvatar(channelUrl)
            if (!cached.isNullOrBlank()) {
                val cachedName = authorName.ifBlank { getCachedChannelName(channelUrl).orEmpty() }
                return cached to cachedName
            }
        }
        val html = fetchYouTubePage(channelUrl) ?: return null to authorName
        val img = extractYouTubeAvatarFromHtml(html)
        if (authorName.isBlank()) {
            authorName = OG_TITLE_RE.find(html)?.groupValues?.getOrNull(1)
                ?.replace(" - YouTube", "")?.trim().orEmpty()
        }
        if (!img.isNullOrBlank() && channelUrl.isNotBlank()) {
            putCachedAvatar(channelUrl, img, authorName)
        }
        return img to authorName
    }

    suspend fun resolveLinkMetadata(url: String): ResolvedLinkMeta? = withContext(Dispatchers.IO) {
        val clean = url.trim()
        if (clean.contains("youtube.com", true) || clean.contains("youtu.be", true)) {
            val enc = URLEncoder.encode(clean, "UTF-8")
            val req = Request.Builder()
                .url("https://www.youtube.com/oembed?url=$enc&format=json")
                .addHeader("User-Agent", DESKTOP_UA)
                .get()
                .build()
            return@withContext runCatching {
                http.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use null
                    val obj = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                    val title = obj["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val author = obj["author_name"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val authorUrl = obj["author_url"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val thumb = obj["thumbnail_url"]?.jsonPrimitive?.contentOrNull
                    if (title.isNotBlank()) ResolvedLinkMeta(title, author, authorUrl, thumb) else null
                }
            }.getOrNull()
        }
        null
    }

    /**
     * Checks live status for Twitch, Kick, AND YouTube favorite channels in parallel.
     */
    suspend fun checkFavoritesLiveStatus(favorites: List<SavedMediaItem>): Map<String, LiveChannelStatus> =
        coroutineScope {
            val candidates = favorites
                .filter { it.platform == "twitch" || it.platform == "kick" || it.platform == "youtube" }
                .take(45)
            if (candidates.isEmpty()) return@coroutineScope emptyMap()

            val results = candidates.map { item ->
                async(Dispatchers.IO) {
                    when (item.platform) {
                        "twitch" -> checkTwitchChannel(item)
                        "kick" -> checkKickChannel(item)
                        "youtube" -> checkYouTubeChannel(item)
                        else -> null
                    }
                }
            }.awaitAll().filterNotNull()

            results.forEach { st ->
                if (!st.avatarUrl.isNullOrBlank()) {
                    putCachedAvatar(st.url, st.avatarUrl, st.channelName)
                }
            }
            val map = LinkedHashMap<String, LiveChannelStatus>()
            for (st in results) {
                map[st.url.lowercase()] = st
            }
            map
        }

    private fun checkTwitchChannel(item: SavedMediaItem): LiveChannelStatus? {
        val login = extractTwitchLogin(item.url) ?: return null
        val query = """query { user(login: "$login") { displayName profileImageURL(width: 150) stream { title viewersCount game { name } previewImageURL(width: 320, height: 180) } } }"""
        val body = buildJsonObject { put("query", query) }.toString()
        val req = Request.Builder()
            .url("https://gql.twitch.tv/gql")
            .addHeader("Client-Id", twitchClientId)
            .post(body.toRequestBody(jsonMedia))
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val user = (root["data"] as? JsonObject)?.get("user") as? JsonObject ?: return@use null
                val display = user["displayName"]?.jsonPrimitive?.contentOrNull ?: login
                val avatar = user["profileImageURL"]?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                val stream = user["stream"] as? JsonObject
                if (stream == null) {
                    LiveChannelStatus(item.url, "twitch", display, isLive = false, avatarUrl = avatar)
                } else {
                    val game = (stream["game"] as? JsonObject)?.get("name")?.jsonPrimitive?.contentOrNull.orEmpty()
                    LiveChannelStatus(
                        url = item.url,
                        platform = "twitch",
                        channelName = display,
                        isLive = true,
                        viewerCount = stream["viewersCount"]?.jsonPrimitive?.intOrNull ?: 0,
                        streamTitle = stream["title"]?.jsonPrimitive?.contentOrNull.orEmpty(),
                        gameName = game,
                        thumbUrl = stream["previewImageURL"]?.jsonPrimitive?.contentOrNull,
                        avatarUrl = avatar
                    )
                }
            }
        }.getOrNull()
    }

    private fun checkKickChannel(item: SavedMediaItem): LiveChannelStatus? {
        val slug = extractKickSlug(item.url) ?: return null
        val req = Request.Builder()
            .url("https://kick.com/api/v2/channels/$slug")
            .addHeader("Accept", "application/json")
            .addHeader("User-Agent", KICK_UA)
            .get()
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val ls = root["livestream"] as? JsonObject
                val live = ls != null && (ls["is_live"]?.jsonPrimitive?.booleanOrNull != false)
                val userObj = root["user"] as? JsonObject
                val name = userObj?.get("username")?.jsonPrimitive?.contentOrNull ?: slug
                val avatar = userObj?.get("profile_pic")?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                if (!live) {
                    LiveChannelStatus(item.url, "kick", name, isLive = false, avatarUrl = avatar)
                } else {
                    val thumb = (ls?.get("thumbnail") as? JsonObject)?.get("url")?.jsonPrimitive?.contentOrNull
                    val cat = ((ls?.get("categories") as? JsonArray)?.firstOrNull() as? JsonObject)
                        ?.get("name")?.jsonPrimitive?.contentOrNull.orEmpty()
                    LiveChannelStatus(
                        url = item.url,
                        platform = "kick",
                        channelName = name,
                        isLive = true,
                        viewerCount = ls?.get("viewer_count")?.jsonPrimitive?.intOrNull ?: 0,
                        streamTitle = ls?.get("session_title")?.jsonPrimitive?.contentOrNull.orEmpty(),
                        gameName = cat,
                        thumbUrl = thumb,
                        avatarUrl = avatar
                    )
                }
            }
        }.getOrNull()
    }

    private fun checkYouTubeChannel(item: SavedMediaItem): LiveChannelStatus? {
        val base = normalizeYouTubeChannelBase(item.url) ?: return null
        val html = fetchYouTubePage("$base/live") ?: return null
        val avatar = extractYouTubeAvatarFromHtml(html) ?: getCachedAvatar(item.url)
        val isLive = html.contains("\"isLiveNow\":true") ||
            (html.contains("\"isLive\":true") && !html.contains("\"liveStreamOfflineSlateRenderer\""))
        val chanName = item.title.ifBlank {
            OG_TITLE_RE.find(html)?.groupValues?.getOrNull(1)?.replace(" - YouTube", "")?.trim().orEmpty()
        }
        if (!isLive) {
            return LiveChannelStatus(item.url, "youtube", chanName, isLive = false, avatarUrl = avatar)
        }
        val vid = YT_VIDEO_ID_JSON_RE.find(html)?.groupValues?.getOrNull(1).orEmpty()
        val streamTitle = YT_TITLE_JSON_RE.find(html)?.groupValues?.getOrNull(1)
            ?.let { unescapeJsonString(it) }.orEmpty().ifBlank { chanName }
        val viewers = YT_CONCURRENT_VIEWERS_RE.find(html)?.groupValues?.getOrNull(1)?.toIntOrNull() ?: 0
        val watchUrl = if (vid.length == 11) "https://www.youtube.com/watch?v=$vid" else "$base/live"
        return LiveChannelStatus(
            url = item.url,
            platform = "youtube",
            channelName = chanName,
            isLive = true,
            viewerCount = viewers,
            streamTitle = streamTitle,
            gameName = if (vid.length == 11) watchUrl else "",
            thumbUrl = if (vid.length == 11) "https://i.ytimg.com/vi/$vid/mqdefault.jpg" else null,
            avatarUrl = avatar
        )
    }

    /**
     * Fetches recent VODs/uploads across all Favorite channels (YouTube, Twitch, Kick)
     * for the Android VOD Browser tab.
     */
    suspend fun fetchVodsForFavorites(favorites: List<SavedMediaItem>): List<VodItem> = coroutineScope {
        val channels = favorites
            .filter { it.platform == "youtube" || it.platform == "twitch" || it.platform == "kick" }
            .distinctBy { it.url.lowercase() }
            .take(18)
        if (channels.isEmpty()) return@coroutineScope emptyList()

        val all = channels.map { fav ->
            async(Dispatchers.IO) {
                when (fav.platform) {
                    "twitch" -> fetchTwitchChannelVods(fav)
                    "kick" -> fetchKickChannelVods(fav)
                    "youtube" -> fetchYouTubeChannelVods(fav)
                    else -> emptyList()
                }
            }
        }.awaitAll().flatten()

        all.distinctBy { it.url.lowercase() }
            .sortedByDescending { it.publishedAt }
    }

    private fun fetchTwitchChannelVods(fav: SavedMediaItem): List<VodItem> {
        val login = extractTwitchLogin(fav.url) ?: return emptyList()
        val query = """query { user(login: "$login") { displayName profileImageURL(width: 150) videos(first: 8, type: ARCHIVE, sort: TIME) { edges { node { id title lengthSeconds publishedAt viewCount previewThumbnailURL(width: 320, height: 180) } } } } }"""
        val body = buildJsonObject { put("query", query) }.toString()
        val req = Request.Builder()
            .url("https://gql.twitch.tv/gql")
            .addHeader("Client-Id", twitchClientId)
            .post(body.toRequestBody(jsonMedia))
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList()
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val user = (root["data"] as? JsonObject)?.get("user") as? JsonObject ?: return@use emptyList()
                val display = user["displayName"]?.jsonPrimitive?.contentOrNull ?: fav.title
                val avatar = user["profileImageURL"]?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                if (!avatar.isNullOrBlank()) putCachedAvatar(fav.url, avatar, display)
                val edges = ((user["videos"] as? JsonObject)?.get("edges") as? JsonArray).orEmpty()
                edges.mapNotNull { edge ->
                    val node = (edge as? JsonObject)?.get("node") as? JsonObject ?: return@mapNotNull null
                    val id = node["id"]?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                    val pub = node["publishedAt"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val ts = runCatching { Instant.parse(pub).toEpochMilli() }.getOrDefault(0L)
                    VodItem(
                        id = "tw:$id",
                        url = "https://www.twitch.tv/videos/$id",
                        title = node["title"]?.jsonPrimitive?.contentOrNull ?: "Twitch VOD",
                        channelName = display,
                        channelUrl = fav.url,
                        platform = "twitch",
                        thumbUrl = node["previewThumbnailURL"]?.jsonPrimitive?.contentOrNull,
                        avatarUrl = avatar,
                        durationSec = node["lengthSeconds"]?.jsonPrimitive?.longOrNull ?: 0L,
                        views = node["viewCount"]?.jsonPrimitive?.longOrNull ?: 0L,
                        publishedText = relativeAge(ts),
                        publishedAt = ts
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    private fun fetchKickChannelVods(fav: SavedMediaItem): List<VodItem> {
        val slug = extractKickSlug(fav.url) ?: return emptyList()
        val avatar = getCachedAvatar(fav.url)
        val req = Request.Builder()
            .url("https://kick.com/api/v2/channels/$slug/videos")
            .addHeader("Accept", "application/json")
            .addHeader("User-Agent", KICK_UA)
            .get()
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList()
                val el = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty())
                val arr = (el as? JsonArray) ?: ((el as? JsonObject)?.get("data") as? JsonArray) ?: return@use emptyList()
                arr.take(8).mapNotNull { item ->
                    val obj = item as? JsonObject ?: return@mapNotNull null
                    val uuid = (obj["video"] as? JsonObject)?.get("uuid")?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                    val title = obj["session_title"]?.jsonPrimitive?.contentOrNull
                        ?: (obj["livestream"] as? JsonObject)?.get("session_title")?.jsonPrimitive?.contentOrNull
                        ?: "Kick VOD"
                    val thumbObj = obj["thumbnail"] as? JsonObject
                    val thumb = thumbObj?.get("src")?.jsonPrimitive?.contentOrNull ?: thumbObj?.get("url")?.jsonPrimitive?.contentOrNull
                    val durMs = obj["duration"]?.jsonPrimitive?.longOrNull
                        ?: (obj["livestream"] as? JsonObject)?.get("duration")?.jsonPrimitive?.longOrNull ?: 0L
                    val rawTs = obj["start_time"]?.jsonPrimitive?.contentOrNull
                        ?: obj["created_at"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val iso = rawTs.replace(" ", "T").let { if (it.endsWith("Z") || it.contains("+")) it else "${it}Z" }
                    val ts = runCatching { Instant.parse(iso).toEpochMilli() }.getOrDefault(0L)
                    VodItem(
                        id = "kk:$uuid",
                        url = "https://kick.com/$slug/videos/$uuid",
                        title = title,
                        channelName = fav.title.ifBlank { slug },
                        channelUrl = fav.url,
                        platform = "kick",
                        thumbUrl = thumb,
                        avatarUrl = avatar,
                        durationSec = (durMs / 1000L).coerceAtLeast(0L),
                        views = obj["views"]?.jsonPrimitive?.longOrNull ?: 0L,
                        publishedText = relativeAge(ts),
                        publishedAt = ts
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    private suspend fun fetchYouTubeChannelVods(fav: SavedMediaItem): List<VodItem> = coroutineScope {
        var base = normalizeYouTubeChannelBase(fav.url)
        if (base == null && (fav.url.contains("/watch", true) || fav.url.contains("youtu.be/", true) || fav.url.contains("/shorts/", true))) {
            val meta = resolveLinkMetadata(fav.url)
            if (!meta?.authorUrl.isNullOrBlank()) base = normalizeYouTubeChannelBase(meta!!.authorUrl)
        }
        if (base == null) return@coroutineScope emptyList()

        // Fetch both uploaded /videos AND past livestreams /streams in parallel
        val videosDef = async(Dispatchers.IO) { fetchYouTubePage("$base/videos") }
        val streamsDef = async(Dispatchers.IO) { fetchYouTubePage("$base/streams") }
        val videosHtml = videosDef.await()
        val streamsHtml = streamsDef.await()
        val primaryHtml = videosHtml ?: streamsHtml ?: return@coroutineScope emptyList()

        val avatar = extractYouTubeAvatarFromHtml(primaryHtml) ?: getCachedAvatar(fav.url)
        val chanName = fav.title.ifBlank {
            OG_TITLE_RE.find(primaryHtml)?.groupValues?.getOrNull(1)?.replace(" - YouTube", "")?.trim().orEmpty()
        }
        if (!avatar.isNullOrBlank()) putCachedAvatar(fav.url, avatar, chanName)

        val out = mutableListOf<VodItem>()
        val seenIds = HashSet<String>()
        val now = System.currentTimeMillis()

        fun extractLockupDuration(lockup: JsonObject): String {
            val overlays = ((lockup["contentImage"] as? JsonObject)
                ?.get("thumbnailViewModel") as? JsonObject)
                ?.get("overlays") as? JsonArray ?: return ""
            for (ov in overlays) {
                val badges = ((ov as? JsonObject)?.get("thumbnailBottomOverlayViewModel") as? JsonObject)
                    ?.get("badges") as? JsonArray ?: continue
                for (b in badges) {
                    val txt = ((b as? JsonObject)?.get("thumbnailBadgeViewModel") as? JsonObject)
                        ?.get("text")?.jsonPrimitive?.contentOrNull.orEmpty().trim()
                    if (txt.contains(":")) return txt
                }
            }
            return ""
        }

        fun parseTabHtml(html: String?, isStreamsTab: Boolean, limit: Int) {
            if (html.isNullOrBlank()) return
            val dataJson = extractYtInitialData(html) ?: return
            val root = runCatching { SyncMerge.json.parseToJsonElement(dataJson) }.getOrNull() ?: return
            var added = 0

            fun addVod(vid: String, title: String, lenText: String, pubText: String, viewText: String) {
                if (added >= limit || vid.length != 11) return
                val dur = parseDurationText(lenText)
                val pubLower = pubText.lowercase()
                // Skip unstarted scheduled upcoming streams on /streams tab (no duration & no "ago"/"streamed")
                if (isStreamsTab && dur <= 0L && !pubLower.contains("ago") && !pubLower.contains("streamed")) return
                if (!seenIds.add(vid)) return
                val ts = parseRelativeAgeToMs(pubText, now)
                val watchUrl = "https://www.youtube.com/watch?v=$vid"
                if (!avatar.isNullOrBlank()) putCachedAvatar(watchUrl, avatar, chanName)
                val displayPub = if (isStreamsTab && !pubLower.contains("stream")) {
                    if (pubText.isNotBlank()) "Stream · $pubText" else "Past stream"
                } else {
                    pubText
                }
                out.add(
                    VodItem(
                        id = "yt:$vid",
                        url = watchUrl,
                        title = title.ifBlank { "YouTube Video" },
                        channelName = chanName,
                        channelUrl = fav.url,
                        platform = "youtube",
                        thumbUrl = "https://i.ytimg.com/vi/$vid/mqdefault.jpg",
                        avatarUrl = avatar,
                        durationSec = dur,
                        views = parseCompactCount(viewText),
                        publishedText = displayPub,
                        publishedAt = ts
                    )
                )
                added++
            }

            fun walk(el: JsonElement) {
                if (added >= limit) return
                when (el) {
                    is JsonObject -> {
                        val lvm = el["lockupViewModel"] as? JsonObject
                        if (lvm != null) {
                            val vid = lvm["contentId"]?.jsonPrimitive?.contentOrNull.orEmpty()
                            val meta = (lvm["metadata"] as? JsonObject)?.get("lockupMetadataViewModel") as? JsonObject
                            val title = (meta?.get("title") as? JsonObject)?.get("content")?.jsonPrimitive?.contentOrNull.orEmpty()
                            val rows = ((meta?.get("metadata") as? JsonObject)
                                ?.get("contentMetadataViewModel") as? JsonObject)
                                ?.get("metadataRows") as? JsonArray
                            var viewText = ""
                            var pubText = ""
                            if (rows != null) {
                                for (r in rows) {
                                    val parts = (r as? JsonObject)?.get("metadataParts") as? JsonArray ?: continue
                                    for (pt in parts) {
                                        val po = pt as? JsonObject ?: continue
                                        val t = (po["text"] as? JsonObject)?.get("content")?.jsonPrimitive?.contentOrNull.orEmpty().trim()
                                        val acc = po["accessibilityLabel"]?.jsonPrimitive?.contentOrNull.orEmpty().trim()
                                        val combined = (acc.ifBlank { t }).lowercase()
                                        if (combined.contains("ago") || combined.contains("streamed") || combined.contains("just now")) {
                                            if (pubText.isBlank()) pubText = t.ifBlank { acc }
                                        } else if (combined.contains("view") || Regex("^[\\d.,]+[KMBkmb]?$").matches(t)) {
                                            if (viewText.isBlank()) viewText = t.ifBlank { acc }
                                        }
                                    }
                                }
                            }
                            val lenText = extractLockupDuration(lvm)
                            if (vid.length == 11 && title.isNotBlank()) {
                                addVod(vid, title, lenText, pubText, viewText)
                            }
                            return
                        }
                        val vr = (el["videoRenderer"] as? JsonObject) ?: (el["gridVideoRenderer"] as? JsonObject)
                        if (vr != null) {
                            val vid = vr["videoId"]?.jsonPrimitive?.contentOrNull.orEmpty()
                            if (vid.length == 11) {
                                addVod(
                                    vid = vid,
                                    title = ytText(vr["title"]),
                                    lenText = ytText(vr["lengthText"]),
                                    pubText = ytText(vr["publishedTimeText"]),
                                    viewText = ytText(vr["viewCountText"])
                                )
                            }
                            return
                        }
                        for ((_, v) in el) walk(v)
                    }
                    is JsonArray -> for (v in el) walk(v)
                    else -> Unit
                }
            }
            walk(root)
        }

        parseTabHtml(videosHtml, isStreamsTab = false, limit = 14)
        parseTabHtml(streamsHtml, isStreamsTab = true, limit = 14)
        out.sortByDescending { it.publishedAt }
        out
    }

    /**
     * Fetches YouTube video description, channel avatar, clickable chapters,
     * searchable transcript lines (from captionTracks XML), and Return YouTube Dislike ratings.
     */
    suspend fun fetchYouTubeVideoDetails(videoId: String): VideoDetails = coroutineScope {
        if (videoId.length != 11) return@coroutineScope VideoDetails()
        val pageDeferred = async(Dispatchers.IO) {
            fetchYouTubePage("https://www.youtube.com/watch?v=$videoId&hl=en")
        }
        val ratingsDeferred = async(Dispatchers.IO) {
            fetchReturnYouTubeDislike(videoId)
        }
        val html = pageDeferred.await() ?: return@coroutineScope VideoDetails(ratings = ratingsDeferred.await())
        val avatar = extractYouTubeAvatarFromHtml(html)
        val title = YT_TITLE_JSON_RE.find(html)?.groupValues?.getOrNull(1)?.let { unescapeJsonString(it) }.orEmpty()
        val author = YT_AUTHOR_JSON_RE.find(html)?.groupValues?.getOrNull(1)?.let { unescapeJsonString(it) }.orEmpty()
        val desc = YT_SHORT_DESC_RE.find(html)?.groupValues?.getOrNull(1)?.let { unescapeJsonString(it) }.orEmpty()
        val isLive = html.contains("\"isLiveNow\":true")
        val chapters = parseChaptersFromDescription(desc)
        val captionUrl = extractCaptionTrackUrl(html)
        val transcript = if (!captionUrl.isNullOrBlank()) {
            withContext(Dispatchers.IO) { fetchYouTubeTranscript(captionUrl) }
        } else {
            emptyList()
        }
        if (!avatar.isNullOrBlank()) {
            putCachedAvatar("https://www.youtube.com/watch?v=$videoId", avatar, author)
        }
        VideoDetails(
            title = title,
            channelName = author,
            avatarUrl = avatar,
            description = desc,
            chapters = chapters,
            transcript = transcript,
            ratings = ratingsDeferred.await(),
            isLive = isLive
        )
    }

    private fun fetchReturnYouTubeDislike(videoId: String): YouTubeRatings? {
        val req = Request.Builder()
            .url("https://returnyoutubedislikeapi.com/votes?videoId=$videoId")
            .addHeader("Accept", "application/json")
            .addHeader("User-Agent", DESKTOP_UA)
            .get()
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val obj = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                YouTubeRatings(
                    likes = obj["likes"]?.jsonPrimitive?.longOrNull ?: 0L,
                    dislikes = obj["dislikes"]?.jsonPrimitive?.longOrNull ?: 0L,
                    viewCount = obj["viewCount"]?.jsonPrimitive?.longOrNull ?: 0L,
                    rating = obj["rating"]?.jsonPrimitive?.contentOrNull?.toDoubleOrNull() ?: 0.0
                )
            }
        }.getOrNull()
    }

    private fun extractCaptionTrackUrl(html: String): String? {
        val idx = html.indexOf("\"captionTracks\":[")
        if (idx < 0) return null
        val slice = html.substring(idx, (idx + 6000).coerceAtMost(html.length))
        val m = CAPTION_BASE_URL_RE.find(slice)?.groupValues?.getOrNull(1) ?: return null
        return m.replace("\\u0026", "&").replace("\\/", "/")
    }

    private fun fetchYouTubeTranscript(captionUrl: String): List<TranscriptLine> {
        val req = Request.Builder()
            .url(captionUrl)
            .addHeader("User-Agent", DESKTOP_UA)
            .get()
            .build()
        val xml = runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                resp.body?.string()
            }
        }.getOrNull() ?: return emptyList()
        return parseTranscriptXml(xml)
    }

    /**
     * Key-free YouTube video & live stream search (matching Desktop `main-modules/discovery.js`).
     */
    suspend fun searchYouTubeOnline(query: String, liveOnly: Boolean = false): List<DiscoveryItem> =
        withContext(Dispatchers.IO) {
            val q = query.trim()
            if (q.isBlank()) return@withContext emptyList()
            val sp = if (liveOnly) "EgJAAQ%253D%253D" else "EgIQAQ%253D%253D"
            val html = fetchYouTubePage("https://www.youtube.com/results?search_query=${URLEncoder.encode(q, "UTF-8")}&sp=$sp")
                ?: return@withContext emptyList()
            val dataJson = extractYtInitialData(html) ?: return@withContext emptyList()
            val root = runCatching { SyncMerge.json.parseToJsonElement(dataJson) }.getOrNull() ?: return@withContext emptyList()
            val out = mutableListOf<DiscoveryItem>()
            fun walk(el: JsonElement) {
                if (out.size >= 18) return
                when (el) {
                    is JsonObject -> {
                        val vr = el["videoRenderer"] as? JsonObject
                        if (vr != null) {
                            val vid = vr["videoId"]?.jsonPrimitive?.contentOrNull
                            if (!vid.isNullOrBlank() && vid.length == 11) {
                                val title = ytText(vr["title"])
                                val chan = ytText(vr["ownerText"] ?: vr["longBylineText"])
                                val lenText = ytText(vr["lengthText"])
                                val pubText = ytText(vr["publishedTimeText"])
                                val viewText = ytText(vr["viewCountText"])
                                val isLive = lenText.isBlank() && (viewText.contains("watching", true) || vr.toString().contains("LIVE_NOW"))
                                val thumbObj = ((vr["channelThumbnailSupportedRenderers"] as? JsonObject)
                                    ?.get("channelThumbnailWithLinkRenderer") as? JsonObject)
                                    ?.get("thumbnail") as? JsonObject
                                val av = ((thumbObj?.get("thumbnails") as? JsonArray)?.firstOrNull() as? JsonObject)
                                    ?.get("url")?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                                val watchUrl = "https://www.youtube.com/watch?v=$vid"
                                if (!av.isNullOrBlank()) putCachedAvatar(watchUrl, av, chan)
                                if (!liveOnly || isLive) {
                                    out.add(
                                        DiscoveryItem(
                                            id = "yt:$vid",
                                            url = watchUrl,
                                            title = title.ifBlank { "YouTube Video" },
                                            channelName = chan.ifBlank { "YouTube" },
                                            platform = "youtube",
                                            thumbUrl = "https://i.ytimg.com/vi/$vid/mqdefault.jpg",
                                            avatarUrl = av,
                                            viewers = if (isLive) parseCompactCount(viewText).toInt() else 0,
                                            durationSec = parseDurationText(lenText),
                                            isLive = isLive,
                                            publishedText = if (isLive) viewText else pubText
                                        )
                                    )
                                }
                            }
                            return
                        }
                        for ((_, v) in el) walk(v)
                    }
                    is JsonArray -> for (v in el) walk(v)
                    else -> Unit
                }
            }
            walk(root)
            out
        }

    /**
     * Key-free Twitch Live discovery & search via Twitch GQL (matching Desktop `twBrowse`).
     */
    suspend fun browseTwitchLive(query: String = ""): List<DiscoveryItem> = withContext(Dispatchers.IO) {
        val q = query.trim()
        val gqlQuery = if (q.isBlank()) {
            """query { streams(first: 20, options: { sort: VIEWER_COUNT }) { edges { node { id title viewersCount previewImageURL(width: 320, height: 180) game { displayName } broadcaster { login displayName profileImageURL(width: 150) } } } } }"""
        } else {
            val esc = q.replace("\\", "\\\\").replace("\"", "\\\"")
            """query { searchFor(userQuery: "$esc", platform: "web", options: { targets: [{ index: CHANNEL, limit: 20 }] }) { channels { items { login displayName profileImageURL(width: 150) stream { id title viewersCount previewImageURL(width: 320, height: 180) game { displayName } } } } } }"""
        }
        val body = buildJsonObject { put("query", gqlQuery) }.toString()
        val req = Request.Builder()
            .url("https://gql.twitch.tv/gql")
            .addHeader("Client-Id", twitchClientId)
            .post(body.toRequestBody(jsonMedia))
            .build()
        runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList()
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val data = root["data"] as? JsonObject ?: return@use emptyList()
                val out = mutableListOf<DiscoveryItem>()
                if (q.isBlank()) {
                    val edges = ((data["streams"] as? JsonObject)?.get("edges") as? JsonArray).orEmpty()
                    for (e in edges) {
                        val node = (e as? JsonObject)?.get("node") as? JsonObject ?: continue
                        val bc = node["broadcaster"] as? JsonObject ?: continue
                        val login = bc["login"]?.jsonPrimitive?.contentOrNull ?: continue
                        val name = bc["displayName"]?.jsonPrimitive?.contentOrNull ?: login
                        val av = bc["profileImageURL"]?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                        val url = "https://www.twitch.tv/$login"
                        if (!av.isNullOrBlank()) putCachedAvatar(url, av, name)
                        out.add(
                            DiscoveryItem(
                                id = "tw:$login",
                                url = url,
                                title = node["title"]?.jsonPrimitive?.contentOrNull.orEmpty().ifBlank { name },
                                channelName = name,
                                platform = "twitch",
                                thumbUrl = node["previewImageURL"]?.jsonPrimitive?.contentOrNull,
                                avatarUrl = av,
                                viewers = node["viewersCount"]?.jsonPrimitive?.intOrNull ?: 0,
                                gameName = (node["game"] as? JsonObject)?.get("displayName")?.jsonPrimitive?.contentOrNull.orEmpty(),
                                isLive = true
                            )
                        )
                    }
                } else {
                    val items = (((data["searchFor"] as? JsonObject)?.get("channels") as? JsonObject)?.get("items") as? JsonArray).orEmpty()
                    for (it in items) {
                        val ch = it as? JsonObject ?: continue
                        val login = ch["login"]?.jsonPrimitive?.contentOrNull ?: continue
                        val name = ch["displayName"]?.jsonPrimitive?.contentOrNull ?: login
                        val av = ch["profileImageURL"]?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                        val st = ch["stream"] as? JsonObject ?: continue
                        val url = "https://www.twitch.tv/$login"
                        if (!av.isNullOrBlank()) putCachedAvatar(url, av, name)
                        out.add(
                            DiscoveryItem(
                                id = "tw:$login",
                                url = url,
                                title = st["title"]?.jsonPrimitive?.contentOrNull.orEmpty().ifBlank { name },
                                channelName = name,
                                platform = "twitch",
                                thumbUrl = st["previewImageURL"]?.jsonPrimitive?.contentOrNull,
                                avatarUrl = av,
                                viewers = st["viewersCount"]?.jsonPrimitive?.intOrNull ?: 0,
                                gameName = (st["game"] as? JsonObject)?.get("displayName")?.jsonPrimitive?.contentOrNull.orEmpty(),
                                isLive = true
                            )
                        )
                    }
                }
                out
            }
        }.getOrDefault(emptyList())
    }

    /**
     * Key-free Kick Live discovery (matching Desktop `main-modules/discovery.js`).
     */
    suspend fun browseKickLive(query: String = ""): List<DiscoveryItem> = withContext(Dispatchers.IO) {
        val req = Request.Builder()
            .url("https://web.kick.com/api/v1/livestreams?limit=24&sort=viewer_count_desc")
            .addHeader("Accept", "application/json")
            .addHeader("User-Agent", KICK_UA)
            .get()
            .build()
        val q = query.trim().lowercase()
        runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList()
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                val arr = ((root["data"] as? JsonObject)?.get("livestreams") as? JsonArray).orEmpty()
                arr.mapNotNull { el ->
                    val ls = el as? JsonObject ?: return@mapNotNull null
                    val ch = ls["channel"] as? JsonObject
                    val slug = ch?.get("slug")?.jsonPrimitive?.contentOrNull ?: return@mapNotNull null
                    val user = ch["user"] as? JsonObject
                    val name = user?.get("username")?.jsonPrimitive?.contentOrNull ?: slug
                    val title = ls["session_title"]?.jsonPrimitive?.contentOrNull.orEmpty().ifBlank { name }
                    val cat = (ls["category"] as? JsonObject)?.get("name")?.jsonPrimitive?.contentOrNull.orEmpty()
                    if (q.isNotBlank() && !name.lowercase().contains(q) && !title.lowercase().contains(q) && !cat.lowercase().contains(q)) {
                        return@mapNotNull null
                    }
                    val av = user?.get("profile_picture")?.jsonPrimitive?.contentOrNull?.takeIf { isValidAvatarUrl(it) }
                    val thumb = (ls["thumbnail"] as? JsonObject)?.get("src")?.jsonPrimitive?.contentOrNull
                        ?: (ls["thumbnail"] as? JsonObject)?.get("url")?.jsonPrimitive?.contentOrNull
                    val url = "https://kick.com/$slug"
                    if (!av.isNullOrBlank()) putCachedAvatar(url, av, name)
                    DiscoveryItem(
                        id = "kk:$slug",
                        url = url,
                        title = title,
                        channelName = name,
                        platform = "kick",
                        thumbUrl = thumb,
                        avatarUrl = av,
                        viewers = ls["viewer_count"]?.jsonPrimitive?.intOrNull ?: 0,
                        gameName = cat,
                        isLive = true
                    )
                }
            }
        }.getOrDefault(emptyList())
    }

    /**
     * Real bulk throughput + latency Network Health probe (matching Desktop `145-net-health.js`).
     */
    suspend fun runNetworkHealthProbe(connectionType: String): NetworkHealthResult = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        runCatching {
            // 1. Measure RTT latency
            val tPing = System.nanoTime()
            val pingReq = Request.Builder()
                .url("https://speed.cloudflare.com/__down?bytes=1")
                .addHeader("Cache-Control", "no-store")
                .get()
                .build()
            http.newCall(pingReq).execute().use { it.body?.bytes() }
            val latencyMs = ((System.nanoTime() - tPing) / 1_000_000L).coerceAtLeast(1L)

            // 2. Measure 2.5 MB bulk throughput
            val probeBytes = 2_500_000
            val t0 = System.nanoTime()
            val dlReq = Request.Builder()
                .url("https://speed.cloudflare.com/__down?bytes=$probeBytes")
                .addHeader("Cache-Control", "no-store")
                .get()
                .build()
            var received = 0L
            http.newCall(dlReq).execute().use { resp ->
                val stream = resp.body?.byteStream() ?: return@use
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = stream.read(buf)
                    if (n <= 0) break
                    received += n
                }
            }
            val elapsedSec = ((System.nanoTime() - t0) / 1_000_000_000.0).coerceAtLeast(0.05)
            val mbps = (received * 8.0) / (elapsedSec * 1_000_000.0)
            val streams1080p = (mbps / 6.0).toInt().coerceAtLeast(if (mbps >= 3.5) 1 else 0)
            NetworkHealthResult(
                mbps = mbps,
                latencyMs = latencyMs,
                streams1080p = streams1080p,
                connectionType = connectionType,
                testedAt = now
            )
        }.getOrElse { err ->
            NetworkHealthResult(
                connectionType = connectionType,
                testedAt = now,
                error = err.message ?: "Network unreachable"
            )
        }
    }

    /**
     * Resolves a Kick live stream or VOD to its direct HLS `.m3u8` URL for native Media3 ExoPlayer playback.
     */
    suspend fun resolveKickPlaybackUrl(url: String): String? = withContext(Dispatchers.IO) {
        val vodMatch = KICK_VOD_RE.find(url)
        if (vodMatch != null) {
            val uuid = vodMatch.groupValues[1]
            val req = Request.Builder()
                .url("https://kick.com/api/v1/video/$uuid")
                .addHeader("Accept", "application/json")
                .addHeader("User-Agent", KICK_UA)
                .get()
                .build()
            return@withContext runCatching {
                http.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use null
                    val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                    root["source"]?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("http") }
                }
            }.getOrNull()
        }
        val slug = extractKickSlug(url) ?: return@withContext null
        val req = Request.Builder()
            .url("https://kick.com/api/v2/channels/$slug")
            .addHeader("Accept", "application/json")
            .addHeader("User-Agent", KICK_UA)
            .get()
            .build()
        runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                root["playback_url"]?.jsonPrimitive?.contentOrNull?.takeIf { it.startsWith("http") }
            }
        }.getOrNull()
    }

    companion object {
        private const val DESKTOP_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
        private const val KICK_UA = "DeckPlayer/1.0"
        private const val YT_CONSENT_COOKIE = "CONSENT=YES+1; SOCS=CAI"

        private val TWITCH_RE = Regex("twitch\\.tv/([A-Za-z0-9_]{2,32})(?:[/?#]|$)", RegexOption.IGNORE_CASE)
        private val TWITCH_VOD_RE = Regex("twitch\\.tv/videos/(\\d+)", RegexOption.IGNORE_CASE)
        private val KICK_RE = Regex("kick\\.com/([A-Za-z0-9_-]{2,32})(?:[/?#]|$)", RegexOption.IGNORE_CASE)
        private val KICK_VOD_RE = Regex("kick\\.com/[^/]+/videos/([0-9a-fA-F-]+)", RegexOption.IGNORE_CASE)
        private val YT_CHAN_BASE_RE = Regex(
            "(https?://(?:www\\.|m\\.)?youtube\\.com/(?:@[^/?#]+|channel/UC[A-Za-z0-9_-]+|c/[^/?#]+|user/[^/?#]+))",
            RegexOption.IGNORE_CASE
        )
        private val YT3_AVATAR_RE = Regex("""https://yt3\.(?:googleusercontent|ggpht)\.com/[^\s"'<>\\]+""")
        private val OG_IMAGE_RE = Regex("""<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']""", RegexOption.IGNORE_CASE)
        private val OG_TITLE_RE = Regex("""<meta\s+property=["']og:title["']\s+content=["']([^"']+)["']""", RegexOption.IGNORE_CASE)
        private val YT_VIDEO_ID_JSON_RE = Regex(""""videoId":"([A-Za-z0-9_-]{11})"""")
        private val YT_TITLE_JSON_RE = Regex(""""title":"((?:[^"\\]|\\.)+)"""")
        private val YT_AUTHOR_JSON_RE = Regex(""""author":"((?:[^"\\]|\\.)+)"""")
        private val YT_SHORT_DESC_RE = Regex(""""shortDescription":"((?:[^"\\]|\\.)*)"""")
        private val YT_CONCURRENT_VIEWERS_RE = Regex(""""concurrentViewers":"(\d+)"""")
        private val CAPTION_BASE_URL_RE = Regex(""""baseUrl":"(https://www\.youtube\.com/api/timedtext[^"]+)"""")
        private val XML_TEXT_RE = Regex("""<text\s+start="([\d.]+)"[^>]*>(.*?)</text>""", setOf(RegexOption.DOT_MATCHES_ALL, RegexOption.IGNORE_CASE))
        private val CHAPTER_LINE_RE = Regex("""^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\s+[-–—|•:]?\s*(.+)$""")

        fun parseTranscriptXml(xml: String): List<TranscriptLine> {
            if (xml.isBlank()) return emptyList()
            val out = mutableListOf<TranscriptLine>()
            for (m in XML_TEXT_RE.findAll(xml)) {
                val sec = m.groupValues[1].toDoubleOrNull()?.toLong() ?: continue
                val clean = m.groupValues[2]
                    .replace("&amp;", "&")
                    .replace("&quot;", "\"")
                    .replace("&#39;", "'")
                    .replace("&lt;", "<")
                    .replace("&gt;", ">")
                    .replace(Regex("<[^>]+>"), "")
                    .replace(Regex("\\s+"), " ")
                    .trim()
                if (clean.isNotBlank()) out.add(TranscriptLine(startSec = sec, text = clean))
                if (out.size >= 800) break
            }
            return out
        }
        private val RESERVED = setOf("videos", "directory", "downloads", "settings", "browse", "categories", "clips")

        fun isValidAvatarUrl(url: String?): Boolean {
            if (url.isNullOrBlank()) return false
            val low = url.trim().lowercase()
            if (!low.startsWith("http")) return false
            if (low.contains("gstatic.com") || low.contains("consent.google") ||
                low.contains("google.com/images") || low.contains("accounts.google") ||
                low.contains("googleg_")
            ) return false
            return true
        }

        fun extractYouTubeAvatarFromHtml(html: String): String? {
            val og = OG_IMAGE_RE.find(html)?.groupValues?.getOrNull(1)
            if (!og.isNullOrBlank() && (og.contains("yt3.googleusercontent.com") || og.contains("yt3.ggpht.com"))) {
                return og
            }
            return YT3_AVATAR_RE.find(html)?.value?.replace("\\u0026", "&")
        }

        private val YT_VIDEO_URL_RE = Regex("(?:youtube\\.com/(?:watch\\?.*v=|shorts/|embed/|live/)|youtu\\.be/)([A-Za-z0-9_-]{11})", RegexOption.IGNORE_CASE)

        fun unwrapDestinyBigscreen(url: String): String {
            val raw = url.trim()
            val uri = runCatching { java.net.URI(raw) }.getOrNull() ?: return raw
            val host = (uri.host ?: "").lowercase().removePrefix("www.").removePrefix("m.")
            if (host == "linkers.ooo") {
                val slug = extractLinkersSlug(raw) ?: return raw
                return "https://linkers.ooo/streaming/embed/player/$slug"
            }
            if (host != "destiny.gg") return raw
            val parts = (uri.fragment ?: "").trim().removePrefix("/").split("/").filter { it.isNotBlank() }
            if (parts.size < 2) return raw
            val id = parts[1].substringBefore("?").trim()
            if (id.isBlank()) return raw
            return when (parts[0].lowercase()) {
                "twitch" -> "https://www.twitch.tv/$id"
                "kick" -> "https://kick.com/$id"
                "youtube" -> "https://www.youtube.com/watch?v=$id"
                "linkers" -> "https://linkers.ooo/streaming/embed/player/${id.lowercase()}"
                else -> raw
            }
        }

        fun extractLinkersSlug(url: String): String? {
            val raw = url.trim()
            val uri = runCatching { java.net.URI(raw) }.getOrNull() ?: return null
            val host = (uri.host ?: "").lowercase().removePrefix("www.").removePrefix("m.")
            if (host == "destiny.gg") {
                val parts = (uri.fragment ?: "").trim().removePrefix("/").split("/").filter { it.isNotBlank() }
                if (parts.size >= 2 && parts[0].equals("linkers", ignoreCase = true)) {
                    val slug = parts[1].substringBefore("?").lowercase()
                    return if (slug.matches(Regex("[\\w-]{1,64}"))) slug else null
                }
                return null
            }
            if (host != "linkers.ooo") return null
            val path = (uri.path ?: "").trimEnd('/')
            val m = Regex("^/streaming/(?:embed/player/)?([\\w-]{1,64})$", RegexOption.IGNORE_CASE).find(path)
            return m?.groupValues?.getOrNull(1)?.lowercase()
        }

        fun extractYouTubeVideoId(url: String): String? =
            YT_VIDEO_URL_RE.find(unwrapDestinyBigscreen(url))?.groupValues?.getOrNull(1)

        fun extractTwitchLogin(url: String): String? {
            val m = TWITCH_RE.find(unwrapDestinyBigscreen(url))?.groupValues?.getOrNull(1)?.lowercase() ?: return null
            return if (m in RESERVED) null else m
        }

        fun extractTwitchVodId(url: String): String? =
            TWITCH_VOD_RE.find(unwrapDestinyBigscreen(url))?.groupValues?.getOrNull(1)

        fun extractKickSlug(url: String): String? {
            val m = KICK_RE.find(unwrapDestinyBigscreen(url))?.groupValues?.getOrNull(1)?.lowercase() ?: return null
            return if (m in RESERVED) null else m
        }

        fun normalizeYouTubeChannelBase(url: String): String? {
            val m = YT_CHAN_BASE_RE.find(url)?.groupValues?.getOrNull(1) ?: return null
            return m.replace("http://", "https://").replace("//m.youtube.com/", "//www.youtube.com/")
        }

        fun parseChaptersFromDescription(desc: String): List<VideoChapter> {
            if (desc.isBlank()) return emptyList()
            val out = mutableListOf<VideoChapter>()
            for (rawLine in desc.lines()) {
                val m = CHAPTER_LINE_RE.find(rawLine.trim()) ?: continue
                val h = m.groupValues[1].toLongOrNull() ?: 0L
                val min = m.groupValues[2].toLongOrNull() ?: 0L
                val sec = m.groupValues[3].toLongOrNull() ?: 0L
                val title = m.groupValues[4].trim().take(80)
                if (title.isBlank()) continue
                out.add(VideoChapter(title = title, startSec = h * 3600L + min * 60L + sec))
            }
            return if (out.size >= 2) out.distinctBy { it.startSec }.sortedBy { it.startSec } else emptyList()
        }

        private fun extractYtInitialData(html: String): String? {
            val marker = "var ytInitialData = "
            val start = html.indexOf(marker)
            if (start < 0) return null
            val jsonStart = start + marker.length
            val end = html.indexOf(";</script>", jsonStart)
            if (end <= jsonStart) return null
            return html.substring(jsonStart, end)
        }

        private fun ytText(el: JsonElement?): String {
            val obj = el as? JsonObject ?: return ""
            obj["simpleText"]?.jsonPrimitive?.contentOrNull?.let { if (it.isNotBlank()) return it }
            val runs = obj["runs"] as? JsonArray ?: return ""
            return runs.mapNotNull { (it as? JsonObject)?.get("text")?.jsonPrimitive?.contentOrNull }.joinToString("")
        }

        private fun parseDurationText(t: String): Long {
            val parts = t.trim().split(":").mapNotNull { it.toLongOrNull() }
            return when (parts.size) {
                3 -> parts[0] * 3600L + parts[1] * 60L + parts[2]
                2 -> parts[0] * 60L + parts[1]
                else -> 0L
            }
        }

        private fun parseCompactCount(t: String): Long {
            val clean = t.replace(",", "")
            val m = Regex("""([\d.]+)\s*([KMB])?""", RegexOption.IGNORE_CASE).find(clean) ?: return 0L
            val n = m.groupValues[1].toDoubleOrNull() ?: return 0L
            val mult = when (m.groupValues[2].uppercase()) {
                "K" -> 1_000.0
                "M" -> 1_000_000.0
                "B" -> 1_000_000_000.0
                else -> 1.0
            }
            return (n * mult).toLong()
        }

        private fun parseRelativeAgeToMs(t: String, now: Long): Long {
            val low = t.lowercase().trim()
            if (low.contains("just now")) return now
            val shortM = Regex("""(\d+)\s*(mo|[smhdwy])\s+ago""").find(low)
            if (shortM != null) {
                val n = shortM.groupValues[1].toLongOrNull() ?: 1L
                val unitMs = when (shortM.groupValues[2]) {
                    "s" -> 1000L
                    "m" -> 60_000L
                    "h" -> 3_600_000L
                    "d" -> 86_400_000L
                    "w" -> 7L * 86_400_000L
                    "mo" -> 30L * 86_400_000L
                    "y" -> 365L * 86_400_000L
                    else -> 86_400_000L
                }
                return (now - n * unitMs).coerceAtLeast(1L)
            }
            val m = Regex("""(\d+)\s*(second|minute|hour|day|week|month|year)""").find(low) ?: return now - 86_400_000L * 365L
            val n = m.groupValues[1].toLongOrNull() ?: 1L
            val unitMs = when (m.groupValues[2]) {
                "second" -> 1000L
                "minute" -> 60_000L
                "hour" -> 3_600_000L
                "day" -> 86_400_000L
                "week" -> 7L * 86_400_000L
                "month" -> 30L * 86_400_000L
                "year" -> 365L * 86_400_000L
                else -> 86_400_000L
            }
            return (now - n * unitMs).coerceAtLeast(1L)
        }

        private fun relativeAge(ts: Long): String {
            if (ts <= 0L) return ""
            val diff = (System.currentTimeMillis() - ts).coerceAtLeast(0L)
            val mins = diff / 60_000L
            val hrs = mins / 60L
            val days = hrs / 24L
            return when {
                days >= 30 -> "${days / 30}mo ago"
                days >= 1 -> "${days}d ago"
                hrs >= 1 -> "${hrs}h ago"
                mins >= 1 -> "${mins}m ago"
                else -> "just now"
            }
        }

        private fun unescapeJsonString(s: String): String =
            s.replace("\\n", "\n")
                .replace("\\r", "")
                .replace("\\t", " ")
                .replace("\\\"", "\"")
                .replace("\\/", "/")
                .replace("\\\\", "\\")
                .replace("\\u0026", "&")
    }
}
