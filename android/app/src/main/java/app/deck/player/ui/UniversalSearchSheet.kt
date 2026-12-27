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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.StarBorder
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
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
import app.deck.player.data.DiscoveryItem
import app.deck.player.data.SearchResultItem
import app.deck.player.player.VideoPlayerActivity
import app.deck.player.player.WebMediaActivity
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckRed
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.delay

/**
 * Universal Search & Online Discovery (matching Desktop `293-universal-search.js` + `62-discovery.js`):
 *   - `My Deck`: instant search across PC TV shows, Movies, Library, Queue, Favorites, Playlists, History + direct URLs
 *   - `YouTube`: key-free online YouTube video & live stream search
 *   - `Twitch Live`: browse top live Twitch streams or search live channels
 *   - `Kick Live`: browse top live Kick streams or filter live channels
 */
@Composable
fun UniversalSearchOverlay(
    repository: DeckRepository,
    initialQuery: String = "",
    initialMode: String = "deck", // deck | youtube | twitch | kick
    onClose: () -> Unit
) {
    val context = LocalContext.current
    var query by remember { mutableStateOf(initialQuery) }
    var mode by remember { mutableStateOf(initialMode) }
    var deckFilter by remember { mutableStateOf("all") }
    var ytLiveOnly by remember { mutableStateOf(false) }
    var localResults by remember { mutableStateOf<List<SearchResultItem>>(emptyList()) }
    var onlineResults by remember { mutableStateOf<List<DiscoveryItem>>(emptyList()) }
    var loadingOnline by remember { mutableStateOf(false) }

    LaunchedEffect(query, mode, ytLiveOnly) {
        when (mode) {
            "deck" -> {
                if (query.isBlank()) {
                    localResults = emptyList()
                    return@LaunchedEffect
                }
                delay(120L)
                localResults = repository.searchAll(query)
            }
            "youtube" -> {
                if (query.trim().length < 2) {
                    onlineResults = emptyList()
                    loadingOnline = false
                    return@LaunchedEffect
                }
                loadingOnline = true
                delay(280L)
                onlineResults = repository.searchYouTubeOnline(query, liveOnly = ytLiveOnly)
                loadingOnline = false
            }
            "twitch" -> {
                loadingOnline = true
                delay(if (query.isBlank()) 40L else 280L)
                onlineResults = repository.browseTwitchLive(query)
                loadingOnline = false
            }
            "kick" -> {
                loadingOnline = true
                delay(if (query.isBlank()) 40L else 200L)
                onlineResults = repository.browseKickLive(query)
                loadingOnline = false
            }
        }
    }

    val filteredLocal = remember(localResults, deckFilter) {
        when (deckFilter) {
            "tv" -> localResults.filter { it.category == "tv" || it.category == "movie" }
            "saved" -> localResults.filter { it.category in setOf("library", "queue", "favorites", "playlists") }
            "history" -> localResults.filter { it.category == "history" }
            else -> localResults
        }
    }

    val isDirectUrl = query.trim().startsWith("http://", true) || query.trim().startsWith("https://", true)

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeckBg)
            .padding(horizontal = 14.dp, vertical = 10.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
            IconButton(onClick = onClose) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Close search", tint = DeckText)
            }
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = {
                    Text(
                        when (mode) {
                            "youtube" -> "Search YouTube videos & live…"
                            "twitch" -> "Filter or search Twitch live…"
                            "kick" -> "Filter Kick top live streams…"
                            else -> "Search Deck, paste URL, or discover…"
                        },
                        fontSize = 13.sp
                    )
                },
                leadingIcon = { Icon(Icons.Default.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
                trailingIcon = {
                    if (query.isNotBlank()) {
                        IconButton(onClick = { query = "" }) {
                            Icon(Icons.Default.Close, contentDescription = "Clear", modifier = Modifier.size(18.dp))
                        }
                    }
                },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = DeckAccent,
                    unfocusedBorderColor = DeckBorder,
                    focusedContainerColor = DeckSurface,
                    unfocusedContainerColor = DeckSurface
                ),
                modifier = Modifier.weight(1f)
            )
        }

        Spacer(Modifier.height(8.dp))

        // Primary Source Mode Switcher (My Deck | YouTube | Twitch Live | Kick Live)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val modes = listOf(
                "deck" to "My Deck",
                "youtube" to "YouTube",
                "twitch" to "Twitch Live",
                "kick" to "Kick Live"
            )
            items(modes, key = { it.first }) { (id, label) ->
                FilterChip(
                    selected = mode == id,
                    onClick = { mode = id },
                    label = { Text(label, fontSize = 12.sp, fontWeight = if (mode == id) FontWeight.SemiBold else FontWeight.Normal) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = DeckAccent.copy(alpha = 0.22f),
                        selectedLabelColor = DeckAccent
                    )
                )
            }
        }

        // Secondary filter row
        if (mode == "deck") {
            Spacer(Modifier.height(4.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                val pills = listOf("all" to "All (${localResults.size})", "tv" to "TV & PCs", "saved" to "Saved", "history" to "History")
                items(pills, key = { it.first }) { (id, label) ->
                    FilterChip(
                        selected = deckFilter == id,
                        onClick = { deckFilter = id },
                        label = { Text(label, fontSize = 11.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckSurfaceHigh,
                            selectedLabelColor = DeckAccent
                        )
                    )
                }
            }
        } else if (mode == "youtube") {
            Spacer(Modifier.height(4.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(
                    selected = ytLiveOnly,
                    onClick = { ytLiveOnly = !ytLiveOnly },
                    label = { Text("Live streams only", fontSize = 11.sp) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = DeckRed.copy(alpha = 0.2f),
                        selectedLabelColor = DeckRed
                    )
                )
            }
        }

        Spacer(Modifier.height(10.dp))

        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            if (isDirectUrl) {
                item(key = "direct_url") {
                    val u = query.trim()
                    Surface(
                        shape = RoundedCornerShape(14.dp),
                        color = DeckSurface,
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, DeckAccent.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
                    ) {
                        Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Direct Link Detected", fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = DeckAccent)
                            Text(u, fontSize = 12.sp, color = DeckTextMuted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                TextButton(onClick = {
                                    WebMediaActivity.launch(context, u, u)
                                    onClose()
                                }) {
                                    Icon(Icons.Default.PlayArrow, contentDescription = null, tint = DeckGreen, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Play", color = DeckGreen)
                                }
                                TextButton(onClick = {
                                    repository.addOnlineItemToLibrary(u, "")
                                    onClose()
                                }) {
                                    Icon(Icons.Default.BookmarkAdd, contentDescription = null, tint = DeckAccent, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Library", color = DeckAccent)
                                }
                                TextButton(onClick = {
                                    repository.addToQueue(u, "")
                                    onClose()
                                }) {
                                    Icon(Icons.AutoMirrored.Filled.PlaylistAdd, contentDescription = null, tint = DeckText, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Queue", color = DeckText)
                                }
                            }
                        }
                    }
                }
            }

            if (mode == "deck") {
                if (query.isBlank()) {
                    item(key = "hint") {
                        Text(
                            "Search across all PC TV shows, Movies, Library, Queue, Favorites, Playlists, and History — or switch to YouTube, Twitch Live, or Kick Live above to discover online.",
                            fontSize = 13.sp,
                            color = DeckTextMuted,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                } else if (filteredLocal.isEmpty() && !isDirectUrl) {
                    item(key = "no_hits") {
                        Text("No matches in My Deck for \"$query\". Try YouTube or Twitch Live above.", fontSize = 13.sp, color = DeckTextMuted, modifier = Modifier.padding(12.dp))
                    }
                }

                items(filteredLocal, key = { it.id }, contentType = { "search_hit" }) { hit ->
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = DeckSurface,
                        modifier = Modifier
                            .fillMaxWidth()
                            .border(1.dp, DeckBorder, RoundedCornerShape(12.dp))
                            .clickable {
                                if (!hit.episodeId.isNullOrBlank()) {
                                    val ep = repository.findEpisodeById(hit.episodeId)
                                    if (ep != null) {
                                        VideoPlayerActivity.launchEpisode(context, ep, preferLocal = true)
                                        onClose()
                                        return@clickable
                                    }
                                }
                                if (hit.url.startsWith("http", ignoreCase = true)) {
                                    WebMediaActivity.launch(context, hit.url, hit.title)
                                    onClose()
                                }
                            }
                    ) {
                        Row(
                            modifier = Modifier.padding(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            ChannelPlatformAvatar(
                                channelName = hit.title,
                                platform = hit.platform,
                                avatarUrl = hit.thumbUrl,
                                size = 36.dp,
                                ringColor = DeckSurface
                            )
                            Column(modifier = Modifier.weight(1f)) {
                                Text(hit.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                Text(hit.subtitle, fontSize = 11.sp, color = DeckTextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Surface(shape = RoundedCornerShape(6.dp), color = DeckSurfaceHigh) {
                                Text(
                                    hit.badge,
                                    fontSize = 10.sp,
                                    color = DeckAccent,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)
                                )
                            }
                        }
                    }
                }
            } else {
                // Online Discovery results (YouTube / Twitch Live / Kick Live)
                if (loadingOnline) {
                    item(key = "loading_online") {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(20.dp),
                            horizontalArrangement = Arrangement.Center,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp, color = DeckAccent)
                            Spacer(Modifier.width(10.dp))
                            Text("Searching ${mode.replaceFirstChar { it.uppercase() }}…", fontSize = 13.sp, color = DeckTextMuted)
                        }
                    }
                } else if (onlineResults.isEmpty()) {
                    item(key = "online_empty") {
                        Text(
                            if (mode == "youtube" && query.trim().length < 2) "Type a search term above to search YouTube videos and live streams."
                            else "No live streams or results found.",
                            fontSize = 13.sp,
                            color = DeckTextMuted,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                } else {
                    items(onlineResults, key = { it.id + it.url }, contentType = { "discovery_hit" }) { item ->
                        DiscoveryResultRow(
                            item = item,
                            onPlay = {
                                WebMediaActivity.launch(context, item.url, item.title)
                                onClose()
                            },
                            onLibrary = { repository.addOnlineItemToLibrary(item.url, item.title) },
                            onQueue = { repository.addToQueue(item.url, item.title) },
                            onFav = { repository.toggleFavorite(item.url, item.channelName.ifBlank { item.title }) }
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun DiscoveryResultRow(
    item: DiscoveryItem,
    onPlay: () -> Unit,
    onLibrary: () -> Unit,
    onQueue: () -> Unit,
    onFav: () -> Unit
) {
    val context = LocalContext.current
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = DeckSurface,
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, if (item.isLive) DeckRed.copy(alpha = 0.45f) else DeckBorder, RoundedCornerShape(12.dp))
            .clickable(onClick = onPlay)
    ) {
        Row(
            modifier = Modifier.padding(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Box(
                modifier = Modifier
                    .width(92.dp)
                    .aspectRatio(16f / 9f)
                    .clip(RoundedCornerShape(8.dp))
                    .background(DeckSurfaceHigh),
                contentAlignment = Alignment.Center
            ) {
                if (!item.thumbUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = ImageRequest.Builder(context).data(item.thumbUrl).size(320, 180).build(),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                if (item.isLive) {
                    Surface(
                        shape = RoundedCornerShape(4.dp),
                        color = DeckRed,
                        modifier = Modifier.align(Alignment.TopStart).padding(4.dp)
                    ) {
                        Text("LIVE", fontSize = 9.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp))
                    }
                } else if (item.durationSec > 0L) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(4.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(Color.Black.copy(alpha = 0.78f))
                            .padding(horizontal = 4.dp, vertical = 1.dp)
                    ) {
                        Text(formatShortTime(item.durationSec), fontSize = 9.sp, color = Color.White, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(item.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    ChannelPlatformAvatar(
                        channelName = item.channelName,
                        platform = item.platform,
                        avatarUrl = item.avatarUrl,
                        size = 20.dp,
                        isLive = item.isLive,
                        ringColor = DeckSurface
                    )
                    val meta = buildString {
                        append(item.channelName)
                        if (item.isLive && item.viewers > 0) append(" · ${item.viewers}")
                        else if (item.publishedText.isNotBlank()) append(" · ${item.publishedText}")
                        if (item.gameName.isNotBlank()) append(" · ${item.gameName}")
                    }
                    Text(meta, fontSize = 11.sp, color = DeckTextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            Column {
                IconButton(onClick = onLibrary, modifier = Modifier.size(30.dp)) {
                    Icon(Icons.Default.BookmarkAdd, contentDescription = "Save to Library", tint = DeckAccent, modifier = Modifier.size(16.dp))
                }
                IconButton(onClick = onQueue, modifier = Modifier.size(30.dp)) {
                    Icon(Icons.AutoMirrored.Filled.PlaylistAdd, contentDescription = "Queue", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
                }
                IconButton(onClick = onFav, modifier = Modifier.size(30.dp)) {
                    Icon(Icons.Default.StarBorder, contentDescription = "Favorite", tint = DeckTextMuted, modifier = Modifier.size(16.dp))
                }
            }
        }
    }
}
