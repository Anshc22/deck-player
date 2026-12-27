package app.deck.player.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.deck.player.data.LiveChatClient
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBg
import app.deck.player.ui.theme.DeckGreen
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckSurfaceHigh
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted

/**
 * Native 60-120 FPS Compose Live Chat view backed by [LiveChatClient]
 * (Twitch IRC WebSocket, Kick Pusher WebSocket, YouTube InnerTube Live Chat).
 */
@Composable
fun NativeLiveChatPanel(
    platform: String,
    targetId: String,
    modifier: Modifier = Modifier
) {
    val scope = rememberCoroutineScope()
    val client = remember(platform, targetId) { LiveChatClient() }
    val chatState by client.state.collectAsStateWithLifecycle()
    val listState = rememberLazyListState()

    fun connect() {
        when (platform) {
            "twitch" -> client.startTwitch(targetId)
            "kick" -> client.startKick(targetId, scope)
            "youtube" -> client.startYouTube(targetId, scope)
        }
    }

    DisposableEffect(platform, targetId) {
        connect()
        onDispose { client.stop() }
    }

    LaunchedEffect(chatState.messages.size) {
        if (chatState.messages.isNotEmpty()) {
            val lastIdx = chatState.messages.lastIndex
            val nearBottom = listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index?.let { it >= lastIdx - 4 } ?: true
            if (nearBottom) {
                runCatching { listState.animateScrollToItem(lastIdx) }
            }
        }
    }

    Column(modifier = modifier.fillMaxSize().background(DeckBg)) {
        // Live status bar
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(DeckSurface)
                .padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(if (chatState.connected) DeckGreen else DeckAccent)
            )
            Text(
                text = "${chatState.status} · ${chatState.messages.size} msgs",
                fontSize = 11.sp,
                color = if (chatState.connected) DeckText else DeckTextMuted,
                modifier = Modifier.weight(1f)
            )
            IconButton(onClick = { connect() }, modifier = Modifier.size(26.dp)) {
                Icon(Icons.Default.Refresh, contentDescription = "Reconnect chat", tint = DeckAccent, modifier = Modifier.size(16.dp))
            }
        }

        if (chatState.messages.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize().padding(20.dp), contentAlignment = Alignment.Center) {
                Text(
                    text = if (chatState.connected) "Connected to live chat — waiting for messages…" else chatState.status,
                    fontSize = 12.sp,
                    color = DeckTextMuted
                )
            }
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                items(chatState.messages, key = { it.id }) { msg ->
                    val authorColor = remember(msg.colorHex, msg.author) {
                        parseChatColor(msg.colorHex, msg.author)
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.Top,
                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        if (msg.badge.isNotBlank()) {
                            Surface(
                                shape = RoundedCornerShape(4.dp),
                                color = DeckSurfaceHigh,
                                modifier = Modifier.padding(top = 2.dp)
                            ) {
                                Text(
                                    text = msg.badge,
                                    fontSize = 9.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = DeckAccent,
                                    modifier = Modifier.padding(horizontal = 4.dp, vertical = 1.dp)
                                )
                            }
                        }
                        Text(
                            text = buildAnnotatedString {
                                withStyle(SpanStyle(color = authorColor, fontWeight = FontWeight.SemiBold)) {
                                    append(msg.author)
                                    append(": ")
                                }
                                withStyle(SpanStyle(color = DeckText)) {
                                    append(msg.text)
                                }
                            },
                            fontSize = 13.sp,
                            lineHeight = 18.sp,
                            modifier = Modifier.weight(1f)
                        )
                    }
                }
            }
        }
    }
}

private val FALLBACK_CHAT_COLORS = listOf(
    Color(0xFFFF7A7A), Color(0xFF6CC4FF), Color(0xFF7BE495), Color(0xFFFFC857),
    Color(0xFFD29BFF), Color(0xFFFF9F68), Color(0xFF5EEAD4), Color(0xFFF472B6)
)

private fun parseChatColor(hex: String, author: String): Color {
    val clean = hex.trim().removePrefix("#")
    if (clean.length == 6) {
        val rgb = clean.toLongOrNull(16)
        if (rgb != null) return Color(0xFF000000L or rgb)
    }
    val idx = (author.hashCode() and 0x7fffffff) % FALLBACK_CHAT_COLORS.size
    return FALLBACK_CHAT_COLORS[idx]
}
