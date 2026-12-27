package app.deck.player.player

import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.media.AudioManager
import android.media.audiofx.LoudnessEnhancer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.ViewGroup
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.AspectRatio
import androidx.compose.material.icons.filled.Audiotrack
import androidx.compose.material.icons.filled.FastForward
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.LockOpen
import androidx.compose.material.icons.filled.Nightlight
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.ScreenRotation
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.TrackSelectionOverride
import androidx.media3.common.Tracks
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import app.deck.player.DeckApp
import app.deck.player.data.LanPeerClient
import app.deck.player.data.NowPlayingState
import app.deck.player.data.TvEpisodeItem
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import app.deck.player.ui.theme.DeckTheme
import kotlinx.coroutines.delay
import java.io.File

/**
 * Full-featured hardware-accelerated Media3 ExoPlayer + Jellyfin FFmpeg audio decoder:
 *   - Double-tap left/right ±10s seek with OSD
 *   - Vertical swipe left = Brightness, right = Volume with HUD
 *   - Aspect Ratio toggle (Fit / Fill / Stretch) & Screen Lock
 *   - Subtitle Track picker, Subtitle Font Size, and per-file Subtitle Delay (-0.5s/-0.1s/+0.1s/+0.5s/Reset)
 *   - Audio Track picker, Playback Speed (0.5x–2.5x), Sleep Timer (15/30/45/60m / End of episode)
 *   - Skip Intro (+85s) pill & 10-second Auto-Next Episode countdown overlay
 *   - Picture-in-Picture, optional Background Audio, and two-way Resume/Watched Cloud Sync
 */
class VideoPlayerActivity : ComponentActivity() {
    private var player: ExoPlayer? = null
    private var loudnessEnhancer: LoudnessEnhancer? = null
    private var originUrl: String = ""
    private var mediaTitle: String = ""
    private var episodeId: String = ""
    private var lanBaseUrl: String = ""
    private var lanSid: String = ""
    private var lanToken: String = ""
    private var lanAccountTag: String = ""
    private var inPipMode by mutableStateOf(false)
    private var keepBackgroundAudio: Boolean = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemBars()

        val app = application as DeckApp
        val prefs = app.repository.uiState.value.prefs
        keepBackgroundAudio = prefs.backgroundAudio

        val mediaUri = intent.getStringExtra(EXTRA_MEDIA_URI).orEmpty()
        originUrl = intent.getStringExtra(EXTRA_ORIGIN_URL).orEmpty().ifBlank { mediaUri }
        mediaTitle = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "Video" }
        episodeId = intent.getStringExtra(EXTRA_EPISODE_ID).orEmpty()
        val subtitleLabel = intent.getStringExtra(EXTRA_SUBTITLE).orEmpty()
        val token = intent.getStringExtra(EXTRA_TOKEN).orEmpty()
        val accountTag = intent.getStringExtra(EXTRA_ACCOUNT_TAG).orEmpty()
        val startPosSec = intent.getLongExtra(EXTRA_RESUME_SEC, 0L)
        val subUrls = intent.getStringArrayListExtra(EXTRA_SUB_URLS).orEmpty()
        val subNames = intent.getStringArrayListExtra(EXTRA_SUB_NAMES).orEmpty()
        val isTvEpisode = intent.getBooleanExtra(EXTRA_IS_TV_EPISODE, false)
        val showName = intent.getStringExtra(EXTRA_SHOW_NAME).orEmpty()
        lanBaseUrl = intent.getStringExtra(EXTRA_LAN_BASE_URL).orEmpty()
        lanSid = intent.getStringExtra(EXTRA_LAN_SID).orEmpty()
        lanToken = token
        lanAccountTag = accountTag

        if (mediaUri.isBlank()) {
            finish()
            return
        }

        val nextEp = if (episodeId.isNotBlank()) app.repository.findNextEpisode(episodeId) else null

        // Update Now Playing Mini-Bar
        app.repository.setNowPlaying(
            NowPlayingState(
                title = mediaTitle,
                subtitle = subtitleLabel,
                url = originUrl,
                episodeId = episodeId.takeIf { it.isNotBlank() },
                localPath = if (mediaUri.startsWith("file://")) Uri.parse(mediaUri).path else null,
                streamUrl = if (mediaUri.startsWith("http")) mediaUri else null,
                token = token.takeIf { it.isNotBlank() },
                accountTag = accountTag.takeIf { it.isNotBlank() },
                resumeSec = startPosSec,
                isNativeVideo = true
            )
        )

        val okHttpFactory = OkHttpDataSource.Factory(app.mediaHttpClient).apply {
            val headers = HashMap<String, String>()
            if (token.isNotBlank()) headers["X-Deck-Token"] = token
            if (accountTag.isNotBlank()) headers["X-Deck-Account"] = accountTag
            if (headers.isNotEmpty()) setDefaultRequestProperties(headers)
        }
        val dataSourceFactory = DefaultDataSource.Factory(this, okHttpFactory)
        val renderersFactory = DefaultRenderersFactory(this)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_PREFER)

        val exo = ExoPlayer.Builder(this, renderersFactory)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
            .build()

        val subtitleConfigs = subUrls.mapIndexed { idx, sUrl ->
            val sName = subNames.getOrNull(idx) ?: "Subtitle ${idx + 1}"
            val mime = when {
                sUrl.endsWith(".vtt", true) || sName.endsWith(".vtt", true) -> MimeTypes.TEXT_VTT
                sUrl.endsWith(".ass", true) || sName.endsWith(".ass", true) || sUrl.endsWith(".ssa", true) -> MimeTypes.TEXT_SSA
                else -> MimeTypes.APPLICATION_SUBRIP
            }
            MediaItem.SubtitleConfiguration.Builder(Uri.parse(sUrl))
                .setMimeType(mime)
                .setLabel(sName)
                .setSelectionFlags(if (idx == 0) C.SELECTION_FLAG_DEFAULT else 0)
                .build()
        }

        val mediaItem = MediaItem.Builder()
            .setUri(Uri.parse(mediaUri))
            .setSubtitleConfigurations(subtitleConfigs)
            .build()

        exo.setMediaItem(mediaItem)
        exo.playbackParameters = PlaybackParameters(prefs.speedLocal.coerceIn(0.5f, 2.5f))
        if (prefs.autoResume && startPosSec > 5L) {
            exo.seekTo(startPosSec * 1000L)
        }
        exo.prepare()
        exo.playWhenReady = true
        player = exo
        applyDialogueBoost(exo.audioSessionId, prefs.dialogueBoostDb)

        val audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val initialDelayMs = app.repository.getFileSubDelayMs(originUrl)
        val introSec = app.repository.getShowIntroSec(showName)

        setContent {
            DeckTheme(
                themePreset = prefs.themePreset,
                highContrast = prefs.highContrast
            ) {
                PlayerScreen(
                    exoPlayer = exo,
                    title = mediaTitle,
                    subtitle = subtitleLabel,
                    inPip = inPipMode,
                    initialSpeed = prefs.speedLocal,
                    initialAspectMode = prefs.defaultAspectMode,
                    initialSubFontScale = prefs.subtitleFontScale,
                    initialSubDelayMs = initialDelayMs,
                    initialDialogueBoostDb = prefs.dialogueBoostDb,
                    seekBackSeconds = prefs.seekBackSeconds.coerceIn(3, 60),
                    seekFwdSeconds = prefs.seekFwdSeconds.coerceIn(3, 60),
                    isTvEpisode = isTvEpisode,
                    showName = showName,
                    introSec = introSec,
                    autoSkipIntro = prefs.autoSkipIntro,
                    autoNextEnabled = prefs.autoNextEpisode,
                    nextEpisode = nextEp,
                    onBack = { finish() },
                    onEnterPip = { enterPipCompat() },
                    onRotate = { toggleOrientation() },
                    onAdjustBrightness = { delta -> adjustWindowBrightness(delta) },
                    onAdjustVolume = { delta -> adjustMediaVolume(audioManager, delta) },
                    onSubDelayChanged = { ms -> app.repository.setFileSubDelayMs(originUrl, ms) },
                    onSubFontScaleChanged = { sc -> app.repository.updatePreferences { it.copy(subtitleFontScale = sc) } },
                    onDialogueBoostChanged = { mb ->
                        applyDialogueBoost(exo.audioSessionId, mb)
                        app.repository.updatePreferences { it.copy(dialogueBoostDb = mb) }
                    },
                    onSaveIntroMarker = { sec ->
                        if (showName.isNotBlank()) app.repository.setShowIntroSec(showName, sec)
                    },
                    onSaveMoment = { posSec ->
                        app.repository.addMoment(
                            url = originUrl,
                            title = mediaTitle,
                            timeSec = posSec,
                            note = subtitleLabel,
                            channel = showName,
                            episodeId = episodeId.takeIf { it.isNotBlank() }
                        )
                    },
                    onPlayNextEpisode = { next ->
                        saveCurrentProgress()
                        launchEpisode(this, next, preferLocal = true)
                        finish()
                    },
                    onSaveProgress = { pos, dur ->
                        app.repository.recordPlaybackProgress(originUrl, pos, dur, mediaTitle)
                    }
                )
            }
        }
    }

    private fun applyDialogueBoost(audioSessionId: Int, gainMb: Int) {
        if (audioSessionId <= 0) return
        runCatching {
            if (loudnessEnhancer == null) {
                loudnessEnhancer = LoudnessEnhancer(audioSessionId)
            }
            loudnessEnhancer?.setTargetGain(gainMb.coerceIn(0, 1500))
            loudnessEnhancer?.enabled = gainMb > 0
        }
    }

    private fun adjustWindowBrightness(delta: Float): Int {
        val lp = window.attributes
        val cur = if (lp.screenBrightness < 0f) 0.5f else lp.screenBrightness
        val next = (cur + delta).coerceIn(0.05f, 1.0f)
        lp.screenBrightness = next
        window.attributes = lp
        return (next * 100).toInt()
    }

    private fun adjustMediaVolume(am: AudioManager, delta: Float): Int {
        val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC).coerceAtLeast(1)
        val cur = am.getStreamVolume(AudioManager.STREAM_MUSIC)
        val step = if (delta > 0f) 1 else -1
        val next = (cur + step).coerceIn(0, max)
        am.setStreamVolume(AudioManager.STREAM_MUSIC, next, 0)
        return ((next.toFloat() / max.toFloat()) * 100).toInt()
    }

    private fun hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    private fun toggleOrientation() {
        requestedOrientation = if (resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE) {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
        } else {
            ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        }
    }

    private fun enterPipCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val v = player?.videoSize
            val ratio = if (v != null && v.width > 0 && v.height > 0) {
                Rational(v.width.coerceAtMost(2390), v.height.coerceAtMost(1000))
            } else {
                Rational(16, 9)
            }
            val params = PictureInPictureParams.Builder().setAspectRatio(ratio).build()
            runCatching { enterPictureInPictureMode(params) }
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (player?.isPlaying == true && !keepBackgroundAudio) {
            enterPipCompat()
        }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        inPipMode = isInPictureInPictureMode
    }

    override fun onPause() {
        super.onPause()
        saveCurrentProgress()
        if (!isInPictureInPictureMode && !keepBackgroundAudio) {
            player?.pause()
        }
    }

    override fun onStop() {
        super.onStop()
        saveCurrentProgress()
        if (!keepBackgroundAudio) {
            player?.pause()
        }
    }

    override fun onDestroy() {
        saveCurrentProgress()
        runCatching { loudnessEnhancer?.release() }
        loudnessEnhancer = null
        if (lanBaseUrl.isNotBlank() && lanSid.isNotBlank()) {
            LanPeerClient.sendStreamByeAsync(lanBaseUrl, lanSid, lanToken, lanAccountTag)
        }
        player?.release()
        player = null
        super.onDestroy()
    }

    private fun saveCurrentProgress() {
        val p = player ?: return
        val posSec = p.currentPosition / 1000L
        val durSec = (p.duration.takeIf { it > 0 } ?: 0L) / 1000L
        if (posSec >= 2L) {
            (application as DeckApp).repository.recordPlaybackProgress(originUrl, posSec, durSec, mediaTitle)
        }
    }

    companion object {
        private const val EXTRA_MEDIA_URI = "media_uri"
        private const val EXTRA_ORIGIN_URL = "origin_url"
        private const val EXTRA_TITLE = "title"
        private const val EXTRA_SUBTITLE = "subtitle"
        private const val EXTRA_TOKEN = "token"
        private const val EXTRA_ACCOUNT_TAG = "account_tag"
        private const val EXTRA_RESUME_SEC = "resume_sec"
        private const val EXTRA_SUB_URLS = "sub_urls"
        private const val EXTRA_SUB_NAMES = "sub_names"
        private const val EXTRA_EPISODE_ID = "episode_id"
        private const val EXTRA_IS_TV_EPISODE = "is_tv_episode"
        private const val EXTRA_SHOW_NAME = "show_name"
        private const val EXTRA_LAN_BASE_URL = "lan_base_url"
        private const val EXTRA_LAN_SID = "lan_sid"

        fun launchEpisode(context: Context, ep: TvEpisodeItem, preferLocal: Boolean = true) {
            val useLocal = preferLocal && !ep.localPath.isNullOrBlank() && File(ep.localPath).exists()
            val sid = if (!useLocal) "and-${System.currentTimeMillis()}-${(1000..9999).random()}" else ""
            val uri = if (useLocal) {
                Uri.fromFile(File(ep.localPath!!)).toString()
            } else if (!ep.baseUrl.isNullOrBlank()) {
                LanPeerClient.buildStreamUrl(
                    baseUrl = ep.baseUrl,
                    fileId = ep.id,
                    fileName = ep.fileName,
                    clientName = "Deck Android",
                    clientId = "android-phone",
                    sid = sid
                )
            } else {
                ep.streamUrl.orEmpty()
            }
            if (uri.isBlank()) return

            val subUrls = ArrayList<String>()
            val subNames = ArrayList<String>()
            if (useLocal) {
                for (p in ep.localSubs) {
                    val f = File(p)
                    if (f.exists()) {
                        subUrls.add(Uri.fromFile(f).toString())
                        subNames.add(f.name)
                    }
                }
            } else if (!ep.baseUrl.isNullOrBlank()) {
                for (s in ep.remoteSubs) {
                    subUrls.add(LanPeerClient.buildSubUrl(ep.baseUrl, ep.id, s.name))
                    subNames.add(s.name)
                }
            }

            val subLine = buildString {
                if (ep.epTag.isNotBlank()) append(ep.epTag).append(" · ")
                append(if (useLocal) "Offline on phone" else "Streaming from ${ep.peerName ?: "PC"}")
                if (ep.quality.isNotBlank()) append(" · ").append(ep.quality)
            }

            val i = Intent(context, VideoPlayerActivity::class.java).apply {
                putExtra(EXTRA_MEDIA_URI, uri)
                putExtra(EXTRA_ORIGIN_URL, ep.originUrl.ifBlank { uri })
                putExtra(EXTRA_TITLE, ep.title)
                putExtra(EXTRA_SUBTITLE, subLine)
                putExtra(EXTRA_TOKEN, if (useLocal) "" else ep.token.orEmpty())
                putExtra(EXTRA_ACCOUNT_TAG, if (useLocal) "" else ep.accountTag.orEmpty())
                putExtra(EXTRA_RESUME_SEC, ep.resumeSec)
                putExtra(EXTRA_EPISODE_ID, ep.id)
                putExtra(EXTRA_IS_TV_EPISODE, ep.show.isNotBlank())
                putExtra(EXTRA_SHOW_NAME, ep.show)
                putExtra(EXTRA_LAN_BASE_URL, if (useLocal) "" else ep.baseUrl.orEmpty())
                putExtra(EXTRA_LAN_SID, sid)
                putStringArrayListExtra(EXTRA_SUB_URLS, subUrls)
                putStringArrayListExtra(EXTRA_SUB_NAMES, subNames)
            }
            context.startActivity(i)
        }

        fun launchDirect(
            context: Context,
            mediaUri: String,
            originUrl: String,
            title: String,
            subtitle: String = "",
            token: String = "",
            accountTag: String = "",
            resumeSec: Long = 0L,
            episodeId: String = ""
        ) {
            val i = Intent(context, VideoPlayerActivity::class.java).apply {
                putExtra(EXTRA_MEDIA_URI, mediaUri)
                putExtra(EXTRA_ORIGIN_URL, originUrl)
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_SUBTITLE, subtitle)
                putExtra(EXTRA_TOKEN, token)
                putExtra(EXTRA_ACCOUNT_TAG, accountTag)
                putExtra(EXTRA_RESUME_SEC, resumeSec)
                putExtra(EXTRA_EPISODE_ID, episodeId)
            }
            context.startActivity(i)
        }
    }
}

private data class TrackOption(
    val label: String,
    val selected: Boolean,
    val group: Tracks.Group?,
    val trackIndex: Int
)

@Composable
private fun PlayerScreen(
    exoPlayer: ExoPlayer,
    title: String,
    subtitle: String,
    inPip: Boolean,
    initialSpeed: Float,
    initialAspectMode: String,
    initialSubFontScale: Float,
    initialSubDelayMs: Long,
    initialDialogueBoostDb: Int,
    seekBackSeconds: Int,
    seekFwdSeconds: Int,
    isTvEpisode: Boolean,
    showName: String,
    introSec: Int,
    autoSkipIntro: Boolean,
    autoNextEnabled: Boolean,
    nextEpisode: TvEpisodeItem?,
    onBack: () -> Unit,
    onEnterPip: () -> Unit,
    onRotate: () -> Unit,
    onAdjustBrightness: (Float) -> Int,
    onAdjustVolume: (Float) -> Int,
    onSubDelayChanged: (Long) -> Unit,
    onSubFontScaleChanged: (Float) -> Unit,
    onDialogueBoostChanged: (Int) -> Unit,
    onSaveIntroMarker: (Int) -> Unit,
    onSaveMoment: (Long) -> Unit,
    onPlayNextEpisode: (TvEpisodeItem) -> Unit,
    onSaveProgress: (posSec: Long, durSec: Long) -> Unit
) {
    var controlsVisible by remember { mutableStateOf(true) }
    var screenLocked by remember { mutableStateOf(false) }
    var dialogueBoostDb by remember { mutableIntStateOf(initialDialogueBoostDb) }
    var autoSkippedIntroOnce by remember { mutableStateOf(false) }
    var isPlaying by remember { mutableStateOf(exoPlayer.isPlaying) }
    var isBuffering by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var draggingSlider by remember { mutableStateOf(false) }
    var sliderValue by remember { mutableFloatStateOf(0f) }
    var speed by remember { mutableFloatStateOf(initialSpeed) }
    var aspectMode by remember { mutableStateOf(initialAspectMode) } // fit | fill | stretch
    var subFontScale by remember { mutableFloatStateOf(initialSubFontScale) }
    var subDelayMs by remember { mutableLongStateOf(initialSubDelayMs) }
    var activeSheet by remember { mutableStateOf<String?>(null) } // "speed" | "subs" | "audio" | "sleep"
    var osdText by remember { mutableStateOf<String?>(null) }
    var sleepRemainingSec by remember { mutableIntStateOf(-1) } // -1 off, -2 end of episode, >=0 countdown
    var autoNextCountdown by remember { mutableIntStateOf(-1) }
    var autoNextCancelled by remember { mutableStateOf(false) }

    fun showOsd(msg: String) {
        osdText = msg
    }

    LaunchedEffect(osdText) {
        if (osdText != null) {
            delay(1100L)
            osdText = null
        }
    }

    LaunchedEffect(exoPlayer) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
            }
            override fun onPlaybackStateChanged(playbackState: Int) {
                isBuffering = playbackState == Player.STATE_BUFFERING
                if (playbackState == Player.STATE_READY) {
                    durationMs = exoPlayer.duration.coerceAtLeast(0L)
                    errorMessage = null
                }
                if (playbackState == Player.STATE_ENDED) {
                    if (sleepRemainingSec == -2) {
                        exoPlayer.pause()
                        sleepRemainingSec = -1
                    } else if (autoNextEnabled && nextEpisode != null && !autoNextCancelled) {
                        onPlayNextEpisode(nextEpisode)
                    }
                }
            }
            override fun onPlayerError(error: PlaybackException) {
                isBuffering = false
                errorMessage = error.localizedMessage ?: "Playback failed (${error.errorCodeName})"
            }
        }
        exoPlayer.addListener(listener)
        var ticks = 0
        while (true) {
            if (!draggingSlider) {
                positionMs = exoPlayer.currentPosition.coerceAtLeast(0L)
                durationMs = exoPlayer.duration.coerceAtLeast(0L)
                sliderValue = if (durationMs > 0L) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
            }
            ticks++
            // Sleep timer tick (every 1 s = 2 ticks)
            if (ticks % 2 == 0 && sleepRemainingSec > 0) {
                sleepRemainingSec -= 1
                if (sleepRemainingSec == 0) {
                    exoPlayer.pause()
                    sleepRemainingSec = -1
                    showOsd("Sleep timer paused playback")
                }
            }
            // Auto-Next 10 s countdown in last 15 s of episode
            if (autoNextEnabled && nextEpisode != null && !autoNextCancelled && durationMs > 60_000L) {
                val remSec = ((durationMs - positionMs) / 1000L).toInt()
                if (remSec in 1..15) {
                    if (autoNextCountdown < 0) autoNextCountdown = remSec.coerceAtMost(10)
                    else if (ticks % 2 == 0 && autoNextCountdown > 0) {
                        autoNextCountdown -= 1
                        if (autoNextCountdown == 0) onPlayNextEpisode(nextEpisode)
                    }
                } else {
                    autoNextCountdown = -1
                }
            }
            if (ticks % 20 == 0 && exoPlayer.isPlaying && positionMs > 3000L) {
                onSaveProgress(positionMs / 1000L, durationMs / 1000L)
            }
            delay(500L)
        }
    }

    LaunchedEffect(controlsVisible, isPlaying, activeSheet, screenLocked) {
        if (controlsVisible && isPlaying && activeSheet == null) {
            delay(3500L)
            controlsVisible = false
        }
    }

    val resizeModeInt = when (aspectMode) {
        "fill" -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
        "stretch" -> AspectRatioFrameLayout.RESIZE_MODE_FILL
        else -> AspectRatioFrameLayout.RESIZE_MODE_FIT
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .pointerInput(screenLocked) {
                detectTapGestures(
                    onTap = { controlsVisible = !controlsVisible },
                    onDoubleTap = { offset ->
                        if (screenLocked) return@detectTapGestures
                        if (offset.x < size.width / 2f) {
                            exoPlayer.seekTo((exoPlayer.currentPosition - seekBackSeconds * 1000L).coerceAtLeast(0L))
                            showOsd("↺ -${seekBackSeconds}s")
                        } else {
                            exoPlayer.seekTo(exoPlayer.currentPosition + seekFwdSeconds * 1000L)
                            showOsd("↻ +${seekFwdSeconds}s")
                        }
                    }
                )
            }
            .pointerInput(screenLocked) {
                var accum = 0f
                detectVerticalDragGestures(
                    onDragStart = { accum = 0f },
                    onVerticalDrag = { change, dragAmount ->
                        if (screenLocked) return@detectVerticalDragGestures
                        change.consume()
                        accum += -dragAmount
                        if (kotlin.math.abs(accum) >= 36f) {
                            val isLeft = change.position.x < size.width / 2f
                            if (isLeft) {
                                val pct = onAdjustBrightness(if (accum > 0f) 0.06f else -0.06f)
                                showOsd("Brightness $pct%")
                            } else {
                                val pct = onAdjustVolume(if (accum > 0f) 1f else -1f)
                                showOsd("Volume $pct%")
                            }
                            accum = 0f
                        }
                    }
                )
            }
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                PlayerView(ctx).apply {
                    player = exoPlayer
                    useController = false
                    resizeMode = resizeModeInt
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                }
            },
            update = { pv ->
                if (pv.resizeMode != resizeModeInt) pv.resizeMode = resizeModeInt
                pv.subtitleView?.setFractionalTextSize(0.0533f * subFontScale)
            }
        )

        if (isBuffering && errorMessage == null) {
            CircularProgressIndicator(
                color = DeckAccent,
                modifier = Modifier.align(Alignment.Center)
            )
        }

        // Gesture / seek / sleep OSD pill
        AnimatedVisibility(
            visible = osdText != null && !inPip,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.align(Alignment.TopCenter).systemBarsPadding().padding(top = 60.dp)
        ) {
            Surface(color = Color(0xCC131720), shape = RoundedCornerShape(20.dp)) {
                Text(
                    osdText.orEmpty(),
                    color = Color.White,
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp)
                )
            }
        }

        // Per-show Skip Intro pill + Auto-Skip Intro (matching Desktop `277-skip-markers.js`)
        LaunchedEffect(positionMs, autoSkipIntro, isTvEpisode) {
            if (isTvEpisode && autoSkipIntro && !autoSkippedIntroOnce && positionMs in 15_000L..40_000L) {
                autoSkippedIntroOnce = true
                exoPlayer.seekTo(exoPlayer.currentPosition + introSec * 1000L)
                showOsd("Auto-skipped intro (+${introSec}s)")
            }
        }
        val showSkipIntro = isTvEpisode && !inPip && !screenLocked && positionMs in 15_000L..240_000L && autoNextCountdown < 0
        AnimatedVisibility(
            visible = showSkipIntro,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .systemBarsPadding()
                .padding(end = 18.dp, bottom = if (controlsVisible) 120.dp else 28.dp)
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Surface(
                    color = Color(0xDD131720),
                    shape = RoundedCornerShape(10.dp),
                    modifier = Modifier.border(1.dp, DeckAccent.copy(alpha = 0.7f), RoundedCornerShape(10.dp))
                ) {
                    TextButton(onClick = {
                        exoPlayer.seekTo(exoPlayer.currentPosition + introSec * 1000L)
                        showOsd("Skipped intro (+${introSec}s)")
                    }) {
                        Icon(Icons.Default.FastForward, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Skip Intro (+${introSec}s)", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    }
                }
            }
        }

        // Auto-Next Episode 10s countdown card
        if (autoNextCountdown > 0 && nextEpisode != null && !inPip) {
            Surface(
                color = Color(0xEE131720),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier
                    .align(Alignment.BottomEnd)
                    .systemBarsPadding()
                    .padding(16.dp)
                    .border(1.dp, DeckGreen.copy(alpha = 0.6f), RoundedCornerShape(14.dp))
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Up Next in ${autoNextCountdown}s", color = DeckGreen, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    Text("${nextEpisode.epTag} · ${nextEpisode.title}", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = { onPlayNextEpisode(nextEpisode) },
                            colors = ButtonDefaults.buttonColors(containerColor = DeckGreen, contentColor = Color(0xFF041A0C))
                        ) {
                            Icon(Icons.Default.SkipNext, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Play Next", fontWeight = FontWeight.SemiBold)
                        }
                        OutlinedButton(onClick = {
                            autoNextCancelled = true
                            autoNextCountdown = -1
                        }) {
                            Text("Cancel", color = Color.White)
                        }
                    }
                }
            }
        }

        if (errorMessage != null) {
            Surface(
                color = Color(0xDD131720),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.align(Alignment.Center).padding(24.dp)
            ) {
                Column(modifier = Modifier.padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Playback Error", color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                    Spacer(Modifier.height(8.dp))
                    Text(errorMessage.orEmpty(), color = Color(0xFFB4C0D3), fontSize = 13.sp)
                    Spacer(Modifier.height(12.dp))
                    TextButton(onClick = {
                        errorMessage = null
                        exoPlayer.prepare()
                        exoPlayer.play()
                    }) { Text("Retry", color = DeckAccent) }
                }
            }
        }

        AnimatedVisibility(
            visible = controlsVisible && !inPip,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            if (screenLocked) {
                Box(modifier = Modifier.fillMaxSize().systemBarsPadding().padding(18.dp)) {
                    Surface(
                        color = Color(0xCC131720),
                        shape = RoundedCornerShape(24.dp),
                        modifier = Modifier.align(Alignment.CenterStart)
                    ) {
                        IconButton(onClick = { screenLocked = false; showOsd("Screen unlocked") }) {
                            Icon(Icons.Default.LockOpen, contentDescription = "Unlock", tint = DeckAccent)
                        }
                    }
                }
            } else {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .background(Brush.verticalGradient(listOf(Color(0xAA000000), Color.Transparent, Color(0xCC000000))))
                        .systemBarsPadding()
                ) {
                    // Top bar
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .align(Alignment.TopCenter)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                        }
                        Column(modifier = Modifier.weight(1f).padding(horizontal = 4.dp)) {
                            Text(title, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            if (subtitle.isNotBlank()) {
                                Text(subtitle, color = Color(0xFF94A3B8), fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        IconButton(onClick = { screenLocked = true; showOsd("Screen locked") }) {
                            Icon(Icons.Default.Lock, contentDescription = "Lock screen", tint = Color.White)
                        }
                        IconButton(onClick = {
                            aspectMode = when (aspectMode) {
                                "fit" -> "fill"
                                "fill" -> "stretch"
                                else -> "fit"
                            }
                            showOsd("Aspect: ${aspectMode.uppercase()}")
                        }) {
                            Icon(Icons.Default.AspectRatio, contentDescription = "Aspect ratio", tint = Color.White)
                        }
                        IconButton(onClick = onRotate) {
                            Icon(Icons.Default.ScreenRotation, contentDescription = "Rotate", tint = Color.White)
                        }
                        IconButton(onClick = onEnterPip) {
                            Icon(Icons.Default.PictureInPictureAlt, contentDescription = "PiP", tint = Color.White)
                        }
                    }

                    // Center controls
                    Row(
                        modifier = Modifier.align(Alignment.Center),
                        horizontalArrangement = Arrangement.spacedBy(26.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        IconButton(
                            onClick = { exoPlayer.seekTo((exoPlayer.currentPosition - 10_000L).coerceAtLeast(0L)); showOsd("↺ -10s") },
                            modifier = Modifier.size(52.dp).background(Color(0x66000000), CircleShape)
                        ) {
                            Icon(Icons.Default.Replay10, contentDescription = "Back 10s", tint = Color.White, modifier = Modifier.size(30.dp))
                        }
                        IconButton(
                            onClick = { if (exoPlayer.isPlaying) exoPlayer.pause() else exoPlayer.play() },
                            modifier = Modifier.size(68.dp).background(Color(0x88000000), CircleShape)
                        ) {
                            Icon(
                                if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                                contentDescription = if (isPlaying) "Pause" else "Play",
                                tint = Color.White,
                                modifier = Modifier.size(40.dp)
                            )
                        }
                        IconButton(
                            onClick = { exoPlayer.seekTo(exoPlayer.currentPosition + 10_000L); showOsd("↻ +10s") },
                            modifier = Modifier.size(52.dp).background(Color(0x66000000), CircleShape)
                        ) {
                            Icon(Icons.Default.Forward10, contentDescription = "Forward 10s", tint = Color.White, modifier = Modifier.size(30.dp))
                        }
                    }

                    // Bottom timeline + tools
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .align(Alignment.BottomCenter)
                            .padding(horizontal = 14.dp, vertical = 8.dp)
                    ) {
                        Slider(
                            value = sliderValue,
                            onValueChange = {
                                draggingSlider = true
                                sliderValue = it
                                if (durationMs > 0L) positionMs = (it * durationMs).toLong()
                            },
                            onValueChangeFinished = {
                                if (durationMs > 0L) exoPlayer.seekTo((sliderValue * durationMs).toLong())
                                draggingSlider = false
                            },
                            colors = SliderDefaults.colors(
                                thumbColor = DeckAccent,
                                activeTrackColor = DeckAccent,
                                inactiveTrackColor = Color(0x55FFFFFF)
                            )
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("${fmtClock(positionMs / 1000L)} / ${fmtClock(durationMs / 1000L)}", color = Color.White, fontSize = 11.sp)
                            Spacer(Modifier.weight(1f))
                            TextButton(onClick = { activeSheet = "speed" }) {
                                Icon(Icons.Default.Speed, contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(3.dp))
                                Text("${speed}x", color = Color.White, fontSize = 11.sp)
                            }
                            TextButton(onClick = { activeSheet = "sleep" }) {
                                Icon(Icons.Default.Nightlight, contentDescription = null, tint = if (sleepRemainingSec != -1) DeckAccent else Color.White, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(3.dp))
                                Text(
                                    when {
                                        sleepRemainingSec == -2 -> "End"
                                        sleepRemainingSec > 0 -> "${(sleepRemainingSec + 59) / 60}m"
                                        else -> "Sleep"
                                    },
                                    color = if (sleepRemainingSec != -1) DeckAccent else Color.White,
                                    fontSize = 11.sp
                                )
                            }
                            TextButton(onClick = { activeSheet = "audio" }) {
                                Icon(Icons.Default.Audiotrack, contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(3.dp))
                                Text("Audio", color = Color.White, fontSize = 11.sp)
                            }
                            TextButton(onClick = { activeSheet = "subs" }) {
                                Icon(Icons.Default.Subtitles, contentDescription = null, tint = Color.White, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(3.dp))
                                Text("Subs", color = Color.White, fontSize = 11.sp)
                            }
                            if (nextEpisode != null) {
                                IconButton(onClick = { onPlayNextEpisode(nextEpisode) }) {
                                    Icon(Icons.Default.SkipNext, contentDescription = "Next episode", tint = DeckGreen)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (activeSheet != null) {
        ModalBottomSheet(
            onDismissRequest = { activeSheet = null },
            containerColor = Color(0xFF131720),
            contentColor = Color.White
        ) {
            when (activeSheet) {
                "speed" -> {
                    val speeds = listOf(0.5f, 0.75f, 1.0f, 1.25f, 1.5f, 1.75f, 2.0f, 2.5f)
                    Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        Text("Playback Speed", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Spacer(Modifier.height(8.dp))
                        speeds.forEach { sp ->
                            TextButton(
                                onClick = {
                                    speed = sp
                                    exoPlayer.playbackParameters = PlaybackParameters(sp)
                                    activeSheet = null
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(if (sp == speed) "✓  ${sp}x" else "${sp}x", color = if (sp == speed) DeckAccent else Color.White, modifier = Modifier.fillMaxWidth())
                            }
                        }
                        Spacer(Modifier.height(14.dp))
                    }
                }
                "sleep" -> {
                    val options = listOf(-1 to "Off", 15 * 60 to "15 minutes", 30 * 60 to "30 minutes", 45 * 60 to "45 minutes", 60 * 60 to "60 minutes", -2 to "End of episode")
                    Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        Text("Sleep Timer", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Spacer(Modifier.height(8.dp))
                        options.forEach { (sec, label) ->
                            val selected = (sec == -1 && sleepRemainingSec == -1) || (sec == -2 && sleepRemainingSec == -2) || (sec > 0 && sleepRemainingSec in 1..sec)
                            TextButton(
                                onClick = {
                                    sleepRemainingSec = sec
                                    showOsd(if (sec == -1) "Sleep timer off" else "Sleep timer: $label")
                                    activeSheet = null
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(if (selected) "✓  $label" else label, color = if (selected) DeckAccent else Color.White, modifier = Modifier.fillMaxWidth())
                            }
                        }
                        Spacer(Modifier.height(14.dp))
                    }
                }
                "subs" -> {
                    val options = remember(exoPlayer.currentTracks) { buildTrackOptions(exoPlayer.currentTracks, C.TRACK_TYPE_TEXT) }
                    Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        Text("Subtitles & Styling", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Spacer(Modifier.height(10.dp))
                        // Subtitle Delay row (matching Desktop Deck)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Delay:", fontSize = 12.sp, color = DeckTextMuted)
                            TextButton(onClick = { subDelayMs -= 500L; onSubDelayChanged(subDelayMs) }) { Text("-0.5s", fontSize = 12.sp, color = DeckAccent) }
                            TextButton(onClick = { subDelayMs -= 100L; onSubDelayChanged(subDelayMs) }) { Text("-0.1s", fontSize = 12.sp, color = DeckAccent) }
                            Text("%+.1fs".format(subDelayMs / 1000.0), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = DeckText)
                            TextButton(onClick = { subDelayMs += 100L; onSubDelayChanged(subDelayMs) }) { Text("+0.1s", fontSize = 12.sp, color = DeckAccent) }
                            TextButton(onClick = { subDelayMs += 500L; onSubDelayChanged(subDelayMs) }) { Text("+0.5s", fontSize = 12.sp, color = DeckAccent) }
                            TextButton(onClick = { subDelayMs = 0L; onSubDelayChanged(0L) }) { Text("Reset", fontSize = 11.sp, color = DeckTextMuted) }
                        }
                        // Subtitle Font Size row
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Size:", fontSize = 12.sp, color = DeckTextMuted)
                            listOf(0.8f to "S", 1.0f to "M", 1.25f to "L", 1.5f to "XL").forEach { (sc, lbl) ->
                                TextButton(onClick = { subFontScale = sc; onSubFontScaleChanged(sc) }) {
                                    Text(lbl, color = if (kotlin.math.abs(subFontScale - sc) < 0.05f) DeckAccent else Color.White, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        TrackPickerList(
                            includeOff = true,
                            options = options,
                            onDisable = {
                                exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
                                    .buildUpon()
                                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                                    .build()
                                activeSheet = null
                            },
                            onSelect = { opt ->
                                opt.group?.let { grp ->
                                    exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
                                        .buildUpon()
                                        .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                                        .setOverrideForType(TrackSelectionOverride(grp.mediaTrackGroup, opt.trackIndex))
                                        .build()
                                }
                                activeSheet = null
                            }
                        )
                    }
                }
                "audio" -> {
                    val options = remember(exoPlayer.currentTracks) { buildTrackOptions(exoPlayer.currentTracks, C.TRACK_TYPE_AUDIO) }
                    Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
                        Text("Audio, Dialogue Boost & Markers", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Spacer(Modifier.height(10.dp))
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Dialogue Boost:", fontSize = 12.sp, color = DeckTextMuted)
                            listOf(0 to "Off", 600 to "+6 dB", 1200 to "+12 dB").forEach { (mb, lbl) ->
                                TextButton(onClick = {
                                    dialogueBoostDb = mb
                                    onDialogueBoostChanged(mb)
                                    showOsd("Dialogue Boost: $lbl")
                                }) {
                                    Text(lbl, color = if (dialogueBoostDb == mb) DeckAccent else Color.White, fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                                }
                            }
                        }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(onClick = {
                                val sec = (exoPlayer.currentPosition / 1000L).coerceAtLeast(0L)
                                onSaveMoment(sec)
                                showOsd("Saved Moment at ${fmtClock(sec)}")
                                activeSheet = null
                            }) {
                                Icon(Icons.Default.Flag, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(15.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Save Moment", color = DeckAccent, fontSize = 12.sp)
                            }
                            if (isTvEpisode && showName.isNotBlank()) {
                                TextButton(onClick = {
                                    val sec = (exoPlayer.currentPosition / 1000L).toInt().coerceIn(15, 300)
                                    onSaveIntroMarker(sec)
                                    showOsd("Intro marker: ${sec}s")
                                    activeSheet = null
                                }) {
                                    Text("Set Intro End (${(exoPlayer.currentPosition / 1000L)}s)", color = DeckGreen, fontSize = 12.sp)
                                }
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        TrackPickerList(
                            includeOff = false,
                            options = options,
                            onDisable = {},
                            onSelect = { opt ->
                                opt.group?.let { grp ->
                                    exoPlayer.trackSelectionParameters = exoPlayer.trackSelectionParameters
                                        .buildUpon()
                                        .setOverrideForType(TrackSelectionOverride(grp.mediaTrackGroup, opt.trackIndex))
                                        .build()
                                }
                                activeSheet = null
                            }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TrackPickerList(
    includeOff: Boolean,
    options: List<TrackOption>,
    onDisable: () -> Unit,
    onSelect: (TrackOption) -> Unit
) {
    LazyColumn(modifier = Modifier.height(220.dp)) {
        if (includeOff) {
            item(key = "off") {
                val anySelected = options.any { it.selected }
                TextButton(onClick = onDisable, modifier = Modifier.fillMaxWidth()) {
                    Text(if (!anySelected) "✓  Off" else "Off", color = if (!anySelected) DeckAccent else Color.White, modifier = Modifier.fillMaxWidth())
                }
            }
        }
        if (options.isEmpty()) {
            item(key = "empty") {
                Text("No tracks found in this video.", color = Color(0xFF94A3B8), fontSize = 13.sp, modifier = Modifier.padding(12.dp))
            }
        }
        items(options, key = { "${it.label}-${it.trackIndex}" }) { opt ->
            TextButton(onClick = { onSelect(opt) }, modifier = Modifier.fillMaxWidth()) {
                Text(if (opt.selected) "✓  ${opt.label}" else opt.label, color = if (opt.selected) DeckAccent else Color.White, modifier = Modifier.fillMaxWidth())
            }
        }
    }
    Spacer(Modifier.height(14.dp))
}

private fun buildTrackOptions(tracks: Tracks, trackType: Int): List<TrackOption> {
    val out = mutableListOf<TrackOption>()
    var idxCounter = 1
    for (group in tracks.groups) {
        if (group.type != trackType) continue
        for (i in 0 until group.length) {
            if (!group.isTrackSupported(i)) continue
            val fmt = group.getTrackFormat(i)
            val lang = fmt.language?.uppercase().orEmpty()
            val lbl = fmt.label.orEmpty()
            val name = listOf(lbl, lang).filter { it.isNotBlank() }.distinct().joinToString(" · ")
                .ifBlank { if (trackType == C.TRACK_TYPE_TEXT) "Subtitle $idxCounter" else "Audio $idxCounter" }
            out.add(TrackOption(label = name, selected = group.isTrackSelected(i), group = group, trackIndex = i))
            idxCounter++
        }
    }
    return out
}

private fun fmtClock(sec: Long): String {
    val s = sec.coerceAtLeast(0L)
    val h = s / 3600L
    val m = (s % 3600L) / 60L
    val r = s % 60L
    return if (h > 0L) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
}
