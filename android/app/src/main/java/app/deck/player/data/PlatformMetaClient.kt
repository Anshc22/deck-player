package app.deck.player.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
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
import java.net.URLEncoder
import java.util.concurrent.TimeUnit

data class ResolvedLinkMeta(
    val title: String,
    val channel: String = "",
    val thumbUrl: String? = null
)

/**
 * Lightweight, zero-API-key metadata & live-channel checker for YouTube, Twitch, and Kick.
 * Runs strictly on Dispatchers.IO so Compose stays locked at 60-120+ FPS.
 */
class PlatformMetaClient(
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()
) {
    private val jsonMedia = "application/json; charset=utf-8".toMediaType()
    private val twitchClientId = "kimne78kx3ncx6brgo4mv6wki5h1ko"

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
                    val thumb = obj["thumbnail_url"]?.jsonPrimitive?.contentOrNull
                    if (title.isNotBlank()) ResolvedLinkMeta(title, author, thumb) else null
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
