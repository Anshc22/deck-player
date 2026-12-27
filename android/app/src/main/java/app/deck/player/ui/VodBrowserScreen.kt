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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.filled.BookmarkBorder
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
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
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.VodItem
import app.deck.player.player.WebMediaActivity
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.launch

/**
 * Android replica of Desktop Deck's VOD Browser (`39-vod-browser.js`):
 * aggregates recent uploads & VODs from all Favorite YouTube, Twitch, and Kick channels
 * with platform/channel filtering, search, watched toggle, and one-tap embedded playback.
 */
@Composable
fun VodBrowserScreen(
    state: DeckUiState,
    repository: DeckRepository,
    onOpenSearch: () -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var platFilter by rememberSaveable { mutableStateOf("all") }
    var channelFilter by rememberSaveable { mutableStateOf("") }
    var hideWatched by rememberSaveable { mutableStateOf(false) }
    var sortBy by rememberSaveable { mutableStateOf("newest") } // newest | longest | views
    var query by rememberSaveable { mutableStateOf("") }

    LaunchedEffect(state.favorites.size) {
        if (state.vods.isEmpty() && state.favorites.isNotEmpty() && !state.loadingVods) {
            repository.refreshVods(force = false)
        }
    }

    val favChannels = remember(state.favorites, state.liveStatus) {
        state.favorites
            .filter { it.platform == "youtube" || it.platform == "twitch" || it.platform == "kick" }
            .distinctBy { it.url.lowercase() }
    }

    val filteredVods = remember(state.vods, platFilter, channelFilter, hideWatched, sortBy, query) {
        val q = query.trim().lowercase()
        val list = state.vods.filter { v ->
            if (platFilter != "all" && v.platform != platFilter) return@filter false
            if (channelFilter.isNotBlank() && !v.channelUrl.equals(channelFilter, ignoreCase = true)) return@filter false
            if (hideWatched && v.watched) return@filter false
            if (q.isNotBlank() && !v.title.lowercase().contains(q) && !v.channelName.lowercase().contains(q)) return@filter false
            true
        }
        when (sortBy) {
            "longest" -> list.sortedByDescending { it.durationSec }
            "views" -> list.sortedByDescending { it.views }
            else -> list.sortedByDescending { it.publishedAt }
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item(key = "vod_hdr", contentType = "header") {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("VOD Browser", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = DeckText)
                    Text(
                        if (state.loadingVods) "Loading latest uploads & VODs…"
                        else "${filteredVods.size} videos from ${favChannels.size} favorite channel(s)",
                        fontSize = 12.sp,
                        color = DeckTextMuted
                    )
                }
                IconButton(onClick = onOpenSearch) {
                    Icon(Icons.Default.Search, contentDescription = "Search", tint = DeckText)
                }
                IconButton(onClick = { scope.launch { repository.refreshVods(force = true) } }) {
                    if (state.loadingVods) {
                        CircularProgressIndicator(modifier = Modifier.size(18.dp), color = DeckAccent, strokeWidth = 2.dp)
                    } else {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh VODs", tint = DeckAccent)
                    }
                }
            }
        }

        // Platform + Hide Watched filter pills
        item(key = "vod_plats", contentType = "filters") {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val plats = listOf("all" to "All", "youtube" to "YouTube", "twitch" to "Twitch", "kick" to "Kick")
                items(plats, key = { it.first }) { (key, label) ->
                    FilterChip(
                        selected = platFilter == key,
                        onClick = { platFilter = key },
                        label = { Text(label, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                            selectedLabelColor = DeckAccent
                        )
                    )
                }
                item(key = "hide_watched") {
                    FilterChip(
                        selected = hideWatched,
                        onClick = { hideWatched = !hideWatched },
                        label = { Text("Unwatched", fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckGreen.copy(alpha = 0.2f),
                            selectedLabelColor = DeckGreen
                        )
                    )
                }
                item(key = "sort_cycle") {
                    val sortLbl = when (sortBy) {
                        "longest" -> "Sort: Longest"
                        "views" -> "Sort: Views"
                        else -> "Sort: Newest"
                    }
                    FilterChip(
                        selected = sortBy != "newest",
                        onClick = {
                            sortBy = when (sortBy) {
                                "newest" -> "longest"
                                "longest" -> "views"
                                else -> "newest"
                            }
                        },
                        label = { Text(sortLbl, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckSurfaceHigh,
                            selectedLabelColor = DeckAccent
                        )
                    )
                }
            }
        }

        // Favorite channel avatar chips strip
        if (favChannels.isNotEmpty()) {
            item(key = "vod_channels", contentType = "channels") {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(favChannels, key = { "ch-${it.url.lowercase()}" }) { fav ->
                        val selected = channelFilter.equals(fav.url, ignoreCase = true)
                        val live = state.liveStatus[fav.url.lowercase()]
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (selected) DeckAccent.copy(alpha = 0.18f) else DeckSurface,
                            modifier = Modifier
                                .border(1.dp, if (selected) DeckAccent else DeckBorder, RoundedCornerShape(12.dp))
                                .clickable {
                                    channelFilter = if (selected) "" else fav.url
                                }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                ChannelPlatformAvatar(
                                    channelName = fav.title,
                                    platform = fav.platform,
                                    avatarUrl = live?.avatarUrl ?: fav.avatarUrl,
                                    size = 24.dp,
                                    isLive = live?.isLive == true,
                                    ringColor = if (selected) DeckSurfaceHigh else DeckSurface
                                )
                                Text(
                                    text = fav.title,
                                    fontSize = 12.sp,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                    color = if (selected) DeckAccent else DeckText,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }
                }
            }
        }

        // Search filter
        item(key = "vod_search", contentType = "search") {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text("Filter VODs by title or channel…", fontSize = 13.sp) },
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
        }

        if (filteredVods.isEmpty() && !state.loadingVods) {
            item(key = "vod_empty") {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = DeckSurface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
                ) {
                    Text(
                        text = if (favChannels.isEmpty()) "Add Favorite channels on PC or phone to browse their latest VODs here."
                        else "No VODs match the current filter. Tap refresh above to fetch latest uploads.",
                        fontSize = 13.sp,
                        color = DeckTextMuted,
                        modifier = Modifier.padding(18.dp)
                    )
                }
            }
        } else {
            items(filteredVods, key = { it.id + it.url }, contentType = { "vod_card" }) { vod ->
                VodCard(
                    vod = vod,
                    onPlay = { WebMediaActivity.launch(context, vod.url, vod.title) },
                    onQueue = { repository.addToQueue(vod.url, vod.title) },
                    onWatchLater = { repository.toggleWatchLater(vod.url, vod.title) },
                    onToggleWatched = { repository.toggleWatchedOnline(vod.url) }
                )
            }
        }

        item(key = "vod_bottom") { Spacer(Modifier.height(12.dp)) }
    }
}

@Composable
private fun VodCard(
    vod: VodItem,
    onPlay: () -> Unit,
    onQueue: () -> Unit,
    onWatchLater: () -> Unit,
    onToggleWatched: () -> Unit
) {
    val context = LocalContext.current
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
            .clickable(onClick = onPlay)
    ) {
        Column {
            // 16:9 Thumbnail with duration & watched overlay
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .background(DeckSurfaceHigh)
            ) {
                if (!vod.thumbUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = ImageRequest.Builder(context)
                            .data(vod.thumbUrl)
                            .size(640, 360)
                            .build(),
                        contentDescription = vod.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                // Watched toggle button top-right
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(8.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.65f))
                        .clickable(onClick = onToggleWatched)
                        .padding(4.dp)
                ) {
                    Icon(
                        imageVector = if (vod.watched) Icons.Default.CheckCircle else Icons.Default.RadioButtonUnchecked,
                        contentDescription = if (vod.watched) "Watched" else "Mark watched",
                        tint = if (vod.watched) DeckGreen else DeckText,
                        modifier = Modifier.size(18.dp)
                    )
                }
                // Duration badge bottom-right
                if (vod.durationSec > 0L) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(8.dp)
                            .clip(RoundedCornerShape(6.dp))
                            .background(Color.Black.copy(alpha = 0.78f))
                            .padding(horizontal = 6.dp, vertical = 2.dp)
                    ) {
                        Text(
                            text = formatVodDuration(vod.durationSec),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = Color.White
                        )
                    }
                }
                if (vod.resumeSec > 10L && vod.durationSec > 30L) {
                    LinearProgressIndicator(
                        progress = { (vod.resumeSec.toFloat() / vod.durationSec.toFloat()).coerceIn(0.02f, 1f) },
                        color = DeckAccent,
                        trackColor = Color.Black.copy(alpha = 0.5f),
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .fillMaxWidth()
                            .height(3.dp)
                    )
                }
            }

            // Metadata + ChannelPlatformAvatar + quick actions
            Row(
                modifier = Modifier.padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                ChannelPlatformAvatar(
                    channelName = vod.channelName,
                    platform = vod.platform,
                    avatarUrl = vod.avatarUrl,
                    size = 36.dp,
                    ringColor = DeckSurface
                )
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        text = vod.title,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (vod.watched) DeckTextMuted else DeckText,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    val meta = listOf(
                        vod.channelName,
                        if (vod.views > 0L) formatViews(vod.views) else "",
                        vod.publishedText
                    ).filter { it.isNotBlank() }.joinToString(" · ")
                    if (meta.isNotBlank()) {
                        Text(meta, fontSize = 11.sp, color = DeckTextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                IconButton(onClick = onQueue, modifier = Modifier.size(34.dp)) {
                    Icon(Icons.AutoMirrored.Filled.PlaylistAdd, contentDescription = "Add to Queue", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                }
                IconButton(onClick = onWatchLater, modifier = Modifier.size(34.dp)) {
                    Icon(Icons.Default.BookmarkBorder, contentDescription = "Watch Later", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                }
            }
        }
    }
}

private fun formatVodDuration(sec: Long): String {
    val h = sec / 3600L
    val m = (sec % 3600L) / 60L
    val s = sec % 60L
    return if (h > 0L) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

private fun formatViews(v: Long): String = when {
    v >= 1_000_000L -> "%.1fM views".format(v / 1_000_000.0)
    v >= 1_000L -> "%.1fK views".format(v / 1_000.0)
    else -> "$v views"
}
