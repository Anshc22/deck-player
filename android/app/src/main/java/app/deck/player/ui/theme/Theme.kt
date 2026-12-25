package app.deck.player.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

val DeckBg = Color(0xFF0B0D12)
val DeckSurface = Color(0xFF131720)
val DeckSurfaceHigh = Color(0xFF1B212E)
val DeckBorder = Color(0xFF263042)
val DeckText = Color(0xFFF1F5F9)
val DeckTextMuted = Color(0xFF94A3B8)
val DeckAccent = Color(0xFF38BDF8)
val DeckGreen = Color(0xFF22C55E)
val DeckAmber = Color(0xFFF59E0B)
val DeckRed = Color(0xFFEF4444)
val DeckPurple = Color(0xFFA855F7)

private val DeckColorScheme = darkColorScheme(
    primary = DeckAccent,
    onPrimary = Color(0xFF06131D),
    primaryContainer = Color(0xFF113047),
    onPrimaryContainer = Color(0xFFBAE6FD),
    secondary = DeckGreen,
    onSecondary = Color(0xFF041A0C),
    background = DeckBg,
    onBackground = DeckText,
    surface = DeckSurface,
    onSurface = DeckText,
    surfaceVariant = DeckSurfaceHigh,
    onSurfaceVariant = DeckTextMuted,
    outline = DeckBorder,
    error = DeckRed,
    onError = Color.White
)

private val DeckTypography = Typography(
    headlineSmall = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold, color = DeckText),
    titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = DeckText),
    titleSmall = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = DeckText),
    bodyMedium = TextStyle(fontSize = 14.sp, color = DeckText),
    bodySmall = TextStyle(fontSize = 12.sp, color = DeckTextMuted),
    labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Medium, color = DeckText)
)

@Composable
fun DeckTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = DeckColorScheme,
        typography = DeckTypography,
        content = content
    )
}
