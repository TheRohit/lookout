package dev.rohitm.lookout

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.lifecycleScope
import dev.rohitm.lookout.ui.LookoutRoot
import dev.rohitm.lookout.ui.theme.LookoutTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        val container = (application as LookoutApplication).container

        setContent {
            val theme by container.uiPrefs.theme.collectAsStateWithLifecycle()
            val dark = when (theme) {
                "light" -> false
                "dark" -> true
                else -> isSystemInDarkTheme()
            }
            val view = LocalView.current
            SideEffect {
                val controller = WindowCompat.getInsetsController(window, view)
                controller.isAppearanceLightStatusBars = !dark
                controller.isAppearanceLightNavigationBars = !dark
            }
            LookoutTheme(darkTheme = dark) {
                LookoutRoot(container = container)
            }
        }
    }

    override fun onStart() {
        super.onStart()
        (application as LookoutApplication).container.repository.startPolling(lifecycleScope)
    }

    override fun onStop() {
        (application as LookoutApplication).container.repository.stopPolling()
        super.onStop()
    }
}