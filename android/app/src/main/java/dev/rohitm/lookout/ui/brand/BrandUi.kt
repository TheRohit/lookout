package dev.rohitm.lookout.ui.brand

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AcUnit
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.CleaningServices
import androidx.compose.material.icons.outlined.DirectionsCar
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Headphones
import androidx.compose.material.icons.outlined.Hub
import androidx.compose.material.icons.outlined.Kitchen
import androidx.compose.material.icons.outlined.Lan
import androidx.compose.material.icons.outlined.Laptop
import androidx.compose.material.icons.outlined.Lightbulb
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material.icons.outlined.PlayCircle
import androidx.compose.material.icons.outlined.Power
import androidx.compose.material.icons.outlined.Print
import androidx.compose.material.icons.outlined.Sensors
import androidx.compose.material.icons.outlined.Smartphone
import androidx.compose.material.icons.outlined.Speaker
import androidx.compose.material.icons.outlined.SportsEsports
import androidx.compose.material.icons.outlined.Storage
import androidx.compose.material.icons.outlined.Tablet
import androidx.compose.material.icons.outlined.Tv
import androidx.compose.material.icons.outlined.Watch
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rohitm.lookout.R
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.feature.devices.DeviceType
import dev.rohitm.lookout.feature.devices.classifyDevice
import dev.rohitm.lookout.ui.theme.LookoutTheme

/** Private device icons uploaded to the router, already decoded for Compose. */
val LocalDeviceIcons = staticCompositionLocalOf<Map<String, ImageBitmap>> { emptyMap() }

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

private fun typeIcon(type: DeviceType): androidx.compose.ui.graphics.vector.ImageVector? = when (type) {
    DeviceType.Phone -> Icons.Outlined.Smartphone
    DeviceType.Tablet -> Icons.Outlined.Tablet
    DeviceType.Laptop, DeviceType.Pc -> Icons.Outlined.Laptop
    DeviceType.Tv, DeviceType.Media -> Icons.Outlined.Tv
    DeviceType.Speaker -> Icons.Outlined.Speaker
    DeviceType.Camera -> Icons.Outlined.PhotoCamera
    DeviceType.Light -> Icons.Outlined.Lightbulb
    DeviceType.Plug -> Icons.Outlined.Power
    DeviceType.Climate -> Icons.Outlined.AcUnit
    DeviceType.Console -> Icons.Outlined.SportsEsports
    DeviceType.Printer -> Icons.Outlined.Print
    DeviceType.Server -> Icons.Outlined.Dns
    DeviceType.Storage -> Icons.Outlined.Storage
    DeviceType.Gw, DeviceType.Network -> Icons.Outlined.Lan
    DeviceType.Wearable -> Icons.Outlined.Watch
    DeviceType.Vacuum -> Icons.Outlined.CleaningServices
    DeviceType.Appliance -> Icons.Outlined.Kitchen
    DeviceType.Hub -> Icons.Outlined.Hub
    DeviceType.Lock -> Icons.Outlined.Lock
    DeviceType.Vehicle -> Icons.Outlined.DirectionsCar
    DeviceType.Energy -> Icons.Outlined.Bolt
    DeviceType.Audio -> Icons.Outlined.Headphones
    DeviceType.Reader -> Icons.Outlined.MenuBook
    DeviceType.Sensor, DeviceType.Iot, DeviceType.Board -> Icons.Outlined.Sensors
    DeviceType.Unknown -> null
}

@Composable
fun DeviceAvatar(device: ClientDevice, size: Dp = 40.dp) {
    val colors = LookoutTheme.colors
    val brand = deviceBrandName(device)
    val info = remember(device) { classifyDevice(device) }
    val category = typeIcon(info.type) ?: deviceCategoryIcon(device)
    val custom = LocalDeviceIcons.current[device.mac.lowercase()]
    Box(
        modifier = Modifier
            .size(size)
            .clip(RoundedCornerShape(10.dp))
            .background(colors.soft),
        contentAlignment = Alignment.Center,
    ) {
        when {
            custom != null -> Image(
                bitmap = custom,
                contentDescription = null,
                modifier = Modifier.size(size * 0.78f),
                contentScale = ContentScale.Fit,
            )
            brand != null -> AppLogo(brand, size * 0.58f, contentDescription = null)
            category != null -> Icon(category, contentDescription = null, tint = colors.textSecondary, modifier = Modifier.size(size * 0.5f))
            else -> AppLogo(device.label, size * 0.72f, contentDescription = null)
        }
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
