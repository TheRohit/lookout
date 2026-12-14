package dev.rohitm.lookout.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.rohitm.lookout.AppContainer
import dev.rohitm.lookout.feature.login.LoginScreen
import dev.rohitm.lookout.ui.shell.LookoutShell

@Composable
fun LookoutRoot(container: AppContainer) {
    val session by container.sessionStore.session.collectAsStateWithLifecycle()
    val current = session
    LaunchedEffect(current?.baseUrl, current?.cookie) {
        if (current != null) container.repository.refresh()
    }
    if (current == null) {
        LoginScreen(repository = container.repository)
    } else {
        key(current.baseUrl, current.cookie) {
            LookoutShell(
                repository = container.repository,
                uiPrefs = container.uiPrefs,
                routerName = current.routerName,
            )
        }
    }
}