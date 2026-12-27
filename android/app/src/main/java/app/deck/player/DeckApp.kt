package app.deck.player

import android.app.Application
import android.os.Environment
import app.deck.player.data.AndroidSecureStore
import app.deck.player.data.DeckRepository
import app.deck.player.data.LanDownloadManager
import app.deck.player.data.LanPeerClient
import app.deck.player.data.PlatformMetaClient
import app.deck.player.data.PreferencesStore
import app.deck.player.data.SupabaseSyncClient
import app.deck.player.data.TvMazeClient
import app.deck.player.service.LanDownloadService
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import okhttp3.OkHttpClient
import java.io.File
import java.util.concurrent.TimeUnit

class DeckApp : Application(), ImageLoaderFactory {
    lateinit var secureStore: AndroidSecureStore
        private set
    lateinit var prefsStore: PreferencesStore
        private set
    lateinit var syncClient: SupabaseSyncClient
        private set
    lateinit var lanClient: LanPeerClient
        private set
    lateinit var downloadManager: LanDownloadManager
        private set
    lateinit var tvMazeClient: TvMazeClient
        private set
    lateinit var platformMetaClient: PlatformMetaClient
        private set
    lateinit var repository: DeckRepository
        private set
    lateinit var mediaHttpClient: OkHttpClient
        private set

    override fun onCreate() {
        super.onCreate()
        LanDownloadService.ensureChannel(this)

        mediaHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()

        val transfersRoot = File(
            getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: filesDir,
            "Deck"
        ).apply { mkdirs() }

        secureStore = AndroidSecureStore(this)
        prefsStore = PreferencesStore(File(filesDir, "deck_android_prefs.json"))
        syncClient = SupabaseSyncClient(secureStore, mediaHttpClient)
        lanClient = LanPeerClient()
        downloadManager = LanDownloadManager(transfersRoot, mediaHttpClient)
        tvMazeClient = TvMazeClient(File(cacheDir, "tvmaze_cache.json"))
        platformMetaClient = PlatformMetaClient(mediaHttpClient, File(cacheDir, "avatar_cache.json"))
        repository = DeckRepository(
            syncClient = syncClient,
            lanClient = lanClient,
            downloadManager = downloadManager,
            tvMazeClient = tvMazeClient,
            prefsStore = prefsStore,
            platformMetaClient = platformMetaClient,
            cacheRootDir = cacheDir
        )
    }

    override fun newImageLoader(): ImageLoader {
        val imageHttp = mediaHttpClient.newBuilder()
            .addInterceptor { chain ->
                val req = chain.request()
                val next = if (req.header("User-Agent").isNullOrBlank()) {
                    req.newBuilder()
                        .header(
                            "User-Agent",
                            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
                        )
                        .build()
                } else {
                    req
                }
                chain.proceed(next)
            }
            .build()
        return ImageLoader.Builder(this)
            .okHttpClient(imageHttp)
            .allowHardware(true) // GPU hardware bitmaps for locked 60-120+ FPS scrolling
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.25)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(File(cacheDir, "coil_images"))
                    .maxSizeBytes(150L * 1024L * 1024L)
                    .build()
            }
            .respectCacheHeaders(false)
            .crossfade(120)
            .build()
    }
}
