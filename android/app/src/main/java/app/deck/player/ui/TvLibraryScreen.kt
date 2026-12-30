package app.deck.player.ui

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.DownloadDone
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.ModalBottomSheet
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.DownloadTaskState
import app.deck.player.data.OnlineLanPeer
import app.deck.player.data.TvEpisodeItem
import app.deck.player.data.TvShowGroup
import app.deck.player.player.VideoPlayerActivity
import app.deck.player.service.LanDownloadService
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckRed
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.launch

@Composable
fun TvLibraryScreen(
    state: DeckUiState,
    repository: DeckRepository,
    onOpenSearch: () -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var query by rememberSaveable { mutableStateOf("") }
    var offlineOnly by rememberSaveable { mutableStateOf(false) }
    var selectedShowKey by rememberSaveable { mutableStateOf<String?>(null) }
    var editingPeer by remember { mutableStateOf<OnlineLanPeer?>(null) }

    val activeTransfers = remember(state.downloads) {
        state.downloads.values.filter { it.status == "starting" || it.status == "downloading" }
    }

    val filteredShows = remember(state.shows, query, offlineOnly) {
        val q = query.trim().lowercase()
        state.shows.filter { s ->
            (!offlineOnly || s.localCount > 0) &&
                (q.isEmpty() || s.name.lowercase().contains(q) || s.episodes.any { it.title.lowercase().contains(q) })
        }
    }

    val filteredMovies = remember(state.movies, query, offlineOnly) {
        val q = query.trim().lowercase()
        state.movies.filter { m ->
            (!offlineOnly || m.localPath != null) &&
                (q.isEmpty() || m.title.lowercase().contains(q) || m.fileName.lowercase().contains(q))
        }
    }

    val showPairs = remember(filteredShows) { filteredShows.chunked(2) }
    val selectedShow = remember(state.shows, selectedShowKey) {
        state.shows.firstOrNull { it.key == selectedShowKey }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "tv_hdr", contentType = "header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("TV & PC Libraries", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = DeckText)
                    val onlineCount = state.peers.count { it.online }
                    Text(
                        "$onlineCount PC online · ${state.shows.size} shows · ${state.movies.size} movies",
                        fontSize = 12.sp,
                        color = DeckTextMuted
                    )
                }
                IconButton(onClick = onOpenSearch) {
                    Icon(Icons.Default.Search, contentDescription = "Search", tint = DeckText)
                }
                if (state.probingPeers) {
                    CircularProgressIndicator(
                        color = DeckAccent,
                        strokeWidth = 2.dp,
                        modifier = Modifier.size(22.dp).padding(end = 4.dp)
                    )
                } else {
                    IconButton(onClick = { scope.launch { repository.probeLanPeers() } }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh PCs", tint = DeckAccent)
                    }
                }
            }
        }

        // Peer status chips (tap to rename or remove offline PC)
        if (state.peers.isNotEmpty()) {
            item(key = "peer_chips", contentType = "peers") {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(state.peers, key = { it.peerId }, contentType = { "peer_chip" }) { peer ->
                        Surface(
                            shape = RoundedCornerShape(20.dp),
                            color = if (peer.online) DeckGreen.copy(alpha = 0.14f) else DeckSurface,
                            modifier = Modifier
                                .border(
                                    1.dp,
                                    if (peer.online) DeckGreen.copy(alpha = 0.45f) else DeckBorder,
                                    RoundedCornerShape(20.dp)
                                )
                                .clickable { editingPeer = peer }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(8.dp)
                                        .clip(CircleShape)
                                        .background(if (peer.online) DeckGreen else DeckTextMuted)
                                )
                                Text(
                                    if (peer.online) "${peer.displayName} (${peer.fileCount})" else "${peer.displayName} · Offline",
                                    fontSize = 12.sp,
                                    color = if (peer.online) DeckText else DeckTextMuted
                                )
                                Icon(Icons.Default.Edit, contentDescription = "Edit PC", tint = DeckTextMuted, modifier = Modifier.size(12.dp))
                            }
                        }
                    }
                }
            }
        }

        // Active transfers banner
        if (activeTransfers.isNotEmpty()) {
            item(key = "active_xfer", contentType = "transfers") {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = DeckSurface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, DeckAccent.copy(alpha = 0.5f), RoundedCornerShape(14.dp))
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Active Downloads (${activeTransfers.size})", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = DeckAccent)
                        activeTransfers.forEach { dl ->
                            TransferRow(dl = dl, onCancel = { repository.downloadManager.cancel(dl.transferId) })
                        }
                    }
                }
            }
        }

        // Search & Offline filter
        item(key = "search_bar", contentType = "search") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Filter shows or movies…", fontSize = 13.sp) },
                    leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
                    singleLine = true,
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = DeckAccent,
                        unfocusedBorderColor = DeckBorder,
                        focusedContainerColor = DeckSurface,
                        unfocusedContainerColor = DeckSurface
                    ),
                    modifier = Modifier.weight(1f)
                )
                FilterChip(
                    selected = offlineOnly,
                    onClick = { offlineOnly = !offlineOnly },
                    label = { Text("Offline", fontSize = 12.sp) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                        selectedLabelColor = DeckAccent
                    )
                )
            }
        }

        if (filteredShows.isEmpty() && filteredMovies.isEmpty()) {
            item(key = "empty_tv", contentType = "empty") {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = DeckSurface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, DeckBorder, RoundedCornerShape(16.dp))
                ) {
                    Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("No PC library files visible yet", fontWeight = FontWeight.SemiBold, color = DeckText)
                        Text(
                            "1. Link your Cloud Sync account in the Sync tab.\n2. Keep Deck open on your PC on the same Wi-Fi (or Tailscale).\n3. Tap Refresh above to discover your PCs and stream or save episodes.",
                            fontSize = 13.sp,
                            color = DeckTextMuted
                        )
                    }
                }
            }
        }

        if (showPairs.isNotEmpty()) {
            item(key = "shows_title", contentType = "section") {
                Text("TV Shows (${filteredShows.size})", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = DeckText)
            }
            items(showPairs, key = { pair -> pair.joinToString("|") { it.key } }, contentType = { "show_pair" }) { pair ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    ShowPosterCard(
                        show = pair[0],
                        modifier = Modifier.weight(1f),
                        onClick = { selectedShowKey = pair[0].key }
                    )
                    if (pair.size > 1) {
                        ShowPosterCard(
                            show = pair[1],
                            modifier = Modifier.weight(1f),
                            onClick = { selectedShowKey = pair[1].key }
                        )
                    } else {
                        Spacer(Modifier.weight(1f))
                    }
                }
            }
        }

        if (filteredMovies.isNotEmpty()) {
            val moviePairs = filteredMovies.chunked(2)
            item(key = "movies_title", contentType = "section") {
                Text("Movies & Local Videos (${filteredMovies.size})", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = DeckText)
            }
            items(moviePairs, key = { pair -> "movpair-" + pair.joinToString("|") { it.id + it.fileName } }, contentType = { "movie_pair" }) { pair ->
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    MoviePosterCard(
                        mov = pair[0],
                        modifier = Modifier.weight(1f),
                        onPlay = { VideoPlayerActivity.launchEpisode(context, pair[0], preferLocal = true) },
                        onDownload = { LanDownloadService.startDownload(context, pair[0].id) }
                    )
                    if (pair.size > 1) {
                        MoviePosterCard(
                            mov = pair[1],
                            modifier = Modifier.weight(1f),
                            onPlay = { VideoPlayerActivity.launchEpisode(context, pair[1], preferLocal = true) },
                            onDownload = { LanDownloadService.startDownload(context, pair[1].id) }
                        )
                    } else {
                        Spacer(Modifier.weight(1f))
                    }
                }
            }
        }

        item(key = "tv_bottom") { Spacer(Modifier.height(12.dp)) }
    }

    // Rename or Remove PC peer dialog
    editingPeer?.let { peer ->
        var aliasInput by remember(peer.peerId) { mutableStateOf(peer.displayName) }
        AlertDialog(
            onDismissRequest = { editingPeer = null },
            containerColor = DeckSurface,
            titleContentColor = DeckText,
            textContentColor = DeckText,
            title = { Text("Manage PC: ${peer.displayName}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        if (peer.online) "Online at ${peer.ip}:${peer.port} · ${peer.fileCount} files" else peer.error.ifBlank { "Offline" },
                        fontSize = 12.sp,
                        color = if (peer.online) DeckGreen else DeckTextMuted
                    )
                    OutlinedTextField(
                        value = aliasInput,
                        onValueChange = { aliasInput = it },
                        label = { Text("Custom PC Name (syncs across devices)") },
                        singleLine = true
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    repository.renamePeer(peer.peerId, peer.deviceName, aliasInput)
                    editingPeer = null
                }) { Text("Save Name", color = DeckAccent) }
            },
            dismissButton = {
                Row {
                    if (!peer.online) {
                        TextButton(onClick = {
                            repository.removeOfflinePeer(peer.peerId)
                            editingPeer = null
                        }) { Text("Remove", color = DeckRed) }
                    }
                    TextButton(onClick = { editingPeer = null }) { Text("Close", color = DeckTextMuted) }
                }
            }
        )
    }

    // Show detail modal sheet with seasons, batch Save Season button & episodes
    if (selectedShow != null) {
        var selectedSeason by remember(selectedShow.key) { mutableIntStateOf(selectedShow.seasons.firstOrNull() ?: 1) }
        val seasonEps = remember(selectedShow.episodes, selectedSeason) {
            selectedShow.episodes.filter { it.season == selectedSeason }
        }
        val missingInSeason = remember(seasonEps) {
            seasonEps.filter { it.localPath == null && !it.streamUrl.isNullOrBlank() }
        }

        ModalBottomSheet(
            onDismissRequest = { selectedShowKey = null },
            containerColor = Color(0xFF10141C),
            contentColor = DeckText
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(selectedShow.name, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = DeckText)
                        val metaLine = buildString {
                            append("${selectedShow.episodes.size} episodes")
                            if (selectedShow.localCount > 0) append(" · ${selectedShow.localCount} offline")
                            if (selectedShow.onlinePeerNames.isNotEmpty()) append(" · On ${selectedShow.onlinePeerNames.joinToString(", ")}")
                        }
                        Text(metaLine, fontSize = 12.sp, color = DeckTextMuted)
                    }
                    if (missingInSeason.isNotEmpty()) {
                        TextButton(onClick = {
                            LanDownloadService.startBatchDownload(context, missingInSeason.map { it.id })
                            repository.postSnack("Queued ${missingInSeason.size} episode(s) for offline download.")
                        }) {
                            Icon(Icons.Default.Download, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Save S$selectedSeason (${missingInSeason.size})", color = DeckAccent, fontSize = 12.sp)
                        }
                    }
                }
                if (!selectedShow.summary.isNullOrBlank()) {
                    Spacer(Modifier.height(6.dp))
                    Text(selectedShow.summary, fontSize = 12.sp, color = DeckTextMuted, maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
                Spacer(Modifier.height(10.dp))
                if (selectedShow.seasons.size > 1) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(selectedShow.seasons, key = { it }) { s ->
                            FilterChip(
                                selected = selectedSeason == s,
                                onClick = { selectedSeason = s },
                                label = { Text("Season $s", fontSize = 12.sp) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = DeckAccent.copy(alpha = 0.22f),
                                    selectedLabelColor = DeckAccent
                                )
                            )
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                }
                LazyColumn(
                    modifier = Modifier.fillMaxWidth().height(420.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                    contentPadding = PaddingValues(bottom = 24.dp)
                ) {
                    items(seasonEps, key = { it.id + it.fileName }, contentType = { "ep_sheet" }) { ep ->
                        val dl = state.downloads.values.firstOrNull {
                            it.fileId == ep.id && (it.status == "starting" || it.status == "downloading")
                        }
                        EpisodeRow(
                            ep = ep,
                            activeDownload = dl,
                            onPlay = { VideoPlayerActivity.launchEpisode(context, ep, preferLocal = true) },
                            onDownload = { LanDownloadService.startDownload(context, ep.id) },
                            onCancelDownload = { dl?.let { repository.downloadManager.cancel(it.transferId) } },
                            onDeleteOffline = { ep.localPath?.let { p -> scope.launch { repository.deleteDownload(p) } } },
                            onToggleWatched = { repository.toggleWatched(ep.originUrl, ep.watched) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ShowPosterCard(show: TvShowGroup, modifier: Modifier, onClick: () -> Unit) {
    val context = LocalContext.current
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = modifier
            .border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(2f / 3f)
                    .background(DeckSurfaceHigh),
                contentAlignment = Alignment.Center
            ) {
                if (!show.posterUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = ImageRequest.Builder(context).data(show.posterUrl).size(360, 540).build(),
                        contentDescription = show.name,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    val monogram = show.name.split(" ").filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1).uppercase() }
                    Text(monogram, fontSize = 34.sp, fontWeight = FontWeight.Bold, color = DeckAccent.copy(alpha = 0.7f))
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                        .align(Alignment.BottomCenter)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC0B0D12))))
                )

                val badge = when {
                    show.localCount > 0 -> "${show.localCount}/${show.episodes.size} offline"
                    show.onlinePeerNames.isNotEmpty() -> "Stream · ${show.onlinePeerNames.first()}"
                    else -> "${show.episodes.size} eps"
                }
                val badgeColor = if (show.onlinePeerNames.isNotEmpty()) DeckGreen else DeckAccent
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = badgeColor.copy(alpha = 0.22f),
                    modifier = Modifier.align(Alignment.BottomStart).padding(8.dp)
                ) {
                    Text(
                        badge,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = badgeColor,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                    )
                }
            }
            Column(modifier = Modifier.padding(10.dp)) {
                Text(show.name, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("${show.episodes.size} eps · ${show.watchedCount} watched", fontSize = 11.sp, color = DeckTextMuted)
            }
        }
    }
}

@Composable
private fun MoviePosterCard(
    mov: TvEpisodeItem,
    modifier: Modifier,
    onPlay: () -> Unit,
    onDownload: () -> Unit
) {
    val context = LocalContext.current
    val artUrl = mov.posterUrl?.takeIf { it.isNotBlank() } ?: mov.thumbUrl?.takeIf { it.isNotBlank() }
    val pct = when {
        mov.watched -> 100
        mov.durationSec > 0 -> ((mov.resumeSec * 100) / mov.durationSec).toInt().coerceIn(0, 100)
        else -> 0
    }
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = modifier
            .border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
            .clickable(onClick = onPlay)
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(2f / 3f)
                    .background(DeckSurfaceHigh),
                contentAlignment = Alignment.Center
            ) {
                if (!artUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = ImageRequest.Builder(context).data(artUrl).size(360, 540).build(),
                        contentDescription = mov.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    val monogram = mov.title.split(" ").filter { it.isNotBlank() }.take(2).joinToString("") { it.take(1).uppercase() }.ifBlank { "MV" }
                    Text(monogram, fontSize = 34.sp, fontWeight = FontWeight.Bold, color = DeckAccent.copy(alpha = 0.7f))
                }

                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(54.dp)
                        .align(Alignment.BottomCenter)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC0B0D12))))
                )

                if (mov.quality.isNotBlank()) {
                    Surface(
                        shape = RoundedCornerShape(5.dp),
                        color = Color(0xC2000000),
                        modifier = Modifier.align(Alignment.TopEnd).padding(6.dp)
                    ) {
                        Text(
                            mov.quality,
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.White,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }

                if (mov.localPath == null && !mov.streamUrl.isNullOrBlank()) {
                    Surface(
                        shape = RoundedCornerShape(5.dp),
                        color = Color(0xC20B0D12),
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(6.dp)
                            .clickable(onClick = onDownload)
                    ) {
                        Text(
                            "⬇ Save",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.White,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }

                val badge = when {
                    mov.localPath != null -> "Offline"
                    !mov.streamUrl.isNullOrBlank() -> "Stream · ${mov.peerName ?: "LAN"}"
                    else -> "Not on device"
                }
                val badgeColor = if (mov.localPath != null || !mov.streamUrl.isNullOrBlank()) DeckGreen else DeckAccent
                Surface(
                    shape = RoundedCornerShape(6.dp),
                    color = badgeColor.copy(alpha = 0.22f),
                    modifier = Modifier.align(Alignment.BottomStart).padding(8.dp)
                ) {
                    Text(
                        badge,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = badgeColor,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                    )
                }
            }
            Column(modifier = Modifier.padding(10.dp)) {
                Text(mov.title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    when {
                        mov.watched -> "✓ Watched"
                        pct > 0 -> "$pct% watched"
                        else -> "Local video"
                    },
                    fontSize = 11.sp,
                    color = DeckTextMuted
                )
            }
        }
    }
}

@Composable
private fun EpisodeRow(
    ep: TvEpisodeItem,
    activeDownload: DownloadTaskState?,
    onPlay: () -> Unit,
    onDownload: () -> Unit,
    onCancelDownload: () -> Unit,
    onDeleteOffline: () -> Unit,
    onToggleWatched: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = DeckSurface,
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
            .clickable(onClick = onPlay)
    ) {
        Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        buildString {
                            if (ep.epTag.isNotBlank()) append(ep.epTag).append(" · ")
                            append(ep.title)
                        },
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                        color = DeckText,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    Spacer(Modifier.height(2.dp))
                    val meta = buildString {
                        if (ep.localPath != null) append("Offline")
                        else if (!ep.peerName.isNullOrBlank()) append("Stream · ${ep.peerName}")
                        if (ep.size > 0L) append(" · ").append(formatBytes(ep.size))
                        if (ep.quality.isNotBlank()) append(" · ").append(ep.quality)
                        if (ep.resumeSec > 10L) append(" · Resume ${formatShortTime(ep.resumeSec)}")
                    }
                    Text(meta, fontSize = 11.sp, color = if (ep.localPath != null) DeckAccent else DeckTextMuted)
                }

                IconButton(onClick = onToggleWatched) {
                    Icon(
                        Icons.Default.CheckCircle,
                        contentDescription = "Toggle watched",
                        tint = if (ep.watched) DeckGreen else DeckBorder,
                        modifier = Modifier.size(20.dp)
                    )
                }

                if (activeDownload != null) {
                    IconButton(onClick = onCancelDownload) {
                        Icon(Icons.Default.Close, contentDescription = "Cancel", tint = DeckRed)
                    }
                } else if (ep.localPath != null) {
                    IconButton(onClick = onDeleteOffline) {
                        Icon(Icons.Default.DeleteOutline, contentDescription = "Delete offline copy", tint = DeckTextMuted)
                    }
                } else if (ep.streamUrl != null) {
                    IconButton(onClick = onDownload) {
                        Icon(Icons.Default.Download, contentDescription = "Download to phone", tint = DeckAccent)
                    }
                }

                IconButton(onClick = onPlay) {
                    Icon(
                        if (ep.localPath != null) Icons.Default.DownloadDone else Icons.Default.PlayArrow,
                        contentDescription = "Play",
                        tint = DeckGreen
                    )
                }
            }

            if (activeDownload != null) {
                TransferRow(dl = activeDownload, onCancel = onCancelDownload)
            } else if (ep.resumeSec > 10L && ep.durationSec > 0L) {
                LinearProgressIndicator(
                    progress = { (ep.resumeSec.toFloat() / ep.durationSec.toFloat()).coerceIn(0f, 1f) },
                    color = DeckAccent,
                    trackColor = DeckSurfaceHigh,
                    modifier = Modifier.fillMaxWidth().height(3.dp).clip(RoundedCornerShape(2.dp))
                )
            }
        }
    }
}

@Composable
private fun TransferRow(dl: DownloadTaskState, onCancel: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                dl.title,
                fontSize = 12.sp,
                color = DeckText,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f)
            )
            val stats = listOf(
                "${dl.pct}%",
                LanDownloadService.formatSpeed(dl.speedBps),
                LanDownloadService.formatEta(dl.etaSec)
            ).filter { it.isNotBlank() }.joinToString(" · ")
            Text(stats, fontSize = 11.sp, color = DeckAccent)
            Spacer(Modifier.width(6.dp))
            Icon(
                Icons.Default.Close,
                contentDescription = "Cancel",
                tint = DeckTextMuted,
                modifier = Modifier.size(16.dp).clickable(onClick = onCancel)
            )
        }
        LinearProgressIndicator(
            progress = { (dl.pct / 100f).coerceIn(0f, 1f) },
            color = DeckAccent,
            trackColor = DeckSurfaceHigh,
            modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp))
        )
    }
}

fun formatBytes(n: Long): String = when {
    n < 1024L -> "$n B"
    n < 1024L * 1024L -> "${n / 1024L} KB"
    n < 1024L * 1024L * 1024L -> "%.1f MB".format(n / (1024.0 * 1024.0))
    else -> "%.2f GB".format(n / (1024.0 * 1024.0 * 1024.0))
}
