package dev.rohitm.lookout.feature.devices

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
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
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.Cap
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.asIntOrNull
import dev.rohitm.lookout.data.networkEvents
import dev.rohitm.lookout.data.num
import dev.rohitm.lookout.data.str
import dev.rohitm.lookout.ui.brand.AppTile
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.KeyValueRow
import dev.rohitm.lookout.ui.components.MonoText
import dev.rohitm.lookout.ui.components.OutlineButton
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.StatBlock
import dev.rohitm.lookout.ui.components.StatusDot
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.components.UsageBar
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import dev.rohitm.lookout.util.Share
import kotlinx.coroutines.delay
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

private fun resultErrorCode(result: JsonObject): String? =
    runCatching { result["error"]?.jsonPrimitive?.content }.getOrNull()?.takeIf { it.isNotBlank() }

private fun capWhyText(cap: Cap?, fallback: String? = null): String {
    if (cap == null) return fallback ?: "Not available on this router."
    return when (cap.why) {
        "ap_mode" -> "This runs on your main router, the one that connects to the internet."
        "no_radios" -> "This router has no Wi-Fi radios."
        "wifi_none" -> "Wi-Fi readings are not available on this router."
        "firewall_unsupported" -> "Devices cannot be blocked from this router."
        "logging_off" -> "DNS logging is off on this router."
        "no_dns" -> "No DNS source was found on this router."
        "not_installed" -> "Not installed on this router."
        "disabled" -> "Switched off in settings."
        "no_flows" -> "Live connections are not available on this router."
        "hw_fastpath", "hw_offload", "partial_coverage", "low_coverage", "acct_off",
        "sw_offload", "not_measured" -> "Per-connection data is not measured on this router."
        else -> fallback ?: "Not available on this router."
    }
}

private fun cleanDeviceName(raw: String): String =
    raw.filter { it.code >= 32 && it != '<' && it != '>' && it != '"' }
        .trim().replace(Regex("\\s+"), " ").take(40)

private fun openCount(count: Long): String = if (count == 1L) "1 open" else "$count open"

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DeviceDetailContent(
    repository: LookoutRepository,
    state: LookoutState,
    device: ClientDevice,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val caps = state.caps
    val link = device.link
    val info = remember(device) { classifyDevice(device) }
    val isYou = remember(state.you, device.mac) { isYouDevice(state, device) }
    val segmentLabel = remember(state, device.segment) { segmentLabelOf(state, device.segment) }
    val nodeName = remember(state, device.node) { nodeNameOf(state, device) }
    val vpnName = remember(state, device.vpn?.via) {
        device.vpn?.via?.takeIf { it.isNotBlank() }?.let { via ->
            state.vpn?.conns?.firstOrNull { it.id == via }?.name
        }
    }

    var tab by rememberSaveable(device.mac) { mutableStateOf("overview") }
    var message by remember(device.mac) { mutableStateOf<String?>(null) }
    var messageError by remember(device.mac) { mutableStateOf(false) }
    var pending by remember(device.mac) { mutableStateOf(false) }
    // The router reports privacy in the state document. An optimistic value makes the switch
    // respond immediately; a new state reading replaces it.
    var privacyOverride by remember(device.mac) { mutableStateOf<Boolean?>(null) }
    val privateOn = privacyOverride ?: device.isPrivate
    LaunchedEffect(device.isPrivate, device.mac) { privacyOverride = null }
    var showRename by remember(device.mac) { mutableStateOf(false) }
    var showBlockConfirm by remember(device.mac) { mutableStateOf(false) }
    var showEraseConfirm by remember(device.mac) { mutableStateOf(false) }
    var showCaptureConfirm by remember(device.mac) { mutableStateOf(false) }
    var captureLeft by remember(device.mac) { mutableStateOf<Int?>(null) }

    fun schedule(successMessage: String, action: suspend () -> JsonObject) {
        if (pending) return
        pending = true
        message = null
        scope.launch {
            try {
                val result = action()
                resultErrorCode(result)?.let { throw ApiException(it, 400) }
                message = successMessage
                messageError = false
                repository.refresh()
            } catch (e: Exception) {
                message = repository.messageFor(e)
                messageError = true
            } finally {
                pending = false
            }
        }
    }

    fun startCapture() {
        if (pending || captureLeft != null) return
        pending = true
        message = null
        scope.launch {
            try {
                val result = repository.apiAction("capture", buildJsonObject {
                    put("mac", device.mac)
                    device.ip4?.takeIf { it.isNotBlank() }?.let { put("ip", it) }
                })
                resultErrorCode(result)?.let { throw ApiException(it, 400) }
                // The router records for 30 s and answers ready_in; downloading sooner would
                // share a partial file, so count the wait down on the button.
                var left = (runCatching { result["ready_in"]?.jsonPrimitive?.content?.toInt() }.getOrNull() ?: 31)
                    .coerceIn(1, 60)
                while (left > 0) {
                    captureLeft = left
                    delay(1_000)
                    left--
                }
                captureLeft = 0
                val bytes = repository.download("pcap", mapOf("mac" to device.mac))
                Share.shareBytes(
                    context,
                    device.mac.replace(":", "") + ".pcap",
                    "application/vnd.tcpdump.pcap",
                    bytes,
                    "Share capture",
                )
                message = "Capture shared"
                messageError = false
            } catch (e: Exception) {
                message = repository.messageFor(e)
                messageError = true
            } finally {
                captureLeft = null
                pending = false
            }
        }
    }

    val rateAvailable = !device.offline && device.rateSrc != null
    val downParts = if (rateAvailable) Fmt.rateParts(device.downBps) else "—" to ""
    val upParts = if (rateAvailable) Fmt.rateParts(device.upBps) else "—" to ""
    val headerSubline = buildList {
        if (info.headline.isNotBlank()) add(info.headline)
        add(if (device.offline) "Offline" else "Online")
        if (segmentLabel != null && segmentLabel != "Main") add("$segmentLabel network")
        if (nodeName != null && !device.offline) add("on $nodeName")
    }.joinToString(" · ")

    val pathRows = buildList {
        add("Status" to (if (device.offline) {
            "Offline" + (device.lastSeen?.let { " · last seen " + Fmt.ago(it) } ?: "")
        } else "Online"))
        if (device.isWifi && link != null) {
            link.ssid?.takeIf { it.isNotBlank() }?.let { add("Wi-Fi network" to it) }
            link.band?.let { add("Band" to Fmt.band(it)) }
            link.channel?.let { add("Channel" to it.toString()) }
            link.standard?.takeIf { it.isNotBlank() }?.let { add("Standard" to it.uppercase()) }
            device.signal?.let { add("Signal" to "$it dBm · ${Fmt.signalText(it)}") }
            link.txRateBps?.let { add("Download link" to Fmt.rate(it)) }
            link.rxRateBps?.let { add("Upload link" to Fmt.rate(it)) }
            link.retryPct?.let { add("Retries" to Fmt.percent(it, 1)) }
            link.connectedSeconds?.let { add("Connected for" to Fmt.duration(it)) }
        } else if (link?.type == "wired") {
            link?.port?.takeIf { it.isNotBlank() }?.let { add("Port" to it) }
            link?.speedMbps?.let { add("Link speed" to Fmt.mbps(it)) }
            if (size == 1) add("Connection" to "Wired")
        } else if (!device.offline) {
            add("Connection" to "Not known")
        }
        nodeName?.let { add("Access point" to it) }
        segmentLabel?.let { add("Network" to it) }
        device.firstSeen?.let { add("First seen" to Fmt.dateLong(it)) }
    }

    val using = device.using
    val activeApps = using?.apps?.mapNotNull { row ->
        val n = row.str(0); val c = row.num(1)
        if (n.isNotBlank() && c > 0) n to c else null
    }.orEmpty()
    val lookedUp = using?.apps?.mapNotNull { row ->
        val n = row.str(0); val c = row.num(1)
        if (n.isNotBlank() && c == 0L) n else null
    }.orEmpty()
    val usingSites = using?.sites?.mapNotNull { row ->
        val n = row.str(0); val c = row.num(1)
        if (n.isNotBlank() && c > 0) n to c else null
    }.orEmpty()
    val freshNames = using?.fresh?.mapNotNull { row -> row.firstOrNull()?.takeIf { it.isNotBlank() } }
        ?.filter { name -> activeApps.none { it.first == name } && usingSites.none { it.first == name } }
        .orEmpty()

    val hasSignalSeries = device.signalHistory.count { it != 0 } >= 2
    val hasActSeries = device.act.size >= 2 && device.act.any { it > 0.0 }
    val historyWhen = when {
        device.offline && device.lastSeen != null -> "Last seen " + Fmt.ago(device.lastSeen)
        link?.connectedSeconds != null && !device.offline -> "Connected " + Fmt.duration(link.connectedSeconds)
        device.firstSeen != null -> "First seen " + Fmt.ago(device.firstSeen)
        else -> null
    }

    val flowsCapOk = caps?.flows?.ok != false
    val flowBytesCapOk = caps?.flowBytes?.ok != false
    val canCapture = caps?.capture?.ok == true && !device.offline
    val canBlock = caps?.block?.ok != false || device.blocked

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = 8.dp, end = 16.dp, bottom = 32.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item {
            Panel(modifier = Modifier.fillMaxWidth()) {
                Row(verticalAlignment = Alignment.Top) {
                    DeviceAvatar(device, 52.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(
                            info.displayName,
                            style = MaterialTheme.typography.headlineSmall,
                            color = colors.text,
                            maxLines = 2,
                        )
                        if (headerSubline.isNotBlank()) {
                            Text(
                                headerSubline,
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textSecondary,
                                modifier = Modifier.padding(top = 2.dp),
                            )
                        }
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.padding(top = 4.dp),
                        ) {
                            MonoText(Fmt.mac(device.mac))
                            val ipText = device.ip4?.takeIf { it.isNotBlank() }
                                ?: device.ip6.firstOrNull { !it.startsWith("fe80", ignoreCase = true) }
                            if (ipText != null) {
                                Text(
                                    " · $ipText",
                                    style = MaterialTheme.typography.bodySmall.copy(
                                        fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                                    ),
                                    color = colors.textSecondary,
                                )
                            }
                        }
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp),
                            modifier = Modifier.padding(top = 8.dp),
                        ) {
                            if (isYou) Tag("You", Tone.Blue)
                            if (device.blocked) Tag("Blocked", Tone.Red)
                            if (device.offline) Tag("Offline", Tone.Neutral)
                            if (hasVpn(device)) Tag(if (vpnName != null) "VPN · $vpnName" else "VPN", Tone.Neutral)
                            if (privateOn) Tag("Privacy mode", Tone.Yellow)
                        }
                    }
                }
                Spacer(Modifier.height(14.dp))
                InsetDivider()
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    StatBlock(
                        "Download",
                        downParts.first,
                        unit = downParts.second.ifBlank { null },
                        caption = if (rateAvailable) null else "No speed reading",
                        modifier = Modifier.weight(1f),
                    )
                    StatBlock(
                        "Upload",
                        upParts.first,
                        unit = upParts.second.ifBlank { null },
                        modifier = Modifier.weight(1f),
                    )
                    when {
                        device.offline -> StatBlock(
                            "Last seen",
                            Fmt.ago(device.lastSeen),
                            caption = device.lastSeen?.let { Fmt.date(it) },
                            modifier = Modifier.weight(1f),
                        )
                        device.isWifi -> StatBlock(
                            "Signal",
                            device.signal?.toString() ?: "—",
                            unit = if (device.signal != null) "dBm" else null,
                            caption = device.signal?.let { Fmt.signalText(it) },
                            modifier = Modifier.weight(1f),
                        )
                        link?.type == "wired" -> StatBlock(
                            "Port",
                            link?.port?.takeIf { it.isNotBlank() } ?: "—",
                            caption = link?.speedMbps?.let { Fmt.mbps(it) + " link" },
                            modifier = Modifier.weight(1f),
                        )
                        else -> StatBlock(
                            "Link",
                            "—",
                            caption = "Not known",
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
        }

        if (device.blocked) {
            item {
                Panel(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(horizontal = 14.dp, vertical = 12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        StatusDot(colors.red)
                        Spacer(Modifier.width(10.dp))
                        Text(
                            "Internet is blocked for this device.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = colors.text,
                        )
                    }
                }
            }
        }

        item {
            Panel(modifier = Modifier.fillMaxWidth()) {
                SectionHeader("Connection")
                Spacer(Modifier.height(4.dp))
                pathRows.forEachIndexed { idx, (label, value) ->
                    KeyValueRow(label, value)
                    if (idx < pathRows.lastIndex) InsetDivider()
                }
                if (caps?.wifi?.ok == false && !device.isWifi && !device.offline) {
                    Text(
                        capWhyText(caps?.wifi, "Wi-Fi details are not available on this router."),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }
                if (device.held == true) {
                    Text(
                        "Its access point has not answered recently, so its link is not known right now.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }
            }
        }

        item {
            Panel(modifier = Modifier.fillMaxWidth()) {
                SectionHeader("Using now")
                Spacer(Modifier.height(8.dp))
                when {
                    privateOn -> Text(
                        "Privacy mode is on, so live activity is not shown.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    device.offline -> Text(
                        "This device is offline, so there is nothing to show here.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    !flowsCapOk -> Text(
                        capWhyText(caps?.flows, "Live connections are not available on this router."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    using == null -> Text(
                        "Nothing active right now.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    else -> {
                        val rows = mutableListOf<Triple<String, String, Boolean>>()
                        activeApps.take(6).forEach { (name, count) -> rows += Triple(name, openCount(count), false) }
                        usingSites.take(4).forEach { (name, count) -> rows += Triple(name, openCount(count), false) }
                        if (using.ips > 0) rows += Triple("Other connections", "${using.ips} unnamed", true)
                        if (rows.isEmpty()) {
                            Text(
                                "Nothing active right now.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                        } else {
                            rows.forEachIndexed { idx, (name, sub, isOther) ->
                                UsingRow(name = name, sub = sub, linkIcon = isOther)
                                if (idx < rows.lastIndex) InsetDivider()
                            }
                        }
                        val recent = (lookedUp + freshNames).distinct().take(6)
                        if (recent.isNotEmpty()) {
                            Spacer(Modifier.height(10.dp))
                            Text(
                                "Looked up recently: ${recent.joinToString(", ")}",
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textSecondary,
                            )
                        }
                        if (caps?.flowBytes?.ok == false) {
                            Spacer(Modifier.height(8.dp))
                            Text(
                                capWhyText(caps?.flowBytes, "Per-app speed is not measured on this router."),
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textTertiary,
                            )
                        }
                    }
                }
            }
        }

        item {
            Panel(modifier = Modifier.fillMaxWidth()) {
                SectionHeader(
                    "Last 24 hours",
                    note = if (hasSignalSeries) "dBm" else historyWhen,
                )
                Spacer(Modifier.height(10.dp))
                when {
                    privateOn -> Text(
                        "Privacy mode is on, so history is paused.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    hasSignalSeries || hasActSeries -> {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            if (hasSignalSeries) LegendItem(colors.viz, "Signal")
                            if (hasActSeries) LegendItem(colors.upload, "Activity")
                            if (historyWhen != null && hasSignalSeries) {
                                Spacer(Modifier.weight(1f))
                                Text(historyWhen, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                            }
                        }
                        Spacer(Modifier.height(8.dp))
                        HistoryChart(
                            signals = device.signalHistory,
                            activity = device.act,
                            modifier = Modifier.fillMaxWidth().height(150.dp),
                        )
                        val dnsApps = device.dns?.apps?.mapNotNull { row ->
                            val n = row.str(0); val c = row.num(1)
                            if (n.isNotBlank() && c > 0) n to c else null
                        }.orEmpty()
                        Spacer(Modifier.height(6.dp))
                        if (dnsApps.isNotEmpty()) {
                            InsetDivider()
                            Spacer(Modifier.height(10.dp))
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                dnsApps.take(8).forEach { (name, count) ->
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        AppTile(name, 20.dp)
                                        Spacer(Modifier.width(6.dp))
                                        Text(name, style = MaterialTheme.typography.bodySmall, color = colors.text)
                                        Spacer(Modifier.width(4.dp))
                                        Text(
                                            count.toString(),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = colors.textTertiary,
                                        )
                                    }
                                }
                            }
                        } else {
                            Text(
                                if (state.dns?.logging == false) "App names turn on with DNS logging."
                                else "No app traffic recorded recently.",
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textTertiary,
                                modifier = Modifier.padding(top = 4.dp),
                            )
                        }
                    }
                    device.offline -> Text(
                        "No history was recorded while this device was offline.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    !device.isWifi -> Text(
                        "No 24-hour history is recorded for this connection.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                    else -> Text(
                        "The 24-hour chart fills in every 15 minutes.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = colors.textSecondary,
                    )
                }
            }
        }

        item {
            Panel(modifier = Modifier.fillMaxWidth()) {
                SegmentedChips(
                    options = listOf(
                        "overview" to "Overview",
                        "connections" to "Connections",
                        "traffic" to "Traffic history",
                    ),
                    selected = tab,
                    onSelect = { tab = it },
                    modifier = Modifier.fillMaxWidth(),
                    scrollable = true,
                )
                Spacer(Modifier.height(12.dp))
                when (tab) {
                    "connections" -> {
                        when {
                            privateOn -> Text(
                                "Privacy mode is on, so connections are not shown.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                            !flowsCapOk -> Text(
                                capWhyText(caps?.flows, "Live connections are not available on this router."),
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                            device.flows.isEmpty() -> Text(
                                if (device.offline) "No connections were recorded while this device was offline."
                                else "No open internet connections right now.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                            else -> {
                                device.flows.take(30).forEachIndexed { idx, flow ->
                                    val domain = flow.str(0).ifBlank { "—" }
                                    val proto = flow.str(1).uppercase()
                                    val port = flow.getOrNull(2)?.asIntOrNull() ?: 0
                                    val bytes = flow.num(3)
                                    val app = flow.str(4)
                                    Column(Modifier.padding(vertical = 8.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                            Text(
                                                domain,
                                                style = MaterialTheme.typography.bodyMedium,
                                                color = colors.text,
                                                modifier = Modifier.weight(1f),
                                                maxLines = 2,
                                            )
                                            Spacer(Modifier.width(10.dp))
                                            Text(
                                                if (flowBytesCapOk && bytes > 0) Fmt.bytes(bytes) else "—",
                                                style = MaterialTheme.typography.bodySmall,
                                                color = colors.textSecondary,
                                            )
                                        }
                                        val sub = listOfNotNull(
                                            proto.takeIf { it.isNotBlank() },
                                            if (port > 0) "Port $port" else null,
                                            app.takeIf { it.isNotBlank() },
                                        ).joinToString(" · ").ifBlank { "—" }
                                        Text(
                                            sub,
                                            style = MaterialTheme.typography.bodySmall,
                                            color = colors.textTertiary,
                                            modifier = Modifier.padding(top = 2.dp),
                                        )
                                    }
                                    if (idx < minOf(device.flows.size, 30) - 1) InsetDivider()
                                }
                                if (device.flows.size > 30) {
                                    Text(
                                        "Showing the first 30 connections.",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = colors.textTertiary,
                                        modifier = Modifier.padding(top = 8.dp),
                                    )
                                }
                            }
                        }
                    }
                    "traffic" -> {
                        if (privateOn) {
                            Text(
                                "Privacy mode is on, so traffic history is paused.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                        } else {
                            val appRows = device.appBytes.mapNotNull { row ->
                                val n = row.str(0); val v = row.num(1)
                                if (n.isNotBlank() && v > 0) n to v else null
                            }.sortedByDescending { it.second }.take(10)
                            val domainRows = device.dns?.domains?.mapNotNull { row ->
                                val n = row.str(0); val v = row.num(1)
                                if (n.isNotBlank() && v > 0) n to v else null
                            }?.sortedByDescending { it.second }?.take(10).orEmpty()

                            Text("By app", style = MaterialTheme.typography.titleSmall, color = colors.text)
                            Spacer(Modifier.height(6.dp))
                            if (appRows.isEmpty()) {
                                Text(
                                    when {
                                        device.offline -> "No app traffic was recorded while this device was offline."
                                        caps?.flowBytes?.ok == false -> capWhyText(caps?.flowBytes, "Per-app traffic is not measured on this router.")
                                        else -> "No app traffic recorded for this device yet."
                                    },
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = colors.textSecondary,
                                )
                            } else {
                                val maxApp = appRows.first().second.toFloat()
                                appRows.forEach { (name, value) ->
                                    NamedBarRow(
                                        name = name,
                                        valueText = Fmt.bytes(value),
                                        fraction = if (maxApp > 0) value.toFloat() / maxApp else 0f,
                                        showTile = true,
                                    )
                                }
                            }
                            Spacer(Modifier.height(14.dp))
                            InsetDivider()
                            Spacer(Modifier.height(14.dp))
                            Text("Lookups by site", style = MaterialTheme.typography.titleSmall, color = colors.text)
                            Spacer(Modifier.height(6.dp))
                            if (domainRows.isEmpty()) {
                                Text(
                                    when {
                                        device.offline -> "No site lookups were recorded while this device was offline."
                                        state.dns?.logging == false -> "Site lookups turn on with DNS logging."
                                        else -> "No site lookups recorded recently."
                                    },
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = colors.textSecondary,
                                )
                            } else {
                                val maxDom = domainRows.first().second.toFloat()
                                domainRows.forEach { (name, value) ->
                                    NamedBarRow(
                                        name = name,
                                        valueText = value.toString(),
                                        fraction = if (maxDom > 0) value.toFloat() / maxDom else 0f,
                                        showTile = false,
                                    )
                                }
                            }
                        }
                    }
                    else -> {
                        val overviewRows = buildList {
                            add("Type" to info.headline)
                            info.mdnsMaker?.takeIf { it.isNotBlank() && it != info.vendorText }?.let { add("Maker" to it) }
                            info.mdnsModel?.takeIf { it.isNotBlank() }?.let { add("Model" to it) }
                            if (info.services.isNotEmpty()) {
                                add("Offers" to info.services.joinToString(", ") { serviceLabel(it) })
                            }
                            device.firstSeen?.let { add("First seen" to Fmt.dateLong(it)) }
                            if (device.offline) device.lastSeen?.let { add("Last seen" to (Fmt.ago(it) + " · " + Fmt.dateLong(it))) }
                            segmentLabel?.let { add("Network" to it) }
                            val blockedToday = device.dns?.blockedToday ?: 0L
                            if (blockedToday > 0) add("Blocked lookups today" to blockedToday.toString())
                            device.ip6.firstOrNull { !it.startsWith("fe80", ignoreCase = true) }?.let { add("IPv6" to it) }
                        }
                        overviewRows.forEachIndexed { idx, (label, value) ->
                            KeyValueRow(label, value)
                            if (idx < overviewRows.lastIndex) InsetDivider()
                        }
                        if (overviewRows.isNotEmpty()) {
                            Spacer(Modifier.height(12.dp))
                            InsetDivider()
                        }
                        Spacer(Modifier.height(12.dp))
                        SectionHeader("Connectivity logs")
                        Spacer(Modifier.height(6.dp))
                        val events = remember(state, device.mac) {
                            state.networkEvents()
                                .filter { it.mac.equals(device.mac, ignoreCase = true) }
                                .sortedByDescending { it.ts }
                                .take(15)
                        }
                        if (events.isEmpty()) {
                            Text(
                                "Nothing logged for this device yet.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                        } else {
                            events.forEachIndexed { idx, event ->
                                Row(
                                    modifier = Modifier.padding(vertical = 7.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    StatusDot(
                                        when {
                                            event.isWarning -> colors.yellow
                                            event.isJoin -> colors.green
                                            event.isLeave -> colors.textTertiary
                                            else -> colors.blue
                                        },
                                    )
                                    Spacer(Modifier.width(10.dp))
                                    Text(
                                        event.text,
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = colors.text,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Spacer(Modifier.width(10.dp))
                                    Text(
                                        Fmt.ago(event.ts),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = colors.textSecondary,
                                    )
                                }
                                if (idx < events.lastIndex) InsetDivider()
                            }
                        }
                    }
                }
            }
        }

        if (message != null) {
            item {
                MessageBanner(
                    text = message.orEmpty(),
                    isError = messageError,
                    onDismiss = { message = null },
                )
            }
        }

        item {
            Panel(modifier = Modifier.fillMaxWidth()) {
                SectionHeader("Actions")
                Spacer(Modifier.height(12.dp))
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlineButton("Rename", onClick = { showRename = true }, enabled = !pending)
                    if (canBlock) {
                        OutlineButton(
                            text = if (device.blocked) "Unblock" else "Block internet",
                            onClick = { showBlockConfirm = true },
                            enabled = !pending,
                            danger = !device.blocked,
                        )
                    }
                    if (canCapture) {
                        OutlineButton(
                            text = captureLeft?.let { "Capturing… $it s" } ?: "Capture 30 seconds",
                            onClick = { showCaptureConfirm = true },
                            enabled = !pending && captureLeft == null,
                        )
                    }
                }
                if (caps?.block?.ok == false && !device.blocked) {
                    Text(
                        capWhyText(caps?.block),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }
                Spacer(Modifier.height(14.dp))
                InsetDivider()
                Spacer(Modifier.height(14.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Privacy mode", style = MaterialTheme.typography.titleSmall, color = colors.text)
                        Text(
                            "Pause history and cloud sync for this device. It still appears while connected.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    Switch(
                        checked = privateOn,
                        onCheckedChange = { enabled ->
                            schedule(if (enabled) "Privacy mode on" else "Privacy mode off") {
                                val result = repository.apiAction("device_privacy", buildJsonObject {
                                    put("mac", device.mac)
                                    put("enabled", JsonPrimitive(enabled))
                                })
                                if (resultErrorCode(result) == null) privacyOverride = enabled
                                result
                            }
                        },
                        enabled = !pending,
                        modifier = Modifier.semantics { contentDescription = "Privacy mode" },
                    )
                }
                Spacer(Modifier.height(14.dp))
                InsetDivider()
                Spacer(Modifier.height(14.dp))
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Erase history", style = MaterialTheme.typography.titleSmall, color = colors.text)
                        Text(
                            "Removes this device's saved history from this router and from uploads still waiting to send. Copies already sent are not deleted.",
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            modifier = Modifier.padding(top = 2.dp),
                        )
                    }
                    Spacer(Modifier.width(12.dp))
                    OutlineButton(
                        "Erase history",
                        onClick = { showEraseConfirm = true },
                        enabled = !pending,
                        danger = true,
                    )
                }
            }
        }
    }

    if (showRename) {
        RenameDialog(
            initial = if (info.displayName == device.mac) "" else info.displayName,
            macLine = Fmt.mac(device.mac) + (device.ip4?.takeIf { it.isNotBlank() }?.let { " · $it" } ?: ""),
            onDismiss = { showRename = false },
            onSave = { raw ->
                showRename = false
                val name = cleanDeviceName(raw)
                schedule(if (name.isBlank()) "Name reset to the automatic name" else "Renamed to $name") {
                    val result = repository.apiAction("rename", buildJsonObject {
                        put("mac", device.mac)
                        put("name", name)
                    })
                    // The next state reading carries the new name.
                    result
                }
            },
        )
    }

    if (showBlockConfirm) {
        val blocking = !device.blocked
        ConfirmDialog(
            title = if (blocking) "Block internet for ${info.displayName}?" else "Unblock ${info.displayName}?",
            body = if (blocking) {
                if (device.node != null) {
                    "It stays connected, and nothing new it opens reaches the internet until you unblock it. What it has open now may carry on for a while."
                } else {
                    "It gets kicked off Wi-Fi and can reconnect, but nothing reaches the internet until you unblock it."
                }
            } else {
                "It will be able to reach the internet again."
            },
            confirmText = if (blocking) "Block" else "Unblock",
            danger = blocking,
            onDismiss = { showBlockConfirm = false },
            onConfirm = {
                showBlockConfirm = false
                schedule("${info.displayName} ${if (blocking) "blocked" else "unblocked"}") {
                    repository.apiAction(if (blocking) "block" else "unblock", buildJsonObject {
                        put("mac", device.mac)
                    })
                }
            },
        )
    }

    if (showEraseConfirm) {
        ConfirmDialog(
            title = "Erase history for ${info.displayName}?",
            body = "This permanently removes the saved history for this device from this router and from uploads still waiting to send. Copies already sent are not deleted.",
            confirmText = "Erase history",
            danger = true,
            onDismiss = { showEraseConfirm = false },
            onConfirm = {
                showEraseConfirm = false
                schedule("History erased for ${info.displayName}") {
                    repository.apiAction("erase_history", buildJsonObject { put("mac", device.mac) })
                }
            },
        )
    }

    if (showCaptureConfirm) {
        ConfirmDialog(
            title = "Capture traffic for 30 seconds?",
            body = "The router records 30 seconds of this device's traffic, then shares the capture file.",
            confirmText = "Start capture",
            danger = false,
            onDismiss = { showCaptureConfirm = false },
            onConfirm = {
                showCaptureConfirm = false
                startCapture()
            },
        )
    }
}

@Composable
private fun LegendItem(color: Color, text: String) {
    val colors = LookoutTheme.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(color),
        )
        Spacer(Modifier.width(6.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
    }
}

@Composable
private fun UsingRow(name: String, sub: String, linkIcon: Boolean) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (linkIcon) {
            Box(
                Modifier.size(30.dp).clip(RoundedCornerShape(8.dp)).background(colors.soft),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Icons.Outlined.Link, contentDescription = null, tint = colors.textSecondary, modifier = Modifier.size(16.dp))
            }
        } else {
            AppTile(name, 30.dp)
        }
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(
                name,
                style = MaterialTheme.typography.bodyMedium,
                color = colors.text,
                fontWeight = FontWeight.Medium,
                maxLines = 2,
            )
            Text(sub, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        }
    }
}

@Composable
private fun NamedBarRow(name: String, valueText: String, fraction: Float, showTile: Boolean) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (showTile) {
            AppTile(name, 28.dp)
            Spacer(Modifier.width(10.dp))
        }
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    name,
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.text,
                    modifier = Modifier.weight(1f),
                    maxLines = 1,
                    overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
                )
                Spacer(Modifier.width(10.dp))
                Text(valueText, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            }
            Spacer(Modifier.height(5.dp))
            UsageBar(fraction)
        }
    }
}

@Composable
private fun MessageBanner(text: String, isError: Boolean, onDismiss: () -> Unit) {
    val colors = LookoutTheme.colors
    if (isError) {
        Row(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                .background(colors.red.copy(alpha = 0.09f))
                .border(1.dp, colors.red.copy(alpha = 0.28f), RoundedCornerShape(10.dp))
                .padding(start = 12.dp, top = 6.dp, bottom = 6.dp, end = 4.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text,
                style = MaterialTheme.typography.bodySmall,
                color = colors.redText,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
                Icon(Icons.Outlined.Close, contentDescription = "Dismiss", tint = colors.redText, modifier = Modifier.size(18.dp))
            }
        }
    } else {
        Row(
            modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp))
                .background(colors.green.copy(alpha = 0.12f))
                .border(1.dp, colors.green.copy(alpha = 0.30f), RoundedCornerShape(10.dp))
                .padding(start = 12.dp, top = 6.dp, bottom = 6.dp, end = 4.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text,
                style = MaterialTheme.typography.bodySmall,
                color = colors.greenText,
                modifier = Modifier.weight(1f),
            )
            IconButton(onClick = onDismiss, modifier = Modifier.size(48.dp)) {
                Icon(Icons.Outlined.Close, contentDescription = "Dismiss", tint = colors.greenText, modifier = Modifier.size(18.dp))
            }
        }
    }
}

@Composable
private fun RenameDialog(
    initial: String,
    macLine: String,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    var text by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.card,
        title = { Text("Rename device", color = colors.text) },
        text = {
            Column {
                Text(macLine, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = text,
                    onValueChange = { text = it },
                    label = { Text("Device name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(8.dp),
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    "Leave empty to go back to the automatic name.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { onSave(text) }) { Text("Save", color = colors.blue) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel", color = colors.textSecondary) }
        },
    )
}

@Composable
private fun ConfirmDialog(
    title: String,
    body: String,
    confirmText: String,
    danger: Boolean,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    val colors = LookoutTheme.colors
    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.card,
        title = { Text(title, color = colors.text) },
        text = { Text(body, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary) },
        confirmButton = {
            TextButton(onClick = onConfirm) {
                Text(confirmText, color = if (danger) colors.redText else colors.blue)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel", color = colors.textSecondary) }
        },
    )
}

/**
 * Last-24-hours chart drawn locally: the signal line (dBm, gaps where there was no reading)
 * over a light activity area. Both series end at "now" and cover the same day; each is
 * scaled to its own range, with the signal range labelled in dBm.
 */
@Composable
private fun HistoryChart(signals: List<Int>, activity: List<Double>, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val textMeasurer = rememberTextMeasurer()
    val labelStyle = TextStyle(
        color = colors.textTertiary,
        fontSize = 10.sp,
        fontFamily = MaterialTheme.typography.labelSmall.fontFamily,
    )
    val validSignals = signals.withIndex().filter { it.value != 0 }
    val description = if (validSignals.isNotEmpty()) {
        val min = validSignals.minOf { it.value }
        val max = validSignals.maxOf { it.value }
        "Signal and activity chart for the last 24 hours. Signal ranges from $min to $max dBm."
    } else {
        "Activity chart for the last 24 hours."
    }
    Box(modifier.semantics { contentDescription = description }) {
        Canvas(Modifier.fillMaxSize().semantics { contentDescription = "Signal and activity over the last 24 hours." }) {
            val labelW = 46.dp.toPx()
            val left = 4.dp.toPx()
            val right = size.width - labelW
            val top = 6.dp.toPx()
            val chartBottom = size.height - 18.dp.toPx()
            val plotH = chartBottom - top
            if (right <= left || plotH <= 0f) return@Canvas
            val plotW = right - left

            for (i in 0..2) {
                val y = top + plotH * i / 2f
                drawLine(colors.line.copy(alpha = 0.7f), Offset(left, y), Offset(right, y), strokeWidth = 1f)
            }

            val actMax = activity.filter { it.isFinite() }.maxOrNull() ?: 0.0
            if (activity.size >= 2 && actMax > 0.0) {
                val pts = activity.mapIndexed { idx, v ->
                    Offset(
                        x = left + idx.toFloat() / (activity.size - 1) * plotW,
                        y = chartBottom - (v / actMax).toFloat().coerceIn(0f, 1f) * plotH,
                    )
                }
                val path = Path().apply {
                    moveTo(pts.first().x, pts.first().y)
                    pts.drop(1).forEach { lineTo(it.x, it.y) }
                }
                val area = Path().apply {
                    addPath(path)
                    lineTo(right, chartBottom)
                    lineTo(left, chartBottom)
                    close()
                }
                drawPath(
                    area,
                    Brush.verticalGradient(
                        listOf(colors.upload.copy(alpha = 0.22f), colors.upload.copy(alpha = 0.02f)),
                        startY = top,
                        endY = chartBottom,
                    ),
                )
                drawPath(path, colors.upload, style = Stroke(width = 1.5f, cap = StrokeCap.Round))
            }

            if (validSignals.isNotEmpty() && signals.isNotEmpty()) {
                val rawMin = validSignals.minOf { it.value }
                val rawMax = validSignals.maxOf { it.value }
                var lo = (rawMin - 3).coerceAtLeast(-110)
                var hi = (rawMax + 3).coerceAtMost(-15)
                if (hi - lo < 20) {
                    hi = (lo + 20).coerceAtMost(-15)
                    if (hi - lo < 20) lo = hi - 20
                }
                fun yFor(v: Int): Float {
                    val f = ((v - lo).toFloat() / (hi - lo).toFloat()).coerceIn(0f, 1f)
                    return chartBottom - f * plotH
                }
                fun xFor(idx: Int): Float =
                    if (signals.size == 1) left else left + idx.toFloat() / (signals.size - 1) * plotW

                listOf(hi, lo).forEach { v ->
                    val layout = textMeasurer.measure(v.toString(), labelStyle)
                    val ty = (yFor(v) - layout.size.height / 2f).coerceIn(top, (chartBottom - layout.size.height).coerceAtLeast(top))
                    drawText(layout, topLeft = Offset(right + 6.dp.toPx(), ty))
                }

                val path = Path()
                var drawing = false
                signals.forEachIndexed { idx, v ->
                    if (v == 0) {
                        drawing = false
                    } else if (!drawing) {
                        path.moveTo(xFor(idx), yFor(v))
                        drawing = true
                    } else {
                        path.lineTo(xFor(idx), yFor(v))
                    }
                }
                if (validSignals.size >= 2) {
                    drawPath(path, colors.viz, style = Stroke(width = 2f, cap = StrokeCap.Round))
                }
                validSignals.forEach { (idx, v) ->
                    val prev = signals.getOrNull(idx - 1)
                    val next = signals.getOrNull(idx + 1)
                    if (prev == null || prev == 0 || next == null || next == 0) {
                        drawCircle(colors.viz, radius = 2.5f, center = Offset(xFor(idx), yFor(v)))
                    }
                }
                validSignals.lastOrNull()?.let { (idx, v) ->
                    drawCircle(colors.viz, radius = 3f, center = Offset(xFor(idx), yFor(v)))
                }
            }

            val xLabels = listOf("24 h ago", "12 h ago", "Now")
            xLabels.forEachIndexed { li, label ->
                val layout = textMeasurer.measure(label, labelStyle)
                val tx = when (li) {
                    0 -> left
                    xLabels.lastIndex -> right - layout.size.width
                    else -> left + plotW / 2f - layout.size.width / 2f
                }
                drawText(
                    layout,
                    topLeft = Offset(
                        tx.coerceIn(left, (right - layout.size.width).coerceAtLeast(left)),
                        size.height - layout.size.height,
                    ),
                )
            }
        }
    }
}
