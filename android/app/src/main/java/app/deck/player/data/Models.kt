package app.deck.player.data

import androidx.compose.runtime.Immutable
import kotlinx.serialization.Serializable

@Immutable
@Serializable
data class BucketMeta(
    val revision: Long = 0,
    val hash: String = "",
    val byteSize: Int = 0,
    val updatedAt: String = ""
)

@Immutable
@Serializable
data class BandwidthStats(
    val monthKey: String = "",
    val bytesUp: Long = 0,
    val bytesDown: Long = 0
)

@Immutable
data class SyncStatus(
    val configured: Boolean = false,
    val signedIn: Boolean = false,
    val unlocked: Boolean = false,
    val enabled: Boolean = false,
    val syncing: Boolean = false,
    val url: String = "",
    val anonKeySet: Boolean = false,
    val email: String = "",
    val userId: String = "",
    val deviceId: String = "",
    val lastSyncedAt: Long = 0,
    val lastError: String = "",
    val paused: Boolean = false,
    val offline: Boolean = false,
    val buckets: Map<String, BucketMeta> = emptyMap(),
    val stats: BandwidthStats = BandwidthStats()
)

@Immutable
@Serializable
data class SyncedLanPeerRecord(
    val peerId: String = "",
    val deviceName: String = "",
    val arch: String = "",
    val ips: List<String> = emptyList(),
    val port: Int = 0,
    val token: String = "",
    val accountTag: String = "",
    val fileCount: Int = 0,
    val updatedAt: Long = 0,
    val deleted: Boolean = false
)

@Immutable
@Serializable
data class LanSubtitle(
    val name: String = "",
    val ext: String = "",
    val size: Long = 0
)

@Immutable
@Serializable
data class LanCatalogItem(
    val id: String = "",
    val fileName: String = "",
    val ext: String = "",
    val size: Long = 0,
    val mtimeMs: Long = 0,
    val url: String = "",
    val title: String = "",
    val show: String = "",
    val season: Int? = null,
    val episode: Int? = null,
    val epTag: String = "",
    val quality: String = "",
    val subs: List<LanSubtitle> = emptyList()
)

@Immutable
data class OnlineLanPeer(
    val peerId: String,
    val deviceName: String,
    val displayName: String,
    val arch: String,
    val online: Boolean,
    val ip: String = "",
    val port: Int = 0,
    val baseUrl: String = "",
    val token: String = "",
    val accountTag: String = "",
    val latencyMs: Long = 0,
    val fileCount: Int = 0,
    val items: List<LanCatalogItem> = emptyList(),
    val error: String = ""
)

@Immutable
data class DownloadedFile(
    val fileId: String,
    val fileName: String,
    val localPath: String,
    val show: String,
    val season: Int?,
    val episode: Int?,
    val epTag: String,
    val title: String,
    val size: Long,
    val originUrl: String,
    val subs: List<String> = emptyList(),
    val downloadedAt: Long = 0
)

@Immutable
data class DownloadTaskState(
    val transferId: String,
    val fileId: String,
    val fileName: String,
    val title: String,
    val show: String,
    val peerName: String,
    val status: String, // "starting", "downloading", "done", "cancelled", "error"
    val receivedBytes: Long = 0,
    val totalBytes: Long = 0,
    val pct: Int = 0,
    val speedBps: Long = 0,
    val etaSec: Long = 0,
    val destPath: String = "",
    val error: String = ""
)

@Immutable
data class TvEpisodeItem(
    val id: String,
    val fileName: String,
    val title: String,
    val show: String,
    val season: Int,
    val episode: Int,
    val epTag: String,
    val quality: String,
    val size: Long,
    val originUrl: String,
    val peerId: String?,
    val peerName: String?,
    val streamUrl: String?,
    val thumbUrl: String?,
    val token: String?,
    val accountTag: String?,
    val baseUrl: String?,
    val remoteSubs: List<LanSubtitle> = emptyList(),
    val localPath: String? = null,
    val localSubs: List<String> = emptyList(),
    val resumeSec: Long = 0,
    val durationSec: Long = 0,
    val watched: Boolean = false
)

@Immutable
data class TvShowGroup(
    val key: String,
    val name: String,
    val posterUrl: String? = null,
    val summary: String? = null,
    val seasons: List<Int>,
    val episodes: List<TvEpisodeItem>,
    val localCount: Int,
    val onlinePeerNames: List<String>,
    val watchedCount: Int
)

@Immutable
data class SavedMediaItem(
    val key: String,
    val url: String,
    val title: String,
    val subtitle: String = "",
    val platform: String = "web", // youtube, twitch, kick, local, web
    val thumbUrl: String? = null,
    val addedAt: Long = 0,
    val resumeSec: Long = 0,
    val durationSec: Long = 0,
    val watched: Boolean = false
)

@Immutable
data class ContinueItem(
    val key: String,
    val url: String,
    val title: String,
    val platform: String,
    val thumbUrl: String? = null,
    val resumeSec: Long,
    val durationSec: Long,
    val updatedAt: Long,
    val localPath: String? = null,
    val streamUrl: String? = null,
    val token: String? = null,
    val accountTag: String? = null
)

@Immutable
data class HistoryRow(
    val key: String,
    val url: String,
    val title: String,
    val channel: String,
    val platform: String,
    val watchMs: Long,
    val lastAt: Long,
    val thumbUrl: String? = null
)

@Immutable
data class PlaylistGroup(
    val name: String,
    val items: List<SavedMediaItem>
)

@Immutable
data class DeckUiState(
    val syncStatus: SyncStatus = SyncStatus(),
    val peers: List<OnlineLanPeer> = emptyList(),
    val probingPeers: Boolean = false,
    val shows: List<TvShowGroup> = emptyList(),
    val movies: List<TvEpisodeItem> = emptyList(),
    val continueWatching: List<ContinueItem> = emptyList(),
    val library: List<SavedMediaItem> = emptyList(),
    val queue: List<SavedMediaItem> = emptyList(),
    val favorites: List<SavedMediaItem> = emptyList(),
    val watchLater: List<SavedMediaItem> = emptyList(),
    val playlists: List<PlaylistGroup> = emptyList(),
    val history: List<HistoryRow> = emptyList(),
    val downloads: Map<String, DownloadTaskState> = emptyMap(),
    val downloadedFiles: List<DownloadedFile> = emptyList(),
    val downloadedBytesTotal: Long = 0,
    val snackMessage: String? = null
)
