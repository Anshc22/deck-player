package app.deck.player.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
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

    private fun normMovieTitle(raw: String): String =
        raw.lowercase()
            .replace(Regex("\\(\\s*(?:19|20)\\d{2}\\s*\\)"), " ")
            .replace(Regex("[^a-z0-9]+"), " ")
            .trim()

    fun getCachedMovie(rawTitle: String): TvMazeEntry? {
        val norm = normMovieTitle(rawTitle)
        if (norm.length < 2) return null
        val entry = cache["movie:$norm"] ?: return null
        val age = System.currentTimeMillis() - entry.fetchedAt
        val maxAge = if (entry.miss) missTtlMs else ttlMs
        return if (age <= maxAge) entry else null
    }

    suspend fun fetchMoviePoster(rawTitle: String): TvMazeEntry? {
        val clean = rawTitle.replace(Regex("\\(\\s*(?:19|20)\\d{2}\\s*\\)"), "").replace(Regex("\\s+"), " ").trim()
        val norm = normMovieTitle(clean)
        if (norm.length < 2) return null
        getCachedMovie(rawTitle)?.let { return if (it.miss) null else it }
        val yearMatch = Regex("\\b((?:19|20)\\d{2})\\b").find(rawTitle)?.groupValues?.getOrNull(1).orEmpty()

        return withContext(Dispatchers.IO) {
            val k = "movie:$norm"
            var found: TvMazeEntry? = null

            // 1. IMDb public suggestion API (free, zero API key, global incl. 2026 releases)
            runCatching {
                val qStr = listOf(clean, yearMatch).filter { it.isNotBlank() }.joinToString(" ")
                val imdbUrl = "https://v3.sg.media-imdb.com/suggestion/x/${URLEncoder.encode(qStr, "UTF-8")}.json"
                http.newCall(Request.Builder().url(imdbUrl).header("User-Agent", "DeckPlayer/1.3").get().build()).execute().use { resp ->
                    if (!resp.isSuccessful) return@use
                    val rows = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty())
                        .jsonObject["d"] as? JsonArray ?: return@use
                    var bestPoster = ""
                    var bestSummary = ""
                    var bestScore = -1
                    for (el in rows) {
                        val obj = el as? JsonObject ?: continue
                        val tName = obj["l"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        val imgObj = obj["i"] as? JsonObject
                        val art = imgObj?.get("imageUrl")?.jsonPrimitive?.contentOrNull.orEmpty()
                        if (tName.isBlank() || art.isBlank()) continue
                        val qid = obj["qid"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        if (qid.isNotBlank() && !Regex("^(movie|tvMovie|short|video|tvSpecial|tvSeries|tvMiniSeries)$", RegexOption.IGNORE_CASE).matches(qid)) continue
                        val cand = normMovieTitle(tName)
                        var score = when {
                            cand == norm -> 100
                            cand.contains(norm) || norm.contains(cand) -> 65
                            else -> 0
                        }
                        if (score <= 0) continue
                        if (qid.equals("movie", ignoreCase = true)) score += 15
                        val relYr = obj["y"]?.jsonPrimitive?.contentOrNull.orEmpty()
                        if (yearMatch.isNotBlank() && relYr == yearMatch) score += 35
                        if (score > bestScore) {
                            bestScore = score
                            bestPoster = art.replace(Regex("\\._V1_(\\.[a-z]+)$", RegexOption.IGNORE_CASE), "._V1_UX420_\$1")
                            bestSummary = obj["s"]?.jsonPrimitive?.contentOrNull.orEmpty().take(220)
                        }
                    }
                    if (bestPoster.isNotBlank() && bestScore >= 60) {
                        found = TvMazeEntry(posterUrl = bestPoster, summary = bestSummary, fetchedAt = System.currentTimeMillis(), miss = false)
                    }
                }
            }

            // 2. iTunes Search API fallback (US catalog, 600x900 2:3 movie posters)
            if (found == null) {
                runCatching {
                    val url = "https://itunes.apple.com/search?country=US&media=movie&entity=movie&limit=8&term=${URLEncoder.encode(clean, "UTF-8")}"
                    http.newCall(Request.Builder().url(url).get().build()).execute().use { resp ->
                        if (!resp.isSuccessful) return@use
                        val results = SyncMerge.json.parseToJsonElement(resp.body?.string().orEmpty())
                            .jsonObject["results"] as? JsonArray ?: return@use
                        var bestPoster = ""
                        var bestSummary = ""
                        var bestScore = -1
                        for (el in results) {
                            val obj = el as? JsonObject ?: continue
                            val tName = obj["trackName"]?.jsonPrimitive?.contentOrNull.orEmpty()
                            val art = obj["artworkUrl100"]?.jsonPrimitive?.contentOrNull.orEmpty()
                            if (tName.isBlank() || art.isBlank()) continue
                            val cand = normMovieTitle(tName)
                            var score = when {
                                cand == norm -> 100
                                cand.contains(norm) || norm.contains(cand) -> 60
                                else -> 0
                            }
                            if (score <= 0) continue
                            val relYr = obj["releaseDate"]?.jsonPrimitive?.contentOrNull.orEmpty().take(4)
                            if (yearMatch.isNotBlank() && relYr == yearMatch) score += 35
                            if (score > bestScore) {
                                bestScore = score
                                bestPoster = art.replace(Regex("/\\d+x\\d+bb\\."), "/600x900bb.")
                                bestSummary = (obj["shortDescription"] ?: obj["longDescription"])?.jsonPrimitive?.contentOrNull.orEmpty().take(220)
                            }
                        }
                        if (bestPoster.isNotBlank() && bestScore >= 60) {
                            found = TvMazeEntry(posterUrl = bestPoster, summary = bestSummary, fetchedAt = System.currentTimeMillis(), miss = false)
                        }
                    }
                }
            }

            val entry = found ?: TvMazeEntry(fetchedAt = System.currentTimeMillis(), miss = true)
            cache[k] = entry
            saveCache()
            if (entry.miss) null else entry
        }
    }
}
