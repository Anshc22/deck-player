package app.deck.player.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bookmarks
import androidx.compose.material.icons.filled.CloudSync
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Tv
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.deck.player.data.DeckRepository
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted

private data class NavTab(val label: String, val icon: ImageVector)

@Composable
fun DeckRootScreen(repository: DeckRepository) {
    val state by repository.uiState.collectAsStateWithLifecycle()
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }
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
            NavTab("TV & PCs", Icons.Default.Tv),
            NavTab("Saved", Icons.Default.Bookmarks),
            NavTab("Sync", Icons.Default.CloudSync)
        )
    }

    Scaffold(
        containerColor = DeckBg,
        snackbarHost = { SnackbarHost(snackHost) },
        bottomBar = {
            NavigationBar(
                containerColor = DeckSurface,
                contentColor = DeckText
            ) {
                tabs.forEachIndexed { index, tab ->
                    NavigationBarItem(
                        selected = selectedTab == index,
                        onClick = { selectedTab = index },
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
    ) { innerPadding ->
        Box(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
        ) {
            when (selectedTab) {
                0 -> HomeScreen(
                    state = state,
                    repository = repository,
                    onJumpToTab = { selectedTab = it }
                )
                1 -> TvLibraryScreen(
                    state = state,
                    repository = repository
                )
                2 -> SavedScreen(
                    state = state,
                    repository = repository
                )
                3 -> AccountSyncScreen(
                    state = state,
                    repository = repository
                )
            }
        }
    }
}
