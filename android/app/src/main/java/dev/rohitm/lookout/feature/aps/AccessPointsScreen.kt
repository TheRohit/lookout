package dev.rohitm.lookout.feature.aps

import android.content.Intent
import android.net.Uri
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Router
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutPeer
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.RadioInfo
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.KeyValueRow
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.OutlineButton
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.StatusDot
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import java.util.Locale

private val Bands = listOf("5", "2.4", "6")
private const val WeakDbm = -70

@Composable
fun AccessPointsScreen(repository: LookoutRepository, dashboard: DashboardState) {
    val state = dashboard.state
    val session by repository.session.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val baseUrl = session?.baseUrl
    val pageUrl = baseUrl?.trimEnd('/')?.plus("/access-points")
    var openError by remember { mutableStateOf<String?>(null) }
    val openDashboard = {
        if (pageUrl != null) {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(pageUrl))
            openError = runCatching { context.startActivity(intent) }.exceptionOrNull()
                ?.let { "No browser opened. The page is at " + pageUrl.removePrefix("http://").removePrefix("https://") + "." }
        }
    }

    if (state == null) {
        Column(
            Modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp),
        ) {
            Spacer(Modifier.height(18.dp))
            PageHeader("Access points", "Every box that gives out Wi-Fi")
            Spacer(Modifier.height(16.dp))
            if (dashboard.error != null) {
                ErrorNotice(dashboard.error, onRetry = null)
            } else {
                LoadingBlock(height = 150.dp)
                Spacer(Modifier.height(14.dp))
                LoadingBlock(height = 150.dp)
            }
            Spacer(Modifier.height(24.dp))
        }
        return
    }

    val boxes = remember(state) { boxSummaries(state) }
    val accessPoints = boxes.filter { !it.self }
    val otherLookouts = remember(state) {
        state.lookouts.filter { peer ->
            peer.confirmed != true && state.nodes.none { it.id == peer.id }
        }
    }
    val clashLines = remember(boxes) { channelClashLines(boxes) }
    val devicesOnBoxes = boxes.sumOf { it.devices.size }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            PageHeader(
                "Access points",
                when {
                    accessPoints.isEmpty() -> "This router only"
                    accessPoints.size == 1 -> "This router and 1 access point"
                    else -> "This router and " + accessPoints.size + " access points"
                },
            )
        }

        boxes.forEach { box ->
            item { BoxPanel(box) }
        }

        if (otherLookouts.isNotEmpty()) {
            item { FoundLookouts(otherLookouts) }
        }

        if (accessPoints.isEmpty()) {
            item {
                Panel {
                    EmptyState(
                        title = "No access points added",
                        body = "Adding one is a guided setup on the router: lookout checks the box, then gives you one command to run on it. Once it is added, its devices, signal and radios appear here.",
                        icon = Icons.Outlined.Router,
                        actionText = if (pageUrl != null) "Open router dashboard" else null,
                        onAction = if (pageUrl != null) ({ openDashboard() }) else null,
                    )
                    if (openError != null) {
                        Text(
                            openError ?: "",
                            style = MaterialTheme.typography.bodySmall,
                            color = LookoutTheme.colors.yellowText,
                        )
                    }
                }
            }
        } else {
            item {
                if (clashLines.isNotEmpty()) ChannelOverlapPanel(clashLines)
            }
            item {
                Panel(padding = PaddingValues(14.dp)) {
                    Text(
                        "Add, rename or reconnect a box on the router's dashboard. " +
                            (if (devicesOnBoxes == 1) "1 device is" else devicesOnBoxes.toString() + " devices are") +
                            " on " + (if (accessPoints.size == 1) "your two boxes" else "your boxes") + " now.",
                        style = MaterialTheme.typography.bodySmall,
                        color = LookoutTheme.colors.textSecondary,
                    )
                    if (pageUrl != null) {
                        Spacer(Modifier.height(10.dp))
                        OutlineButton("Open router dashboard", onClick = { openDashboard() }, icon = Icons.Outlined.Router)
                    }
                    if (openError != null) {
                        Spacer(Modifier.height(8.dp))
                        Text(openError ?: "", style = MaterialTheme.typography.bodySmall, color = LookoutTheme.colors.yellowText)
                    }
                }
            }
        }

        item {
            Text(
                "Updated " + (if (dashboard.lastUpdated > 0) Fmt.ago(dashboard.lastUpdated / 1000) else "just now"),
                style = MaterialTheme.typography.bodySmall,
                color = LookoutTheme.colors.textTertiary,
            )
        }
    }
}

/* ---------------------------------------------------------------- the boxes */

private data class BoxSummary(
    val id: String,
    val name: String,
    val address: String?,
    val model: String?,
    val firmware: String?,
    val uptime: Long?,
    val load: Double?,
    val memTotal: Long?,
    val memAvail: Long?,
    val stations: Int?,
    val radioCount: Int?,
    val state: String,
    val why: String?,
    val lastOk: Long?,
    val source: String?,
    val self: Boolean,
    val radios: List<RadioInfo>,
    val devices: List<ClientDevice>,
)

private fun boxSummaries(state: LookoutState): List<BoxSummary> {
    val lanIp = state.lan?.segments?.firstOrNull { it.role == "lan" }?.ip4
        ?: state.lan?.segments?.firstOrNull()?.ip4
    val selfNode = state.nodes.firstOrNull { it.self }
    val known = state.nodes.map { it.id }.toSet()
    val selfWifi = state.devices.filter { it.link?.type == "wifi" && it.node.isNullOrBlank() }

    val self = BoxSummary(
        id = "self",
        name = selfNode?.name?.takeIf { it.isNotBlank() }
            ?: state.router?.hostname?.takeIf { it.isNotBlank() }
            ?: state.router?.model?.takeIf { it.isNotBlank() }
            ?: "This router",
        address = selfNode?.ip4 ?: lanIp,
        model = selfNode?.model ?: state.router?.model,
        firmware = selfNode?.firmware ?: state.router?.firmware,
        uptime = selfNode?.uptimeSeconds ?: state.router?.uptimeSeconds,
        load = selfNode?.load1 ?: state.router?.load1,
        memTotal = selfNode?.memTotalBytes ?: state.router?.memTotalBytes,
        memAvail = selfNode?.memAvailBytes ?: state.router?.memAvailBytes,
        stations = selfNode?.stations ?: selfWifi.size,
        radioCount = state.radios.size,
        state = selfNode?.state?.takeIf { it.isNotBlank() } ?: "ok",
        why = selfNode?.why,
        lastOk = selfNode?.lastOk,
        source = selfNode?.source ?: "self",
        self = true,
        radios = state.radios,
        devices = state.devices.filter { it.node.isNullOrBlank() },
    )

    val accessPoints = state.nodes.filter { !it.self }.map { node ->
        BoxSummary(
            id = node.id,
            name = node.name.takeIf { it.isNotBlank() } ?: "Access point",
            address = node.ip4,
            model = node.model,
            firmware = node.firmware,
            uptime = node.uptimeSeconds,
            load = node.load1,
            memTotal = node.memTotalBytes,
            memAvail = node.memAvailBytes,
            stations = node.stations,
            radioCount = node.radios,
            state = node.state,
            why = node.why,
            lastOk = node.lastOk,
            source = node.source,
            self = false,
            radios = emptyList(),
            devices = state.devices.filter { it.node == node.id },
        )
    }

    val orphans = state.devices.filter { !it.node.isNullOrBlank() && it.node !in known }
    val other = if (orphans.isEmpty()) emptyList() else listOf(
        BoxSummary(
            id = "other",
            name = "Another access point",
            address = null,
            model = null,
            firmware = null,
            uptime = null,
            load = null,
            memTotal = null,
            memAvail = null,
            stations = orphans.count { it.link?.type == "wifi" },
            radioCount = null,
            state = "unknown",
            why = null,
            lastOk = null,
            source = null,
            self = false,
            radios = emptyList(),
            devices = orphans,
        ),
    )

    return listOf(self) + accessPoints + other
}

@Composable
private fun BoxPanel(box: BoxSummary) {
    val colors = LookoutTheme.colors
    var expanded by remember(box.id) { mutableStateOf(false) }
    val weak = box.devices.count { (it.signal ?: 0) < WeakDbm && it.link?.type == "wifi" }
    val held = box.devices.count { it.held == true }
    val subtitle = listOfNotNull(
        box.address,
        box.model,
        if (box.self) "This router" else null,
    ).joinToString(" · ").ifBlank { if (box.self) "This router" else "Address not found" }

    Panel {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clickable { expanded = !expanded }
                .padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier.size(34.dp).clip(RoundedCornerShape(8.dp)).background(colors.soft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Router, null, tint = colors.textSecondary, modifier = Modifier.size(19.dp))
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    box.name,
                    style = MaterialTheme.typography.titleSmall,
                    color = colors.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Spacer(Modifier.width(8.dp))
            Column(horizontalAlignment = Alignment.End) {
                BoxState(box.state, box.why)
                Text(
                    when {
                        box.devices.isEmpty() -> "No devices"
                        box.devices.size == 1 -> "1 device" + (if (weak > 0) " · 1 weak" else "")
                        else -> box.devices.size.toString() + " devices" + (if (weak > 0) " · " + weak + " weak" else "")
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = colors.textTertiary,
                )
            }
            Spacer(Modifier.width(2.dp))
            Icon(
                Icons.Outlined.ExpandMore,
                if (expanded) "Hide details" else "Show details",
                tint = colors.textTertiary,
                modifier = Modifier.size(18.dp).rotate(if (expanded) 180f else 0f),
            )
        }

        if (expanded) {
            Column(Modifier.animateContentSize(animationSpec = tween(200))) {
                Spacer(Modifier.height(10.dp))
                InsetDivider()
                Spacer(Modifier.height(6.dp))
                box.firmware?.let { KeyValueRow("Firmware", firmwareLabel(it)) }
                box.model?.let { KeyValueRow("Model", it) }
                box.address?.let { KeyValueRow("Address", it, mono = true) }
                box.uptime?.let { KeyValueRow("Uptime", Fmt.uptime(it)) }
                box.load?.let { KeyValueRow("Load (1 min)", String.format(Locale.US, "%.2f", it)) }
                val memTotal = box.memTotal
                val memAvail = box.memAvail
                if (memTotal != null && memAvail != null && memTotal > 0) {
                    val used = memTotal - memAvail
                    val percent = (used.toDouble() / memTotal * 100).toInt()
                    KeyValueRow("Memory", percent.toString() + "% used · " + Fmt.bytes(memAvail) + " free")
                }
                if (box.radios.isNotEmpty()) {
                    box.radios.forEach { radio ->
                        KeyValueRow(
                            Fmt.band(radio.band) + " radio",
                            "channel " + (radio.channel ?: "—") + (radio.widthMhz?.let { " · " + it + " MHz" } ?: ""),
                        )
                    }
                } else {
                    box.radioCount?.let { KeyValueRow("Radios", it.toString()) }
                }
                box.stations?.let { KeyValueRow("Wi-Fi devices", it.toString()) }
                if (!box.self) {
                    box.source?.let { KeyValueRow("Read by", sourceLabel(it)) }
                    box.lastOk?.let { KeyValueRow("Last answer", Fmt.ago(it)) }
                }

                Spacer(Modifier.height(6.dp))
                InsetDivider()
                Spacer(Modifier.height(10.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Devices on this box", style = MaterialTheme.typography.titleSmall, color = colors.text)
                    Spacer(Modifier.weight(1f))
                    if (held > 0) {
                        Text(
                            held.toString() + " offline since it stopped answering",
                            style = MaterialTheme.typography.labelSmall,
                            color = colors.textTertiary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Spacer(Modifier.height(4.dp))
                if (box.devices.isEmpty()) {
                    Text(
                        when {
                            box.state == "down" -> "It isn't answering, so its devices can't be listed."
                            box.state == "unknown" || box.state == "setup" -> "Its devices show here once lookout can read it."
                            else -> "Nothing is on it right now."
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                        modifier = Modifier.padding(vertical = 6.dp),
                    )
                } else {
                    val sorted = box.devices.sortedWith(
                        compareBy<ClientDevice> { if (it.link?.type == "wifi") 0 else 1 }
                            .thenBy { if (it.link?.type == "wifi") it.signal ?: 0 else 0 }
                            .thenBy { it.label.lowercase() },
                    )
                    sorted.forEachIndexed { index, device ->
                        if (index > 0) InsetDivider(Modifier.padding(start = 40.dp))
                        BoxDeviceRow(device)
                    }
                }
                Text(
                    "Open a device from Devices to rename it, block it or see what it is using.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 10.dp),
                )
            }
        }
    }
}

@Composable
private fun BoxState(state: String, why: String?) {
    val colors = LookoutTheme.colors
    when (state) {
        "ok" -> Row(verticalAlignment = Alignment.CenterVertically) {
            StatusDot(colors.green, 6.dp)
            Spacer(Modifier.width(6.dp))
            Text("Answering", style = MaterialTheme.typography.labelSmall, color = colors.textSecondary)
        }
        "unknown" -> Text("Not checked yet", style = MaterialTheme.typography.labelSmall, color = colors.textTertiary)
        else -> Tag(stateLabel(state, why), stateTone(state))
    }
}

private fun stateLabel(state: String, why: String?): String = when (state) {
    "down" -> if (why == "no_address") "Address not found" else "Not answering"
    "stale" -> "List kept from before"
    "setup" -> "Setup not finished"
    "auth" -> "Sign-in refused"
    "unsupported" -> "Devices not readable"
    "https_only" -> "HTTPS only"
    "moved" -> "Address moved"
    "invalid" -> "Answer unreadable"
    "old" -> "Update lookout on it"
    "newer" -> "Update lookout here"
    "wrong_key" -> "Key refused"
    "no_ssh" -> "No SSH client"
    "ok" -> "Answering"
    else -> state.replaceFirstChar { it.uppercase() }
}

private fun stateTone(state: String): Tone = when (state) {
    "down", "moved", "wrong_key" -> Tone.Red
    else -> Tone.Yellow
}

@Composable
private fun BoxDeviceRow(device: ClientDevice) {
    val colors = LookoutTheme.colors
    val signal = device.signal
    val wifi = device.link?.type == "wifi"
    val meta = buildList {
        if (wifi) {
            add(Fmt.band(device.link?.band))
            device.link?.txRateBps?.takeIf { it > 0 }?.let { add(Fmt.rate(it) + " link") }
            device.link?.retryPct?.takeIf { it > 0 }?.let { add(Fmt.percent(it, 0) + " resent") }
            if (device.held == true) add("link unknown")
        } else if (device.link?.type == "wired") {
            add("Wired")
            device.link?.port?.takeIf { it.isNotBlank() }?.let { add("port " + it) }
            device.link?.speedMbps?.let { add(Fmt.mbps(it) + " port") }
        } else {
            add("Connection type not known")
        }
        if (device.upstream == true) add("On the main router")
    }.joinToString(" · ")

    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        DeviceAvatar(device, 30.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(
                device.label,
                style = MaterialTheme.typography.bodyMedium,
                color = colors.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                meta,
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Spacer(Modifier.width(8.dp))
        when {
            device.held == true -> Tag("Offline", Tone.Neutral)
            signal != null && signal < WeakDbm -> Column(horizontalAlignment = Alignment.End) {
                Text(Fmt.signal(signal), style = MaterialTheme.typography.bodySmall, color = colors.text)
                Tag("Weak", Tone.Yellow)
            }
            signal != null -> Text(Fmt.signal(signal), style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            else -> Unit
        }
    }
}

/* ---------------------------------------------------------------- found boxes */

@Composable
private fun FoundLookouts(peers: List<LookoutPeer>) {
    val colors = LookoutTheme.colors
    Panel {
        SectionHeader("Found on your network", note = if (peers.size == 1) "1 box" else peers.size.toString() + " boxes")
        Text(
            "These boxes answer as lookout. Add one as an access point from the router's dashboard to see its devices and signal here.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textSecondary,
            modifier = Modifier.padding(top = 4.dp, bottom = 6.dp),
        )
        peers.forEachIndexed { index, peer ->
            if (index > 0) InsetDivider()
            Row(
                modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)).background(colors.soft),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(Icons.Outlined.Router, null, tint = colors.textSecondary, modifier = Modifier.size(17.dp))
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        peer.name.takeIf { it.isNotBlank() } ?: "lookout box",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.text,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        listOfNotNull(
                            peer.url.removePrefix("http://").removePrefix("https://").trimEnd('/').takeIf { it.isNotBlank() },
                            modeLabel(peer.mode),
                            peer.model,
                        ).joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Spacer(Modifier.width(8.dp))
                Text(
                    if (peer.lastSeen > 0) "Seen " + Fmt.ago(peer.lastSeen) else "Not heard",
                    style = MaterialTheme.typography.labelSmall,
                    color = colors.textTertiary,
                )
            }
        }
    }
}

private fun modeLabel(mode: String?): String = when (mode) {
    "ap" -> "Access point"
    "router" -> "Router"
    else -> mode?.replaceFirstChar { it.uppercase() } ?: "lookout"
}

/* ---------------------------------------------------------------- channels across the boxes */

private data class BoxChannels(val name: String, val channels: Map<String, Int>)

private fun channelClashLines(boxes: List<BoxSummary>): List<String> {
    val onAir = boxes.mapNotNull { box ->
        val channels = if (box.radios.isNotEmpty()) {
            box.radios.mapNotNull { radio -> radio.channel?.let { radio.band to it } }.toMap()
        } else {
            box.devices
                .filter { it.link?.type == "wifi" }
                .groupBy { it.link?.band }
                .mapNotNull { (band, devices) ->
                    if (band == null) null else devices
                        .mapNotNull { it.link?.channel }
                        .groupingBy { it }
                        .eachCount()
                        .maxByOrNull { it.value }
                        ?.key
                        ?.let { band to it }
                }
                .toMap()
        }
        if (channels.isEmpty()) null else BoxChannels(box.name, channels)
    }
    if (onAir.count { it.channels.isNotEmpty() } < 2) return emptyList()

    val lines = mutableListOf<String>()
    Bands.forEach { band ->
        val entries = onAir.mapNotNull { box -> box.channels[band]?.let { box.name to it } }
        if (entries.size < 2) return@forEach
        val sharing = entries.groupBy { it.second }.filter { it.value.size > 1 }
        sharing.forEach { (channel, boxesOnChannel) ->
            val names = boxesOnChannel.map { it.first }
            lines += Fmt.band(band) + ": " + names.dropLast(1).joinToString(", ") + " and " + names.last() +
                " share channel " + channel + ". Devices on them take turns."
        }
    }
    return lines
}

@Composable
private fun ChannelOverlapPanel(lines: List<String>) {
    val colors = LookoutTheme.colors
    Panel {
        SectionHeader("Channel overlap")
        Text(
            "Boxes on the same channel wait for each other, so moving one in the router's Wi-Fi settings is usually worth it.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
            modifier = Modifier.padding(top = 2.dp, bottom = 6.dp),
        )
        lines.forEachIndexed { index, line ->
            if (index > 0) InsetDivider()
            Text(
                line,
                style = MaterialTheme.typography.bodyMedium,
                color = colors.yellowText,
                modifier = Modifier.padding(vertical = 7.dp),
            )
        }
    }
}

/* ---------------------------------------------------------------- labels */

private fun firmwareLabel(firmware: String?): String {
    if (firmware.isNullOrBlank()) return "—"
    return firmware.replace(Regex("\\s+r\\d+-[0-9a-f]+$", RegexOption.IGNORE_CASE), "").trim()
}

private fun sourceLabel(source: String): String = when (source) {
    "self" -> "This router"
    "lookout" -> "Another lookout"
    "manual" -> "Answering checks only"
    "ubus" -> "Its device list"
    "feed" -> "lookout on it"
    else -> source.replaceFirstChar { it.uppercase() }
}
