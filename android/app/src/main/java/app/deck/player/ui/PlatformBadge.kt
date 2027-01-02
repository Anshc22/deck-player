package app.deck.player.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.deck.player.ui.theme.BrandDgg
import app.deck.player.ui.theme.BrandLinkers
import app.deck.player.ui.theme.BrandKick
import app.deck.player.ui.theme.BrandRumble
import app.deck.player.ui.theme.BrandSpotify
import app.deck.player.ui.theme.BrandTwitch
import app.deck.player.ui.theme.BrandYouTube
import app.deck.player.ui.theme.DeckAccent
import app.deck.player.ui.theme.DeckBorder
import app.deck.player.ui.theme.DeckSurface
import app.deck.player.ui.theme.DeckTally
import app.deck.player.ui.theme.DeckText
import app.deck.player.ui.theme.DeckTextMuted
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlin.math.abs

/**
 * Exact Compose vector replica of Desktop Deck's `DECK_PLAT_SVG` platform marks
 * (`renderer/src/js/11-spotify-settings-queue-glue.js`).
 */
@Composable
fun PlatformIcon(
    platform: String,
    modifier: Modifier = Modifier,
    size: Dp = 14.dp
) {
    val p = platform.trim().lowercase()
    val accentColor = DeckAccent
    val mutedColor = DeckTextMuted
    Canvas(modifier = modifier.size(size)) {
        val w = this.size.width
        val h = this.size.height
        val sx = w / 24f
        val sy = h / 24f

        when (p) {
            "youtube", "youtube-channel" -> {
                drawRoundRect(
                    color = BrandYouTube,
                    topLeft = Offset(1f * sx, 4.5f * sy),
                    size = Size(22f * sx, 15f * sy),
                    cornerRadius = CornerRadius(4.5f * sx, 4.5f * sy)
                )
                val tri = Path().apply {
                    moveTo(9.8f * sx, 8.6f * sy)
                    lineTo(9.8f * sx, 15.4f * sy)
                    lineTo(15.7f * sx, 12f * sy)
                    close()
                }
                drawPath(tri, color = Color.White)
            }
            "twitch" -> {
                val outer = Path().apply {
                    moveTo(4.4f * sx, 1.5f * sy)
                    lineTo(2f * sx, 5.8f * sy)
                    lineTo(2f * sx, 20.4f * sy)
                    lineTo(7f * sx, 20.4f * sy)
                    lineTo(7f * sx, 23f * sy)
                    lineTo(9.8f * sx, 23f * sy)
                    lineTo(12.4f * sx, 20.4f * sy)
                    lineTo(16.3f * sx, 20.4f * sy)
                    lineTo(22f * sx, 14.7f * sy)
                    lineTo(22f * sx, 1.5f * sy)
                    close()
                }
                drawPath(outer, color = BrandTwitch)
                val inner = Path().apply {
                    moveTo(6.2f * sx, 3.4f * sy)
                    lineTo(20.1f * sx, 3.4f * sy)
                    lineTo(20.1f * sx, 13.8f * sy)
                    lineTo(16.9f * sx, 17f * sy)
                    lineTo(12.5f * sx, 17f * sy)
                    lineTo(9.9f * sx, 19.6f * sy)
                    lineTo(9.9f * sx, 17f * sy)
                    lineTo(6.2f * sx, 17f * sy)
                    close()
                }
                drawPath(inner, color = Color.White)
                drawRect(BrandTwitch, Offset(11f * sx, 7f * sy), Size(1.9f * sx, 5.4f * sy))
                drawRect(BrandTwitch, Offset(15.7f * sx, 7f * sy), Size(1.9f * sx, 5.4f * sy))
            }
            "kick" -> {
                drawRoundRect(
                    color = BrandKick,
                    topLeft = Offset(1.5f * sx, 1.5f * sy),
                    size = Size(21f * sx, 21f * sy),
                    cornerRadius = CornerRadius(5f * sx, 5f * sy)
                )
                val kPath = Path().apply {
                    moveTo(6.5f * sx, 5.5f * sy)
                    lineTo(10.7f * sx, 5.5f * sy)
                    lineTo(10.7f * sx, 9.3f * sy)
                    lineTo(12.1f * sx, 9.3f * sy)
                    lineTo(12.1f * sx, 7.4f * sy)
                    lineTo(14f * sx, 7.4f * sy)
                    lineTo(14f * sx, 5.5f * sy)
                    lineTo(18.3f * sx, 5.5f * sy)
                    lineTo(18.3f * sx, 10.1f * sy)
                    lineTo(16.4f * sx, 10.1f * sy)
                    lineTo(16.4f * sx, 12f * sy)
                    lineTo(14.5f * sx, 12f * sy)
                    lineTo(14.5f * sx, 12.1f * sy)
                    lineTo(16.4f * sx, 12.1f * sy)
                    lineTo(16.4f * sx, 14f * sy)
                    lineTo(18.3f * sx, 14f * sy)
                    lineTo(18.3f * sx, 18.5f * sy)
                    lineTo(14f * sx, 18.5f * sy)
                    lineTo(14f * sx, 16.6f * sy)
                    lineTo(12.1f * sx, 16.6f * sy)
                    lineTo(12.1f * sx, 14.7f * sy)
                    lineTo(10.7f * sx, 14.7f * sy)
                    lineTo(10.7f * sx, 18.5f * sy)
                    lineTo(6.5f * sx, 18.5f * sy)
                    close()
                }
                drawPath(kPath, color = Color(0xFF0B0E0F))
            }
            "spotify" -> {
                drawCircle(color = BrandSpotify, radius = 10f * sx, center = Offset(12f * sx, 12f * sy))
                val sw = 1.6f * sx
                drawLine(Color(0xFF191414), Offset(7.5f * sx, 9.8f * sy), Offset(16.5f * sx, 10.8f * sy), sw, StrokeCap.Round)
                drawLine(Color(0xFF191414), Offset(8.2f * sx, 12.8f * sy), Offset(15.6f * sx, 13.6f * sy), sw, StrokeCap.Round)
                drawLine(Color(0xFF191414), Offset(9.0f * sx, 15.6f * sy), Offset(14.6f * sx, 16.2f * sy), sw, StrokeCap.Round)
            }
            "x", "twitter" -> {
                drawRoundRect(Color(0xFF111317), Offset(1.5f * sx, 1.5f * sy), Size(21f * sx, 21f * sy), CornerRadius(5f * sx, 5f * sy))
                val sw = 2.4f * sx
                drawLine(Color(0xFFE7E9EA), Offset(6.5f * sx, 6.2f * sy), Offset(17.5f * sx, 17.8f * sy), sw, StrokeCap.Round)
                drawLine(Color(0xFFE7E9EA), Offset(17.5f * sx, 6.2f * sy), Offset(6.5f * sx, 17.8f * sy), sw, StrokeCap.Round)
            }
            "dgg" -> {
                drawRoundRect(BrandDgg, Offset(2f * sx, 4f * sy), Size(20f * sx, 13f * sy), CornerRadius(3f * sx, 3f * sy))
                drawCircle(Color(0xFF0B0E12), 1.5f * sx, Offset(9f * sx, 10.5f * sy))
                drawCircle(Color(0xFF0B0E12), 1.5f * sx, Offset(15f * sx, 10.5f * sy))
            }
            "linkers" -> {
                drawRoundRect(BrandLinkers, Offset(1.5f * sx, 1.5f * sy), Size(21f * sx, 21f * sy), CornerRadius(5f * sx, 5f * sy))
                val sw = 2f * sx
                drawLine(Color.White, Offset(8.2f * sx, 12.8f * sy), Offset(12.4f * sx, 8.6f * sy), sw, StrokeCap.Round)
                drawLine(Color.White, Offset(11.6f * sx, 15.4f * sy), Offset(15.8f * sx, 11.2f * sy), sw, StrokeCap.Round)
                drawLine(Color.White, Offset(9.6f * sx, 14.4f * sy), Offset(14.4f * sx, 9.6f * sy), sw, StrokeCap.Round)
            }
            "rumble" -> {
                drawRoundRect(BrandRumble, Offset(1.5f * sx, 1.5f * sy), Size(21f * sx, 21f * sy), CornerRadius(5f * sx, 5f * sy))
                val tri = Path().apply {
                    moveTo(9f * sx, 7.5f * sy)
                    lineTo(17f * sx, 12f * sy)
                    lineTo(9f * sx, 16.5f * sy)
                    close()
                }
                drawPath(tri, Color(0xFF0B0E0F))
            }
            "local", "offline", "lan" -> {
                drawRoundRect(
                    color = accentColor,
                    topLeft = Offset(2f * sx, 4f * sy),
                    size = Size(20f * sx, 16f * sy),
                    cornerRadius = CornerRadius(4f * sx, 4f * sy)
                )
                val tri = Path().apply {
                    moveTo(9.5f * sx, 8.2f * sy)
                    lineTo(16.2f * sx, 12f * sy)
                    lineTo(9.5f * sx, 15.8f * sy)
                    close()
                }
                drawPath(tri, color = Color(0xFF1A0D08))
            }
            else -> {
                val stroke = Stroke(width = 1.8f * sx)
                drawCircle(mutedColor, radius = 8.5f * sx, center = Offset(12f * sx, 12f * sy), style = stroke)
                drawLine(mutedColor, Offset(3.5f * sx, 12f * sy), Offset(20.5f * sx, 12f * sy), 1.4f * sx)
                drawLine(mutedColor, Offset(12f * sx, 3.5f * sy), Offset(12f * sx, 20.5f * sy), 1.4f * sx)
            }
        }
    }
}

/**
 * Exact Compose replica of Desktop Deck's `.dk-avp` + `.dk-plat-badge` combo:
 * Circular channel avatar (real portrait or deterministic colored monogram)
 * with the vector platform icon nestled in the bottom-right corner with a crisp cutout ring.
 */
@Composable
fun ChannelPlatformAvatar(
    channelName: String,
    platform: String,
    avatarUrl: String? = null,
    size: Dp = 36.dp,
    isLive: Boolean = false,
    ringColor: Color = DeckSurface,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    val badgeSize = (size.value * 0.42f).coerceIn(10f, 18f).dp
    val initials = channelName
        .split(Regex("[\\s·._-]+"))
        .filter { it.isNotBlank() }
        .take(2)
        .joinToString("") { it.take(1).uppercase() }
        .ifBlank { "?" }

    val fallbackBg = avatarTintFor(channelName, platform)

    Box(
        modifier = modifier.size(size),
        contentAlignment = Alignment.Center
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(CircleShape)
                .background(fallbackBg)
                .border(
                    width = if (isLive) 2.dp else 1.dp,
                    color = if (isLive) DeckTally else DeckBorder,
                    shape = CircleShape
                ),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = initials,
                fontSize = (size.value * 0.36f).coerceIn(10f, 16f).sp,
                fontWeight = FontWeight.Bold,
                color = DeckText
            )
            if (!avatarUrl.isNullOrBlank()) {
                AsyncImage(
                    model = ImageRequest.Builder(context)
                        .data(avatarUrl)
                        .size(128, 128)
                        .build(),
                    contentDescription = channelName,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            }
        }

        // Bottom-right platform icon badge (exact `.dk-avp .dk-plat-badge` placement & cutout)
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .offset(x = 3.dp, y = 3.dp)
                .clip(RoundedCornerShape(4.dp))
                .background(ringColor)
                .padding(1.5.dp),
            contentAlignment = Alignment.Center
        ) {
            PlatformIcon(platform = platform, size = badgeSize)
        }
    }
}

private fun avatarTintFor(name: String, platform: String): Color {
    val palette = listOf(
        Color(0xFF2B3548),
        Color(0xFF3A2B45),
        Color(0xFF243C38),
        Color(0xFF423125),
        Color(0xFF3D2730),
        Color(0xFF283A4A)
    )
    val idx = abs((name.lowercase() + ":" + platform.lowercase()).hashCode()) % palette.size
    return palette[idx]
}
