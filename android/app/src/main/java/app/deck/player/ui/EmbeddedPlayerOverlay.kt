package app.deck.player.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.FullscreenExit
import androidx.compose.material.icons.filled.Headphones
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.OpenInFull
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.ThumbDown
import androidx.compose.material.icons.filled.ThumbUp
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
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
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.EmbeddedSession
import app.deck.player.data.PlatformMetaClient
import app.deck.player.data.VideoDetails
import app.deck.player.player.VideoPlayerActivity
import app.deck.player.player.WebMediaActivity
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckTally
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import kotlin.math.roundToInt

private const val EMBED_UA =
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"

/**
 * In-app persistent Deck Studio Embedded Player supporting seamless transitions between:
 *   - `expanded`: full in-app player with RYD ratings, Chapters, Transcript, Moments, Twitch/Kick/YT Live Chat, Up Next
 *   - `floating`: draggable 208x117 dp floating mini-player popup so the user can operate every tab freely while watching
 *   - `audio`: hidden 1x1 dp host keeping background audio alive while browsing the full screen
 *
 * Uses ONE single persistent WebView instance across all 3 modes so minimizing/expanding NEVER reloads or interrupts playback.
 */
@SuppressLint("SetJavaScriptEnabled")
@Composable
fun EmbeddedPlayerOverlay(
    session: EmbeddedSession,
    state: DeckUiState,
    repository: DeckRepository,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val activeUrl = session.url
    val plat = session.platform
    val ytId = remember(activeUrl) { PlatformMetaClient.extractYouTubeVideoId(activeUrl) }
    val twLogin = remember(activeUrl) { PlatformMetaClient.extractTwitchLogin(activeUrl) }
    val twVod = remember(activeUrl) { PlatformMetaClient.extractTwitchVodId(activeUrl) }
    val kickSlug = remember(activeUrl) { PlatformMetaClient.extractKickSlug(activeUrl) }

    var details by remember(activeUrl) { mutableStateOf(VideoDetails()) }
    var currentTimeSec by remember(activeUrl) { mutableLongStateOf(session.startSec) }
    var playbackRate by remember { mutableFloatStateOf(state.prefs.speedYoutube.coerceIn(0.5f, 2.0f)) }
    var loopASec by remember(activeUrl) { mutableStateOf<Long?>(null) }
    var loopBSec by remember(activeUrl) { mutableStateOf<Long?>(null) }
    var transcriptQuery by remember(activeUrl) { mutableStateOf("") }
    var showMomentDialog by remember { mutableStateOf(false) }

    var floatOffsetX by remember { mutableFloatStateOf(0f) }
    var floatOffsetY by remember { mutableFloatStateOf(0f) }
    var fullscreenView by remember { mutableStateOf<View?>(null) }
    var customViewCallback by remember { mutableStateOf<WebChromeClient.CustomViewCallback?>(null) }
    var manualFullscreen by remember { mutableStateOf(false) }

    val playerWebView = remember {
        WebView(context).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(android.graphics.Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            settings.userAgentString = EMBED_UA
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val u = request?.url?.toString().orEmpty()
                    // Keep YouTube embed clean: block accidental clicks to YouTube watch/home/app intents
                    if (u.startsWith("intent://") || u.startsWith("vnd.youtube:")) return true
                    return false
                }

                override fun onPageFinished(view: WebView?, loadedUrl: String?) {
                    super.onPageFinished(view, loadedUrl)
                    val u = loadedUrl.orEmpty()
                    if (u.contains("youtube.com/watch") || u.contains("m.youtube.com/watch")) {
                        view?.evaluateJavascript(YT_MOBILE_CLEAN_VIDEO_JS, null)
                        view?.postDelayed({ view.evaluateJavascript(YT_MOBILE_CLEAN_VIDEO_JS, null) }, 500L)
                        view?.postDelayed({ view.evaluateJavascript(YT_MOBILE_CLEAN_VIDEO_JS, null) }, 1400L)
                    }
                }

                override fun doUpdateVisitedHistory(view: WebView?, url: String?, isReload: Boolean) {
                    super.doUpdateVisitedHistory(view, url, isReload)
                    val u = url.orEmpty()
                    if (u.contains("youtube.com/watch") || u.contains("m.youtube.com/watch")) {
                        view?.evaluateJavascript(YT_MOBILE_CLEAN_VIDEO_JS, null)
                    }
                }
            }
            webChromeClient = object : WebChromeClient() {
                override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                    fullscreenView = view
                    customViewCallback = callback
                    (context as? Activity)?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                }

                override fun onHideCustomView() {
                    customViewCallback?.onCustomViewHidden()
                    customViewCallback = null
                    fullscreenView = null
                    manualFullscreen = false
                    (context as? Activity)?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                }
            }
        }
    }

    DisposableEffect(Unit) {
        onDispose {
            runCatching { customViewCallback?.onCustomViewHidden() }
            runCatching { (context as? Activity)?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED }
            runCatching { playerWebView.destroy() }
        }
    }

    // Attach JS bridge for progress sync, A-B loop, & automatic fallback for embed-disabled videos
    LaunchedEffect(activeUrl) {
        playerWebView.removeJavascriptInterface("DeckBridge")
        playerWebView.addJavascriptInterface(
            object {
                @JavascriptInterface
                fun onProgress(posSec: Double, durSec: Double) {
                    val pos = posSec.toLong().coerceAtLeast(0L)
                    val dur = durSec.toLong().coerceAtLeast(0L)
                    currentTimeSec = pos
                    val a = loopASec
                    val b = loopBSec
                    if (a != null && b != null && b > a && pos >= b) {
                        playerWebView.post {
                            playerWebView.evaluateJavascript("window.deckSeek && window.deckSeek($a);", null)
                        }
                    }
                    if (pos >= 10L && dur >= 30L) {
                        repository.recordPlaybackProgress(activeUrl, pos, dur, details.title.ifBlank { session.title })
                    }
                }

                @JavascriptInterface
                fun onEmbedError(code: Int) {
                    if (ytId != null && (code == 101 || code == 150 || code == 153 || code == 5)) {
                        val fallbackUrl = "https://m.youtube.com/watch?v=$ytId" +
                            if (session.startSec > 0L) "&t=${session.startSec}s" else ""
                        playerWebView.post { playerWebView.loadUrl(fallbackUrl) }
                    }
                }
            },
            "DeckBridge"
        )
        loadEmbedHtml(playerWebView, activeUrl, ytId, twLogin, twVod, kickSlug, session.startSec)

        if (ytId != null) {
            details = repository.fetchYouTubeVideoDetails(ytId)
        } else if (plat == "kick") {
            val hls = repository.resolveKickPlaybackUrl(activeUrl)
            if (!hls.isNullOrBlank()) {
                repository.closeEmbeddedPlayer()
                VideoPlayerActivity.launchDirect(
                    context = context,
                    mediaUri = hls,
                    originUrl = activeUrl,
                    title = session.title,
                    subtitle = "Kick · Native HLS"
                )
            }
        }
    }

    // Back button exits fullscreen first, or minimizes expanded player to floating popup
    BackHandler(enabled = fullscreenView != null || manualFullscreen || session.mode == "expanded") {
        when {
            fullscreenView != null -> {
                customViewCallback?.onCustomViewHidden()
                customViewCallback = null
                fullscreenView = null
                manualFullscreen = false
                (context as? Activity)?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
            manualFullscreen -> {
                manualFullscreen = false
                (context as? Activity)?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
            else -> repository.setEmbeddedPlayerMode("floating")
        }
    }

    val hasChat = (plat == "twitch" && twLogin != null && twVod == null) ||
        (plat == "kick" && kickSlug != null) ||
        (plat == "youtube" && details.isLive && ytId != null)
    var bottomTab by remember(activeUrl) {
        mutableIntStateOf(if (plat == "twitch" && twVod == null) 1 else 0)
    }
    val itemMoments = remember(state.moments, activeUrl) {
        state.moments.filter { it.url.equals(activeUrl, ignoreCase = true) }
    }

    val isExpanded = session.mode == "expanded"
    val isFloating = session.mode == "floating"
    val isAudio = session.mode == "audio"
    val isLandscape = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    val isFullPlayer = isExpanded && (isLandscape || manualFullscreen)
    val isImmersiveFull = fullscreenView != null || isFullPlayer

    // Hide all system bars & keep screen awake during fullscreen / landscape playback
    DisposableEffect(isImmersiveFull, isExpanded) {
        val act = context as? Activity
        if (act != null) {
            runCatching {
                if (isExpanded || isImmersiveFull) {
                    act.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                }
                val ctrl = WindowCompat.getInsetsController(act.window, act.window.decorView)
                ctrl.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                if (isImmersiveFull) {
                    ctrl.hide(WindowInsetsCompat.Type.systemBars())
                } else {
                    ctrl.hide(WindowInsetsCompat.Type.statusBars())
                }
            }
        }
        onDispose {
            if (act != null && !isExpanded && !isImmersiveFull) {
                runCatching { act.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
            }
        }
    }

    Box(modifier = modifier.fillMaxSize()) {
        // Expanded chrome background & bottom panel (hidden in landscape / manual fullscreen so video fills 100% of screen)
        if (isExpanded && !isFullPlayer) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .background(DeckBg)
                    .pointerInput(Unit) {}
                    .statusBarsPadding()
            ) {
                // Top bar
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(DeckSurface)
                        .padding(horizontal = 4.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = { repository.setEmbeddedPlayerMode("floating") }) {
                        Icon(Icons.Default.KeyboardArrowDown, contentDescription = "Minimize to popup", tint = DeckText)
                    }
                    PlatformIcon(platform = plat, size = 16.dp, modifier = Modifier.padding(end = 6.dp))
                    Text(
                        text = details.title.ifBlank { session.title },
                        color = DeckText,
                        fontWeight = FontWeight.Medium,
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = { repository.setEmbeddedPlayerMode("audio") }) {
                        Icon(Icons.Default.Headphones, contentDescription = "Audio only", tint = DeckAccent)
                    }
                    IconButton(onClick = { showMomentDialog = true }) {
                        Icon(Icons.Default.Flag, contentDescription = "Save Moment", tint = DeckText)
                    }
                    IconButton(onClick = { repository.addOnlineItemToLibrary(activeUrl, details.title.ifBlank { session.title }) }) {
                        Icon(Icons.Default.BookmarkAdd, contentDescription = "Save to Library", tint = DeckText)
                    }
                    IconButton(onClick = {
                        manualFullscreen = true
                        (context as? Activity)?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                    }) {
                        Icon(Icons.Default.Fullscreen, contentDescription = "Fullscreen", tint = DeckText)
                    }
                    IconButton(onClick = { repository.closeEmbeddedPlayer() }) {
                        Icon(Icons.Default.Close, contentDescription = "Close player", tint = DeckTextMuted)
                    }
                }

                // Spacer reserving exact 16:9 slot for the persistent WebView overlaid right below
                Spacer(modifier = Modifier.fillMaxWidth().aspectRatio(16f / 9f))

                // Bottom panel (Channel + RYD + Tabs: Chapters / Live Chat / Transcript / Moments / Up Next)
                val chanName = details.channelName
                    .ifBlank { repository.platformMetaClient.getCachedChannelName(activeUrl).orEmpty() }
                    .ifBlank { twLogin ?: kickSlug ?: plat.replaceFirstChar { it.uppercase() } }
                val chanAvatar = details.avatarUrl
                    ?: repository.platformMetaClient.getCachedAvatar(activeUrl)

                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f)
                        .background(DeckBg)
                ) {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(DeckSurface)
                            .padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            ChannelPlatformAvatar(
                                channelName = chanName,
                                platform = plat,
                                avatarUrl = chanAvatar,
                                size = 36.dp,
                                isLive = details.isLive || (plat == "twitch" && twVod == null),
                                ringColor = DeckSurface
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(details.title.ifBlank { session.title }, color = DeckText, fontWeight = FontWeight.SemiBold, fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                Text(
                                    chanName + if (details.isLive) " · LIVE" else "",
                                    color = if (details.isLive) DeckTally else DeckTextMuted,
                                    fontSize = 12.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                            IconButton(onClick = { repository.addToQueue(activeUrl, details.title.ifBlank { session.title }) }, modifier = Modifier.size(34.dp)) {
                                Icon(Icons.AutoMirrored.Filled.PlaylistAdd, contentDescription = "Queue", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                            }
                            IconButton(onClick = { repository.toggleFavorite(activeUrl, chanName) }, modifier = Modifier.size(34.dp)) {
                                Icon(Icons.Default.Star, contentDescription = "Favorite", tint = DeckAccent, modifier = Modifier.size(18.dp))
                            }
                        }

                        val ryd = details.ratings
                        if (ryd != null && (ryd.likes > 0L || ryd.dislikes > 0L)) {
                            val total = (ryd.likes + ryd.dislikes).coerceAtLeast(1L)
                            val pct = (ryd.likes.toFloat() / total.toFloat()).coerceIn(0f, 1f)
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Icon(Icons.Default.ThumbUp, contentDescription = null, tint = DeckGreen, modifier = Modifier.size(13.dp))
                                        Text(compactCount(ryd.likes), fontSize = 11.sp, color = DeckText)
                                    }
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Icon(Icons.Default.ThumbDown, contentDescription = null, tint = DeckTally, modifier = Modifier.size(13.dp))
                                        Text(compactCount(ryd.dislikes), fontSize = 11.sp, color = DeckTextMuted)
                                    }
                                    Text("${(pct * 100).toInt()}% positive", fontSize = 11.sp, color = DeckGreen, fontWeight = FontWeight.Medium)
                                }
                                LinearProgressIndicator(
                                    progress = { pct },
                                    color = DeckGreen,
                                    trackColor = DeckTally.copy(alpha = 0.55f),
                                    modifier = Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(2.dp))
                                )
                            }
                        }
                    }

                    // Tabs + Speed + A-B Loop
                    LazyRow(
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        item(key = "t_info") {
                            FilterChip(
                                selected = bottomTab == 0,
                                onClick = { bottomTab = 0 },
                                label = { Text(if (details.chapters.isNotEmpty()) "Chapters (${details.chapters.size})" else "Info", fontSize = 12.sp) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                            )
                        }
                        if (hasChat) {
                            item(key = "t_chat") {
                                FilterChip(
                                    selected = bottomTab == 1,
                                    onClick = { bottomTab = 1 },
                                    label = { Text("Live Chat", fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                )
                            }
                        }
                        if (details.transcript.isNotEmpty()) {
                            item(key = "t_tr") {
                                FilterChip(
                                    selected = bottomTab == 2,
                                    onClick = { bottomTab = 2 },
                                    label = { Text("Transcript", fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                )
                            }
                        }
                        item(key = "t_mom") {
                            FilterChip(
                                selected = bottomTab == 3,
                                onClick = { bottomTab = 3 },
                                label = { Text("Moments (${itemMoments.size})", fontSize = 12.sp) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                            )
                        }
                        item(key = "t_up") {
                            val upCount = (state.queue + state.library).distinctBy { it.url.lowercase() }.size
                            FilterChip(
                                selected = bottomTab == 4,
                                onClick = { bottomTab = 4 },
                                label = { Text("Up Next ($upCount)", fontSize = 12.sp) },
                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                            )
                        }
                        if (ytId != null) {
                            item(key = "t_ab") {
                                val lbl = when {
                                    loopASec == null -> "A-B Loop"
                                    loopBSec == null -> "A=${formatShortTime(loopASec!!)} → B?"
                                    else -> "${formatShortTime(loopASec!!)}–${formatShortTime(loopBSec!!)}"
                                }
                                FilterChip(
                                    selected = loopASec != null,
                                    onClick = {
                                        when {
                                            loopASec == null -> loopASec = currentTimeSec
                                            loopBSec == null -> if (currentTimeSec > loopASec!!) loopBSec = currentTimeSec else loopASec = null
                                            else -> { loopASec = null; loopBSec = null }
                                        }
                                    },
                                    label = { Text(lbl, fontSize = 11.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckGreen.copy(alpha = 0.2f), selectedLabelColor = DeckGreen)
                                )
                            }
                            items(listOf(1.0f, 1.25f, 1.5f, 2.0f), key = { "sp-$it" }) { spd ->
                                FilterChip(
                                    selected = playbackRate == spd,
                                    onClick = {
                                        playbackRate = spd
                                        playerWebView.evaluateJavascript("window.deckSetRate && window.deckSetRate($spd);", null)
                                    },
                                    label = { Text("${if (spd == 1f) "1" else spd}x", fontSize = 11.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckSurfaceHigh, selectedLabelColor = DeckAccent)
                                )
                            }
                        }
                    }

                    when (bottomTab) {
                        0 -> {
                            LazyColumn(
                                modifier = Modifier.fillMaxSize(),
                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                if (details.chapters.isNotEmpty()) {
                                    item(key = "ch_h") { Text("Chapters", fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = DeckAccent) }
                                    items(details.chapters, key = { "c-${it.startSec}" }) { ch ->
                                        Surface(
                                            shape = RoundedCornerShape(10.dp),
                                            color = DeckSurface,
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .border(1.dp, DeckBorder, RoundedCornerShape(10.dp))
                                                .clickable {
                                                    playerWebView.evaluateJavascript("window.deckSeek && window.deckSeek(${ch.startSec});", null)
                                                }
                                        ) {
                                            Row(modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                                Text(formatShortTime(ch.startSec), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = DeckAccent)
                                                Text(ch.title, fontSize = 13.sp, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                            }
                                        }
                                    }
                                }
                                if (details.description.isNotBlank()) {
                                    item(key = "desc") {
                                        Surface(
                                            shape = RoundedCornerShape(12.dp),
                                            color = DeckSurface,
                                            modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                        ) {
                                            Text(details.description.take(2500), fontSize = 12.sp, color = DeckTextMuted, lineHeight = 18.sp, modifier = Modifier.padding(14.dp))
                                        }
                                    }
                                } else if (details.chapters.isEmpty()) {
                                    item(key = "tip") {
                                        Surface(
                                            shape = RoundedCornerShape(12.dp),
                                            color = DeckSurface,
                                            modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                        ) {
                                            Text(
                                                "Tap ⌄ (or Back) to pop out into a draggable mini-player, or tap 🎧 to play audio in the background while browsing Deck.",
                                                fontSize = 12.sp,
                                                color = DeckTextMuted,
                                                modifier = Modifier.padding(14.dp)
                                            )
                                        }
                                    }
                                }
                            }
                        }
                        1 -> {
                            val chatSpec: Pair<String, String>? = when {
                                plat == "twitch" && twLogin != null -> Pair(
                                    "https://localhost",
                                    """<!DOCTYPE html><html><body style="margin:0;padding:0;background:#12151A;overflow:hidden;"><iframe src="https://www.twitch.tv/embed/$twLogin/chat?parent=localhost&darkpopout" style="border:0;width:100vw;height:100vh;" allow="clipboard-write"></iframe></body></html>"""
                                )
                                plat == "kick" && kickSlug != null -> Pair(
                                    "https://kick.com",
                                    """<!DOCTYPE html><html><body style="margin:0;padding:0;background:#12151A;overflow:hidden;"><iframe src="https://kick.com/popout/$kickSlug/chat" style="border:0;width:100vw;height:100vh;"></iframe></body></html>"""
                                )
                                plat == "youtube" && ytId != null -> Pair(
                                    "https://www.youtube.com",
                                    """<!DOCTYPE html><html><body style="margin:0;padding:0;background:#12151A;overflow:hidden;"><iframe src="https://www.youtube.com/live_chat?v=$ytId&embed_domain=www.youtube.com" style="border:0;width:100vw;height:100vh;"></iframe></body></html>"""
                                )
                                else -> null
                            }
                            if (chatSpec != null) {
                                AndroidView(
                                    modifier = Modifier.fillMaxSize().background(DeckBg),
                                    factory = { ctx ->
                                        WebView(ctx).apply {
                                            setBackgroundColor(android.graphics.Color.parseColor("#12151A"))
                                            settings.javaScriptEnabled = true
                                            settings.domStorageEnabled = true
                                            settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                                            settings.userAgentString = EMBED_UA
                                            CookieManager.getInstance().setAcceptCookie(true)
                                            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                                            webViewClient = WebViewClient()
                                            webChromeClient = WebChromeClient()
                                            tag = chatSpec.second
                                            loadDataWithBaseURL(chatSpec.first, chatSpec.second, "text/html", "UTF-8", null)
                                        }
                                    },
                                    update = { wv ->
                                        if (wv.tag != chatSpec.second) {
                                            wv.tag = chatSpec.second
                                            wv.loadDataWithBaseURL(chatSpec.first, chatSpec.second, "text/html", "UTF-8", null)
                                        }
                                    }
                                )
                            }
                        }
                        2 -> {
                            val lines = remember(details.transcript, transcriptQuery) {
                                val q = transcriptQuery.trim().lowercase()
                                if (q.isBlank()) details.transcript else details.transcript.filter { it.text.lowercase().contains(q) }
                            }
                            Column(modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp)) {
                                OutlinedTextField(
                                    value = transcriptQuery,
                                    onValueChange = { transcriptQuery = it },
                                    placeholder = { Text("Search spoken transcript…", fontSize = 12.sp) },
                                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = DeckTextMuted, modifier = Modifier.size(16.dp)) },
                                    singleLine = true,
                                    shape = RoundedCornerShape(10.dp),
                                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = DeckAccent, unfocusedBorderColor = DeckBorder, focusedContainerColor = DeckSurface, unfocusedContainerColor = DeckSurface),
                                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)
                                )
                                LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    items(lines, key = { "tr-${it.startSec}-${it.text.hashCode()}" }) { line ->
                                        Surface(
                                            shape = RoundedCornerShape(8.dp),
                                            color = DeckSurface,
                                            modifier = Modifier.fillMaxWidth().clickable {
                                                playerWebView.evaluateJavascript("window.deckSeek && window.deckSeek(${line.startSec});", null)
                                            }
                                        ) {
                                            Row(modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                                Text(formatShortTime(line.startSec), fontSize = 11.sp, color = DeckAccent, fontWeight = FontWeight.SemiBold)
                                                Text(line.text, fontSize = 12.sp, color = DeckText, modifier = Modifier.weight(1f))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        3 -> {
                            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                item(key = "m_add") {
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = DeckAccent.copy(alpha = 0.16f),
                                        modifier = Modifier.fillMaxWidth().border(1.dp, DeckAccent.copy(alpha = 0.5f), RoundedCornerShape(10.dp)).clickable { showMomentDialog = true }
                                    ) {
                                        Row(modifier = Modifier.padding(12.dp), horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically) {
                                            Icon(Icons.Default.Flag, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(16.dp))
                                            Spacer(Modifier.width(8.dp))
                                            Text("Save Moment at ${formatShortTime(currentTimeSec)}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = DeckAccent)
                                        }
                                    }
                                }
                                items(itemMoments, key = { it.id }) { m ->
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = DeckSurface,
                                        modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(10.dp)).clickable {
                                            playerWebView.evaluateJavascript("window.deckSeek && window.deckSeek(${m.timeSec});", null)
                                        }
                                    ) {
                                        Row(modifier = Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                            Text(formatShortTime(m.timeSec), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = DeckAccent)
                                            Text(m.note.ifBlank { "Saved bookmark" }, fontSize = 13.sp, color = DeckText, modifier = Modifier.weight(1f))
                                            IconButton(onClick = { repository.deleteMoment(m.id) }, modifier = Modifier.size(28.dp)) {
                                                Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        4 -> {
                            val upNext = remember(state.queue, state.library, activeUrl) {
                                (state.queue + state.library)
                                    .distinctBy { it.url.lowercase() }
                                    .filterNot { it.url.equals(activeUrl, ignoreCase = true) }
                                    .take(30)
                            }
                            LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(upNext, key = { "up-${it.key}-${it.url}" }) { item ->
                                    CompactMediaRow(item = item) {
                                        repository.openEmbeddedPlayer(item.url, item.title)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // THE SINGLE PERSISTENT WEBVIEW HOST: morphs seamlessly between Fullscreen Landscape, Expanded, Draggable Floating Popup, and 1dp Background Audio!
        val hostMod = when {
            isFullPlayer -> Modifier
                .fillMaxSize()
                .background(Color.Black)
            isExpanded -> Modifier
                .align(Alignment.TopCenter)
                .statusBarsPadding()
                .padding(top = 56.dp)
                .fillMaxWidth()
                .aspectRatio(16f / 9f)
                .background(Color.Black)
            isFloating -> Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 12.dp, bottom = 148.dp)
                .offset { IntOffset(floatOffsetX.roundToInt(), floatOffsetY.roundToInt()) }
                .width(216.dp)
                .aspectRatio(16f / 9f)
                .clip(RoundedCornerShape(14.dp))
                .border(1.5.dp, DeckAccent.copy(alpha = 0.85f), RoundedCornerShape(14.dp))
                .background(Color.Black)
                .pointerInput(Unit) {
                    detectDragGestures { change, dragAmount ->
                        change.consume()
                        floatOffsetX += dragAmount.x
                        floatOffsetY += dragAmount.y
                    }
                }
            else -> Modifier
                .align(Alignment.BottomEnd)
                .size(1.dp)
                .alpha(0.01f)
        }

        Box(modifier = hostMod) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { playerWebView }
            )
            // Subtle exit-fullscreen button when in manual landscape fullscreen
            if (isFullPlayer && fullscreenView == null) {
                IconButton(
                    onClick = {
                        manualFullscreen = false
                        (context as? Activity)?.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                    },
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(10.dp)
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.55f))
                ) {
                    Icon(Icons.Default.FullscreenExit, contentDescription = "Exit fullscreen", tint = Color.White, modifier = Modifier.size(18.dp))
                }
            }
            // Floating Popup overlay controls (Expand / Audio-Only / Close)
            if (isFloating) {
                Row(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(4.dp)
                        .clip(RoundedCornerShape(16.dp))
                        .background(Color.Black.copy(alpha = 0.72f))
                        .padding(horizontal = 2.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(onClick = { repository.setEmbeddedPlayerMode("expanded") }, modifier = Modifier.size(28.dp)) {
                        Icon(Icons.Default.OpenInFull, contentDescription = "Expand", tint = Color.White, modifier = Modifier.size(15.dp))
                    }
                    IconButton(onClick = { repository.setEmbeddedPlayerMode("audio") }, modifier = Modifier.size(28.dp)) {
                        Icon(Icons.Default.Headphones, contentDescription = "Audio only", tint = DeckAccent, modifier = Modifier.size(15.dp))
                    }
                    IconButton(onClick = { repository.closeEmbeddedPlayer() }, modifier = Modifier.size(28.dp)) {
                        Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White, modifier = Modifier.size(15.dp))
                    }
                }
                Row(
                    modifier = Modifier
                        .align(Alignment.BottomStart)
                        .fillMaxWidth()
                        .background(Color.Black.copy(alpha = 0.72f))
                        .padding(horizontal = 7.dp, vertical = 5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp)
                ) {
                    PlatformIcon(platform = plat, size = 12.dp)
                    Text(
                        text = details.title.ifBlank { session.title },
                        color = Color.White,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                }
            }
        }
        val fs = fullscreenView
        if (fs != null) {
            AndroidView(
                modifier = Modifier.fillMaxSize().background(Color.Black),
                factory = { ctx ->
                    FrameLayout(ctx).apply {
                        layoutParams = ViewGroup.LayoutParams(
                            ViewGroup.LayoutParams.MATCH_PARENT,
                            ViewGroup.LayoutParams.MATCH_PARENT
                        )
                        (fs.parent as? ViewGroup)?.removeView(fs)
                        addView(fs)
                    }
                }
            )
        }
    }

    if (showMomentDialog) {
        var noteText by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showMomentDialog = false },
            containerColor = DeckSurface,
            titleContentColor = DeckText,
            textContentColor = DeckText,
            title = { Text("Save Moment at ${formatShortTime(currentTimeSec)}") },
            text = {
                OutlinedTextField(
                    value = noteText,
                    onValueChange = { noteText = it },
                    label = { Text("Note (optional)") },
                    maxLines = 3
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    repository.addMoment(
                        url = activeUrl,
                        title = details.title.ifBlank { session.title },
                        timeSec = currentTimeSec,
                        note = noteText,
                        channel = details.channelName
                    )
                    showMomentDialog = false
                }) { Text("Save", color = DeckAccent) }
            },
            dismissButton = {
                TextButton(onClick = { showMomentDialog = false }) { Text("Cancel", color = DeckTextMuted) }
            }
        )
    }
}

private fun loadEmbedHtml(
    wv: WebView,
    url: String,
    ytId: String?,
    twLogin: String?,
    twVod: String?,
    kickSlug: String?,
    startSec: Long
) {
    when {
        ytId != null -> {
            // Use www.youtube.com (NOT youtube-nocookie.com) so synced YouTube Premium cookies apply
            // and the embed stays 100% edge-to-edge 16:9 with zero m.youtube.com header/title clutter.
            val html = """
                <!DOCTYPE html>
                <html>
                <head>
                  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
                  <style>html,body{margin:0;padding:0;width:100vw;height:100vh;background:#000;overflow:hidden;}#player,iframe{position:fixed;inset:0;width:100vw;height:100vh;border:0;}</style>
                </head>
                <body>
                  <div id="player"></div>
                  <script src="https://www.youtube.com/iframe_api"></script>
                  <script>
                    var p=null;
                    function onYouTubeIframeAPIReady(){
                      p=new YT.Player('player',{
                        width:'100%',height:'100%',
                        videoId:'$ytId',
                        host:'https://www.youtube.com',
                        playerVars:{autoplay:1,playsinline:1,rel:0,modestbranding:1,iv_load_policy:3,fs:1,start:$startSec,origin:'https://www.youtube.com'},
                        events:{
                          onError:function(e){try{if(window.DeckBridge&&window.DeckBridge.onEmbedError)window.DeckBridge.onEmbedError(e&&e.data||0);}catch(_){}}
                        }
                      });
                    }
                    setInterval(function(){
                      try{
                        if(p&&p.getCurrentTime&&p.getDuration&&window.DeckBridge){
                          window.DeckBridge.onProgress(p.getCurrentTime()||0, p.getDuration()||0);
                        }
                      }catch(e){}
                    }, 3000);
                    window.deckSeek=function(s){try{if(p&&p.seekTo)p.seekTo(s,true);}catch(e){}};
                    window.deckSetRate=function(r){try{if(p&&p.setPlaybackRate)p.setPlaybackRate(r);}catch(e){}};
                  </script>
                </body>
                </html>
            """.trimIndent()
            wv.loadDataWithBaseURL("https://www.youtube.com", html, "text/html", "UTF-8", null)
        }
        twVod != null -> {
            val html = """<!DOCTYPE html><html><body style="margin:0;background:#000;overflow:hidden;"><iframe src="https://player.twitch.tv/?video=$twVod&parent=localhost&autoplay=true" style="border:0;width:100vw;height:100vh;" allowfullscreen allow="autoplay; fullscreen"></iframe></body></html>"""
            wv.loadDataWithBaseURL("https://localhost", html, "text/html", "UTF-8", null)
        }
        twLogin != null -> {
            val html = """<!DOCTYPE html><html><body style="margin:0;background:#000;overflow:hidden;"><iframe src="https://player.twitch.tv/?channel=$twLogin&parent=localhost&autoplay=true" style="border:0;width:100vw;height:100vh;" allowfullscreen allow="autoplay; fullscreen"></iframe></body></html>"""
            wv.loadDataWithBaseURL("https://localhost", html, "text/html", "UTF-8", null)
        }
        kickSlug != null -> {
            val html = """<!DOCTYPE html><html><body style="margin:0;background:#000;overflow:hidden;"><iframe src="https://player.kick.com/$kickSlug?autoplay=true" style="border:0;width:100vw;height:100vh;" allowfullscreen allow="autoplay; fullscreen"></iframe></body></html>"""
            wv.loadDataWithBaseURL("https://kick.com", html, "text/html", "UTF-8", null)
        }
        else -> wv.loadUrl(url)
    }
}

internal const val YT_MOBILE_CLEAN_VIDEO_JS = """
(function(){
  try {
    if (!document.getElementById('deck-clean-yt')) {
      var st = document.createElement('style');
      st.id = 'deck-clean-yt';
      st.textContent =
        'html,body{margin:0!important;padding:0!important;background:#000!important;overflow:hidden!important;width:100vw!important;height:100vh!important;}' +
        'ytm-mobile-topbar-renderer,.mobile-topbar-header,header,.watch-below-the-player,ytm-single-column-watch-next-results-renderer,' +
        'ytm-slim-video-metadata-section-renderer,ytm-engagement-panel-section-list-renderer,ytm-pivot-bar-renderer,.related-chips-slot-wrapper,' +
        'ytm-companion-slot,ytm-promoted-sparkles-web-renderer{display:none!important;}' +
        '#player-container-id,.player-container{' +
        'position:fixed!important;top:0!important;left:0!important;right:0!important;bottom:0!important;' +
        'width:100vw!important;height:100vh!important;max-width:100vw!important;max-height:100vh!important;' +
        'min-height:100vh!important;margin:0!important;padding:0!important;z-index:9999!important;background:#000!important;}' +
        '#player-container-id .player-size,#player-container-id #movie_player{width:100%!important;height:100%!important;max-height:100vh!important;}' +
        'video.html5-main-video{width:100%!important;height:100%!important;left:0!important;top:0!important;object-fit:contain!important;}';
      (document.head || document.documentElement).appendChild(st);
    }
    window.deckSeek = function(s){ try { var v = document.querySelector('video'); if (v) v.currentTime = s; } catch(_){} };
    window.deckSetRate = function(r){ try { var v = document.querySelector('video'); if (v) v.playbackRate = r; } catch(_){} };
    if (!window.__deckYtCleanPoll) {
      window.__deckYtCleanPoll = setInterval(function(){
        try {
          var v = document.querySelector('video');
          if (v && window.DeckBridge && v.duration > 0) {
            window.DeckBridge.onProgress(v.currentTime || 0, v.duration || 0);
          }
        } catch(_){}
      }, 3000);
    }
  } catch(_){}
})();
"""

private fun compactCount(n: Long): String = when {
    n >= 1_000_000L -> "%.1fM".format(n / 1_000_000.0)
    n >= 1_000L -> "%.1fK".format(n / 1_000.0)
    else -> "$n"
}
