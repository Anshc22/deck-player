package app.deck.player.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// Exact Desktop Deck Studio Theme tokens (`renderer/src/css/01-base-layout-slots.css`)
val DeckBg = Color(0xFF12151A)         // --bg
val DeckSurface = Color(0xFF1A1F26)    // --bg-raised
val DeckSurfaceHigh = Color(0xFF222831)
val DeckInset = Color(0xFF0C0E12)      // --bg-inset
val DeckBorder = Color(0xFF2A3038)     // --line
val DeckText = Color(0xFFE9E7E0)       // --text
val DeckTextMuted = Color(0xFF8B93A1)  // --text-dim
val DeckAccent = Color(0xFFFFB64A)     // --focus (Desktop Deck warm studio amber)
val DeckTally = Color(0xFFFF5A36)      // --tally (Desktop Deck studio tally orange-red)
val DeckTallyDim = Color(0xFF7A2E1E)   // --tally-dim
val DeckGreen = Color(0xFF2FBF71)      // Desktop Deck watched/online green
val DeckAmber = Color(0xFFFFB64A)
val DeckRed = Color(0xFFFF5A36)
val DeckPurple = Color(0xFF9146FF)     // --twitch

// Platform brand colors (`01-base-layout-slots.css` & `DECK_PLAT_SVG`)
val BrandYouTube = Color(0xFFFF0033)
val BrandTwitch = Color(0xFF9146FF)
val BrandKick = Color(0xFF53FC18)
val BrandSpotify = Color(0xFF1DB954)
val BrandDgg = Color(0xFF59AEEA)
val BrandRumble = Color(0xFF85C742)

private val DeckColorScheme = darkColorScheme(
    primary = DeckAccent,
    onPrimary = Color(0xFF1A0D08), // --on-accent
    primaryContainer = Color(0xFF332615),
    onPrimaryContainer = Color(0xFFFFE0B2),
    secondary = DeckGreen,
    onSecondary = Color(0xFF061A0E),
    tertiary = DeckTally,
    onTertiary = Color(0xFF1A0D08),
    background = DeckBg,
    onBackground = DeckText,
    surface = DeckSurface,
    onSurface = DeckText,
    surfaceVariant = DeckSurfaceHigh,
    onSurfaceVariant = DeckTextMuted,
    outline = DeckBorder,
    error = DeckTally,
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
fun DeckTheme(
    themePreset: String = "studio",
    content: @Composable () -> Unit
) {
    val scheme = when (themePreset.lowercase()) {
        "amoled" -> DeckColorScheme.copy(
            background = Color(0xFF000000),
            surface = Color(0xFF0B0D10),
            surfaceVariant = Color(0xFF151920)
        )
        "midnight" -> DeckColorScheme.copy(
            primary = Color(0xFF58A6FF),
            background = Color(0xFF0B1020),
            surface = Color(0xFF131B2E),
            surfaceVariant = Color(0xFF1B2640)
        )
        "crimson" -> DeckColorScheme.copy(
            primary = Color(0xFFFF5A36),
            background = Color(0xFF160E12),
            surface = Color(0xFF21161C),
            surfaceVariant = Color(0xFF2C1E26)
        )
        else -> DeckColorScheme
    }
    MaterialTheme(
        colorScheme = scheme,
        typography = DeckTypography,
        content = content
    )
}
