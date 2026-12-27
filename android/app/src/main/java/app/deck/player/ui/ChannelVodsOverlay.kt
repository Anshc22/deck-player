package app.deck.player.ui

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.StarOutline
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.data.ChannelBrowserSession
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.VodItem
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckTally
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import coil.compose.AsyncImage

/**
 * Clean single-section native Channel VODs screen for YouTube, Twitch, and Kick channels.
 * Replaces the cramped split-browser view with one full-screen scrollable VOD feed.
 */
@Composable
fun ChannelVodsOverlay(
    session: ChannelBrowserSession,
    state: DeckUiState,
    repository: DeckRepository
) {
    var sortBy by rememberSaveable(session.url) { mutableStateOf("newest") }
    var typeFilter by rememberSaveable(session.url) { mutableStateOf("all") } // all | videos | streams
    var query by rememberSaveable(session.url) { mutableStateOf("") }

    BackHandler(enabled = true) {
        repository.closeChannelVods()
    }

    val isFav = remember(state.favorites, session.url) {
        state.favorites.any { it.url.equals(session.url, ignoreCase = true) }
    }
    val live = state.liveStatus[session.url.lowercase()]
    val isLiveNow = live?.isLive == true

    val hasStreams = remember(session.vods) {
        session.vods.any { it.publishedText.contains("stream", ignoreCase = true) }
    }

    val visibleVods = remember(session.vods, sortBy, typeFilter, query) {
        val q = query.trim().lowercase()
        val byType = when (typeFilter) {
            "videos" -> session.vods.filterNot { it.publishedText.contains("stream", ignoreCase = true) }
            "streams" -> session.vods.filter { it.publishedText.contains("stream", ignoreCase = true) }
            else -> session.vods
        }
        val filtered = if (q.isBlank()) byType else byType.filter {
            it.title.lowercase().contains(q)
        }
        when (sortBy) {
            "views" -> filtered.sortedByDescending { it.views }
            "duration" -> filtered.sortedByDescending { it.durationSec }
            "oldest" -> filtered.sortedBy { if (it.publishedAt > 0L) it.publishedAt else Long.MAX_VALUE }
            "alpha" -> filtered.sortedBy { it.title.lowercase() }
            "alpha_desc" -> filtered.sortedByDescending { it.title.lowercase() }
            else -> filtered.sortedByDescending { it.publishedAt }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeckBg)
            .pointerInput(Unit) {}
            .statusBarsPadding()
    ) {
        // Compact Channel Header
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(DeckSurface)
                .padding(horizontal = 6.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            IconButton(onClick = { repository.closeChannelVods() }) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = DeckText)
            }
            ChannelPlatformAvatar(
                channelName = session.name,
                platform = session.platform,
                avatarUrl = session.avatarUrl,
                size = 36.dp,
                isLive = isLiveNow,
                ringColor = DeckSurface
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = session.name,
                    color = DeckText,
                    fontWeight = FontWeight.Bold,
                    fontSize = 15.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = "${session.platform.replaceFirstChar { it.uppercase() }} · ${visibleVods.size} VODs",
                    color = DeckTextMuted,
                    fontSize = 11.sp,
                    maxLines = 1
                )
            }
            if (isLiveNow || session.platform == "twitch" || session.platform == "kick") {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = if (isLiveNow) DeckTally else DeckSurfaceHigh,
                    modifier = Modifier.clickable {
                        val liveUrl = if (isLiveNow && session.platform == "youtube" && live?.gameName?.startsWith("http") == true) {
                            live.gameName
                        } else {
                            session.url
                        }
                        repository.openEmbeddedPlayer(liveUrl, session.name, forcePlayer = true)
                    }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, tint = Color.White, modifier = Modifier.size(14.dp))
                        Text(
                            if (isLiveNow) "LIVE" else "Stream",
                            color = Color.White,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold
                        )
                    }
                }
            }
            IconButton(onClick = { repository.toggleFavorite(session.url, session.name) }) {
                Icon(
                    if (isFav) Icons.Default.Star else Icons.Default.StarOutline,
                    contentDescription = "Favorite",
                    tint = if (isFav) DeckAccent else DeckTextMuted
                )
            }
            IconButton(onClick = { repository.refreshChannelBrowserVods(session.url, session.name, session.platform) }) {
                if (session.loading) {
                    CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp, color = DeckAccent)
                } else {
                    Icon(Icons.Default.Refresh, contentDescription = "Refresh VODs", tint = DeckAccent)
                }
            }
        }

        // Single clean scrollable VOD list
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 14.dp, end = 14.dp, top = 10.dp, bottom = 96.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item(key = "controls") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (session.platform == "youtube" && hasStreams) {
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(
                                listOf("all" to "All", "videos" to "Videos", "streams" to "Past Streams"),
                                key = { "tf-${it.first}" }
                            ) { (id, lbl) ->
                                FilterChip(
                                    selected = typeFilter == id,
                                    onClick = { typeFilter = id },
                                    label = { Text(lbl, fontSize = 12.sp) },
                                    colors = FilterChipDefaults.filterChipColors(
                                        selectedContainerColor = DeckGreen.copy(alpha = 0.2f),
                                        selectedLabelColor = DeckGreen
                                    )
                                )
                            }
                        }
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(
                            listOf(
                                "newest" to "Newest",
                                "oldest" to "Oldest",
                                "views" to "Most Views",
                                "duration" to "Longest",
                                "alpha" to "A → Z",
                                "alpha_desc" to "Z → A"
                            ),
                            key = { it.first }
                        ) { (id, lbl) ->
                            FilterChip(
                                selected = sortBy == id,
                                onClick = { sortBy = id },
                                label = { Text(lbl, fontSize = 12.sp) },
                                colors = FilterChipDefaults.filterChipColors(
                                    selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                                    selectedLabelColor = DeckAccent
                                )
                            )
                        }
                    }
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        placeholder = { Text("Filter ${session.name} VODs…", fontSize = 13.sp, color = DeckTextMuted) },
                        leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, tint = DeckTextMuted, modifier = Modifier.size(18.dp)) },
                        trailingIcon = if (query.isNotBlank()) {
                            { IconButton(onClick = { query = "" }) { Icon(Icons.Default.Close, contentDescription = "Clear", tint = DeckTextMuted, modifier = Modifier.size(16.dp)) } }
                        } else null,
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
            }

            if (session.loading && visibleVods.isEmpty()) {
                item(key = "loading") {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 32.dp),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp, color = DeckAccent)
                        Spacer(Modifier.width(10.dp))
                        Text("Loading ${session.name} VODs…", color = DeckTextMuted, fontSize = 13.sp)
                    }
                }
            } else if (visibleVods.isEmpty()) {
                item(key = "empty") {
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = DeckSurface,
                        modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
                    ) {
                        Text(
                            if (query.isNotBlank()) "No VODs match \"$query\"."
                            else "No recent VODs found for ${session.name}. Tap refresh to try again.",
                            color = DeckTextMuted,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(18.dp)
                        )
                    }
                }
            } else {
                items(visibleVods, key = { "cvod-${it.id}-${it.url}" }, contentType = { "channel_vod" }) { vod ->
                    ChannelVodCard(
                        vod = vod,
                        onPlay = { repository.openEmbeddedPlayer(vod.url, vod.title, startSec = vod.resumeSec, forcePlayer = true) },
                        onToggleWatched = { repository.toggleWatched(vod.url, !vod.watched) },
                        onQueue = { repository.addToQueue(vod.url, vod.title) },
                        onLibrary = { repository.addOnlineItemToLibrary(vod.url, vod.title) }
                    )
                }
            }
        }
    }
}

@Composable
private fun ChannelVodCard(
    vod: VodItem,
    onPlay: () -> Unit,
    onToggleWatched: () -> Unit,
    onQueue: () -> Unit,
    onLibrary: () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
            .clickable { onPlay() }
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .background(DeckSurfaceHigh)
            ) {
                if (!vod.thumbUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = vod.thumbUrl,
                        contentDescription = vod.title,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                if (vod.durationSec > 0L) {
                    Surface(
                        shape = RoundedCornerShape(6.dp),
                        color = Color.Black.copy(alpha = 0.8f),
                        modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp)
                    ) {
                        Text(
                            formatShortTime(vod.durationSec),
                            color = Color.White,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                        )
                    }
                }
                IconButton(
                    onClick = onToggleWatched,
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(Color.Black.copy(alpha = 0.6f))
                ) {
                    Icon(
                        if (vod.watched) Icons.Default.CheckCircle else Icons.Default.RadioButtonUnchecked,
                        contentDescription = "Watched",
                        tint = if (vod.watched) DeckGreen else Color.White,
                        modifier = Modifier.size(18.dp)
                    )
                }
                if (vod.resumeSec > 10L && vod.durationSec > 30L) {
                    val frac = (vod.resumeSec.toFloat() / vod.durationSec.toFloat()).coerceIn(0.03f, 1f)
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomStart)
                            .fillMaxWidth()
                            .height(3.dp)
                            .background(Color.White.copy(alpha = 0.25f))
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(frac)
                                .height(3.dp)
                                .background(DeckAccent)
                        )
                    }
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(
                        text = vod.title,
                        color = DeckText,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 14.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis
                    )
                    val meta = buildList {
                        if (vod.views > 0L) add("${formatViewsCompact(vod.views)} views")
                        if (vod.publishedText.isNotBlank()) add(vod.publishedText)
                    }.joinToString(" · ")
                    if (meta.isNotBlank()) {
                        Text(meta, color = DeckTextMuted, fontSize = 11.sp, maxLines = 1)
                    }
                }
                IconButton(onClick = onQueue, modifier = Modifier.size(32.dp)) {
                    Icon(Icons.AutoMirrored.Filled.PlaylistAdd, contentDescription = "Add to Queue", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                }
                IconButton(onClick = onLibrary, modifier = Modifier.size(32.dp)) {
                    Icon(Icons.Default.BookmarkAdd, contentDescription = "Save to Library", tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                }
            }
        }
    }
}

private fun formatViewsCompact(v: Long): String = when {
    v >= 1_000_000L -> "%.1fM".format(v / 1_000_000.0)
    v >= 1_000L -> "%.1fK".format(v / 1_000.0)
    else -> "$v"
}
