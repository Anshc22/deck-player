package app.deck.player.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import okhttp3.Call
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.net.URI
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

@Serializable
data class LocalDownloadMeta(
    val fileId: String = "",
    val fileName: String = "",
    val title: String = "",
    val show: String = "",
    val season: Int? = null,
    val episode: Int? = null,
    val epTag: String = "",
    val originUrl: String = "",
    val downloadedAt: Long = 0
)

/**
 * Resumable HTTP 206 Range + If-Range (.part / .part.etag) LAN downloader + offline catalog scanner.
 * Matches Desktop Deck's `main-modules/lan-media.js` transfer safety guarantees:
 *   - Private LAN / Tailscale host validation
 *   - Automatic 416 recovery
 *   - Atomic `.part` -> final rename
 *   - Automatic sidecar `.srt` / `.vtt` / `.ass` subtitle download
 *   - Throttled progress updates (150 ms) to keep UI at locked 60-120+ FPS
 */
class LanDownloadManager(
    private val baseDir: File,
    private val http: OkHttpClient = defaultDownloadClient()
) {
    private val _tasks = MutableStateFlow<Map<String, DownloadTaskState>>(emptyMap())
    val tasks: StateFlow<Map<String, DownloadTaskState>> = _tasks.asStateFlow()

    private class ActiveHandle(
        val fileId: String,
        val partFile: File,
        val etagFile: File,
        val cancelled: AtomicBoolean = AtomicBoolean(false),
        @Volatile var call: Call? = null
    )

    private val active = ConcurrentHashMap<String, ActiveHandle>()

    fun hasActiveDownloads(): Boolean = active.isNotEmpty()

    fun cancel(transferId: String) {
        val h = active[transferId] ?: return
        h.cancelled.set(true)
        runCatching { h.call?.cancel() }
        runCatching { h.partFile.delete() }
        runCatching { h.etagFile.delete() }
        _tasks.update { cur ->
            val prev = cur[transferId] ?: return@update cur
            cur + (transferId to prev.copy(status = "cancelled", error = "Cancelled"))
        }
    }

    fun clearFinishedTasks() {
        _tasks.update { cur ->
            cur.filterValues { it.status == "starting" || it.status == "downloading" }
        }
    }

    suspend fun downloadEpisode(
        ep: TvEpisodeItem,
        onProgressNotify: ((DownloadTaskState) -> Unit)? = null
    ): Result<DownloadedFile> = withContext(Dispatchers.IO) {
        val baseUrl = ep.baseUrl.orEmpty().trimEnd('/')
        val token = ep.token.orEmpty()
        if (baseUrl.isBlank() || token.isBlank() || ep.id.isBlank()) {
            return@withContext Result.failure(IllegalArgumentException("Missing LAN peer connection details."))
        }

        // Prevent duplicate concurrent transfer of the same fileId
        if (active.values.any { it.fileId == ep.id }) {
            return@withContext Result.failure(IllegalStateException("Already downloading ${ep.title}."))
        }

        val transferId = "dl-${ep.id}-${System.currentTimeMillis().toString(36)}"
        val showDir = sanitizeSegment(ep.show, "").takeIf { it.isNotBlank() }
        val safeName = sanitizeSegment(ep.fileName.ifBlank { "${ep.id}.mkv" }, "${ep.id}.mkv")
        val targetDir = if (showDir != null) File(baseDir, showDir) else baseDir
        targetDir.mkdirs()
        val destFile = File(targetDir, safeName)

        val initState = DownloadTaskState(
            transferId = transferId,
            fileId = ep.id,
            fileName = safeName,
            title = ep.title,
            show = ep.show,
            peerName = ep.peerName ?: "PC",
            status = "starting",
            totalBytes = ep.size
        )
        _tasks.update { it + (transferId to initState) }
        onProgressNotify?.invoke(initState)

        val streamUrl = LanPeerClient.buildStreamUrl(baseUrl, ep.id, safeName)
        val result = downloadBinary(
            transferId = transferId,
            fileId = ep.id,
            url = streamUrl,
            token = token,
            accountTag = ep.accountTag.orEmpty(),
            destFile = destFile,
            expectedSize = ep.size,
            onProgress = { received, total, speed, eta ->
                val pct = if (total > 0L) ((received * 100L) / total).toInt().coerceIn(0, 100) else 0
                val next = initState.copy(
                    status = "downloading",
                    receivedBytes = received,
                    totalBytes = total,
                    pct = pct,
                    speedBps = speed,
                    etaSec = eta,
                    destPath = destFile.absolutePath
                )
                _tasks.update { it + (transferId to next) }
                onProgressNotify?.invoke(next)
            }
        )

        if (result.isFailure) {
            val err = result.exceptionOrNull()
            val cancelled = err?.message == "Cancelled"
            val failState = initState.copy(
                status = if (cancelled) "cancelled" else "error",
                error = err?.message ?: "Transfer failed"
            )
            _tasks.update { it + (transferId to failState) }
            onProgressNotify?.invoke(failState)
            return@withContext Result.failure(err ?: IllegalStateException("Transfer failed"))
        }

        // Best-effort sidecar subtitles download
        val downloadedSubs = mutableListOf<String>()
        for (sub in ep.remoteSubs) {
            val safeSub = sanitizeSegment(sub.name, "")
            if (safeSub.isBlank()) continue
            val ext = safeSub.substringAfterLast('.', "").lowercase()
            if (ext !in SUB_EXT) continue
            val subDest = File(targetDir, safeSub)
            val subUrl = LanPeerClient.buildSubUrl(baseUrl, ep.id, sub.name)
            val sr = downloadBinary(
                transferId = "$transferId-sub-${downloadedSubs.size}",
                fileId = "",
                url = subUrl,
                token = token,
                accountTag = ep.accountTag.orEmpty(),
                destFile = subDest,
                expectedSize = sub.size,
                onProgress = null
            )
            if (sr.isSuccess) downloadedSubs.add(subDest.absolutePath)
        }

        val now = System.currentTimeMillis()
        val metaFile = File(targetDir, "$safeName.deckmeta.json")
        runCatching {
            val meta = LocalDownloadMeta(
                fileId = ep.id,
                fileName = safeName,
                title = ep.title,
                show = ep.show,
                season = ep.season.takeIf { it > 0 },
                episode = ep.episode.takeIf { it > 0 },
                epTag = ep.epTag,
                originUrl = ep.originUrl,
                downloadedAt = now
            )
            metaFile.writeText(SyncMerge.json.encodeToString(meta), StandardCharsets.UTF_8)
        }

        val finalSize = destFile.length()
        val doneState = initState.copy(
            status = "done",
            receivedBytes = finalSize,
            totalBytes = finalSize,
            pct = 100,
            destPath = destFile.absolutePath
        )
        _tasks.update { it + (transferId to doneState) }
        onProgressNotify?.invoke(doneState)

        Result.success(
            DownloadedFile(
                fileId = ep.id,
                fileName = safeName,
                localPath = destFile.absolutePath,
                show = ep.show,
                season = ep.season.takeIf { it > 0 },
                episode = ep.episode.takeIf { it > 0 },
                epTag = ep.epTag,
                title = ep.title,
                size = finalSize,
                originUrl = ep.originUrl,
                subs = downloadedSubs,
                downloadedAt = now
            )
        )
    }

    internal fun downloadBinary(
        transferId: String,
        fileId: String,
        url: String,
        token: String,
        accountTag: String,
        destFile: File,
        expectedSize: Long,
        onProgress: ((received: Long, total: Long, speedBps: Long, etaSec: Long) -> Unit)?,
        retried416: Boolean = false
    ): Result<File> {
        val uri = runCatching { URI(url) }.getOrNull()
            ?: return Result.failure(IllegalArgumentException("Invalid transfer URL"))
        if (uri.scheme !in setOf("http", "https") || !LanPeerClient.isPrivateLanHost(uri.host)) {
            return Result.failure(SecurityException("Refused non-LAN peer transfer URL."))
        }

        destFile.parentFile?.mkdirs()
        val partFile = File(destFile.parentFile, destFile.name + ".part")
        val etagFile = File(destFile.parentFile, destFile.name + ".part.etag")

        var existingBytes = 0L
        var savedEtag = ""
        if (partFile.exists() && partFile.isFile) {
            val len = partFile.length()
            if (len > 0L && (expectedSize <= 0L || len < expectedSize)) {
                existingBytes = len
                if (etagFile.exists()) savedEtag = runCatching { etagFile.readText(StandardCharsets.UTF_8).trim() }.getOrDefault("")
            } else {
                partFile.delete()
                etagFile.delete()
            }
        }

        val reqBuilder = Request.Builder()
            .url(url)
            .addHeader("X-Deck-Token", token)
        if (accountTag.isNotBlank()) reqBuilder.addHeader("X-Deck-Account", accountTag)
        if (existingBytes > 0L) {
            reqBuilder.addHeader("Range", "bytes=$existingBytes-")
            if (savedEtag.isNotBlank()) reqBuilder.addHeader("If-Range", savedEtag)
        }

        val handle = ActiveHandle(fileId = fileId, partFile = partFile, etagFile = etagFile)
        val call = http.newCall(reqBuilder.build())
        handle.call = call
        active[transferId] = handle

        return try {
            call.execute().use { resp ->
                if (resp.code == 416 && existingBytes > 0L && !retried416) {
                    active.remove(transferId)
                    partFile.delete()
                    etagFile.delete()
                    return downloadBinary(
                        transferId = transferId,
                        fileId = fileId,
                        url = url,
                        token = token,
                        accountTag = accountTag,
                        destFile = destFile,
                        expectedSize = expectedSize,
                        onProgress = onProgress,
                        retried416 = true
                    )
                }
                if (resp.code != 200 && resp.code != 206) {
                    return Result.failure(IllegalStateException("HTTP ${resp.code} from peer"))
                }
                val respEtag = resp.header("ETag").orEmpty().trim()
                if (respEtag.isNotBlank()) {
                    runCatching { etagFile.writeText(respEtag, StandardCharsets.UTF_8) }
                }
                val resuming = resp.code == 206 && existingBytes > 0L
                val startOffset = if (resuming) existingBytes else 0L
                val cl = resp.header("Content-Length")?.toLongOrNull() ?: 0L
                val totalBytes = if (cl > 0L) startOffset + cl else expectedSize

                val bodyStream = resp.body?.byteStream()
                    ?: return Result.failure(IllegalStateException("Empty response body"))

                val buf = ByteArray(64 * 1024)
                var received = startOffset
                var bytesSinceStart = 0L
                val startedAt = System.currentTimeMillis()
                var lastEmit = 0L

                FileOutputStream(partFile, resuming).use { out ->
                    while (true) {
                        if (handle.cancelled.get()) {
                            throw IllegalStateException("Cancelled")
                        }
                        val n = bodyStream.read(buf)
                        if (n <= 0) break
                        out.write(buf, 0, n)
                        received += n
                        bytesSinceStart += n
                        if (onProgress != null) {
                            val now = System.currentTimeMillis()
                            if (now - lastEmit >= 150L) {
                                lastEmit = now
                                val elapsedSec = ((now - startedAt) / 1000.0).coerceAtLeast(0.1)
                                val speedBps = (bytesSinceStart / elapsedSec).toLong()
                                val rem = if (totalBytes > 0L) (totalBytes - received).coerceAtLeast(0L) else 0L
                                val etaSec = if (speedBps > 0L) rem / speedBps else 0L
                                onProgress(received, totalBytes, speedBps, etaSec)
                            }
                        }
                    }
                    out.fd.sync()
                }

                if (handle.cancelled.get()) {
                    partFile.delete()
                    etagFile.delete()
                    return Result.failure(IllegalStateException("Cancelled"))
                }
                if (totalBytes > 0L && received != totalBytes) {
                    return Result.failure(
                        IllegalStateException("Incomplete transfer ($received/$totalBytes bytes) — tap Save again to resume.")
                    )
                }
                if (destFile.exists()) destFile.delete()
                if (!partFile.renameTo(destFile)) {
                    partFile.copyTo(destFile, overwrite = true)
                    partFile.delete()
                }
                etagFile.delete()
                Result.success(destFile)
            }
        } catch (e: Throwable) {
            if (handle.cancelled.get()) {
                partFile.delete()
                etagFile.delete()
                Result.failure(IllegalStateException("Cancelled"))
            } else {
                Result.failure(e)
            }
        } finally {
            active.remove(transferId)
        }
    }

    fun scanDownloadedFiles(): List<DownloadedFile> {
        if (!baseDir.exists()) return emptyList()
        val out = mutableListOf<DownloadedFile>()
        fun walk(dir: File, depth: Int) {
            if (depth > 3) return
            val files = dir.listFiles() ?: return
            val allNames = files.filter { it.isFile }
            for (f in allNames) {
                val ext = f.extension.lowercase()
                if (ext !in MEDIA_EXT) continue
                val stem = f.nameWithoutExtension.lowercase()
                val subs = allNames.filter {
                    it.extension.lowercase() in SUB_EXT && it.name.lowercase().startsWith(stem)
                }.map { it.absolutePath }

                val metaFile = File(dir, "${f.name}.deckmeta.json")
                val meta = if (metaFile.exists()) {
                    runCatching {
                        SyncMerge.json.decodeFromString<LocalDownloadMeta>(metaFile.readText(StandardCharsets.UTF_8))
                    }.getOrNull()
                } else null

                val fallbackShow = if (dir != baseDir) dir.name else ""
                out.add(
                    DownloadedFile(
                        fileId = meta?.fileId.orEmpty().ifBlank { f.name.lowercase() },
                        fileName = f.name,
                        localPath = f.absolutePath,
                        show = meta?.show.orEmpty().ifBlank { fallbackShow },
                        season = meta?.season,
                        episode = meta?.episode,
                        epTag = meta?.epTag.orEmpty(),
                        title = meta?.title.orEmpty().ifBlank { f.nameWithoutExtension },
                        size = f.length(),
                        originUrl = meta?.originUrl.orEmpty(),
                        subs = subs,
                        downloadedAt = meta?.downloadedAt ?: f.lastModified()
                    )
                )
            }
            files.filter { it.isDirectory }.forEach { walk(it, depth + 1) }
        }
        walk(baseDir, 0)
        return out.sortedByDescending { it.downloadedAt }
    }

    fun deleteDownloadedFile(localPath: String): Boolean {
        val f = File(localPath)
        val canonicalBase = runCatching { baseDir.canonicalPath }.getOrDefault(baseDir.absolutePath)
        val canonicalTarget = runCatching { f.canonicalPath }.getOrDefault(f.absolutePath)
        if (!canonicalTarget.startsWith(canonicalBase)) return false
        val ok = f.delete()
        File(f.parentFile, "${f.name}.deckmeta.json").delete()
        File(f.parentFile, "${f.name}.part").delete()
        File(f.parentFile, "${f.name}.part.etag").delete()
        return ok
    }

    companion object {
        val MEDIA_EXT = setOf("mp4", "m4v", "mkv", "webm", "mov", "avi", "ts", "m2ts", "mp3", "m4a", "flac", "opus", "ogg")
        val SUB_EXT = setOf("srt", "vtt", "ass", "ssa", "sub")

        fun sanitizeSegment(name: String?, fallback: String): String {
            val cleaned = (name ?: "")
                .replace(Regex("[<>:\"/\\\\|?*\\x00-\\x1f]"), " ")
                .replace(Regex("\\s+"), " ")
                .trim { it == '.' || it == ' ' }
                .take(140)
            return cleaned.ifBlank { fallback }
        }

        fun defaultDownloadClient(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .build()
    }
}
