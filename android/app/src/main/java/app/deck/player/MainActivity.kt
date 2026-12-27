package app.deck.player

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.view.Display
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import app.deck.player.ui.DeckRootScreen
import app.deck.player.ui.theme.DeckTheme
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private var multicastLock: WifiManager.MulticastLock? = null
    private var pendingSharedUrl by mutableStateOf<String?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
        )
        applyImmersiveStatusBar()
        requestHighestRefreshRate()
        requestNotificationPermissionIfNeeded()
        acquireMulticastLock()
        handleIncomingIntent(intent)

        val app = application as DeckApp
        setContent {
            val uiState by app.repository.uiState.collectAsStateWithLifecycle()
            DeckTheme(
                themePreset = uiState.prefs.themePreset,
                highContrast = uiState.prefs.highContrast
            ) {
                DeckRootScreen(
                    repository = app.repository,
                    sharedUrl = pendingSharedUrl,
                    onConsumeSharedUrl = { pendingSharedUrl = null }
                )
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingIntent(intent)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveStatusBar()
    }

    private fun applyImmersiveStatusBar() {
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                val attrs = window.attributes
                attrs.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                window.attributes = attrs
            }
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            controller.hide(WindowInsetsCompat.Type.statusBars())
        }
    }

    override fun onDestroy() {
        runCatching {
            if (multicastLock?.isHeld == true) multicastLock?.release()
        }
        super.onDestroy()
    }

    /**
     * Picks the highest available refresh rate (90/120/144 Hz) matching the current resolution
     * so scrolling and Compose animations stay fluid well above 60 FPS on high-refresh displays.
     */
    private fun requestHighestRefreshRate() {
        runCatching {
            val currentDisplay: Display? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                display
            } else {
                @Suppress("DEPRECATION")
                windowManager.defaultDisplay
            }
            val activeMode = currentDisplay?.mode ?: return
            val best = currentDisplay.supportedModes
                .filter { it.physicalWidth == activeMode.physicalWidth && it.physicalHeight == activeMode.physicalHeight }
                .maxByOrNull { it.refreshRate }
            if (best != null && best.refreshRate > activeMode.refreshRate) {
                val attrs = window.attributes
                attrs.preferredDisplayModeId = best.modeId
                window.attributes = attrs
            }
        }
    }

    private fun acquireMulticastLock() {
        runCatching {
            val wm = applicationContext.getSystemService(WIFI_SERVICE) as? WifiManager ?: return
            multicastLock = wm.createMulticastLock("deck-lan-udp").apply {
                setReferenceCounted(false)
                acquire()
            }
        }
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1001)
            }
        }
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent == null) return
        val data = intent.data
        if (data != null && data.scheme == "deckandroid" && data.host == "auth-callback") {
            val app = application as DeckApp
            lifecycleScope.launch {
                app.repository.completeOAuthCallback(data.toString())
            }
            return
        }
        if (intent.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            val raw = intent.getStringExtra(Intent.EXTRA_TEXT).orEmpty()
            val match = Regex("https?://\\S+").find(raw)?.value?.trimEnd('.', ',', ')', ']')
            if (!match.isNullOrBlank()) {
                pendingSharedUrl = match
            }
        }
    }
}
