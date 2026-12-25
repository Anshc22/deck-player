package app.deck.player.player

import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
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
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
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
import androidx.compose.material.icons.filled.Audiotrack
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.ScreenRotation
import androidx.compose.material.icons.filled.Speed
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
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
import app.deck.player.data.TvEpisodeItem
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckTheme
import kotlinx.coroutines.delay
import java.io.File

/**
 * Hardware-accelerated native Media3 ExoPlayer + Jellyfin FFmpeg audio decoder (AC3/EAC3/DTS/TrueHD MKV).
 * Streams directly from Deck PCs with X-Deck-Token/X-Deck-Account headers OR plays local offline files,
 * loads embedded + sidecar subtitles, supports PiP, playback speed, audio/subtitle switching, and syncs resume progress.
 */
class VideoPlayerActivity : ComponentActivity() {
    private var player: ExoPlayer? = null
    private var originUrl: String = ""
    private var mediaTitle: String = ""
    private var inPipMode by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemBars()

        val app = application as DeckApp
        val mediaUri = intent.getStringExtra(EXTRA_MEDIA_URI).orEmpty()
        originUrl = intent.getStringExtra(EXTRA_ORIGIN_URL).orEmpty().ifBlank { mediaUri }
        mediaTitle = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { "Video" }
        val subtitleLabel = intent.getStringExtra(EXTRA_SUBTITLE).orEmpty()
        val token = intent.getStringExtra(EXTRA_TOKEN).orEmpty()
        val accountTag = intent.getStringExtra(EXTRA_ACCOUNT_TAG).orEmpty()
        val startPosSec = intent.getLongExtra(EXTRA_RESUME_SEC, 0L)
        val subUrls = intent.getStringArrayListExtra(EXTRA_SUB_URLS).orEmpty()
        val subNames = intent.getStringArrayListExtra(EXTRA_SUB_NAMES).orEmpty()

        if (mediaUri.isBlank()) {
            finish()
            return
        }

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
        if (startPosSec > 5L) {
            exo.seekTo(startPosSec * 1000L)
        }
        exo.prepare()
        exo.playWhenReady = true
        player = exo

        setContent {
            DeckTheme {
                PlayerScreen(
                    exoPlayer = exo,
                    title = mediaTitle,
                    subtitle = subtitleLabel,
                    inPip = inPipMode,
                    onBack = { finish() },
                    onEnterPip = { enterPipCompat() },
                    onRotate = { toggleOrientation() },
                    onSaveProgress = { pos, dur ->
                        app.repository.recordPlaybackProgress(originUrl, pos, dur, mediaTitle)
                    }
                )
            }
        }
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
        if (player?.isPlaying == true) {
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
        if (!isInPictureInPictureMode) {
            player?.pause()
        }
    }

    override fun onStop() {
        super.onStop()
        saveCurrentProgress()
        player?.pause()
    }

    override fun onDestroy() {
        saveCurrentProgress()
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

        fun launchEpisode(context: Context, ep: TvEpisodeItem, preferLocal: Boolean = true) {
            val useLocal = preferLocal && !ep.localPath.isNullOrBlank() && File(ep.localPath).exists()
            val uri = if (useLocal) Uri.fromFile(File(ep.localPath!!)).toString() else ep.streamUrl.orEmpty()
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
            resumeSec: Long = 0L
        ) {
            val i = Intent(context, VideoPlayerActivity::class.java).apply {
                putExtra(EXTRA_MEDIA_URI, mediaUri)
                putExtra(EXTRA_ORIGIN_URL, originUrl)
                putExtra(EXTRA_TITLE, title)
                putExtra(EXTRA_SUBTITLE, subtitle)
                putExtra(EXTRA_TOKEN, token)
                putExtra(EXTRA_ACCOUNT_TAG, accountTag)
                putExtra(EXTRA_RESUME_SEC, resumeSec)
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
    onBack: () -> Unit,
    onEnterPip: () -> Unit,
    onRotate: () -> Unit,
    onSaveProgress: (posSec: Long, durSec: Long) -> Unit
) {
    var controlsVisible by remember { mutableStateOf(true) }
    var isPlaying by remember { mutableStateOf(exoPlayer.isPlaying) }
    var isBuffering by remember { mutableStateOf(true) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var positionMs by remember { mutableLongStateOf(0L) }
    var durationMs by remember { mutableLongStateOf(0L) }
    var draggingSlider by remember { mutableStateOf(false) }
    var sliderValue by remember { mutableFloatStateOf(0f) }
    var speed by remember { mutableFloatStateOf(1f) }
    var activeSheet by remember { mutableStateOf<String?>(null) } // "speed" | "subs" | "audio"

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
            if (ticks % 20 == 0 && exoPlayer.isPlaying && positionMs > 3000L) {
                onSaveProgress(positionMs / 1000L, durationMs / 1000L)
            }
            delay(500L)
        }
    }

    LaunchedEffect(controlsVisible, isPlaying, activeSheet) {
        if (controlsVisible && isPlaying && activeSheet == null) {
            delay(3500L)
            controlsVisible = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null
            ) { controlsVisible = !controlsVisible }
    ) {
        AndroidView(
            modifier = Modifier.fillMaxSize(),
            factory = { ctx ->
                PlayerView(ctx).apply {
                    player = exoPlayer
                    useController = false
                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                    layoutParams = ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                }
            }
        )

        if (isBuffering && errorMessage == null) {
            CircularProgressIndicator(
                color = DeckAccent,
                modifier = Modifier.align(Alignment.Center)
            )
        }

        if (errorMessage != null) {
            Surface(
                color = Color(0xDD131720),
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier
                    .align(Alignment.Center)
                    .padding(24.dp)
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
                    }) {
                        Text("Retry", color = DeckAccent)
                    }
                }
            }
        }

        AnimatedVisibility(
            visible = controlsVisible && !inPip,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize()
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(Color(0xAA000000), Color.Transparent, Color(0xCC000000))
                        )
                    )
                    .systemBarsPadding()
            ) {
                // Top bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.TopCenter)
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                    }
                    Column(modifier = Modifier.weight(1f).padding(horizontal = 6.dp)) {
                        Text(title, color = Color.White, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        if (subtitle.isNotBlank()) {
                            Text(subtitle, color = Color(0xFF94A3B8), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    IconButton(onClick = onRotate) {
                        Icon(Icons.Default.ScreenRotation, contentDescription = "Rotate", tint = Color.White)
                    }
                    IconButton(onClick = onEnterPip) {
                        Icon(Icons.Default.PictureInPictureAlt, contentDescription = "PiP", tint = Color.White)
                    }
                }

                // Center playback controls
                Row(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalArrangement = Arrangement.spacedBy(28.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = { exoPlayer.seekTo((exoPlayer.currentPosition - 10_000L).coerceAtLeast(0L)) },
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
                        onClick = { exoPlayer.seekTo(exoPlayer.currentPosition + 10_000L) },
                        modifier = Modifier.size(52.dp).background(Color(0x66000000), CircleShape)
                    ) {
                        Icon(Icons.Default.Forward10, contentDescription = "Forward 10s", tint = Color.White, modifier = Modifier.size(30.dp))
                    }
                }

                // Bottom timeline + track tools
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.BottomCenter)
                        .padding(horizontal = 16.dp, vertical = 10.dp)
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
                        Text(
                            "${fmtClock(positionMs / 1000L)} / ${fmtClock(durationMs / 1000L)}",
                            color = Color.White,
                            fontSize = 12.sp
                        )
                        Spacer(Modifier.weight(1f))
                        TextButton(onClick = { activeSheet = "speed" }) {
                            Icon(Icons.Default.Speed, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("${speed}x", color = Color.White, fontSize = 12.sp)
                        }
                        TextButton(onClick = { activeSheet = "audio" }) {
                            Icon(Icons.Default.Audiotrack, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Audio", color = Color.White, fontSize = 12.sp)
                        }
                        TextButton(onClick = { activeSheet = "subs" }) {
                            Icon(Icons.Default.Subtitles, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Subs", color = Color.White, fontSize = 12.sp)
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
                        Spacer(Modifier.height(10.dp))
                        speeds.forEach { sp ->
                            TextButton(
                                onClick = {
                                    speed = sp
                                    exoPlayer.playbackParameters = PlaybackParameters(sp)
                                    activeSheet = null
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = if (sp == speed) "✓  ${sp}x" else "${sp}x",
                                    color = if (sp == speed) DeckAccent else Color.White,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                        Spacer(Modifier.height(16.dp))
                    }
                }
                "subs" -> {
                    val options = remember(exoPlayer.currentTracks) { buildTrackOptions(exoPlayer.currentTracks, C.TRACK_TYPE_TEXT) }
                    TrackPickerSheet(
                        title = "Subtitles",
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
                "audio" -> {
                    val options = remember(exoPlayer.currentTracks) { buildTrackOptions(exoPlayer.currentTracks, C.TRACK_TYPE_AUDIO) }
                    TrackPickerSheet(
                        title = "Audio Track",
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

@Composable
private fun TrackPickerSheet(
    title: String,
    includeOff: Boolean,
    options: List<TrackOption>,
    onDisable: () -> Unit,
    onSelect: (TrackOption) -> Unit
) {
    Column(modifier = Modifier.padding(horizontal = 20.dp, vertical = 8.dp)) {
        Text(title, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        Spacer(Modifier.height(8.dp))
        LazyColumn(modifier = Modifier.height(260.dp)) {
            if (includeOff) {
                item(key = "off") {
                    val anySelected = options.any { it.selected }
                    TextButton(onClick = onDisable, modifier = Modifier.fillMaxWidth()) {
                        Text(
                            if (!anySelected) "✓  Off" else "Off",
                            color = if (!anySelected) DeckAccent else Color.White,
                            modifier = Modifier.fillMaxWidth()
                        )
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
                    Text(
                        if (opt.selected) "✓  ${opt.label}" else opt.label,
                        color = if (opt.selected) DeckAccent else Color.White,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            }
        }
        Spacer(Modifier.height(16.dp))
    }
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
