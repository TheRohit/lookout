package dev.rohitm.lookout.feature.performance

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.WarningAmber
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Switch
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.emptyTablesToNull
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import dev.rohitm.lookout.ui.chart.TrafficChart
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.KeyValueRow
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.OutlineButton
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.StatBlock
import dev.rohitm.lookout.ui.components.UsageBar
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import java.util.Locale
import kotlin.math.roundToInt

private val PerfJson = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }

@Serializable
private data class PerfDoc(
    val v: Int = 1,
    val pending: Boolean = false,
    val disabled: Boolean = false,
    val t: Long = 0L,
    val every: Int? = null,
    val cores: Int? = null,
    @SerialName("cpu_pct") val cpuPct: Double? = null,
    @SerialName("cpu_cores") val cpuCores: List<Double> = emptyList(),
    @SerialName("cpu_split") val cpuSplit: PerfCpuSplit? = null,
    @SerialName("intr_s") val intrS: Double? = null,
    val load: List<Double> = emptyList(),
    @SerialName("temp_c") val tempC: Double? = null,
    val mem: PerfMem? = null,
    val groups: List<PerfGroup> = emptyList(),
    val hist: PerfHist? = null,
)

@Serializable
private data class PerfCpuSplit(
    val user: Double? = null,
    val sys: Double? = null,
    val irq: Double? = null,
    val idle: Double? = null,
)

@Serializable
private data class PerfMem(
    val total: Long = 0L,
    val avail: Long = 0L,
    val free: Long = 0L,
    val cache: Long = 0L,
    val files: Long = 0L,
    val services: Long = 0L,
    val core: Long = 0L,
    val buffers: Long = 0L,
    val cached: Long = 0L,
    val sreclaim: Long = 0L,
    val slab: Long = 0L,
    val sunreclaim: Long = 0L,
    @SerialName("swap_total") val swapTotal: Long = 0L,
    @SerialName("swap_free") val swapFree: Long = 0L,
)

@Serializable
private data class PerfGroup(
    val id: String = "",
    val svc: String? = null,
    @SerialName("cpu_pct") val cpuPct: Double? = null,
    @SerialName("mem_bytes") val memBytes: Long? = null,
    val n: Int? = null,
    val top: List<PerfProc> = emptyList(),
)

@Serializable
private data class PerfProc(
    val pid: Long = 0L,
    val name: String = "",
    @SerialName("cpu_pct") val cpuPct: Double? = null,
    @SerialName("mem_bytes") val memBytes: Long? = null,
)

@Serializable
private data class PerfHist(
    val h: PerfRing? = null,
    val d: PerfRing? = null,
)

@Serializable
private data class PerfRing(
    val sec: Int = 60,
    val t: List<Long> = emptyList(),
    val cpu: List<Int> = emptyList(),
    val mem: List<Long> = emptyList(),
    val g: JsonElement? = null,
)

@Composable
fun PerformanceScreen(repository: LookoutRepository) {
    val colors = LookoutTheme.colors
    val scope = rememberCoroutineScope()
    val dashboard by repository.dashboard.collectAsStateWithLifecycle()
    val monitoringOn = dashboard.state?.features?.performanceOn ?: true
    var doc by remember { mutableStateOf<PerfDoc?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var reload by remember { mutableStateOf(0) }
    var range by rememberSaveable { mutableStateOf("h") }
    var sort by rememberSaveable { mutableStateOf("cpu") }
    var openId by rememberSaveable { mutableStateOf("") }
    var readings by rememberSaveable { mutableStateOf("") }
    var peakIndex by rememberSaveable { mutableStateOf<Int?>(null) }
    var switching by remember { mutableStateOf(false) }

    fun setMonitoring(on: Boolean) {
        if (switching) return
        switching = true
        scope.launch {
            try {
                repository.apiAction("features", kotlinx.serialization.json.buildJsonObject {
                    put("set", kotlinx.serialization.json.buildJsonObject { put("performance", on) })
                })
                repository.refresh()
                reload++
            } catch (e: Exception) {
                error = repository.messageFor(e)
            } finally {
                switching = false
            }
        }
    }

    LaunchedEffect(reload, monitoringOn) {
        if (!monitoringOn) {
            loading = false
            error = null
            return@LaunchedEffect
        }
        loading = doc == null
        var pendingTries = 0
        while (isActive) {
            try {
                val parsed = PerfJson.decodeFromJsonElement(PerfDoc.serializer(), repository.apiGet("perf").emptyTablesToNull())
                doc = parsed
                error = null
                loading = false
                if (parsed.pending) {
                    pendingTries++
                    delay(if (pendingTries < 10) 4_000 else 10_000)
                } else if (parsed.disabled) {
                    delay(10_000)
                } else {
                    pendingTries = 0
                    delay(10_000)
                }
            } catch (e: Exception) {
                error = perfError(e, repository)
                loading = false
                delay(10_000)
            }
        }
    }

    val current = doc
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 800.dp
        LazyColumn(
            modifier = Modifier.align(Alignment.TopCenter).fillMaxHeight().widthIn(max = 1200.dp).fillMaxWidth(),
            contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item { PageHeader("Performance", perfSubtitle(current)) }

            if (!monitoringOn || current?.disabled == true) {
                item {
                    Panel {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text("Performance monitoring is off", style = MaterialTheme.typography.titleMedium, color = colors.text)
                                Text(
                                    "Background scans of the processor and memory by service are paused. Traffic tracking and the readings on Home keep working.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = colors.textSecondary,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                            Spacer(Modifier.width(10.dp))
                            Switch(
                                checked = false,
                                onCheckedChange = { setMonitoring(it) },
                                enabled = !switching,
                            )
                        }
                    }
                }
                return@LazyColumn
            }

            if (current == null) {
                if (loading) {
                    item { LoadingBlock(height = 220.dp) }
                } else {
                    item {
                        ErrorNotice(
                            error ?: "The router didn't send its performance numbers.",
                            onRetry = { reload++ },
                        )
                    }
                }
                return@LazyColumn
            }

            if (current.pending) {
                item {
                    Panel {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp, color = colors.blue)
                            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                                Text("Reading the processor and memory", style = MaterialTheme.typography.titleMedium, color = colors.text)
                                Text(
                                    "The first numbers arrive in a few seconds. This page asks again while it is open.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = colors.textSecondary,
                                )
                            }
                            OutlineButton("Try again", onClick = { reload++ })
                        }
                    }
                }
                return@LazyColumn
            }

            val readError = error
            if (readError != null) {
                item {
                    ErrorNotice(
                        readError + (if (current.t > 0) " Showing the reading from " + Fmt.time(current.t) + "." else ""),
                        onRetry = { reload++ },
                    )
                }
            }

            val mem = current.mem?.takeIf { it.total > 0 }
            val lowMem = mem?.takeIf { it.avail < maxOf(32L * 1024 * 1024, (it.total * 0.08).toLong()) }

            if (lowMem != null) {
                item {
                    val biggest = current.groups.filter { (it.memBytes ?: 0L) > 0 }.maxByOrNull { it.memBytes ?: 0L }
                    WarningNotice(
                        title = "Memory is nearly full: " + Fmt.bytes(lowMem.avail) + " left",
                        body = "The router may stop a program to free memory, which can drop Wi-Fi or the internet for a moment." +
                            (biggest?.let { " " + groupName(it) + " uses the most, " + Fmt.bytes(it.memBytes) + "." } ?: ""),
                    )
                }
            }

            val ring = if (range == "d") current.hist?.d else current.hist?.h

            if (wide) {
                item {
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                        ProcessorPanel(current, ring, range, { range = it }, readings, { readings = if (readings == it) "" else it }, peakIndex, Modifier.weight(1.65f))
                        MemoryPanel(mem, Modifier.weight(1f))
                    }
                }
            } else {
                item { ProcessorPanel(current, ring, range, { range = it }, readings, { readings = if (readings == it) "" else it }, peakIndex, Modifier.fillMaxWidth()) }
                item { MemoryPanel(mem, Modifier.fillMaxWidth()) }
            }

            if (ring != null && ring.t.size >= 2) {
                item {
                    PeaksPanel(ring, range, onPick = { peakIndex = it })
                }
            }

            item {
                ServicesPanel(
                    groups = current.groups,
                    totalMem = mem?.total ?: 0L,
                    sort = sort,
                    onSort = { sort = it },
                    openId = openId,
                    onToggle = { id -> openId = if (openId == id) "" else id },
                )
            }

            item {
                Text(
                    "Numbers from " + (if (current.t > 0) Fmt.ago(current.t) else "just now") +
                        (current.every?.let { " · the router updates them every " + it + "s" } ?: ""),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

private fun perfError(e: Exception, repository: LookoutRepository): String =
    when ((e as? ApiException)?.code) {
        "op" -> "This router's lookout doesn't report performance details. Update lookout on the router to see them."
        else -> repository.messageFor(e)
    }

private fun perfSubtitle(doc: PerfDoc?): String {
    if (doc == null) return "Processor, memory and services"
    val parts = listOfNotNull(
        doc.cores?.let { if (it == 1) "1 core" else "$it cores" },
        if (doc.t > 0) "updated " + Fmt.time(doc.t) else null,
    )
    return if (parts.isEmpty()) "Processor, memory and services" else parts.joinToString(" · ")
}

private fun groupName(group: PerfGroup): String = when (group.id) {
    "net" -> "Network traffic"
    "wifi" -> "Wi-Fi"
    "ads" -> "Ad blocker"
    "lookout" -> "lookout"
    "dns" -> "Addresses and names"
    "sys" -> "Router system"
    else -> {
        val raw = group.svc?.takeIf { it.isNotBlank() } ?: group.id.removePrefix("svc:")
        if (raw.isBlank()) "Service" else raw.replaceFirstChar { it.uppercase() }
    }
}

private fun groupNote(group: PerfGroup): String = when {
    group.id == "net" -> "Kernel work"
    group.n != null && group.n > 0 -> if (group.n == 1) "1 program" else "${group.n} programs"
    else -> "Share of the processor"
}

private fun ringLabels(ring: PerfRing): List<String> {
    if (ring.t.size < 2) return emptyList()
    val start = ring.t.first()
    val end = ring.t.last() + ring.sec
    return (0..4).map { i ->
        val ts = start + (end - start) * i / 4
        Fmt.time(ts)
    }
}

@Composable
private fun ProcessorPanel(
    doc: PerfDoc,
    ring: PerfRing?,
    range: String,
    onRange: (String) -> Unit,
    readings: String,
    onReadings: (String) -> Unit,
    peakIndex: Int?,
    modifier: Modifier,
) {
    val colors = LookoutTheme.colors
    val mem = doc.mem?.takeIf { it.total > 0 }
    val used = mem?.let { (it.total - it.avail).coerceAtLeast(0) }
    val memParts = used?.let { Fmt.bytesParts(it) }
    val peak = ring?.cpu?.takeIf { it.isNotEmpty() }?.maxOrNull()?.div(10.0)
    val peakNote = peak?.let {
        if (range == "h") "busiest minute " + Fmt.percent(it) else "busiest 5 minutes " + Fmt.percent(it)
    }
    val loadCaption = doc.cores?.let { if (it == 1) "1 core" else "$it cores" }

    Panel(modifier = modifier) {
        Text("Processor and memory", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(8.dp))
        SegmentedChips(
            options = listOf("h" to "Last hour", "d" to "Last 24 hours"),
            selected = range,
            onSelect = onRange,
            scrollable = true,
        )
        Spacer(Modifier.height(14.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                StatBlock(
                    label = "Processor",
                    value = doc.cpuPct?.roundToInt()?.toString() ?: "—",
                    unit = if (doc.cpuPct != null) "%" else null,
                    caption = loadCaption,
                )
            }
            Column(Modifier.weight(1f)) {
                StatBlock(
                    label = "Memory used",
                    value = memParts?.first ?: "—",
                    unit = memParts?.second,
                    caption = mem?.let { "of " + Fmt.bytes(it.total) + " · " + Fmt.bytes(it.avail) + " available" },
                )
            }
            if (doc.tempC != null) {
                Column(Modifier.weight(0.8f)) {
                    StatBlock(
                        label = "Temperature",
                        value = String.format(Locale.US, "%.0f", doc.tempC),
                        unit = "°C",
                        caption = "Processor",
                    )
                }
            }
        }
        if (doc.load.size >= 3) {
            Spacer(Modifier.height(10.dp))
            Text(
                "Load average " + doc.load.take(3).joinToString(", ") { String.format(Locale.US, "%.2f", it) } +
                    " over 1, 5 and 15 minutes",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        val hasCpuDetails = doc.cpuCores.isNotEmpty() || doc.cpuSplit != null || doc.intrS != null
        val hasMemDetails = doc.mem != null && (doc.mem!!.buffers > 0 || doc.mem!!.cached > 0 || doc.mem!!.slab > 0 || doc.mem!!.swapTotal > 0)
        if (hasCpuDetails || hasMemDetails) {
            Spacer(Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                if (hasCpuDetails) {
                    TextButton(onClick = { onReadings("cpu") }, contentPadding = PaddingValues(horizontal = 6.dp)) {
                        Text(
                            "Processor details",
                            style = MaterialTheme.typography.labelMedium,
                            color = if (readings == "cpu") colors.blue else colors.textSecondary,
                        )
                    }
                }
                if (hasMemDetails) {
                    TextButton(onClick = { onReadings("mem") }, contentPadding = PaddingValues(horizontal = 6.dp)) {
                        Text(
                            "Memory details",
                            style = MaterialTheme.typography.labelMedium,
                            color = if (readings == "mem") colors.blue else colors.textSecondary,
                        )
                    }
                }
            }
            when (readings) {
                "cpu" -> {
                    val rows = buildList {
                        doc.cpuCores.forEachIndexed { i, v -> add("Core ${i + 1}" to Fmt.percent(v)) }
                        doc.cpuSplit?.user?.let { add("Programs" to Fmt.percent(it)) }
                        doc.cpuSplit?.sys?.let { add("System" to Fmt.percent(it)) }
                        doc.cpuSplit?.irq?.let { add("Interrupts" to Fmt.percent(it)) }
                        doc.cpuSplit?.idle?.let { add("Idle" to Fmt.percent(it)) }
                        doc.intrS?.let { add("Interrupts per second" to String.format(Locale.US, "%,.0f", it)) }
                    }
                    rows.forEachIndexed { idx, (label, value) ->
                        KeyValueRow(label, value)
                        if (idx < rows.lastIndex) InsetDivider()
                    }
                }
                "mem" -> {
                    val m = doc.mem
                    if (m != null) {
                        val rows = buildList {
                            add("Available" to Fmt.bytes(m.avail))
                            add("Free" to Fmt.bytes(m.free))
                            if (m.buffers > 0) add("Buffers" to Fmt.bytes(m.buffers))
                            if (m.cached > 0) add("Cached" to Fmt.bytes(m.cached))
                            if (m.slab > 0) add("Kernel objects" to Fmt.bytes(m.slab))
                            if (m.sreclaim > 0) add("Reclaimable" to Fmt.bytes(m.sreclaim))
                            if (m.sunreclaim > 0) add("Non-reclaimable" to Fmt.bytes(m.sunreclaim))
                            if (m.swapTotal > 0) add("Swap used" to Fmt.bytes((m.swapTotal - m.swapFree).coerceAtLeast(0)))
                        }
                        rows.forEachIndexed { idx, (label, value) ->
                            KeyValueRow(label, value)
                            if (idx < rows.lastIndex) InsetDivider()
                        }
                    }
                }
            }
        }

        if (ring != null && ring.t.size >= 2 && ring.cpu.isNotEmpty()) {
            Spacer(Modifier.height(16.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Processor", style = MaterialTheme.typography.titleSmall, color = colors.text)
                Spacer(Modifier.weight(1f))
                Text(peakNote ?: "", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
            }
            Spacer(Modifier.height(6.dp))
            TrafficChart(
                down = ring.cpu.map { it / 10f },
                modifier = Modifier.fillMaxWidth(),
                height = 150.dp,
                xLabels = ringLabels(ring),
                ySuffix = "%",
                downColor = colors.viz,
                selectedIndex = peakIndex,
            )
            Spacer(Modifier.height(14.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Memory used", style = MaterialTheme.typography.titleSmall, color = colors.text)
                Spacer(Modifier.weight(1f))
                if (mem != null) {
                    Text("of " + Fmt.bytes(mem.total), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                }
            }
            Spacer(Modifier.height(6.dp))
            TrafficChart(
                down = ring.mem.map { it / 1024f },
                modifier = Modifier.fillMaxWidth(),
                height = 118.dp,
                xLabels = ringLabels(ring),
                ySuffix = "MB",
                downColor = colors.cyan,
            )
        } else {
            Spacer(Modifier.height(14.dp))
            Text(
                "The charts fill in as the router keeps readings. The first points arrive within a few minutes.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
    }
}

@Composable
private fun MemoryPanel(mem: PerfMem?, modifier: Modifier) {
    val colors = LookoutTheme.colors
    Panel(modifier = modifier) {
        Text("Where memory goes", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(10.dp))
        if (mem == null) {
            Text(
                "The router didn't send a memory reading.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(vertical = 8.dp),
            )
            return@Panel
        }
        val services = mem.services.coerceAtLeast(0)
        val files = mem.files.coerceAtLeast(0)
        val core = mem.core.coerceAtLeast(0)
        val cache = mem.cache.coerceAtLeast(0)
        val free = mem.free.coerceAtLeast(0)

        Row(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(50)).background(colors.soft)) {
            if (services > 0) Box(Modifier.weight(services.toFloat()).fillMaxHeight().background(colors.viz))
            if (files > 0) Box(Modifier.weight(files.toFloat()).fillMaxHeight().background(colors.cyan))
            if (core > 0) Box(Modifier.weight(core.toFloat()).fillMaxHeight().background(colors.textTertiary))
            if (cache > 0) Box(Modifier.weight(cache.toFloat()).fillMaxHeight().background(colors.lineStrong))
            if (free > 0) Box(Modifier.weight(free.toFloat()).fillMaxHeight().background(colors.line))
        }

        Spacer(Modifier.height(12.dp))
        MemRow(colors.viz, "Services", "The memory its programs hold", Fmt.bytes(services))
        InsetDivider(Modifier.padding(vertical = 8.dp))
        MemRow(colors.cyan, "Files in memory", "Temporary files, kept until a restart", Fmt.bytes(files))
        InsetDivider(Modifier.padding(vertical = 8.dp))
        MemRow(colors.textTertiary, "Core system", "The kernel, drivers and connection tracking", Fmt.bytes(core))
        InsetDivider(Modifier.padding(vertical = 8.dp))
        MemRow(
            colors.lineStrong,
            "Available",
            Fmt.bytes(free) + " free, and " + Fmt.bytes(cache) + " of recently read files the router hands back when needed",
            Fmt.bytes(mem.avail),
        )
        Spacer(Modifier.height(10.dp))
        Text("All of it: " + Fmt.bytes(mem.total), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
    }
}

@Composable
private fun MemRow(color: Color, label: String, detail: String, value: String) {
    val colors = LookoutTheme.colors
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Box(Modifier.padding(top = 4.dp).size(8.dp).clip(RoundedCornerShape(2.dp)).background(color))
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleSmall, color = colors.text)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        }
        Spacer(Modifier.width(8.dp))
        Text(value, style = MaterialTheme.typography.bodyMedium, color = colors.text)
    }
}

@Composable
private fun ServicesPanel(
    groups: List<PerfGroup>,
    totalMem: Long,
    sort: String,
    onSort: (String) -> Unit,
    openId: String,
    onToggle: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    val sorted = if (sort == "mem") {
        groups.sortedWith(
            compareByDescending<PerfGroup> { it.memBytes ?: -1L }
                .thenByDescending { it.cpuPct ?: 0.0 },
        )
    } else {
        groups.sortedWith(
            compareByDescending<PerfGroup> { it.cpuPct ?: 0.0 }
                .thenByDescending { it.memBytes ?: -1L },
        )
    }

    Panel {
        Text("Services", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Text("What each one uses now", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        Spacer(Modifier.height(10.dp))
        SegmentedChips(
            options = listOf("cpu" to "Processor", "mem" to "Memory"),
            selected = sort,
            onSelect = onSort,
        )
        Spacer(Modifier.height(8.dp))
        if (sorted.isEmpty()) {
            Text(
                "The router didn't send a service list.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(vertical = 8.dp),
            )
            return@Panel
        }
        sorted.forEachIndexed { index, group ->
            if (index > 0) InsetDivider()
            ServiceRow(
                group = group,
                totalMem = totalMem,
                sort = sort,
                open = openId == group.id,
                onToggle = { onToggle(group.id) },
            )
        }
    }
}

@Composable
private fun ServiceRow(
    group: PerfGroup,
    totalMem: Long,
    sort: String,
    open: Boolean,
    onToggle: () -> Unit,
) {
    val colors = LookoutTheme.colors
    val memBytes = group.memBytes
    val cpuPct = group.cpuPct
    val fraction = if (sort == "mem") {
        if (totalMem > 0 && memBytes != null) memBytes.toFloat() / totalMem else 0f
    } else {
        cpuPct?.let { (it / 100.0).toFloat() } ?: 0f
    }
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(onClick = onToggle)
            .padding(vertical = 9.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    groupName(group),
                    style = MaterialTheme.typography.titleSmall,
                    color = colors.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(groupNote(group), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
            }
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    Fmt.percent(group.cpuPct),
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.text,
                )
                Text(
                    group.memBytes?.let { Fmt.bytes(it) } ?: "—",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                )
            }
            Spacer(Modifier.width(6.dp))
            Icon(
                if (open) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                null,
                tint = colors.textTertiary,
                modifier = Modifier.size(17.dp),
            )
        }
        Spacer(Modifier.height(7.dp))
        UsageBar(fraction, height = 4.dp, color = colors.viz)
        if (open) {
            Spacer(Modifier.height(8.dp))
            Programs(group)
        }
    }
}

@Composable
private fun Programs(group: PerfGroup) {
    val colors = LookoutTheme.colors
    Column(Modifier.fillMaxWidth().padding(bottom = 2.dp)) {
        if (group.id == "net") {
            Text(
                "The router does this work itself as packets arrive, so it has no program here. Its memory is counted under Core system.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
            )
        } else if (group.top.isEmpty()) {
            Text(
                "No program was listed for this service.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        } else {
            group.top.forEach { proc ->
                Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        proc.name,
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(Fmt.percent(proc.cpuPct), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    Spacer(Modifier.width(14.dp))
                    Text(
                        proc.memBytes?.let { Fmt.bytes(it) } ?: "—",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                }
            }
            if (group.n != null && group.n > group.top.size) {
                Text(
                    group.n.toString() + " programs in all; the busiest " + group.top.size + " are listed.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }
        }
    }
}

private data class PerfPeak(val index: Int, val time: Long, val cpu: Double, val groupId: String, val groupValue: Double)

private fun ringPeaks(ring: PerfRing): List<PerfPeak> {
    val n = ring.cpu.size
    if (n < 2) return emptyList()
    val groups = (ring.g as? JsonObject)?.mapValues { (_, v) ->
        (v as? kotlinx.serialization.json.JsonArray)?.map { ((it as? JsonPrimitive)?.contentOrNull?.toDoubleOrNull() ?: 0.0) / 10.0 }.orEmpty()
    }.orEmpty()
    val sorted = ring.cpu.indices.sortedByDescending { ring.cpu[it] }
    val median = ring.cpu.sorted()[n / 2].toDouble()
    val picks = mutableListOf<Int>()
    for (i in sorted) {
        if (ring.cpu[i] < maxOf(100.0, median * 1.5 + 30.0)) break
        if (picks.all { kotlin.math.abs(it - i) > 3 }) picks.add(i)
        if (picks.size == 3) break
    }
    return picks.map { i ->
        val top = groups.entries.maxByOrNull { (_, arr) -> arr.getOrElse(i) { 0.0 } }
        PerfPeak(
            index = i,
            time = ring.t.getOrElse(i) { 0L },
            cpu = ring.cpu.getOrElse(i) { 0 } / 10.0,
            groupId = top?.key ?: "sys",
            groupValue = top?.value?.getOrElse(i) { 0.0 } ?: 0.0,
        )
    }
}

@Composable
private fun PeaksPanel(ring: PerfRing, range: String, onPick: (Int) -> Unit) {
    val colors = LookoutTheme.colors
    val peaks = remember(ring) { ringPeaks(ring) }
    val median = ring.cpu.sorted().getOrNull(ring.cpu.size / 2)?.div(10.0)
    Panel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Busiest moments", style = MaterialTheme.typography.titleMedium, color = colors.text)
            Spacer(Modifier.width(8.dp))
            Text(if (range == "h") "in the last hour" else "in the last 24 hours", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        }
        Spacer(Modifier.height(8.dp))
        if (peaks.isEmpty()) {
            Text(
                "No spikes: the processor stayed near " + (median?.let { Fmt.percent(it) } ?: "—") +
                    (if (range == "h") " in the last hour." else " in the last 24 hours."),
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        } else {
            peaks.forEachIndexed { idx, peak ->
                if (idx > 0) InsetDivider()
                Row(
                    modifier = Modifier.fillMaxWidth().clickable { onPick(peak.index) }.padding(vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(Fmt.time(peak.time), style = MaterialTheme.typography.bodyMedium, color = colors.text)
                        val group = roomGroupName(peak.groupId)
                        Text("$group · ${Fmt.percent(peak.groupValue)} of the processor", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    }
                    Text(Fmt.percent(peak.cpu), style = MaterialTheme.typography.titleMedium, color = colors.text)
                }
            }
        }
    }
}

private fun roomGroupName(id: String): String = when (id) {
    "net" -> "Network traffic"
    "wifi" -> "Wi-Fi"
    "ads" -> "Ad blocker"
    "lookout" -> "lookout"
    "dns" -> "Addresses and names"
    "sys" -> "Router system"
    else -> id.removePrefix("svc:").ifBlank { "Service" }.replaceFirstChar { it.uppercase() }
}

@Composable
private fun WarningNotice(title: String, body: String) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(colors.yellow.copy(alpha = 0.10f))
            .border(1.dp, colors.yellow.copy(alpha = 0.30f), RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(Icons.Outlined.WarningAmber, null, tint = colors.yellowText, modifier = Modifier.size(18.dp))
        Column(Modifier.weight(1f).padding(start = 8.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = colors.text)
            Text(body, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
        }
    }
}