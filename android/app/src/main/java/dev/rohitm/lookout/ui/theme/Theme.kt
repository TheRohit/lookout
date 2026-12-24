package dev.rohitm.lookout.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rohitm.lookout.R

@Immutable
data class LookoutColors(
    val page: Color,
    val card: Color,
    val soft: Color,
    val hover: Color,
    val line: Color,
    val lineStrong: Color,
    val text: Color,
    val textSecondary: Color,
    val textTertiary: Color,
    val blue: Color,
    val primaryFill: Color,
    val onPrimaryFill: Color,
    val blueSoft: Color,
    val green: Color,
    val greenText: Color,
    val red: Color,
    val redText: Color,
    val yellow: Color,
    val yellowText: Color,
    val cyan: Color,
    val viz: Color,
    val upload: Color,
    val shade: Color,
    val isDark: Boolean,
)

val DarkLookoutColors = LookoutColors(
    page = Color(0xFF0E0F11),
    card = Color(0xFF18191C),
    soft = Color(0xFF212327),
    hover = Color(0xFF26282D),
    line = Color(0xFF2A2C31),
    lineStrong = Color(0xFF3A3D45),
    text = Color(0xFFE8E9EB),
    textSecondary = Color(0xFFA9AFB7),
    textTertiary = Color(0xFF8A9099),
    blue = Color(0xFF4A95FF),
    primaryFill = Color(0xFF2A6DF4),
    onPrimaryFill = Color.White,
    blueSoft = Color(0x294A95FF),
    green = Color(0xFF3FD072),
    greenText = Color(0xFF4FD883),
    red = Color(0xFFFF6B6B),
    redText = Color(0xFFFF7F7F),
    yellow = Color(0xFFF2B33D),
    yellowText = Color(0xFFF2B33D),
    cyan = Color(0xFF1DB5C4),
        viz = Color(0xFF4A95FF),
    upload = Color(0xFFF2B33D),
    shade = Color(0x99000000),
    isDark = true,
)

val LightLookoutColors = LookoutColors(
    page = Color(0xFFF4F5F7),
    card = Color(0xFFFFFFFF),
    soft = Color(0xFFF3F4F7),
    hover = Color(0xFFEEF1F6),
    line = Color(0xFFE9EBEF),
    lineStrong = Color(0xFFD5D9E0),
    text = Color(0xFF212327),
    textSecondary = Color(0xFF5B626C),
    textTertiary = Color(0xFF676D76),
    blue = Color(0xFF005AD6),
    primaryFill = Color(0xFF005AD6),
    onPrimaryFill = Color.White,
    blueSoft = Color(0xFFE5F0FF),
    green = Color(0xFF38C46A),
    greenText = Color(0xFF047857),
    red = Color(0xFFE5484D),
    redText = Color(0xFFB3261E),
    yellow = Color(0xFFF2B33D),
    yellowText = Color(0xFFB45309),
    cyan = Color(0xFF0E8C9A),
        viz = Color(0xFF005AD6),
    upload = Color(0xFFC26A00),
    shade = Color(0x730F1115),
    isDark = false,
)

val LocalLookoutColors = staticCompositionLocalOf { DarkLookoutColors }

object LookoutTheme {
    val colors: LookoutColors
        @Composable get() = LocalLookoutColors.current
}

private val Inter = FontFamily(
    Font(R.font.inter, FontWeight.Normal),
    Font(R.font.inter, FontWeight.Medium),
    Font(R.font.inter, FontWeight.SemiBold),
    Font(R.font.inter, FontWeight.Bold),
)

private val LookoutTypography = Typography(
    displayLarge = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 44.sp, lineHeight = 48.sp, letterSpacing = (-1.2).sp),
    displayMedium = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 36.sp, lineHeight = 40.sp, letterSpacing = (-0.9).sp),
    displaySmall = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 30.sp, lineHeight = 34.sp, letterSpacing = (-0.6).sp),
    headlineLarge = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 26.sp, lineHeight = 30.sp, letterSpacing = (-0.5).sp),
    headlineMedium = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 22.sp, lineHeight = 27.sp, letterSpacing = (-0.3).sp),
    headlineSmall = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 19.sp, lineHeight = 24.sp, letterSpacing = (-0.2).sp),
    titleLarge = TextStyle(fontFamily = Inter, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, lineHeight = 22.sp),
    titleMedium = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 15.sp, lineHeight = 20.sp),
    titleSmall = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 13.sp, lineHeight = 18.sp),
    bodyLarge = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Normal, fontSize = 15.sp, lineHeight = 21.sp),
    bodyMedium = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Normal, fontSize = 13.sp, lineHeight = 19.sp),
    bodySmall = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Normal, fontSize = 12.sp, lineHeight = 17.sp),
    labelLarge = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 13.sp, lineHeight = 18.sp),
    labelMedium = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 16.sp),
    labelSmall = TextStyle(fontFamily = Inter, fontWeight = FontWeight.Medium, fontSize = 11.sp, lineHeight = 15.sp),
)

private val LookoutShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(12.dp),
    extraLarge = RoundedCornerShape(16.dp),
)

@Composable
fun LookoutTheme(darkTheme: Boolean, content: @Composable () -> Unit) {
    val colors = if (darkTheme) DarkLookoutColors else LightLookoutColors
    val scheme = if (darkTheme) {
        darkColorScheme(
            primary = colors.primaryFill,
            onPrimary = colors.onPrimaryFill,
            primaryContainer = colors.blueSoft,
            onPrimaryContainer = colors.text,
            background = colors.page,
            onBackground = colors.text,
            surface = colors.card,
            onSurface = colors.text,
            surfaceVariant = colors.soft,
            onSurfaceVariant = colors.textSecondary,
            outline = colors.lineStrong,
            outlineVariant = colors.line,
            error = colors.red,
            onError = Color.White,
            secondary = colors.green,
            onSecondary = Color.Black,
            tertiary = colors.yellow,
            scrim = colors.shade,
            surfaceTint = Color.Transparent,
        )
    } else {
        lightColorScheme(
            primary = colors.primaryFill,
            onPrimary = colors.onPrimaryFill,
            primaryContainer = colors.blueSoft,
            onPrimaryContainer = colors.text,
            background = colors.page,
            onBackground = colors.text,
            surface = colors.card,
            onSurface = colors.text,
            surfaceVariant = colors.soft,
            onSurfaceVariant = colors.textSecondary,
            outline = colors.lineStrong,
            outlineVariant = colors.line,
            error = colors.red,
            onError = Color.White,
            secondary = colors.green,
            onSecondary = Color.White,
            tertiary = colors.yellow,
            scrim = colors.shade,
            surfaceTint = Color.Transparent,
        )
    }
    CompositionLocalProvider(LocalLookoutColors provides colors) {
        MaterialTheme(colorScheme = scheme, typography = LookoutTypography, shapes = LookoutShapes, content = content)
    }
}
