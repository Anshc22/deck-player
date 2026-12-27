package app.deck.player.ui

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.material.icons.automirrored.filled.PlaylistAdd
import androidx.compose.material.icons.automirrored.filled.Sort
import androidx.compose.material.icons.filled.BookmarkBorder
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.FilterList
import androidx.compose.material.icons.filled.RadioButtonUnchecked
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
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
import java.util.Calendar
import kotlin.random.Random

/**
 * Pure filter/sort state mirroring Desktop Deck's VOD Browser (`39-vod-browser.js` + `272-vod-workspace.js`):
 *   - Time range: all | today | 3d | 7d | 30d | 6m | 1y
 *   - Sort: date (Newest) | oldest | views (Most views) | duration (Longest) | shortest | random
 *   - Duration: all | short (<10m) | medium (10–60m) | long (>60m)
 *   - Min views: 0 | 1K | 10K | 100K | 1M
 *   - Hide watched, platform scope, multi-select favorite channels, and title/channel query.
 */
data class VodFilterConfig(
    val platform: String = "all",
    val selectedChannelUrls: Set<String> = emptySet(),
    val timeRange: String = "all", // all | today | 3d | 7d | 30d | 6m | 1y
    val sortBy: String = "date", // date | oldest | views | duration | shortest | random
    val durFilter: String = "all", // all | short | medium | long
    val minViews: Long = 0L,
    val hideWatched: Boolean = false,
    val query: String = "",
    val randomSeed: Int = 1337
) {
    fun activeAdvancedCount(): Int {
        var c = 0
        if (timeRange != "all") c++
        if (durFilter != "all") c++
        if (minViews > 0L) c++
        if (hideWatched) c++
        return c
    }
}

fun filterAndSortVods(
    vods: List<VodItem>,
    cfg: VodFilterConfig,
    nowMs: Long = System.currentTimeMillis()
): List<VodItem> {
    val q = cfg.query.trim().lowercase()
    val rangeCutoffMs: Long = when (cfg.timeRange) {
        "today" -> {
            Calendar.getInstance().apply {
                timeInMillis = nowMs
                set(Calendar.HOUR_OF_DAY, 0)
                set(Calendar.MINUTE, 0)
                set(Calendar.SECOND, 0)
                set(Calendar.MILLISECOND, 0)
            }.timeInMillis
        }
        "3d" -> nowMs - 3L * 86_400_000L
        "7d" -> nowMs - 7L * 86_400_000L
        "30d" -> nowMs - 30L * 86_400_000L
        "6m" -> nowMs - 182L * 86_400_000L
        "1y" -> nowMs - 365L * 86_400_000L
        else -> 0L
    }

    val filtered = vods.filter { v ->
        if (cfg.platform != "all" && !v.platform.equals(cfg.platform, ignoreCase = true)) return@filter false
        if (cfg.selectedChannelUrls.isNotEmpty() && v.channelUrl.lowercase() !in cfg.selectedChannelUrls) return@filter false
        if (cfg.hideWatched && v.watched) return@filter false
        if (rangeCutoffMs > 0L && v.publishedAt > 0L && v.publishedAt < rangeCutoffMs) return@filter false
        when (cfg.durFilter) {
            "short" -> if (v.durationSec <= 0L || v.durationSec >= 600L) return@filter false
            "medium" -> if (v.durationSec < 600L || v.durationSec > 3600L) return@filter false
            "long" -> if (v.durationSec <= 3600L) return@filter false
        }
        if (cfg.minViews > 0L && v.views < cfg.minViews) return@filter false
        if (q.isNotBlank() && !v.title.lowercase().contains(q) && !v.channelName.lowercase().contains(q)) return@filter false
        true
    }

    return when (cfg.sortBy) {
        "oldest" -> filtered.sortedBy { if (it.publishedAt > 0L) it.publishedAt else Long.MAX_VALUE }
        "views" -> filtered.sortedByDescending { it.views }
        "duration" -> filtered.sortedByDescending { it.durationSec }
        "shortest" -> filtered.sortedBy { if (it.durationSec > 0L) it.durationSec else Long.MAX_VALUE }
        "random" -> filtered.sortedBy { stableRandomRank(it.url, cfg.randomSeed) }
        else -> filtered.sortedByDescending { it.publishedAt }
    }
}

private fun stableRandomRank(url: String, seed: Int): Int {
    var h = seed xor -1640531527
    for (ch in url) {
        h = (h xor ch.code) * 16777619
    }
    h = h xor (h ushr 15)
    h *= -2048144789
    return h xor (h ushr 13)
}

private val VOD_SORT_OPTIONS = listOf(
    "date" to "Newest",
    "views" to "Most Views",
    "duration" to "Longest",
    "shortest" to "Shortest",
    "oldest" to "Oldest",
    "random" to "Random"
)

private val VOD_TIME_RANGES = listOf(
    "all" to "All time",
    "today" to "Today",
    "3d" to "3d",
    "7d" to "7d",
    "30d" to "30d",
    "6m" to "6m",
    "1y" to "1y"
)

private val VOD_DUR_OPTIONS = listOf(
    "all" to "Any length",
    "short" to "< 10m",
    "medium" to "10–60m",
    "long" to "> 60m"
)

private val VOD_MIN_VIEWS_OPTIONS = listOf(
    0L to "Any views",
    1_000L to "1K+",
    10_000L to "10K+",
    100_000L to "100K+",
    1_000_000L to "1M+"
)

/**
 * Full Android replica of Desktop Deck's VOD Browser (`39-vod-browser.js` + `272-vod-workspace.js`):
 *   - Always-visible Sort dropdown (`Newest`, `Most Views`, `Longest`, `Shortest`, `Oldest`, `Random`) + Shuffle button
 *   - Collapsible `Filters (N active)` drawer with Time Range (`Today`/`3d`/`7d`/`30d`/`6m`/`1y`/`All`),
 *     Duration (`<10m`, `10–60m`, `>60m`), Min Views (`1K+`, `10K+`, `100K+`, `1M+`), Unwatched toggle, and Reset
 *   - Platform scope (`All` | `YouTube` | `Twitch` | `Kick`) & multi-select Favorite channel avatar chips
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun VodBrowserScreen(
    state: DeckUiState,
    repository: DeckRepository,
    initialFiltersOpen: Boolean = false,
    onOpenSearch: () -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var platFilter by rememberSaveable { mutableStateOf("all") }
    var selectedChannels by rememberSaveable { mutableStateOf(emptyList<String>()) }
    var timeRange by rememberSaveable { mutableStateOf("all") }
    var sortBy by rememberSaveable { mutableStateOf("date") }
    var durFilter by rememberSaveable { mutableStateOf("all") }
    var minViews by rememberSaveable { mutableLongStateOf(0L) }
    var hideWatched by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var randomSeed by rememberSaveable { mutableIntStateOf(1337) }
    var filtersOpen by rememberSaveable { mutableStateOf(initialFiltersOpen) }
    var sortMenuOpen by remember { mutableStateOf(false) }

    LaunchedEffect(state.favorites.size) {
        if (state.vods.isEmpty() && state.favorites.isNotEmpty() && !state.loadingVods) {
            repository.refreshVods(force = false)
        }
    }

    val favChannels = remember(state.favorites, platFilter) {
        state.favorites
            .filter { it.platform == "youtube" || it.platform == "twitch" || it.platform == "kick" }
            .filter { platFilter == "all" || it.platform.equals(platFilter, ignoreCase = true) }
            .distinctBy { it.url.lowercase() }
    }

    val filterCfg = remember(platFilter, selectedChannels, timeRange, sortBy, durFilter, minViews, hideWatched, query, randomSeed) {
        VodFilterConfig(
            platform = platFilter,
            selectedChannelUrls = selectedChannels.map { it.lowercase() }.toSet(),
            timeRange = timeRange,
            sortBy = sortBy,
            durFilter = durFilter,
            minViews = minViews,
            hideWatched = hideWatched,
            query = query,
            randomSeed = randomSeed
        )
    }

    val filteredVods = remember(state.vods, filterCfg) {
        filterAndSortVods(state.vods, filterCfg)
    }

    val activeAdvCount = filterCfg.activeAdvancedCount()
    val hasAnyFilter = activeAdvCount > 0 || platFilter != "all" || selectedChannels.isNotEmpty() || sortBy != "date" || query.isNotBlank()
    val activeSortLabel = VOD_SORT_OPTIONS.firstOrNull { it.first == sortBy }?.second ?: "Newest"
    val activeRangeLabel = VOD_TIME_RANGES.firstOrNull { it.first == timeRange }?.second ?: "All time"

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        item(key = "vod_hdr", contentType = "header") {
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("VOD Browser", fontSize = 22.sp, fontWeight = FontWeight.Bold, color = DeckText)
                    Text(
                        if (state.loadingVods) "Loading latest uploads & VODs…"
                        else "${filteredVods.size} videos · $activeSortLabel · $activeRangeLabel",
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

        // Row 1: Platform pills (All | YouTube | Twitch | Kick)
        item(key = "vod_plats", contentType = "filters") {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                val plats = listOf("all" to "All", "youtube" to "YouTube", "twitch" to "Twitch", "kick" to "Kick")
                items(plats, key = { it.first }) { (key, label) ->
                    FilterChip(
                        selected = platFilter == key,
                        onClick = {
                            platFilter = key
                            selectedChannels = emptyList()
                        },
                        label = { Text(label, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                            selectedLabelColor = DeckAccent
                        )
                    )
                }
            }
        }

        // Row 2: Always-visible Desktop VOD Toolbar (Sort dropdown + Filters drawer toggle + Shuffle + Reset)
        item(key = "vod_toolbar", contentType = "toolbar") {
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                // Sort menu button
                item(key = "sort_menu") {
                    Box {
                        FilterChip(
                            selected = sortBy != "date",
                            onClick = { sortMenuOpen = true },
                            leadingIcon = { Icon(Icons.AutoMirrored.Filled.Sort, contentDescription = null, modifier = Modifier.size(15.dp)) },
                            label = { Text("Sort: $activeSortLabel", fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                                selectedLabelColor = DeckAccent
                            )
                        )
                        DropdownMenu(
                            expanded = sortMenuOpen,
                            onDismissRequest = { sortMenuOpen = false },
                            containerColor = DeckSurface
                        ) {
                            VOD_SORT_OPTIONS.forEach { (id, lbl) ->
                                DropdownMenuItem(
                                    text = {
                                        Text(
                                            if (sortBy == id) "✓ $lbl" else lbl,
                                            color = if (sortBy == id) DeckAccent else DeckText,
                                            fontWeight = if (sortBy == id) FontWeight.SemiBold else FontWeight.Normal,
                                            fontSize = 13.sp
                                        )
                                    },
                                    onClick = {
                                        if (id == "random") randomSeed = Random.nextInt()
                                        sortBy = id
                                        sortMenuOpen = false
                                    }
                                )
                            }
                        }
                    }
                }

                // Filters drawer toggle (Time, Length, Min Views, Unwatched)
                item(key = "filters_toggle") {
                    FilterChip(
                        selected = filtersOpen || activeAdvCount > 0,
                        onClick = { filtersOpen = !filtersOpen },
                        leadingIcon = { Icon(Icons.Default.FilterList, contentDescription = null, modifier = Modifier.size(15.dp)) },
                        label = {
                            Text(
                                if (activeAdvCount > 0) "Filters ($activeAdvCount)" else "Filters",
                                fontSize = 12.sp
                            )
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckAccent.copy(alpha = 0.2f),
                            selectedLabelColor = DeckAccent
                        )
                    )
                }

                // Quick Shuffle button (Desktop `.vb-shuffle`)
                item(key = "shuffle_btn") {
                    FilterChip(
                        selected = sortBy == "random",
                        onClick = {
                            randomSeed = Random.nextInt()
                            sortBy = "random"
                        },
                        leadingIcon = { Icon(Icons.Default.Shuffle, contentDescription = null, modifier = Modifier.size(15.dp)) },
                        label = { Text("Shuffle", fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = DeckSurfaceHigh,
                            selectedLabelColor = DeckAccent
                        )
                    )
                }

                // Quick Unwatched toggle
                item(key = "unwatched_chip") {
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

                // Reset all filters button
                if (hasAnyFilter) {
                    item(key = "reset_btn") {
                        TextButton(onClick = {
                            platFilter = "all"
                            selectedChannels = emptyList()
                            timeRange = "all"
                            sortBy = "date"
                            durFilter = "all"
                            minViews = 0L
                            hideWatched = false
                            query = ""
                        }) {
                            Text("Reset", color = DeckAccent, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        // Collapsible Advanced Filters Panel (exact Desktop parity: Time Range, Duration, Min Views)
        item(key = "vod_adv_filters", contentType = "adv_filters") {
            AnimatedVisibility(visible = filtersOpen) {
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = DeckSurface,
                    modifier = Modifier.fillMaxWidth().border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
                ) {
                    Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Time Range", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = DeckTextMuted)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            VOD_TIME_RANGES.forEach { (id, lbl) ->
                                FilterChip(
                                    selected = timeRange == id,
                                    onClick = { timeRange = id },
                                    label = { Text(lbl, fontSize = 11.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                )
                            }
                        }

                        Text("Duration", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = DeckTextMuted)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            VOD_DUR_OPTIONS.forEach { (id, lbl) ->
                                FilterChip(
                                    selected = durFilter == id,
                                    onClick = { durFilter = id },
                                    label = { Text(lbl, fontSize = 11.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                )
                            }
                        }

                        Text("Minimum Views", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = DeckTextMuted)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            VOD_MIN_VIEWS_OPTIONS.forEach { (minV, lbl) ->
                                FilterChip(
                                    selected = minViews == minV,
                                    onClick = { minViews = minV },
                                    label = { Text(lbl, fontSize = 11.sp) },
                                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = DeckAccent.copy(alpha = 0.2f), selectedLabelColor = DeckAccent)
                                )
                            }
                        }
                    }
                }
            }
        }

        // Favorite channel avatar chips strip (multi-select, matching Desktop `vbSelToggle`)
        if (favChannels.isNotEmpty()) {
            item(key = "vod_channels", contentType = "channels") {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(favChannels, key = { "ch-${it.url.lowercase()}" }) { fav ->
                        val low = fav.url.lowercase()
                        val selected = low in selectedChannels
                        val live = state.liveStatus[low]
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (selected) DeckAccent.copy(alpha = 0.18f) else DeckSurface,
                            modifier = Modifier
                                .border(1.dp, if (selected) DeckAccent else DeckBorder, RoundedCornerShape(12.dp))
                                .clickable {
                                    selectedChannels = if (selected) selectedChannels - low else selectedChannels + low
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
                        else "No VODs match the active filters. Tap Reset or refresh above.",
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
