package app.deck.player.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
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
    val fetchedAt: Long = 0L,
    val miss: Boolean = false
)

/**
 * Lightweight, zero-API-key metadata, channel-avatar cache, and live-channel checker
 * for YouTube, Twitch, and Kick. Runs strictly on Dispatchers.IO.
 */
class PlatformMetaClient(
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build(),
    private val avatarCacheFile: File? = null
) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val twitchClientId = "kimne78kx3ncx6brgo4mv6wki5h1ko"
    private val avatarCache = ConcurrentHashMap<String, CachedAvatarEntry>()
    private val avatarTtlMs = 14L * 86_400_000L
    private val missTtlMs = 24L * 3_600_000L

    init {
        loadAvatarCache()
    }

    private fun loadAvatarCache() {
        val f = avatarCacheFile ?: return
        if (!f.exists()) return
        runCatching {
            val map = SyncMerge.json.decodeFromString<Map<String, CachedAvatarEntry>>(f.readText(StandardCharsets.UTF_8))
            avatarCache.putAll(map)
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
        return if (e.miss || e.url.isBlank()) null else e.url
    }

    fun putCachedAvatar(key: String, avatarUrl: String?) {
        val clean = key.trim().lowercase()
        if (clean.isBlank()) return
        val u = avatarUrl.orEmpty().trim()
        avatarCache[clean] = CachedAvatarEntry(
            url = u,
            fetchedAt = System.currentTimeMillis(),
            miss = u.isBlank()
        )
        saveAvatarCache()
    }

    suspend fun resolveChannelAvatar(url: String, platform: String): String? {
        val cleanUrl = url.trim()
        if (cleanUrl.isBlank()) return null
        getCachedAvatar(cleanUrl)?.let { return it }

        return withContext(Dispatchers.IO) {
            val resolved: String? = when (platform.lowercase()) {
                "twitch" -> fetchTwitchAvatar(cleanUrl)
                "kick" -> fetchKickAvatar(cleanUrl)
                "youtube", "youtube-channel" -> fetchYouTubeChannelAvatar(cleanUrl)
                else -> null
            }
            putCachedAvatar(cleanUrl, resolved)
            resolved
        }
    }

    private fun fetchTwitchAvatar(url: String): String? {
        val login = extractTwitchLogin(url) ?: return null
        val query = """query { user(login: "$login") { profileImageURL(width: 150) } }"""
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
                ((root["data"] as? JsonObject)?.get("user") as? JsonObject)
                    ?.get("profileImageURL")?.jsonPrimitive?.contentOrNull
            }
        }.getOrNull()
    }

    private fun fetchKickAvatar(url: String): String? {
        val slug = extractKickSlug(url) ?: return null
        val req = Request.Builder()
            .url("https://kick.com/api/v2/channels/$slug")
            .addHeader("Accept", "application/json")
            .addHeader("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36")
            .get()
            .build()
        return runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val root = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                (root["user"] as? JsonObject)?.get("profile_pic")?.jsonPrimitive?.contentOrNull
            }
        }.getOrNull()
    }

    private suspend fun fetchYouTubeChannelAvatar(url: String): String? {
        val channelUrl = if (url.contains("/watch", true) || url.contains("youtu.be/", true) || url.contains("/shorts/", true)) {
            resolveLinkMetadata(url)?.authorUrl.orEmpty()
        } else {
            url
        }
        if (channelUrl.isBlank()) return null
        getCachedAvatar(channelUrl)?.let { return it }
        val req = Request.Builder()
            .url(channelUrl)
            .addHeader("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36")
            .get()
            .build()
        val img = runCatching {
            http.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val html = resp.body?.string().orEmpty()
                OG_IMAGE_RE.find(html)?.groupValues?.getOrNull(1)
                    ?.takeIf { it.startsWith("https://") }
            }
        }.getOrNull()
        if (!img.isNullOrBlank()) putCachedAvatar(channelUrl, img)
        return img
    }

    suspend fun resolveLinkMetadata(url: String): ResolvedLinkMeta? = withContext(Dispatchers.IO) {
        val clean = url.trim()
        if (clean.contains("youtube.com", true) || clean.contains("youtu.be", true)) {
            val enc = URLEncoder.encode(clean, "UTF-8")
            val req = Request.Builder()
                .url("https://www.youtube.com/oembed?url=$enc&format=json")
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

    suspend fun checkFavoritesLiveStatus(favorites: List<SavedMediaItem>): Map<String, LiveChannelStatus> =
        coroutineScope {
            val candidates = favorites
                .filter { it.platform == "twitch" || it.platform == "kick" }
                .take(40)
            if (candidates.isEmpty()) return@coroutineScope emptyMap()

            val results = candidates.map { item ->
                async(Dispatchers.IO) {
                    when (item.platform) {
                        "twitch" -> checkTwitchChannel(item)
                        "kick" -> checkKickChannel(item)
                        else -> null
                    }
                }
            }.awaitAll().filterNotNull()

            results.forEach { st ->
                if (!st.avatarUrl.isNullOrBlank()) putCachedAvatar(st.url, st.avatarUrl)
            }
            results.associateBy { it.url.lowercase() }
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
                val avatar = user["profileImageURL"]?.jsonPrimitive?.contentOrNull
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
            .addHeader("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36")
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
                val avatar = userObj?.get("profile_pic")?.jsonPrimitive?.contentOrNull
                if (!live) {
                    LiveChannelStatus(item.url, "kick", name, isLive = false, avatarUrl = avatar)
                } else {
                    val thumb = (ls?.get("thumbnail") as? JsonObject)?.get("url")?.jsonPrimitive?.contentOrNull
                    LiveChannelStatus(
                        url = item.url,
                        platform = "kick",
                        channelName = name,
                        isLive = true,
                        viewerCount = ls?.get("viewer_count")?.jsonPrimitive?.intOrNull ?: 0,
                        streamTitle = ls?.get("session_title")?.jsonPrimitive?.contentOrNull.orEmpty(),
                        thumbUrl = thumb,
                        avatarUrl = avatar
                    )
                }
            }
        }.getOrNull()
    }

    companion object {
        private val TWITCH_RE = Regex("twitch\\.tv/([A-Za-z0-9_]{2,32})(?:[/?#]|$)", RegexOption.IGNORE_CASE)
        private val KICK_RE = Regex("kick\\.com/([A-Za-z0-9_-]{2,32})(?:[/?#]|$)", RegexOption.IGNORE_CASE)
        private val OG_IMAGE_RE = Regex("""<meta\s+property=["']og:image["']\s+content=["']([^"']+)["']""", RegexOption.IGNORE_CASE)
        private val RESERVED = setOf("videos", "directory", "downloads", "settings", "browse", "categories", "clips")

        fun extractTwitchLogin(url: String): String? {
            val m = TWITCH_RE.find(url)?.groupValues?.getOrNull(1)?.lowercase() ?: return null
            return if (m in RESERVED) null else m
        }

        fun extractKickSlug(url: String): String? {
            val m = KICK_RE.find(url)?.groupValues?.getOrNull(1)?.lowercase() ?: return null
            return if (m in RESERVED) null else m
        }
    }
}
