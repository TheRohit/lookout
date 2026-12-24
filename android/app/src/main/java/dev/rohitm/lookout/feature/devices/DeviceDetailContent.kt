package dev.rohitm.lookout.feature.devices

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Link
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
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
import androidx.compose.runtime.mutableStateListOf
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
import dev.rohitm.lookout.feature.insights.dateKeyLabel
import dev.rohitm.lookout.ui.brand.AppTile
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.chart.TrafficChart
import dev.rohitm.lookout.ui.components.ErrorNotice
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
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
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
    var showEdit by remember(device.mac) { mutableStateOf(false) }
    var showBlockConfirm by remember(device.mac) { mutableStateOf(false) }
    var showEraseConfirm by remember(device.mac) { mutableStateOf(false) }
    var showCaptureConfirm by remember(device.mac) { mutableStateOf(false) }
    var showVpnDialog by remember(device.mac) { mutableStateOf(false) }
    var captureLeft by remember(device.mac) { mutableStateOf<Int?>(null) }
    var activityMode by rememberSaveable(device.mac) { mutableStateOf("live") }
    var savedDate by rememberSaveable(device.mac) { mutableStateOf(Fmt.today()) }
    var savedDateMenu by remember { mutableStateOf(false) }
    var savedRows by remember(device.mac) { mutableStateOf<List<List<JsonElement>>?>(null) }
    var savedLoading by remember(device.mac) { mutableStateOf(false) }
    var savedError by remember(device.mac) { mutableStateOf<String?>(null) }
    var connQuery by rememberSaveable(device.mac) { mutableStateOf("") }
    var connPaused by remember(device.mac) { mutableStateOf(false) }
    var frozenFlows by remember(device.mac) { mutableStateOf<List<List<JsonElement>>?>(null) }
    var logQuery by rememberSaveable(device.mac) { mutableStateOf("") }
    var logPaused by remember(device.mac) { mutableStateOf(false) }
    var frozenLogs by remember(device.mac) { mutableStateOf<List<dev.rohitm.lookout.data.NetworkEvent>?>(null) }
    val liveDown = remember(device.mac) { mutableStateListOf<Float>() }
    val liveUp = remember(device.mac) { mutableStateListOf<Float>() }
    LaunchedEffect(device.mac, device.downBps, device.upBps, device.rateSrc, device.offline, privateOn) {
        if (privateOn || device.offline) {
            if (privateOn) { liveDown.clear(); liveUp.clear() }
        } else if (device.rateSrc != null) {
            liveDown.add((device.downBps / 1_000_000.0).toFloat())
            liveUp.add((device.upBps / 1_000_000.0).toFloat())
            while (liveDown.size > 30) liveDown.removeAt(0)
            while (liveUp.size > 30) liveUp.removeAt(0)
        }
    }

    LaunchedEffect(activityMode, savedDate, device.mac, privateOn) {
        if (activityMode != "saved" || privateOn) return@LaunchedEffect
        savedLoading = true
        savedError = null
        try {
            val day = repository.apiGet("day", mapOf("date" to savedDate))
            val devs = day["dev"] as? JsonObject
            val devObj = devs?.entries?.firstOrNull { it.key.equals(device.mac, ignoreCase = true) }?.value as? JsonObject
            val flw = devObj?.get("flw") as? JsonArray
            savedRows = flw?.mapNotNull { (it as? JsonArray)?.toList() }?.sortedByDescending { r -> r.num(0) }.orEmpty()
        } catch (e: ApiException) {
            if (e.status == 404 || e.code == "no data for that day") savedRows = emptyList()
            else savedError = repository.messageFor(e)
        } catch (e: Exception) {
            savedError = repository.messageFor(e)
        } finally {
            savedLoading = false
        }
    }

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
            link.latencyMs?.let { add("Round-trip time" to String.format(java.util.Locale.US, "%.0f ms", it)) }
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
                    IconButton(
                        onClick = { showEdit = true },
                        modifier = Modifier.size(48.dp),
                    ) {
                        Icon(Icons.Outlined.Edit, contentDescription = "Edit name and type", tint = colors.textSecondary, modifier = Modifier.size(19.dp))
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

        if (hasVpn(device) && device.fwd.isNotEmpty()) {
            item {
                Panel(modifier = Modifier.fillMaxWidth(), padding = PaddingValues(horizontal = 14.dp, vertical = 12.dp)) {
                    val list = device.fwd.joinToString(", ") { f ->
                        val proto = f.proto.uppercase().ifBlank { "Port" }
                        val range = when {
                            f.port == null -> "any port"
                            f.last != null && f.last != f.port -> "${f.port}-${f.last}"
                            else -> f.port.toString()
                        }
                        proto + " " + range + (f.upnp?.let { if (it) " (opened by an app)" else null } ?: f.name?.takeIf { it.isNotBlank() }?.let { " ($it)" } ?: "")
                    }
                    Text(
                        "Port forwards to this device stop working while it uses the VPN: $list.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.yellowText,
                    )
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
                        val rates = using.rates.mapNotNull { row ->
                            val name = row.str(0).takeIf { it.isNotBlank() } ?: return@mapNotNull null
                            val down = row.num(2)
                            val up = row.num(3)
                            if (down <= 0 && up <= 0) null else name.lowercase() to (down to up)
                        }.toMap()
                        fun rateText(name: String): String? {
                            val r = rates[name.lowercase()] ?: return null
                            return listOfNotNull(
                                if (r.first > 0) "↓ " + Fmt.rate(r.first) else null,
                                if (r.second > 0) "↑ " + Fmt.rate(r.second) else null,
                            ).joinToString(" · ").takeIf { it.isNotBlank() }
                        }
                        val rows = mutableListOf<Triple<String, String, Boolean>>()
                        activeApps.take(6).forEach { (name, count) ->
                            val sub = listOfNotNull(openCount(count), rateText(name)).joinToString(" · ")
                            rows += Triple(name, sub, false)
                        }
                        usingSites.take(4).forEach { (name, count) ->
                            val sub = listOfNotNull(openCount(count), rateText(name)).joinToString(" · ")
                            rows += Triple(name, sub, false)
                        }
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

        if (!privateOn && !device.offline) {
            item {
                Panel(modifier = Modifier.fillMaxWidth()) {
                    SectionHeader("Live traffic", note = "last minute")
                    Spacer(Modifier.height(8.dp))
                    if (liveDown.size < 2) {
                        Text(
                            "The plot fills in while this device page is open.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = colors.textSecondary,
                        )
                    } else {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                            LegendItem(colors.viz, "Download")
                            LegendItem(colors.upload, "Upload")
                        }
                        Spacer(Modifier.height(6.dp))
                        TrafficChart(
                            down = liveDown.toList(),
                            up = liveUp.toList(),
                            modifier = Modifier.fillMaxWidth(),
                            height = 120.dp,
                            ySuffix = "Mbps",
                            downColor = colors.viz,
                            upColor = colors.upload,
                        )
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
                        "traffic" to "Traffic",
                        "logs" to "Logs",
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
                            !flowsCapOk && activityMode == "live" -> Text(
                                capWhyText(caps?.flows, "Live connections are not available on this router."),
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                            else -> {
                                SegmentedChips(
                                    options = listOf("live" to "Live", "saved" to "Saved history"),
                                    selected = activityMode,
                                    onSelect = { activityMode = it; connQuery = "" },
                                    scrollable = true,
                                )
                                Spacer(Modifier.height(8.dp))
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    OutlinedTextField(
                                        value = connQuery,
                                        onValueChange = { connQuery = it },
                                        modifier = Modifier.weight(1f),
                                        placeholder = { Text("Search app, site, address or port", style = MaterialTheme.typography.bodySmall) },
                                        singleLine = true,
                                        shape = RoundedCornerShape(8.dp),
                                    )
                                    if (activityMode == "live") {
                                        TextButton(onClick = {
                                            if (connPaused) { connPaused = false; frozenFlows = null }
                                            else { connPaused = true; frozenFlows = device.flows }
                                        }) {
                                            Text(if (connPaused) "Resume" else "Pause", color = colors.blue, style = MaterialTheme.typography.labelMedium)
                                        }
                                    }
                                }
                                Spacer(Modifier.height(6.dp))
                                val q = connQuery.trim().lowercase()
                                if (activityMode == "live") {
                                    val flows = frozenFlows ?: device.flows
                                    val shown = flows.filter { flow ->
                                        q.isEmpty() || listOf(flow.str(0), flow.str(1), flow.str(4)).any { it.lowercase().contains(q) }
                                    }
                                    if (flows.isEmpty()) {
                                        Text(
                                            if (device.offline) "No connections were recorded while this device was offline."
                                            else "No open internet connections right now.",
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = colors.textSecondary,
                                        )
                                    } else if (shown.isEmpty()) {
                                        Text("No connections match that search.", style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary)
                                    } else {
                                        Text(
                                            (if (connPaused) "Paused · " else "") + shown.size + (if (shown.size == 1) " connection" else " connections"),
                                            style = MaterialTheme.typography.bodySmall,
                                            color = colors.textTertiary,
                                        )
                                        Spacer(Modifier.height(4.dp))
                                        shown.take(30).forEachIndexed { idx, flow ->
                                            val domain = flow.str(0).ifBlank { "—" }
                                            val proto = flow.str(1).uppercase()
                                            val port = flow.getOrNull(2)?.asIntOrNull() ?: 0
                                            val bytes = flow.num(3)
                                            val app = flow.str(4)
                                            Column(Modifier.padding(vertical = 8.dp)) {
                                                Row(verticalAlignment = Alignment.CenterVertically) {
                                                    Text(domain, style = MaterialTheme.typography.bodyMedium, color = colors.text, modifier = Modifier.weight(1f), maxLines = 2)
                                                    Spacer(Modifier.width(10.dp))
                                                    Text(if (flowBytesCapOk && bytes > 0) Fmt.bytes(bytes) else "—", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                                                }
                                                val sub = listOfNotNull(proto.takeIf { it.isNotBlank() }, if (port > 0) "Port $port" else null, app.takeIf { it.isNotBlank() }).joinToString(" · ").ifBlank { "—" }
                                                Text(sub, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary, modifier = Modifier.padding(top = 2.dp))
                                            }
                                            if (idx < minOf(shown.size, 30) - 1) InsetDivider()
                                        }
                                        if (shown.size > 30) {
                                            Text("Showing the first 30 connections.", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary, modifier = Modifier.padding(top = 8.dp))
                                        }
                                    }
                                } else {
                                    Row(verticalAlignment = Alignment.CenterVertically) {
                                        Text("Date", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                                        Spacer(Modifier.width(8.dp))
                                        Box {
                                            TextButton(onClick = { savedDateMenu = true }, contentPadding = PaddingValues(horizontal = 6.dp)) {
                                                Text(dateKeyLabel(savedDate), style = MaterialTheme.typography.labelLarge, color = colors.blue)
                                                Icon(Icons.Outlined.ExpandMore, null, tint = colors.textTertiary, modifier = Modifier.size(16.dp))
                                            }
                                            DropdownMenu(expanded = savedDateMenu, onDismissRequest = { savedDateMenu = false }) {
                                                val options = (listOf(Fmt.today()).plus(state.days.sortedDescending())).distinct().take(90)
                                                options.forEach { date ->
                                                    DropdownMenuItem(
                                                        text = { Text(dateKeyLabel(date), color = if (date == savedDate) colors.blue else colors.text) },
                                                        onClick = { savedDate = date; savedDateMenu = false },
                                                    )
                                                }
                                            }
                                        }
                                    }
                                    when {
                                        savedLoading -> Text("Reading saved activity…", style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary)
                                        savedError != null -> ErrorNotice(savedError!!)
                                        savedRows == null || savedRows!!.isEmpty() -> Text(
                                            "No saved connections for this day. Saved samples need per-device site lists and working flow counters on the router.",
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = colors.textSecondary,
                                        )
                                        else -> {
                                            val rows = savedRows.orEmpty().filter { row ->
                                                if (q.isEmpty()) true else listOf(row.str(1), row.str(2), row.str(3), row.str(4), row.getOrNull(5)?.toString().orEmpty())
                                                    .any { it.lowercase().contains(q) }
                                            }
                                            if (rows.isEmpty()) {
                                                Text("No saved connections match that search.", style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary)
                                            } else {
                                                Text(
                                                    "${rows.size} samples · newest first" + if (caps?.dns?.ok == false) " · needs site lists" else "",
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = colors.textTertiary,
                                                )
                                                Spacer(Modifier.height(4.dp))
                                                rows.take(40).forEachIndexed { idx, row ->
                                                    val app = row.str(1)
                                                    val host = row.str(2)
                                                    val ip = row.str(3)
                                                    val proto = row.str(4).uppercase()
                                                    val port = row.getOrNull(5)?.asIntOrNull() ?: 0
                                                    val rx = row.num(6)
                                                    val tx = row.num(7)
                                                    Column(Modifier.padding(vertical = 8.dp)) {
                                                        Row(verticalAlignment = Alignment.CenterVertically) {
                                                            Column(Modifier.weight(1f)) {
                                                                Text(host.ifBlank { ip.ifBlank { "—" } }, style = MaterialTheme.typography.bodyMedium, color = colors.text, maxLines = 2)
                                                                Text(
                                                                    listOfNotNull(
                                                                        app.takeIf { it.isNotBlank() },
                                                                        proto.takeIf { it.isNotBlank() },
                                                                        if (port > 0) "Port $port" else null,
                                                                        ip.takeIf { it.isNotBlank() && it != host },
                                                                    ).joinToString(" · ").ifBlank { "—" },
                                                                    style = MaterialTheme.typography.bodySmall,
                                                                    color = colors.textTertiary,
                                                                    modifier = Modifier.padding(top = 2.dp),
                                                                )
                                                            }
                                                            Spacer(Modifier.width(8.dp))
                                                            Column(horizontalAlignment = Alignment.End) {
                                                                if (rx > 0) Text("↓ " + Fmt.bytes(rx), style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                                                                if (tx > 0) Text("↑ " + Fmt.bytes(tx), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                                                                Text(Fmt.time(row.num(0)), style = MaterialTheme.typography.labelSmall, color = colors.textTertiary)
                                                            }
                                                        }
                                                    }
                                                    if (idx < minOf(rows.size, 40) - 1) InsetDivider()
                                                }
                                                if (rows.size > 40) {
                                                    Text("Showing the newest 40 samples.", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary, modifier = Modifier.padding(top = 6.dp))
                                                }
                                            }
                                        }
                                    }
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
                    "logs" -> {
                        val liveEvents = remember(state, device.mac) {
                            state.networkEvents()
                                .filter { it.mac.equals(device.mac, ignoreCase = true) }
                                .sortedByDescending { it.ts }
                        }
                        val sourceEvents = frozenLogs ?: liveEvents
                        val q = logQuery.trim().lowercase()
                        val events = sourceEvents.filter { q.isEmpty() || it.text.lowercase().contains(q) }
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = logQuery,
                                onValueChange = { logQuery = it },
                                modifier = Modifier.weight(1f),
                                placeholder = { Text("Search logs", style = MaterialTheme.typography.bodySmall) },
                                singleLine = true,
                                shape = RoundedCornerShape(8.dp),
                            )
                            TextButton(onClick = {
                                if (logPaused) { logPaused = false; frozenLogs = null }
                                else { logPaused = true; frozenLogs = liveEvents }
                            }) {
                                Text(if (logPaused) "Resume" else "Pause", color = colors.blue, style = MaterialTheme.typography.labelMedium)
                            }
                        }
                        Spacer(Modifier.height(6.dp))
                        if (events.isEmpty()) {
                            Text(
                                if (sourceEvents.isEmpty()) "Nothing logged for this device yet." else "No logs match that search.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.textSecondary,
                            )
                        } else {
                            events.take(50).forEachIndexed { idx, event ->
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
                                if (idx < minOf(events.size, 50) - 1) InsetDivider()
                            }
                            if (events.size > 50) {
                                Text(
                                    "Showing the newest 50 logs.",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = colors.textTertiary,
                                    modifier = Modifier.padding(top = 6.dp),
                                )
                            }
                        }
                    }
                    else -> {
                        val overviewRows = buildList {
                            add("Type" to info.headline)
                            add("Type source" to info.reason)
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
                    OutlineButton("Edit name and type", onClick = { showEdit = true }, enabled = !pending)
                    if (state.vpn?.conns?.isNotEmpty() == true || device.vpn != null) {
                        OutlineButton(
                            text = if (hasVpn(device)) "VPN · ${vpnName ?: "On"}" else "Send through VPN",
                            onClick = { showVpnDialog = true },
                            enabled = !pending,
                        )
                    }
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

    if (showEdit) {
        DeviceEditDialog(
            device = device,
            onDismiss = { showEdit = false },
            onSave = { rawName, typeKey, icon ->
                showEdit = false
                val name = cleanDeviceName(rawName)
                schedule(if (name.isBlank()) "Name reset to the automatic name" else "Saved $name") {
                    val result = repository.apiAction("rename", buildJsonObject {
                        put("mac", device.mac)
                        put("name", name)
                        typeKey?.let { put("device_type", it) }
                        icon?.let { put("icon", it) }
                    })
                    if (resultErrorCode(result) == null) repository.loadDeviceIcons()
                    result
                }
            },
        )
    }

    if (showVpnDialog) {
        val conns = state.vpn?.conns.orEmpty()
        AlertDialog(
            onDismissRequest = { showVpnDialog = false },
            containerColor = colors.card,
            titleContentColor = colors.text,
            textContentColor = colors.textSecondary,
            title = { Text("Send ${info.displayName} through") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        "Choose a VPN connection, or the normal connection. Port forwards to this device stop working while it uses a VPN.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                    Spacer(Modifier.height(4.dp))
                    val options = listOf<Pair<String?, String>>(null to "Normal connection") + conns.map { it.id to it.name.ifBlank { it.id } }
                    options.forEach { (id, label) ->
                        val selected = (device.vpn?.via ?: "") == (id ?: "")
                        Row(
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable {
                                showVpnDialog = false
                                schedule(if (id == null) "${info.displayName} uses the normal connection again" else "${info.displayName} goes through $label now") {
                                    val body = buildJsonObject {
                                        put("mac", device.mac)
                                        if (id != null) put("via", id)
                                    }
                                    repository.apiAction("vpn_device", body)
                                }
                            },
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            StatusDot(if (selected) colors.blue else colors.lineStrong, 7.dp)
                            Spacer(Modifier.width(10.dp))
                            Text(label, style = MaterialTheme.typography.bodyMedium, color = colors.text, modifier = Modifier.weight(1f))
                            if (selected) Tag("Now", Tone.Blue)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showVpnDialog = false }) { Text("Close", color = colors.textSecondary) } },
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
        Canvas(Modifier.fillMaxSize()) {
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
