package app.deck.player

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.drawable.BitmapDrawable
import android.view.View
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import app.deck.player.data.AppPreferences
import app.deck.player.data.BandwidthStats
import app.deck.player.data.BucketMeta
import app.deck.player.data.ChannelBrowserSession
import app.deck.player.data.ChannelStat
import app.deck.player.data.ContinueItem
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.DownloadTaskState
import app.deck.player.data.DownloadedFile
import app.deck.player.data.EmbeddedSession
import app.deck.player.data.HistoryRow
import app.deck.player.data.HistoryStatsSummary
import app.deck.player.data.LanDownloadManager
import app.deck.player.data.LanPeerClient
import app.deck.player.data.LinkedAccountInfo
import app.deck.player.data.LiveChannelStatus
import app.deck.player.data.NetworkHealthResult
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
import app.deck.player.data.VideoMoment
import app.deck.player.data.VodItem
import app.deck.player.ui.DeckRootContent
import app.deck.player.ui.SavedScreen
import app.deck.player.ui.UniversalSearchOverlay
import app.deck.player.ui.theme.DeckTheme
import coil.Coil
import coil.ImageLoader
import coil.decode.DataSource
import coil.intercept.Interceptor
import coil.request.SuccessResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertNotNull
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
import java.util.concurrent.TimeUnit

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-xhdpi")
class ComposeScreenshotTest {

    @get:Rule
    val composeRule = createAndroidComposeRule<ComponentActivity>()

    private val outDir: File by lazy {
        File(System.getProperty("screenshotDir") ?: "build/screenshots").apply { mkdirs() }
    }

    private data class RealLiveAssets(
        val theoAvatar: String?,
        val fernAvatar: String?,
        val shroudAvatar: String?,
        val xqcAvatar: String?,
        val boschPoster: String?,
        val slowHorsesPoster: String?,
        val severancePoster: String?,
        val crackerPoster: String?,
        val theoThumb: String,
        val fernThumb: String,
        val rickThumb: String,
        val bitmaps: Map<String, Bitmap>
    )

    companion object {
        private const val IMG_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"

        private val http = OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()

        private val liveAssets: RealLiveAssets by lazy {
            val tmp = Files.createTempDirectory("deck-live-assets-").toFile()
            val meta = PlatformMetaClient(http, File(tmp, "avatar_cache.json"))
            val maze = TvMazeClient(File(tmp, "tvmaze_cache.json"), http)

            val theoAv = runBlocking { meta.resolveChannelAvatar("https://www.youtube.com/watch?v=vndWIXZtD1A", "youtube") }
            val fernAv = runBlocking { meta.resolveChannelAvatar("https://www.youtube.com/@fern-tv", "youtube") }
            val shroudAv = runBlocking { meta.resolveChannelAvatar("https://www.twitch.tv/shroud", "twitch") }
            val xqcAv = runBlocking {
                meta.resolveChannelAvatar("https://kick.com/xqc", "kick")
                    ?: meta.resolveChannelAvatar("https://www.twitch.tv/xqc", "twitch")
            }

            val bosch = runBlocking { maze.fetchPoster("Bosch")?.posterUrl }
            val slowHorses = runBlocking { maze.fetchPoster("Slow Horses")?.posterUrl }
            val severance = runBlocking { maze.fetchPoster("Severance")?.posterUrl }
            val cracker = runBlocking { maze.fetchPoster("Cracker")?.posterUrl }

            val theoThumb = "https://i.ytimg.com/vi/vndWIXZtD1A/hqdefault.jpg"
            val fernThumb = "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
            val rickThumb = "https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg"

            val urls = listOfNotNull(
                theoAv, fernAv, shroudAv, xqcAv,
                bosch, slowHorses, severance, cracker,
                theoThumb, fernThumb, rickThumb
            ).distinct()

            val decoded = HashMap<String, Bitmap>()
            for (u in urls) {
                val bmp = downloadBitmap(u)
                if (bmp != null) decoded[u] = bmp
            }

            // Hard assertions: prove real YouTube & Twitch channel icons actually resolved AND decoded!
            assertNotNull("Expected real YouTube channel avatar (yt3) for Theo", theoAv)
            assertTrue("Expected yt3 avatar URL for Theo, got: $theoAv", theoAv!!.contains("yt3."))
            assertNotNull("Expected decoded bitmap for Theo YouTube avatar", decoded[theoAv])
            assertNotNull("Expected real Twitch channel avatar for Shroud", shroudAv)
            assertNotNull("Expected decoded bitmap for Shroud Twitch avatar", decoded[shroudAv])
            assertTrue("Expected >= 5 real decoded channel avatars/thumbnails, got ${decoded.size}", decoded.size >= 5)

            RealLiveAssets(
                theoAvatar = theoAv,
                fernAvatar = fernAv,
                shroudAvatar = shroudAv,
                xqcAvatar = xqcAv,
                boschPoster = bosch,
                slowHorsesPoster = slowHorses,
                severancePoster = severance,
                crackerPoster = cracker,
                theoThumb = theoThumb,
                fernThumb = fernThumb,
                rickThumb = rickThumb,
                bitmaps = decoded
            )
        }

        private fun downloadBitmap(url: String): Bitmap? {
            val req = Request.Builder().url(url).header("User-Agent", IMG_UA).get().build()
            return runCatching {
                http.newCall(req).execute().use { resp ->
                    if (!resp.isSuccessful) return@use null
                    val bytes = resp.body?.bytes() ?: return@use null
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                }
            }.getOrNull()
        }
    }

    private fun installSyncImageLoader() {
        val assets = liveAssets
        composeRule.activityRule.scenario.onActivity { activity ->
            val loader = ImageLoader.Builder(activity)
                .allowHardware(false)
                .dispatcher(Dispatchers.Main.immediate)
                .fetcherDispatcher(Dispatchers.Main.immediate)
                .decoderDispatcher(Dispatchers.Main.immediate)
                .transformationDispatcher(Dispatchers.Main.immediate)
                .components {
                    add(Interceptor { chain ->
                        val key = chain.request.data?.toString().orEmpty()
                        val bmp = assets.bitmaps[key]
                        if (bmp != null) {
                            SuccessResult(
                                drawable = BitmapDrawable(activity.resources, bmp),
                                request = chain.request,
                                dataSource = DataSource.MEMORY
                            )
                        } else {
                            chain.proceed(chain.request)
                        }
                    })
                }
                .build()
            Coil.setImageLoader(loader)
        }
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
        val a = liveAssets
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
            thumbUrl = a.boschPoster,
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
            TvShowGroup("bosch", "Bosch", a.boschPoster, "LAPD detective Harry Bosch investigates complex cases.", listOf(1, 2, 3), listOf(ep1, ep2), 1, listOf("Ansh (ARM64)"), 1),
            TvShowGroup("slow horses", "Slow Horses", a.slowHorsesPoster, "MI5 rejects led by Jackson Lamb.", listOf(1, 2), listOf(ep2.copy(id = "sh1", show = "Slow Horses", title = "Failure's Contagious", epTag = "S01E01")), 0, listOf("Ansh (3050)"), 0),
            TvShowGroup("severance", "Severance", a.severancePoster, "Lumon Industries severed floor mystery.", listOf(1, 2), listOf(ep2.copy(id = "sv1", show = "Severance", title = "Good News About Hell", epTag = "S01E01")), 2, listOf("Ansh (ARM64)"), 2),
            TvShowGroup("cracker", "Cracker", a.crackerPoster, "Criminal psychologist Fitz solves crimes.", listOf(1), listOf(ep2.copy(id = "cr1", show = "Cracker", title = "The Mad Woman in the Attic", epTag = "S01E01")), 0, listOf("Ansh (ARM64)"), 0)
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
            SavedMediaItem("yt:vndWIXZtD1A", "https://www.youtube.com/watch?v=vndWIXZtD1A", "If you have a Claude sub, watch this", "Theo · t3.gg", "youtube", a.theoThumb, a.theoAvatar, now, 340L, 1120L, false),
            SavedMediaItem("yt:dQw4w9WgXcQ", "https://www.youtube.com/watch?v=dQw4w9WgXcQ", "The Worst Website on the Dark Web", "fern", "youtube", a.fernThumb, a.fernAvatar, now - 3600_000L, 0L, 1527L, true),
            SavedMediaItem("yt:aqz-KE-bpKQ", "https://www.youtube.com/watch?v=aqz-KE-bpKQ", "Big Buck Bunny 60fps Showcase", "Blender", "youtube", a.rickThumb, a.theoAvatar, now - 7200_000L, 120L, 840L, false)
        )
        val favs = listOf(
            SavedMediaItem("tw:shroud", "https://www.twitch.tv/shroud", "Shroud", "Twitch", "twitch", null, a.shroudAvatar),
            SavedMediaItem("kk:xqc", "https://kick.com/xqc", "xQc", "Kick", "kick", null, a.xqcAvatar),
            SavedMediaItem("yt:theo", "https://www.youtube.com/@theo", "Theo · t3.gg", "YouTube", "youtube", null, a.theoAvatar),
            SavedMediaItem("yt:fern", "https://www.youtube.com/@fern-tv", "fern", "YouTube", "youtube", null, a.fernAvatar)
        )
        val live = mapOf(
            "https://www.twitch.tv/shroud" to LiveChannelStatus("https://www.twitch.tv/shroud", "twitch", "Shroud", true, 24800, "Ranked grind with the squad", "Valorant", a.rickThumb, a.shroudAvatar),
            "https://kick.com/xqc" to LiveChannelStatus("https://kick.com/xqc", "kick", "xQc", true, 41200, "Variety + Reacts", "Just Chatting", a.fernThumb, a.xqcAvatar)
        )
        val hist = listOf(
            HistoryRow("h1", "https://www.youtube.com/watch?v=vndWIXZtD1A", "If you have a Claude sub, watch this", "Theo · t3.gg", "youtube", 18 * 60_000L, now, a.theoThumb, a.theoAvatar),
            HistoryRow("h2", "file:///C:/TV/Bosch/Bosch.S03E02.1080p.mkv", "Bosch · S03E02 · The Frozen Lake", "Bosch", "local", 47 * 60_000L, now - 5400_000L, a.boschPoster, a.boschPoster),
            HistoryRow("h3", "https://www.twitch.tv/shroud", "Ranked grind with the squad", "Shroud", "twitch", 95 * 60_000L, now - 86400_000L, a.rickThumb, a.shroudAvatar)
        )
        val stats = HistoryStatsSummary(
            totalWatchMs = 14L * 3600_000L + 35L * 60_000L,
            totalEntries = 148,
            platformMs = mapOf("youtube" to 7L * 3600_000L, "local" to 4L * 3600_000L, "twitch" to 3L * 3600_000L),
            topChannels = listOf(
                ChannelStat("Bosch", 4L * 3600_000L + 12L * 60_000L, platform = "local", url = "file:///C:/TV/Bosch/Bosch.S03E02.1080p.mkv", avatarUrl = a.boschPoster),
                ChannelStat("Shroud", 3L * 3600_000L + 20L * 60_000L, platform = "twitch", url = "https://www.twitch.tv/shroud", avatarUrl = a.shroudAvatar),
                ChannelStat("Theo · t3.gg", 2L * 3600_000L + 45L * 60_000L, platform = "youtube", url = "https://www.youtube.com/watch?v=vndWIXZtD1A", avatarUrl = a.theoAvatar),
                ChannelStat("Slow Horses", 1L * 3600_000L + 50L * 60_000L, platform = "local", url = "file:///C:/TV/SlowHorses/Slow.Horses.S01E01.1080p.mkv", avatarUrl = a.slowHorsesPoster)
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
                ContinueItem("cw1", ep1.originUrl, "Bosch · S03E02 · The Frozen Lake", "offline", "Bosch", a.boschPoster, a.boschPoster, 1420L, 2940L, now, ep1.id, ep1.localPath),
                ContinueItem("cw2", lib[0].url, lib[0].title, "youtube", "Theo · t3.gg", a.theoThumb, a.theoAvatar, 340L, 1120L, now - 1000L)
            ),
            vods = listOf(
                VodItem("yt:vndWIXZtD1A", "https://www.youtube.com/watch?v=vndWIXZtD1A", "If you have a Claude sub, watch this", "Theo · t3.gg", "https://www.youtube.com/@theo", "youtube", a.theoThumb, a.theoAvatar, 1120L, 420L, 214_000L, "2h ago", now - 7200_000L),
                VodItem("tw:221100", "https://www.twitch.tv/videos/221100", "Ranked grind with the squad (Full VOD)", "Shroud", "https://www.twitch.tv/shroud", "twitch", a.rickThumb, a.shroudAvatar, 12_400L, 0L, 48_200L, "6h ago", now - 21600_000L),
                VodItem("kk:abc99", "https://kick.com/xqc/videos/abc99", "Variety + Reacts Marathon", "xQc", "https://kick.com/xqc", "kick", a.fernThumb, a.xqcAvatar, 18_900L, 0L, 92_100L, "1d ago", now - 86400_000L, watched = true)
            ),
            moments = listOf(
                VideoMoment("m1", "https://www.youtube.com/watch?v=vndWIXZtD1A", "If you have a Claude sub, watch this", "Theo · t3.gg", "youtube", 262L, "Best part on context limits", now - 1200_000L),
                VideoMoment("m2", ep1.originUrl, "Bosch · S03E02 · The Frozen Lake", "Bosch", "local", 1420L, "Key interrogation scene", now - 3600_000L, ep1.id)
            ),
            networkHealth = NetworkHealthResult(mbps = 118.4, latencyMs = 14L, streams1080p = 19, connectionType = "Wi-Fi", testedAt = now - 60_000L),
            linkedAccounts = listOf(
                LinkedAccountInfo("youtube", "Ansh", hasOAuth = true, hasWebSession = true, cookieCount = 14),
                LinkedAccountInfo("twitch", "ansh_tv", hasOAuth = true, hasWebSession = true, cookieCount = 6),
                LinkedAccountInfo("kick", "", hasOAuth = false, hasWebSession = true, cookieCount = 4)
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
                platform = "offline",
                thumbUrl = a.boschPoster,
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
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 0) }
        }
        saveShot("01-home-now-playing.png")
    }

    @Test
    fun render02_TvAndPcsLibrary() {
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 2) }
        }
        saveShot("02-tv-pcs-library.png")
    }

    @Test
    fun render03_SavedFavoritesLive() {
        installSyncImageLoader()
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
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme {
                androidx.compose.material3.Surface(color = app.deck.player.ui.theme.DeckBg) {
                    SavedScreen(state = st, repository = repo, initialSection = 6)
                }
            }
        }
        saveShot("04-history-stats.png")
    }

    @Test
    fun render05_UniversalSearch() {
        installSyncImageLoader()
        val repo = makeRepo()
        composeRule.setContent {
            DeckTheme { UniversalSearchOverlay(repository = repo, initialQuery = "https://www.youtube.com/watch?v=vndWIXZtD1A", onClose = {}) }
        }
        saveShot("05-universal-search.png")
    }

    @Test
    fun render06_AccountSyncAndSettings() {
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 4) }
        }
        saveShot("06-sync-and-settings.png")
    }

    @Test
    fun render07_VodBrowser() {
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState()
        composeRule.setContent {
            DeckTheme {
                androidx.compose.material3.Surface(color = app.deck.player.ui.theme.DeckBg) {
                    app.deck.player.ui.VodBrowserScreen(state = st, repository = repo, initialFiltersOpen = true)
                }
            }
        }
        saveShot("07-vod-browser.png")
    }

    @Test
    fun render08_ThemeMidnightLive() {
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState().let { s ->
            s.copy(prefs = s.prefs.copy(themePreset = "midnight", highContrast = false))
        }
        composeRule.setContent {
            DeckTheme(themePreset = st.prefs.themePreset, highContrast = st.prefs.highContrast) {
                DeckRootContent(state = st, repository = repo, initialTab = 0)
            }
        }
        saveShot("08-theme-midnight.png")
    }

    @Test
    fun render09_AuthPasswordEyeToggle() {
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState().copy(
            syncStatus = SyncStatus(
                configured = true,
                signedIn = false,
                unlocked = false,
                url = "https://deck-vault.supabase.co",
                anonKeySet = true
            )
        )
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 4) }
        }
        saveShot("09-auth-password-eye.png")
    }

    @Test
    fun render10_FloatingMiniPlayer() {
        installSyncImageLoader()
        val repo = makeRepo()
        val st = sampleState().copy(
            embeddedSession = EmbeddedSession(
                url = "https://www.twitch.tv/shroud",
                title = "Shroud · Ranked grind with the squad",
                platform = "twitch",
                mode = "floating"
            )
        )
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 0) }
        }
        saveShot("10-floating-mini-player.png")
    }

    @Test
    fun render11_ChannelVodsOverlay() {
        installSyncImageLoader()
        val repo = makeRepo()
        val base = sampleState()
        val st = base.copy(
            channelBrowser = ChannelBrowserSession(
                url = "https://www.youtube.com/@theo",
                name = "Theo · t3.gg",
                platform = "youtube",
                avatarUrl = liveAssets.theoAvatar,
                vods = base.vods,
                loading = false
            )
        )
        composeRule.setContent {
            DeckTheme { DeckRootContent(state = st, repository = repo, initialTab = 0) }
        }
        saveShot("11-channel-vods.png")
    }

    @Test
    fun verifyLiveYouTubeChannelVodsFetch() {
        val tmp = Files.createTempDirectory("deck-yt-vods-").toFile()
        val meta = PlatformMetaClient(http, File(tmp, "avatar_cache.json"))
        val fav = SavedMediaItem(
            key = "yt:theo",
            url = "https://www.youtube.com/@theo",
            title = "Theo",
            subtitle = "YouTube",
            platform = "youtube"
        )
        val vods = runBlocking { meta.fetchVodsForFavorites(listOf(fav)) }
        assertTrue("Expected >= 3 real live YouTube VODs from @theo, got ${vods.size}", vods.size >= 3)
        assertTrue("All YouTube VODs must have non-blank titles", vods.all { it.title.isNotBlank() && it.platform == "youtube" })
        assertTrue("Expected at least one YouTube VOD with parsed durationSec > 0", vods.any { it.durationSec > 0L })
        assertTrue("Expected at least one YouTube VOD with parsed publishedAt > 0", vods.any { it.publishedAt > 0L })
        assertTrue("Expected past livestreams from /streams tab for @theo", vods.any { it.publishedText.contains("stream", ignoreCase = true) })
    }
}
