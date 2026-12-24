package dev.rohitm.lookout.ui

import android.graphics.BitmapFactory
import android.util.Base64
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.asImageBitmap
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.rohitm.lookout.AppContainer
import dev.rohitm.lookout.feature.login.LoginScreen
import dev.rohitm.lookout.ui.brand.LocalDeviceIcons
import dev.rohitm.lookout.ui.shell.LookoutShell
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive

private fun decodeIcon(value: String): androidx.compose.ui.graphics.ImageBitmap? = runCatching {
    val bytes = Base64.decode(value.replace('-', '+').replace('_', '/'), Base64.DEFAULT)
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
}.getOrNull()

@Composable
fun LookoutRoot(container: AppContainer) {
    val session by container.sessionStore.session.collectAsStateWithLifecycle()
    val current = session
    val iconData by container.repository.deviceIcons.collectAsStateWithLifecycle()
    val iconMap = remember(iconData) {
        iconData.mapNotNull { (mac, value) -> decodeIcon(value)?.let { mac.lowercase() to it } }.toMap()
    }
    LaunchedEffect(current?.baseUrl, current?.cookie) {
        if (current != null) {
            container.repository.refresh()
            while (isActive) {
                container.repository.loadDeviceIcons()
                delay(60_000)
            }
        }
    }
    if (current == null) {
        LoginScreen(repository = container.repository)
    } else {
        key(current.baseUrl, current.cookie) {
            CompositionLocalProvider(LocalDeviceIcons provides iconMap) {
                LookoutShell(
                    repository = container.repository,
                    uiPrefs = container.uiPrefs,
                    routerName = current.routerName,
                )
            }
        }
    }
}