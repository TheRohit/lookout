package dev.rohitm.lookout.feature.vpn

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.selectable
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material.icons.automirrored.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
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
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.Session
import dev.rohitm.lookout.data.VpnConn
import dev.rohitm.lookout.data.allDevices
import dev.rohitm.lookout.data.asStringOrNull
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.IconAction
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
import dev.rohitm.lookout.ui.theme.LookoutColors
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private data class VpnNotice(val ok: Boolean, val text: String)

private data class JobWatch(
    val connId: String,
    val name: String,
    val verb: String,
    val job: String,
    val lastBefore: String?,
)

private sealed interface VpnPrompt {
    data class TurnOff(val conn: VpnConn, val deviceCount: Int) : VpnPrompt
    data class Unassign(val conn: VpnConn, val device: ClientDevice) : VpnPrompt
    data class Restart(val conn: VpnConn) : VpnPrompt
}

private data class ConfirmSpec(val title: String, val body: String, val action: String, val danger: Boolean)

@Composable
fun VpnScreen(repository: LookoutRepository, dashboard: DashboardState) {
    val colors = LookoutTheme.colors
    val state = dashboard.state
    val session by repository.session.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var doc by remember { mutableStateOf<JsonObject?>(null) }
    var docError by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<VpnNotice?>(null) }
    var busyKey by remember { mutableStateOf<String?>(null) }
    var jobWatch by remember { mutableStateOf<JobWatch?>(null) }
    var prompt by remember { mutableStateOf<VpnPrompt?>(null) }
    var addFor by remember { mutableStateOf<VpnConn?>(null) }
    var renameFor by remember { mutableStateOf<VpnConn?>(null) }

    fun loadDoc() {
        scope.launch {
            try {
                doc = repository.apiGet("vpn")
                docError = null
            } catch (e: Exception) {
                docError = repository.messageFor(e)
            }
        }
    }

    LaunchedEffect(Unit) {
        while (isActive) {
            try {
                doc = repository.apiGet("vpn")
                docError = null
            } catch (e: Exception) {
                docError = repository.messageFor(e)
            }
            delay(10_000)
        }
    }

    LaunchedEffect(jobWatch?.job) {
        val watch = jobWatch ?: return@LaunchedEffect
        var tries = 0
        var blanks = 0
        var done = false
        while (isActive && tries < 60) {
            delay(1_200)
            tries++
            val fresh = runCatching { repository.apiGet("vpn") }.getOrNull() ?: continue
            doc = fresh
            if (fresh["job"].asStringOrNull().isNullOrBlank()) {
                blanks++
                val last = fresh["last"] as? JsonObject
                val lastId = last?.get("id").asStringOrNull()
                if (last != null && lastId != null && lastId != watch.lastBefore) {
                    val ok = (last["ok"] as? JsonPrimitive)?.booleanOrNull == true
                    notice = if (ok) VpnNotice(true, doneText(watch.verb, watch.name)) else VpnNotice(false, jobFailText(last))
                    repository.refresh()
                    done = true
                    break
                }
                if (blanks >= 4) {
                    notice = VpnNotice(true, "The router finished that change.")
                    repository.refresh()
                    done = true
                    break
                }
            } else {
                blanks = 0
            }
        }
        if (!done) notice = VpnNotice(false, "The router is still working on that change. Check the router's VPN page.")
        if (jobWatch?.job == watch.job) jobWatch = null
    }

    fun setConnection(conn: VpnConn, body: JsonObject, done: String) {
        if (busyKey != null) return
        busyKey = conn.id
        notice = null
        scope.launch {
            try {
                repository.apiAction("vpn_conn", body)
                notice = VpnNotice(true, done)
                repository.refresh()
            } catch (e: Exception) {
                notice = VpnNotice(false, vpnActionError(e, repository))
            } finally {
                busyKey = null
            }
        }
    }

    fun assign(conn: VpnConn, macs: List<String>) {
        if (macs.isEmpty() || busyKey != null) return
        busyKey = conn.id
        notice = null
        scope.launch {
            try {
                repository.apiAction(
                    "vpn_device",
                    buildJsonObject {
                        put("macs", buildJsonArray { macs.forEach { add(JsonPrimitive(it)) } })
                        put("via", conn.id)
                    },
                )
                notice = VpnNotice(
                    true,
                    if (macs.size == 1) "1 device goes through ${conn.name} now."
                    else "${macs.size} devices go through ${conn.name} now.",
                )
                repository.refresh()
            } catch (e: Exception) {
                notice = VpnNotice(false, vpnActionError(e, repository))
            } finally {
                busyKey = null
            }
        }
    }

    fun unassign(conn: VpnConn, device: ClientDevice) {
        if (busyKey != null) return
        busyKey = conn.id
        notice = null
        scope.launch {
            try {
                repository.apiAction("vpn_device", buildJsonObject { put("mac", device.mac) })
                notice = VpnNotice(true, "${device.label} uses the normal connection again.")
                repository.refresh()
            } catch (e: Exception) {
                notice = VpnNotice(false, vpnActionError(e, repository))
            } finally {
                busyKey = null
            }
        }
    }

    fun startJob(conn: VpnConn, verb: String) {
        if (busyKey != null || jobWatch != null) return
        val before = (doc?.get("last") as? JsonObject)?.get("id").asStringOrNull()
        busyKey = conn.id
        notice = null
        scope.launch {
            try {
                val reply = repository.apiAction("vpn_job", buildJsonObject { put("verb", verb); put("id", conn.id) })
                val jid = reply["job"].asStringOrNull()
                if (jid.isNullOrBlank()) {
                    notice = VpnNotice(false, "The router didn't start that change. Try again.")
                } else {
                    jobWatch = JobWatch(conn.id, conn.name, verb, jid, before)
                }
            } catch (e: Exception) {
                notice = VpnNotice(false, vpnActionError(e, repository))
            } finally {
                busyKey = null
            }
        }
    }

    fun toggle(conn: VpnConn, on: Boolean) {
        if (!on && conn.devices > 0) prompt = VpnPrompt.TurnOff(conn, conn.devices)
        else startJob(conn, if (on) "enable" else "disable")
    }

    fun setDown(conn: VpnConn, value: String) {
        setConnection(
            conn,
            buildJsonObject { put("id", conn.id); put("down", value) },
            if (value == "block") "If ${conn.name} stops, its devices have no internet."
            else "If ${conn.name} stops, its devices use the normal connection.",
        )
    }

    fun setDns(conn: VpnConn, value: Boolean) {
        setConnection(
            conn,
            buildJsonObject { put("id", conn.id); put("dns", value) },
            if (value) "DNS lookups from ${conn.name}'s devices go through the VPN."
            else "DNS lookups from ${conn.name}'s devices go through this router.",
        )
    }

    fun openRouterPage() {
        if (!openInBrowser(context, session, "/vpn")) {
            notice = VpnNotice(false, "No browser is available to open the router's VPN page. Open the router's dashboard in a browser and choose VPN.")
        }
    }

    val conns = state?.vpn?.conns.orEmpty()
    val max = state?.vpn?.max ?: 4
    val cap = state?.caps?.vpn
    val check = doc?.get("check") as? JsonObject
    val pageError = docError
    val loadError = dashboard.error
    val unavailable = cap != null && !cap.ok
    val unsupported = state != null && cap == null
    val otherTool = state?.vpn?.other == true || (check?.get("other") as? JsonPrimitive)?.booleanOrNull == true
    val byConn = state?.allDevices().orEmpty()
        .mapNotNull { d -> d.vpn?.via?.takeIf { it.isNotBlank() }?.let { it to d } }
        .groupBy({ it.first }, { it.second })

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 720.dp
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                PageHeader(
                    "VPN",
                    when {
                        state == null -> "Send chosen devices through a connection"
                        unavailable || unsupported -> "Not available on this router"
                        conns.isEmpty() -> "Send chosen devices through a connection"
                        else -> "${conns.size} of $max connections"
                    },
                )
            }

            if (state == null) {
                if (loadError != null) {
                    item { ErrorNotice(loadError, onRetry = { scope.launch { repository.refresh() } }) }
                } else {
                    item { LoadingBlock(height = 220.dp) }
                }
                return@LazyColumn
            }

            notice?.let { n ->
                item { NoticeLine(n) { notice = null } }
            }
            if (pageError != null) {
                item { ErrorNotice(pageError, onRetry = { loadDoc() }) }
            }
            if (otherTool) {
                item {
                    InfoLine("Another tool on this router also chooses the connection some devices use. Make sure it and lookout don't cover the same device.")
                }
            }

            if (unavailable || unsupported) {
                item {
                    Panel {
                        Row(verticalAlignment = Alignment.Top) {
                            Box(
                                Modifier.size(34.dp).clip(RoundedCornerShape(10.dp)).background(colors.soft),
                                contentAlignment = Alignment.Center,
                            ) {
                                Icon(Icons.Outlined.Shield, null, tint = colors.textSecondary, modifier = Modifier.size(18.dp))
                            }
                            Column(Modifier.weight(1f).padding(start = 12.dp)) {
                                Text("VPN isn't available on this router", style = MaterialTheme.typography.titleMedium, color = colors.text)
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    if (unsupported) {
                                        "This router's lookout doesn't report VPN connections. Update lookout on the router to use this page."
                                    } else {
                                        check?.get("why_text").asStringOrNull() ?: vpnCapReason(cap?.why)
                                    },
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = colors.textSecondary,
                                )
                            }
                        }
                    }
                }
                return@LazyColumn
            }

            if (conns.isEmpty()) {
                item {
                    Panel {
                        EmptyState(
                            title = "Send some devices through a VPN",
                            body = "Add a connection from your VPN provider or your own server on the router's VPN page, then choose the devices that use it here. Everything else keeps using the normal connection.",
                            icon = Icons.Outlined.Shield,
                            actionText = if (conns.size < max) "Add on router" else null,
                            onAction = if (conns.size < max) ({ openRouterPage() }) else null,
                        )
                    }
                }
            } else if (wide) {
                items(conns.chunked(2)) { pair ->
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.Top) {
                        pair.forEach { conn ->
                            VpnCard(
                                conn = conn,
                                devices = byConn[conn.id].orEmpty(),
                                busy = busyKey == conn.id || jobWatch?.connId == conn.id,
                                locked = jobWatch != null || busyKey != null,
                                pendingVerb = jobWatch?.takeIf { it.connId == conn.id }?.verb,
                                onToggle = { on -> toggle(conn, on) },
                                onDown = { v -> setDown(conn, v) },
                                onDns = { v -> setDns(conn, v) },
                                onRename = { renameFor = conn },
                                onAddDevices = { addFor = conn },
                                onRemoveDevice = { device -> prompt = VpnPrompt.Unassign(conn, device) },
                                onRestart = { prompt = VpnPrompt.Restart(conn) },
                                onOpenRouter = { openRouterPage() },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        if (pair.size == 1) Spacer(Modifier.weight(1f))
                    }
                }
            } else {
                items(conns) { conn ->
                    VpnCard(
                        conn = conn,
                        devices = byConn[conn.id].orEmpty(),
                        busy = busyKey == conn.id || jobWatch?.connId == conn.id,
                        locked = jobWatch != null || busyKey != null,
                        pendingVerb = jobWatch?.takeIf { it.connId == conn.id }?.verb,
                        onToggle = { on -> toggle(conn, on) },
                        onDown = { v -> setDown(conn, v) },
                        onDns = { v -> setDns(conn, v) },
                        onRename = { renameFor = conn },
                        onAddDevices = { addFor = conn },
                        onRemoveDevice = { device -> prompt = VpnPrompt.Unassign(conn, device) },
                        onRestart = { prompt = VpnPrompt.Restart(conn) },
                        onOpenRouter = { openRouterPage() },
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            item {
                AvailablePanel(
                    doc = doc,
                    checkError = docError != null,
                    maxReached = conns.size >= max,
                    max = max,
                    onOpenRouter = { openRouterPage() },
                )
            }

            item {
                Text(
                    if (dashboard.error != null) "Showing the last reading. The router isn't answering."
                    else "Updated " + (if (dashboard.lastUpdated > 0) Fmt.ago(dashboard.lastUpdated / 1000) else "just now"),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }

    prompt?.let { p ->
        val spec = confirmSpec(p)
        AlertDialog(
            onDismissRequest = { prompt = null },
            containerColor = colors.card,
            titleContentColor = colors.text,
            textContentColor = colors.textSecondary,
            title = { Text(spec.title, style = MaterialTheme.typography.titleLarge) },
            text = { Text(spec.body, style = MaterialTheme.typography.bodyMedium) },
            confirmButton = {
                TextButton(
                    onClick = {
                        prompt = null
                        when (p) {
                            is VpnPrompt.TurnOff -> startJob(p.conn, "disable")
                            is VpnPrompt.Unassign -> unassign(p.conn, p.device)
                            is VpnPrompt.Restart -> startJob(p.conn, "restart")
                        }
                    },
                ) {
                    Text(spec.action, color = if (spec.danger) colors.redText else colors.blue)
                }
            },
            dismissButton = {
                TextButton(onClick = { prompt = null }) { Text("Cancel", color = colors.textSecondary) }
            },
        )
    }

    addFor?.let { conn ->
        AddDevicesDialog(
            conn = conn,
            devices = state?.allDevices().orEmpty(),
            connNames = conns.associate { it.id to it.name },
            onDismiss = { addFor = null },
            onAdd = { macs ->
                addFor = null
                assign(conn, macs)
            },
        )
    }

    renameFor?.let { conn ->
        RenameDialog(
            conn = conn,
            onDismiss = { renameFor = null },
            onRename = { name ->
                renameFor = null
                setConnection(
                    conn,
                    buildJsonObject { put("id", conn.id); put("name", name) },
                    "Renamed to $name.",
                )
            },
        )
    }
}

private fun confirmSpec(prompt: VpnPrompt): ConfirmSpec = when (prompt) {
    is VpnPrompt.TurnOff -> ConfirmSpec(
        title = "Turn off ${prompt.conn.name}?",
        body = when {
            prompt.deviceCount == 0 -> "No device is using it right now. You can turn it back on here."
            prompt.conn.down == "block" -> "${prompt.deviceCount} devices are on it. While it is off they may have no internet."
            else -> "${prompt.deviceCount} devices are on it. While it is off they use the normal connection."
        },
        action = "Turn off",
        danger = true,
    )
    is VpnPrompt.Unassign -> ConfirmSpec(
        title = "Take ${prompt.device.label} off ${prompt.conn.name}?",
        body = "It will use the normal connection again. New connections it opens use the normal connection.",
        action = "Take it off",
        danger = true,
    )
    is VpnPrompt.Restart -> ConfirmSpec(
        title = if (prompt.conn.kind == "exit") "Use ${prompt.conn.server ?: prompt.conn.name} again?" else "Restart ${prompt.conn.name}?",
        body = if (prompt.conn.kind == "exit") {
            "Tailscale chooses this exit node again. Devices on it keep their internet while it comes back."
        } else {
            "The connection drops for a moment, then comes back. Devices on it keep their internet while it comes back."
        },
        action = if (prompt.conn.kind == "exit") "Use it" else "Restart",
        danger = false,
    )
}

private fun openInBrowser(context: Context, session: Session?, path: String): Boolean {
    val base = session?.baseUrl?.trimEnd('/') ?: return false
    return runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(base + path))) }.isSuccess
}

private data class ConnStatus(val label: String, val color: Color, val note: String?)

private fun statusOf(conn: VpnConn, colors: LookoutColors): ConnStatus {
    if (conn.enabled == false || conn.state == "off") return ConnStatus("Turned off", colors.textTertiary, null)
    return when (conn.state) {
        "up" -> ConnStatus(if (conn.kind == "exit") "In use" else "Connected", colors.greenText, null)
        "connecting" -> ConnStatus("Connecting", colors.yellowText, "Saved, waiting for the other end to answer.")
        "stalled" -> ConnStatus(
            "Not answering",
            colors.redText,
            if (conn.kind == "exit") "Tailscale says this exit node is offline." else "It is up but has not answered for a while.",
        )
        "needs_firewall" -> ConnStatus(
            "Firewall change needed",
            colors.redText,
            "The firewall doesn't let your home network out through this connection yet. Restart it, or finish the change on the router's VPN page.",
        )
        "missing" -> ConnStatus(
            "WireGuard is missing",
            colors.redText,
            "WireGuard is no longer installed, as a firmware upgrade can leave it. Reinstall it on the router's VPN page.",
        )
        "down" -> ConnStatus("Not connected", colors.redText, conn.why?.let { vpnWhyText(it) })
        else -> ConnStatus(conn.state.replaceFirstChar { it.uppercase() }, colors.textSecondary, null)
    }
}

private fun vpnWhyText(why: String): String? = when (why) {
    "ts_off" -> "Tailscale isn't running on this router. Sign in again in remote access."
    "other_exit" -> "Another exit node is chosen in Tailscale."
    "not_set" -> "This exit node isn't chosen in Tailscale any more."
    else -> null
}

private fun kindLabel(conn: VpnConn): String = when (conn.kind) {
    "wireguard" -> "WireGuard"
    "tunnel" -> "Tunnel"
    "exit" -> "Tailscale exit node"
    else -> "VPN"
}

private fun metaLine(conn: VpnConn): String {
    val where = conn.server?.takeIf { it.isNotBlank() } ?: conn.dev?.takeIf { it.isNotBlank() }
    val outside = if (!conn.owned) "set up outside lookout" else null
    return listOfNotNull(kindLabel(conn), where, outside).joinToString(" · ")
}

private fun vpnCapReason(why: String?): String = when (why) {
    "ap_mode" -> "This router is set up as an access point. The main router handles VPN for devices."
    "needs_nftables" -> "Sending single devices through a VPN needs the nftables firewall (OpenWrt 24.10 or newer). This router uses a different firewall."
    "vendor_firmware" -> "This router's firmware replaces the firewall lookout needs, so lookout can't send devices through a VPN here."
    "marks_in_use" -> "Another tool on this router is using the firewall marks lookout needs to send devices through a VPN."
    else -> "This router can't send devices through a VPN."
}

private fun pendingLabel(verb: String?): String = when (verb) {
    "enable" -> "Turning on"
    "disable" -> "Turning off"
    "restart" -> "Restarting"
    "remove" -> "Removing"
    else -> "Working"
}

private fun doneText(verb: String, name: String): String = when (verb) {
    "enable" -> "$name is on."
    "disable" -> "$name is off."
    "restart" -> "$name restarted."
    else -> "Done."
}

private fun jobFailText(last: JsonObject): String {
    val steps = (last["steps"] as? JsonArray)?.mapNotNull { it as? JsonObject }.orEmpty()
    val failed = steps.firstOrNull { it["status"].asStringOrNull() == "failed" }
    val detail = failed?.get("detail").asStringOrNull()
    if (!detail.isNullOrBlank()) return detail
    return when (val code = last["error"].asStringOrNull()) {
        "consent" -> "Tick each change that asks for your OK on the router's VPN page, then try again."
        "offline" -> "Couldn't reach the package server. Check the router's internet connection, then try again."
        "no_pkg" -> "Your firmware's package list doesn't include WireGuard."
        "no_space" -> "There isn't enough free storage for WireGuard. Free up space, then try again."
        "install" -> "Couldn't install WireGuard. Check the router's internet connection and try again."
        "no_proto" -> "The router's network didn't pick up WireGuard after the restart. Restart the router, then try again."
        "firewall" -> "The firewall didn't accept the change, so lookout put it back as it was."
        "outside" -> "lookout doesn't restart a tunnel that was set up outside it. Start it where it was set up."
        "clock" -> "The router's clock isn't set yet. Try again in a minute."
        "tunnel_gone" -> "This tunnel isn't on the router any more."
        "busy" -> "Another VPN change is running on the router. Wait for it to finish."
        null, "" -> "The change stopped part way. Try again."
        else -> if (code.isEmpty()) "The change stopped part way. Try again." else "The change stopped part way. Try again."
    }
}

private fun vpnActionError(e: Throwable, repository: LookoutRepository): String {
    val code = (e as? ApiException)?.code
    return when (code) {
        "vpn_gone" -> "That connection is no longer on the router."
        "vpn_not_ready" -> "This connection needs its firewall change or WireGuard first. Finish it on the router's VPN page."
        "vpn_full" -> "This router can't take another VPN device or connection."
        "busy" -> "Another VPN change is running on the router. Wait for it to finish."
        "name" -> "That name can't be used. Use letters or digits, up to 32 characters, without quotes."
        "dns4" -> "This connection has no DNS server address, so lookups can't go through it."
        "down" -> "That choice isn't one this router takes."
        "mac" -> "That device's address wasn't accepted. Try again."
        "macs" -> "That list of devices wasn't accepted. Try again."
        "outside" -> "lookout doesn't restart a tunnel that was set up outside it. Start it where it was set up."
        "exit" -> "That exit node can't be used."
        "exit_one" -> "Another connection already uses a Tailscale exit node."
        "dev" -> "That tunnel is already in use here, or isn't on this router any more."
        "consent" -> "Tick each change that asks for your OK on the router's VPN page."
        "vendor_firmware" -> "This router's firmware doesn't accept VPN changes from lookout."
        "ap_mode" -> "This router is an access point. The main router handles VPN for devices."
        "vpn_unsupported" -> "This router's firewall can't send devices through a VPN."
        else -> repository.messageFor(e)
    }
}

@Composable
private fun NoticeLine(notice: VpnNotice, onDismiss: () -> Unit) {
    val colors = LookoutTheme.colors
    val tone = if (notice.ok) colors.green else colors.red
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(tone.copy(alpha = 0.09f))
            .border(1.dp, tone.copy(alpha = 0.28f), RoundedCornerShape(10.dp))
            .padding(start = 12.dp, top = 6.dp, bottom = 6.dp, end = 4.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            if (notice.ok) Icons.Outlined.Check else Icons.Outlined.ErrorOutline,
            null,
            tint = if (notice.ok) colors.greenText else colors.redText,
            modifier = Modifier.size(18.dp),
        )
        Text(
            notice.text,
            style = MaterialTheme.typography.bodySmall,
            color = if (notice.ok) colors.greenText else colors.redText,
            modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
        )
        IconAction(Icons.Outlined.Close, "Dismiss", onDismiss, tint = colors.textTertiary)
    }
}

@Composable
private fun InfoLine(text: String) {
    val colors = LookoutTheme.colors
    Row(Modifier.fillMaxWidth().padding(horizontal = 2.dp), verticalAlignment = Alignment.Top) {
        Icon(Icons.Outlined.Info, null, tint = colors.textTertiary, modifier = Modifier.size(15.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary, modifier = Modifier.padding(start = 7.dp))
    }
}

@Composable
private fun ChoiceChips(
    options: List<Pair<String, String>>,
    selected: String,
    enabled: Boolean,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        options.forEach { (key, label) ->
            val on = key == selected
            Box(
                modifier = Modifier
                    .height(48.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (on) colors.soft else Color.Transparent)
                    .border(1.dp, if (on) colors.lineStrong else Color.Transparent, RoundedCornerShape(8.dp))
                    .selectable(selected = on, enabled = enabled, role = Role.Tab) { onSelect(key) }
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    label,
                    style = MaterialTheme.typography.labelLarge,
                    color = when {
                        !enabled -> colors.textTertiary
                        on -> colors.text
                        else -> colors.textSecondary
                    },
                    fontWeight = if (on) FontWeight.Medium else FontWeight.Normal,
                )
            }
        }
    }
}

@Composable
private fun VpnCard(
    conn: VpnConn,
    devices: List<ClientDevice>,
    busy: Boolean,
    locked: Boolean,
    pendingVerb: String?,
    onToggle: (Boolean) -> Unit,
    onDown: (String) -> Unit,
    onDns: (Boolean) -> Unit,
    onRename: () -> Unit,
    onAddDevices: () -> Unit,
    onRemoveDevice: (ClientDevice) -> Unit,
    onRestart: () -> Unit,
    onOpenRouter: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    var showAll by remember(conn.id) { mutableStateOf(false) }
    val status = statusOf(conn, colors)
    val on = conn.enabled && conn.state != "off"
    val canRestart = on && (conn.owned || conn.kind == "exit")
    val shown = if (showAll) devices else devices.take(4)
    val blocked = busy || locked

    Panel(modifier = modifier) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        conn.name.ifBlank { "VPN" },
                        style = MaterialTheme.typography.titleMedium,
                        color = colors.text,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    IconAction(Icons.Outlined.Edit, "Rename ${conn.name}", onRename, enabled = !blocked)
                }
                Text(
                    metaLine(conn),
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            if (busy || pendingVerb != null) {
                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 1.8.dp, color = colors.textSecondary)
                Spacer(Modifier.width(8.dp))
            }
            Switch(checked = on, onCheckedChange = onToggle, enabled = !blocked)
        }

        Row(Modifier.padding(top = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            if (pendingVerb != null) {
                StatusDot(colors.yellow, 7.dp)
                Spacer(Modifier.width(6.dp))
                Text(pendingLabel(pendingVerb) + "…", style = MaterialTheme.typography.bodySmall, color = colors.yellowText)
            } else {
                StatusDot(status.color, 7.dp)
                Spacer(Modifier.width(6.dp))
                Text(
                    status.label,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (status.color == colors.textTertiary) colors.textSecondary else status.color,
                )
            }
        }
        status.note?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary, modifier = Modifier.padding(top = 4.dp))
        }

        Spacer(Modifier.height(8.dp))
        InsetDivider()

        if (conn.kind == "wireguard") {
            KeyValueRow("Last handshake", if (conn.handshake != null) Fmt.ago(conn.handshake) else "None yet")
        }
        when (conn.kind) {
            "exit" -> conn.server?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Exit node", it) }
            "tunnel" -> conn.dev?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Interface", it, mono = true) }
            else -> conn.server?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Server", it) }
        }
        conn.endpoint?.takeIf { it.isNotBlank() && it != conn.server }?.let { KeyValueRow("Endpoint", it, mono = true) }
        conn.ip4?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Address", it, mono = true) }
        val hasRate = conn.kind != "exit" && ((conn.downBps ?: 0) > 0 || (conn.upBps ?: 0) > 0)
        if (hasRate) {
            val downParts = Fmt.rateParts(conn.downBps ?: 0)
            val upParts = Fmt.rateParts(conn.upBps ?: 0)
            KeyValueRow("Now", "↓ " + downParts.first + downParts.second + "   ↑ " + upParts.first + upParts.second)
        }
        if (conn.kind != "exit" && (conn.rxBytes != null || conn.txBytes != null)) {
            KeyValueRow("Traffic", "↓ " + Fmt.bytes(conn.rxBytes) + "   ↑ " + Fmt.bytes(conn.txBytes))
        }
        if (on && conn.since != null) {
            KeyValueRow(if (conn.kind == "exit") "In use" else "Up since", Fmt.ago(conn.since))
        }

        Spacer(Modifier.height(10.dp))
        Text("If this VPN stops", style = MaterialTheme.typography.labelLarge, color = colors.textSecondary)
        Spacer(Modifier.height(6.dp))
        ChoiceChips(
            options = listOf("block" to "No internet", "direct" to "Normal connection"),
            selected = conn.down,
            enabled = !blocked,
            onSelect = { if (it != conn.down) onDown(it) },
        )

        Row(Modifier.fillMaxWidth().padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("DNS through the VPN", style = MaterialTheme.typography.titleSmall, color = colors.text)
                Text(
                    when {
                        conn.dns4.isEmpty() -> "This connection has no DNS server address, so lookups stay on this router."
                        conn.dns -> conn.dns4.joinToString(", ")
                        else -> "Lookups go through this router, so app names and ad blocking keep working."
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                )
            }
            Spacer(Modifier.width(8.dp))
            Switch(
                checked = conn.dns && conn.dns4.isNotEmpty(),
                onCheckedChange = onDns,
                enabled = conn.dns4.isNotEmpty() && !blocked,
            )
        }

        Spacer(Modifier.height(10.dp))
        InsetDivider()
        Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Devices", style = MaterialTheme.typography.titleSmall, color = colors.text)
            Spacer(Modifier.width(6.dp))
            Text(conn.devices.toString(), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
            Spacer(Modifier.weight(1f))
            TextButton(onClick = onAddDevices, enabled = !blocked, contentPadding = PaddingValues(horizontal = 4.dp)) {
                Text("Add devices", style = MaterialTheme.typography.labelMedium, color = if (blocked) colors.textTertiary else colors.blue)
            }
        }
        if (devices.isEmpty()) {
            Text(
                when {
                    conn.devices <= 0 -> "No device uses this connection yet."
                    conn.devices == 1 -> "The device on it isn't online now."
                    else -> "The ${conn.devices} devices on it aren't online now."
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(vertical = 6.dp),
            )
        } else {
            shown.forEach { device ->
                VpnDeviceRow(device, conn, onRemove = { onRemoveDevice(device) }, enabled = !blocked)
            }
            if (devices.size > shown.size) {
                TextButton(onClick = { showAll = true }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                    Text("Show ${devices.size - shown.size} more", style = MaterialTheme.typography.labelMedium, color = colors.blue)
                }
            }
            if (conn.devices > devices.size) {
                Text(
                    "${conn.devices - devices.size} more not seen lately.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }

        Row(
            Modifier.fillMaxWidth().padding(top = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            if (canRestart) {
                OutlineButton(
                    text = if (conn.kind == "exit") "Use again" else "Restart",
                    onClick = onRestart,
                    icon = Icons.Outlined.Refresh,
                    enabled = !blocked,
                )
            }
            TextButton(onClick = onOpenRouter, contentPadding = PaddingValues(horizontal = 6.dp)) {
                Icon(Icons.AutoMirrored.Outlined.OpenInNew, null, tint = colors.blue, modifier = Modifier.size(14.dp))
                Spacer(Modifier.width(5.dp))
                Text("Open on router", style = MaterialTheme.typography.labelMedium, color = colors.blue)
            }
        }
    }
}

@Composable
private fun VpnDeviceRow(device: ClientDevice, conn: VpnConn, onRemove: () -> Unit, enabled: Boolean) {
    val colors = LookoutTheme.colors
    val state = device.vpn?.state
    val meta = buildList {
        device.ip4?.takeIf { it.isNotBlank() }?.let { add(it) }
        if (device.offline) add("offline")
        when (state) {
            "blocked" -> add("No internet")
            "direct" -> add("Normal connection")
        }
        if (device.fwd.isNotEmpty()) {
            add(
                if (device.fwd.size == 1) {
                    val f = device.fwd.first()
                    val p = f.port?.let { if (f.last != null && f.last != it) "$it-$f.last" else "$it" } ?: "any"
                    f.proto.uppercase().ifBlank { "port" } + " " + p + " stops on VPN"
                } else "${device.fwd.size} port forwards stop on VPN"
            )
        }
    }.joinToString(" · ")
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        DeviceAvatar(device, 28.dp)
        Spacer(Modifier.width(9.dp))
        Column(Modifier.weight(1f)) {
            Text(device.label, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (meta.isNotBlank()) {
                Text(
                    meta,
                    style = MaterialTheme.typography.bodySmall,
                    color = if (state == "blocked") colors.redText else colors.textTertiary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        IconAction(Icons.Outlined.Close, "Take ${device.label} off ${conn.name}", onRemove, tint = colors.textTertiary, enabled = enabled)
    }
}

@Composable
private fun AvailablePanel(
    doc: JsonObject?,
    checkError: Boolean,
    maxReached: Boolean,
    max: Int,
    onOpenRouter: () -> Unit,
) {
    val colors = LookoutTheme.colors
    val check = doc?.get("check") as? JsonObject
    val blocked = (check?.get("ok") as? JsonPrimitive)?.booleanOrNull == false
    Panel {
        SectionHeader("Available on this router")
        Spacer(Modifier.height(8.dp))

        val page = doc
        if (page == null) {
            Text(
                when {
                    checkError -> "Couldn't check what else this router offers. The connections above still work."
                    else -> "Checking this router…"
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
            return@Panel
        }

        if (blocked) {
            Text(
                check?.get("why_text").asStringOrNull() ?: "This router can't take a VPN connection right now.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        } else {
            val tunnels = (page["tunnels"] as? JsonArray)?.mapNotNull { it as? JsonObject }
            when {
                tunnels == null -> Text("Looking for tunnels on this router…", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                tunnels.isEmpty() -> Text("No tunnel found on this router yet.", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                else -> tunnels.forEachIndexed { index, tunnel ->
                    if (index > 0) InsetDivider(Modifier.padding(vertical = 6.dp))
                    TunnelRow(tunnel)
                }
            }

            val ts = page["ts"] as? JsonObject
            if (ts != null) {
                val tsState = ts["state"].asStringOrNull()
                val used = (ts["used"] as? JsonPrimitive)?.booleanOrNull == true
                val nodes = (ts["nodes"] as? JsonArray)?.size ?: 0
                val line = when {
                    tsState == "ready" && used -> "An exit node is already chosen for the whole router."
                    tsState == "ready" && nodes > 0 -> if (nodes == 1) "1 exit node in your Tailscale network." else "$nodes exit nodes in your Tailscale network."
                    tsState == "ready" -> "No exit node is in your Tailscale network yet."
                    tsState == "none" -> "Tailscale isn't set up on this router."
                    tsState == "off" -> "Tailscale isn't running on this router."
                    tsState == "outside" -> "Tailscale on this router was set up outside lookout."
                    else -> null
                }
                if (line != null) {
                    Spacer(Modifier.height(10.dp))
                    InsetDivider()
                    Spacer(Modifier.height(8.dp))
                    Text("Tailscale exit node", style = MaterialTheme.typography.titleSmall, color = colors.text)
                    Text(line, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                }
            }
        }

        Spacer(Modifier.height(10.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                if (maxReached) {
                    "All $max connections are in use. Remove one on the router's VPN page to add another."
                } else {
                    "Adding or removing a connection changes the router's network and firewall, so it stays on the router's VPN page."
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.weight(1f),
            )
            if (!blocked && !maxReached) {
                TextButton(onClick = onOpenRouter, contentPadding = PaddingValues(horizontal = 6.dp)) {
                    Text("Add on router", style = MaterialTheme.typography.labelMedium, color = colors.blue)
                }
            }
        }
    }
}

@Composable
private fun TunnelRow(tunnel: JsonObject) {
    val colors = LookoutTheme.colors
    val dev = tunnel["dev"].asStringOrNull() ?: "Tunnel"
    val kind = if (tunnel["kind"].asStringOrNull() == "wireguard") "WireGuard" else "Tunnel"
    val up = (tunnel["up"] as? JsonPrimitive)?.booleanOrNull == true
    val ok = (tunnel["ok"] as? JsonPrimitive)?.booleanOrNull != false
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(dev, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                if (ok) "$kind · " + (if (up) "Running" else "Not running now") else tunnelWhy(tunnel["why"].asStringOrNull()),
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        if (!ok) Tag("Can't be used", Tone.Red)
    }
}

private fun tunnelWhy(why: String?): String = when (why) {
    "not_p2p" -> "It needs a gateway address, so devices can't go through it."
    "server" -> "It lets other devices in, so it isn't a way out to the internet."
    else -> "lookout can't send devices through it."
}

@Composable
private fun AddDevicesDialog(
    conn: VpnConn,
    devices: List<ClientDevice>,
    connNames: Map<String, String>,
    onDismiss: () -> Unit,
    onAdd: (List<String>) -> Unit,
) {
    val colors = LookoutTheme.colors
    var selected by remember(conn.id) { mutableStateOf(setOf<String>()) }
    val candidates = devices
        .filter { it.vpn?.via != conn.id }
        .sortedWith(compareBy<ClientDevice> { it.offline }.thenBy { it.label.lowercase() })

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.card,
        titleContentColor = colors.text,
        textContentColor = colors.textSecondary,
        title = { Text("Add devices to ${conn.name}", style = MaterialTheme.typography.titleLarge) },
        text = {
            if (candidates.isEmpty()) {
                Text("Every device already uses ${conn.name}.", style = MaterialTheme.typography.bodyMedium)
            } else {
                LazyColumn(Modifier.heightIn(max = 380.dp)) {
                    items(candidates) { device ->
                        val checked = selected.contains(device.mac)
                        val from = device.vpn?.via?.takeIf { it.isNotBlank() }?.let { connNames[it] }
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    selected = if (checked) selected - device.mac else selected + device.mac
                                }
                                .padding(vertical = 2.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Checkbox(
                                checked = checked,
                                onCheckedChange = { on ->
                                    selected = if (on) selected + device.mac else selected - device.mac
                                },
                            )
                            Column(Modifier.weight(1f)) {
                                Text(
                                    device.label,
                                    style = MaterialTheme.typography.titleSmall,
                                    color = colors.text,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                val meta = listOfNotNull(
                                    device.ip4?.takeIf { it.isNotBlank() },
                                    if (device.offline) "offline" else null,
                                    if (from != null) "moves from $from" else null,
                                    if (device.blocked) "blocked" else null,
                                ).joinToString(" · ")
                                if (meta.isNotBlank()) {
                                    Text(meta, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onAdd(selected.toList()) }, enabled = selected.isNotEmpty()) {
                Text(
                    if (selected.isEmpty()) "Add devices" else "Add ${selected.size} device" + (if (selected.size == 1) "" else "s"),
                    color = if (selected.isEmpty()) colors.textTertiary else colors.blue,
                )
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = colors.textSecondary) } },
    )
}

@Composable
private fun RenameDialog(conn: VpnConn, onDismiss: () -> Unit, onRename: (String) -> Unit) {
    val colors = LookoutTheme.colors
    var name by remember(conn.id) { mutableStateOf(conn.name) }
    val trimmed = name.trim()
    val valid = trimmed.isNotEmpty() && trimmed.length <= 32 && !trimmed.contains("'")

    AlertDialog(
        onDismissRequest = onDismiss,
        containerColor = colors.card,
        titleContentColor = colors.text,
        textContentColor = colors.textSecondary,
        title = { Text("Rename ${conn.name}", style = MaterialTheme.typography.titleLarge) },
        text = {
            Column {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(32) },
                    singleLine = true,
                    isError = !valid && name.isNotEmpty(),
                    label = { Text("Connection name") },
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "The name shows here and on each device that uses it.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 6.dp),
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { onRename(trimmed) }, enabled = valid && trimmed != conn.name) {
                Text("Rename", color = if (valid && trimmed != conn.name) colors.blue else colors.textTertiary)
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel", color = colors.textSecondary) } },
    )
}