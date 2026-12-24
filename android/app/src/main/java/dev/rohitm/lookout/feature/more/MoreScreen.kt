package dev.rohitm.lookout.feature.more

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.shell.Dest
import dev.rohitm.lookout.ui.shell.Dests
import dev.rohitm.lookout.ui.theme.LookoutTheme

@Composable
fun MoreScreen(routerName: String?, address: String?, onOpen: (String) -> Unit) {
    val colors = LookoutTheme.colors
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    Column(
        Modifier.widthIn(max = 760.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 16.dp),
    ) {
        Spacer(Modifier.height(18.dp))
        PageHeader("More", "Every part of lookout")
        Spacer(Modifier.height(18.dp))

        MoreGroup(title = "Network", items = listOf(Dests.map, Dests.topology, Dests.wifi, Dests.aps), onOpen = onOpen)
        Spacer(Modifier.height(16.dp))
        MoreGroup(title = "Traffic and security", items = listOf(Dests.vpn, Dests.live, Dests.performance), onOpen = onOpen)
        Spacer(Modifier.height(16.dp))
        Panel(padding = PaddingValues(0.dp)) {
            MoreRow(Dests.settings, onOpen)
        }
        Spacer(Modifier.height(20.dp))
        Text("This device", style = MaterialTheme.typography.labelLarge, color = colors.textSecondary)
        Spacer(Modifier.height(8.dp))
        Panel {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(routerName?.takeIf { it.isNotBlank() } ?: "lookout", style = MaterialTheme.typography.titleMedium, color = colors.text)
                    Text(address?.removePrefix("http://")?.removePrefix("https://") ?: "—", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                }
                Text("lookout " + dev.rohitm.lookout.BuildConfig.VERSION_NAME, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
            }
        }
        Spacer(Modifier.height(24.dp))
    }
    }
}

@Composable
private fun MoreGroup(title: String, items: List<Dest>, onOpen: (String) -> Unit) {
    Text(title, style = MaterialTheme.typography.labelLarge, color = LookoutTheme.colors.textSecondary)
    Spacer(Modifier.height(8.dp))
    Panel(padding = PaddingValues(0.dp)) {
        items.forEachIndexed { i, dest ->
            if (i > 0) InsetDivider(Modifier.padding(start = 56.dp))
            MoreRow(dest, onOpen)
        }
    }
}

@Composable
private fun MoreRow(dest: Dest, onOpen: (String) -> Unit) {
    val colors = LookoutTheme.colors
    Row(
        Modifier.fillMaxWidth().clickable { onOpen(dest.route) }.padding(horizontal = 14.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(34.dp).clip(RoundedCornerShape(8.dp)).background(colors.soft), contentAlignment = Alignment.Center) {
            Icon(dest.icon, null, tint = colors.textSecondary, modifier = Modifier.size(19.dp))
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(dest.label, style = MaterialTheme.typography.titleSmall, color = colors.text)
            if (dest.description.isNotBlank()) {
                Text(dest.description, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary, maxLines = 2)
            }
        }
        Icon(Icons.Outlined.ChevronRight, null, tint = colors.textTertiary, modifier = Modifier.size(18.dp))
    }
}