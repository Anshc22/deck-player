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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.PlaylistAdd
import androidx.compose.material.icons.filled.PlaylistPlay
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.HistoryStatsSummary
import app.deck.player.data.SavedMediaItem
import app.deck.player.player.WebMediaActivity
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckAmber
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckRed
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import kotlinx.coroutines.launch

@Composable
fun SavedScreen(
    state: DeckUiState,
    repository: DeckRepository,
    initialSection: Int = 0,
    onOpenSearch: () -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var section by rememberSaveable { mutableIntStateOf(initialSection) }
    var favLiveOnly by rememberSaveable { mutableStateOf(false) }
    var listQuery by rememberSaveable { mutableStateOf("") }
    var listSort by rememberSaveable { mutableStateOf("added_newest") } // added_newest | added_oldest | newest | oldest | alpha | alpha_desc | unwatched
    var groupByChannel by rememberSaveable { mutableStateOf(false) }
    var collapsedGroups by remember { mutableStateOf(setOf<String>()) }
    var showAddDialog by remember { mutableStateOf(false) }
    var showNewPlaylistDialog by remember { mutableStateOf(false) }
    var playlistPickerItem by remember { mutableStateOf<SavedMediaItem?>(null) }
    var histQuery by rememberSaveable { mutableStateOf("") }

    val favUrls = remember(state.favorites) { state.favorites.map { it.url.lowercase() }.toSet() }

    val sections = remember(state) {
        listOf(
            "Library (${state.library.size})",
            "Queue (${state.queue.size})",
            "Favorites (${state.favorites.size})",
            "Watch Later (${state.watchLater.size})",
            "Playlists (${state.playlists.size})",
            "Moments (${state.moments.size})",
            "History (${state.history.size})"
        )
    }

    fun itemUploadTs(it: SavedMediaItem): Long = if (it.publishedAt > 0L) it.publishedAt else it.addedAt

    fun filterAndSortIndexed(src: List<SavedMediaItem>): List<IndexedValue<SavedMediaItem>> {
        val q = listQuery.trim().lowercase()
        val f = src.withIndex().filter { (_, it) ->
            q.isEmpty() || it.title.lowercase().contains(q) || it.subtitle.lowercase().contains(q) || it.platform.lowercase().contains(q)
        }
        return when (listSort) {
            "added_newest" -> f.sortedWith(
                compareByDescending<IndexedValue<SavedMediaItem>> { it.value.addedAt }
                    .thenByDescending { it.index }
            )
            "added_oldest" -> f.sortedWith(
                compareBy<IndexedValue<SavedMediaItem>> { it.value.addedAt.let { t -> if (t > 0L) t else Long.MAX_VALUE } }
                    .thenBy { it.index }
            )
            "newest" -> f.sortedWith(
                compareByDescending<IndexedValue<SavedMediaItem>> { itemUploadTs(it.value) }
                    .thenBy { it.value.title.lowercase() }
            )
            "oldest" -> f.sortedWith(
                compareBy<IndexedValue<SavedMediaItem>> { itemUploadTs(it.value).let { t -> if (t > 0L) t else Long.MAX_VALUE } }
                    .thenBy { it.value.title.lowercase() }
            )
            "alpha", "title" -> f.sortedBy { it.value.title.lowercase() }
            "alpha_desc" -> f.sortedByDescending { it.value.title.lowercase() }
            "unwatched" -> f.filterNot { it.value.watched }
            else -> f
        }
    }

    fun filterAndSort(src: List<SavedMediaItem>): List<SavedMediaItem> =
        filterAndSortIndexed(src).map { it.value }

    fun groupAndSort(src: List<SavedMediaItem>): List<Pair<String, List<SavedMediaItem>>> {
        val sortedItems = filterAndSortIndexed(src)
        val grouped = sortedItems.groupBy { it.value.subtitle.ifBlank { it.value.platform.replaceFirstChar { c -> c.uppercase() } } }
        val entries = grouped.entries.map { it.key to it.value }
        val ordered = when (listSort) {
            "added_newest" -> entries.sortedWith(
                compareByDescending<Pair<String, List<IndexedValue<SavedMediaItem>>>> { (_, list) -> list.maxOfOrNull { it.value.addedAt } ?: 0L }
                    .thenByDescending { (_, list) -> list.maxOfOrNull { it.index } ?: -1 }
                    .thenBy { it.first.lowercase() }
            )
            "added_oldest" -> entries.sortedWith(
                compareBy<Pair<String, List<IndexedValue<SavedMediaItem>>>> { (_, list) -> list.map { it.value.addedAt }.filter { it > 0L }.minOrNull() ?: Long.MAX_VALUE }
                    .thenBy { (_, list) -> list.minOfOrNull { it.index } ?: Int.MAX_VALUE }
                    .thenBy { it.first.lowercase() }
            )
            "newest" -> entries.sortedWith(
                compareByDescending<Pair<String, List<IndexedValue<SavedMediaItem>>>> { (_, list) -> list.maxOfOrNull { itemUploadTs(it.value) } ?: 0L }
                    .thenBy { it.first.lowercase() }
            )
            "oldest" -> entries.sortedWith(
                compareBy<Pair<String, List<IndexedValue<SavedMediaItem>>>> { (_, list) -> list.map { itemUploadTs(it.value) }.filter { it > 0L }.minOrNull() ?: Long.MAX_VALUE }
                    .thenBy { it.first.lowercase() }
            )
            "alpha_desc" -> entries.sortedByDescending { it.first.lowercase() }
            else -> entries.sortedBy { it.first.lowercase() }
        }
        return ordered.map { (name, list) -> name to list.map { it.value } }
    }

    val filteredHistory = remember(state.history, histQuery) {
        val q = histQuery.trim().lowercase()
        if (q.isEmpty()) state.history
        else state.history.filter { it.title.lowercase().contains(q) || it.channel.lowercase().contains(q) }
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
                IconButton(onClick = onOpenSearch) {
                    Icon(Icons.Default.Search, contentDescription = "Search", tint = DeckText)
                }
                if (section == 2) {
                    if (state.checkingLive) {
                        CircularProgressIndicator(color = DeckAccent, strokeWidth = 2.dp, modifier = Modifier.size(20.dp))
                    } else {
                        IconButton(onClick = { scope.launch { repository.refreshLiveStatus() } }) {
                            Icon(Icons.Default.Refresh, contentDescription = "Check live status", tint = DeckAccent)
                        }
                    }
                }
                IconButton(onClick = { if (section == 4) showNewPlaylistDialog = true else showAddDialog = true }) {
                    Icon(Icons.Default.Add, contentDescription = "Add", tint = DeckAccent)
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

        if (section in 0..3) {
            item(key = "list_search_sort", contentType = "search") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = listQuery,
                        onValueChange = { listQuery = it },
                        placeholder = { Text("Filter by title, channel, or platform…", fontSize = 13.sp) },
                        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = DeckTextMuted) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = DeckAccent,
                            unfocusedBorderColor = DeckBorder,
                            focusedTextColor = DeckText,
                            unfocusedTextColor = DeckText,
                            focusedContainerColor = DeckSurface,
                            unfocusedContainerColor = DeckSurface
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (section == 2) {
                            val liveCount = state.favorites.count { state.liveStatus[it.url.lowercase()]?.isLive == true }
                            item(key = "fav_live_chip") {
                                FilterChip(
                                    selected = favLiveOnly,
                                    onClick = { favLiveOnly = !favLiveOnly },
                                    label = { Text("Live only ($liveCount)", fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckRed.copy(alpha = 0.2f), selectedLabelColor = DeckRed)
                                )
                            }
                        }
                        if (section == 0 || section == 1 || section == 3) {
                            item(key = "group_toggle") {
                                FilterChip(
                                    selected = groupByChannel,
                                    onClick = { groupByChannel = !groupByChannel },
                                    label = { Text(if (groupByChannel) "Grouped" else "Group", fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                )
                            }
                        }
                        listOf(
                            "added_newest" to "Newest added",
                            "added_oldest" to "Earliest added",
                            "newest" to "Newest uploaded",
                            "oldest" to "Oldest uploaded",
                            "alpha" to "A → Z",
                            "alpha_desc" to "Z → A",
                            "unwatched" to "Unwatched"
                        ).forEach { (id, lbl) ->
                            if (section == 2 && id == "unwatched") return@forEach
                            item(key = "sort-$id") {
                                FilterChip(
                                    selected = listSort == id,
                                    onClick = { listSort = id },
                                    label = { Text(lbl, fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckSurfaceHigh, selectedLabelColor = DeckAccent)
                                )
                            }
                        }
                    }
                }
            }
        }

        when (section) {
            0 -> if (groupByChannel) {
                val groups = groupAndSort(state.library)
                if (groups.isEmpty()) item(key = "lib_empty_g") { EmptyCard("Your synced Library is empty.") }
                groups.forEach { (gName, gItems) ->
                    val closed = gName in collapsedGroups
                    item(key = "lib_g_$gName", contentType = "group_hdr") {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = DeckSurfaceHigh,
                            modifier = Modifier.fillMaxWidth().clickable {
                                collapsedGroups = if (closed) collapsedGroups - gName else collapsedGroups + gName
                            }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(if (closed) "▸" else "▾", color = DeckAccent, fontSize = 13.sp, fontWeight = FontWeight.Bold)
                                Text(gName, color = DeckText, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text("${gItems.size}", color = DeckTextMuted, fontSize = 11.sp)
                            }
                        }
                    }
                    if (!closed) {
                        savedItemList(
                            items = gItems,
                            emptyLabel = "",
                            favUrls = favUrls,
                            liveMap = state.liveStatus,
                            onRemove = { repository.removeFromLibrary(it.url) },
                            onAddToPlaylist = { playlistPickerItem = it },
                            repository = repository,
                            onOpen = { repository.openEmbeddedPlayer(it.url, it.title) }
                        )
                    }
                }
            } else savedItemList(
                items = filterAndSort(state.library),
                emptyLabel = "Your synced Library is empty.",
                favUrls = favUrls,
                liveMap = state.liveStatus,
                onRemove = { repository.removeFromLibrary(it.url) },
                onAddToPlaylist = { playlistPickerItem = it },
                repository = repository,
                onOpen = { repository.openEmbeddedPlayer(it.url, it.title) }
            )
            1 -> savedItemList(
                items = filterAndSort(state.queue),
                emptyLabel = "Your Play Queue is empty.",
                favUrls = favUrls,
                liveMap = state.liveStatus,
                onRemove = { repository.removeFromQueue(it.url) },
                onAddToPlaylist = { playlistPickerItem = it },
                repository = repository,
                onOpen = { repository.openEmbeddedPlayer(it.url, it.title) }
            )
            2 -> {
                val baseFavs = if (favLiveOnly) {
                    state.favorites.filter { state.liveStatus[it.url.lowercase()]?.isLive == true }
                } else {
                    state.favorites
                }
                savedItemList(
                    items = filterAndSort(baseFavs),
                    emptyLabel = if (favLiveOnly) "No favorite channels are live right now." else "No favorites synced yet.",
                    favUrls = favUrls,
                    liveMap = state.liveStatus,
                    channelMode = true,
                    onRemove = { repository.toggleFavorite(it.url, it.title) },
                    onAddToPlaylist = { playlistPickerItem = it },
                    repository = repository,
                    onOpen = { item ->
                        val live = state.liveStatus[item.url.lowercase()]
                        val openUrl = if (live != null && live.isLive && live.platform == "youtube" && live.gameName.startsWith("http")) {
                            live.gameName
                        } else {
                            item.url
                        }
                        repository.openEmbeddedPlayer(openUrl, item.title)
                    }
                )
            }
            3 -> savedItemList(
                items = filterAndSort(state.watchLater),
                emptyLabel = "Watch Later is empty.",
                favUrls = favUrls,
                liveMap = state.liveStatus,
                onRemove = { repository.toggleWatchLater(it.url, it.title) },
                onAddToPlaylist = { playlistPickerItem = it },
                repository = repository,
                onOpen = { repository.openEmbeddedPlayer(it.url, it.title) }
            )
            4 -> {
                if (state.playlists.isEmpty()) {
                    item(key = "pl_empty") { EmptyCard("No playlists synced yet. Tap + above to create one.") }
                } else {
                    state.playlists.forEach { pl ->
                        item(key = "pl-hdr-${pl.name}", contentType = "section") {
                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Text("${pl.name} (${pl.items.size})", fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = DeckAccent, modifier = Modifier.weight(1f))
                                IconButton(onClick = { repository.deletePlaylist(pl.name) }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete playlist", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                        items(pl.items, key = { "pl-${pl.name}-${it.key}" }, contentType = { "saved_row" }) { it ->
                            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                Column(modifier = Modifier.weight(1f)) {
                                    CompactMediaRow(item = it) { repository.openEmbeddedPlayer(it.url, it.title) }
                                }
                                IconButton(onClick = { repository.removeFromPlaylist(pl.name, it.url) }) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Remove", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                                }
                            }
                        }
                    }
                }
            }
            5 -> {
                if (state.moments.isEmpty()) {
                    item(key = "mom_empty") {
                        EmptyCard("No saved Moments yet. Tap the flag icon inside any video player to bookmark an exact timestamp & note.")
                    }
                } else {
                    items(state.moments, key = { it.id }, contentType = { "moment_row" }) { m ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = DeckSurface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                .clickable {
                                    if (!m.episodeId.isNullOrBlank()) {
                                        val ep = repository.findEpisodeById(m.episodeId)
                                        if (ep != null) {
                                            app.deck.player.player.VideoPlayerActivity.launchEpisode(context, ep.copy(resumeSec = m.timeSec), preferLocal = true)
                                            return@clickable
                                        }
                                    }
                                    if (m.url.startsWith("http", true)) {
                                        repository.openEmbeddedPlayer(m.url, m.title, startSec = m.timeSec)
                                    }
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Surface(shape = RoundedCornerShape(8.dp), color = DeckAccent.copy(alpha = 0.16f)) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                                    ) {
                                        Icon(Icons.Default.Flag, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(13.dp))
                                        Text(formatShortTime(m.timeSec), fontSize = 11.sp, fontWeight = FontWeight.Bold, color = DeckAccent)
                                    }
                                }
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(m.note.ifBlank { m.title }, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    Text(
                                        listOf(m.title, m.channel).filter { it.isNotBlank() }.distinct().joinToString(" · "),
                                        fontSize = 11.sp,
                                        color = DeckTextMuted,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                IconButton(onClick = { repository.deleteMoment(m.id) }, modifier = Modifier.size(30.dp)) {
                                    Icon(Icons.Default.DeleteOutline, contentDescription = "Delete moment", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
                                }
                            }
                        }
                    }
                }
            }
            6 -> {
                if (state.historyStats.totalWatchMs > 0L) {
                    item(key = "hist_stats", contentType = "stats") {
                        HistoryStatsCard(stats = state.historyStats)
                    }
                }
                item(key = "hist_search", contentType = "search") {
                    OutlinedTextField(
                        value = histQuery,
                        onValueChange = { histQuery = it },
                        placeholder = { Text("Search watch history…", fontSize = 13.sp) },
                        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
                        singleLine = true,
                        shape = RoundedCornerShape(12.dp),
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = DeckAccent,
                            unfocusedBorderColor = DeckBorder,
                            focusedContainerColor = DeckSurface,
                            unfocusedContainerColor = DeckSurface
                        ),
                        modifier = Modifier.fillMaxWidth()
                    )
                }
                if (filteredHistory.isEmpty()) {
                    item(key = "hist_empty") { EmptyCard("No watch history entries match.") }
                } else {
                    items(filteredHistory, key = { "hist-${it.key}" }, contentType = { "hist_row" }) { h ->
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = DeckSurface,
                            modifier = Modifier
                                .fillMaxWidth()
                                .border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                                .clickable {
                                    if (!h.url.startsWith("file:", ignoreCase = true)) {
                                        repository.openEmbeddedPlayer(h.url, h.title)
                                    }
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                ChannelPlatformAvatar(
                                    channelName = h.channel.ifBlank { h.title },
                                    platform = h.platform,
                                    avatarUrl = h.avatarUrl,
                                    size = 36.dp,
                                    ringColor = DeckSurface
                                )
                                Column(modifier = Modifier.weight(1f)) {
                                    Text(h.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                    val sub = listOf(
                                        h.channel,
                                        h.platform.replaceFirstChar { it.uppercase() },
                                        if (h.watchMs > 60_000L) formatDurationMs(h.watchMs) else ""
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
                        label = { Text("Title (auto-fetched for YouTube)") },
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

    if (showNewPlaylistDialog) {
        var plName by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showNewPlaylistDialog = false },
            containerColor = DeckSurface,
            titleContentColor = DeckText,
            textContentColor = DeckText,
            title = { Text("New Playlist") },
            text = {
                OutlinedTextField(
                    value = plName,
                    onValueChange = { plName = it },
                    label = { Text("Playlist name") },
                    singleLine = true
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    if (plName.isNotBlank()) {
                        repository.createPlaylist(plName)
                        showNewPlaylistDialog = false
                    }
                }) { Text("Create", color = DeckAccent) }
            },
            dismissButton = {
                TextButton(onClick = { showNewPlaylistDialog = false }) { Text("Cancel", color = DeckTextMuted) }
            }
        )
    }
    val plTarget = playlistPickerItem
    if (plTarget != null) {
        AlertDialog(
            onDismissRequest = { playlistPickerItem = null },
            containerColor = DeckSurface,
            titleContentColor = DeckText,
            textContentColor = DeckText,
            title = { Text("Add to Playlist") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (state.playlists.isEmpty()) {
                        Text("No playlists yet. Create one in Playlists tab.", fontSize = 12.sp, color = DeckTextMuted)
                    } else {
                        state.playlists.forEach { pl ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = DeckSurfaceHigh,
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable {
                                        repository.addToPlaylist(pl.name, plTarget.url, plTarget.title)
                                        playlistPickerItem = null
                                    }
                            ) {
                                Text("${pl.name} (${pl.items.size})", fontSize = 13.sp, color = DeckText, modifier = Modifier.padding(12.dp))
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { playlistPickerItem = null }) { Text("Close", color = DeckAccent) }
            }
        )
    }
}

@Composable
private fun HistoryStatsCard(stats: HistoryStatsSummary) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
    ) {
        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("Watch Stats", fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = DeckText, modifier = Modifier.weight(1f))
                Text("${formatDurationMs(stats.totalWatchMs)} · ${stats.totalEntries} items", fontSize = 12.sp, color = DeckAccent, fontWeight = FontWeight.SemiBold)
            }
            if (stats.platformMs.isNotEmpty() && stats.totalWatchMs > 0L) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(stats.platformMs.entries.toList(), key = { "pm-${it.key}" }) { (plat, ms) ->
                        val pct = ((ms * 100L) / stats.totalWatchMs.coerceAtLeast(1L)).toInt()
                        Surface(shape = RoundedCornerShape(8.dp), color = DeckSurfaceHigh) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 5.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                PlatformIcon(platform = plat, size = 12.dp)
                                Text("${plat.replaceFirstChar { it.uppercase() }} $pct%", fontSize = 11.sp, color = DeckText, fontWeight = FontWeight.Medium)
                            }
                        }
                    }
                }
            }
            val maxChan = stats.topChannels.firstOrNull()?.watchMs?.coerceAtLeast(1L) ?: 1L
            stats.topChannels.forEach { ch ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    ChannelPlatformAvatar(
                        channelName = ch.name,
                        platform = ch.platform,
                        avatarUrl = ch.avatarUrl,
                        size = 28.dp,
                        ringColor = DeckSurface
                    )
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Row(modifier = Modifier.fillMaxWidth()) {
                            Text(ch.name, fontSize = 12.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                            Text(formatDurationMs(ch.watchMs), fontSize = 11.sp, color = DeckTextMuted)
                        }
                        LinearProgressIndicator(
                            progress = { (ch.watchMs.toFloat() / maxChan.toFloat()).coerceIn(0.04f, 1f) },
                            color = DeckGreen,
                            trackColor = DeckSurfaceHigh,
                            modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp))
                        )
                    }
                }
            }
        }
    }
}

private fun androidx.compose.foundation.lazy.LazyListScope.savedItemList(
    items: List<SavedMediaItem>,
    emptyLabel: String,
    favUrls: Set<String>,
    liveMap: Map<String, app.deck.player.data.LiveChannelStatus>,
    channelMode: Boolean = false,
    onRemove: (SavedMediaItem) -> Unit,
    onAddToPlaylist: (SavedMediaItem) -> Unit = {},
    repository: DeckRepository,
    onOpen: (SavedMediaItem) -> Unit
) {
    if (items.isEmpty()) {
        item(key = "empty-$emptyLabel") { EmptyCard(emptyLabel) }
        return
    }
    items(items, key = { it.key + it.url }, contentType = { "saved_item" }) { item ->
        val live = liveMap[item.url.lowercase()]?.takeIf { it.isLive }
        val isFav = item.url.lowercase() in favUrls
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(2.dp)
        ) {
            Column(modifier = Modifier.weight(1f)) {
                CompactMediaRow(
                    item = if (live != null) item.copy(subtitle = "${live.viewerCount} watching · ${live.streamTitle.ifBlank { item.subtitle }}") else item,
                    liveBadge = if (live != null) "LIVE" else null,
                    channelMode = channelMode,
                    avatarOverride = live?.avatarUrl ?: liveMap[item.url.lowercase()]?.avatarUrl,
                    onClick = { onOpen(item) }
                )
            }
            Column {
                if (!channelMode) {
                    IconButton(onClick = { repository.toggleWatchedOnline(item.url) }, modifier = Modifier.size(30.dp)) {
                        Icon(
                            if (item.watched) Icons.Default.CheckCircle else Icons.Default.RadioButtonUnchecked,
                            contentDescription = "Watched",
                            tint = if (item.watched) DeckGreen else DeckTextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                    }
                    IconButton(onClick = { onAddToPlaylist(item) }, modifier = Modifier.size(30.dp)) {
                        Icon(Icons.Default.PlaylistPlay, contentDescription = "Add to Playlist", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
                    }
                } else {
                    IconButton(onClick = { repository.toggleFavorite(item.url, item.title) }, modifier = Modifier.size(32.dp)) {
                        Icon(
                            if (isFav) Icons.Default.Star else Icons.Default.StarBorder,
                            contentDescription = "Favorite",
                            tint = if (isFav) DeckAmber else DeckTextMuted,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
                IconButton(onClick = { repository.addToQueue(item.url, item.title) }, modifier = Modifier.size(30.dp)) {
                    Icon(Icons.Default.PlaylistAdd, contentDescription = "Queue", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
                }
                IconButton(onClick = { onRemove(item) }, modifier = Modifier.size(30.dp)) {
                    Icon(Icons.Default.DeleteOutline, contentDescription = "Remove", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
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
        modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
    ) {
        Text(text, fontSize = 13.sp, color = DeckTextMuted, modifier = Modifier.padding(18.dp))
    }
}

private fun formatDurationMs(ms: Long): String {
    val mins = (ms / 60_000L).coerceAtLeast(1L)
    val h = mins / 60L
    val m = mins % 60L
    return if (h > 0L) "${h}h ${m}m" else "${m}m"
}
