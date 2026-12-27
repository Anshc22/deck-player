package app.deck.player

import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import app.deck.player.data.AppPreferences
import app.deck.player.data.BandwidthStats
import app.deck.player.data.BucketMeta
import app.deck.player.data.ChannelStat
import app.deck.player.data.ContinueItem
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.DownloadTaskState
import app.deck.player.data.DownloadedFile
import app.deck.player.data.HistoryRow
import app.deck.player.data.HistoryStatsSummary
import app.deck.player.data.LanDownloadManager
import app.deck.player.data.LanPeerClient
import app.deck.player.data.LiveChannelStatus
import app.deck.player.data.NowPlayingState
import app.deck.player.data.OnlineLanPeer
import app.deck.player.data.PersistedSyncState
import app.deck.player.data.PlatformMetaClient
import app.deck.player.data.PlaylistGroup
import app.deck.player.data.PreferencesStore
import app.deck.player.data.SavedMediaItem
import app.deck.player.data.SupabaseSyncClient
import app.deck.player.data.SyncStorage
import app.deck.player.data.SyncStatus
import app.deck.player.data.TvEpisodeItem
import app.deck.player.data.TvMazeClient
import app.deck.player.data.TvShowGroup
import app.deck.player.data.VodItem
import app.deck.player.ui.AccountSyncScreen
import app.deck.player.ui.DeckRootContent
import app.deck.player.ui.SavedScreen
import app.deck.player.ui.UniversalSearchOverlay
import app.deck.player.ui.theme.DeckTheme
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.io.FileOutputStream
import java.nio.file.Files

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xhdpi")
class ComposeScreenshotTest {

    @get:Rule
    val composeRule = createAndroidComposeRule<ComponentActivity>()

    private val outDir: File by lazy {
        File(System.getProperty("screenshotDir") ?: "build/screenshots").apply { mkdirs() }
    }

    private fun makeRepo(): DeckRepository {
        val tmp = Files.createTempDirectory("deck-shot-").toFile()
        val mem = object : SyncStorage {
            private var st = PersistedSyncState(deviceId = "deck-android-shot")
            private val buckets = HashMap<String, Map<String, String>>()
            override fun loadSyncState(): PersistedSyncState = st
            override fun saveSyncState(state: PersistedSyncState) { st = state }
            override fun loadBucketMap(bucket: String): Map<String, String> = buckets[bucket].orEmpty()
            override fun saveBucketMap(bucket: String, entries: Map<String, String>) { buckets[bucket] = entries }
            override fun listStoredBuckets(): Set<String> = buckets.keys.toSet()
            override fun clearSyncedData() { buckets.clear() }
        }
        return DeckRepository(
            syncClient = SupabaseSyncClient(mem),
            lanClient = LanPeerClient(),
            downloadManager = LanDownloadManager(File(tmp, "dl")),
            tvMazeClient = TvMazeClient(File(tmp, "maze.json")),
            prefsStore = PreferencesStore(File(tmp, "prefs.json")),
            platformMetaClient = PlatformMetaClient(),
            cacheRootDir = tmp,
            startBackgroundLoops = false
        )
    }

    private fun sampleState(): DeckUiState {
        val now = System.currentTimeMillis()
        val ep1 = TvEpisodeItem(
            id = "ep1",
            fileName = "Bosch.S03E02.1080p.mkv",
            title = "The Frozen Lake",
            show = "Bosch",
            season = 3,
            episode = 2,
            epTag = "S03E02",
            quality = "1080P",
            size = 1_450_000_000L,
            originUrl = "file:///C:/TV/Bosch/Bosch.S03E02.1080p.mkv",
            peerId = "peer-arm",
            peerName = "Ansh (ARM64)",
            streamUrl = "http://192.168.1.42:54321/lan/stream/ep1/Bosch.S03E02.1080p.mkv",
            thumbUrl = null,
            token = "tok",
            accountTag = "acct",
            baseUrl = "http://192.168.1.42:54321",
            localPath = "/storage/emulated/0/Movies/Deck/Bosch/Bosch.S03E02.1080p.mkv",
            resumeSec = 1420L,
            durationSec = 2940L,
            watched = false
        )
        val ep2 = ep1.copy(
            id = "ep2",
            fileName = "Bosch.S03E03.1080p.mkv",
            title = "God Sees",
            episode = 3,
            epTag = "S03E03",
            localPath = null,
            resumeSec = 0L
        )
        val shows = listOf(
            TvShowGroup("bosch", "Bosch", null, "LAPD detective Harry Bosch investigates complex cases.", listOf(1, 2, 3), listOf(ep1, ep2), 1, listOf("Ansh (ARM64)"), 1),
            TvShowGroup("slow horses", "Slow Horses", null, "MI5 rejects led by Jackson Lamb.", listOf(1, 2), listOf(ep2.copy(id = "sh1", show = "Slow Horses", title = "Failure's Contagious", epTag = "S01E01")), 0, listOf("Ansh (3050)"), 0),
            TvShowGroup("severance", "Severance", null, "Lumon Industries severed floor mystery.", listOf(1, 2), listOf(ep2.copy(id = "sv1", show = "Severance", title = "Good News About Hell", epTag = "S01E01")), 2, listOf("Ansh (ARM64)"), 2),
            TvShowGroup("cracker", "Cracker", null, "Criminal psychologist Fitz solves crimes.", listOf(1), listOf(ep2.copy(id = "cr1", show = "Cracker", title = "The Mad Woman in the Attic", epTag = "S01E01")), 0, listOf("Ansh (ARM64)"), 0)
        )
        val movie1 = ep2.copy(
            id = "mov1",
            show = "",
            season = 0,
            episode = 0,
            epTag = "",
            title = "Blade Runner 2049",
            fileName = "Blade.Runner.2049.2160p.mkv",
            quality = "2160P",
            size = 6_400_000_000L
        )
        val lib = listOf(
            SavedMediaItem("yt:vndWIXZtD1A", "https://www.youtube.com/watch?v=vndWIXZtD1A", "If you have a Claude sub, watch this", "Theo · t3.gg", "youtube", null, null, now, 340L, 1120L, false),
            SavedMediaItem("yt:dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "Building 120 FPS Android Apps in Compose", "Android Developers", "youtube", null, null, now - 3600_000L, 0L, 900L, true),
            SavedMediaItem("yt:abc12345678", "https://www.youtube.com/watch?v=abc12345678", "How Tailscale NAT Traversal Works", "Tailscale", "youtube", null, null, now - 7200_000L, 120L, 840L, false)
        )
        val favs = listOf(
            SavedMediaItem("tw:shroud", "https://www.twitch.tv/shroud", "Shroud", "Twitch", "twitch"),
            SavedMediaItem("kk:xqc", "https://kick.com/xqc", "xQc", "Kick", "kick"),
            SavedMediaItem("yt:theo", "https://www.youtube.com/@t3dotgg", "Theo · t3.gg", "YouTube", "youtube")
        )
        val live = mapOf(
            "https://www.twitch.tv/shroud" to LiveChannelStatus("https://www.twitch.tv/shroud", "twitch", "Shroud", true, 24800, "Ranked grind with the squad", "Valorant"),
            "https://kick.com/xqc" to LiveChannelStatus("https://kick.com/xqc", "kick", "xQc", true, 41200, "Variety + Reacts", "Just Chatting")
        )
        val hist = listOf(
            HistoryRow("h1", "https://www.youtube.com/watch?v=vndWIXZtD1A", "If you have a Claude sub, watch this", "Theo · t3.gg", "youtube", 18 * 60_000L, now),
            HistoryRow("h2", "file:///C:/TV/Bosch/Bosch.S03E02.1080p.mkv", "Bosch · S03E02 · The Frozen Lake", "Bosch", "local", 47 * 60_000L, now - 5400_000L),
            HistoryRow("h3", "https://www.twitch.tv/shroud", "Ranked grind with the squad", "Shroud", "twitch", 95 * 60_000L, now - 86400_000L)
        )
        val stats = HistoryStatsSummary(
            totalWatchMs = 14L * 3600_000L + 35L * 60_000L,
            totalEntries = 148,
            platformMs = mapOf("youtube" to 7L * 3600_000L, "local" to 4L * 3600_000L, "twitch" to 3L * 3600_000L),
            topChannels = listOf(
                ChannelStat("Bosch", 4L * 3600_000L + 12L * 60_000L, platform = "local", url = "file:///C:/TV/Bosch/Bosch.S03E02.1080p.mkv"),
                ChannelStat("Shroud", 3L * 3600_000L + 20L * 60_000L, platform = "twitch", url = "https://www.twitch.tv/shroud"),
                ChannelStat("Theo · t3.gg", 2L * 3600_000L + 45L * 60_000L, platform = "youtube", url = "https://www.youtube.com/watch?v=vndWIXZtD1A"),
                ChannelStat("Slow Horses", 1L * 3600_000L + 50L * 60_000L, platform = "local", url = "file:///C:/TV/SlowHorses/Slow.Horses.S01E01.1080p.mkv")
            )
        )
        return DeckUiState(
            syncStatus = SyncStatus(
                configured = true,
                signedIn = true,
                unlocked = true,
                enabled = true,
                url = "https://deck-vault.supabase.co",
                anonKeySet = true,
                email = "ansh@deck.app",
                userId = "user-1",
                deviceId = "deck-android-pixel",
                lastSyncedAt = now - 12_000L,
                buckets = mapOf(
                    "library" to BucketMeta(873, "h1", 12400),
                    "queue" to BucketMeta(41, "h2", 4200),
                    "favorites" to BucketMeta(19, "h3", 3100),
                    "playlists" to BucketMeta(421, "h4", 8200),
                    "history" to BucketMeta(16666, "h5", 245000),
                    "resume" to BucketMeta(312, "h6", 9400)
                ),
                stats = BandwidthStats("2026-12", 1_840_000L, 14_200_000L)
            ),
            prefs = AppPreferences(defaultSpeed = 1.25f, autoNextEpisode = true, wifiOnlyDownloads = true, backgroundAudio = true, autoSyncSec = 60),
            peers = listOf(
                OnlineLanPeer("peer-arm", "Ansh", "Ansh (ARM64)", "arm64", true, "192.168.1.42", 54321, "http://192.168.1.42:54321", "tok", "acct", 14, 72),
                OnlineLanPeer("peer-3050", "Ansh", "Ansh (3050)", "x64", true, "100.88.12.5", 54322, "http://100.88.12.5:54322", "tok2", "acct", 28, 48),
                OnlineLanPeer("peer-old", "DeskPC", "DeskPC", "x64", false, error = "Offline")
            ),
            shows = shows,
            movies = listOf(movie1),
            continueWatching = listOf(
                ContinueItem("cw1", ep1.originUrl, "Bosch · S03E02 · The Frozen Lake", "offline", "Bosch", null, null, 1420L, 2940L, now, ep1.id, ep1.localPath),
                ContinueItem("cw2", lib[0].url, lib[0].title, "youtube", "Theo · t3.gg", null, null, 340L, 1120L, now - 1000L)
            ),
            vods = listOf(
                VodItem("yt:vndWIXZtD1A", "https://www.youtube.com/watch?v=vndWIXZtD1A", "If you have a Claude sub, watch this", "Theo · t3.gg", "https://www.youtube.com/@t3dotgg", "youtube", null, null, 1120L, 214_000L, "2h ago", now - 7200_000L),
                VodItem("tw:221100", "https://www.twitch.tv/videos/221100", "Ranked grind with the squad (Full VOD)", "Shroud", "https://www.twitch.tv/shroud", "twitch", null, null, 12_400L, 48_200L, "6h ago", now - 21600_000L),
                VodItem("kk:abc99", "https://kick.com/xqc/videos/abc99", "Variety + Reacts Marathon", "xQc", "https://kick.com/xqc", "kick", null, null, 18_900L, 92_100L, "1d ago", now - 86400_000L, watched = true)
            ),
            library = lib,
            queue = lib.take(2),
            favorites = favs,
            watchLater = lib.takeLast(2),
            playlists = listOf(PlaylistGroup("Tech & Dev", lib.take(2))),
            history = hist,
            historyStats = stats,
            liveStatus = live,
            nowPlaying = NowPlayingState(
                title = "Bosch · S03E02 · The Frozen Lake",
                subtitle = "Offline on phone · 1080P",
                url = ep1.originUrl,
                episodeId = ep1.id,
                localPath = ep1.localPath,
                resumeSec = 1420L,
                durationSec = 2940L,
                isNativeVideo = true
            ),
            downloads = mapOf(
                "dl-1" to DownloadTaskState("dl-1", "ep2", "Bosch.S03E03.1080p.mkv", "Bosch · S03E03 · God Sees", "Bosch", "Ansh (ARM64)", "downloading", 920_000_000L, 1_430_000_000L, 64, 18_400_000L, 28L)
            ),
            downloadedFiles = listOf(
                DownloadedFile("ep1", "Bosch.S03E02.1080p.mkv", "/storage/emulated/0/Movies/Deck/Bosch/Bosch.S03E02.1080p.mkv", "Bosch", 3, 2, "S03E02", "Bosch · S03E02 · The Frozen Lake", 1_450_000_000L, ep1.originUrl, listOf("Bosch.S03E02.srt"), now)
            ),
            downloadedBytesTotal = 1_450_000_000L,
            cacheBytes = 24_600_000L
        )
    }

    private fun saveShot(fileName: String) {
        composeRule.waitForIdle()
        var outFile: File? = null
        composeRule.activityRule.scenario.onActivity { activity ->
            val root = activity.findViewById<View>(android.R.id.content)
            val w = root.width.coerceAtLeast(824)
            val h = root.height.coerceAtLeast(1830)
            val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bmp)
            root.draw(canvas)
            val out = File(outDir, fileName)
            FileOutputStream(out).use { fos ->
                bmp.compress(Bitmap.CompressFormat.PNG, 100, fos)
            }
            bmp.recycle()
            outFile = out
        }
        val f = outFile
        assertTrue("Screenshot $fileName must exist and be non-empty", f != null && f.exists() && f.length() > 5_000L)
    }

    @Test
    fun render01_HomeWithNowPlayingAndLive() {
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 0) }
        }
        saveShot("01-home-now-playing.png")
    }

    @Test
    fun render02_TvAndPcsLibrary() {
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 2) }
        }
        saveShot("02-tv-pcs-library.png")
    }

    @Test
    fun render07_VodBrowser() {
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 1) }
        }
        saveShot("07-vod-browser.png")
    }

    @Test
    fun render03_SavedFavoritesLive() {
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme {
                androidx.compose.material3.Surface(color = app.deck.player.ui.theme.DeckBg) {
                    SavedScreen(state = st, repository = repo, initialSection = 2)
                }
            }
        }
        saveShot("03-saved-favorites-live.png")
    }

    @Test
    fun render04_HistoryStats() {
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme {
                androidx.compose.material3.Surface(color = app.deck.player.ui.theme.DeckBg) {
                    SavedScreen(state = st, repository = repo, initialSection = 5)
                }
            }
        }
        saveShot("04-history-stats.png")
    }

    @Test
    fun render05_UniversalSearch() {
        val repo = makeRepo()
        composeRule.setContent {
            DeckTheme { UniversalSearchOverlay(repository = repo, initialQuery = "https://www.youtube.com/watch?v=vndWIXZtD1A", onClose = {}) }
        }
        saveShot("05-universal-search.png")
    }

    @Test
    fun render06_AccountSyncAndSettings() {
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 4) }
        }
        saveShot("06-sync-and-settings.png")
    }
}
