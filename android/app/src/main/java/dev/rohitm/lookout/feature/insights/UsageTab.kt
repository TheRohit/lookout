package dev.rohitm.lookout.feature.insights

import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.allDevices
import dev.rohitm.lookout.ui.brand.AppTile
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.OutlineButton
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.StatBlock
import dev.rohitm.lookout.ui.components.UsageBar
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import dev.rohitm.lookout.util.Share
import kotlinx.coroutines.CancellationException
import java.util.Locale

@Composable
internal fun UsageTab(
    repository: LookoutRepository,
    dashboard: DashboardState,
    selectedDate: String,
    onDateChange: (String) -> Unit,
    refreshTick: Int,
    onLoadingChange: (Boolean) -> Unit,
    wide: Boolean,
) {
    val context = LocalContext.current
    val today = Fmt.today()
    val stateDays = dashboard.state?.days.orEmpty().filter { it.isNotBlank() }
    val effectiveDate = selectedDate.ifBlank { stateDays.maxOrNull() ?: today }
    val dateOptions = remember(stateDays, today) {
        buildList {
            add(today)
            add(yesterdayDateKey(today))
            addAll(stateDays.sortedDescending())
        }.distinct()
    }
    val knownDevices = remember(dashboard.state) {
        dashboard.state?.allDevices().orEmpty().associateBy { it.mac.lowercase(Locale.US) }
    }

    var doc by remember { mutableStateOf<DayDoc?>(null) }
    var loadedDate by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var softError by remember { mutableStateOf<String?>(null) }
    var missing by remember { mutableStateOf(false) }
    var retryTick by remember { mutableIntStateOf(0) }

    LaunchedEffect(loading) { onLoadingChange(loading) }
    LaunchedEffect(effectiveDate, refreshTick, retryTick) {
        if (loadedDate != effectiveDate) {
            doc = null
            loadedDate = effectiveDate
            missing = false
            error = null
            softError = null
        }
        loading = true
        try {
            val parsed = parseDay(
                repository.apiGet("day", mapOf("date" to effectiveDate)),
                effectiveDate,
            )
            doc = parsed
            loadedDate = effectiveDate
            missing = false
            error = null
            softError = null
        } catch (e: ApiException) {
            if (e.code == "no data for that day" || e.status == 404) {
                if (doc == null) {
                    missing = true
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
    val exportDoc = currentDoc
    val onExport: () -> Unit = {
        if (exportDoc != null) {
            Share.shareCsv(
                context,
                "lookout-usage-${exportDoc.date}.csv",
                dayCsv(exportDoc),
            )
        }
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            DailySummaryPanel(
                doc = currentDoc,
                effectiveDate = effectiveDate,
                dateOptions = dateOptions,
                onDateChange = onDateChange,
                onExport = onExport,
                exportEnabled = currentDoc != null && !loading,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        if (currentDoc != null) {
            if (softError != null) {
                item { ErrorNotice(softError!!, onRetry = { retryTick++ }) }
            }
            if (wide) {
                item {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(14.dp),
                    ) {
                        Column(
                            Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            TopAppsPanel(currentDoc, Modifier.fillMaxWidth())
                            TopSitesPanel(currentDoc, Modifier.fillMaxWidth())
                        }
                        DevicesPanel(currentDoc, knownDevices, Modifier.weight(1.25f))
                    }
                }
            } else {
                item { DevicesPanel(currentDoc, knownDevices, Modifier.fillMaxWidth()) }
                item { TopAppsPanel(currentDoc, Modifier.fillMaxWidth()) }
                item { TopSitesPanel(currentDoc, Modifier.fillMaxWidth()) }
            }
        } else if (loading) {
            item { LoadingBlock(height = 210.dp) }
            item { LoadingBlock(height = 260.dp) }
        } else if (error != null) {
            item { ErrorNotice(error!!, onRetry = { retryTick++ }) }
        } else if (missing) {
            item {
                Panel(Modifier.fillMaxWidth()) {
                    EmptyState(
                        title = "No usage saved for this day",
                        body = "Nothing was saved for ${dayKeyDateLabel(effectiveDate)} yet. Choose another day above.",
                    )
                }
            }
        }
    }
}

private fun dayCsv(doc: DayDoc): String {
    val header = "date,download_bytes,upload_bytes,dns_lookups,blocked"
    val row = listOf(
        doc.date,
        (doc.downloaded ?: 0L).toString(),
        (doc.uploaded ?: 0L).toString(),
        doc.dnsLookups?.toString() ?: "",
        doc.blocked?.toString() ?: "",
    ).joinToString(",")
    return "$header\n$row\n"
}

@Composable
private fun DailySummaryPanel(
    doc: DayDoc?,
    effectiveDate: String,
    dateOptions: List<String>,
    onDateChange: (String) -> Unit,
    onExport: () -> Unit,
    exportEnabled: Boolean,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Panel(modifier) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text(
                    "Daily usage",
                    style = MaterialTheme.typography.titleMedium,
                    color = colors.text,
                )
                if (doc != null) {
                    Text(
                        if (doc.devices.size == 1) "1 device" else "${doc.devices.size} devices",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                }
            }
            DateSelector(
                selected = effectiveDate,
                options = dateOptions,
                onSelect = onDateChange,
            )
        }
        Spacer(Modifier.height(14.dp))
        if (doc != null) {
            val downParts = Fmt.bytesParts(doc.downloaded)
            val upParts = Fmt.bytesParts(doc.uploaded)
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
            Spacer(Modifier.height(12.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                StatBlock(
                    label = "DNS lookups",
                    value = doc.dnsLookups?.let { formatCount(it) } ?: "—",
                    modifier = Modifier.weight(1f),
                )
                StatBlock(
                    label = "Blocked",
                    value = doc.blocked?.let { formatCount(it) } ?: "—",
                    modifier = Modifier.weight(1f),
                )
            }
            Spacer(Modifier.height(14.dp))
            OutlineButton(
                text = "Export CSV",
                onClick = onExport,
                icon = Icons.Outlined.Download,
                enabled = exportEnabled,
            )
        } else {
            Text(
                "No totals for this day yet.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        }
    }
}

@Composable
private fun DateSelector(selected: String, options: List<String>, onSelect: (String) -> Unit) {
    val colors = LookoutTheme.colors
    var open by remember { mutableStateOf(false) }
    Box {
        Row(
            modifier = Modifier
                .height(48.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(colors.soft)
                .border(1.dp, colors.lineStrong, RoundedCornerShape(8.dp))
                .clickable { open = true }
                .padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                dateKeyLabel(selected),
                style = MaterialTheme.typography.labelLarge,
                color = colors.text,
                maxLines = 1,
            )
            Spacer(Modifier.width(4.dp))
            Icon(
                Icons.Outlined.ExpandMore,
                contentDescription = "Choose a day",
                tint = colors.textTertiary,
                modifier = Modifier.size(18.dp),
            )
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { date ->
                DropdownMenuItem(
                    text = {
                        Text(
                            dateKeyLabel(date),
                            color = if (date == selected) colors.blue else colors.text,
                        )
                    },
                    onClick = {
                        open = false
                        onSelect(date)
                    },
                )
            }
        }
    }
}

@Composable
private fun DevicesPanel(
    doc: DayDoc,
    knownDevices: Map<String, ClientDevice>,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    val maxBytes = doc.devices.maxOfOrNull { it.bytes } ?: 0L
    Panel(modifier) {
        SectionHeader("Devices", note = "${doc.devices.size}")
        Spacer(Modifier.height(8.dp))
        if (doc.devices.isEmpty()) {
            Text(
                "No device traffic recorded for this day.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        } else {
            Column {
                doc.devices.forEachIndexed { index, device ->
                    if (index > 0) InsetDivider(Modifier.padding(vertical = 8.dp))
                    DeviceUsageRow(
                        device = device,
                        knownDevice = knownDevices[device.mac.lowercase(Locale.US)],
                        maxBytes = maxBytes,
                    )
                }
            }
        }
    }
}

@Composable
private fun DeviceUsageRow(device: DayDevice, knownDevice: ClientDevice?, maxBytes: Long) {
    val colors = LookoutTheme.colors
    val namedDevice = knownDevice?.takeIf { !it.host.isNullOrBlank() }
    val name = namedDevice?.label ?: shortMac(device.mac)
    val subParts = buildList {
        if (knownDevice == null) add("Not listed now")
        device.queries?.takeIf { it > 0 }?.let { add("${formatCount(it)} lookups") }
        device.blocked?.takeIf { it > 0 }?.let { add("${formatCount(it)} blocked") }
    }
    val appNames = (device.appBytes.entries
        .filter { !it.key.startsWith("~") }
        .sortedByDescending { it.value }
        .take(3)
        .map { it.key })
        .ifEmpty {
            device.appLookups.entries
                .filter { !it.key.startsWith("~") }
                .sortedByDescending { it.value }
                .take(3)
                .map { it.key }
        }
    val siteLine = device.domains.entries
        .filter { it.key != "(other)" }
        .sortedByDescending { it.value }
        .take(3)
        .joinToString(", ") { it.key }

    Column(Modifier.padding(vertical = 4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (namedDevice != null) {
                DeviceAvatar(namedDevice, 36.dp)
            } else {
                UnknownDeviceAvatar()
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    name,
                    style = MaterialTheme.typography.titleSmall,
                    color = colors.text,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (subParts.isNotEmpty()) {
                    Text(
                        subParts.joinToString(" · "),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            Spacer(Modifier.width(8.dp))
            Text(
                Fmt.bytes(device.bytes),
                style = MaterialTheme.typography.titleSmall,
                color = colors.text,
                maxLines = 1,
            )
        }
        Spacer(Modifier.height(8.dp))
        UsageBar(
            fraction = if (maxBytes > 0) device.bytes.toFloat() / maxBytes.toFloat() else 0f,
            modifier = Modifier.padding(start = 46.dp),
        )
        if (appNames.isNotEmpty()) {
            Row(
                modifier = Modifier.padding(start = 46.dp, top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                appNames.forEach { appName -> AppTile(appName, 24.dp) }
            }
        }
        if (siteLine.isNotBlank()) {
            Text(
                siteLine,
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(start = 46.dp, top = 6.dp),
            )
        }
    }
}

@Composable
private fun UnknownDeviceAvatar() {
    val colors = LookoutTheme.colors
    Box(
        modifier = Modifier
            .size(36.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(colors.soft),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            Icons.Outlined.Devices,
            contentDescription = null,
            tint = colors.textSecondary,
            modifier = Modifier.size(18.dp),
        )
    }
}

@Composable
private fun TopAppsPanel(doc: DayDoc, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val byBytes = doc.topAppsByBytes
    val rows = if (byBytes.isNotEmpty()) byBytes else doc.topAppsByLookups
    val topValue = rows.firstOrNull()?.value ?: 0L
    Panel(modifier) {
        SectionHeader(
            title = "Top apps",
            note = when {
                rows.isEmpty() -> null
                byBytes.isNotEmpty() -> "by data"
                else -> "by lookups"
            },
        )
        Spacer(Modifier.height(10.dp))
        if (rows.isEmpty()) {
            Text(
                "No apps recorded for this day.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                rows.forEach { app ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AppTile(app.name, 38.dp)
                        Spacer(Modifier.width(10.dp))
                        Column(Modifier.weight(1f)) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(
                                    app.name,
                                    style = MaterialTheme.typography.titleSmall,
                                    color = colors.text,
                                    modifier = Modifier.weight(1f),
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    if (byBytes.isNotEmpty()) Fmt.bytes(app.value) else "${formatCount(app.value)} lookups",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = colors.textSecondary,
                                    maxLines = 1,
                                )
                            }
                            Spacer(Modifier.height(6.dp))
                            UsageBar(
                                fraction = if (topValue > 0) app.value.toFloat() / topValue.toFloat() else 0f,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TopSitesPanel(doc: DayDoc, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val sites = doc.topSites
    Panel(modifier) {
        SectionHeader("Top sites", note = "lookups")
        Spacer(Modifier.height(6.dp))
        if (sites.isEmpty()) {
            Text(
                "No sites recorded for this day.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        } else {
            Column {
                sites.forEachIndexed { index, site ->
                    if (index > 0) InsetDivider()
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 7.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            site.name,
                            style = MaterialTheme.typography.bodyMedium,
                            color = colors.text,
                            modifier = Modifier.weight(1f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            formatCount(site.value),
                            style = MaterialTheme.typography.bodyMedium,
                            color = colors.textSecondary,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}