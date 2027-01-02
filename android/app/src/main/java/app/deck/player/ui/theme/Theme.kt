package app.deck.player.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

@Immutable
data class DeckPalette(
    val id: String,
    val label: String,
    val isLight: Boolean = false,
    val bg: Color,
    val surface: Color,
    val surfaceHigh: Color,
    val inset: Color,
    val border: Color,
    val text: Color,
    val textMuted: Color,
    val accent: Color,
    val tally: Color = Color(0xFFFF5A36),
    val tallyDim: Color = Color(0xFF7A2E1E),
    val green: Color = Color(0xFF2FBF71)
)

/**
 * Exact Android port of Desktop Deck's `DECK_THEME_CATALOG` (`renderer/src/js/15-appearance.js`).
 */
val DeckThemeCatalog: List<DeckPalette> = listOf(
    DeckPalette(
        id = "default",
        label = "Deck Studio",
        bg = Color(0xFF12151A),
        surface = Color(0xFF1A1F26),
        surfaceHigh = Color(0xFF222831),
        inset = Color(0xFF0C0E12),
        border = Color(0xFF2A3038),
        text = Color(0xFFE9E7E0),
        textMuted = Color(0xFF8B93A1),
        accent = Color(0xFFFFB64A)
    ),
    DeckPalette(
        id = "obsidian",
        label = "AMOLED Black",
        bg = Color(0xFF000000),
        surface = Color(0xFF0B0D10),
        surfaceHigh = Color(0xFF151920),
        inset = Color(0xFF000000),
        border = Color(0xFF242933),
        text = Color(0xFFF2F4F8),
        textMuted = Color(0xFF8C95A6),
        accent = Color(0xFFFFB64A)
    ),
    DeckPalette(
        id = "midnight",
        label = "Midnight",
        bg = Color(0xFF0A0D16),
        surface = Color(0xFF121829),
        surfaceHigh = Color(0xFF1B243B),
        inset = Color(0xFF070910),
        border = Color(0xFF273452),
        text = Color(0xFFE8EEF9),
        textMuted = Color(0xFF8D9BB8),
        accent = Color(0xFF6EA8FE)
    ),
    DeckPalette(
        id = "ember",
        label = "Ember",
        bg = Color(0xFF1A1210),
        surface = Color(0xFF241916),
        surfaceHigh = Color(0xFF30221D),
        inset = Color(0xFF120C0A),
        border = Color(0xFF422E27),
        text = Color(0xFFF4EAE6),
        textMuted = Color(0xFFB39B92),
        accent = Color(0xFFFF8A5B)
    ),
    DeckPalette(
        id = "forest",
        label = "Forest",
        bg = Color(0xFF0E1410),
        surface = Color(0xFF151E18),
        surfaceHigh = Color(0xFF1D2A22),
        inset = Color(0xFF090E0B),
        border = Color(0xFF293B2F),
        text = Color(0xFFE8F2EC),
        textMuted = Color(0xFF8CA696),
        accent = Color(0xFF5DCA8A)
    ),
    DeckPalette(
        id = "crimson",
        label = "Crimson",
        bg = Color(0xFF160A0E),
        surface = Color(0xFF221117),
        surfaceHigh = Color(0xFF2E1820),
        inset = Color(0xFF100609),
        border = Color(0xFF44222D),
        text = Color(0xFFF6E9ED),
        textMuted = Color(0xFFB4929E),
        accent = Color(0xFFFF4D5E)
    ),
    DeckPalette(
        id = "tokyo",
        label = "Tokyo Night",
        bg = Color(0xFF1A1B26),
        surface = Color(0xFF24283B),
        surfaceHigh = Color(0xFF2F354D),
        inset = Color(0xFF14151E),
        border = Color(0xFF3B4261),
        text = Color(0xFFC0CAF5),
        textMuted = Color(0xFF828BB8),
        accent = Color(0xFF7AA2F7)
    ),
    DeckPalette(
        id = "dracula",
        label = "Dracula",
        bg = Color(0xFF21222C),
        surface = Color(0xFF282A36),
        surfaceHigh = Color(0xFF343746),
        inset = Color(0xFF191A21),
        border = Color(0xFF44475A),
        text = Color(0xFFF8F8F2),
        textMuted = Color(0xFF9EA5C4),
        accent = Color(0xFFBD93F9)
    ),
    DeckPalette(
        id = "nord",
        label = "Nord",
        bg = Color(0xFF2E3440),
        surface = Color(0xFF3B4252),
        surfaceHigh = Color(0xFF434C5E),
        inset = Color(0xFF272C36),
        border = Color(0xFF4C566A),
        text = Color(0xFFECEFF4),
        textMuted = Color(0xFFA3ADBF),
        accent = Color(0xFF88C0D0)
    ),
    DeckPalette(
        id = "catppuccin",
        label = "Catppuccin",
        bg = Color(0xFF1E1E2E),
        surface = Color(0xFF262639),
        surfaceHigh = Color(0xFF313244),
        inset = Color(0xFF181825),
        border = Color(0xFF45475A),
        text = Color(0xFFCDD6F4),
        textMuted = Color(0xFF9399B2),
        accent = Color(0xFFCBA6F7)
    ),
    DeckPalette(
        id = "gruvbox",
        label = "Gruvbox",
        bg = Color(0xFF1D2021),
        surface = Color(0xFF282828),
        surfaceHigh = Color(0xFF3C3836),
        inset = Color(0xFF17191A),
        border = Color(0xFF504945),
        text = Color(0xFFEBDBB2),
        textMuted = Color(0xFFA89984),
        accent = Color(0xFFFABD2F)
    ),
    DeckPalette(
        id = "twitch",
        label = "Twitch",
        bg = Color(0xFF0E0A1A),
        surface = Color(0xFF18112B),
        surfaceHigh = Color(0xFF22193B),
        inset = Color(0xFF090612),
        border = Color(0xFF35265A),
        text = Color(0xFFF1ECFF),
        textMuted = Color(0xFFA194BF),
        accent = Color(0xFFA970FF)
    ),
    DeckPalette(
        id = "day",
        label = "Day (Light)",
        isLight = true,
        bg = Color(0xFFF2F4F7),
        surface = Color(0xFFFFFFFF),
        surfaceHigh = Color(0xFFE6EAF0),
        inset = Color(0xFFE9EDF2),
        border = Color(0xFFCFD6E0),
        text = Color(0xFF141923),
        textMuted = Color(0xFF5A6475),
        accent = Color(0xFFD97706),
        green = Color(0xFF15803D)
    ),
    DeckPalette(
        id = "paper",
        label = "Paper (Light)",
        isLight = true,
        bg = Color(0xFFF6F1E7),
        surface = Color(0xFFFFFCF5),
        surfaceHigh = Color(0xFFEBE3D3),
        inset = Color(0xFFEEE7D8),
        border = Color(0xFFD5C9B3),
        text = Color(0xFF1F1A14),
        textMuted = Color(0xFF6B5E4E),
        accent = Color(0xFFB45309),
        green = Color(0xFF15803D)
    )
)

fun resolveDeckPalette(themeId: String, highContrast: Boolean = false): DeckPalette {
    val norm = when (themeId.trim().lowercase()) {
        "studio", "" -> "default"
        "amoled", "oled" -> "obsidian"
        "slate", "frost", "abyss", "storm" -> "midnight"
        "rust", "bronze", "copper", "espresso" -> "ember"
        "pine", "moss", "teal", "ocean", "lime" -> "forest"
        "burgundy", "rose", "youtube" -> "crimson"
        "indigo", "violet", "plum", "onyx" -> "catppuccin"
        "sand", "cream", "sepia", "solarized-light" -> "paper"
        "snow", "porcelain", "sky", "mint", "glacier", "catppuccin-latte", "meadow" -> "day"
        else -> themeId.trim().lowercase()
    }
    val base = DeckThemeCatalog.firstOrNull { it.id == norm } ?: DeckThemeCatalog.first()
    if (!highContrast) return base
    return if (base.isLight) {
        base.copy(border = Color(0xFF6B7280), text = Color(0xFF000000), textMuted = Color(0xFF374151))
    } else {
        base.copy(border = Color(0xFF6B778D), text = Color(0xFFFFFFFF), textMuted = Color(0xFFC4CCD9))
    }
}

val LocalDeckPalette = compositionLocalOf { DeckThemeCatalog.first() }

// Dynamic @Composable theme tokens backed by LocalDeckPalette so switching themePreset
// or highContrast updates every single screen, card, icon, and player instantly.
val DeckBg: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.bg
val DeckSurface: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.surface
val DeckSurfaceHigh: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.surfaceHigh
val DeckInset: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.inset
val DeckBorder: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.border
val DeckText: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.text
val DeckTextMuted: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.textMuted
val DeckAccent: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.accent
val DeckTally: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.tally
val DeckTallyDim: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.tallyDim
val DeckGreen: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.green
val DeckAmber: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.accent
val DeckRed: Color @Composable @ReadOnlyComposable get() = LocalDeckPalette.current.tally
val DeckPurple = Color(0xFF9146FF)

// Platform brand colors (`01-base-layout-slots.css` & `DECK_PLAT_SVG`)
val BrandYouTube = Color(0xFFFF0033)
val BrandTwitch = Color(0xFF9146FF)
val BrandKick = Color(0xFF53FC18)
val BrandSpotify = Color(0xFF1DB954)
val BrandDgg = Color(0xFF59AEEA)
val BrandLinkers = Color(0xFF8B5CF6)
val BrandRumble = Color(0xFF85C742)

@Composable
fun DeckTheme(
    themePreset: String = "default",
    highContrast: Boolean = false,
    content: @Composable () -> Unit
) {
    val p = resolveDeckPalette(themePreset, highContrast)
    val onAccent = if (p.accent.luminance() > 0.45f) Color(0xFF1A0D08) else Color.White
    val scheme = if (p.isLight) {
        lightColorScheme(
            primary = p.accent,
            onPrimary = onAccent,
            primaryContainer = p.accent.copy(alpha = 0.16f),
            onPrimaryContainer = p.text,
            secondary = p.green,
            onSecondary = Color.White,
            tertiary = p.tally,
            onTertiary = Color.White,
            background = p.bg,
            onBackground = p.text,
            surface = p.surface,
            onSurface = p.text,
            surfaceVariant = p.surfaceHigh,
            onSurfaceVariant = p.textMuted,
            outline = p.border,
            error = p.tally,
            onError = Color.White
        )
    } else {
        darkColorScheme(
            primary = p.accent,
            onPrimary = onAccent,
            primaryContainer = p.accent.copy(alpha = 0.2f),
            onPrimaryContainer = p.text,
            secondary = p.green,
            onSecondary = Color(0xFF061A0E),
            tertiary = p.tally,
            onTertiary = Color.White,
            background = p.bg,
            onBackground = p.text,
            surface = p.surface,
            onSurface = p.text,
            surfaceVariant = p.surfaceHigh,
            onSurfaceVariant = p.textMuted,
            outline = p.border,
            error = p.tally,
            onError = Color.White
        )
    }

    val typography = Typography(
        headlineSmall = TextStyle(fontSize = 20.sp, fontWeight = FontWeight.Bold, color = p.text),
        titleMedium = TextStyle(fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = p.text),
        titleSmall = TextStyle(fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = p.text),
        bodyMedium = TextStyle(fontSize = 14.sp, color = p.text),
        bodySmall = TextStyle(fontSize = 12.sp, color = p.textMuted),
        labelMedium = TextStyle(fontSize = 12.sp, fontWeight = FontWeight.Medium, color = p.text)
    )

    CompositionLocalProvider(LocalDeckPalette provides p) {
        MaterialTheme(
            colorScheme = scheme,
            typography = typography,
            content = content
        )
    }
}
