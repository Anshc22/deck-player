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
data class AppPreferences(
    val defaultSpeed: Float = 1.0f,
    val speedYoutube: Float = 1.0f,
    val speedLocal: Float = 1.0f,
    val defaultAspectMode: String = "fit", // "fit" | "fill" | "stretch"
    val autoResume: Boolean = true,
    val autoNextEpisode: Boolean = true,
    val seekBackSeconds: Int = 10,
    val seekFwdSeconds: Int = 10,
    val watchedThresholdPct: Int = 90,
    val defaultQualityYoutube: String = "auto",
    val defaultQualityTwitch: String = "auto",
    val defaultQualityKick: String = "auto",
    val notifyLive: Boolean = true,
    val autoStartIfLive: Boolean = false,
    val chatReadOnly: Boolean = false,
    val livePollSec: Int = 90,
    val wifiOnlyDownloads: Boolean = false,
    val subtitleFontScale: Float = 1.0f, // 0.8f .. 1.5f
    val autoSyncSec: Int = 300, // 120 | 300 | 600 | 0 (manual)
    val backgroundAudio: Boolean = false,
    val subDelaysMs: Map<String, Long> = emptyMap(),
    val themePreset: String = "default", // Desktop DECK_THEME_CATALOG id ("default", "obsidian", "midnight", ...)
    val highContrast: Boolean = false,
    val autoSkipIntro: Boolean = false,
    val dialogueBoostDb: Int = 0, // 0 | 600 | 1200 millibels (0 / +6dB / +12dB)
    val showIntroSec: Map<String, Int> = emptyMap() // lowercase show name -> intro duration seconds
)

@Immutable
data class LiveChannelStatus(
    val url: String,
    val platform: String,
    val channelName: String,
    val isLive: Boolean,
    val viewerCount: Int = 0,
    val streamTitle: String = "",
    val gameName: String = "",
    val thumbUrl: String? = null,
    val avatarUrl: String? = null
)

@Immutable
data class ChannelStat(
    val name: String,
    val watchMs: Long,
    val platform: String = "web",
    val url: String = "",
    val avatarUrl: String? = null
)

@Immutable
data class HistoryStatsSummary(
    val totalWatchMs: Long = 0L,
    val totalEntries: Int = 0,
    val platformMs: Map<String, Long> = emptyMap(),
    val topChannels: List<ChannelStat> = emptyList()
)

@Immutable
data class NowPlayingState(
    val title: String,
    val subtitle: String,
    val url: String,
    val platform: String = "local",
    val episodeId: String? = null,
    val localPath: String? = null,
    val streamUrl: String? = null,
    val token: String? = null,
    val accountTag: String? = null,
    val thumbUrl: String? = null,
    val resumeSec: Long = 0L,
    val durationSec: Long = 0L,
    val isNativeVideo: Boolean = false
)

@Immutable
data class SearchResultItem(
    val id: String,
    val category: String, // "tv", "movie", "library", "queue", "favorites", "playlists", "history"
    val title: String,
    val subtitle: String,
    val url: String,
    val platform: String = "web",
    val thumbUrl: String? = null,
    val episodeId: String? = null,
    val badge: String = ""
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
    val watched: Boolean = false,
    val posterUrl: String? = null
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
    val avatarUrl: String? = null,
    val addedAt: Long = 0,
    val resumeSec: Long = 0,
    val durationSec: Long = 0,
    val watched: Boolean = false,
    val publishedAt: Long = 0
)

@Immutable
data class ContinueItem(
    val key: String,
    val url: String,
    val title: String,
    val platform: String,
    val channelName: String = "",
    val thumbUrl: String? = null,
    val avatarUrl: String? = null,
    val resumeSec: Long,
    val durationSec: Long,
    val updatedAt: Long,
    val episodeId: String? = null,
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
    val thumbUrl: String? = null,
    val avatarUrl: String? = null
)

@Immutable
data class PlaylistGroup(
    val name: String,
    val items: List<SavedMediaItem>
)

@Immutable
data class VodItem(
    val id: String,
    val url: String,
    val title: String,
    val channelName: String,
    val channelUrl: String,
    val platform: String, // youtube, twitch, kick
    val thumbUrl: String? = null,
    val avatarUrl: String? = null,
    val durationSec: Long = 0,
    val resumeSec: Long = 0,
    val views: Long = 0,
    val publishedText: String = "",
    val publishedAt: Long = 0,
    val isLive: Boolean = false,
    val watched: Boolean = false
)

@Immutable
data class VideoChapter(
    val title: String,
    val startSec: Long
)

@Immutable
data class TranscriptLine(
    val startSec: Long,
    val text: String
)

@Immutable
data class YouTubeRatings(
    val likes: Long = 0,
    val dislikes: Long = 0,
    val viewCount: Long = 0,
    val rating: Double = 0.0
)

@Immutable
data class VideoDetails(
    val title: String = "",
    val channelName: String = "",
    val channelUrl: String = "",
    val avatarUrl: String? = null,
    val description: String = "",
    val chapters: List<VideoChapter> = emptyList(),
    val transcript: List<TranscriptLine> = emptyList(),
    val ratings: YouTubeRatings? = null,
    val isLive: Boolean = false
)

@Immutable
@Serializable
data class VideoMoment(
    val id: String,
    val url: String,
    val title: String,
    val channel: String = "",
    val platform: String = "web",
    val timeSec: Long = 0,
    val note: String = "",
    val createdAt: Long = 0,
    val episodeId: String? = null
)

@Immutable
data class DiscoveryItem(
    val id: String,
    val url: String,
    val title: String,
    val channelName: String,
    val platform: String, // youtube, twitch, kick
    val thumbUrl: String? = null,
    val avatarUrl: String? = null,
    val viewers: Int = 0,
    val durationSec: Long = 0,
    val gameName: String = "",
    val isLive: Boolean = false,
    val publishedText: String = ""
)

@Immutable
data class NetworkHealthResult(
    val mbps: Double = 0.0,
    val latencyMs: Long = 0,
    val streams1080p: Int = 0,
    val connectionType: String = "Online",
    val testedAt: Long = 0,
    val error: String = ""
)

@Immutable
data class EmbeddedSession(
    val url: String,
    val title: String,
    val platform: String,
    val startSec: Long = 0L,
    val mode: String = "expanded" // "expanded" | "floating" | "audio"
)

@Immutable
data class ChannelBrowserSession(
    val url: String,
    val name: String,
    val platform: String,
    val avatarUrl: String? = null,
    val vods: List<VodItem> = emptyList(),
    val loading: Boolean = true
)

@Immutable
data class LinkedAccountInfo(
    val provider: String, // "youtube", "twitch", "kick", "spotify"
    val displayName: String = "",
    val hasOAuth: Boolean = false,
    val hasWebSession: Boolean = false,
    val cookieCount: Int = 0
)

@Immutable
data class DeckUiState(
    val syncStatus: SyncStatus = SyncStatus(),
    val prefs: AppPreferences = AppPreferences(),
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
    val moments: List<VideoMoment> = emptyList(),
    val history: List<HistoryRow> = emptyList(),
    val historyStats: HistoryStatsSummary = HistoryStatsSummary(),
    val liveStatus: Map<String, LiveChannelStatus> = emptyMap(),
    val checkingLive: Boolean = false,
    val vods: List<VodItem> = emptyList(),
    val loadingVods: Boolean = false,
    val networkHealth: NetworkHealthResult? = null,
    val testingNetwork: Boolean = false,
    val linkedAccounts: List<LinkedAccountInfo> = emptyList(),
    val channelBrowser: ChannelBrowserSession? = null,
    val embeddedSession: EmbeddedSession? = null,
    val nowPlaying: NowPlayingState? = null,
    val downloads: Map<String, DownloadTaskState> = emptyMap(),
    val downloadedFiles: List<DownloadedFile> = emptyList(),
    val downloadedBytesTotal: Long = 0,
    val cacheBytes: Long = 0,
    val snackMessage: String? = null
)
