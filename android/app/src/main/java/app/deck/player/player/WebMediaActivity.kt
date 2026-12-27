package app.deck.player.player

import android.annotation.SuppressLint
import android.app.PictureInPictureParams
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Rational
import android.view.View
import android.view.ViewGroup
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.deck.player.DeckApp
import app.deck.player.data.DeckRepository
import app.deck.player.data.NowPlayingState
import app.deck.player.data.PlatformMetaClient
import app.deck.player.data.VideoDetails
import app.deck.player.ui.ChannelPlatformAvatar
import app.deck.player.ui.CompactMediaRow
import app.deck.player.ui.PlatformIcon
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckTally
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import app.deck.player.ui.theme.DeckTheme

/**
 * Clean Deck Studio in-app embedded player (matching Desktop Deck):
 *   - YouTube: clean 16:9 embedded player (`youtube-nocookie.com/embed`) with IFrame API seek & speed,
 *     clickable Chapters, Description, Live Chat, and Up Next queue (no `m.youtube.com` browser clutter).
 *   - Twitch: clean 16:9 `player.twitch.tv` embed + dark embedded Twitch Live Chat.
 *   - Kick: native Media3 ExoPlayer HLS playback when available, or clean `player.kick.com` embed + Kick Chat.
 *   - Fullscreen landscape rotation, Picture-in-Picture, and one-tap Library/Queue/Favorite controls.
 */
class WebMediaActivity : ComponentActivity() {
    private var playerWebView: WebView? = null
    private var chatWebView: WebView? = null
    private var fullscreenView by mutableStateOf<View?>(null)
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var inPipMode by mutableStateOf(false)
    private var activeUrl by mutableStateOf("")
    private var activeTitle by mutableStateOf("")

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeUrl = intent.getStringExtra(EXTRA_URL).orEmpty()
        activeTitle = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { activeUrl }
        if (activeUrl.isBlank()) {
            finish()
            return
        }

        val app = application as DeckApp

        setContent {
            DeckTheme {
                val uiState by app.repository.uiState.collectAsStateWithLifecycle()
                val plat = remember(activeUrl) { DeckRepository.detectPlatform(activeUrl) }
                val ytId = remember(activeUrl) { PlatformMetaClient.extractYouTubeVideoId(activeUrl) }
                val twLogin = remember(activeUrl) { PlatformMetaClient.extractTwitchLogin(activeUrl) }
                val twVod = remember(activeUrl) { PlatformMetaClient.extractTwitchVodId(activeUrl) }
                val kickSlug = remember(activeUrl) { PlatformMetaClient.extractKickSlug(activeUrl) }

                var details by remember(activeUrl) { mutableStateOf(VideoDetails()) }
                var playbackRate by remember { mutableFloatStateOf(uiState.prefs.defaultSpeed.coerceIn(0.5f, 2.0f)) }
                val hasChat = (plat == "twitch" && twLogin != null && twVod == null) ||
                    (plat == "kick" && kickSlug != null) ||
                    (plat == "youtube" && details.isLive && ytId != null)
                var bottomTab by remember(activeUrl) {
                    mutableIntStateOf(if (plat == "twitch" && twVod == null) 1 else 0)
                }

                // Update Now Playing + fetch video details/chapters or Kick HLS
                LaunchedEffect(activeUrl) {
                    app.repository.setNowPlaying(
                        NowPlayingState(
                            title = activeTitle,
                            subtitle = plat.replaceFirstChar { it.uppercase() },
                            url = activeUrl,
                            platform = plat,
                            thumbUrl = DeckRepository.youtubeThumb(activeUrl),
                            isNativeVideo = false
                        )
                    )
                    if (ytId != null) {
                        val d = app.repository.fetchYouTubeVideoDetails(ytId)
                        details = d
                        if (d.title.isNotBlank() && activeTitle == activeUrl) {
                            activeTitle = d.title
                        }
                    } else if (plat == "kick") {
                        // Try native Media3 ExoPlayer for 60-120 FPS Kick HLS playback
                        val hls = app.repository.resolveKickPlaybackUrl(activeUrl)
                        if (!hls.isNullOrBlank()) {
                            VideoPlayerActivity.launchDirect(
                                context = this@WebMediaActivity,
                                mediaUri = hls,
                                originUrl = activeUrl,
                                title = activeTitle,
                                subtitle = "Kick · Native HLS"
                            )
                            finish()
                        }
                    }
                }

                val isLandscape = resources.configuration.orientation == Configuration.ORIENTATION_LANDSCAPE
                val hideChrome = fullscreenView != null || inPipMode || isLandscape

                Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(DeckBg)
                            .let { if (!hideChrome) it.systemBarsPadding() else it }
                    ) {
                        if (!hideChrome) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(DeckSurface)
                                    .padding(horizontal = 4.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                IconButton(onClick = { finish() }) {
                                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = DeckText)
                                }
                                PlatformIcon(platform = plat, size = 16.dp, modifier = Modifier.padding(end = 8.dp))
                                Text(
                                    text = details.title.ifBlank { activeTitle },
                                    color = DeckText,
                                    fontWeight = FontWeight.Medium,
                                    fontSize = 13.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f)
                                )
                                IconButton(onClick = { app.repository.addOnlineItemToLibrary(activeUrl, details.title.ifBlank { activeTitle }) }) {
                                    Icon(Icons.Default.BookmarkAdd, contentDescription = "Save to Library", tint = DeckAccent)
                                }
                                IconButton(onClick = { app.repository.addToQueue(activeUrl, details.title.ifBlank { activeTitle }) }) {
                                    Icon(Icons.AutoMirrored.Filled.PlaylistAdd, contentDescription = "Add to Queue", tint = DeckText)
                                }
                                IconButton(onClick = { app.repository.toggleFavorite(activeUrl, details.channelName.ifBlank { activeTitle }) }) {
                                    Icon(Icons.Default.Star, contentDescription = "Favorite", tint = DeckText)
                                }
                                IconButton(onClick = { enterPipCompat() }) {
                                    Icon(Icons.Default.PictureInPictureAlt, contentDescription = "PiP", tint = DeckText)
                                }
                                IconButton(onClick = {
                                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(activeUrl))) }
                                }) {
                                    Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = "Open external", tint = DeckTextMuted)
                                }
                            }
                        }

                        // Embedded 16:9 Player (fills screen in landscape / PiP)
                        val playerMod = if (hideChrome) {
                            Modifier.fillMaxSize()
                        } else {
                            Modifier.fillMaxWidth().aspectRatio(16f / 9f)
                        }

                        AndroidView(
                            modifier = playerMod.background(Color.Black),
                            factory = { ctx ->
                                WebView(ctx).apply {
                                    layoutParams = ViewGroup.LayoutParams(
                                        ViewGroup.LayoutParams.MATCH_PARENT,
                                        ViewGroup.LayoutParams.MATCH_PARENT
                                    )
                                    setBackgroundColor(android.graphics.Color.BLACK)
                                    settings.javaScriptEnabled = true
                                    settings.domStorageEnabled = true
                                    settings.mediaPlaybackRequiresUserGesture = false
                                    settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                                    settings.userAgentString = DESKTOP_EMBED_UA
                                    webViewClient = WebViewClient()
                                    webChromeClient = object : WebChromeClient() {
                                        override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                                            if (view == null) return
                                            fullscreenView = view
                                            customViewCallback = callback
                                            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                                            setSystemBarsVisible(false)
                                        }

                                        override fun onHideCustomView() {
                                            fullscreenView = null
                                            customViewCallback?.onCustomViewHidden()
                                            customViewCallback = null
                                            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
                                            setSystemBarsVisible(true)
                                        }
                                    }
                                    loadEmbedInto(this, activeUrl, ytId, twLogin, twVod, kickSlug)
                                    playerWebView = this
                                }
                            },
                            update = { wv ->
                                if (wv.tag != activeUrl) {
                                    wv.tag = activeUrl
                                    loadEmbedInto(wv, activeUrl, ytId, twLogin, twVod, kickSlug)
                                }
                            }
                        )

                        // Deck Studio Bottom Panel (portrait mode only)
                        if (!hideChrome) {
                            val chanName = details.channelName
                                .ifBlank { app.repository.platformMetaClient.getCachedChannelName(activeUrl).orEmpty() }
                                .ifBlank { twLogin ?: kickSlug ?: plat.replaceFirstChar { it.uppercase() } }
                            val chanAvatar = details.avatarUrl
                                ?: app.repository.platformMetaClient.getCachedAvatar(activeUrl)

                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .weight(1f)
                                    .background(DeckBg)
                            ) {
                                // Channel & Title card
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(DeckSurface)
                                        .padding(horizontal = 14.dp, vertical = 10.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                                ) {
                                    ChannelPlatformAvatar(
                                        channelName = chanName,
                                        platform = plat,
                                        avatarUrl = chanAvatar,
                                        size = 38.dp,
                                        isLive = details.isLive || (plat == "twitch" && twVod == null),
                                        ringColor = DeckSurface
                                    )
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = details.title.ifBlank { activeTitle },
                                            color = DeckText,
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 14.sp,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                        Text(
                                            text = chanName + if (details.isLive) " · LIVE" else "",
                                            color = if (details.isLive) DeckTally else DeckTextMuted,
                                            fontSize = 12.sp,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis
                                        )
                                    }
                                }

                                // Speed pills (YouTube IFrame API) + Bottom Panel tabs
                                LazyRow(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 12.dp, vertical = 8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    item(key = "tab_info") {
                                        FilterChip(
                                            selected = bottomTab == 0,
                                            onClick = { bottomTab = 0 },
                                            label = {
                                                Text(
                                                    if (details.chapters.isNotEmpty()) "Chapters (${details.chapters.size})" else "Info",
                                                    fontSize = 12.sp
                                                )
                                            },
                                            colors = FilterChipDefaults.filterChipColors(
                                                selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                                                selectedLabelColor = DeckAccent
                                            )
                                        )
                                    }
                                    if (hasChat) {
                                        item(key = "tab_chat") {
                                            FilterChip(
                                                selected = bottomTab == 1,
                                                onClick = { bottomTab = 1 },
                                                label = { Text("Live Chat", fontSize = 12.sp) },
                                                colors = FilterChipDefaults.filterChipColors(
                                                    selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                                                    selectedLabelColor = DeckAccent
                                                )
                                            )
                                        }
                                    }
                                    item(key = "tab_upnext") {
                                        val upCount = (uiState.queue + uiState.library).distinctBy { it.url.lowercase() }.size
                                        FilterChip(
                                            selected = bottomTab == 2,
                                            onClick = { bottomTab = 2 },
                                            label = { Text("Up Next ($upCount)", fontSize = 12.sp) },
                                            colors = FilterChipDefaults.filterChipColors(
                                                selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                                                selectedLabelColor = DeckAccent
                                            )
                                        )
                                    }
                                    if (ytId != null) {
                                        items(listOf(1.0f, 1.25f, 1.5f, 2.0f), key = { "spd-$it" }) { spd ->
                                            FilterChip(
                                                selected = playbackRate == spd,
                                                onClick = {
                                                    playbackRate = spd
                                                    playerWebView?.evaluateJavascript("window.deckSetRate && window.deckSetRate($spd);", null)
                                                },
                                                label = { Text("${if (spd == 1f) "1" else spd}x", fontSize = 11.sp) },
                                                colors = FilterChipDefaults.filterChipColors(
                                                    selectedContainerColor = DeckSurfaceHigh,
                                                    selectedLabelColor = DeckAccent
                                                )
                                            )
                                        }
                                    }
                                }

                                // Tab body
                                when (bottomTab) {
                                    0 -> {
                                        LazyColumn(
                                            modifier = Modifier.fillMaxSize(),
                                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                                            verticalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            if (details.chapters.isNotEmpty()) {
                                                item(key = "ch_hdr") {
                                                    Text("Chapters", fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = DeckAccent)
                                                }
                                                items(details.chapters, key = { "ch-${it.startSec}" }) { ch ->
                                                    Surface(
                                                        shape = RoundedCornerShape(10.dp),
                                                        color = DeckSurface,
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .border(1.dp, DeckBorder, RoundedCornerShape(10.dp))
                                                            .clickable {
                                                                playerWebView?.evaluateJavascript(
                                                                    "window.deckSeek && window.deckSeek(${ch.startSec});",
                                                                    null
                                                                )
                                                            }
                                                    ) {
                                                        Row(
                                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                                            verticalAlignment = Alignment.CenterVertically,
                                                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                                                        ) {
                                                            Text(
                                                                text = formatSec(ch.startSec),
                                                                fontSize = 12.sp,
                                                                fontWeight = FontWeight.SemiBold,
                                                                color = DeckAccent
                                                            )
                                                            Text(
                                                                text = ch.title,
                                                                fontSize = 13.sp,
                                                                color = DeckText,
                                                                maxLines = 1,
                                                                overflow = TextOverflow.Ellipsis,
                                                                modifier = Modifier.weight(1f)
                                                            )
                                                        }
                                                    }
                                                }
                                                item(key = "ch_sp") { Spacer(Modifier.height(6.dp)) }
                                            }
                                            if (details.description.isNotBlank()) {
                                                item(key = "desc_card") {
                                                    Surface(
                                                        shape = RoundedCornerShape(12.dp),
                                                        color = DeckSurface,
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                                    ) {
                                                        Text(
                                                            text = details.description.take(2000),
                                                            fontSize = 12.sp,
                                                            color = DeckTextMuted,
                                                            lineHeight = 18.sp,
                                                            modifier = Modifier.padding(14.dp)
                                                        )
                                                    }
                                                }
                                            } else if (details.chapters.isEmpty()) {
                                                item(key = "info_empty") {
                                                    Surface(
                                                        shape = RoundedCornerShape(12.dp),
                                                        color = DeckSurface,
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                                    ) {
                                                        Text(
                                                            text = "Playing in Deck Embedded Player. Rotate phone for fullscreen or tap PiP above.",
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
                                        val chatUrl = when {
                                            plat == "twitch" && twLogin != null ->
                                                "https://www.twitch.tv/embed/$twLogin/chat?parent=localhost&darkpopout"
                                            plat == "kick" && kickSlug != null ->
                                                "https://kick.com/popout/$kickSlug/chat"
                                            plat == "youtube" && ytId != null ->
                                                "https://www.youtube.com/live_chat?v=$ytId&embed_domain=www.youtube.com"
                                            else -> ""
                                        }
                                        if (chatUrl.isNotBlank()) {
                                            AndroidView(
                                                modifier = Modifier.fillMaxSize().background(DeckBg),
                                                factory = { ctx ->
                                                    WebView(ctx).apply {
                                                        setBackgroundColor(android.graphics.Color.parseColor("#12151A"))
                                                        settings.javaScriptEnabled = true
                                                        settings.domStorageEnabled = true
                                                        webViewClient = WebViewClient()
                                                        loadUrl(chatUrl)
                                                        chatWebView = this
                                                    }
                                                }
                                            )
                                        }
                                    }
                                    2 -> {
                                        val upNext = remember(uiState.queue, uiState.library, activeUrl) {
                                            (uiState.queue + uiState.library)
                                                .distinctBy { it.url.lowercase() }
                                                .filterNot { it.url.equals(activeUrl, ignoreCase = true) }
                                                .take(30)
                                        }
                                        LazyColumn(
                                            modifier = Modifier.fillMaxSize(),
                                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                                            verticalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            items(upNext, key = { "up-${it.key}-${it.url}" }) { item ->
                                                CompactMediaRow(item = item) {
                                                    activeUrl = item.url
                                                    activeTitle = item.title
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // Fullscreen HTML5 video container overlay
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
            }
        }
    }

    private fun loadEmbedInto(
        wv: WebView,
        url: String,
        ytId: String?,
        twLogin: String?,
        twVod: String?,
        kickSlug: String?
    ) {
        when {
            ytId != null -> {
                val html = """
                    <!DOCTYPE html>
                    <html>
                    <head>
                      <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
                      <style>
                        html,body{margin:0;padding:0;width:100%;height:100%;background:#000;overflow:hidden;}
                        #player{width:100%;height:100%;}
                      </style>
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
                            host:'https://www.youtube-nocookie.com',
                            playerVars:{autoplay:1,playsinline:1,rel:0,modestbranding:1,iv_load_policy:3,origin:'https://www.youtube.com'}
                          });
                        }
                        window.deckSeek=function(s){try{if(p&&p.seekTo)p.seekTo(s,true);}catch(e){}};
                        window.deckSetRate=function(r){try{if(p&&p.setPlaybackRate)p.setPlaybackRate(r);}catch(e){}};
                      </script>
                    </body>
                    </html>
                """.trimIndent()
                wv.loadDataWithBaseURL("https://www.youtube.com", html, "text/html", "UTF-8", null)
            }
            twVod != null -> {
                val html = """
                    <!DOCTYPE html><html><body style="margin:0;background:#000;overflow:hidden;">
                    <iframe src="https://player.twitch.tv/?video=$twVod&parent=localhost&autoplay=true"
                      style="border:0;width:100vw;height:100vh;" allowfullscreen allow="autoplay; fullscreen"></iframe>
                    </body></html>
                """.trimIndent()
                wv.loadDataWithBaseURL("https://localhost", html, "text/html", "UTF-8", null)
            }
            twLogin != null -> {
                val html = """
                    <!DOCTYPE html><html><body style="margin:0;background:#000;overflow:hidden;">
                    <iframe src="https://player.twitch.tv/?channel=$twLogin&parent=localhost&autoplay=true"
                      style="border:0;width:100vw;height:100vh;" allowfullscreen allow="autoplay; fullscreen"></iframe>
                    </body></html>
                """.trimIndent()
                wv.loadDataWithBaseURL("https://localhost", html, "text/html", "UTF-8", null)
            }
            kickSlug != null -> {
                val html = """
                    <!DOCTYPE html><html><body style="margin:0;background:#000;overflow:hidden;">
                    <iframe src="https://player.kick.com/$kickSlug?autoplay=true"
                      style="border:0;width:100vw;height:100vh;" allowfullscreen allow="autoplay; fullscreen"></iframe>
                    </body></html>
                """.trimIndent()
                wv.loadDataWithBaseURL("https://kick.com", html, "text/html", "UTF-8", null)
            }
            else -> wv.loadUrl(url)
        }
    }

    private fun setSystemBarsVisible(visible: Boolean) {
        val c = WindowCompat.getInsetsController(window, window.decorView)
        if (visible) {
            c.show(WindowInsetsCompat.Type.systemBars())
        } else {
            c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            c.hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    private fun enterPipCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            runCatching {
                enterPictureInPictureMode(
                    PictureInPictureParams.Builder()
                        .setAspectRatio(Rational(16, 9))
                        .build()
                )
            }
        }
    }

    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        if (fullscreenView != null || !isFinishing) {
            enterPipCompat()
        }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        inPipMode = isInPictureInPictureMode
    }

    override fun onDestroy() {
        playerWebView?.destroy()
        playerWebView = null
        chatWebView?.destroy()
        chatWebView = null
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_URL = "url"
        private const val EXTRA_TITLE = "title"
        private const val DESKTOP_EMBED_UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"

        fun launch(context: Context, url: String, title: String) {
            context.startActivity(
                Intent(context, WebMediaActivity::class.java).apply {
                    putExtra(EXTRA_URL, url)
                    putExtra(EXTRA_TITLE, title)
                }
            )
        }

        private fun formatSec(sec: Long): String {
            val s = sec.coerceAtLeast(0L)
            val h = s / 3600L
            val m = (s % 3600L) / 60L
            val r = s % 60L
            return if (h > 0L) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
        }
    }
}
