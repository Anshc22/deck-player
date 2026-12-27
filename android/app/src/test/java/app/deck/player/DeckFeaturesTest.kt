package app.deck.player

import app.deck.player.data.DeckRepository
import app.deck.player.data.LanDownloadManager
import app.deck.player.data.LanPeerClient
import app.deck.player.data.PersistedSyncState
import app.deck.player.data.PlatformMetaClient
import app.deck.player.data.PreferencesStore
import app.deck.player.data.SupabaseSyncClient
import app.deck.player.data.SyncStorage
import app.deck.player.data.TvMazeClient
import app.deck.player.data.VodItem
import app.deck.player.ui.VodFilterConfig
import app.deck.player.ui.filterAndSortVods
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files

class DeckFeaturesTest {

    @Test
    fun twitchAndKickSlugExtractionWorks() {
        assertEquals("shroud", PlatformMetaClient.extractTwitchLogin("https://www.twitch.tv/shroud"))
        assertEquals("xqc", PlatformMetaClient.extractKickSlug("https://kick.com/xqc"))
        assertNull(PlatformMetaClient.extractTwitchLogin("https://www.twitch.tv/directory/following"))
        assertNull(PlatformMetaClient.extractKickSlug("https://kick.com/categories"))
        assertEquals("221100", PlatformMetaClient.extractTwitchVodId("https://www.twitch.tv/videos/221100"))
        assertTrue(PlatformMetaClient.isValidAvatarUrl("https://yt3.googleusercontent.com/abc=s176-c-k-c0x00ffffff-no-rj"))
        assertTrue(!PlatformMetaClient.isValidAvatarUrl("https://www.gstatic.com/images/branding/product/1x/googleg_48dp.png"))
        val chs = PlatformMetaClient.parseChaptersFromDescription("0:00 Intro\n04:22 Deep Dive\n1:02:10 Conclusion")
        assertEquals(3, chs.size)
        assertEquals(0L, chs[0].startSec)
        assertEquals(262L, chs[1].startSec)
        assertEquals(3730L, chs[2].startSec)

        val tr = PlatformMetaClient.parseTranscriptXml("""<transcript><text start="1.2" dur="3.0">Hello &amp; welcome</text><text start="42.8" dur="2.1">Deck Android rocks</text></transcript>""")
        assertEquals(2, tr.size)
        assertEquals(1L, tr[0].startSec)
        assertEquals("Hello & welcome", tr[0].text)
        assertEquals(42L, tr[1].startSec)

        val lanUrl = LanPeerClient.buildStreamUrl("http://192.168.1.42:54321", "ep1", "Bosch.mkv", clientName = "Deck Android", clientId = "p1", sid = "s1")
        assertTrue(lanUrl.contains("client=Deck%20Android"))
        assertTrue(lanUrl.contains("sid=s1"))
    }

    @Test
    fun desktopSettingsTwoWaySyncWorks() = runBlocking {
        val tmp = Files.createTempDirectory("deck-settings-sync-").toFile()
        try {
            val mem = MemStorage()
            // Simulate Desktop pulling settings, layouts (deck_theme), and resume (deck_watched_pct)
            mem.saveBucketMap(
                "settings",
                mapOf(
                    "autoResume" to "false",
                    "highContrast" to "true",
                    "speedYoutube" to "1.5",
                    "speedLocal" to "1.25",
                    "seekBackSeconds" to "15",
                    "seekFwdSeconds" to "15",
                    "defaultQualityYoutube" to "1080p",
                    "chatReadOnly" to "true"
                )
            )
            mem.saveBucketMap("layouts", mapOf("deck_theme" to "tokyo"))
            mem.saveBucketMap("resume", mapOf("deck_watched_pct" to "85"))

            val sync = SupabaseSyncClient(mem)
            val repo = DeckRepository(
                syncClient = sync,
                lanClient = LanPeerClient(),
                downloadManager = LanDownloadManager(File(tmp, "dl")),
                tvMazeClient = TvMazeClient(File(tmp, "maze.json")),
                prefsStore = PreferencesStore(File(tmp, "prefs.json")),
                platformMetaClient = PlatformMetaClient(),
                cacheRootDir = tmp,
                startBackgroundLoops = false
            )
            repo.applySyncedSettingsFromBuckets()
            val p = repo.uiState.value.prefs
            assertEquals("tokyo", p.themePreset)
            assertEquals(false, p.autoResume)
            assertEquals(true, p.highContrast)
            assertEquals(1.5f, p.speedYoutube, 0.01f)
            assertEquals(1.25f, p.speedLocal, 0.01f)
            assertEquals(15, p.seekBackSeconds)
            assertEquals(85, p.watchedThresholdPct)
            assertEquals("1080p", p.defaultQualityYoutube)
            assertEquals(true, p.chatReadOnly)

            // Now change settings on phone and confirm they write back to Desktop buckets
            repo.updatePreferences { it.copy(themePreset = "dracula", speedYoutube = 1.75f, watchedThresholdPct = 80) }
            withContext(Dispatchers.IO) { Thread.sleep(200L) }
            assertEquals("dracula", mem.loadBucketMap("layouts")["deck_theme"])
            assertEquals("1.75", mem.loadBucketMap("settings")["speedYoutube"])
            assertEquals("80", mem.loadBucketMap("resume")["deck_watched_pct"])
        } finally {
            tmp.deleteRecursively()
        }
    }

    @Test
    fun vodBrowserFiltersAndSortsMatchDesktop() {
        val now = 1_800_000_000_000L
        val v1 = VodItem("1", "https://youtube.com/watch?v=1", "Short Recent", "Theo", "https://youtube.com/@theo", "youtube", durationSec = 300L, views = 5_000L, publishedAt = now - 3600_000L)
        val v2 = VodItem("2", "https://twitch.tv/videos/2", "Long High Views", "Shroud", "https://twitch.tv/shroud", "twitch", durationSec = 7200L, views = 500_000L, publishedAt = now - 5L * 86_400_000L)
        val v3 = VodItem("3", "https://kick.com/xqc/videos/3", "Medium Old Watched", "xQc", "https://kick.com/xqc", "kick", durationSec = 1800L, views = 50_000L, publishedAt = now - 45L * 86_400_000L, watched = true)
        val all = listOf(v1, v2, v3)

        // Sort by Most Views
        assertEquals(listOf("2", "3", "1"), filterAndSortVods(all, VodFilterConfig(sortBy = "views"), now).map { it.id })
        // Sort by Longest / Shortest
        assertEquals(listOf("2", "3", "1"), filterAndSortVods(all, VodFilterConfig(sortBy = "duration"), now).map { it.id })
        assertEquals(listOf("1", "3", "2"), filterAndSortVods(all, VodFilterConfig(sortBy = "shortest"), now).map { it.id })
        // Sort by Oldest
        assertEquals(listOf("3", "2", "1"), filterAndSortVods(all, VodFilterConfig(sortBy = "oldest"), now).map { it.id })
        // Time range 7d (drops 45d old v3)
        assertEquals(listOf("1", "2"), filterAndSortVods(all, VodFilterConfig(timeRange = "7d"), now).map { it.id })
        // Duration filters
        assertEquals(listOf("1"), filterAndSortVods(all, VodFilterConfig(durFilter = "short"), now).map { it.id })
        assertEquals(listOf("3"), filterAndSortVods(all, VodFilterConfig(durFilter = "medium"), now).map { it.id })
        assertEquals(listOf("2"), filterAndSortVods(all, VodFilterConfig(durFilter = "long"), now).map { it.id })
        // Min views 10K+
        assertEquals(listOf("2", "3"), filterAndSortVods(all, VodFilterConfig(minViews = 10_000L), now).map { it.id })
        // Hide watched
        assertEquals(listOf("1", "2"), filterAndSortVods(all, VodFilterConfig(hideWatched = true), now).map { it.id })
    }

    @Test
    fun preferencesAndSubDelayPersistAtomically() {
        val tmp = Files.createTempDirectory("deck-prefs-").toFile()
        try {
            val store = PreferencesStore(File(tmp, "prefs.json"))
            val init = store.load()
            assertEquals(1.0f, init.defaultSpeed, 0.001f)
            assertTrue(init.autoNextEpisode)

            val updated = init.copy(
                defaultSpeed = 1.5f,
                wifiOnlyDownloads = true,
                backgroundAudio = true,
                subDelaysMs = mapOf("file:///tv/ep1.mkv" to -350L)
            )
            store.save(updated)

            val reloaded = store.load()
            assertEquals(1.5f, reloaded.defaultSpeed, 0.001f)
            assertTrue(reloaded.wifiOnlyDownloads)
            assertTrue(reloaded.backgroundAudio)
            assertEquals(-350L, reloaded.subDelaysMs["file:///tv/ep1.mkv"])
        } finally {
            tmp.deleteRecursively()
        }
    }

    @Test
    fun playlistsFavoritesWatchLaterAndSearchWorkEndToEnd() = runBlocking {
        val tmp = Files.createTempDirectory("deck-repo-").toFile()
        try {
            val mem = MemStorage()
            val repo = DeckRepository(
                syncClient = SupabaseSyncClient(mem),
                lanClient = LanPeerClient(),
                downloadManager = LanDownloadManager(File(tmp, "dl")),
                tvMazeClient = TvMazeClient(File(tmp, "maze.json")),
                prefsStore = PreferencesStore(File(tmp, "prefs.json")),
                platformMetaClient = PlatformMetaClient(),
                cacheRootDir = tmp,
                startBackgroundLoops = false
            )

            repo.addOnlineItemToLibrary("https://www.youtube.com/watch?v=dQw4w9WgXcQ", "Rick Astley Classic")
            repo.toggleFavorite("https://www.twitch.tv/shroud", "Shroud")
            repo.toggleWatchLater("https://www.youtube.com/watch?v=vndWIXZtD1A", "Theo Claude Guide")
            repo.addToPlaylist("Tech Talks", "https://www.youtube.com/watch?v=vndWIXZtD1A", "Theo Claude Guide")

            val deadline = System.currentTimeMillis() + 5000L
            while (System.currentTimeMillis() < deadline) {
                val cur = repo.uiState.value
                if (cur.library.size == 1 && cur.favorites.size == 1 && cur.watchLater.size == 1 && cur.playlists.size == 1 && cur.playlists[0].items.size == 1) {
                    break
                }
                withContext(Dispatchers.IO) { Thread.sleep(40L) }
            }

            val st = repo.uiState.value
            assertEquals(1, st.library.size)
            assertEquals(1, st.favorites.size)
            assertEquals(1, st.watchLater.size)
            assertEquals(1, st.playlists.size)
            assertEquals("Tech Talks", st.playlists[0].name)

            val hits = repo.searchAll("Theo")
            assertTrue("Expected Universal Search hits for Theo", hits.isNotEmpty())
            assertTrue(hits.any { it.category == "playlists" })
        } finally {
            tmp.deleteRecursively()
        }
    }

    private class MemStorage : SyncStorage {
        private var st = PersistedSyncState(deviceId = "deck-android-test")
        private val buckets = java.util.concurrent.ConcurrentHashMap<String, Map<String, String>>()
        override fun loadSyncState(): PersistedSyncState = st
        override fun saveSyncState(state: PersistedSyncState) { st = state }
        override fun loadBucketMap(bucket: String): Map<String, String> = buckets[bucket].orEmpty()
        override fun saveBucketMap(bucket: String, entries: Map<String, String>) { buckets[bucket] = entries }
        override fun listStoredBuckets(): Set<String> = buckets.keys.toSet()
        override fun clearSyncedData() { buckets.clear() }
    }
}
