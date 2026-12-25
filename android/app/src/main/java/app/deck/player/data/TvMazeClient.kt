package app.deck.player.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

@Serializable
data class TvMazeEntry(
    val posterUrl: String = "",
    val summary: String = "",
    val fetchedAt: Long = 0,
    val miss: Boolean = false
)

/**
 * Free, zero-API-key TVMaze poster & summary cache (matching Desktop Deck's `tv_maze_meta_v1`).
 */
class TvMazeClient(
    private val cacheFile: File,
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(6, TimeUnit.SECONDS)
        .readTimeout(8, TimeUnit.SECONDS)
        .build()
) {
    private val cache = ConcurrentHashMap<String, TvMazeEntry>()
    private val ttlMs = 14L * 86_400_000L
    private val missTtlMs = 24L * 3_600_000L

    init {
        loadCache()
    }

    private fun loadCache() {
        if (!cacheFile.exists()) return
        runCatching {
            val map = SyncMerge.json.decodeFromString<Map<String, TvMazeEntry>>(cacheFile.readText(StandardCharsets.UTF_8))
            cache.putAll(map)
        }
    }

    private fun saveCache() {
        runCatching {
            cacheFile.parentFile?.mkdirs()
            cacheFile.writeText(SyncMerge.json.encodeToString(cache.toMap()), StandardCharsets.UTF_8)
        }
    }

    fun getCached(showName: String): TvMazeEntry? {
        val k = showName.trim().lowercase()
        val entry = cache[k] ?: return null
        val age = System.currentTimeMillis() - entry.fetchedAt
        val maxAge = if (entry.miss) missTtlMs else ttlMs
        return if (age <= maxAge) entry else null
    }

    suspend fun fetchPoster(showName: String): TvMazeEntry? {
        val clean = showName.trim()
        if (clean.length < 2) return null
        getCached(clean)?.let { return if (it.miss) null else it }

        return withContext(Dispatchers.IO) {
            val k = clean.lowercase()
            val url = "https://api.tvmaze.com/singlesearch/shows?q=${URLEncoder.encode(clean, "UTF-8")}"
            val req = Request.Builder().url(url).get().build()
            val entry = runCatching {
                http.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) {
                        return@use TvMazeEntry(fetchedAt = System.currentTimeMillis(), miss = true)
                    }
                    val obj = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty()).jsonObject
                    val img = obj["image"] as? JsonObject
                    val poster = img?.get("medium")?.jsonPrimitive?.contentOrNull
                        ?: img?.get("original")?.jsonPrimitive?.contentOrNull
                        ?: ""
                    val rawSummary = obj["summary"]?.jsonPrimitive?.contentOrNull.orEmpty()
                    val plainSummary = rawSummary.replace(Regex("<[^>]+>"), "").trim().take(220)
                    TvMazeEntry(
                        posterUrl = poster.replace("http://", "https://"),
                        summary = plainSummary,
                        fetchedAt = System.currentTimeMillis(),
                        miss = poster.isBlank()
                    )
                }
            }.getOrElse {
                TvMazeEntry(fetchedAt = System.currentTimeMillis(), miss = true)
            }
            cache[k] = entry
            saveCache()
            if (entry.miss) null else entry
        }
    }
}
