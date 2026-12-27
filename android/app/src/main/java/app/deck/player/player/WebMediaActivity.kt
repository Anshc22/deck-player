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
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.PictureInPictureAlt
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
import androidx.compose.ui.draw.clip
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
import app.deck.player.ui.YT_MOBILE_CLEAN_VIDEO_JS
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckTally
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import app.deck.player.ui.theme.DeckTheme

/**
 * Full Deck Studio in-app embedded player (matching Desktop Deck):
 *   - Clean 16:9 YouTube (`youtube-nocookie.com/embed` + IFrame API), Twitch (`player.twitch.tv`),
 *     or native Media3 Kick HLS player (no `m.youtube.com` mobile website clutter).
 *   - Return YouTube Dislike ratings bar (likes/dislikes ratio).
 *   - Clickable Chapters, Description, Searchable Transcript (tap any line to seek),
 *     Timestamped Moments / Bookmarks, Live Chat, Up Next queue, Speed pills, A-B Loop,
 *     and live auto-resume sync back to `deck_resume_v1`.
 */
class WebMediaActivity : ComponentActivity() {
    private var playerWebView: WebView? = null
    private var chatWebView: WebView? = null
    private var fullscreenView by mutableStateOf<View?>(null)
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var inPipMode by mutableStateOf(false)
    private var activeUrl by mutableStateOf("")
    private var activeTitle by mutableStateOf("")
    private var currentTimeSec by mutableLongStateOf(0L)
    private var durationSec by mutableLongStateOf(0L)
    private var loopASec by mutableStateOf<Long?>(null)
    private var loopBSec by mutableStateOf<Long?>(null)

    private inner class DeckEmbedBridge(private val repo: DeckRepository) {
        @JavascriptInterface
        fun onProgress(posSec: Double, durSec: Double) {
            val pos = posSec.toLong().coerceAtLeast(0L)
            val dur = durSec.toLong().coerceAtLeast(0L)
            runOnUiThread {
                currentTimeSec = pos
                if (dur > 0L) durationSec = dur
                val a = loopASec
                val b = loopBSec
                if (a != null && b != null && b > a && pos >= b) {
                    playerWebView?.evaluateJavascript("window.deckSeek && window.deckSeek($a);", null)
                }
            }
            if (pos >= 10L && dur >= 30L) {
                repo.recordPlaybackProgress(activeUrl, pos, dur, activeTitle)
            }
        }

        @JavascriptInterface
        fun onEmbedError(code: Int) {
            val id = PlatformMetaClient.extractYouTubeVideoId(activeUrl) ?: return
            if (code == 101 || code == 150 || code == 153 || code == 5) {
                val fallbackUrl = "https://m.youtube.com/watch?v=$id" +
                    if (currentTimeSec > 0L) "&t=${currentTimeSec}s" else ""
                runOnUiThread { playerWebView?.loadUrl(fallbackUrl) }
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeUrl = intent.getStringExtra(EXTRA_URL).orEmpty()
        activeTitle = intent.getStringExtra(EXTRA_TITLE).orEmpty().ifBlank { activeUrl }
        val initialStartSec = intent.getLongExtra(EXTRA_START_SEC, 0L).coerceAtLeast(0L)
        if (activeUrl.isBlank()) {
            finish()
            return
        }
        setSystemBarsVisible(false)

        val app = application as DeckApp

        setContent {
            val uiState by app.repository.uiState.collectAsStateWithLifecycle()
            DeckTheme(
                themePreset = uiState.prefs.themePreset,
                highContrast = uiState.prefs.highContrast
            ) {
                val plat = remember(activeUrl) { DeckRepository.detectPlatform(activeUrl) }
                val ytId = remember(activeUrl) { PlatformMetaClient.extractYouTubeVideoId(activeUrl) }
                val twLogin = remember(activeUrl) { PlatformMetaClient.extractTwitchLogin(activeUrl) }
                val twVod = remember(activeUrl) { PlatformMetaClient.extractTwitchVodId(activeUrl) }
                val kickSlug = remember(activeUrl) { PlatformMetaClient.extractKickSlug(activeUrl) }

                var details by remember(activeUrl) { mutableStateOf(VideoDetails()) }
                var playbackRate by remember { mutableFloatStateOf(uiState.prefs.speedYoutube.coerceIn(0.5f, 2.0f)) }
                var transcriptQuery by remember(activeUrl) { mutableStateOf("") }
                var showMomentDialog by remember { mutableStateOf(false) }

                val hasChat = (plat == "twitch" && twLogin != null && twVod == null) ||
                    (plat == "kick" && kickSlug != null) ||
                    (plat == "youtube" && details.isLive && ytId != null)
                // 0: Chapters/Info, 1: Live Chat, 2: Transcript, 3: Moments, 4: Up Next
                var bottomTab by remember(activeUrl) {
                    mutableIntStateOf(if (plat == "twitch" && twVod == null) 1 else 0)
                }

                val itemMoments = remember(uiState.moments, activeUrl) {
                    uiState.moments.filter { it.url.equals(activeUrl, ignoreCase = true) }
                }

                LaunchedEffect(activeUrl) {
                    loopASec = null
                    loopBSec = null
                    currentTimeSec = initialStartSec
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
                                IconButton(onClick = { showMomentDialog = true }) {
                                    Icon(Icons.Default.Flag, contentDescription = "Save Moment", tint = DeckAccent)
                                }
                                IconButton(onClick = { app.repository.addOnlineItemToLibrary(activeUrl, details.title.ifBlank { activeTitle }) }) {
                                    Icon(Icons.Default.BookmarkAdd, contentDescription = "Save to Library", tint = DeckText)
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
                                    CookieManager.getInstance().setAcceptCookie(true)
                                    CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                                    addJavascriptInterface(DeckEmbedBridge(app.repository), "DeckBridge")
                                    webViewClient = object : WebViewClient() {
                                        override fun shouldOverrideUrlLoading(view: WebView?, request: android.webkit.WebResourceRequest?): Boolean {
                                            val u = request?.url?.toString().orEmpty()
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
                                    tag = activeUrl
                                    loadEmbedInto(this, activeUrl, ytId, twLogin, twVod, kickSlug, initialStartSec)
                                    playerWebView = this
                                }
                            },
                            update = { wv ->
                                if (wv.tag != activeUrl) {
                                    wv.tag = activeUrl
                                    loadEmbedInto(wv, activeUrl, ytId, twLogin, twVod, kickSlug, 0L)
                                }
                            }
                        )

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
                                // Channel & Title + RYD Ratings bar
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(DeckSurface)
                                        .padding(horizontal = 14.dp, vertical = 10.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Row(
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

                                    // Return YouTube Dislike ratings bar (Desktop `100-ryd-ratings.js`)
                                    val ryd = details.ratings
                                    if (ryd != null && (ryd.likes > 0L || ryd.dislikes > 0L)) {
                                        val total = (ryd.likes + ryd.dislikes).coerceAtLeast(1L)
                                        val pct = (ryd.likes.toFloat() / total.toFloat()).coerceIn(0f, 1f)
                                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Row(
                                                verticalAlignment = Alignment.CenterVertically,
                                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                                            ) {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                    Icon(Icons.Default.ThumbUp, contentDescription = null, tint = DeckGreen, modifier = Modifier.size(13.dp))
                                                    Text(compactNum(ryd.likes), fontSize = 11.sp, color = DeckText)
                                                }
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                    Icon(Icons.Default.ThumbDown, contentDescription = null, tint = DeckTally, modifier = Modifier.size(13.dp))
                                                    Text(compactNum(ryd.dislikes), fontSize = 11.sp, color = DeckTextMuted)
                                                }
                                                Text("${(pct * 100).toInt()}% positive", fontSize = 11.sp, color = DeckGreen, fontWeight = FontWeight.Medium)
                                                if (ryd.viewCount > 0L) {
                                                    Text("· ${compactNum(ryd.viewCount)} views", fontSize = 11.sp, color = DeckTextMuted)
                                                }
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

                                // Tabs + Speed + A-B Loop strip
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
                                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                        )
                                    }
                                    if (details.transcript.isNotEmpty()) {
                                        item(key = "tab_tr") {
                                            FilterChip(
                                                selected = bottomTab == 2,
                                                onClick = { bottomTab = 2 },
                                                label = { Text("Transcript", fontSize = 12.sp) },
                                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                            )
                                        }
                                    }
                                    item(key = "tab_moments") {
                                        FilterChip(
                                            selected = bottomTab == 3,
                                            onClick = { bottomTab = 3 },
                                            label = { Text("Moments (${itemMoments.size})", fontSize = 12.sp) },
                                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                        )
                                    }
                                    if (hasChat) {
                                        item(key = "tab_chat") {
                                            FilterChip(
                                                selected = bottomTab == 1,
                                                onClick = { bottomTab = 1 },
                                                label = { Text("Live Chat", fontSize = 12.sp) },
                                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                            )
                                        }
                                    }
                                    item(key = "tab_upnext") {
                                        val upCount = (uiState.queue + uiState.library).distinctBy { it.url.lowercase() }.size
                                        FilterChip(
                                            selected = bottomTab == 4,
                                            onClick = { bottomTab = 4 },
                                            label = { Text("Up Next ($upCount)", fontSize = 12.sp) },
                                            colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                        )
                                    }
                                    if (ytId != null) {
                                        item(key = "ab_loop") {
                                            val lbl = when {
                                                loopASec == null -> "A-B Loop"
                                                loopBSec == null -> "Loop A=${formatSec(loopASec!!)} → B?"
                                                else -> "Loop ${formatSec(loopASec!!)}–${formatSec(loopBSec!!)}"
                                            }
                                            FilterChip(
                                                selected = loopASec != null,
                                                onClick = {
                                                    when {
                                                        loopASec == null -> loopASec = currentTimeSec
                                                        loopBSec == null -> {
                                                            if (currentTimeSec > loopASec!!) loopBSec = currentTimeSec else loopASec = null
                                                        }
                                                        else -> { loopASec = null; loopBSec = null }
                                                    }
                                                },
                                                label = { Text(lbl, fontSize = 11.sp) },
                                                colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckGreen.copy(alpha = 0.2f), selectedLabelColor = DeckGreen)
                                            )
                                        }
                                        items(listOf(1.0f, 1.25f, 1.5f, 2.0f), key = { "spd-$it" }) { spd ->
                                            FilterChip(
                                                selected = playbackRate == spd,
                                                onClick = {
                                                    playbackRate = spd
                                                    playerWebView?.evaluateJavascript("window.deckSetRate && window.deckSetRate($spd);", null)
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
                                                                playerWebView?.evaluateJavascript("window.deckSeek && window.deckSeek(${ch.startSec});", null)
                                                            }
                                                    ) {
                                                        Row(
                                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                                                            verticalAlignment = Alignment.CenterVertically,
                                                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                                                        ) {
                                                            Text(formatSec(ch.startSec), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = DeckAccent)
                                                            Text(ch.title, fontSize = 13.sp, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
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
                                                        modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                                    ) {
                                                        Text(
                                                            text = details.description.take(2500),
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
                                                        modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                                    ) {
                                                        Text(
                                                            text = "Playing in Deck Embedded Player. Rotate phone for fullscreen, tap the flag icon to save a timestamped Moment, or tap PiP.",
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
                                        val chatHtmlAndBase: Pair<String, String>? = when {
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
                                        if (chatHtmlAndBase != null) {
                                            AndroidView(
                                                modifier = Modifier.fillMaxSize().background(DeckBg),
                                                factory = { ctx ->
                                                    WebView(ctx).apply {
                                                        setBackgroundColor(android.graphics.Color.parseColor("#12151A"))
                                                        settings.javaScriptEnabled = true
                                                        settings.domStorageEnabled = true
                                                        settings.mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                                                        settings.userAgentString = DESKTOP_EMBED_UA
                                                        CookieManager.getInstance().setAcceptCookie(true)
                                                        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
                                                        webViewClient = WebViewClient()
                                                        webChromeClient = WebChromeClient()
                                                        tag = chatHtmlAndBase.second
                                                        loadDataWithBaseURL(chatHtmlAndBase.first, chatHtmlAndBase.second, "text/html", "UTF-8", null)
                                                        chatWebView = this
                                                    }
                                                },
                                                update = { wv ->
                                                    if (wv.tag != chatHtmlAndBase.second) {
                                                        wv.tag = chatHtmlAndBase.second
                                                        wv.loadDataWithBaseURL(chatHtmlAndBase.first, chatHtmlAndBase.second, "text/html", "UTF-8", null)
                                                    }
                                                }
                                            )
                                        }
                                    }
                                    2 -> {
                                        val filteredLines = remember(details.transcript, transcriptQuery) {
                                            val q = transcriptQuery.trim().lowercase()
                                            if (q.isBlank()) details.transcript
                                            else details.transcript.filter { it.text.lowercase().contains(q) }
                                        }
                                        Column(modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp)) {
                                            OutlinedTextField(
                                                value = transcriptQuery,
                                                onValueChange = { transcriptQuery = it },
                                                placeholder = { Text("Search spoken transcript…", fontSize = 12.sp) },
                                                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = DeckTextMuted, modifier = Modifier.size(16.dp)) },
                                                singleLine = true,
                                                shape = RoundedCornerShape(10.dp),
                                                colors = OutlinedTextFieldDefaults.colors(
                                                    focusedBorderColor = DeckAccent,
                                                    unfocusedBorderColor = DeckBorder,
                                                    focusedContainerColor = DeckSurface,
                                                    unfocusedContainerColor = DeckSurface
                                                ),
                                                modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)
                                            )
                                            LazyColumn(
                                                modifier = Modifier.fillMaxSize(),
                                                contentPadding = PaddingValues(bottom = 16.dp),
                                                verticalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                items(filteredLines, key = { "tr-${it.startSec}-${it.text.hashCode()}" }) { line ->
                                                    Surface(
                                                        shape = RoundedCornerShape(8.dp),
                                                        color = DeckSurface,
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .clickable {
                                                                playerWebView?.evaluateJavascript("window.deckSeek && window.deckSeek(${line.startSec});", null)
                                                            }
                                                    ) {
                                                        Row(
                                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 8.dp),
                                                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                                                        ) {
                                                            Text(formatSec(line.startSec), fontSize = 11.sp, color = DeckAccent, fontWeight = FontWeight.SemiBold)
                                                            Text(line.text, fontSize = 12.sp, color = DeckText, modifier = Modifier.weight(1f))
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    3 -> {
                                        LazyColumn(
                                            modifier = Modifier.fillMaxSize(),
                                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp),
                                            verticalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            item(key = "add_m_btn") {
                                                Surface(
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = DeckAccent.copy(alpha = 0.16f),
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .border(1.dp, DeckAccent.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
                                                        .clickable { showMomentDialog = true }
                                                ) {
                                                    Row(
                                                        modifier = Modifier.padding(12.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.Center
                                                    ) {
                                                        Icon(Icons.Default.Flag, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(16.dp))
                                                        Spacer(Modifier.width(8.dp))
                                                        Text("Save Moment at ${formatSec(currentTimeSec)}", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = DeckAccent)
                                                    }
                                                }
                                            }
                                            items(itemMoments, key = { it.id }) { m ->
                                                Surface(
                                                    shape = RoundedCornerShape(10.dp),
                                                    color = DeckSurface,
                                                    modifier = Modifier
                                                        .fillMaxWidth()
                                                        .border(1.dp, DeckBorder, RoundedCornerShape(10.dp))
                                                        .clickable {
                                                            playerWebView?.evaluateJavascript("window.deckSeek && window.deckSeek(${m.timeSec});", null)
                                                        }
                                                ) {
                                                    Row(
                                                        modifier = Modifier.padding(10.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                                                    ) {
                                                        Text(formatSec(m.timeSec), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = DeckAccent)
                                                        Text(m.note.ifBlank { "Saved bookmark" }, fontSize = 13.sp, color = DeckText, modifier = Modifier.weight(1f))
                                                        IconButton(onClick = { app.repository.deleteMoment(m.id) }, modifier = Modifier.size(28.dp)) {
                                                            Icon(Icons.Default.DeleteOutline, contentDescription = "Delete", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                    4 -> {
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

                    if (showMomentDialog) {
                        var noteText by remember { mutableStateOf("") }
                        AlertDialog(
                            onDismissRequest = { showMomentDialog = false },
                            containerColor = DeckSurface,
                            titleContentColor = DeckText,
                            textContentColor = DeckText,
                            title = { Text("Save Moment at ${formatSec(currentTimeSec)}") },
                            text = {
                                OutlinedTextField(
                                    value = noteText,
                                    onValueChange = { noteText = it },
                                    label = { Text("Note (optional)") },
                                    singleLine = false,
                                    maxLines = 3
                                )
                            },
                            confirmButton = {
                                TextButton(onClick = {
                                    app.repository.addMoment(
                                        url = activeUrl,
                                        title = details.title.ifBlank { activeTitle },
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
        kickSlug: String?,
        startSec: Long
    ) {
        when {
            ytId != null -> {
                val html = """
                    <!DOCTYPE html>
                    <html>
                    <head>
                      <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
                      <style>
                        html,body{margin:0;padding:0;width:100vw;height:100vh;background:#000;overflow:hidden;}
                        #player,iframe{position:fixed;inset:0;width:100vw;height:100vh;border:0;}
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

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) setSystemBarsVisible(false)
    }

    private fun setSystemBarsVisible(visible: Boolean) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            runCatching {
                val attrs = window.attributes
                attrs.layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                window.attributes = attrs
            }
        }
        val c = WindowCompat.getInsetsController(window, window.decorView)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (visible) {
            c.show(WindowInsetsCompat.Type.navigationBars())
            c.hide(WindowInsetsCompat.Type.statusBars())
        } else {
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
        private const val EXTRA_START_SEC = "start_sec"
        private const val DESKTOP_EMBED_UA =
            "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"

        fun launch(context: Context, url: String, title: String, startSec: Long = 0L) {
            context.startActivity(
                Intent(context, WebMediaActivity::class.java).apply {
                    putExtra(EXTRA_URL, url)
                    putExtra(EXTRA_TITLE, title)
                    putExtra(EXTRA_START_SEC, startSec)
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

        private fun compactNum(n: Long): String = when {
            n >= 1_000_000L -> "%.1fM".format(n / 1_000_000.0)
            n >= 1_000L -> "%.1fK".format(n / 1_000.0)
            else -> "$n"
        }
    }
}
