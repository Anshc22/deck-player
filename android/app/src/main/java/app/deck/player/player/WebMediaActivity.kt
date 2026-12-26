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
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.OpenInNew
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.PictureInPictureAlt
import androidx.compose.material.icons.filled.PlaylistAdd
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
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
import app.deck.player.DeckApp
import app.deck.player.data.DeckRepository
import app.deck.player.data.NowPlayingState
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckTheme

/**
 * Hardware-accelerated in-app WebView player for YouTube / Twitch / Kick / web links:
 *   - Real HTML5 fullscreen video support (onShowCustomView / onHideCustomView)
 *   - Picture-in-Picture support
 *   - One-tap Save to Library, Add to Queue, Toggle Favorite, and External App handoff
 */
class WebMediaActivity : ComponentActivity() {
    private var webViewRef: WebView? = null
    private var fullscreenView by mutableStateOf<View?>(null)
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null
    private var inPipMode by mutableStateOf(false)
    private var activeUrl: String = ""
    private var activeTitle: String = ""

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
        val plat = DeckRepository.detectPlatform(activeUrl)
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

        setContent {
            DeckTheme {
                Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .background(Color(0xFF0B0D12))
                            .let { if (fullscreenView == null && !inPipMode) it.systemBarsPadding() else it }
                    ) {
                        if (fullscreenView == null && !inPipMode) {
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .background(Color(0xFF131720))
                                    .padding(horizontal = 4.dp, vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                IconButton(onClick = { finish() }) {
                                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = Color.White)
                                }
                                Text(
                                    text = activeTitle,
                                    color = Color.White,
                                    fontWeight = FontWeight.Medium,
                                    fontSize = 13.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f)
                                )
                                IconButton(onClick = { app.repository.addOnlineItemToLibrary(activeUrl, activeTitle) }) {
                                    Icon(Icons.Default.BookmarkAdd, contentDescription = "Save to Library", tint = DeckAccent)
                                }
                                IconButton(onClick = { app.repository.addToQueue(activeUrl, activeTitle) }) {
                                    Icon(Icons.Default.PlaylistAdd, contentDescription = "Add to Queue", tint = Color.White)
                                }
                                IconButton(onClick = { app.repository.toggleFavorite(activeUrl, activeTitle) }) {
                                    Icon(Icons.Default.Star, contentDescription = "Favorite", tint = Color.White)
                                }
                                IconButton(onClick = { enterPipCompat() }) {
                                    Icon(Icons.Default.PictureInPictureAlt, contentDescription = "PiP", tint = Color.White)
                                }
                                IconButton(onClick = {
                                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(activeUrl))) }
                                }) {
                                    Icon(Icons.AutoMirrored.Filled.OpenInNew, contentDescription = "Open external", tint = Color.White)
                                }
                            }
                        }

                        AndroidView(
                            modifier = Modifier.fillMaxSize(),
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
                                    loadUrl(activeUrl)
                                    webViewRef = this
                                }
                            }
                        )
                    }

                    // Fullscreen HTML5 video container
                    fullscreenView?.let { fsView ->
                        AndroidView(
                            modifier = Modifier.fillMaxSize().background(Color.Black),
                            factory = { ctx ->
                                FrameLayout(ctx).apply {
                                    (fsView.parent as? ViewGroup)?.removeView(fsView)
                                    addView(
                                        fsView,
                                        FrameLayout.LayoutParams(
                                            ViewGroup.LayoutParams.MATCH_PARENT,
                                            ViewGroup.LayoutParams.MATCH_PARENT
                                        )
                                    )
                                }
                            }
                        )
                    }
                }
            }
        }
    }

    private fun setSystemBarsVisible(visible: Boolean) {
        WindowCompat.setDecorFitsSystemWindows(window, visible)
        val c = WindowInsetsControllerCompat(window, window.decorView)
        if (visible) c.show(WindowInsetsCompat.Type.systemBars())
        else {
            c.hide(WindowInsetsCompat.Type.systemBars())
            c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    private fun enterPipCompat() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val params = PictureInPictureParams.Builder().setAspectRatio(Rational(16, 9)).build()
            runCatching { enterPictureInPictureMode(params) }
        }
    }

    override fun onPictureInPictureModeChanged(isInPictureInPictureMode: Boolean, newConfig: Configuration) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig)
        inPipMode = isInPictureInPictureMode
    }

    override fun onPause() {
        super.onPause()
        if (!isInPictureInPictureMode) webViewRef?.onPause()
    }

    override fun onResume() {
        super.onResume()
        webViewRef?.onResume()
    }

    override fun onDestroy() {
        webViewRef?.destroy()
        webViewRef = null
        super.onDestroy()
    }

    companion object {
        private const val EXTRA_URL = "url"
        private const val EXTRA_TITLE = "title"

        fun launch(context: Context, url: String, title: String) {
            val i = Intent(context, WebMediaActivity::class.java).apply {
                putExtra(EXTRA_URL, url)
                putExtra(EXTRA_TITLE, title)
            }
            context.startActivity(i)
        }
    }
}
