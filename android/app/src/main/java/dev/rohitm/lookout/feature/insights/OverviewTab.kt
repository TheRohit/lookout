package dev.rohitm.lookout.feature.insights

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Insights
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.KeyValueRow
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.StatBlock
import dev.rohitm.lookout.ui.components.StatusDot
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import dev.rohitm.lookout.util.Share
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.longOrNull
import java.util.Locale

private fun outageKey(element: JsonElement): String? {
    val arr = element as? JsonArray ?: return null
    val start = (arr.getOrNull(0) as? JsonPrimitive)?.longOrNull ?: return null
    val kind = (arr.getOrNull(2) as? JsonPrimitive)?.contentOrNull ?: return null
    return "$start|$kind"
}

@Composable
internal fun OverviewTab(
    repository: LookoutRepository,
    refreshTick: Int,
    onLoadingChange: (Boolean) -> Unit,
    wide: Boolean,
) {
    val context = LocalContext.current
    var doc by remember { mutableStateOf<InsightsDoc?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var softError by remember { mutableStateOf<String?>(null) }
    var rangeNotice by remember { mutableStateOf<String?>(null) }
    var notYet by remember { mutableStateOf(false) }
    var retryTick by remember { mutableIntStateOf(0) }
    var rangeDays by rememberSaveable { mutableStateOf(30) }
    var rawRoot by remember { mutableStateOf<JsonObject?>(null) }
    var localDays by remember { mutableStateOf(0) }
    var archiveAvailable by remember { mutableStateOf(false) }

    LaunchedEffect(loading) { onLoadingChange(loading) }
    LaunchedEffect(refreshTick, retryTick, rangeDays) {
        loading = true
        try {
            val baseRoot = repository.apiGet("ins")
            val baseDoc = parseInsights(baseRoot)
            localDays = baseDoc.localDays
            archiveAvailable = baseDoc.archive
            val combinedDays = LinkedHashMap<String, JsonElement>()
            (baseRoot["days"] as? JsonObject)?.forEach { (k, v) -> combinedDays[k] = v }
            val outs = mutableListOf<JsonElement>()
            val seenOut = mutableSetOf<String>()
            (baseRoot["out"] as? JsonArray)?.forEach { el -> outageKey(el)?.let { if (seenOut.add(it)) outs.add(el) } ?: outs.add(el) }
            var note: String? = null
            val startDate = dateKeyDaysAgo((rangeDays - 1).coerceAtLeast(0))
            if (rangeDays > 35) {
                var gotOlder = false
                if (baseDoc.archive) {
                    var next: String? = startDate
                    var pages = 0
                    while (next != null && pages++ < 16) {
                        val from = next
                        val page = runCatching { repository.apiGet("ins_archive", mapOf("from" to from)) }.getOrNull() ?: break
                        val pageDays = page["days"] as? JsonObject
                        pageDays?.forEach { (k, v) -> if (k >= startDate) combinedDays[k] = v }
                        if (pageDays?.isNotEmpty() == true) gotOlder = true
                        (page["out"] as? JsonArray)?.forEach { el ->
                            outageKey(el)?.let { if (seenOut.add(it)) outs.add(el) } ?: outs.add(el)
                        }
                        next = (page["next"] as? JsonPrimitive)?.contentOrNull
                    }
                }
                if (!gotOlder) {
                    // Older days can come from cloud history when a database destination is set up.
                    val cloud = runCatching {
                        val hello = repository.apiGet("history_hello")
                        val n = (hello["n"] as? JsonPrimitive)?.contentOrNull?.toIntOrNull() ?: 0
                        if (n <= 0) null else {
                            var reply = repository.apiGet("history", mapOf("from" to startDate))
                            var queued = (reply["queued"] as? JsonPrimitive)?.contentOrNull
                            var tries = 0
                            while (!queued.isNullOrBlank() && tries++ < 30) {
                                delay(400)
                                val res = runCatching { repository.apiGet("result", mapOf("id" to queued)) }.getOrNull() ?: continue
                                if ((res["queued"] as? JsonPrimitive)?.contentOrNull.isNullOrBlank()) { reply = res; queued = null }
                            }
                            if ((reply["days"] as? JsonObject)?.isNotEmpty() == true) reply else null
                        }
                    }.getOrNull()
                    if (cloud != null) {
                        (cloud["days"] as? JsonObject)?.forEach { (k, v) -> if (k >= startDate) combinedDays[k] = v }
                        (cloud["out"] as? JsonArray)?.forEach { el ->
                            outageKey(el)?.let { if (seenOut.add(it)) outs.add(el) } ?: outs.add(el)
                        }
                        gotOlder = true
                    }
                }
                if (!gotOlder) note = "Older days aren't available yet. Keep more days on a USB drive or set up cloud sync on the router."
            }
            val keepStart = dateKeyDaysAgo((rangeDays - 1).coerceAtLeast(0))
            combinedDays.keys.removeAll { it < keepStart }
            val mergedRoot = JsonObject(
                baseRoot.toMutableMap().also {
                    it["days"] = JsonObject(combinedDays)
                    it["out"] = JsonArray(outs)
                },
            )
            var parsed = parseInsights(mergedRoot)
            if (rangeDays > 35) {
                val startEpoch = runCatching {
                    java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(startDate)?.time?.div(1000)
                }.getOrNull()
                parsed = parsed.copy(
                    days = parsed.days.filter { it.date >= startDate },
                    outages = if (startEpoch != null) parsed.outages.filter { it.start >= startEpoch } else parsed.outages,
                )
            } else {
                val keep = dateKeyDaysAgo(rangeDays - 1)
                parsed = parsed.copy(
                    days = parsed.days.filter { it.date >= keep },
                    outages = parsed.outages.filter { o ->
                        val day = java.text.SimpleDateFormat("yyyy-MM-dd", Locale.US).format(java.util.Date(o.start * 1000))
                        day >= keep
                    },
                )
            }
            rawRoot = mergedRoot
            doc = parsed
            notYet = parsed.days.isEmpty()
            error = null
            softError = null
            rangeNotice = note
        } catch (e: ApiException) {
            if (e.code == "no insights yet" || e.status == 404) {
                if (doc == null) {
                    notYet = true
                    error = null
                }
            } else {
                val message = repository.messageFor(e)
                if (doc == null) error = message else softError = message
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val message = repository.messageFor(e)
            if (doc == null) error = message else softError = message
        } finally {
            loading = false
        }
    }

    val currentDoc = doc
    val days = currentDoc?.days?.takeLast(rangeDays).orEmpty()
    val nowSeconds = System.currentTimeMillis() / 1000
    val rangeLabel = when (rangeDays) {
        7 -> "7 days"
        30 -> "30 days"
        90 -> "3 months"
        365 -> "12 months"
        else -> "$rangeDays days"
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                SegmentedChips(
                    options = listOf("7" to "7 days", "30" to "30 days", "90" to "3 months", "365" to "12 months"),
                    selected = rangeDays.toString(),
                    onSelect = { rangeDays = it.toIntOrNull() ?: 30 },
                    modifier = Modifier.fillMaxWidth(),
                    scrollable = true,
                )
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        "Last $rangeLabel" + (if (localDays > 0) " · kept $(localDays) days on the router" + (if (archiveAvailable) "" else "") else ""),
                        style = MaterialTheme.typography.bodySmall,
                        color = LookoutTheme.colors.textTertiary,
                        modifier = Modifier.weight(1f),
                    )
                    val root = rawRoot
                    TextButton(
                        onClick = {
                            if (root != null) {
                                Share.shareBytes(
                                    context,
                                    "lookout-insights-$rangeLabel.json".replace(' ', '-'),
                                    "application/json",
                                    root.toString().toByteArray(),
                                    "Share insights data",
                                )
                            }
                        },
                        enabled = root != null && currentDoc != null,
                    ) {
                        Text("Download raw data", style = MaterialTheme.typography.labelMedium, color = LookoutTheme.colors.blue)
                    }
                }
                if (rangeNotice != null) {
                    Text(rangeNotice!!, style = MaterialTheme.typography.bodySmall, color = LookoutTheme.colors.yellowText)
                }
            }
        }
        if (loading && currentDoc == null) {
            item { LoadingBlock(height = 220.dp) }
            item { LoadingBlock(height = 240.dp) }
            item { LoadingBlock(height = 150.dp) }
        } else if (error != null && currentDoc == null) {
            item { ErrorNotice(error!!, onRetry = { retryTick++ }) }
            item {
                Panel(Modifier.fillMaxWidth()) {
                    EmptyState(
                        title = "Nothing to show yet",
                        body = "Insights appear here once the router has recorded a day of ping, traffic and outages.",
                        icon = Icons.Outlined.Insights,
                    )
                }
            }
        } else if (notYet || currentDoc == null || days.isEmpty()) {
            item {
                Panel(Modifier.fillMaxWidth()) {
                    EmptyState(
                        title = "No insights yet",
                        body = "Insights start filling in within a few minutes: ping, outages, and daily data. Check back later for the first full picture.",
                        icon = Icons.Outlined.Insights,
                        actionText = "Check again",
                        onAction = { retryTick++ },
                    )
                }
            }
        } else {
            if (softError != null) {
                item { ErrorNotice(softError!!, onRetry = { retryTick++ }) }
            }
            item { TrafficPanel(days, Modifier.fillMaxWidth()) }
            if (wide) {
                item {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        InternetHealthPanel(days, Modifier.weight(1f))
                        OutagesPanel(currentDoc, nowSeconds, Modifier.weight(1f))
                    }
                }
            } else {
                item { InternetHealthPanel(days, Modifier.fillMaxWidth()) }
                item { OutagesPanel(currentDoc, nowSeconds, Modifier.fillMaxWidth()) }
            }
            item { BestWorstPanel(days, wide, Modifier.fillMaxWidth()) }
            item {
                Text(
                    "Recording since ${dayKeyDateLabel(days.first().date)}",
                    style = MaterialTheme.typography.bodySmall,
                    color = LookoutTheme.colors.textTertiary,
                )
            }
        }
    }
}

@Composable
private fun TrafficPanel(days: List<InsDay>, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val totalRx = days.sumOf { it.rx }
    val totalTx = days.sumOf { it.tx }
    val total = totalRx + totalTx
    val downParts = Fmt.bytesParts(totalRx)
    val upParts = Fmt.bytesParts(totalTx)
    Panel(modifier) {
        SectionHeader("Data used", note = "per day")
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            StatBlock(
                label = "Downloaded",
                value = downParts.first,
                unit = downParts.second.takeIf { it.isNotBlank() },
                modifier = Modifier.weight(1f),
            )
            StatBlock(
                label = "Uploaded",
                value = upParts.first,
                unit = upParts.second.takeIf { it.isNotBlank() },
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(8.dp))
        Text(
            buildString {
                append(Fmt.bytes(total))
                append(" in ")
                append(days.size)
                append(if (days.size == 1) " recorded day" else " recorded days")
                if (days.isNotEmpty()) {
                    append(" · ")
                    append(Fmt.bytes(total / days.size))
                    append(" a day")
                }
            },
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        Spacer(Modifier.height(14.dp))
        DailyTrafficBars(days)
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            LegendItem(colors.viz, "Download")
            Spacer(Modifier.width(16.dp))
            LegendItem(colors.upload, "Upload")
        }
    }
}

@Composable
private fun LegendItem(color: Color, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.width(12.dp).height(2.dp).background(color))
        Text(
            "  $text",
            style = MaterialTheme.typography.bodySmall,
            color = LookoutTheme.colors.textTertiary,
        )
    }
}

@Composable
private fun DailyTrafficBars(days: List<InsDay>) {
    val colors = LookoutTheme.colors
    val description = if (days.isEmpty()) {
        "Daily traffic chart with no recorded days."
    } else {
        "Daily download and upload traffic for ${days.size} recorded ${if (days.size == 1) "day" else "days"}."
    }
    Column(Modifier.fillMaxWidth()) {
        Canvas(
            Modifier
                .fillMaxWidth()
                .height(132.dp)
                .semantics { contentDescription = description },
        ) {
            val maxValue = days.maxOfOrNull { maxOf(it.rx, it.tx) }?.toDouble() ?: 0.0
            val chartHeight = size.height - 2.dp.toPx()
            val baselineY = size.height - 1.dp.toPx()
            drawLine(
                colors.lineStrong,
                Offset(0f, baselineY),
                Offset(size.width, baselineY),
                strokeWidth = 1.dp.toPx(),
            )
            if (days.isEmpty() || maxValue <= 0.0) return@Canvas
            val slot = size.width / days.size
            val gap = 2.dp.toPx()
            val barWidth = (slot * 0.30f).coerceIn(1.5.dp.toPx(), 14.dp.toPx())
            val pairWidth = barWidth * 2f + gap
            val corner = CornerRadius(2.dp.toPx())
            days.forEachIndexed { index, day ->
                val centerX = slot * index + slot / 2f
                val left = centerX - pairWidth / 2f
                if (day.totalTraffic <= 0L) {
                    drawLine(
                        colors.line,
                        Offset(left, baselineY),
                        Offset(left + pairWidth, baselineY),
                        strokeWidth = 2.dp.toPx(),
                    )
                } else {
                    if (day.rx > 0L) {
                        val heightPx = maxOf(2.dp.toPx(), (day.rx.toDouble() / maxValue).toFloat() * chartHeight)
                        drawRoundRect(
                            color = colors.viz,
                            topLeft = Offset(left, baselineY - heightPx),
                            size = Size(barWidth, heightPx),
                            cornerRadius = corner,
                        )
                    }
                    if (day.tx > 0L) {
                        val heightPx = maxOf(2.dp.toPx(), (day.tx.toDouble() / maxValue).toFloat() * chartHeight)
                        drawRoundRect(
                            color = colors.upload,
                            topLeft = Offset(left + barWidth + gap, baselineY - heightPx),
                            size = Size(barWidth, heightPx),
                            cornerRadius = corner,
                        )
                    }
                }
            }
        }
        Spacer(Modifier.height(6.dp))
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                Fmt.dayShort(days.first().date),
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.weight(1f),
                maxLines = 1,
            )
            if (days.size > 2) {
                Text(
                    Fmt.dayShort(days[days.size / 2].date),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.weight(1f),
                    textAlign = TextAlign.Center,
                    maxLines = 1,
                )
            } else {
                Spacer(Modifier.weight(1f))
            }
            Text(
                Fmt.dayShort(days.last().date),
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.weight(1f),
                textAlign = TextAlign.End,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun InternetHealthPanel(days: List<InsDay>, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val hourly: List<Double?> = List(24) { hour ->
        val count = days.sumOf { it.pingCount.getOrElse(hour) { 0L } }
        if (count > 0) {
            days.sumOf { it.pingSum.getOrElse(hour) { 0.0 } } / count.toDouble()
        } else {
            null
        }
    }
    val pingCount = days.sumOf { it.pingCount.sum() }
    val lossCount = days.sumOf { it.lossCount.sum() }
    val attempts = pingCount + lossCount
    val avgPing = if (pingCount > 0) days.sumOf { it.pingSum.sum() } / pingCount.toDouble() else null
    val lossPercent = if (attempts > 0) lossCount.toDouble() / attempts.toDouble() * 100.0 else null
    val gatewayCount = days.sumOf { it.gatewayCount.sum() }
    val gatewayAvg = if (gatewayCount > 0) days.sumOf { it.gatewaySum.sum() } / gatewayCount.toDouble() else null
    val slowest = hourly.mapIndexedNotNull { hour, value -> value?.let { hour to it } }.maxByOrNull { it.second }

    Panel(modifier) {
        SectionHeader("Internet health", note = "ping by hour")
        Spacer(Modifier.height(12.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
            StatBlock(
                label = "Average ping",
                value = formatMs(avgPing),
                unit = if (avgPing != null) "ms" else null,
                caption = if (pingCount > 0) "${formatCount(pingCount)} answered pings" else "No pings answered yet",
                modifier = Modifier.weight(1f),
            )
            StatBlock(
                label = "Packet loss",
                value = if (lossPercent != null) Fmt.percent(lossPercent, 2) else "—",
                caption = if (attempts > 0) "${formatCount(lossCount)} lost" else "No pings yet",
                modifier = Modifier.weight(1f),
            )
        }
        Spacer(Modifier.height(6.dp))
        KeyValueRow(
            label = "Provider gateway",
            value = if (gatewayAvg != null) "${formatMs(gatewayAvg)} ms" else "—",
        )
        KeyValueRow(
            label = "Slowest hour",
            value = slowest?.let { "${hourLabel(it.first)} · ${formatMs(it.second)} ms" } ?: "—",
        )
        if (hourly.any { it != null }) {
            Spacer(Modifier.height(10.dp))
            HourPingBars(hourly)
            Spacer(Modifier.height(6.dp))
            Text(
                "Darker bars are 8 to 11 pm.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        } else {
            Spacer(Modifier.height(6.dp))
            Text(
                "No ping measurements in this period.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
            )
        }
    }
}

@Composable
private fun HourPingBars(values: List<Double?>) {
    val colors = LookoutTheme.colors
    val slowest = values.withIndex().filter { it.value != null }.maxByOrNull { it.value ?: 0.0 }
    val description = if (slowest == null) {
        "Ping by hour chart with no measurements."
    } else {
        "Ping by hour chart. Slowest hour ${hourLabel(slowest.index)} at ${formatMs(slowest.value ?: 0.0)} ms."
    }
    Column(Modifier.fillMaxWidth()) {
        Canvas(
            Modifier
                .fillMaxWidth()
                .height(108.dp)
                .semantics { contentDescription = description },
        ) {
            val maxRaw = values.filterNotNull().maxOrNull() ?: 0.0
            val maxValue = Fmt.niceMax(maxRaw * 1.08)
            val chartHeight = size.height - 2.dp.toPx()
            val baselineY = size.height - 1.dp.toPx()
            drawLine(
                colors.lineStrong,
                Offset(0f, baselineY),
                Offset(size.width, baselineY),
                strokeWidth = 1.dp.toPx(),
            )
            if (values.isEmpty() || maxRaw <= 0.0) return@Canvas
            val slot = size.width / values.size
            val barWidth = (slot * 0.62f).coerceIn(2.dp.toPx(), 22.dp.toPx())
            values.forEachIndexed { hour, value ->
                val left = slot * hour + (slot - barWidth) / 2f
                if (value == null) {
                    drawLine(
                        colors.line,
                        Offset(left, baselineY),
                        Offset(left + barWidth, baselineY),
                        strokeWidth = 2.dp.toPx(),
                    )
                } else {
                    val heightPx = maxOf(2.dp.toPx(), (value / maxValue).toFloat() * chartHeight)
                    val color = if (hour in 20..22) colors.viz else colors.viz.copy(alpha = 0.45f)
                    drawRoundRect(
                        color = color,
                        topLeft = Offset(left, baselineY - heightPx),
                        size = Size(barWidth, heightPx),
                        cornerRadius = CornerRadius(2.dp.toPx()),
                    )
                }
            }
        }
        Spacer(Modifier.height(4.dp))
        Row(Modifier.fillMaxWidth()) {
            listOf("12a", "6a", "12p", "6p", "11p").forEachIndexed { index, label ->
                Text(
                    label,
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.weight(1f),
                    textAlign = when (index) {
                        0 -> TextAlign.Start
                        4 -> TextAlign.End
                        else -> TextAlign.Center
                    },
                    maxLines = 1,
                )
            }
        }
    }
}

private fun hourLabel(hour: Int): String = when {
    hour == 0 -> "12 am"
    hour < 12 -> "$hour am"
    hour == 12 -> "12 pm"
    else -> "${hour - 12} pm"
}

private fun outageDuration(outage: InsOutage, nowSeconds: Long): Long {
    val end = outage.end ?: nowSeconds
    return (end - outage.start).coerceAtLeast(0L)
}

@Composable
private fun OutagesPanel(doc: InsightsDoc, nowSeconds: Long, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val outages = doc.allOutages
    val totalOffline = outages.sumOf { outageDuration(it, nowSeconds) }
    val restartCount = outages.count { it.kind.lowercase(Locale.US) in setOf("restart", "reboot", "crash", "boot") }

    Panel(modifier) {
        SectionHeader(
            title = "Outages and restarts",
            note = if (outages.isEmpty()) null else "${outages.size} recorded",
        )
        Spacer(Modifier.height(10.dp))
        if (outages.isEmpty()) {
            Text(
                "No outages in this period.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                StatBlock(
                    label = "Time offline",
                    value = Fmt.duration(totalOffline),
                    caption = if (outages.size == 1) "1 outage" else "${outages.size} outages",
                    modifier = Modifier.weight(1f),
                )
                StatBlock(
                    label = "Restarts",
                    value = restartCount.toString(),
                    caption = "including crashes",
                    modifier = Modifier.weight(1f),
                )
            }
            Spacer(Modifier.height(12.dp))
            InsetDivider()
            Spacer(Modifier.height(4.dp))
            outages.take(5).forEachIndexed { index, outage ->
                if (index > 0) InsetDivider(Modifier.padding(vertical = 4.dp))
                OutageRow(outage, nowSeconds)
            }
            if (outages.size > 5) {
                Text(
                    "+ ${outages.size - 5} earlier",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 8.dp),
                )
            }
        }
    }
}

@Composable
private fun OutageRow(outage: InsOutage, nowSeconds: Long) {
    val colors = LookoutTheme.colors
    val kind = outage.kind.lowercase(Locale.US)
    val dotColor = when (kind) {
        "drop", "power", "crash" -> colors.redText
        else -> colors.textTertiary
    }
    val ongoing = outage.end == null
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        StatusDot(dotColor, 8.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(
                outageKindLabel(outage.kind, outage.how),
                style = MaterialTheme.typography.titleSmall,
                color = colors.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                buildString {
                    append(Fmt.date(outage.start))
                    append(" · ")
                    append(Fmt.time(outage.start))
                    if (ongoing) append(" · still down")
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                maxLines = 1,
            )
        }
        Spacer(Modifier.width(10.dp))
        Text(
            Fmt.duration(outageDuration(outage, nowSeconds)),
            style = MaterialTheme.typography.bodyMedium,
            color = colors.textSecondary,
            maxLines = 1,
        )
        if (ongoing) {
            Spacer(Modifier.width(8.dp))
            Tag("Ongoing", Tone.Red)
        }
    }
}

private data class DayExtreme(val label: String, val date: String, val detail: String)

@Composable
private fun BestWorstPanel(days: List<InsDay>, wide: Boolean, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val extremes = buildList {
        val withTraffic = days.filter { it.totalTraffic > 0 }
        val busiest = withTraffic.maxByOrNull { it.totalTraffic }
        val quietest = withTraffic.minByOrNull { it.totalTraffic }
        if (busiest != null) {
            add(
                DayExtreme(
                    label = "Most data",
                    date = busiest.date,
                    detail = "${Fmt.bytes(busiest.totalTraffic)} · down ${Fmt.bytes(busiest.rx)} · up ${Fmt.bytes(busiest.tx)}",
                ),
            )
        }
        if (quietest != null && quietest.date != busiest?.date) {
            add(
                DayExtreme(
                    label = "Least data",
                    date = quietest.date,
                    detail = "${Fmt.bytes(quietest.totalTraffic)} · down ${Fmt.bytes(quietest.rx)} · up ${Fmt.bytes(quietest.tx)}",
                ),
            )
        }
        val withPing = days.filter { it.avgPing != null }
        val slowest = withPing.maxByOrNull { it.avgPing ?: 0.0 }
        val fastest = withPing.minByOrNull { it.avgPing ?: 0.0 }
        if (slowest != null) {
            add(
                DayExtreme(
                    label = "Slowest average ping",
                    date = slowest.date,
                    detail = "${formatMs(slowest.avgPing)} ms average",
                ),
            )
        }
        if (fastest != null && fastest.date != slowest?.date) {
            add(
                DayExtreme(
                    label = "Fastest average ping",
                    date = fastest.date,
                    detail = "${formatMs(fastest.avgPing)} ms average",
                ),
            )
        }
    }

    Panel(modifier) {
        SectionHeader("Best and worst days", note = "${days.size} days")
        Spacer(Modifier.height(8.dp))
        if (extremes.isEmpty()) {
            Text(
                "No recorded days yet.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        } else if (wide) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                extremes.chunked(2).forEach { pair ->
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        pair.forEach { extreme ->
                            DayExtremeItem(extreme, Modifier.weight(1f))
                        }
                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            }
        } else {
            Column {
                extremes.forEachIndexed { index, extreme ->
                    if (index > 0) InsetDivider()
                    DayExtremeItem(extreme, Modifier.fillMaxWidth())
                }
            }
        }
    }
}

@Composable
private fun DayExtremeItem(extreme: DayExtreme, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    Column(modifier.padding(vertical = 7.dp)) {
        Text(
            extreme.label,
            style = MaterialTheme.typography.bodySmall,
            color = colors.textSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            dayKeyDateLabel(extreme.date),
            style = MaterialTheme.typography.titleSmall,
            color = colors.text,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        Text(
            extreme.detail,
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}