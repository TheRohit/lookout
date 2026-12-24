package dev.rohitm.lookout.feature.devices

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.allDevices
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import dev.rohitm.lookout.util.Share
import kotlinx.coroutines.launch

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DevicesScreen(repository: LookoutRepository, dashboard: DashboardState, onOpenDevice: (String) -> Unit) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val state = dashboard.state

    var query by rememberSaveable { mutableStateOf("") }
    var sortKey by rememberSaveable { mutableStateOf("traffic") }
    var statusKey by rememberSaveable { mutableStateOf("all") }
    var filtersOpen by rememberSaveable { mutableStateOf(false) }
    var selectedMac by rememberSaveable { mutableStateOf<String?>(null) }
    // Multi-select filters are kept as one saveable string ("5|wired") so they survive rotation.
    var connSelStr by rememberSaveable { mutableStateOf("") }
    var typeSelStr by rememberSaveable { mutableStateOf("") }
    var segSelStr by rememberSaveable { mutableStateOf("") }

    fun splitSel(raw: String): Set<String> = raw.split("|").filter { it.isNotEmpty() }.toSet()
    fun toggled(raw: String, key: String): String {
        val set = splitSel(raw).toMutableSet()
        if (!set.add(key)) set.remove(key)
        return set.joinToString("|")
    }

    val allItems = remember(state) {
        state?.allDevices().orEmpty().map { device ->
            DeviceListItem(device, classifyDevice(device))
        }
    }
    val connSel = splitSel(connSelStr)
    val typeSel = splitSel(typeSelStr)
    val segSel = splitSel(segSelStr)

    val connOptions = remember(allItems) {
        listOf("5", "2.4", "6", "wired", "unknown")
            .filter { key -> allItems.any { it.connectionKey == key } }
            .map { key -> key to connectionLabelOf(key) }
    }
    val typeOptions = remember(allItems) {
        DeviceType.entries
            .filter { type -> allItems.any { it.info.type == type } }
            .map { it.label to it.label }
    }
    val segmentOptions = remember(state, allItems) {
        val ids = allItems.mapNotNull { it.device.segment?.takeIf { s -> s.isNotBlank() } }.distinct()
        if (state != null && ids.size > 1) ids.map { id -> id to (segmentLabelOf(state, id) ?: id) } else emptyList()
    }

    val filtered = remember(allItems, query, sortKey, statusKey, connSel, typeSel, segSel, state) {
        val q = query.trim().lowercase()
        val matching = allItems.filter { item ->
            val d = item.device
            val statusOk = when (statusKey) {
                "online" -> !d.offline
                "offline" -> d.offline
                else -> true
            }
            val connOk = connSel.isEmpty() || item.connectionKey in connSel
            val typeOk = typeSel.isEmpty() || item.info.type.label in typeSel
            val segOk = segSel.isEmpty() || (d.segment != null && d.segment in segSel)
            val searchOk = q.isEmpty() || searchHaystack(d, item.info, state?.let { segmentLabelOf(it, d.segment) }).contains(q)
            statusOk && connOk && typeOk && segOk && searchOk
        }
        when (sortKey) {
            "name" -> matching.sortedWith(
                compareBy<DeviceListItem> { it.info.displayName.lowercase() }
                    .thenBy { it.device.mac.lowercase() }
            )
            "last" -> matching.sortedWith(
                compareBy<DeviceListItem> { it.device.offline }
                    .thenByDescending { it.device.lastSeen ?: 0L }
                    .thenByDescending { it.device.firstSeen ?: 0L }
            )
            "signal" -> matching.sortedWith(
                compareBy<DeviceListItem> { it.device.signal == null }
                    .thenByDescending { it.device.signal ?: Int.MIN_VALUE }
                    .thenByDescending { it.device.downBps + it.device.upBps }
            )
            else -> matching.sortedWith(
                compareBy<DeviceListItem> { it.device.offline }
                    .thenByDescending { it.device.downBps + it.device.upBps }
                    .thenBy { it.info.displayName.lowercase() }
            )
        }
    }

    val filtersActive = query.isNotBlank() || statusKey != "all" || connSel.isNotEmpty() ||
        typeSel.isNotEmpty() || segSel.isNotEmpty()
    val activeCount = (if (query.isNotBlank()) 1 else 0) + (if (statusKey != "all") 1 else 0) +
        connSel.size + typeSel.size + segSel.size

    fun resetFilters() {
        query = ""
        statusKey = "all"
        connSelStr = ""
        typeSelStr = ""
        segSelStr = ""
    }

    val onlineCount = allItems.count { !it.device.offline }
    val offlineCount = allItems.size - onlineCount
    val headerSubtitle = when {
        state == null -> "Reading the router…"
        allItems.isEmpty() -> null
        offlineCount > 0 -> "$onlineCount online · $offlineCount offline"
        onlineCount == 1 -> "1 device online"
        else -> "$onlineCount devices online"
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val boxMaxWidth = maxWidth
        // Available width is what matters here: the shell's rail already took its share on a tablet.
        val twoPane = maxWidth >= 720.dp && state != null

        val listPane = @Composable {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                item {
                    PageHeader(
                        title = "Devices",
                        subtitle = headerSubtitle,
                        actions = {
                            IconButton(
                                onClick = {
                                    val csv = buildDevicesCsv(filtered)
                                    Share.shareCsv(context, "lookout-devices-${Fmt.today()}.csv", csv, "Share devices CSV")
                                },
                                enabled = filtered.isNotEmpty(),
                                modifier = Modifier.size(48.dp),
                            ) {
                                Icon(
                                    Icons.Outlined.Share,
                                    contentDescription = "Export shown devices as CSV",
                                    tint = colors.textSecondary,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        },
                    )
                }

                if (state == null) {
                    if (dashboard.error != null && !dashboard.loading) {
                        item {
                            ErrorNotice(dashboard.error, onRetry = { scope.launch { repository.refresh() } })
                        }
                    } else {
                        item { LoadingBlock(height = 150.dp) }
                        item { LoadingBlock(height = 240.dp) }
                    }
                    return@LazyColumn
                }

                item {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        placeholder = { Text("Search name, IP, MAC or app") },
                        leadingIcon = {
                            Icon(Icons.Outlined.Search, contentDescription = "Search devices", tint = colors.textTertiary)
                        },
                        trailingIcon = if (query.isNotEmpty()) {
                            {
                                IconButton(onClick = { query = "" }, modifier = Modifier.size(48.dp)) {
                                    Icon(Icons.Outlined.Close, contentDescription = "Clear search", tint = colors.textSecondary)
                                }
                            }
                        } else null,
                        singleLine = true,
                        shape = RoundedCornerShape(8.dp),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    )
                }

                item {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            "${filtered.size} shown" + if (filtered.size != allItems.size) " of ${allItems.size}" else "",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            modifier = Modifier.weight(1f),
                        )
                        if (filtersActive) {
                            TextButton(onClick = { resetFilters() }) {
                                Text("Reset filters", color = colors.blue, style = MaterialTheme.typography.labelMedium)
                            }
                        }
                        TextButton(onClick = { filtersOpen = !filtersOpen }) {
                            Text(
                                if (filtersOpen) "Hide filters" else "Filters" + if (activeCount > 0) " ($activeCount)" else "",
                                color = colors.text,
                                style = MaterialTheme.typography.labelMedium,
                            )
                        }
                    }
                }

                item {
                    SegmentedChips(
                        options = listOf("traffic" to "Traffic", "name" to "Name", "last" to "Last seen", "signal" to "Signal"),
                        selected = sortKey,
                        onSelect = { sortKey = it },
                        modifier = Modifier.fillMaxWidth(),
                        scrollable = true,
                    )
                }

                if (filtersOpen) {
                    item {
                        Panel(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(14.dp)) {
                            Text("Status", style = MaterialTheme.typography.titleSmall, color = colors.text)
                            Spacer(Modifier.height(8.dp))
                            SegmentedChips(
                                options = listOf("all" to "All", "online" to "Online", "offline" to "Offline"),
                                selected = statusKey,
                                onSelect = { statusKey = it },
                                modifier = Modifier.fillMaxWidth(),
                                scrollable = true,
                            )
                            if (connOptions.isNotEmpty()) {
                                Spacer(Modifier.height(16.dp))
                                Text("Connection", style = MaterialTheme.typography.titleSmall, color = colors.text)
                                Spacer(Modifier.height(2.dp))
                                FlowRow(
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    connOptions.forEach { (key, label) ->
                                        FilterToggleChip(label, key in connSel) { connSelStr = toggled(connSelStr, key) }
                                    }
                                }
                            }
                            if (typeOptions.isNotEmpty()) {
                                Spacer(Modifier.height(16.dp))
                                Text("Device type", style = MaterialTheme.typography.titleSmall, color = colors.text)
                                Spacer(Modifier.height(2.dp))
                                FlowRow(
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    typeOptions.forEach { (key, label) ->
                                        FilterToggleChip(label, key in typeSel) { typeSelStr = toggled(typeSelStr, key) }
                                    }
                                }
                            }
                            if (segmentOptions.size > 1) {
                                Spacer(Modifier.height(16.dp))
                                Text("Network", style = MaterialTheme.typography.titleSmall, color = colors.text)
                                Spacer(Modifier.height(2.dp))
                                FlowRow(
                                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                                    verticalArrangement = Arrangement.spacedBy(2.dp),
                                ) {
                                    segmentOptions.forEach { (key, label) ->
                                        FilterToggleChip(label, key in segSel) { segSelStr = toggled(segSelStr, key) }
                                    }
                                }
                            }
                            if (filtersActive) {
                                Spacer(Modifier.height(10.dp))
                                TextButton(onClick = { resetFilters() }) {
                                    Text("Reset filters", color = colors.blue, style = MaterialTheme.typography.labelMedium)
                                }
                            }
                        }
                    }
                }

                if (allItems.isEmpty()) {
                    item {
                        EmptyState(
                            title = "No devices yet",
                            body = "Devices appear here when they connect to your network. They show up within a minute of joining Wi-Fi or plugging in.",
                            icon = Icons.Outlined.Devices,
                        )
                    }
                } else if (filtered.isEmpty()) {
                    item {
                        EmptyState(
                            title = "No matching devices",
                            body = "Try a different search or clear the filters.",
                            icon = Icons.Outlined.Devices,
                            actionText = "Reset filters",
                            onAction = { resetFilters() },
                        )
                    }
                } else {
                    item {
                        Panel(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(6.dp)) {
                            filtered.forEachIndexed { idx, item ->
                                val isSelected = twoPane && item.device.mac.equals(selectedMac, ignoreCase = true)
                                DeviceListRow(
                                    item = item,
                                    isYou = isYouDevice(state, item.device),
                                    selected = isSelected,
                                    onClick = {
                                        if (twoPane) selectedMac = item.device.mac else onOpenDevice(item.device.mac)
                                    },
                                )
                                if (idx < filtered.lastIndex) {
                                    InsetDivider(modifier = Modifier.padding(start = 58.dp, end = 8.dp))
                                }
                            }
                        }
                    }
                }
            }
        }

        if (twoPane) {
            LaunchedEffect(selectedMac, filtered.firstOrNull()?.device?.mac) {
                if (selectedMac.isNullOrBlank() && filtered.isNotEmpty()) selectedMac = filtered.first().device.mac
            }
            val detailItem = filtered.firstOrNull { it.device.mac.equals(selectedMac, ignoreCase = true) }
            Row(Modifier.fillMaxSize()) {
                Box(
                    Modifier.width(if (boxMaxWidth >= 900.dp) 380.dp else 340.dp).fillMaxHeight(),
                ) { listPane() }
                Box(Modifier.width(1.dp).fillMaxHeight().background(colors.line))
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    val detailDevice = detailItem?.device
                    if (detailDevice != null && state != null) {
                        DeviceDetailContent(repository, state, detailDevice, Modifier.fillMaxSize())
                    } else if (allItems.isEmpty()) {
                        EmptyState(
                            title = "No devices yet",
                            body = "Devices appear here when they connect to your network.",
                            icon = Icons.Outlined.Devices,
                            modifier = Modifier.padding(top = 32.dp),
                        )
                    } else {
                        EmptyState(
                            title = "No device selected",
                            body = "Pick a device from the list to see its connection, apps and history.",
                            icon = Icons.Outlined.Devices,
                            modifier = Modifier.padding(top = 32.dp),
                        )
                    }
                }
            }
        } else {
            listPane()
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DeviceListRow(item: DeviceListItem, isYou: Boolean, selected: Boolean, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    val device = item.device
    val info = item.info
    val ipText = device.ip4?.takeIf { it.isNotBlank() }
        ?: device.ip6.firstOrNull { !it.startsWith("fe80", ignoreCase = true) }
    val secondLine = if (device.offline) {
        "Last seen " + Fmt.ago(device.lastSeen)
    } else {
        listOfNotNull(ipText, connectionTextOf(device)).joinToString(" · ")
    }
    val rateText = when {
        !device.offline && device.rateSrc != null -> Fmt.rate(device.downBps + device.upBps)
        device.offline -> Fmt.ago(device.lastSeen)
        else -> "—"
    }
    val signalText = if (device.isWifi) device.signal?.let { Fmt.signal(it) } else null
    val tagsText = buildList {
        if (isYou) add("You")
        if (device.blocked) add("Blocked")
        if (device.offline) add("Offline")
        if (hasVpn(device)) add("VPN")
    }.joinToString(", ")
    val rowDescription = listOfNotNull(
        info.displayName,
        secondLine.takeIf { it.isNotBlank() },
        if (!device.offline && device.rateSrc != null) {
            "Download ${Fmt.rate(device.downBps)}, upload ${Fmt.rate(device.upBps)}"
        } else null,
        signalText,
        tagsText.takeIf { it.isNotBlank() },
    ).joinToString(", ") + ". Opens device details."

    Row(
        modifier = Modifier.fillMaxWidth()
            .heightIn(min = 60.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) colors.hover else Color.Transparent)
            .semantics(mergeDescendants = true) { contentDescription = rowDescription }
            .clickable(onClickLabel = "Open ${info.displayName}", onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        DeviceAvatar(device, 40.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(
                info.displayName,
                style = MaterialTheme.typography.titleSmall,
                color = colors.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val tags = buildList {
                if (isYou) add("You" to Tone.Blue)
                if (device.blocked) add("Blocked" to Tone.Red)
                if (device.offline) add("Offline" to Tone.Neutral)
                if (hasVpn(device)) add("VPN" to Tone.Neutral)
            }
            if (tags.isNotEmpty()) {
                FlowRow(
                    modifier = Modifier.padding(top = 3.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    tags.forEach { (text, tone) -> Tag(text, tone) }
                }
            }
            Spacer(Modifier.height(3.dp))
            Text(
                secondLine,
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
                maxLines = 2,
            )
        }
        Spacer(Modifier.width(10.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(
                rateText,
                style = MaterialTheme.typography.titleSmall,
                color = colors.text,
                maxLines = 1,
            )
            if (signalText != null) {
                Spacer(Modifier.height(2.dp))
                Text(
                    signalText,
                    style = MaterialTheme.typography.bodySmall,
                    color = if ((device.signal ?: 0) <= -70) colors.yellowText else colors.textSecondary,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun FilterToggleChip(label: String, isSelected: Boolean, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    Box(
        modifier = Modifier.height(48.dp)
            .clickable(onClick = onClick)
            .semantics {
                contentDescription = "$label filter"
                selected = isSelected
            }
            .padding(horizontal = 2.dp),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier.clip(RoundedCornerShape(8.dp))
                .background(if (isSelected) colors.blueSoft else colors.soft)
                .border(1.dp, if (isSelected) colors.lineStrong else Color.Transparent, RoundedCornerShape(8.dp))
                .padding(horizontal = 10.dp, vertical = 7.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                label,
                style = MaterialTheme.typography.labelLarge,
                color = if (isSelected) colors.text else colors.textSecondary,
                maxLines = 1,
            )
        }
    }
}