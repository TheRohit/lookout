package dev.rohitm.lookout.feature.wifi

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.RadioInfo
import dev.rohitm.lookout.data.WifiHealth
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.chart.MiniBars
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.PrimaryButton
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.math.roundToInt

@Composable
fun WifiScreen(repository: LookoutRepository, dashboard: DashboardState) {
    val state = dashboard.state
    if (state == null) {
        Column(
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp),
        ) {
            Spacer(Modifier.height(18.dp))
            PageHeader("Wi-Fi", "Radios, channels and signal")
            Spacer(Modifier.height(16.dp))
            if (dashboard.error != null) {
                ErrorNotice(dashboard.error, onRetry = null)
            } else {
                LoadingBlock(height = 170.dp)
                Spacer(Modifier.height(14.dp))
                LoadingBlock(height = 220.dp)
            }
            Spacer(Modifier.height(24.dp))
        }
        return
    }

    var channelsReload by remember { mutableIntStateOf(0) }
    var coverageReload by remember { mutableIntStateOf(0) }
    val channels = rememberChannels(repository, channelsReload)
    val coverage = rememberCoverage(repository, coverageReload)
    val ownBssids = remember(state.radios) {
        state.radios.flatMap { radio -> radio.bss.mapNotNull { it.bssid?.lowercase() } }.toSet()
    }

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 720.dp
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item { PageHeader("Wi-Fi", wifiSubtitle(state)) }

            if (state.radios.isEmpty()) {
                item { NoRadiosCard(state) }
            } else {
                if (wide) {
                    item {
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            state.radios.forEach { radio ->
                                RadioCard(
                                    radio = radio,
                                    devices = state.devices,
                                    health = state.wifiHealth,
                                    modifier = Modifier.weight(1f),
                                )
                            }
                        }
                    }
                } else {
                    state.radios.forEach { radio ->
                        item {
                            RadioCard(
                                radio = radio,
                                devices = state.devices,
                                health = state.wifiHealth,
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }
                }

                item {
                    ChannelsPanel(
                        channels = channels,
                        state = state,
                        ownBssids = ownBssids,
                        onRetry = { channelsReload++ },
                    )
                }
                item { SignalPanel(state) }
                item {
                    CoveragePanel(
                        repository = repository,
                        state = state,
                        coverage = coverage,
                        onReload = { coverageReload++ },
                    )
                }
            }

            item {
                Text(
                    "Updated " + (if (dashboard.lastUpdated > 0) Fmt.ago(dashboard.lastUpdated / 1000) else "just now") +
                        (state.version?.let { " · lookout " + it } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = LookoutTheme.colors.textTertiary,
                )
            }
        }
    }
}

private fun wifiSubtitle(state: LookoutState): String {
    if (state.radios.isEmpty()) return "No radios on this router"
    val radios = state.radios.size
    val devices = state.devices.count { it.link?.type == "wifi" }
    return listOf(
        if (radios == 1) "1 radio" else "$radios radios",
        if (devices == 1) "1 device on Wi-Fi" else "$devices devices on Wi-Fi",
    ).joinToString(" · ")
}

/* ---------------------------------------------------------------- radios */

@Composable
private fun NoRadiosCard(state: LookoutState) {
    val caps = state.caps?.wifi
    Panel {
        EmptyState(
            title = if (caps?.ok == false) "Wi-Fi radios aren't available" else "This router has no Wi-Fi radios",
            body = if (caps?.ok == false) {
                "lookout can't read this router's radios. Cabled devices still appear under Topology, and any access points you add appear under Access points."
            } else {
                "Its devices connect by cable. A router with Wi-Fi lists its bands, channels and signal here."
            },
            icon = Icons.Outlined.Wifi,
        )
    }
}

@Composable
private fun RadioCard(
    radio: RadioInfo,
    devices: List<ClientDevice>,
    health: WifiHealth?,
    modifier: Modifier,
) {
    val colors = LookoutTheme.colors
    val onRadio = devices.filter { it.link?.type == "wifi" && it.link?.band == radio.band }
    val signals = onRadio.mapNotNull { it.signal }
    val average = if (signals.isEmpty()) null else signals.sum() / signals.size
    val rated = onRadio.filter { it.rateSrc != null }
    val traffic = rated.sumOf { it.downBps + it.upBps }
    val names = radio.bss.mapNotNull { it.ssid?.takeUnless(String::isBlank) }.distinct()
    val setWidth = radio.widthSetMhz
    val usedWidth = radio.widthMhz
    val narrowed = setWidth != null && usedWidth != null && setWidth > usedWidth
    val hist = health?.retryHist?.get(radio.band)
    val (trafficValue, trafficUnit) = if (rated.isEmpty()) "—" to "" else Fmt.rateParts(traffic)

    Panel(modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(Fmt.band(radio.band), style = MaterialTheme.typography.titleMedium, color = colors.text)
                Text(
                    names.joinToString(", ").ifBlank { "Wi-Fi" } + (radio.standard?.let { " · Wi-Fi " + it } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                if (onRadio.size == 1) "1 device" else onRadio.size.toString() + " devices",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
            )
        }
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            WifiStat("Channel", radio.channel?.toString() ?: "—", modifier = Modifier.weight(1f))
            WifiStat("Width", radio.widthMhz?.toString() ?: "—", unit = "MHz", modifier = Modifier.weight(1f))
            WifiStat("Power", radio.txpowerDbm?.let { trimNumber(it) } ?: "—", unit = "dBm", modifier = Modifier.weight(1f))
        }
        Spacer(Modifier.height(10.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            WifiStat("Devices", onRadio.size.toString(), modifier = Modifier.weight(1f))
            WifiStat("Avg signal", average?.let { Fmt.signal(it) } ?: "—", modifier = Modifier.weight(1f))
            WifiStat("Traffic now", trafficValue, unit = trafficUnit, modifier = Modifier.weight(1f))
        }
        if (narrowed) {
            Spacer(Modifier.height(10.dp))
            Text(
                if (radio.band == "5") {
                    "Set to " + radio.widthSetMhz + " MHz; the radio narrowed after radar and stays narrow until it restarts."
                } else {
                    "Set to " + radio.widthSetMhz + " MHz; neighbouring networks keep it at " + radio.widthMhz + " MHz."
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.yellowText,
            )
        }
        InsetDivider(Modifier.padding(top = 12.dp, bottom = 10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Packets resent", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            Spacer(Modifier.weight(1f))
            Text(
                when {
                    onRadio.isEmpty() -> "Nothing connected"
                    hist == null -> "Not measured here"
                    else -> {
                        val high = onRadio.count { (it.link?.retryPct ?: 0.0) >= 10 }
                        if (high == 0) "All under 10%" else if (high == 1) "1 device over 10%" else "$high devices over 10%"
                    }
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        if (hist != null && hist.size >= 7) {
            Spacer(Modifier.height(6.dp))
            MiniBars(
                values = hist.reversed().map { it.toFloat() },
                modifier = Modifier.fillMaxWidth().height(30.dp),
                color = colors.viz,
                description = "Devices by the share of their packets sent again.",
            )
            Spacer(Modifier.height(2.dp))
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                listOf("<5%", "5", "10", "15", "20", "25", "35+").forEach { label ->
                    Text(label, style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp), color = colors.textTertiary)
                }
            }
            Text(
                "Devices by the share of their packets sent again.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(top = 2.dp),
            )
        }
    }
}

@Composable
private fun WifiStat(label: String, value: String, unit: String? = null, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    Column(modifier) {
        Text(label, style = MaterialTheme.typography.labelSmall, color = colors.textTertiary, maxLines = 1)
        Row(verticalAlignment = Alignment.Bottom) {
            Text(value, style = MaterialTheme.typography.titleMedium, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (!unit.isNullOrBlank() && value != "—") {
                Text(
                    " " + unit,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary,
                    modifier = Modifier.padding(bottom = 2.dp),
                )
            }
        }
    }
}

private fun trimNumber(value: Double): String {
    val rounded = if (value == value.toLong().toDouble()) value.toLong().toString() else String.format(java.util.Locale.US, "%.1f", value)
    return rounded
}

/* ---------------------------------------------------------------- channels nearby */

@Composable
private fun ChannelsPanel(
    channels: RemoteDoc<ChannelsDoc>,
    state: LookoutState,
    ownBssids: Set<String>,
    onRetry: () -> Unit,
) {
    val colors = LookoutTheme.colors
    val doc = channels.data
    val radios = doc?.radios?.filter { it.channel != null }.orEmpty()
    var picked by remember { mutableStateOf<String?>(null) }
    val fallbackBand = state.radios.firstOrNull()?.band ?: "5"
    val band = picked?.takeIf { candidate -> radios.any { it.band == candidate } } ?: radios.firstOrNull()?.band ?: fallbackBand
    val radio = radios.firstOrNull { it.band == band }
    val bands = radios.map { it.band }.distinct()

    Panel {
        SectionHeader(
            "Channels",
            note = radio?.scannedAt?.let { "scanned " + Fmt.ago(it) },
        )
        when {
            doc == null && channels.loading -> InlineLoading("Reading the channels around this router…")
            doc == null && channels.error != null -> {
                Spacer(Modifier.height(6.dp))
                ErrorNotice(channels.error, onRetry = onRetry)
            }
            doc?.unsupported == true -> {
                Spacer(Modifier.height(6.dp))
                Text(
                    "This router's Wi-Fi driver doesn't report the networks around it, so there is nothing to compare its channel against.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.textSecondary,
                )
                Spacer(Modifier.height(4.dp))
                Text(
                    "Its own channels are on the radio cards above.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                )
            }
            doc?.error != null && radios.isEmpty() -> {
                Spacer(Modifier.height(6.dp))
                ErrorNotice("The router couldn't read the channels around it.", onRetry = onRetry)
            }
            doc?.pending == true || (doc != null && radios.isEmpty()) -> InlineLoading("Measuring the channels. This takes a few seconds.")
            radio == null -> {
                Text(
                    "No channel reading for this band right now.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.textSecondary,
                )
            }
            else -> {
                if (bands.size > 1) {
                    Spacer(Modifier.height(8.dp))
                    SegmentedChips(
                        options = bands.map { it to Fmt.band(it) },
                        selected = band,
                        onSelect = { picked = it },
                        scrollable = true,
                    )
                }
                Spacer(Modifier.height(12.dp))
                val neighbours = remember(radio, ownBssids) {
                    radio.nets
                        .filter { it.bssid.isEmpty() || it.bssid.lowercase() !in ownBssids }
                        .distinctBy { it.bssid.ifBlank { it.ssid ?: it.channel.toString() } }
                        .sortedByDescending { it.signalDbm ?: -100 }
                }
                val ownBlock = channelBlock(radio.band, radio.channel ?: 0, radio.width)
                val overlapping = neighbours.count { net ->
                    blocksOverlap(channelBlock(radio.band, net.channel, net.widthMhz, net.below), ownBlock)
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            if (radio.band != "2.4" && ownBlock.size > 1) {
                                "Channels " + channelSpan(ownBlock) + " at " + radio.width + " MHz"
                            } else {
                                "Channel " + (radio.channel ?: "—") + " at " + radio.width + " MHz"
                            },
                            style = MaterialTheme.typography.titleSmall,
                            color = colors.text,
                        )
                        Text(
                            "Primary " + (radio.channel ?: "—") + (radio.widthSetMhz?.takeIf { it != radio.widthMhz }?.let { " · set to $it MHz" } ?: ""),
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textTertiary,
                        )
                    }
                    Text(
                        when {
                            neighbours.isEmpty() -> "No other networks reported"
                            overlapping == 0 -> "No overlap"
                            overlapping == 1 -> "1 network overlaps"
                            else -> "$overlapping networks overlap"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = if (overlapping == 0) colors.textSecondary else colors.text,
                    )
                }
                Spacer(Modifier.height(10.dp))
                ChannelSpectrum(radio, neighbours)
                Spacer(Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    LegendSwatch(colors.viz)
                    Text("  Your channel", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    Spacer(Modifier.width(14.dp))
                    LegendSwatch(colors.textTertiary.copy(alpha = 0.35f))
                    Text("  Nearby networks", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    Spacer(Modifier.weight(1f))
                    Text("−70 dBm", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                }
                Spacer(Modifier.height(4.dp))
                Text(
                    "Signal at this router. The dashed line is −70 dBm: below it, video calls and large downloads start to break up.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                )

                Spacer(Modifier.height(12.dp))
                InsetDivider()
                Spacer(Modifier.height(8.dp))
                Text("Strongest nearby", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                if (neighbours.isEmpty()) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "None reported. A radio lists only what its last scan heard, and many radios scan only when they start.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                } else {
                    neighbours.take(6).forEachIndexed { index, net ->
                        if (index > 0) InsetDivider()
                        NeighbourRow(net, radio.band)
                    }
                    if (neighbours.size > 6) {
                        Spacer(Modifier.height(6.dp))
                        Text(
                            (neighbours.size - 6).toString() + " more nearby",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textTertiary,
                        )
                    }
                }
            }
        }
        if (channels.error != null && channels.data != null && radios.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text(
                channels.error + " Showing the last reading.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.yellowText,
            )
        }
    }
}

@Composable
private fun NeighbourRow(net: NeighborNet, band: String) {
    val colors = LookoutTheme.colors
    val block = channelBlock(band, net.channel, net.widthMhz, net.below)
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    net.ssid ?: "Hidden network",
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (net.ssid == null) colors.textTertiary else colors.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                if (net.generation != null) {
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "Wi-Fi " + net.generation,
                        style = MaterialTheme.typography.labelSmall,
                        color = colors.textTertiary,
                    )
                }
            }
            Text(
                (if (band == "2.4" || block.size <= 1) "Channel " + net.channel else "Channel " + channelSpan(block)) +
                    " · " + net.widthMhz + " MHz",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        Spacer(Modifier.width(10.dp))
        Text(
            net.signalDbm?.let { Fmt.signal(it) } ?: "—",
            style = MaterialTheme.typography.bodyMedium,
            color = colors.textSecondary,
        )
    }
}

@Composable
private fun LegendSwatch(color: Color) {
    Box(Modifier.size(9.dp).clip(RoundedCornerShape(2.dp)).background(color))
}

@Composable
private fun ChannelSpectrum(radio: ChannelRadio, neighbours: List<NeighborNet>, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val measurer = rememberTextMeasurer()
    val axis = remember(radio) { channelAxis(radio) }
    val baseLabel = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp, color = colors.textTertiary)
    val currentLabel = baseLabel.copy(color = colors.text, fontWeight = FontWeight.Medium)
    val gridLabel = MaterialTheme.typography.labelSmall.copy(fontSize = 9.sp, color = colors.textTertiary)
    val ownBlock = radio.block
    val primary = radio.channel

    Canvas(modifier.fillMaxWidth().height(190.dp).semantics { contentDescription = "Channel map for " + radio.band + " GHz. Current channel " + (radio.channel ?: "unknown") + "." }) {
        if (axis.isEmpty()) return@Canvas
        val left = 32.dp.toPx()
        val right = size.width - 4.dp.toPx()
        val top = 8.dp.toPx()
        val bottom = size.height - 22.dp.toPx()
        val plotWidth = right - left
        val plotHeight = bottom - top
        if (plotWidth <= 0f || plotHeight <= 0f) return@Canvas
        val cell = plotWidth / axis.size
        fun yFor(dbm: Int): Float = top + (1f - ((dbm + 90f) / 60f).coerceIn(0f, 1f)) * plotHeight

        drawRoundRect(
            color = colors.soft,
            topLeft = Offset(left, top),
            size = Size(plotWidth, plotHeight),
            cornerRadius = CornerRadius(6.dp.toPx()),
        )

        if (ownBlock.isNotEmpty()) {
            val firstIndex = axis.indexOf(ownBlock.first())
            val lastIndex = axis.indexOf(ownBlock.last())
            if (firstIndex >= 0 && lastIndex >= 0) {
                val x = left + cell * firstIndex + 1f
                val width = cell * (lastIndex - firstIndex + 1) - 2f
                drawRect(colors.viz.copy(alpha = 0.18f), topLeft = Offset(x, top), size = Size(width, plotHeight))
                drawRoundRect(
                    color = colors.viz,
                    topLeft = Offset(x, top),
                    size = Size(width.coerceAtLeast(2f), 3.dp.toPx()),
                    cornerRadius = CornerRadius(2.dp.toPx()),
                )
            }
        }

        neighbours.forEach { net ->
            val signal = net.signalDbm ?: return@forEach
            val block = channelBlock(radio.band, net.channel, net.widthMhz, net.below)
            val firstIndex = axis.indexOf(block.first())
            val lastIndex = axis.indexOf(block.last())
            if (firstIndex < 0 || lastIndex < firstIndex) return@forEach
            val x = left + cell * firstIndex + 2f
            val width = cell * (lastIndex - firstIndex + 1) - 4f
            if (width <= 0f) return@forEach
            val y = yFor(signal)
            drawRoundRect(
                color = colors.textTertiary.copy(alpha = 0.32f),
                topLeft = Offset(x, y),
                size = Size(width, bottom - y),
                cornerRadius = CornerRadius(3.dp.toPx()),
            )
        }

        listOf(-90, -70, -50, -30).forEach { level ->
            val y = yFor(level)
            val dashed = level == SignalGoodDbm
            drawLine(
                color = if (dashed) colors.yellow.copy(alpha = 0.55f) else colors.line,
                start = Offset(left, y),
                end = Offset(right, y),
                strokeWidth = 1.dp.toPx(),
                pathEffect = if (dashed) PathEffect.dashPathEffect(floatArrayOf(5f, 5f)) else null,
            )
            val layout = measurer.measure(level.toString(), gridLabel)
            drawText(layout, topLeft = Offset(left - 5.dp.toPx() - layout.size.width, y - layout.size.height / 2f))
        }

        var lastLabelEnd = -1000f
        axis.forEachIndexed { index, channel ->
            val center = left + cell * (index + 0.5f)
            val isCurrent = channel == primary
            val style = if (isCurrent) currentLabel else baseLabel
            val layout = measurer.measure(channel.toString(), style)
            val gap = if (radio.band == "2.4") 16.dp.toPx() else 26.dp.toPx()
            val fits = center - layout.size.width / 2f - lastLabelEnd >= gap
            if (fits || isCurrent) {
                val x = (center - layout.size.width / 2f).coerceAtLeast(left).coerceAtMost(right - layout.size.width)
                drawText(layout, topLeft = Offset(x, size.height - layout.size.height - 1.dp.toPx()))
                lastLabelEnd = center + layout.size.width / 2f
            }
        }
    }
}

/* ---------------------------------------------------------------- signal by device */

@Composable
private fun SignalPanel(state: LookoutState) {
    val colors = LookoutTheme.colors
    val wifi = state.devices
        .filter { it.link?.type == "wifi" }
        .sortedWith(compareBy<ClientDevice> { it.signal ?: 0 }.thenBy { it.label.lowercase() })
    Panel {
        SectionHeader("Signal by device", note = if (wifi.size > 1) "weakest first" else null)
        if (wifi.isEmpty()) {
            Spacer(Modifier.height(6.dp))
            Text(
                "No device is connected over Wi-Fi right now.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        } else {
            Spacer(Modifier.height(2.dp))
            wifi.forEachIndexed { index, device ->
                if (index > 0) InsetDivider(Modifier.padding(start = 42.dp))
                SignalRow(device)
            }
        }
    }
}

@Composable
private fun SignalRow(device: ClientDevice) {
    val colors = LookoutTheme.colors
    val signal = device.signal
    val quality = Fmt.signalText(signal)
    val weak = signal != null && signal < SignalGoodDbm
    val meta = buildList {
        add(Fmt.band(device.link?.band))
        device.link?.txRateBps?.takeIf { it > 0 }?.let { add(Fmt.rate(it) + " link") }
        device.link?.retryPct?.takeIf { it > 0 }?.let { add(trimNumber(it) + "% resent") }
        if (device.held == true) add("link unknown")
    }.joinToString(" · ")
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        DeviceAvatar(device, 32.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(
                device.label,
                style = MaterialTheme.typography.titleSmall,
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
        Column(horizontalAlignment = Alignment.End) {
            Text(
                signal?.let { Fmt.signal(it) } ?: "—",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.text,
            )
            Text(
                if (signal == null) "No reading" else quality,
                style = MaterialTheme.typography.labelSmall,
                color = when {
                    signal == null -> colors.textTertiary
                    signal < -80 -> colors.redText
                    weak -> colors.yellowText
                    else -> colors.textTertiary
                },
            )
        }
    }
}

/* ---------------------------------------------------------------- coverage by room */

private sealed interface MeasureAction {
    object Idle : MeasureAction
    data class Running(val room: String, val readings: Int) : MeasureAction
    data class Saved(val room: String, val signalDbm: Int, val band: String) : MeasureAction
    data class Failed(val message: String) : MeasureAction
}

@Composable
private fun CoveragePanel(
    repository: LookoutRepository,
    state: LookoutState,
    coverage: RemoteDoc<WifiDoc>,
    onReload: () -> Unit,
) {
    val colors = LookoutTheme.colors
    val scope = rememberCoroutineScope()
    val doc = coverage.data
    val station = doc?.station
    val canMeasure = station != null
    var adding by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var action by remember { mutableStateOf<MeasureAction>(MeasureAction.Idle) }
    val busy = action is MeasureAction.Running

    val phoneLabel = doc?.mac?.let { mac -> state.devices.firstOrNull { it.mac.equals(mac, true) }?.label }

    Panel {
        SectionHeader(
            "Coverage by room",
            note = if (!doc?.rooms.isNullOrEmpty()) {
                val count = doc?.rooms?.size ?: 0
                if (count == 1) "1 room" else "$count rooms"
            } else null,
        )

        when {
            doc == null && coverage.loading -> InlineLoading("Reading the saved rooms…")
            doc == null && coverage.error != null -> {
                Spacer(Modifier.height(6.dp))
                ErrorNotice(coverage.error, onRetry = onReload)
            }
            doc != null -> {
                Spacer(Modifier.height(8.dp))
                if (station != null) {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            station.signalDbm.toString(),
                            style = MaterialTheme.typography.headlineMedium,
                            color = colors.text,
                        )
                        Text(
                            " dBm now",
                            style = MaterialTheme.typography.bodyMedium,
                            color = colors.textSecondary,
                            modifier = Modifier.padding(bottom = 3.dp),
                        )
                        Spacer(Modifier.weight(1f))
                        Text(
                            listOfNotNull(
                                station.band?.let { Fmt.band(it) },
                                station.linkMbps?.let { trimNumber(it) + " Mbps link" },
                            ).joinToString(" · "),
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textTertiary,
                            textAlign = TextAlign.End,
                        )
                    }
                    Text(
                        "The router hears " + (phoneLabel ?: "this phone") + " at this level" +
                            (station.node?.let { node -> state.nodes.firstOrNull { it.id == node }?.name?.let { " through " + it } }
                                ?: "") + ".",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                } else {
                    Text(
                        if (doc.mac != null) {
                            (phoneLabel ?: "This phone") + " isn't on the router's Wi-Fi right now, so here is only what was measured before."
                        } else {
                            "The router can't tell which device is asking. Open lookout on a phone joined to its Wi-Fi to measure rooms."
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                }

                Spacer(Modifier.height(12.dp))
                if (doc.rooms.isEmpty()) {
                    EmptyState(
                        title = "No rooms measured",
                        body = if (canMeasure) {
                            "Walk to a room with this phone and measure it: the router takes ten one-second readings and keeps the median. Do it next to the router first for a baseline."
                        } else {
                            "Rooms are measured from a phone on the router's Wi-Fi. Join its Wi-Fi, open lookout here, then measure each room."
                        },
                        icon = Icons.Outlined.Wifi,
                        actionText = if (canMeasure && !adding) "Add a room" else null,
                        onAction = if (canMeasure && !adding) ({ adding = true }) else null,
                    )
                } else {
                    doc.rooms.forEachIndexed { index, room ->
                        if (index > 0) InsetDivider()
                        RoomRow(
                            room = room,
                            state = state,
                            measuring = (action as? MeasureAction.Running)?.room == room.name,
                            canMeasure = canMeasure && !busy,
                            onMeasure = {
                                action = MeasureAction.Running(room.name, 0)
                                scope.launch {
                                    action = runMeasurement(repository, room.name) { count ->
                                        action = MeasureAction.Running(room.name, count)
                                    }.also { outcome -> if (outcome is MeasureAction.Saved) onReload() }
                                }
                            },
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    if (canMeasure && !busy && !adding) {
                        TextButton(onClick = { adding = true }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                            Text("Add a room", style = MaterialTheme.typography.labelLarge, color = colors.blue)
                        }
                    }
                    Text(
                        "The mark on each bar is −70 dBm: above it, calls and streaming hold up.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                }

                if (adding) {
                    Spacer(Modifier.height(10.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(40.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(colors.soft)
                                .padding(horizontal = 12.dp),
                            contentAlignment = Alignment.CenterStart,
                        ) {
                            BasicTextField(
                                value = name,
                                onValueChange = { if (it.length <= 32) name = it },
                                singleLine = true,
                                textStyle = MaterialTheme.typography.bodyLarge.copy(color = colors.text),
                                cursorBrush = SolidColor(colors.blue),
                                modifier = Modifier.fillMaxWidth(),
                                decorationBox = { inner ->
                                    if (name.isBlank()) {
                                        Text("Room name", style = MaterialTheme.typography.bodyLarge, color = colors.textTertiary)
                                    }
                                    inner()
                                },
                            )
                        }
                        Spacer(Modifier.width(8.dp))
                        PrimaryButton(
                            text = "Measure",
                            enabled = name.isNotBlank() && canMeasure && !busy,
                            onClick = {
                                val room = name.trim()
                                if (room.isEmpty()) return@PrimaryButton
                                name = ""
                                adding = false
                                action = MeasureAction.Running(room, 0)
                                scope.launch {
                                    action = runMeasurement(repository, room) { count ->
                                        action = MeasureAction.Running(room, count)
                                    }.also { outcome -> if (outcome is MeasureAction.Saved) onReload() }
                                }
                            },
                        )
                        Spacer(Modifier.width(4.dp))
                        TextButton(onClick = { adding = false; name = "" }) {
                            Text("Cancel", style = MaterialTheme.typography.labelMedium, color = colors.textSecondary)
                        }
                    }
                }

                when (val current = action) {
                    is MeasureAction.Running -> {
                        Spacer(Modifier.height(10.dp))
                        LinearProgressIndicator(
                            progress = { current.readings / 10f },
                            modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(50)),
                            color = colors.blue,
                            trackColor = colors.soft,
                        )
                        Text(
                            "Measuring " + current.room + ": " + current.readings + " of 10 readings. Keep the phone where you'll use it and hold still.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                    }
                    is MeasureAction.Saved -> {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "Saved " + current.room + ": " + Fmt.signal(current.signalDbm) + " on " + Fmt.band(current.band) + ".",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.greenText,
                        )
                    }
                    is MeasureAction.Failed -> {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            current.message,
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.redText,
                        )
                    }
                    MeasureAction.Idle -> Unit
                }

                if (coverage.error != null) {
                    Spacer(Modifier.height(8.dp))
                    Text(
                        coverage.error + " Showing the last reading.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.yellowText,
                    )
                }
            }
        }
    }
}

@Composable
private fun RoomRow(
    room: CoverageRoom,
    state: LookoutState,
    measuring: Boolean,
    canMeasure: Boolean,
    onMeasure: () -> Unit,
) {
    val colors = LookoutTheme.colors
    val bands = WifiBands.filter { room.readings.containsKey(it) }
    val lastAt = room.readings.values.mapNotNull { it.at }.maxOrNull()
    Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(room.name, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    when {
                        measuring -> "Measuring now"
                        lastAt != null -> "Measured " + Fmt.ago(lastAt)
                        else -> "Not measured yet"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                )
            }
            if (canMeasure) {
                TextButton(onClick = onMeasure) {
                    Text("Measure", style = MaterialTheme.typography.labelMedium, color = colors.blue)
                }
            }
        }
        if (bands.isEmpty()) {
            Text("No reading saved", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        } else {
            bands.forEach { band ->
                val reading = room.readings.getValue(band)
                Row(
                    modifier = Modifier.fillMaxWidth().padding(top = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        Fmt.band(band),
                        style = MaterialTheme.typography.labelSmall,
                        color = colors.textTertiary,
                        modifier = Modifier.width(46.dp),
                    )
                    Box(Modifier.weight(1f)) { SignalScale(reading.signalDbm) }
                    Spacer(Modifier.width(10.dp))
                    Text(
                        Fmt.signal(reading.signalDbm),
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.text,
                    )
                    val measuredBy = reading.node?.let { id -> state.nodes.firstOrNull { it.id == id || it.apId == id }?.name }
                    if (measuredBy != null) {
                        Spacer(Modifier.width(6.dp))
                        Text(measuredBy, style = MaterialTheme.typography.labelSmall, color = colors.textTertiary, maxLines = 1)
                    }
                }
            }
            val best = bands.map { it to room.readings.getValue(it).signalDbm }.maxByOrNull { it.second }
            if (best != null) {
                val others = bands.filter { it != best.first }.mapNotNull { b -> room.readings[b]?.let { b to it.signalDbm } }
                val advice = when {
                    best.first == "6" -> "6 GHz is strongest here. Use it for devices near the router; 2.4 or 5 GHz reaches farther."
                    best.first == "5" && others.any { it.first == "2.4" && it.second >= best.second - 6 } ->
                        "5 GHz is strongest here, with 2.4 GHz nearly as good. Prefer 5 GHz unless range matters."
                    best.first == "5" && others.any { it.first == "2.4" } -> "5 GHz is strongest here."
                    best.first == "2.4" && others.isNotEmpty() -> "2.4 GHz reaches this room best; 5 or 6 GHz is weaker here."
                    best.second <= -70 -> "Weak signal here: the device may drop or slow down."
                    else -> null
                }
                if (advice != null) {
                    Text(
                        advice,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (best.second <= -70) colors.yellowText else colors.textTertiary,
                        modifier = Modifier.padding(top = 6.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun SignalScale(dbm: Int) {
    val colors = LookoutTheme.colors
    val fraction = ((dbm + 90f) / 60f).coerceIn(0f, 1f)
    val line = ((-70f + 90f) / 60f)
    val tint = when {
        dbm >= -70 -> colors.viz
        dbm >= -80 -> colors.yellow
        else -> colors.red
    }
    BoxWithConstraints(Modifier.fillMaxWidth().height(10.dp)) {
        Box(
            Modifier
                .align(Alignment.CenterStart)
                .fillMaxWidth()
                .height(4.dp)
                .clip(RoundedCornerShape(50))
                .background(colors.soft),
        )
        Box(
            Modifier
                .align(Alignment.CenterStart)
                .fillMaxWidth(fraction)
                .height(4.dp)
                .clip(RoundedCornerShape(50))
                .background(tint),
        )
        Box(
            Modifier
                .offset(x = maxWidth * line)
                .width(1.dp)
                .height(10.dp)
                .background(colors.lineStrong),
        )
    }
}

@Composable
private fun InlineLoading(text: String) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = colors.textSecondary)
        Spacer(Modifier.width(10.dp))
        Text(text, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary)
    }
}

private suspend fun runMeasurement(
    repository: LookoutRepository,
    room: String,
    onProgress: (Int) -> Unit,
): MeasureAction {
    val readings = mutableListOf<Int>()
    val links = mutableListOf<Double>()
    var band: String? = null
    var mac: String? = null
    var node: String? = null
    var sawStation = false
    var firstPackets: Long? = null
    var firstRetries: Long? = null
    var lastPackets: Long? = null
    var lastRetries: Long? = null
    try {
        repeat(10) { index ->
            val doc = parseWifi(repository.apiGet("wifi"))
            mac = doc.mac ?: mac
            val station = doc.station
            if (station != null) {
                sawStation = true
                readings += station.signalDbm
                station.linkMbps?.let { links += it }
                band = station.band ?: band
                node = station.node ?: node
                if (index == 0) {
                    firstPackets = station.txPackets
                    firstRetries = station.txRetries
                }
                station.txPackets?.let { lastPackets = it }
                station.txRetries?.let { lastRetries = it }
            }
            onProgress(index + 1)
            if (index < 9) delay(1_000)
        }
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        return MeasureAction.Failed(repository.messageFor(e))
    }

    val medianSignal = median(readings)
    if (medianSignal == null || readings.size < 5) {
        return MeasureAction.Failed(
            if (!sawStation && mac == null) {
                "The router can't tell which device is asking. Open lookout on a phone joined to the router's Wi-Fi."
            } else {
                "The router didn't hear this phone on Wi-Fi. Stand where you'll use it and try again."
            },
        )
    }
    val bandValue = band ?: return MeasureAction.Failed("The router didn't say which band this phone is on. Try again.")
    val packets = if (firstPackets != null && lastPackets != null) lastPackets!! - firstPackets!! else 0L
    val retries = if (firstRetries != null && lastRetries != null) lastRetries!! - firstRetries!! else 0L
    val retryPct = if (packets > 20) (retries.toDouble() / packets * 100).coerceIn(0.0, 100.0) else null
    val link = if (links.isEmpty()) null else links.sorted()[links.size / 2]

    return try {
        repository.apiAction(
            "wifi_save",
            buildJsonObject {
                put("room", room)
                put("band", bandValue)
                put("sig", medianSignal)
                if (link != null) put("link", link)
                if (retryPct != null) put("rt", (retryPct * 10).roundToInt() / 10.0)
                if (mac != null) put("dev", mac)
                if (node != null) put("node", node)
            },
        )
        MeasureAction.Saved(room, medianSignal, bandValue)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        MeasureAction.Failed(repository.messageFor(e))
    }
}
