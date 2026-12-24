package dev.rohitm.lookout.feature.live

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.FlowEvent
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.allDevices
import dev.rohitm.lookout.data.flowEvents
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.IconAction
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.launch

private data class FlowPeer(
    val key: String,
    val label: String,
    val device: ClientDevice?,
    val count: Int,
    val bytes: Long,
)

@Composable
fun LiveScreen(repository: LookoutRepository, dashboard: DashboardState) {
    val colors = LookoutTheme.colors
    val state = dashboard.state
    val scope = androidx.compose.runtime.rememberCoroutineScope()
    var query by rememberSaveable { mutableStateOf("") }
    var proto by rememberSaveable { mutableStateOf("") }
    val loadError = dashboard.error

    if (state == null) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item { PageHeader("Live", "New connections as they open") }
            if (loadError != null) {
                item { ErrorNotice(loadError, onRetry = { scope.launch { repository.refresh() } }) }
            } else {
                item { LoadingBlock(height = 220.dp) }
            }
        }
        return
    }

    val byAddress = remember(state.devices, state.offline) {
        val map = HashMap<String, ClientDevice>()
        state.allDevices().forEach { d ->
            map[d.mac.lowercase()] = d
            d.ip4?.takeIf { it.isNotBlank() }?.let { map[it.lowercase()] = d }
            d.ip6.forEach { if (it.isNotBlank()) map[it.lowercase()] = d }
        }
        map
    }
    val flows = remember(state.feed) { state.flowEvents().sortedByDescending { it.ts } }
    val protocols = remember(flows) { flows.map { it.proto.lowercase() }.filter { it.isNotBlank() }.distinct().sorted() }
    val q = query.trim().lowercase()
    val shown = flows.filter { f ->
        (proto.isEmpty() || f.proto.equals(proto, true)) &&
            (q.isEmpty() || f.domain.lowercase().contains(q) || f.ip.lowercase().contains(q) ||
                byAddress[f.ip.lowercase()]?.label?.lowercase()?.contains(q) == true)
    }
    val bytesKnown = state.caps?.flowBytes?.ok != false
    val peers = peersOf(shown, byAddress)
    val flowIcon = Icons.Outlined.Bolt
    val filtering = q.isNotEmpty() || proto.isNotEmpty()

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 840.dp

        fun LazyListScope.listContent() {
            item {
                PageHeader(
                    "Live",
                    when {
                        flows.isEmpty() -> "New connections as they open"
                        filtering -> "${shown.size} of ${flows.size} connections"
                        else -> "${flows.size} connections, newest first"
                    },
                )
            }

            item {
                if (wide) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        SearchField(query, "Search connections", { query = it }, Modifier.width(300.dp))
                        if (protocols.size > 1) {
                            SegmentedChips(
                                options = listOf("" to "All") + protocols.map { it to it.uppercase() },
                                selected = proto,
                                onSelect = { proto = it },
                                scrollable = true,
                            )
                        }
                    }
                } else {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SearchField(query, "Search connections", { query = it }, Modifier.fillMaxWidth())
                        if (protocols.size > 1) {
                            SegmentedChips(
                                options = listOf("" to "All") + protocols.map { it to it.uppercase() },
                                selected = proto,
                                onSelect = { proto = it },
                                scrollable = true,
                            )
                        }
                    }
                }
            }

            item {
                SectionHeader(
                    "Connections",
                    note = when {
                        flows.isEmpty() -> null
                        filtering -> "newest first · ${shown.size} of ${flows.size}"
                        else -> "newest first · ${flows.size}"
                    },
                )
            }

            val logOff = flows.isEmpty() && state.caps?.flows?.ok == false
            val unsupported = flows.isEmpty() && state.caps?.flows == null
            when {
                unsupported -> item {
                    Panel {
                        EmptyState(
                            title = "Connections aren't available",
                            body = "This router's lookout doesn't report the connections its devices open. Update lookout on the router to see them here.",
                            icon = flowIcon,
                        )
                    }
                }
                logOff -> item {
                    Panel {
                        EmptyState(
                            title = "Connection logging is off",
                            body = "This router isn't recording the connections its devices open, so there is nothing to show. Connection tracking needs to be on.",
                            icon = flowIcon,
                        )
                    }
                }
                flows.isEmpty() -> item {
                    Panel {
                        EmptyState(
                            title = "No connections yet",
                            body = "They show up here as devices open them. The list clears when lookout restarts.",
                            icon = flowIcon,
                        )
                    }
                }
                shown.isEmpty() -> item {
                    Panel {
                        EmptyState(
                            title = "No matching connections",
                            body = "Try another search or protocol.",
                            icon = Icons.Outlined.Search,
                            actionText = "Clear filters",
                            onAction = { query = ""; proto = "" },
                        )
                    }
                }
                else -> {
                    if (!bytesKnown) {
                        item {
                            Text(
                                "This router doesn't count bytes per connection.",
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textTertiary,
                            )
                        }
                    }
                    itemsIndexed(shown) { index, flow ->
                        FlowRow(
                            flow = flow,
                            device = byAddress[flow.ip.lowercase()],
                            bytesKnown = bytesKnown,
                        )
                        if (index < shown.lastIndex) {
                            InsetDivider(Modifier.padding(start = 40.dp))
                        }
                    }
                }
            }
        }

        if (wide) {
            Row(Modifier.fillMaxSize()) {
                LazyColumn(
                    modifier = Modifier.weight(1.7f).fillMaxSize(),
                    contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) { listContent() }
                Column(Modifier.weight(1f).padding(top = 18.dp, end = 16.dp)) {
                    PeersPanel(peers, shown.size, bytesKnown, flowIcon)
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) { listContent() }
        }
    }
}

private fun peersOf(flows: List<FlowEvent>, byAddress: Map<String, ClientDevice>): List<FlowPeer> {
    val map = LinkedHashMap<String, FlowPeer>()
    flows.forEach { flow ->
        val device = byAddress[flow.ip.lowercase()]
        val key = device?.mac ?: flow.ip
        val label = device?.label ?: flow.ip
        val existing = map[key]
        map[key] = FlowPeer(
            key = key,
            label = label,
            device = device,
            count = (existing?.count ?: 0) + 1,
            bytes = (existing?.bytes ?: 0L) + flow.bytes,
        )
    }
    return map.values.sortedWith(compareByDescending<FlowPeer> { it.count }.thenByDescending { it.bytes }).take(8)
}

@Composable
private fun SearchField(
    value: String,
    placeholder: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Row(
        modifier = modifier
            .height(48.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(colors.card)
            .border(1.dp, colors.line, RoundedCornerShape(8.dp))
            .padding(start = 10.dp, end = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.Search, null, tint = colors.textTertiary, modifier = Modifier.size(16.dp))
        Box(Modifier.weight(1f).padding(horizontal = 8.dp)) {
            if (value.isEmpty()) {
                Text(placeholder, style = MaterialTheme.typography.bodyMedium, color = colors.textTertiary, maxLines = 1)
            }
            BasicTextField(
                value = value,
                onValueChange = onValueChange,
                singleLine = true,
                textStyle = MaterialTheme.typography.bodyMedium.copy(color = colors.text),
                cursorBrush = SolidColor(colors.blue),
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (value.isNotEmpty()) {
            IconAction(Icons.Outlined.Close, "Clear search", { onValueChange("") }, tint = colors.textTertiary)
        }
    }
}

@Composable
private fun FlowRow(flow: FlowEvent, device: ClientDevice?, bytesKnown: Boolean) {
    val colors = LookoutTheme.colors
    val bytesText = if (bytesKnown && flow.bytes > 0) Fmt.bytes(flow.bytes) else "—"
    Row(Modifier.fillMaxWidth().padding(vertical = 9.dp), verticalAlignment = Alignment.Top) {
        if (device != null) {
            DeviceAvatar(device, 30.dp)
        } else {
            Box(
                Modifier.size(30.dp).clip(RoundedCornerShape(9.dp)).background(colors.soft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Devices, null, tint = colors.textTertiary, modifier = Modifier.size(15.dp))
            }
        }
        Column(Modifier.weight(1f).padding(start = 10.dp)) {
            Row(verticalAlignment = Alignment.Top) {
                Text(
                    flow.domain.ifBlank { flow.ip },
                    style = MaterialTheme.typography.titleSmall,
                    color = colors.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(8.dp))
                Text(bytesText, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            }
            Spacer(Modifier.height(2.dp))
            val who = device?.label ?: flow.ip.takeIf { flow.domain.isNotBlank() }
            val protoPort = Fmt.protocol(flow.proto) + (if (flow.port > 0) " " + flow.port else "")
            Text(
                listOfNotNull(
                    Fmt.timeSeconds(flow.ts),
                    who,
                    protoPort,
                ).joinToString(" · "),
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun PeersPanel(peers: List<FlowPeer>, total: Int, bytesKnown: Boolean, icon: androidx.compose.ui.graphics.vector.ImageVector) {
    val colors = LookoutTheme.colors
    Panel {
        SectionHeader("In this view", note = if (total == 0) null else "$total connections")
        Spacer(Modifier.height(6.dp))
        if (peers.isEmpty()) {
            Text(
                "No device is in this view.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(vertical = 6.dp),
            )
        } else {
            peers.forEachIndexed { index, peer ->
                if (index > 0) InsetDivider(Modifier.padding(start = 34.dp))
                Row(Modifier.fillMaxWidth().padding(vertical = 7.dp), verticalAlignment = Alignment.CenterVertically) {
                    if (peer.device != null) {
                        DeviceAvatar(peer.device, 26.dp)
                    } else {
                        Box(
                            Modifier.size(26.dp).clip(RoundedCornerShape(8.dp)).background(colors.soft),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(icon, null, tint = colors.textTertiary, modifier = Modifier.size(13.dp))
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            peer.label,
                            style = MaterialTheme.typography.titleSmall,
                            color = colors.text,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            peer.count.toString() + if (peer.count == 1) " connection" else " connections",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textTertiary,
                        )
                    }
                    if (bytesKnown && peer.bytes > 0) {
                        Text(Fmt.bytes(peer.bytes), style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                    }
                }
            }
        }
    }
}