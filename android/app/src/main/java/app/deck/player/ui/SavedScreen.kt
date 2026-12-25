package app.deck.player.ui

import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.PlaylistAdd
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.SavedMediaItem
import app.deck.player.player.WebMediaActivity
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted

@Composable
fun SavedScreen(
    state: DeckUiState,
    repository: DeckRepository
) {
    val context = LocalContext.current
    var section by rememberSaveable { mutableIntStateOf(0) }
    var showAddDialog by remember { mutableStateOf(false) }

    val sections = remember(state) {
        listOf(
            "Library (${state.library.size})",
            "Queue (${state.queue.size})",
            "Favorites (${state.favorites.size})",
            "Watch Later (${state.watchLater.size})",
            "Playlists (${state.playlists.size})",
            "History (${state.history.size})"
        )
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item(key = "saved_hdr", contentType = "header") {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Saved & History", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = DeckText)
                    Text("Synced across your Deck devices", fontSize = 12.sp, color = DeckTextMuted)
                }
                IconButton(onClick = { showAddDialog = true }) {
                    Icon(Icons.Default.Add, contentDescription = "Add link", tint = DeckAccent)
                }
            }
        }

        item(key = "saved_tabs", contentType = "tabs") {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(sections.size, key = { it }) { idx ->
                    FilterChip(
                        selected = section == idx,
                        onClick = { section = idx },
                        label = { Text(sections[idx], fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                            selectedLabelColor = DeckAccent
                        )
                    )
                }
            }
        }

        when (section) {
            0 -> savedItemList(
                items = state.library,
                emptyLabel = "Your synced Library is empty.",
                allowRemoveFromLibrary = true,
                repository = repository,
                onOpen = { WebMediaActivity.launch(context, it.url, it.title) }
            )
            1 -> savedItemList(
                items = state.queue,
                emptyLabel = "Your Play Queue is empty.",
                allowRemoveFromLibrary = false,
                repository = repository,
                onOpen = { WebMediaActivity.launch(context, it.url, it.title) }
            )
            2 -> savedItemList(
                items = state.favorites,
                emptyLabel = "No favorites synced yet.",
                allowRemoveFromLibrary = false,
                repository = repository,
                onOpen = { WebMediaActivity.launch(context, it.url, it.title) }
            )
            3 -> savedItemList(
                items = state.watchLater,
                emptyLabel = "Watch Later is empty.",
                allowRemoveFromLibrary = false,
                repository = repository,
                onOpen = { WebMediaActivity.launch(context, it.url, it.title) }
            )
            4 -> {
                if (state.playlists.isEmpty()) {
                    item(key = "pl_empty") { EmptyCard("No playlists synced yet.") }
                } else {
                    state.playlists.forEach { pl ->
                        item(key = "pl-hdr-${pl.name}", contentType = "section") {
                            Text("${pl.name} (${pl.items.size})", fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = DeckAccent)
                        }
                        items(pl.items, key = { "pl-${pl.name}-${it.key}" }, contentType = { "saved_row" }) { it ->
                            CompactMediaRow(item = it) {
                                WebMediaActivity.launch(context, it.url, it.title)
                            }
                        }
                    }
                }
            }
            5 -> {
                if (state.history.isEmpty()) {
                    item(key = "hist_empty") { EmptyCard("No watch history synced yet.") }
                } else {
                    items(state.history, key = { "hist-${it.key}" }, contentType = { "hist_row" }) { h ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = DeckSurface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                .clickable {
                                    if (!h.url.startsWith("file:", ignoreCase = true)) {
                                        WebMediaActivity.launch(context, h.url, h.title)
                                    }
                                }
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text(h.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                val sub = listOf(
                                    h.channel,
                                    h.platform.replaceFirstChar { it.uppercase() },
                                    if (h.watchMs > 60_000L) "${h.watchMs / 60_000L} min" else ""
                                ).filter { it.isNotBlank() }.joinToString(" · ")
                                if (sub.isNotBlank()) {
                                    Spacer(Modifier.height(2.dp))
                                    Text(sub, fontSize = 11.sp, color = DeckTextMuted)
                                }
                            }
                        }
                    }
                }
            }
        }

        item(key = "saved_bottom") { Spacer(Modifier.height(12.dp)) }
    }

    if (showAddDialog) {
        var urlInput by remember { mutableStateOf("") }
        var titleInput by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAddDialog = false },
            containerColor = DeckSurface,
            titleContentColor = DeckText,
            textContentColor = DeckText,
            title = { Text("Add link to Library") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = { Text("URL (YouTube, Twitch, Kick…)") },
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = titleInput,
                        onValueChange = { titleInput = it },
                        label = { Text("Title (optional)") },
                        singleLine = true
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    if (urlInput.isNotBlank()) {
                        repository.addOnlineItemToLibrary(urlInput, titleInput)
                        showAddDialog = false
                    }
                }) { Text("Save", color = DeckAccent) }
            },
            dismissButton = {
                TextButton(onClick = { showAddDialog = false }) { Text("Cancel", color = DeckTextMuted) }
            }
        )
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.savedItemList(
    items: List<SavedMediaItem>,
    emptyLabel: String,
    allowRemoveFromLibrary: Boolean,
    repository: DeckRepository,
    onOpen: (SavedMediaItem) -> Unit
) {
    if (items.isEmpty()) {
        item(key = "empty-$emptyLabel") { EmptyCard(emptyLabel) }
        return
    }
    items(items, key = { it.key + it.url }, contentType = { "saved_item" }) { item ->
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Column(modifier = Modifier.weight(1f)) {
                CompactMediaRow(item = item, onClick = { onOpen(item) })
            }
            Column {
                IconButton(onClick = { repository.addToQueue(item.url, item.title) }) {
                    Icon(Icons.Default.PlaylistAdd, contentDescription = "Add to Queue", tint = DeckTextMuted)
                }
                if (allowRemoveFromLibrary) {
                    IconButton(onClick = { repository.removeFromLibrary(item.url) }) {
                        Icon(Icons.Default.DeleteOutline, contentDescription = "Remove", tint = DeckTextMuted)
                    }
                }
            }
        }
    }
}

@Composable
private fun EmptyCard(text: String) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
    ) {
        Text(text, fontSize = 13.sp, color = DeckTextMuted, modifier = Modifier.padding(18.dp))
    }
}
