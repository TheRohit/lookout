package dev.rohitm.lookout.feature.devices

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.device
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.theme.LookoutTheme
import kotlinx.coroutines.launch

@Composable
fun DeviceDetailScreen(repository: LookoutRepository, mac: String, onBack: () -> Unit) {
    val colors = LookoutTheme.colors
    val scope = rememberCoroutineScope()
    val dashboard by repository.dashboard.collectAsStateWithLifecycle()
    val state = dashboard.state

    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier
                .fillMaxHeight()
                .widthIn(max = 1000.dp)
                .fillMaxWidth(),
        ) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = onBack, modifier = Modifier.size(48.dp)) {
                Icon(
                    Icons.Outlined.ArrowBack,
                    contentDescription = "Back to devices",
                    tint = colors.text,
                    modifier = Modifier.size(21.dp),
                )
            }
            Text("Devices", style = MaterialTheme.typography.titleMedium, color = colors.text)
        }
        when {
            state == null && dashboard.error != null -> {
                val error = dashboard.error
                Column(Modifier.fillMaxWidth().padding(16.dp)) {
                    ErrorNotice(error ?: "The router is not answering.", onRetry = { scope.launch { repository.refresh(showIndicator = true) } })
                }
            }
            state == null -> {
                Column(Modifier.fillMaxWidth().padding(16.dp)) {
                    LoadingBlock(height = 240.dp)
                }
            }
            else -> {
                val found = state.device(mac)
                if (found == null) {
                    EmptyState(
                        title = "Device not found",
                        body = "This device is no longer in the router's list. It may have disconnected.",
                        icon = Icons.Outlined.Devices,
                        actionText = "Back to devices",
                        onAction = onBack,
                        modifier = Modifier.padding(top = 24.dp),
                    )
                } else {
                    DeviceDetailContent(repository, state, found, Modifier.weight(1f))
                }
            }
        }
        }
    }
}