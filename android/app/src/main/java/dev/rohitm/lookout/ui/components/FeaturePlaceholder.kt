package dev.rohitm.lookout.ui.components

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.ui.theme.LookoutTheme

@Composable
fun FeaturePlaceholder(title: String, subtitle: String, icon: ImageVector, body: String = "Reading the router.") {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp)) {
        Spacer(Modifier.height(18.dp))
        PageHeader(title, subtitle)
        Spacer(Modifier.height(18.dp))
        Panel {
            EmptyState(title = "Reading the router", body = body, icon = icon)
        }
        Spacer(Modifier.height(24.dp))
        Text(
            "This screen is ready to be filled from the router's state document.",
            style = androidx.compose.material3.MaterialTheme.typography.bodySmall,
            color = LookoutTheme.colors.textTertiary,
        )
    }
}