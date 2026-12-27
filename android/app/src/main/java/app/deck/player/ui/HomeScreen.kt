package app.deck.player.ui

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Computer
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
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
import app.deck.player.data.ContinueItem
import app.deck.player.data.DeckRepository
import app.deck.player.data.DeckUiState
import app.deck.player.data.OnlineLanPeer
import app.deck.player.data.SavedMediaItem
import app.deck.player.player.VideoPlayerActivity
import app.deck.player.player.WebMediaActivity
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
import java.io.File

@Composable
fun HomeScreen(
    state: DeckUiState,
    repository: DeckRepository,
    onJumpToTab: (Int) -> Unit,
    onOpenSearch: () -> Unit = {}
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val synced = state.syncStatus.signedIn && state.syncStatus.unlocked
    val liveChannels = remember(state.liveStatus) {
        state.liveStatus.values.filter { it.isLive }.sortedByDescending { it.viewerCount }
    }

    val openLocalVideo = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            val name = uri.lastPathSegment?.substringAfterLast('/') ?: "Local Video"
            VideoPlayerActivity.launchDirect(
                context = context,
                mediaUri = uri.toString(),
                originUrl = uri.toString(),
                title = DeckRepository.cleanMediaTitle(name),
                subtitle = "Phone storage"
            )
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        // Header bar
        item(key = "header", contentType = "header") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text("Deck", fontSize = 24.sp, fontWeight = FontWeight.Bold, color = DeckText)
                    val subtitle = when {
                        state.syncStatus.syncing -> "Syncing cloud vault…"
                        synced -> "Synced · ${state.syncStatus.email}"
                        else -> "Link your Deck account to sync & stream"
                    }
                    Text(subtitle, fontSize = 12.sp, color = DeckTextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                IconButton(onClick = onOpenSearch) {
                    Icon(Icons.Default.Search, contentDescription = "Universal Search", tint = DeckText)
                }
                IconButton(onClick = { openLocalVideo.launch(arrayOf("video/*")) }) {
                    Icon(Icons.Default.FolderOpen, contentDescription = "Open phone video", tint = DeckTextMuted)
                }
                if (synced) {
                    IconButton(onClick = {
                        scope.launch {
                            repository.syncNow()
                            repository.probeLanPeers()
                            repository.refreshLiveStatus()
                        }
                    }) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = DeckAccent)
                    }
                }
                Surface(
                    shape = CircleShape,
                    color = if (synced) DeckGreen.copy(alpha = 0.16f) else DeckSurfaceHigh,
                    modifier = Modifier.clickable { onJumpToTab(4) }
                ) {
                    Icon(
                        if (synced) Icons.Default.CloudDone else Icons.Default.CloudOff,
                        contentDescription = "Sync status",
                        tint = if (synced) DeckGreen else DeckTextMuted,
                        modifier = Modifier.padding(10.dp).size(20.dp)
                    )
                }
            }
        }

        // Onboarding CTA if not linked yet
        if (!synced) {
            item(key = "onboard", contentType = "banner") {
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = DeckSurface,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(1.dp, DeckBorder, RoundedCornerShape(16.dp))
                ) {
                    Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Connect to your Deck Cloud", fontWeight = FontWeight.SemiBold, fontSize = 16.sp, color = DeckText)
                        Text(
                            "Sign in with your Supabase Cloud Sync account and passphrase to sync your Library, Queue, Favorites, Resume progress, and stream or download episodes from your PCs.",
                            fontSize = 13.sp,
                            color = DeckTextMuted
                        )
                        Button(
                            onClick = { onJumpToTab(4) },
                            colors = ButtonDefaults.buttonColors(containerColor = DeckAccent, contentColor = Color(0xFF06131D))
                        ) {
                            Text("Link Account", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
        }

        // Live Now strip (YouTube, Twitch & Kick Favorites currently streaming — exact Desktop .dk-avp + .dk-plat-badge combo)
        if (liveChannels.isNotEmpty()) {
            item(key = "live_hdr", contentType = "section") {
                SectionHeader(title = "Live Now (${liveChannels.size})", actionLabel = "Favorites", onAction = { onJumpToTab(3) })
            }
            item(key = "live_row", contentType = "live") {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(liveChannels, key = { it.url }, contentType = { "live_chip" }) { ch ->
                        val openUrl = if (ch.platform == "youtube" && ch.gameName.startsWith("http")) ch.gameName else ch.url
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = DeckSurface,
                            modifier = Modifier
                                .width(228.dp)
                                .border(1.dp, DeckRed.copy(alpha = 0.55f), RoundedCornerShape(14.dp))
                                .clickable { WebMediaActivity.launch(context, openUrl, ch.channelName) }
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                ChannelPlatformAvatar(
                                    channelName = ch.channelName,
                                    platform = ch.platform,
                                    avatarUrl = ch.avatarUrl,
                                    size = 38.dp,
                                    isLive = true,
                                    ringColor = DeckSurface
                                )
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                        Text(ch.channelName, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                        Text("${ch.viewerCount}", fontSize = 11.sp, color = DeckRed, fontWeight = FontWeight.SemiBold)
                                    }
                                    Text(ch.streamTitle.ifBlank { ch.gameName.ifBlank { "Live stream" } }, fontSize = 11.sp, color = DeckTextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Online PCs strip
        if (synced || state.downloadedFiles.isNotEmpty()) {
            item(key = "pcs_header", contentType = "section") {
                SectionHeader(
                    title = "Your PCs & Offline Library",
                    actionLabel = "Browse all",
                    onAction = { onJumpToTab(2) }
                )
            }
            item(key = "pcs_strip", contentType = "pcs") {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(state.peers, key = { it.peerId }, contentType = { "peer" }) { peer ->
                        PeerStatusCard(peer = peer, onClick = { onJumpToTab(2) })
                    }
                    item(key = "offline_chip", contentType = "peer") {
                        Surface(
                            shape = RoundedCornerShape(14.dp),
                            color = DeckSurface,
                            modifier = Modifier
                                .border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
                                .clickable { onJumpToTab(2) }
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Box(modifier = Modifier.size(10.dp).clip(CircleShape).background(DeckAccent))
                                Column {
                                    Text("Saved on phone", fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = DeckText)
                                    Text("${state.downloadedFiles.size} offline file(s)", fontSize = 11.sp, color = DeckTextMuted)
                                }
                            }
                        }
                    }
                }
            }
        }

        // Continue Watching shelf
        if (state.continueWatching.isNotEmpty()) {
            item(key = "cw_header", contentType = "section") {
                SectionHeader(title = "Continue Watching", actionLabel = null, onAction = {})
            }
            item(key = "cw_row", contentType = "carousel") {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    items(state.continueWatching, key = { it.key }, contentType = { "cw_card" }) { item ->
                        ContinueCard(item = item) {
                            when {
                                !item.localPath.isNullOrBlank() && File(item.localPath).exists() -> {
                                    VideoPlayerActivity.launchDirect(
                                        context,
                                        Uri.fromFile(File(item.localPath)).toString(),
                                        item.url,
                                        item.title,
                                        "Offline on phone",
                                        resumeSec = item.resumeSec,
                                        episodeId = item.episodeId.orEmpty()
                                    )
                                }
                                !item.streamUrl.isNullOrBlank() -> {
                                    VideoPlayerActivity.launchDirect(
                                        context,
                                        item.streamUrl,
                                        item.url,
                                        item.title,
                                        "Streaming from PC",
                                        token = item.token.orEmpty(),
                                        accountTag = item.accountTag.orEmpty(),
                                        resumeSec = item.resumeSec,
                                        episodeId = item.episodeId.orEmpty()
                                    )
                                }
                                else -> WebMediaActivity.launch(context, item.url, item.title)
                            }
                        }
                    }
                }
            }
        }

        // Saved Library preview
        if (state.library.isNotEmpty()) {
            item(key = "lib_header", contentType = "section") {
                SectionHeader(
                    title = "Saved Library (${state.library.size})",
                    actionLabel = "See all",
                    onAction = { onJumpToTab(3) }
                )
            }
            items(state.library.take(6), key = { "lib-${it.key}" }, contentType = { "saved_row" }) { item ->
                CompactMediaRow(item = item) {
                    WebMediaActivity.launch(context, item.url, item.title)
                }
            }
        }

        // Favorites preview
        if (state.favorites.isNotEmpty()) {
            item(key = "fav_header", contentType = "section") {
                SectionHeader(
                    title = "Favorites (${state.favorites.size})",
                    actionLabel = "See all",
                    onAction = { onJumpToTab(3) }
                )
            }
            items(state.favorites.take(5), key = { "fav-${it.key}" }, contentType = { "saved_row" }) { item ->
                val live = state.liveStatus[item.url.lowercase()]?.takeIf { it.isLive }
                CompactMediaRow(
                    item = if (live != null) item.copy(subtitle = "${live.viewerCount} watching · ${live.streamTitle.ifBlank { item.subtitle }}") else item,
                    liveBadge = if (live != null) "LIVE" else null,
                    channelMode = true,
                    avatarOverride = live?.avatarUrl ?: state.liveStatus[item.url.lowercase()]?.avatarUrl
                ) {
                    val openUrl = if (live != null && live.platform == "youtube" && live.gameName.startsWith("http")) live.gameName else item.url
                    WebMediaActivity.launch(context, openUrl, item.title)
                }
            }
        }

        item(key = "bottom_spacer") { Spacer(Modifier.height(12.dp)) }
    }
}

@Composable
private fun SectionHeader(title: String, actionLabel: String?, onAction: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(title, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = DeckText, modifier = Modifier.weight(1f))
        if (actionLabel != null) {
            TextButton(onClick = onAction) {
                Text(actionLabel, color = DeckAccent, fontSize = 13.sp)
            }
        }
    }
}

@Composable
private fun PeerStatusCard(peer: OnlineLanPeer, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = Modifier
            .border(1.dp, if (peer.online) DeckGreen.copy(alpha = 0.45f) else DeckBorder, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(
                Icons.Default.Computer,
                contentDescription = null,
                tint = if (peer.online) DeckGreen else DeckTextMuted,
                modifier = Modifier.size(20.dp)
            )
            Column {
                Text(peer.displayName, fontWeight = FontWeight.SemiBold, fontSize = 13.sp, color = DeckText)
                val sub = if (peer.online) "${peer.fileCount} files · ${peer.latencyMs}ms" else "Offline"
                Text(sub, fontSize = 11.sp, color = if (peer.online) DeckGreen else DeckTextMuted)
            }
        }
    }
}

@Composable
private fun ContinueCard(item: ContinueItem, onClick: () -> Unit) {
    val context = LocalContext.current
    val pct = if (item.durationSec > 0L) (item.resumeSec.toFloat() / item.durationSec.toFloat()).coerceIn(0f, 1f) else 0.25f

    Surface(
        shape = RoundedCornerShape(14.dp),
        color = DeckSurface,
        modifier = Modifier
            .width(210.dp)
            .border(1.dp, DeckBorder, RoundedCornerShape(14.dp))
            .clickable(onClick = onClick)
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .background(DeckSurfaceHigh)
            ) {
                if (!item.thumbUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = ImageRequest.Builder(context).data(item.thumbUrl).size(420, 236).build(),
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                }
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(6.dp)
                        .clip(RoundedCornerShape(5.dp))
                        .background(Color(0xCC12151A))
                        .padding(4.dp)
                ) {
                    PlatformIcon(platform = item.platform, size = 14.dp)
                }
                Box(
                    modifier = Modifier
                        .align(Alignment.Center)
                        .size(38.dp)
                        .clip(CircleShape)
                        .background(Color(0x99000000)),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Default.PlayArrow, contentDescription = "Resume", tint = Color.White)
                }
                LinearProgressIndicator(
                    progress = { pct },
                    color = DeckAccent,
                    trackColor = Color(0x66000000),
                    modifier = Modifier.fillMaxWidth().height(3.dp).align(Alignment.BottomCenter)
                )
            }
            Column(modifier = Modifier.padding(10.dp)) {
                Text(item.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val timeText = "${formatShortTime(item.resumeSec)} · ${item.platform.uppercase()}"
                Text(timeText, fontSize = 11.sp, color = DeckTextMuted)
            }
        }
    }
}

@Composable
fun CompactMediaRow(
    item: SavedMediaItem,
    liveBadge: String? = null,
    channelMode: Boolean = false,
    avatarOverride: String? = null,
    onClick: () -> Unit
) {
    val context = LocalContext.current
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = DeckSurface,
        modifier = Modifier
            .fillMaxWidth()
            .border(1.dp, if (liveBadge != null) DeckRed.copy(alpha = 0.55f) else DeckBorder, RoundedCornerShape(12.dp))
            .clickable(onClick = onClick)
    ) {
        Row(
            modifier = Modifier.padding(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (channelMode) {
                ChannelPlatformAvatar(
                    channelName = item.title,
                    platform = item.platform,
                    avatarUrl = avatarOverride ?: item.avatarUrl,
                    size = 42.dp,
                    isLive = liveBadge != null,
                    ringColor = DeckSurface
                )
            } else {
                Box(
                    modifier = Modifier
                        .width(84.dp)
                        .aspectRatio(16f / 9f)
                        .clip(RoundedCornerShape(8.dp))
                        .background(DeckSurfaceHigh),
                    contentAlignment = Alignment.Center
                ) {
                    if (!item.thumbUrl.isNullOrBlank()) {
                        AsyncImage(
                            model = ImageRequest.Builder(context).data(item.thumbUrl).size(240, 135).build(),
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    } else {
                        Icon(Icons.Default.PlayArrow, contentDescription = null, tint = DeckTextMuted)
                    }
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(4.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(Color(0xD912151A))
                            .padding(2.dp)
                    ) {
                        PlatformIcon(platform = item.platform, size = 12.dp)
                    }
                    if (liveBadge != null) {
                        Surface(
                            shape = RoundedCornerShape(4.dp),
                            color = DeckRed,
                            modifier = Modifier.align(Alignment.TopStart).padding(4.dp)
                        ) {
                            Text(liveBadge, fontSize = 9.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp))
                        }
                    }
                }
            }
            Column(modifier = Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(item.title, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = DeckText, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                    if (channelMode && liveBadge != null) {
                        Surface(shape = RoundedCornerShape(4.dp), color = DeckRed) {
                            Text(liveBadge, fontSize = 9.sp, fontWeight = FontWeight.Bold, color = Color.White, modifier = Modifier.padding(horizontal = 5.dp, vertical = 1.dp))
                        }
                    }
                }
                Spacer(Modifier.height(3.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (!channelMode) {
                        ChannelPlatformAvatar(
                            channelName = item.subtitle.ifBlank { item.title },
                            platform = item.platform,
                            avatarUrl = avatarOverride ?: item.avatarUrl,
                            size = 24.dp,
                            ringColor = DeckSurface
                        )
                    }
                    Text(
                        buildString {
                            append(item.subtitle)
                            if (item.watched) append(" · ✓ Watched")
                            else if (item.resumeSec > 10L) append(" · ${formatShortTime(item.resumeSec)}")
                        },
                        fontSize = 11.sp,
                        color = if (item.watched) DeckGreen else DeckTextMuted,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                }
            }
        }
    }
}

fun formatShortTime(sec: Long): String {
    val s = sec.coerceAtLeast(0L)
    val h = s / 3600L
    val m = (s % 3600L) / 60L
    val r = s % 60L
    return if (h > 0L) "%d:%02d:%02d".format(h, m, r) else "%d:%02d".format(m, r)
}
