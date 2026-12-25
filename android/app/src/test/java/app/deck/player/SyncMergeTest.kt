package app.deck.player

import app.deck.player.crypto.DeckCrypto
import app.deck.player.data.PersistedSyncState
import app.deck.player.data.SupabaseSyncClient
import app.deck.player.data.SyncMerge
import app.deck.player.data.SyncStorage
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.ConcurrentHashMap

class SyncMergeTest {

    @Test
    fun stripsLocalPathsAndZeroesLibraryIndex() {
        val raw = """{
            "items":[
                {"url":"https://youtu.be/abc12345678","label":"Online"},
                {"url":"file:///C:/Videos/show.mkv","label":"WinLocal"},
                {"url":"http://192.168.1.50:55555/lan/stream/abc/ep.mkv","label":"LanStream"},
                {"url":"/storage/emulated/0/Movies/ep.mkv","label":"AndroidLocal"}
            ],
            "index":3,
            "updatedAt":1765600000000
        }"""
        val stripped = SyncMerge.stripLocalItems("deck_yt_queue_v1", raw)
        val obj = SyncMerge.json.parseToJsonElement(stripped).jsonObject
        assertEquals(0, obj["index"]!!.jsonPrimitive.intOrNull)
        assertEquals(1, obj["items"]!!.jsonArray.size)
        assertEquals("https://youtu.be/abc12345678", obj["items"]!!.jsonArray[0].jsonObject["url"]!!.jsonPrimitive.content)
    }

    @Test
    fun libraryMergePrefersNewerUpdatedAt() {
        val older = """{"items":[{"url":"https://youtu.be/old11111111"}],"index":0,"updatedAt":1000}"""
        val newer = """{"items":[{"url":"https://youtu.be/new22222222"}],"index":0,"updatedAt":2000}"""
        val merged1 = SyncMerge.mergeLocalValue("deck_yt_queue_v1", older, newer)
        val merged2 = SyncMerge.mergeLocalValue("deck_yt_queue_v1", newer, older)
        assertTrue(merged1.contains("new22222222") && !merged1.contains("old11111111"))
        assertTrue(merged2.contains("new22222222") && !merged2.contains("old11111111"))
    }

    @Test
    fun lanPeersRespectsTombstonesAndSameHostnames() {
        val local = """{
            "peer-arm":{"peerId":"peer-arm","deviceName":"Ansh","arch":"arm64","updatedAt":1000},
            "peer-old":{"peerId":"peer-old","deviceName":"OldPC","updatedAt":1000}
        }"""
        val remote = """{
            "peer-x64":{"peerId":"peer-x64","deviceName":"Ansh","arch":"x64","updatedAt":1500},
            "peer-old":{"peerId":"peer-old","deleted":true,"updatedAt":2000}
        }"""
        val merged = SyncMerge.json.parseToJsonElement(
            SyncMerge.mergeLocalValue("deck_lan_peers_v1", local, remote, nowMs = 3000L)
        ).jsonObject
        assertTrue(merged.containsKey("peer-arm"))
        assertTrue(merged.containsKey("peer-x64"))
        assertEquals(true, merged["peer-old"]!!.jsonObject["deleted"]!!.jsonPrimitive.booleanOrNull)
    }

    @Test
    fun fullSupabaseSyncPullAndPushRoundtrip() = runTest {
        val server = MockWebServer()
        val storedMeta = ConcurrentHashMap<String, String>()
        val storedItems = ConcurrentHashMap<String, JsonObject>()

        val pass = "sync-vault-pass-99!"
        val salt = DeckCrypto.randomSaltB64(16)
        val key = DeckCrypto.deriveKey(pass, salt)
        val encCheck = DeckCrypto.encryptJsonString("""{"check":"deck-cloud-sync-v1"}""", key).ciphertext
        storedMeta["user-1"] = """{"user_id":"user-1","kdf_salt":"$salt","kdf_params":{"n":16384,"r":8,"p":1},"enc_check":"$encCheck"}"""

        val desktopLib = """{"deck_yt_queue_v1":"{\"items\":[{\"url\":\"https://youtu.be/dQw4w9WgXcQ\",\"label\":\"Demo\"}],\"index\":0,\"updatedAt\":5000}"}"""
        val desktopEnc = DeckCrypto.encryptJsonString(desktopLib, key)
        storedItems["library"] = JsonObject(
            mapOf(
                "user_id" to JsonPrimitive("user-1"),
                "bucket" to JsonPrimitive("library"),
                "revision" to JsonPrimitive(7),
                "content_hash" to JsonPrimitive(DeckCrypto.sha256Hex(desktopLib)),
                "ciphertext" to JsonPrimitive(desktopEnc.ciphertext),
                "byte_size" to JsonPrimitive(desktopEnc.byteSize),
                "updated_by" to JsonPrimitive("desktop-pc"),
                "updated_at" to JsonPrimitive("2026-12-25T15:00:00Z")
            )
        )

        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val p = request.path.orEmpty()
                return when {
                    p.startsWith("/auth/v1/token") -> MockResponse().setResponseCode(200).setBody(
                        """{"access_token":"jwt-1","refresh_token":"ref-1","expires_in":3600,"user":{"id":"user-1","email":"u@deck.app"}}"""
                    )
                    p.startsWith("/rest/v1/deck_sync_meta") && request.method == "GET" -> {
                        MockResponse().setResponseCode(200).setBody("[${storedMeta["user-1"]}]")
                    }
                    p.startsWith("/rest/v1/deck_sync_items") && request.method == "GET" -> {
                        val eqIdx = p.indexOf("bucket=eq.")
                        if (eqIdx >= 0) {
                            val b = p.substring(eqIdx + 10).substringBefore('&')
                            val row = storedItems[b]
                            MockResponse().setResponseCode(200).setBody(if (row != null) "[$row]" else "[]")
                        } else {
                            val rows = storedItems.values.joinToString(",") { it.toString() }
                            MockResponse().setResponseCode(200).setBody("[$rows]")
                        }
                    }
                    p.startsWith("/rest/v1/deck_sync_items") && request.method == "POST" -> {
                        val bodyObj = SyncMerge.json.parseToJsonElement(request.body.readUtf8()).jsonObject
                        val b = bodyObj["bucket"]!!.jsonPrimitive.content
                        storedItems[b] = bodyObj
                        MockResponse().setResponseCode(201).setBody("")
                    }
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
        try {
            val memStorage = InMemorySyncStorage()
            val client = SupabaseSyncClient(memStorage)
            assertTrue(client.configure(server.url("/").toString().trimEnd('/'), "anon-key-test").ok)
            assertTrue(client.signInPassword("u@deck.app", "secret123").ok)
            assertTrue(client.unlockPassphrase(pass).ok)

            // First sync pulls Desktop library without pushing empty data
            val sync1 = client.syncNow()
            assertTrue(sync1.ok)
            assertTrue("library" in sync1.pulledBuckets)
            assertTrue(sync1.pushedBuckets.isEmpty())
            assertTrue(client.readLocalKey("deck_yt_queue_v1").orEmpty().contains("dQw4w9WgXcQ"))

            // Edit resume locally -> pushes resume bucket encrypted to server
            client.writeLocalKey("deck_resume_v1", """{"yt:dQw4w9WgXcQ":{"t":120,"dur":212,"ts":9000,"u":"https://youtu.be/dQw4w9WgXcQ"}}""")
            val sync2 = client.syncNow()
            assertTrue(sync2.ok)
            assertTrue("resume" in sync2.pushedBuckets)
            val pushedCt = storedItems["resume"]!!["ciphertext"]!!.jsonPrimitive.contentOrNull.orEmpty()
            val decryptedOnDesktop = DeckCrypto.decryptToJsonString(pushedCt, key)
            assertTrue(decryptedOnDesktop.contains("dQw4w9WgXcQ"))
            assertFalse(decryptedOnDesktop.contains("/storage/"))
        } finally {
            server.shutdown()
        }
    }

    private class InMemorySyncStorage : SyncStorage {
        private var st = PersistedSyncState(deviceId = "deck-android-test")
        private val buckets = HashMap<String, Map<String, String>>()
        override fun loadSyncState(): PersistedSyncState = st
        override fun saveSyncState(state: PersistedSyncState) { st = state }
        override fun loadBucketMap(bucket: String): Map<String, String> = buckets[bucket].orEmpty()
        override fun saveBucketMap(bucket: String, entries: Map<String, String>) { buckets[bucket] = entries }
        override fun listStoredBuckets(): Set<String> = buckets.keys.toSet()
        override fun clearSyncedData() { buckets.clear() }
    }
}
