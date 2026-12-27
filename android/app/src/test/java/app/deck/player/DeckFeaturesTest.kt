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
