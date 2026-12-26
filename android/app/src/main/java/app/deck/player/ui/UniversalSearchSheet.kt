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
import androidx.compose.material.icons.filled.BookmarkAdd
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.PlaylistAdd
import androidx.compose.material.icons.filled.Search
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.data.DeckRepository
import app.deck.player.data.SearchResultItem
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
import kotlinx.coroutines.delay

@Composable
fun UniversalSearchOverlay(
    repository: DeckRepository,
    initialQuery: String = "",
    onClose: () -> Unit
) {
    val context = LocalContext.current
    var query by remember { mutableStateOf(initialQuery) }
    var filter by remember { mutableStateOf("all") } // all | tv | saved | history
    var results by remember { mutableStateOf<List<SearchResultItem>>(emptyList()) }

    LaunchedEffect(query) {
        if (query.isBlank()) {
            results = emptyList()
            return@LaunchedEffect
        }
        delay(120L)
        results = repository.searchAll(query)
    }

    val filtered = remember(results, filter) {
        when (filter) {
            "tv" -> results.filter { it.category == "tv" || it.category == "movie" }
            "saved" -> results.filter { it.category in setOf("library", "queue", "favorites", "playlists") }
            "history" -> results.filter { it.category == "history" }
            else -> results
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
                placeholder = { Text("Search TV, Library, History or paste URL…", fontSize = 13.sp) },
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

        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            val pills = listOf("all" to "All (${results.size})", "tv" to "TV & PCs", "saved" to "Saved", "history" to "History")
            items(pills, key = { it.first }) { (id, label) ->
                FilterChip(
                    selected = filter == id,
                    onClick = { filter = id },
                    label = { Text(label, fontSize = 12.sp) },
                    colors = FilterChipDefaults.filterChipColors(
                        selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                        selectedLabelColor = DeckAccent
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
                                    Icon(Icons.Default.PlaylistAdd, contentDescription = null, tint = DeckText, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Queue", color = DeckText)
                                }
                            }
                        }
                    }
                }
            }

            if (query.isBlank()) {
                item(key = "hint") {
                    Text(
                        "Type to search across all your PC TV shows, movies, synced Library, Queue, Favorites, Playlists, and Watch History — or paste any YouTube/Twitch/Kick link.",
                        fontSize = 13.sp,
                        color = DeckTextMuted,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            } else if (filtered.isEmpty() && !isDirectUrl) {
                item(key = "no_hits") {
                    Text("No matches for \"$query\".", fontSize = 13.sp, color = DeckTextMuted, modifier = Modifier.padding(12.dp))
                }
            }

            items(filtered, key = { it.id }, contentType = { "search_hit" }) { hit ->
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
                        Box(
                            modifier = Modifier
                                .size(width = 64.dp, height = 40.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(DeckSurfaceHigh),
                            contentAlignment = Alignment.Center
                        ) {
                            if (!hit.thumbUrl.isNullOrBlank()) {
                                AsyncImage(
                                    model = ImageRequest.Builder(context).data(hit.thumbUrl).size(192, 120).build(),
                                    contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize()
                                )
                            } else {
                                Icon(Icons.Default.PlayArrow, contentDescription = null, tint = DeckTextMuted, modifier = Modifier.size(18.dp))
                            }
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(hit.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(hit.subtitle, fontSize = 11.sp, color = DeckTextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        Surface(
                            shape = RoundedCornerShape(6.dp),
                            color = DeckSurfaceHigh
                        ) {
                            Text(
                                hit.badge,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = DeckAccent,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 3.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}
