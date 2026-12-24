package dev.rohitm.lookout.feature.home

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowDownward
import androidx.compose.material.icons.outlined.ArrowUpward
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.AdblockInfo
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.RadioInfo
import dev.rohitm.lookout.data.TrafficSeries
import dev.rohitm.lookout.data.asLongOrNull
import dev.rohitm.lookout.data.asStringOrNull
import dev.rohitm.lookout.data.namedValues
import dev.rohitm.lookout.data.rangeSeries
import dev.rohitm.lookout.data.rangeTotals
import dev.rohitm.lookout.ui.WindowClass
import dev.rohitm.lookout.ui.LocalWindowClass
import dev.rohitm.lookout.ui.brand.AppLogo
import dev.rohitm.lookout.ui.chart.Sparkline
import dev.rohitm.lookout.ui.chart.TrafficChart
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.KeyValueRow
import dev.rohitm.lookout.ui.components.RefreshAction
import dev.rohitm.lookout.ui.components.SkeletonPanel
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.StatBlock
import dev.rohitm.lookout.ui.components.StatusDot
import dev.rohitm.lookout.ui.components.UsageBar
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlin.math.max

private val TrafficTabs = listOf("wan" to "Internet", "wifi" to "Wi-Fi", "flows" to "Connections")
private val RangeOptions = listOf("h1" to "1H", "d1" to "24H", "w1" to "7D", "m1" to "30D")

@Composable
fun HomeScreen(
    dashboard: DashboardState,
    range: String,
    onRangeChange: (String) -> Unit,
    onRefresh: () -> Unit,
    onOpen: (String) -> Unit,
    onOpenDevice: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    val state = dashboard.state
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 720.dp
        val veryWide = maxWidth >= 1080.dp
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                PageHeader(
                    "Home",
                    if (state != null) {
                        listOfNotNull(
                            state.router?.model,
                            state.router?.uptimeSeconds?.let { "up " + Fmt.uptime(it) },
                        ).joinToString(" · ").ifBlank { "The router at a glance" }
                    } else {
                        "The router at a glance"
                    },
                    actions = { RefreshAction(dashboard.refreshing, onRefresh) },
                )
            }

            if (state == null) {
                if (dashboard.error != null && !dashboard.loading) {
                    item { ErrorNotice(dashboard.error, onRetry = onRefresh) }
                } else {
                    item { SkeletonPanel(height = 220.dp) }
                    item { SkeletonPanel(height = 260.dp) }
                    item { SkeletonPanel(height = 120.dp) }
                }
                return@LazyColumn
            }

            if (wide) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        InternetCard(state, Modifier.weight(0.92f), onOpen)
                        TrafficCard(state, range, onRangeChange, Modifier.weight(1.55f))
                    }
                }
            } else {
                item { InternetCard(state, Modifier.fillMaxWidth(), onOpen) }
                item { TrafficCard(state, range, onRangeChange, Modifier.fillMaxWidth()) }
            }

            item { QuickStats(state, wide) }

            if (veryWide) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        RadiosCard(state, Modifier.weight(1f), onOpen)
                        TopDevicesCard(state, Modifier.weight(1.1f), onOpen, onOpenDevice)
                        TopAppsCard(state, Modifier.weight(1f), onOpen)
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        RouterHealthCard(state, Modifier.weight(1.1f), onOpen)
                        DnsCard(state, Modifier.weight(0.9f), onOpen)
                    }
                }
            } else if (wide) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        RadiosCard(state, Modifier.weight(1f), onOpen)
                        TopDevicesCard(state, Modifier.weight(1f), onOpen, onOpenDevice)
                    }
                }
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        TopAppsCard(state, Modifier.weight(1f), onOpen)
                        RouterHealthCard(state, Modifier.weight(1f), onOpen)
                    }
                }
                item { DnsCard(state, Modifier.fillMaxWidth(), onOpen) }
            } else {
                item { RadiosCard(state, Modifier.fillMaxWidth(), onOpen) }
                item { TopDevicesCard(state, Modifier.fillMaxWidth(), onOpen, onOpenDevice) }
                item { TopAppsCard(state, Modifier.fillMaxWidth(), onOpen) }
                item { RouterHealthCard(state, Modifier.fillMaxWidth(), onOpen) }
                item { DnsCard(state, Modifier.fillMaxWidth(), onOpen) }
            }

            item {
                Text(
                    "Updated " + (if (dashboard.lastUpdated > 0) Fmt.ago(dashboard.lastUpdated / 1000) else "just now") +
                        (state.version?.let { " · lookout $it" } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

@Composable
private fun InternetCard(state: LookoutState, modifier: Modifier, onOpen: (String) -> Unit) {
    val colors = LookoutTheme.colors
    val wan = state.wan
    val pings = wan?.latencyMs.orEmpty()
    val activeProvider = state.dns?.upstream?.provider
        ?.takeIf { it == "google" || it == "cloudflare" || it == "isp" }
    fun pingFor(key: String): Double? = when (key) {
        "isp" -> pings["isp"]
        else -> pings[key]
    }
    val labelOf = mapOf("isp" to "ISP", "google" to "Google", "cloudflare" to "Cloudflare")
    val pingOrder = listOfNotNull(activeProvider, "google", "cloudflare", "isp").distinct()
    val firstKey = pingOrder.firstOrNull { pingFor(it) != null }
    val ping = firstKey?.let { pingFor(it) }
    val working = wan?.up == true
    Panel(modifier = modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Internet", style = MaterialTheme.typography.titleMedium, color = colors.text)
            Spacer(Modifier.weight(1f))
            StatusDot(if (working) colors.green else colors.red, 6.dp)
            Spacer(Modifier.width(6.dp))
            Text(
                if (working) "Working" else "No internet",
                style = MaterialTheme.typography.bodySmall,
                color = if (working) colors.textSecondary else colors.redText,
            )
        }
        Spacer(Modifier.height(10.dp))
        Text(
            when (firstKey) {
                "google" -> "Ping to Google"
                "cloudflare" -> "Ping to Cloudflare"
                "isp" -> "Ping to your ISP"
                else -> "Ping"
            },
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                if (ping != null) String.format(java.util.Locale.US, if (ping >= 10) "%.0f" else "%.1f", ping) else "—",
                style = MaterialTheme.typography.displaySmall,
                color = colors.text,
            )
            Text(" ms", style = MaterialTheme.typography.titleMedium, color = colors.textSecondary, modifier = Modifier.padding(bottom = 5.dp))
            Spacer(Modifier.weight(1f))
            Column(horizontalAlignment = Alignment.End) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.ArrowDownward, null, tint = colors.viz, modifier = Modifier.size(13.dp))
                    Text(" " + Fmt.rate(wan?.downBps), style = MaterialTheme.typography.titleSmall, color = colors.text)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(Icons.Outlined.ArrowUpward, null, tint = colors.upload, modifier = Modifier.size(13.dp))
                    Text(" " + Fmt.rate(wan?.upBps), style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                }
            }
        }
        if (pings.isNotEmpty()) {
            Spacer(Modifier.height(2.dp))
            val ordered = pingOrder.filter { pingFor(it) != null }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                ordered.chunked(3).forEach { rowKeys ->
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        rowKeys.forEach { k ->
                            val v = pingFor(k) ?: return@forEach
                            Text(
                                "${labelOf[k] ?: k} ${String.format(java.util.Locale.US, "%.0f", v)} ms",
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textTertiary,
                            )
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(12.dp))
        val spark = wan?.sparkDownMbps?.map { it.toFloat() } ?: emptyList()
        Sparkline(
            values = spark.takeLast(60),
            modifier = Modifier.fillMaxWidth().height(44.dp),
            color = colors.viz,
            fill = true,
            description = if (spark.isNotEmpty()) {
                "Download speed history, latest ${Fmt.mbps(spark.last().toDouble())}."
            } else {
                "No download speed history yet."
            },
        )
        Spacer(Modifier.height(12.dp))
        InsetDivider()
        Spacer(Modifier.height(4.dp))
        KeyValueRow("Data used today", Fmt.bytes((wan?.todayRxBytes ?: 0) + (wan?.todayTxBytes ?: 0)))
        KeyValueRow(
            "Online",
            "${Fmt.count(state.devices.size)} devices · ${Fmt.count(state.router?.conntrack?.count ?: 0)} connections",
        )
        KeyValueRow("WAN IP", Fmt.ip(wan?.ip4))
        val isp = wan?.isp
        if (!isp.isNullOrBlank()) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(vertical = 3.dp)) {
                Text("Provider", style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, modifier = Modifier.weight(1f))
                AppLogo(isp, 16.dp, contentDescription = null)
                Spacer(Modifier.width(5.dp))
                Text(isp, style = MaterialTheme.typography.bodyMedium, color = colors.text, fontWeight = FontWeight.Medium)
            }
        }
        Spacer(Modifier.height(2.dp))
        Text(
            listOfNotNull(state.router?.model, state.router?.firmware).joinToString(" · "),
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
            maxLines = 2,
        )
    }
}

@Composable
private fun TrafficCard(state: LookoutState, range: String, onRangeChange: (String) -> Unit, modifier: Modifier) {
    val colors = LookoutTheme.colors
    var tab by remember { mutableStateOf("wan") }
    val series = state.rangeSeries(range)
    val totals = state.rangeTotals(range)
    val n = when (range) {
        "h1" -> 60
        "d1" -> 144
        "w1" -> 168
        else -> 120
    }
    val down = series?.d?.takeLast(n)?.map { it.toFloat() } ?: emptyList()
    val up = series?.u?.takeLast(n)?.map { it.toFloat() } ?: emptyList()
    val wifi = series?.w?.takeLast(n)?.map { it.toFloat() } ?: emptyList()
    val conns = series?.c?.takeLast(n)?.map { it.toFloat() } ?: emptyList()
    val peak = when (tab) {
        "wifi" -> wifi.maxOrNull() ?: 0f
        "flows" -> conns.maxOrNull() ?: 0f
        else -> max(down.maxOrNull() ?: 0f, up.maxOrNull() ?: 0f)
    }
    val totalBytes = when (tab) {
        "wifi" -> totals?.wifiBytes
        else -> if (totals != null) totals.rxBytes + totals.txBytes else null
    }
    val chartDown = when (tab) {
        "wifi" -> wifi
        "flows" -> conns
        else -> down
    }
    val chartUp = if (tab == "wan") up else emptyList()
    val chartColor = if (tab == "flows") colors.green else colors.viz

    Panel(modifier = modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Traffic", style = MaterialTheme.typography.titleMedium, color = colors.text)
            Spacer(Modifier.weight(1f))
            RangePicker(range, onRangeChange)
        }
        Spacer(Modifier.height(8.dp))
        SegmentedChips(
            options = TrafficTabs,
            selected = tab,
            onSelect = { tab = it },
            scrollable = true,
        )
        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                when {
                    tab == "flows" -> peak.toInt().toString()
                    totalBytes != null && totalBytes > 0 -> Fmt.bytesParts(totalBytes).first
                    else -> "—"
                },
                style = MaterialTheme.typography.displaySmall,
                color = colors.text,
            )
            val unit = when {
                tab == "flows" -> " connections"
                totalBytes != null && totalBytes > 0 -> " " + Fmt.bytesParts(totalBytes).second
                else -> ""
            }
            Text(unit, style = MaterialTheme.typography.titleMedium, color = colors.textSecondary, modifier = Modifier.padding(bottom = 4.dp))
            Spacer(Modifier.weight(1f))
            when (tab) {
                "wan" -> Row(verticalAlignment = Alignment.CenterVertically) {
                    Legend(colors.viz, "Download")
                    Spacer(Modifier.width(12.dp))
                    Legend(colors.upload, "Upload")
                }
                "wifi" -> Legend(colors.viz, "Wi-Fi")
                else -> Legend(colors.green, "Connections")
            }
        }
        Spacer(Modifier.height(2.dp))
        Text(
            when (tab) {
                "wan" -> if (totals != null) {
                    "↓ " + Fmt.bytes(totals.rxBytes) + " · ↑ " + Fmt.bytes(totals.txBytes) +
                        if (peak > 0) " · peak " + Fmt.mbps(peak.toDouble()) else ""
                } else "No history for this range yet."
                "wifi" -> if (peak > 0) "peak " + Fmt.mbps(peak.toDouble()) else "No Wi-Fi traffic in this range."
                else -> if (peak > 0) "peak " + peak.toInt() + " open at once" else "No connections in this range."
            },
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        Spacer(Modifier.height(12.dp))
        if (chartDown.isEmpty()) {
            EmptyState(
                title = "History is still filling",
                body = if (range == "h1") "The first point arrives within a minute." else "lookout keeps a minute of history, then rolls it up as it runs.",
                modifier = Modifier.padding(vertical = 8.dp),
            )
        } else {
            TrafficChart(
                down = chartDown,
                up = chartUp,
                modifier = Modifier.fillMaxWidth(),
                height = 184.dp,
                xLabels = xLabels(range),
                ySuffix = if (tab == "flows") "open" else "Mbps",
                downColor = chartColor,
                upColor = colors.upload,
            )
        }
    }
}

@Composable
private fun RangePicker(range: String, onRangeChange: (String) -> Unit) {
    val colors = LookoutTheme.colors
    var open by remember { mutableStateOf(false) }
    Box {
        Row(
            modifier = Modifier
                .height(48.dp)
                .clip(RoundedCornerShape(8.dp))
                .clickable(role = androidx.compose.ui.semantics.Role.Button) { open = true }
                .padding(horizontal = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(RangeOptions.firstOrNull { it.first == range }?.second ?: "24H", style = MaterialTheme.typography.labelLarge, color = colors.textSecondary)
            Icon(Icons.Outlined.ExpandMore, null, tint = colors.textTertiary, modifier = Modifier.size(17.dp))
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            RangeOptions.forEach { (key, label) ->
                DropdownMenuItem(
                    text = { Text(label) },
                    onClick = { open = false; onRangeChange(key) },
                )
            }
        }
    }
}

@Composable
private fun Legend(color: Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(12.dp).height(2.dp).background(color))
        Text("  " + text, style = MaterialTheme.typography.bodySmall, color = LookoutTheme.colors.textTertiary)
    }
}

private fun xLabels(range: String): List<String> = when (range) {
    "h1" -> listOf("60m", "45m", "30m", "15m", "Now")
    "w1" -> listOf("7d ago", "5d", "3d", "1d", "Now")
    "m1" -> listOf("30d ago", "22d", "15d", "7d", "Now")
    else -> listOf("24h ago", "18h", "12h", "6h", "Now")
}

@Composable
private fun QuickStats(state: LookoutState, wide: Boolean) {
    val colors = LookoutTheme.colors
    val wifi = state.devices.count { it.link?.type == "wifi" }
    val blocked = state.adblock?.blockedToday ?: 0
    val dns = state.dns?.today?.queries ?: 0
    val stats = listOf(
        Triple("Online", Fmt.count(state.devices.size), "devices"),
        Triple("Connections", Fmt.count(state.router?.conntrack?.count ?: 0), "tracked"),
        Triple("Wi-Fi", Fmt.count(wifi), "clients"),
        if (state.adblock?.on == true) Triple("Blocked", Fmt.count(blocked), "today") else Triple("DNS lookups", Fmt.count(dns), "today"),
    )
    Panel {
        if (wide) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                stats.forEachIndexed { i, (label, value, caption) ->
                    Column(Modifier.weight(1f)) {
                        Text(value, style = MaterialTheme.typography.headlineMedium, color = colors.text)
                        Text(label, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                        Text(caption, style = MaterialTheme.typography.labelSmall, color = colors.textTertiary)
                    }
                    if (i < stats.lastIndex) Box(Modifier.width(1.dp).height(38.dp).background(colors.line))
                }
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    stats.take(2).forEachIndexed { i, (label, value, caption) ->
                        Column(Modifier.weight(1f)) {
                            Text(value, style = MaterialTheme.typography.headlineMedium, color = colors.text)
                            Text(label, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            Text(caption, style = MaterialTheme.typography.labelSmall, color = colors.textTertiary)
                        }
                        if (i == 0) Box(Modifier.width(1.dp).height(38.dp).background(colors.line))
                    }
                }
                InsetDivider()
                Row(verticalAlignment = Alignment.CenterVertically) {
                    stats.drop(2).forEachIndexed { i, (label, value, caption) ->
                        Column(Modifier.weight(1f)) {
                            Text(value, style = MaterialTheme.typography.headlineMedium, color = colors.text)
                            Text(label, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            Text(caption, style = MaterialTheme.typography.labelSmall, color = colors.textTertiary)
                        }
                        if (i == 0) Box(Modifier.width(1.dp).height(38.dp).background(colors.line))
                    }
                }
            }
        }
    }
}

@Composable
private fun RadiosCard(state: LookoutState, modifier: Modifier, onOpen: (String) -> Unit) {
    val colors = LookoutTheme.colors
    Panel(modifier = modifier) {
        SectionHeader("Radios", action = {
            TextButton(onClick = { onOpen("wifi") }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                Text("Wi-Fi", style = MaterialTheme.typography.labelMedium, color = colors.blue)
            }
        })
        Spacer(Modifier.height(4.dp))
        if (state.radios.isEmpty()) {
            EmptyState(title = "No Wi-Fi radios", body = "This router reports wired devices only.", modifier = Modifier.padding(vertical = 10.dp))
        } else {
            state.radios.forEachIndexed { index, radio ->
                if (index > 0) InsetDivider(Modifier.padding(vertical = 8.dp))
                RadioRow(radio, state)
            }
        }
    }
}

@Composable
private fun RadioRow(radio: RadioInfo, state: LookoutState) {
    val colors = LookoutTheme.colors
    val bandDevices = state.devices.filter { it.link?.band == radio.band }
    val traffic = bandDevices.sumOf { (it.downBps ?: 0) + (it.upBps ?: 0) }
    val ssid = radio.bss.firstOrNull()?.ssid ?: "Wi-Fi"
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(Fmt.band(radio.band), style = MaterialTheme.typography.titleSmall, color = colors.text)
            Text(
                ssid + " · channel " + (radio.channel ?: "—") + (radio.widthMhz?.let { " · " + it + " MHz" } ?: ""),
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(
                Fmt.count(bandDevices.size) + if (bandDevices.size == 1) " device" else " devices",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
            )
            Text(Fmt.rate(traffic), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        }
    }
}

@Composable
private fun TopDevicesCard(state: LookoutState, modifier: Modifier, onOpen: (String) -> Unit, onOpenDevice: (String) -> Unit) {
    val colors = LookoutTheme.colors
    val top = state.devices.sortedByDescending { (it.downBps ?: 0) + (it.upBps ?: 0) }.take(5)
    Panel(modifier = modifier) {
        SectionHeader("Top devices", action = {
            TextButton(onClick = { onOpen("devices") }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                Text("All", style = MaterialTheme.typography.labelMedium, color = colors.blue)
            }
        })
        Spacer(Modifier.height(4.dp))
        if (top.isEmpty()) {
            EmptyState(title = "No devices yet", body = "Devices appear when they join the network.", modifier = Modifier.padding(vertical = 10.dp))
        } else {
            top.forEachIndexed { index, device ->
                if (index > 0) InsetDivider(Modifier.padding(start = 44.dp))
                DeviceRow(device, onClick = { onOpenDevice(device.mac) })
            }
        }
    }
}

@Composable
private fun DeviceRow(device: ClientDevice, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        dev.rohitm.lookout.ui.brand.DeviceAvatar(device, 34.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(device.label, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                (device.link?.band?.let { Fmt.band(it) } ?: device.link?.type?.replaceFirstChar { it.uppercase() } ?: "—") +
                    (device.signal?.let { " · " + it + " dBm" } ?: ""),
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                maxLines = 1,
            )
        }
        Text(Fmt.rate((device.downBps ?: 0) + (device.upBps ?: 0)), style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary)
    }
}

@Composable
private fun TopAppsCard(state: LookoutState, modifier: Modifier, onOpen: (String) -> Unit) {
    val colors = LookoutTheme.colors
    val apps = state.namedValues().take(6)
    Panel(modifier = modifier) {
        SectionHeader("Top apps", action = {
            TextButton(onClick = { onOpen("insights") }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                Text("Traffic", style = MaterialTheme.typography.labelMedium, color = colors.blue)
            }
        })
        Spacer(Modifier.height(8.dp))
        if (apps.isEmpty()) {
            EmptyState(
                title = "No app data",
                body = "Per-app data needs connection tracking on the router.",
                modifier = Modifier.padding(vertical = 8.dp),
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                apps.chunked(2).forEach { rowApps ->
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        rowApps.forEach { app ->
                            Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                                dev.rohitm.lookout.ui.brand.AppTile(app.name, 30.dp)
                                Spacer(Modifier.width(8.dp))
                                Column {
                                    Text(app.name, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(Fmt.bytes(app.value), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                                }
                            }
                        }
                        if (rowApps.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

@Composable
private fun RouterHealthCard(state: LookoutState, modifier: Modifier, onOpen: (String) -> Unit) {
    val colors = LookoutTheme.colors
    val router = state.router
    val memUsed = if (router?.memTotalBytes != null && router.memAvailBytes != null) {
        ((router.memTotalBytes - router.memAvailBytes).toDouble() / router.memTotalBytes * 100)
    } else null
    Panel(modifier = modifier) {
        SectionHeader("Router health", action = {
            TextButton(onClick = { onOpen("performance") }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                Text("Performance", style = MaterialTheme.typography.labelMedium, color = colors.blue)
            }
        })
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            Column(Modifier.weight(1f)) {
                StatBlock("Processor", Fmt.percent(router?.cpuPct), caption = router?.load1?.let { "load " + String.format(java.util.Locale.US, "%.2f", it) })
                Sparkline(
                    router?.cpuHist?.takeLast(30)?.map { it.toFloat() } ?: emptyList(),
                    Modifier.fillMaxWidth().height(28.dp),
                    colors.viz,
                    fill = false,
                    description = "Processor use history for the latest readings.",
                )
            }
            Column(Modifier.weight(1f)) {
                StatBlock("Memory", Fmt.percent(memUsed), caption = if (router?.memTotalBytes != null) Fmt.bytes(router.memTotalBytes - (router.memAvailBytes ?: 0)) + " used" else null)
                Sparkline(
                    router?.memHist?.takeLast(30)?.map { it.toFloat() } ?: emptyList(),
                    Modifier.fillMaxWidth().height(28.dp),
                    colors.cyan,
                    fill = false,
                    description = "Memory use history for the latest readings.",
                )
            }
            Column(Modifier.weight(0.8f)) {
                StatBlock("Temperature", router?.tempC?.let { String.format(java.util.Locale.US, "%.0f", it) } ?: "—", unit = if (router?.tempC != null) "°C" else null, caption = router?.soc)
            }
        }
        if (router?.storage?.isNotEmpty() == true) {
            Spacer(Modifier.height(12.dp))
            InsetDivider()
            Spacer(Modifier.height(10.dp))
            router.storage.firstOrNull()?.let { store ->
                val used = if (store.totalBytes != null && store.freeBytes != null) ((store.totalBytes - store.freeBytes).toDouble() / store.totalBytes).toFloat() else 0f
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Storage", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary, modifier = Modifier.weight(1f))
                    Text(
                        Fmt.bytes(store.freeBytes) + " free of " + Fmt.bytes(store.totalBytes),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                }
                Spacer(Modifier.height(6.dp))
                UsageBar(used, color = if (used > 0.9f) colors.red else colors.blue)
            }
        }
    }
}

@Composable
private fun DnsCard(state: LookoutState, modifier: Modifier, onOpen: (String) -> Unit) {
    val colors = LookoutTheme.colors
    val ad: AdblockInfo? = state.adblock
    val dns = state.dns
    Panel(modifier = modifier, onClick = { onOpen("settings") }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(if (ad != null) "Ad blocker" else "DNS", style = MaterialTheme.typography.titleMedium, color = colors.text)
            Spacer(Modifier.weight(1f))
            Icon(Icons.Outlined.ChevronRight, null, tint = colors.textTertiary, modifier = Modifier.size(18.dp))
        }
        Spacer(Modifier.height(8.dp))
        if (ad != null) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(Fmt.count(ad.blockedToday), style = MaterialTheme.typography.headlineLarge, color = colors.text)
                Text(" blocked today", style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, modifier = Modifier.padding(bottom = 3.dp))
            }
            Text(
                (ad.engine?.replaceFirstChar { it.uppercase() } ?: "Built-in list") + " · " + Fmt.count(ad.count) + " domains on the list",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
            val top = ad.top.take(3)
            if (top.isNotEmpty()) {
                Spacer(Modifier.height(10.dp))
                top.forEachIndexed { i, row ->
                    if (i > 0) InsetDivider()
                    val domain = row.getOrNull(0)?.asStringOrNull() ?: "—"
                    val count = row.getOrNull(1)?.asLongOrNull() ?: 0L
                    Row(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                        Text(domain, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text(Fmt.count(count), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    }
                }
            }
        } else {
            Row(verticalAlignment = Alignment.Bottom) {
                Text(Fmt.count(dns?.today?.queries), style = MaterialTheme.typography.headlineLarge, color = colors.text)
                Text(" lookups today", style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, modifier = Modifier.padding(bottom = 3.dp))
            }
            Text(
                if (dns?.today != null && dns.today.queries > 0) {
                    Fmt.percent(dns.today.cached.toDouble() / dns.today.queries * 100) + " answered from the cache"
                } else "DNS logging is not on.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
    }
}