package io.github.danebuechler.claudeisland.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import io.github.danebuechler.claudeisland.Settings

/** Claude Island's colours (the same as the GNOME extension). */
object Palette {
    val night = Color(0xFF11131E)
    val nightCard = Color(0xFF1A1D2B)
    val nightLine = Color(0x1AFFFFFF)
    val orange = Color(0xFFD97757)
    val lavender = Color(0xFFB594E6)
    val amber = Color(0xFFF5B545)
    val green = Color(0xFF6EC878)
    val teal = Color(0xFF2BB59A)
    val grass = Color(0xFF3F8F44)
    val grassLight = Color(0xFF5DB862)
    val grassDark = Color(0xFF2B6630)
    val skyTop = Color(0xFF0B0D18)
    val skyBottom = Color(0xFF1B2450)

    data class Choice(val name: String, val color: Color)

    val accents = listOf(
        Choice("Claude orange", orange),
        Choice("Lavender", lavender),
        Choice("Sky", Color(0xFF6EA0FF)),
        Choice("Meadow", green),
        Choice("Rose", Color(0xFFE2557A)),
        Choice("Sunflower", amber),
        Choice("Teal", teal),
        Choice("Indigo", Color(0xFF7C83FD)),
        Choice("Coral", Color(0xFFFF7F6B)),
        Choice("Mint", Color(0xFF63C9A6)),
        Choice("Slate", Color(0xFF9AA2B8)),
    )

    val robots = listOf(
        Choice("Orange", orange),
        Choice("Lavender", lavender),
        Choice("Postal blue", Color(0xFF5B8DDB)),
        Choice("Mint", Color(0xFF63C9A6)),
        Choice("Bubblegum", Color(0xFFEE7FB0)),
        Choice("Lemon", Color(0xFFF2CF5B)),
        Choice("Steel", Color(0xFF9AA2B8)),
        Choice("Crimson", Color(0xFFD9534F)),
    )
}

/** Extra colours the app uses beyond Material's (banner, robots). */
data class IslandColors(
    val nightBanner: Boolean,
    val dark: Boolean,
    val hero: Color,
    val mate: Color,
    val accent: Color,
    val holiday: Boolean = false,  // snow, Christmas lights and Santa hats
    val corner: Dp = 18.dp,        // card corners (Settings → Corners)
    val sky: Boolean = true,       // the banner's sky is night (true) or day
    val bubbles: Boolean = true,   // Claude's chat replies in bubbles (false: plain text)
    val chatRobots: Boolean = true,
)

/** A card's shape, following Settings → Corners. */
@Composable
fun cardShape(extra: Dp = 0.dp) = RoundedCornerShape(LocalIsland.current.corner + extra)

val LocalIsland = staticCompositionLocalOf {
    IslandColors(true, true, Palette.orange, Palette.lavender, Palette.orange)
}

private fun islandDark(accent: Color): ColorScheme = darkColorScheme(
    primary = accent,
    onPrimary = Color.White,
    primaryContainer = accent.copy(alpha = 0.25f).compositeOver(Palette.nightCard),
    onPrimaryContainer = Color.White,
    secondary = Palette.lavender,
    onSecondary = Color(0xFF16141E),
    secondaryContainer = Color(0xFF2A2440),
    onSecondaryContainer = Color.White,
    tertiary = Palette.teal,
    background = Palette.night,
    onBackground = Color(0xFFECEDF3),
    surface = Palette.night,
    onSurface = Color(0xFFECEDF3),
    surfaceVariant = Palette.nightCard,
    onSurfaceVariant = Color(0xFFA9ADC0),
    surfaceContainer = Palette.nightCard,
    surfaceContainerHigh = Color(0xFF222636),
    surfaceContainerHighest = Color(0xFF2A2E40),
    surfaceContainerLow = Color(0xFF151826),
    outline = Color(0xFF3A3F55),
    outlineVariant = Color(0xFF262A3A),
    error = Color(0xFFFF8A80),
)

private fun islandLight(accent: Color): ColorScheme = lightColorScheme(
    primary = accent,
    onPrimary = Color.White,
    primaryContainer = accent.copy(alpha = 0.18f).compositeOver(Color.White),
    onPrimaryContainer = Color(0xFF2A1A14),
    secondary = Color(0xFF7D5CC0),
    secondaryContainer = Color(0xFFEDE5FA),
    tertiary = Color(0xFF168A74),
    background = Color(0xFFF7F5F0),
    onBackground = Color(0xFF1B1C22),
    surface = Color(0xFFF7F5F0),
    onSurface = Color(0xFF1B1C22),
    surfaceVariant = Color.White,
    onSurfaceVariant = Color(0xFF5D6170),
    surfaceContainer = Color.White,
    surfaceContainerHigh = Color(0xFFF0EEE8),
    surfaceContainerHighest = Color(0xFFE8E5DD),
    surfaceContainerLow = Color(0xFFFBFAF7),
    outline = Color(0xFFD3D0C7),
    outlineVariant = Color(0xFFE6E3DA),
)

private fun Color.compositeOver(bg: Color): Color {
    val a = alpha
    return Color(red * a + bg.red * (1 - a), green * a + bg.green * (1 - a), blue * a + bg.blue * (1 - a), 1f)
}

/** Titles in the chosen face: serif like the dropdown's (classic), sans (modern) or monospace (typewriter). */
private fun typography(font: String) = Typography().let { t ->
    val display = when (font) {
        "modern" -> FontFamily.SansSerif
        "typewriter" -> FontFamily.Monospace
        else -> FontFamily.Serif
    }
    t.copy(
        headlineSmall = t.headlineSmall.copy(fontFamily = display, fontWeight = FontWeight.Medium),
        titleLarge = t.titleLarge.copy(fontFamily = display, fontWeight = FontWeight.Medium),
        titleMedium = t.titleMedium.copy(fontWeight = FontWeight.SemiBold),
        labelLarge = t.labelLarge.copy(fontWeight = FontWeight.SemiBold, letterSpacing = 0.2.sp),
        labelSmall = TextStyle(fontSize = 11.sp, fontWeight = FontWeight.Medium, letterSpacing = 0.3.sp),
    )
}

/** Pure black backgrounds for dark mode, keeping the cards just off black. */
private fun ColorScheme.black() = copy(
    background = Color.Black, surface = Color.Black,
    surfaceContainerLowest = Color.Black, surfaceContainerLow = Color(0xFF0A0A0C),
    surfaceContainer = Color(0xFF131418), surfaceContainerHigh = Color(0xFF1B1C21),
    surfaceContainerHighest = Color(0xFF24252B), surfaceVariant = Color(0xFF131418),
)

@Composable
fun IslandTheme(settings: Settings, content: @Composable () -> Unit) {
    val dark = when (settings.themeMode) {
        "light" -> false
        "dark" -> true
        else -> isSystemInDarkTheme()
    }
    val accent = Palette.accents.getOrElse(settings.accent) { Palette.accents[0] }.color
    val context = LocalContext.current
    val base = when {
        settings.phoneColours && dark -> dynamicDarkColorScheme(context)
        settings.phoneColours -> dynamicLightColorScheme(context)
        dark -> islandDark(accent)
        else -> islandLight(accent)
    }
    val scheme = if (dark && settings.blackDark) base.black() else base
    val island = IslandColors(
        nightBanner = settings.nightBanner,
        dark = dark,
        hero = Palette.robots.getOrElse(settings.heroColour) { Palette.robots[0] }.color,
        mate = Palette.robots.getOrElse(settings.mateColour) { Palette.robots[1] }.color,
        accent = scheme.primary,
        holiday = settings.holiday,
        corner = when (settings.corners) { "square" -> 6.dp; "soft" -> 12.dp; else -> 20.dp },
        sky = when (settings.sky) { "night" -> true; "day" -> false; else -> dark },
        bubbles = settings.bubbles != "plain",
        chatRobots = settings.chatRobots,
    )
    // Text size: scales every piece of text on top of the phone's own font size.
    val density = LocalDensity.current
    androidx.compose.runtime.CompositionLocalProvider(
        LocalIsland provides island,
        LocalDensity provides Density(density.density, density.fontScale * settings.textSize),
    ) {
        MaterialTheme(colorScheme = scheme, typography = typography(settings.font), content = content)
    }
}
