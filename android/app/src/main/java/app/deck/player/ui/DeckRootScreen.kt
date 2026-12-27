package app.deck.player.ui

import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmarks
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.CloudSync
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Tv
import androidx.compose.material.icons.filled.VideoLibrary
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.NowPlayingState
import app.deck.player.player.VideoPlayerActivity
import app.deck.player.player.WebMediaActivity
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import coil.compose.AsyncImage
import coil.request.ImageRequest
import java.io.File

private data class NavTab(val label: String, val icon: ImageVector)

@Composable
fun DeckRootScreen(
    repository: DeckRepository,
    sharedUrl: String? = null,
    onConsumeSharedUrl: () -> Unit = {},
    initialTab: Int = 0
) {
    val state by repository.uiState.collectAsStateWithLifecycle()
    DeckRootContent(
        state = state,
        repository = repository,
        sharedUrl = sharedUrl,
        onConsumeSharedUrl = onConsumeSharedUrl,
        initialTab = initialTab
    )
}

@Composable
fun DeckRootContent(
    state: DeckUiState,
    repository: DeckRepository,
    sharedUrl: String? = null,
    onConsumeSharedUrl: () -> Unit = {},
    initialTab: Int = 0
) {
    val context = LocalContext.current
    var selectedTab by rememberSaveable { mutableIntStateOf(initialTab) }
    var searchOpen by rememberSaveable { mutableStateOf(false) }
    val snackHost = remember { SnackbarHostState() }

    LaunchedEffect(state.snackMessage) {
        val msg = state.snackMessage
        if (!msg.isNullOrBlank()) {
            snackHost.showSnackbar(msg)
            repository.clearSnack()
        }
    }

    val tabs = remember {
        listOf(
            NavTab("Home", Icons.Default.Home),
            NavTab("VODs", Icons.Default.VideoLibrary),
            NavTab("TV & PCs", Icons.Default.Tv),
            NavTab("Saved", Icons.Default.Bookmarks),
            NavTab("Sync", Icons.Default.CloudSync)
        )
    }

    Box(modifier = Modifier.fillMaxSize()) {
        Scaffold(
            containerColor = DeckBg,
            snackbarHost = {
                SnackbarHost(snackHost) { data ->
                    Snackbar(
                        snackbarData = data,
                        containerColor = DeckSurfaceHigh,
                        contentColor = DeckText,
                        actionColor = DeckAccent,
                        shape = RoundedCornerShape(12.dp)
                    )
                }
            },
            bottomBar = {
                Column {
                    // Persistent Now-Playing Mini-Bar above bottom nav (also re-expands Floating/Background Audio stream!)
                    if (!searchOpen && state.nowPlaying != null) {
                        val emb = state.embeddedSession
                        val npDisplay = if (emb != null && emb.mode == "audio") {
                            state.nowPlaying.copy(subtitle = "Playing audio in background · Tap to expand")
                        } else if (emb != null && emb.mode == "floating") {
                            state.nowPlaying.copy(subtitle = "Floating mini-player · Tap to expand")
                        } else {
                            state.nowPlaying
                        }
                        NowPlayingMiniBar(
                            np = npDisplay,
                            onOpen = {
                                if (emb != null) {
                                    repository.setEmbeddedPlayerMode("expanded")
                                    return@NowPlayingMiniBar
                                }
                                val np = state.nowPlaying
                                if (!np.episodeId.isNullOrBlank()) {
                                    val ep = repository.findEpisodeById(np.episodeId)
                                    if (ep != null) {
                                        VideoPlayerActivity.launchEpisode(context, ep, preferLocal = true)
                                        return@NowPlayingMiniBar
                                    }
                                }
                                when {
                                    !np.localPath.isNullOrBlank() && File(np.localPath).exists() -> {
                                        VideoPlayerActivity.launchDirect(
                                            context,
                                            Uri.fromFile(File(np.localPath)).toString(),
                                            np.url,
                                            np.title,
                                            np.subtitle,
                                            resumeSec = np.resumeSec
                                        )
                                    }
                                    !np.streamUrl.isNullOrBlank() -> {
                                        VideoPlayerActivity.launchDirect(
                                            context,
                                            np.streamUrl,
                                            np.url,
                                            np.title,
                                            np.subtitle,
                                            token = np.token.orEmpty(),
                                            accountTag = np.accountTag.orEmpty(),
                                            resumeSec = np.resumeSec
                                        )
                                    }
                                    else -> repository.openEmbeddedPlayer(np.url, np.title)
                                }
                            },
                            onDismiss = { repository.dismissNowPlaying() }
                        )
                    }

                NavigationBar(
                    containerColor = DeckSurface,
                    contentColor = DeckText
                ) {
                    tabs.forEachIndexed { index, tab ->
                        NavigationBarItem(
                            selected = selectedTab == index && !searchOpen,
                            onClick = {
                                searchOpen = false
                                selectedTab = index
                            },
                            icon = { Icon(tab.icon, contentDescription = tab.label) },
                            label = { Text(tab.label) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = DeckAccent,
                                selectedTextColor = DeckAccent,
                                unselectedIconColor = DeckTextMuted,
                                unselectedTextColor = DeckTextMuted,
                                indicatorColor = DeckSurfaceHigh
                            )
                        )
                    }
                }
            }
        }
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            if (searchOpen) {
                UniversalSearchOverlay(
                    repository = repository,
                    onClose = { searchOpen = false }
                )
            } else {
                when (selectedTab) {
                    0 -> HomeScreen(
                        state = state,
                        repository = repository,
                        onJumpToTab = { selectedTab = it },
                        onOpenSearch = { searchOpen = true }
                    )
                    1 -> VodBrowserScreen(
                        state = state,
                        repository = repository,
                        onOpenSearch = { searchOpen = true }
                    )
                    2 -> TvLibraryScreen(
                        state = state,
                        repository = repository,
                        onOpenSearch = { searchOpen = true }
                    )
                    3 -> SavedScreen(
                        state = state,
                        repository = repository,
                        onOpenSearch = { searchOpen = true }
                    )
                    4 -> AccountSyncScreen(
                        state = state,
                        repository = repository
                    )
                }
            }
        }
        }

        // Clean single-section Channel VODs screen (for YouTube, Twitch & Kick channels)
        val chSession = state.channelBrowser
        if (chSession != null) {
            ChannelVodsOverlay(
                session = chSession,
                state = state,
                repository = repository
            )
        }

        // Persistent In-App Embedded Player / Draggable Floating Popup / Background Audio host
        val embSession = state.embeddedSession
        if (embSession != null) {
            EmbeddedPlayerOverlay(
                session = embSession,
                state = state,
                repository = repository
            )
        }
    }

    // Incoming Android Share Sheet action dialog
    if (!sharedUrl.isNullOrBlank()) {
        AlertDialog(
            onDismissRequest = onConsumeSharedUrl,
            containerColor = DeckSurface,
            titleContentColor = DeckText,
            textContentColor = DeckText,
            title = { Text("Shared to Deck") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(sharedUrl, fontSize = 12.sp, color = DeckTextMuted, maxLines = 3, overflow = TextOverflow.Ellipsis)
                    Text("Choose an action (syncs to your PCs):", fontSize = 12.sp, color = DeckText)
                }
            },
            confirmButton = {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    TextButton(onClick = {
                        WebMediaActivity.launch(context, sharedUrl, sharedUrl)
                        onConsumeSharedUrl()
                    }) { Text("Play", color = DeckGreen) }
                    TextButton(onClick = {
                        repository.addOnlineItemToLibrary(sharedUrl, "")
                        onConsumeSharedUrl()
                    }) { Text("Library", color = DeckAccent) }
                    TextButton(onClick = {
                        repository.addToQueue(sharedUrl, "")
                        onConsumeSharedUrl()
                    }) { Text("Queue", color = DeckText) }
                    TextButton(onClick = {
                        repository.toggleWatchLater(sharedUrl, "")
                        onConsumeSharedUrl()
                    }) { Text("Later", color = DeckTextMuted) }
                }
            },
            dismissButton = {
                TextButton(onClick = onConsumeSharedUrl) { Text("Close", color = DeckTextMuted) }
            }
        )
    }
}

@Composable
fun NowPlayingMiniBar(
    np: NowPlayingState,
    onOpen: () -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val pct = if (np.durationSec > 0L) (np.resumeSec.toFloat() / np.durationSec.toFloat()).coerceIn(0f, 1f) else 0f
    Surface(
        color = DeckSurfaceHigh,
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, DeckBorder)
            .clickable(onClick = onOpen)
    ) {
        Column {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                ChannelPlatformAvatar(
                    channelName = np.title,
                    platform = np.platform,
                    avatarUrl = np.thumbUrl,
                    size = 34.dp,
                    ringColor = DeckSurfaceHigh
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(np.title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(
                        buildString {
                            append(np.subtitle.ifBlank { "Now Playing" })
                            if (np.resumeSec > 5L) append(" · ").append(formatShortTime(np.resumeSec))
                        },
                        fontSize = 11.sp,
                        color = DeckTextMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
                IconButton(onClick = onOpen, modifier = Modifier.size(34.dp)) {
                    Icon(Icons.Default.PlayArrow, contentDescription = "Resume", tint = DeckGreen)
                }
                IconButton(onClick = onDismiss, modifier = Modifier.size(34.dp)) {
                    Icon(Icons.Default.Close, contentDescription = "Dismiss", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                }
            }
            if (pct > 0f) {
                LinearProgressIndicator(
                    progress = { pct },
                    color = DeckAccent,
                    trackColor = DeckSurface,
                    modifier = Modifier.fillMaxWidth().height(2.dp)
                )
            }
        }
    }
}
