package dev.rohitm.lookout.ui.brand

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.DevicesOther
import androidx.compose.material.icons.outlined.Laptop
import androidx.compose.material.icons.outlined.Sensors
import androidx.compose.material.icons.outlined.Smartphone
import androidx.compose.material.icons.outlined.Speaker
import androidx.compose.material.icons.outlined.Tablet
import androidx.compose.material.icons.outlined.Tv
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rohitm.lookout.R
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.ui.theme.LookoutTheme

private fun initials(name: String): String {
    val words = name.trim().split(Regex("[\\s._-]+")).filter { it.isNotBlank() }
    return when {
        words.size >= 2 -> (words[0].first().toString() + words[1].first().toString()).uppercase()
        name.isBlank() -> "?"
        else -> name.trim().take(2).uppercase()
    }
}

private fun brandTint(name: String?): Color? {
    val raw = BrandColors.color(name) ?: return null
    return Color(raw)
}

@Composable
fun brandTintFor(name: String?): Color {
    val colors = LookoutTheme.colors
    val c = brandTint(name) ?: return colors.textSecondary
    return when {
        colors.isDark && c.luminance() < 0.18f -> Color.White
        !colors.isDark && c.luminance() > 0.82f -> colors.text
        else -> c
    }
}

@Composable
fun AppLogo(name: String, size: Dp = 32.dp, contentDescription: String? = name) {
    val colors = LookoutTheme.colors
    val imageRes = BrandImages.res(name)
    if (imageRes != null) {
        Image(
            painter = painterResource(imageRes),
            contentDescription = contentDescription,
            modifier = Modifier.size(size),
            contentScale = ContentScale.Fit,
        )
        return
    }
    val specialGoogle = name.equals("Google", ignoreCase = true)
    val res = if (specialGoogle) R.drawable.brand_google_g else BrandIcons.res(name)
    if (res != null) {
        Icon(
            painter = painterResource(res),
            contentDescription = contentDescription,
            modifier = Modifier.size(size * 0.72f),
            tint = if (specialGoogle) Color.Unspecified else brandTintFor(name),
        )
        return
    }
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(size * 0.28f))
            .background(colors.soft),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initials(name),
            color = colors.textSecondary,
            fontSize = (size.value * 0.32f).sp,
            fontWeight = FontWeight.SemiBold,
        )
    }
}

/** An app or site in a quiet tile, the way the dashboard shows the apps a device is using. */
@Composable
fun AppTile(name: String, size: Dp = 38.dp) {
    val colors = LookoutTheme.colors
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(8.dp))
            .background(colors.soft),
        contentAlignment = Alignment.Center,
    ) {
        AppLogo(name, size * 0.64f, contentDescription = null)
    }
}

private fun deviceBrandName(device: ClientDevice): String? {
    val hay = buildString {
        append(device.host ?: "")
        append(' ')
        append(device.mac)
    }.lowercase()
    return when {
        listOf("iphone", "ipad", "ipod", "macbook", "imac", "mac ", "apple", "apples", "homepod", "airpods").any { hay.contains(it) } -> "apple"
        hay.contains("xiaomi") || hay.contains("redmi") || hay.contains("poco") -> "xiaomi"
        hay.contains("oneplus") -> "oneplus"
        hay.contains("samsung") || hay.contains("galaxy") -> "samsung"
        hay.contains("windows") -> "windows"
        hay.contains("chromebook") || hay.contains("chrome os") -> "chrome"
        hay.contains("android") || hay.contains("pixel") -> "android"
        hay.contains("espressif") -> "espressif"
        hay.contains("tuya") -> "tuya"
        hay.contains("tplink") || hay.contains("tp-link") -> "tplink"
        else -> null
    }
}

private fun deviceCategoryIcon(device: ClientDevice): androidx.compose.ui.graphics.vector.ImageVector? {
    val hay = buildString {
        append(device.host ?: "")
        append(' ')
        append(device.link?.ssid ?: "")
    }.lowercase()
    return when {
        listOf("tv", "settop", "set top", "fire tv", "chromecast", "android tv", "smart box", "mi box").any { hay.contains(it) } -> Icons.Outlined.Tv
        listOf("speaker", "homepod", "echo", "airplay", "soundbar", "audio").any { hay.contains(it) } -> Icons.Outlined.Speaker
        listOf("espressif", "tuya", "shelly", "tplink", "tp-link", "sensor", "iot").any { hay.contains(it) } -> Icons.Outlined.Sensors
        else -> null
    }
}

@Composable
fun DeviceAvatar(device: ClientDevice, size: Dp = 40.dp) {
    val colors = LookoutTheme.colors
    val brand = deviceBrandName(device)
    val category = deviceCategoryIcon(device)
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(10.dp))
            .background(colors.soft),
        contentAlignment = Alignment.Center,
    ) {
        when {
            category != null -> Icon(category, contentDescription = null, tint = colors.textSecondary, modifier = Modifier.size(size * 0.5f))
            brand != null -> AppLogo(brand, size * 0.58f, contentDescription = null)
            else -> AppLogo(device.label, size * 0.72f, contentDescription = null)
        }
    }
}
