package dev.rohitm.lookout.ui

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.unit.dp

enum class WindowClass { Compact, Medium, Expanded }

val LocalWindowClass = staticCompositionLocalOf { WindowClass.Compact }


@Composable
fun WindowSizeProvider(content: @Composable () -> Unit) {
    BoxWithConstraints {
        val cls = when {
            maxWidth < 600.dp -> WindowClass.Compact
            maxWidth < 900.dp -> WindowClass.Medium
            else -> WindowClass.Expanded
        }
        CompositionLocalProvider(LocalWindowClass provides cls, content = content)
    }
}