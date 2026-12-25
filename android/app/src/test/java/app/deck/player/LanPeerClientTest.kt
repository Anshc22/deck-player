package app.deck.player

import app.deck.player.crypto.DeckCrypto
import app.deck.player.data.LanDownloadManager
import app.deck.player.data.LanPeerClient
import app.deck.player.data.LanSubtitle
import app.deck.player.data.SyncedLanPeerRecord
import app.deck.player.data.TvEpisodeItem
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.security.SecureRandom

class LanPeerClientTest {

    @Test
    fun privateLanHostAllowsLanAndTailscaleBlocksPublic() {
        assertTrue(LanPeerClient.isPrivateLanHost("192.168.1.42"))
        assertTrue(LanPeerClient.isPrivateLanHost("10.0.0.5"))
        assertTrue(LanPeerClient.isPrivateLanHost("172.20.10.2"))
        assertTrue(LanPeerClient.isPrivateLanHost("100.88.12.34")) // Tailscale
        assertTrue(LanPeerClient.isPrivateLanHost("127.0.0.1"))
        assertTrue(LanPeerClient.isPrivateLanHost("my-pc.ts.net"))
        assertFalse(LanPeerClient.isPrivateLanHost("8.8.8.8"))
        assertFalse(LanPeerClient.isPrivateLanHost("1.1.1.1"))
        assertFalse(LanPeerClient.isPrivateLanHost("evil.example.com"))
    }

    @Test
    fun probesPeerAndResumesHttp206DownloadWithSidecarSub() = runTest {
        val payload = ByteArray(128 * 1024).also { SecureRandom().nextBytes(it) }
        val srtText = "1\n00:00:01,000 --> 00:00:03,000\nHello Android!\n"
        val token = "tok-0123456789abcdef0123456789abcdef"
        val acctTag = DeckCrypto.lanAccountTag("user-1")
        val etag = "\"${payload.size}-1765600000\""

        val server = MockWebServer()
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                if (request.getHeader("X-Deck-Token") != token) return MockResponse().setResponseCode(401)
                if (request.getHeader("X-Deck-Account") != acctTag) return MockResponse().setResponseCode(403)
                val p = request.path.orEmpty()
                return when {
                    p == "/lan/ping" -> MockResponse().setResponseCode(200).setBody(
                        """{"ok":true,"deviceName":"Ansh","peerId":"peer-a","arch":"arm64","fileCount":1}"""
                    )
                    p == "/lan/catalog" -> MockResponse().setResponseCode(200).setBody(
                        """{"ok":true,"deviceName":"Ansh","peerId":"peer-a","arch":"arm64","items":[
                            {"id":"abcdef0123456789","fileName":"Bosch.S01E01.mkv","ext":"mkv","size":${payload.size},
                             "url":"file:///C:/TV/Bosch.S01E01.mkv","title":"Bosch S01E01","show":"Bosch","season":1,"episode":1,"epTag":"S01E01",
                             "subs":[{"name":"Bosch.S01E01.srt","ext":"srt","size":${srtText.length}}]}
                        ]}"""
                    )
                    p.startsWith("/lan/stream/abcdef0123456789/") -> {
                        val range = request.getHeader("Range")
                        val ifRange = request.getHeader("If-Range")
                        if (range != null && range.startsWith("bytes=") && (ifRange == null || ifRange == etag)) {
                            val start = range.removePrefix("bytes=").substringBefore('-').toInt()
                            if (start >= payload.size) {
                                return MockResponse().setResponseCode(416)
                                    .setHeader("Content-Range", "bytes */${payload.size}")
                                    .setHeader("ETag", etag)
                            }
                            val slice = payload.copyOfRange(start, payload.size)
                            MockResponse().setResponseCode(206)
                                .setHeader("ETag", etag)
                                .setHeader("Content-Range", "bytes $start-${payload.size - 1}/${payload.size}")
                                .setBody(Buffer().write(slice))
                        } else {
                            MockResponse().setResponseCode(200)
                                .setHeader("ETag", etag)
                                .setBody(Buffer().write(payload))
                        }
                    }
                    p.startsWith("/lan/sub/abcdef0123456789/") -> {
                        MockResponse().setResponseCode(200).setBody(srtText)
                    }
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        server.start()
        val tmpDir = Files.createTempDirectory("deck-android-dl-").toFile()
        try {
            val client = LanPeerClient()
            val peers = client.probePeers(
                syncedPeers = listOf(
                    SyncedLanPeerRecord(
                        peerId = "peer-a",
                        deviceName = "Ansh",
                        arch = "arm64",
                        ips = listOf("127.0.0.1"),
                        port = server.port,
                        token = token,
                        accountTag = acctTag
                    )
                ),
                aliases = emptyMap(),
                accountTag = acctTag
            )
            assertEquals(1, peers.size)
            assertTrue(peers[0].online)
            assertEquals(1, peers[0].items.size)

            // Seed a partial .part + .part.etag file to verify HTTP 206 Range + If-Range resume!
            val showDir = File(tmpDir, "Bosch").apply { mkdirs() }
            val partFile = File(showDir, "Bosch.S01E01.mkv.part")
            val etagFile = File(showDir, "Bosch.S01E01.mkv.part.etag")
            partFile.writeBytes(payload.copyOfRange(0, 32 * 1024))
            etagFile.writeText(etag)

            val dlMgr = LanDownloadManager(tmpDir)
            val ep = TvEpisodeItem(
                id = "abcdef0123456789",
                fileName = "Bosch.S01E01.mkv",
                title = "Bosch S01E01",
                show = "Bosch",
                season = 1,
                episode = 1,
                epTag = "S01E01",
                quality = "1080P",
                size = payload.size.toLong(),
                originUrl = "file:///C:/TV/Bosch.S01E01.mkv",
                peerId = "peer-a",
                peerName = "Ansh",
                streamUrl = LanPeerClient.buildStreamUrl(peers[0].baseUrl, "abcdef0123456789", "Bosch.S01E01.mkv"),
                thumbUrl = null,
                token = token,
                accountTag = acctTag,
                baseUrl = peers[0].baseUrl,
                remoteSubs = listOf(LanSubtitle("Bosch.S01E01.srt", "srt", srtText.length.toLong()))
            )

            val res = dlMgr.downloadEpisode(ep)
            assertTrue("Download should succeed: ${res.exceptionOrNull()}", res.isSuccess)
            val downloaded = res.getOrThrow()
            val finalFile = File(downloaded.localPath)
            assertTrue(finalFile.exists())
            assertFalse(partFile.exists())
            assertArrayEquals(payload, finalFile.readBytes())
            assertEquals(1, downloaded.subs.size)
            assertTrue(File(downloaded.subs[0]).readText().contains("Hello Android!"))

            // Verify offline scan detects the downloaded file + sidecar subtitle
            val scanned = dlMgr.scanDownloadedFiles()
            assertEquals(1, scanned.size)
            assertEquals("Bosch", scanned[0].show)
            assertEquals(1, scanned[0].subs.size)
        } finally {
            server.shutdown()
            tmpDir.deleteRecursively()
        }
    }
}
