package dev.rohitm.lookout.feature.topology

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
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
import androidx.compose.material.icons.outlined.AccountTree
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.Public
import androidx.compose.material.icons.outlined.Router
import androidx.compose.material.icons.outlined.SettingsEthernet
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.WanInfo
import dev.rohitm.lookout.ui.brand.AppLogo
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt

private const val LiveTrafficBps = 20_000L

@Composable
fun TopologyScreen(repository: LookoutRepository, dashboard: DashboardState, onOpenDevice: (String) -> Unit) {
    val state = dashboard.state
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 840.dp
        Column(
            Modifier
                .align(Alignment.TopCenter)
                .fillMaxHeight()
                .widthIn(max = 1280.dp)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
        ) {
            Spacer(Modifier.height(18.dp))
            PageHeader("Topology", subtitleFor(state))
            Spacer(Modifier.height(14.dp))

            when {
                state == null -> {
                    if (dashboard.error != null) {
                        ErrorNotice(dashboard.error, onRetry = null)
                    } else {
                        LoadingBlock(height = 240.dp)
                    }
                }
                state.devices.isEmpty() -> {
                    Panel {
                        EmptyState(
                            title = "Nothing is connected",
                            body = "Devices appear here as they join the network. The router, its radios and any access points show once a device is online.",
                            icon = Icons.Outlined.AccountTree,
                        )
                    }
                }
                else -> {
                    Panel(padding = PaddingValues(14.dp)) {
                        Tree(state, wide, onOpenDevice)
                        Spacer(Modifier.height(10.dp))
                        Text(
                            "Tap a device to open it in Devices.",
                            style = MaterialTheme.typography.bodySmall,
                            color = LookoutTheme.colors.textTertiary,
                        )
                    }
                }
            }

            Spacer(Modifier.height(10.dp))
            val wan = state?.wan
            if (wan != null && wan.downBps + wan.upBps >= LiveTrafficBps) {
                Text(
                    "Dots on the line to the internet move with its traffic and speed up as the line gets busier.",
                    style = MaterialTheme.typography.bodySmall,
                    color = LookoutTheme.colors.textTertiary,
                )
                Spacer(Modifier.height(6.dp))
            }
            Text(
                "Updated " + (if (dashboard.lastUpdated > 0) Fmt.ago(dashboard.lastUpdated / 1000) else "just now"),
                style = MaterialTheme.typography.bodySmall,
                color = LookoutTheme.colors.textTertiary,
            )
            Spacer(Modifier.height(28.dp))
        }
    }
}

private fun subtitleFor(state: LookoutState?): String {
    if (state == null) return "How the router, radios and devices connect"
    val devices = state.devices.size
    if (devices == 0) return "How the network is connected"
    val parts = mutableListOf<String>()
    if (state.radios.isNotEmpty()) parts += count(state.radios.size, "radio")
    val accessPoints = state.nodes.count { !it.self }
    if (accessPoints > 0) parts += count(accessPoints, "access point")
    parts += count(devices, "device")
    return parts.joinToString(" · ")
}

private fun count(value: Int, one: String, many: String = one + "s"): String =
    if (value == 1) "1 " + one else value.toString() + " " + many

/* ---------------------------------------------------------------- the tree */

private enum class BranchKind { Radio, Wired, Other, AccessPoint }

private data class Branch(
    val key: String,
    val title: String,
    val subtitle: String,
    val kind: BranchKind,
    val devices: List<ClientDevice>,
)

@Composable
private fun Tree(state: LookoutState, wide: Boolean, onOpenDevice: (String) -> Unit) {
    val colors = LookoutTheme.colors
    val branches = rememberBranches(state)
    val wan = state.wan
    Column(Modifier.fillMaxWidth()) {
        InternetNode(wan)
        WanLink(wan)
        RouterNode(state)

        if (branches.isEmpty()) {
            Spacer(Modifier.height(14.dp))
            Text(
                "No radios, cables or access points report any device right now.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
            )
            return@Column
        }

        if (wide && branches.size <= 5) {
            TabletBranches(branches, onOpenDevice)
        } else {
            Canvas(Modifier.fillMaxWidth().height(14.dp)) {
                val x = 12.dp.toPx()
                drawLine(colors.lineStrong, Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
            }
            CompactBranches(branches, onOpenDevice)
        }
    }
}

@Composable
private fun InternetNode(wan: WanInfo?) {
    val colors = LookoutTheme.colors
    val offline: (@Composable () -> Unit)? = if (wan?.up == false) {
        { Tag("No internet", Tone.Red) }
    } else {
        null
    }
    val title = wan?.isp?.takeIf { it.isNotBlank() } ?: "Internet"
    val latency = wan?.latencyMs?.let { map -> map["isp"] ?: map["google"] ?: map.values.minOrNull() }
    val subtitle = listOfNotNull(
        wan?.ip4?.takeIf { it.isNotBlank() }?.let { "IP " + it },
        wan?.proto?.uppercase(),
        latency?.let { String.format(java.util.Locale.US, if (it >= 10) "%.0f ms" else "%.1f ms", it) },
    ).joinToString(" · ").ifBlank { "No reading from the router" }
    NodeRow(
        title = title,
        subtitle = subtitle,
        leading = {
            if (wan?.isp.isNullOrBlank()) {
                Icon(Icons.Outlined.Public, null, tint = colors.textSecondary, modifier = Modifier.size(19.dp))
            } else {
                AppLogo(wan?.isp ?: "", 20.dp, contentDescription = null)
            }
        },
        trailing = offline,
    )
}

@Composable
private fun RouterNode(state: LookoutState) {
    val colors = LookoutTheme.colors
    val name = state.router?.hostname?.takeIf { it.isNotBlank() }
        ?: state.router?.model?.takeIf { it.isNotBlank() }
        ?: "This router"
    val address = state.lan?.segments?.firstOrNull { it.role == "lan" }?.ip4
        ?: state.lan?.segments?.firstOrNull()?.ip4
    val subtitle = listOfNotNull(
        address,
        state.router?.model?.takeIf { it != name },
        count(state.devices.size, "device") + " online",
    ).joinToString(" · ")
    NodeRow(
        title = name,
        subtitle = subtitle,
        leading = { Icon(Icons.Outlined.Router, null, tint = colors.textSecondary, modifier = Modifier.size(19.dp)) },
    )
}

@Composable
private fun NodeRow(
    title: String,
    subtitle: String,
    leading: @Composable () -> Unit,
    onClick: (() -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .background(colors.soft)
            .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        leading()
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(
                title,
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
        if (trailing != null) {
            Spacer(Modifier.width(8.dp))
            trailing()
        }
    }
}

/* the line from the internet down to the router, with dots when there is traffic to show */
@Composable
private fun WanLink(wan: WanInfo?) {
    val colors = LookoutTheme.colors
    val down = wan?.downBps ?: 0L
    val up = wan?.upBps ?: 0L
    val total = down + up
    if (total < LiveTrafficBps) {
        Canvas(Modifier.fillMaxWidth().height(20.dp)) {
            val x = 12.dp.toPx()
            drawLine(colors.lineStrong, Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
        }
        return
    }
    val duration = when {
        total > 50_000_000L -> 700
        total > 5_000_000L -> 1_200
        total > 200_000L -> 2_000
        else -> 3_200
    }
    val transition = rememberInfiniteTransition(label = "wan")
    val progress by transition.animateFloat(
        initialValue = 0f,
        targetValue = 1f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = duration, easing = LinearEasing),
            repeatMode = RepeatMode.Restart,
        ),
        label = "wan-dots",
    )
    Canvas(Modifier.fillMaxWidth().height(26.dp)) {
        val x = 12.dp.toPx()
        drawLine(colors.lineStrong, Offset(x, 0f), Offset(x, size.height), 1.dp.toPx())
        val downward = down >= up
        listOf(0f, 0.5f).forEach { phase ->
            val position = (progress + phase) % 1f
            val y = if (downward) position * size.height else (1f - position) * size.height
            drawCircle(colors.viz, radius = 2.2.dp.toPx(), center = Offset(x, y))
        }
    }
}

/* ---------------------------------------------------------------- phone: an indented tree */

@Composable
private fun CompactBranches(branches: List<Branch>, onOpenDevice: (String) -> Unit) {
    val colors = LookoutTheme.colors
    branches.forEachIndexed { branchIndex, branch ->
        Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
            TreeGutter(
                last = branchIndex == branches.lastIndex,
                modifier = Modifier.fillMaxHeight(),
            )
            Box(Modifier.weight(1f)) {
                NodeRow(
                    title = branch.title,
                    subtitle = branch.subtitle,
                    leading = { BranchIcon(branch.kind) },
                )
            }
        }
        if (branch.devices.isEmpty()) {
            Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                Spacer(Modifier.width(24.dp))
                TreeGutter(last = true, modifier = Modifier.fillMaxHeight())
                Text(
                    emptyBranchText(branch.kind),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(vertical = 8.dp),
                )
            }
        } else {
            branch.devices.forEachIndexed { index, device ->
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                    Spacer(Modifier.width(24.dp))
                    TreeGutter(
                        last = index == branch.devices.lastIndex,
                        modifier = Modifier.fillMaxHeight(),
                    )
                    Box(Modifier.weight(1f)) {
                        DeviceNode(device, onClick = { onOpenDevice(device.mac) })
                    }
                }
            }
        }
    }
}

@Composable
private fun TreeGutter(last: Boolean, modifier: Modifier = Modifier) {
    val color = LookoutTheme.colors.lineStrong
    Canvas(modifier.width(24.dp)) {
        val x = 12.dp.toPx()
        val middle = size.height / 2f
        drawLine(color, Offset(x, 0f), Offset(x, middle), 1.dp.toPx())
        if (!last) drawLine(color, Offset(x, middle), Offset(x, size.height), 1.dp.toPx())
        drawLine(color, Offset(x, middle), Offset(size.width, middle), 1.dp.toPx())
    }
}

private fun emptyBranchText(kind: BranchKind): String = when (kind) {
    BranchKind.Radio -> "No device is on this band."
    BranchKind.Wired -> "Nothing is plugged in by cable."
    BranchKind.AccessPoint -> "No device is on it right now."
    BranchKind.Other -> "Nothing here."
}

/* ---------------------------------------------------------------- tablet: branches side by side */

@Composable
private fun TabletBranches(branches: List<Branch>, onOpenDevice: (String) -> Unit) {
    val colors = LookoutTheme.colors
    BranchBus(branches.size)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        branches.forEach { branch ->
            Column(Modifier.weight(1f)) {
                NodeRow(
                    title = branch.title,
                    subtitle = branch.subtitle,
                    leading = { BranchIcon(branch.kind) },
                )
                Spacer(Modifier.height(6.dp))
                if (branch.devices.isEmpty()) {
                    Text(
                        emptyBranchText(branch.kind),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        modifier = Modifier.padding(horizontal = 6.dp, vertical = 4.dp),
                    )
                } else {
                    branch.devices.forEachIndexed { index, device ->
                        if (index > 0) InsetDivider(Modifier.padding(start = 36.dp))
                        DeviceNode(device, onClick = { onOpenDevice(device.mac) })
                    }
                }
            }
        }
    }
}

@Composable
private fun BranchBus(count: Int) {
    val color = LookoutTheme.colors.lineStrong
    Canvas(Modifier.fillMaxWidth().height(26.dp)) {
        if (count <= 0) return@Canvas
        val top = size.height * 0.55f
        val centers = (0 until count).map { index ->
            (index + 0.5f) / count * size.width
        }
        drawLine(color, Offset(size.width / 2f, 0f), Offset(size.width / 2f, top), 1.dp.toPx())
        drawLine(color, Offset(centers.first(), top), Offset(centers.last(), top), 1.dp.toPx())
        centers.forEach { x ->
            drawLine(color, Offset(x, top), Offset(x, size.height), 1.dp.toPx())
        }
    }
}

@Composable
private fun BranchIcon(kind: BranchKind) {
    val colors = LookoutTheme.colors
    val icon: ImageVector = when (kind) {
        BranchKind.Radio -> Icons.Outlined.Wifi
        BranchKind.Wired -> Icons.Outlined.SettingsEthernet
        BranchKind.AccessPoint -> Icons.Outlined.Router
        BranchKind.Other -> Icons.Outlined.Devices
    }
    Icon(icon, null, tint = colors.textSecondary, modifier = Modifier.size(18.dp))
}

/* ---------------------------------------------------------------- one device */

@Composable
private fun DeviceNode(device: ClientDevice, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    val subtitle = deviceSubtitle(device)
    val traffic = device.downBps + device.upBps
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(8.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 6.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        DeviceAvatar(device, 28.dp)
        Spacer(Modifier.width(9.dp))
        Column(Modifier.weight(1f)) {
            Text(
                device.label,
                style = MaterialTheme.typography.bodyMedium,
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
        Text(
            when {
                device.rateSrc == null -> "—"
                traffic > 0 -> Fmt.rate(traffic)
                else -> "Idle"
            },
            style = MaterialTheme.typography.bodySmall,
            color = if (traffic > 0) colors.textSecondary else colors.textTertiary,
        )
    }
}

private fun deviceSubtitle(device: ClientDevice): String {
    val link = device.link ?: return "Connection type not known"
    return when (link.type) {
        "wifi" -> buildList {
            add(Fmt.band(link.band))
            if (device.held == true) {
                add("link unknown")
            } else {
                device.signal?.let { add(Fmt.signal(it)) }
                link.txRateBps?.takeIf { it > 0 }?.let { add(Fmt.rate(it) + " link") }
            }
        }.joinToString(" · ")
        "wired" -> buildList {
            add("Wired")
            link.port?.takeIf { it.isNotBlank() }?.let { add("port " + it) }
            link.speedMbps?.let { add(Fmt.mbps(it)) }
        }.joinToString(" · ")
        else -> "Connection type not known"
    }
}

/* ---------------------------------------------------------------- branches from the state */

@Composable
private fun rememberBranches(state: LookoutState): List<Branch> = remember(state) { buildBranches(state) }

private fun buildBranches(state: LookoutState): List<Branch> {
    val branches = mutableListOf<Branch>()
    val own = state.devices.filter { it.node.isNullOrBlank() }
    val wifi = own.filter { it.link?.type == "wifi" }
    listOf("5", "2.4", "6").forEach { band ->
        val radio = state.radios.firstOrNull { it.band == band }
        val devices = wifi.filter { it.link?.band == band }
        if (radio != null || devices.isNotEmpty()) {
            val subtitle = buildList {
                if (radio != null) {
                    add("channel " + (radio.channel ?: "—"))
                    radio.widthMhz?.let { add(it.toString() + " MHz") }
                }
                add(count(devices.size, "device"))
            }.joinToString(" · ")
            branches += Branch(
                key = "band-" + band,
                title = Fmt.band(band) + " radio",
                subtitle = subtitle,
                kind = BranchKind.Radio,
                devices = devices,
            )
        }
    }
    val wired = own.filter { it.link?.type == "wired" }
    if (wired.isNotEmpty()) {
        branches += Branch(
            key = "wired",
            title = "Wired",
            subtitle = count(wired.size, "device") + " by cable",
            kind = BranchKind.Wired,
            devices = wired,
        )
    }
    val other = own.filter { it.link?.type != "wifi" && it.link?.type != "wired" }
    if (other.isNotEmpty()) {
        branches += Branch(
            key = "other",
            title = "Other devices",
            subtitle = count(other.size, "device"),
            kind = BranchKind.Other,
            devices = other,
        )
    }

    val nodes = state.nodes.filter { !it.self }
    val known = state.nodes.flatMap { listOfNotNull(it.id, it.apId) }.toSet()
    val byKey = state.nodes.flatMap { node -> listOfNotNull(node.id to node, node.apId?.let { it to node }) }.toMap()
    nodes.forEach { node ->
        val keys = setOfNotNull(node.id, node.apId)
        val devices = state.devices.filter { it.node != null && it.node in keys }
        val parentName = node.parent?.let { parent ->
            byKey[parent.node]?.name?.takeIf { it.isNotBlank() }?.let { "via " + it + " port " + parent.port }
        }
        branches += Branch(
            key = "ap-" + node.id,
            title = node.name.takeIf { it.isNotBlank() } ?: if (node.kind == "router") "lookout router" else "Access point",
            subtitle = listOfNotNull(
                nodeStateLabel(node.state, node.why),
                count(devices.size, "device"),
                parentName,
                node.ip4?.takeIf { it.isNotBlank() },
            ).joinToString(" · "),
            kind = BranchKind.AccessPoint,
            devices = devices,
        )
    }
    val orphan = state.devices.filter { !it.node.isNullOrBlank() && it.node !in known }
    if (orphan.isNotEmpty()) {
        branches += Branch(
            key = "ap-other",
            title = "Another access point",
            subtitle = count(orphan.size, "device") + " · not on the list",
            kind = BranchKind.AccessPoint,
            devices = orphan,
        )
    }
    return branches
}

private fun nodeStateLabel(state: String, why: String?): String = when (state) {
    "ok" -> "Answering"
    "unknown" -> "Not checked yet"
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
    else -> state.replaceFirstChar { it.uppercase() }
}
