package dev.rohitm.lookout.feature.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Block
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Key
import androidx.compose.material.icons.outlined.Logout
import androidx.compose.material.icons.outlined.OpenInNew
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import dev.rohitm.lookout.R
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.BuildConfig
import dev.rohitm.lookout.ui.components.LookoutWordmark
import dev.rohitm.lookout.data.AdblockInfo
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.DnsInfo
import dev.rohitm.lookout.data.FeatureFlags
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.Session
import dev.rohitm.lookout.data.SyncInfo
import dev.rohitm.lookout.data.allDevices
import dev.rohitm.lookout.data.num
import dev.rohitm.lookout.data.str
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.KeyValueRow
import dev.rohitm.lookout.ui.components.MonoText
import dev.rohitm.lookout.ui.components.OutlineButton
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.PrimaryButton
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.StatusDot
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.components.UsageBar
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import java.util.Locale

/* ---------- shared pieces ---------- */

@Composable
internal fun SettingsNoticeBanner(notice: SectionNotice?) {
    if (notice == null) return
    val colors = LookoutTheme.colors
    val fg = when (notice.tone) {
        NoticeTone.Success -> colors.greenText
        NoticeTone.Warning -> colors.yellowText
        NoticeTone.Failure -> colors.redText
    }
    val base = when (notice.tone) {
        NoticeTone.Success -> colors.green
        NoticeTone.Warning -> colors.yellow
        NoticeTone.Failure -> colors.red
    }
    val fill = base.copy(alpha = 0.10f)
    val edge = base.copy(alpha = 0.28f)
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(fill)
            .border(1.dp, edge, RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 9.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            when (notice.tone) {
                NoticeTone.Success -> Icons.Outlined.CheckCircle
                NoticeTone.Warning -> Icons.Outlined.ErrorOutline
                NoticeTone.Failure -> Icons.Outlined.ErrorOutline
            },
            null,
            tint = fg,
            modifier = Modifier.size(17.dp),
        )
        Text(
            notice.text,
            style = MaterialTheme.typography.bodySmall,
            color = fg,
            modifier = Modifier.weight(1f).padding(start = 8.dp),
        )
    }
}

@Composable
internal fun SettingsLoadingRow(text: String) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 1.8.dp, color = colors.textSecondary)
        Spacer(Modifier.width(10.dp))
        Text(text, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
    }
}

@Composable
internal fun SettingsSwitchRow(
    title: String,
    description: String?,
    checked: Boolean,
    enabled: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f).padding(end = 12.dp)) {
            Text(
                title,
                style = MaterialTheme.typography.bodyMedium,
                color = if (enabled) colors.text else colors.textSecondary,
            )
            if (!description.isNullOrBlank()) {
                Text(description, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
            }
        }
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            enabled = enabled,
            modifier = Modifier.semantics { contentDescription = title },
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color.White,
                checkedTrackColor = colors.blue,
                checkedBorderColor = colors.blue,
                uncheckedThumbColor = colors.textSecondary,
                uncheckedTrackColor = colors.soft,
                uncheckedBorderColor = colors.lineStrong,
            ),
        )
    }
}

@Composable
internal fun SettingsMeterRow(label: String, value: String, fraction: Float?) {
    val colors = LookoutTheme.colors
    Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(label, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, modifier = Modifier.weight(1f))
            Text(
                value,
                style = MaterialTheme.typography.bodyMedium,
                color = colors.text,
                fontWeight = FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (fraction != null) {
            Spacer(Modifier.height(6.dp))
            UsageBar(fraction, color = settingsBarColor(fraction))
        }
    }
}

@Composable
private fun settingsBarColor(fraction: Float): Color {
    val colors = LookoutTheme.colors
    return when {
        fraction >= 0.9f -> colors.red
        fraction >= 0.75f -> colors.yellow
        else -> colors.blue
    }
}

@Composable
internal fun SettingsLinkRow(label: String, external: Boolean = true, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .clickable(onClick = onClick)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = colors.blue, modifier = Modifier.weight(1f))
        Icon(if (external) Icons.Outlined.OpenInNew else Icons.Outlined.ChevronRight, null, tint = colors.blue, modifier = Modifier.size(15.dp))
    }
}

private fun thousands(value: Long): String = String.format(Locale.getDefault(), "%,d", value)

private fun connectionsText(count: Int): String =
    if (count == 1) "1 connection" else "$count connections"

/* ---------- 1. Connection ---------- */

@Composable
internal fun ConnectionPanel(
    session: Session?,
    routerName: String?,
    model: String?,
    notice: SectionNotice?,
    onSignOut: () -> Unit,
) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    Panel {
        KeyValueRow("Router", routerName?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("Model", model?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow(
            "Address",
            session?.baseUrl?.removePrefix("http://")?.removePrefix("https://")?.takeIf { it.isNotBlank() } ?: "—",
        )
        Spacer(Modifier.height(4.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.Key, null, tint = colors.textTertiary, modifier = Modifier.size(15.dp))
            Spacer(Modifier.width(7.dp))
            Text(
                "Signed in with an access key",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        Spacer(Modifier.height(12.dp))
        InsetDivider()
        Spacer(Modifier.height(10.dp))
        Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
            OutlineButton("Sign out", onClick = onSignOut, icon = Icons.Outlined.Logout, danger = true)
        }
    }
}

@Composable
internal fun AppearancePanel(
    theme: String,
    onTheme: (String) -> Unit,
    notice: SectionNotice? = null,
) {
    val colors = LookoutTheme.colors
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    Panel {
        Text("Theme", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(4.dp))
        Text(
            "Dark is the router dashboard's default. System follows this device.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        Spacer(Modifier.height(10.dp))
        SegmentedChips(
            options = listOf("system" to "System", "light" to "Light", "dark" to "Dark"),
            selected = theme,
            onSelect = onTheme,
        )
    }
}

@Composable
internal fun DnsProviderPanel(
    dns: DnsInfo?,
    pending: String?,
    busy: Boolean,
    notice: SectionNotice?,
    onProvider: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    val upstream = dns?.upstream ?: return
    val selected = pending ?: upstream.provider
    val labels = mapOf("google" to "Google", "cloudflare" to "Cloudflare", "isp" to "Provider's own")
    val current = labels[upstream.provider] ?: upstream.provider?.replaceFirstChar { it.uppercase() } ?: "Not reported"
    Panel {
        Text("DNS provider", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(4.dp))
        Text(
            if (upstream.editable) "The DNS servers the router uses for every device. Changing them restarts DNS for a few seconds."
            else "Chosen on the router or by this firmware; shown here for reference.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        Spacer(Modifier.height(10.dp))
        if (upstream.editable) {
            SegmentedChips(
                options = listOf("google" to "Google", "cloudflare" to "Cloudflare", "isp" to "Provider's own"),
                selected = selected ?: "",
                onSelect = { if (!busy && it != upstream.provider) onProvider(it) },
                scrollable = true,
            )
        } else {
            KeyValueRow("Provider", current)
        }
    }
}

/* ---------- 2. Router ---------- */

@Composable
internal fun RouterPanel(
    state: LookoutState?,
    dashboard: DashboardState,
    onRetry: () -> Unit,
) {
    val colors = LookoutTheme.colors
    if (state == null) {
        if (dashboard.error != null) {
            ErrorNotice(dashboard.error, onRetry = onRetry)
        } else {
            Panel { SettingsLoadingRow("Reading the router…") }
        }
        return
    }
    val router = state.router
    if (router == null) {
        Panel {
            Text(
                "This router doesn't report its details.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
            )
        }
        return
    }

    Panel {
        KeyValueRow("Model", router.model?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("Chip", router.soc?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("Firmware", router.firmware?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("Kernel", router.kernel?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("Uptime", Fmt.uptime(router.uptimeSeconds))
    }

    Spacer(Modifier.height(12.dp))
    val wan = state.wan
    Panel {
        Text("Internet", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(2.dp))
        KeyValueRow(
            "Status",
            when {
                wan == null -> "Not reported"
                wan.up -> "Connected"
                else -> "No internet"
            },
            valueColor = if (wan != null && !wan.up) colors.redText else null,
        )
        KeyValueRow("Provider", wan?.isp?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("WAN protocol", wan?.proto?.uppercase(Locale.US)?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("Gateway", wan?.gateway?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("IPv4 address", wan?.ip4?.takeIf { it.isNotBlank() } ?: "—")
        KeyValueRow("IPv6 address", wan?.ip6?.takeIf { it.isNotBlank() } ?: "—")
    }

    Spacer(Modifier.height(12.dp))
    Panel {
        Text("Local network", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(2.dp))
        val segments = state.lan?.segments.orEmpty()
        if (segments.isEmpty()) {
            KeyValueRow("LAN address", "Not reported")
        } else {
            segments.forEachIndexed { index, segment ->
                if (index > 0) InsetDivider(Modifier.padding(vertical = 6.dp))
                KeyValueRow("Address", segment.ip4?.takeIf { it.isNotBlank() } ?: "—")
                KeyValueRow("Network", segment.cidr4?.takeIf { it.isNotBlank() } ?: "—")
                KeyValueRow("Interface", segment.ifname?.takeIf { it.isNotBlank() } ?: "—")
            }
        }
    }

    Spacer(Modifier.height(12.dp))
    Panel {
        Text("Resources", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(2.dp))
        val cpu = router.cpuPct
        val load = router.load1
        SettingsMeterRow(
            label = "Processor",
            value = listOfNotNull(
                cpu?.let { Fmt.percent(it) + " busy" },
                load?.let { "load " + String.format(Locale.US, "%.2f", it) },
            ).joinToString(", ").ifBlank { "—" },
            fraction = cpu?.let { (it / 100.0).toFloat() },
        )
        val total = router.memTotalBytes
        val avail = router.memAvailBytes
        val used = if (total != null && avail != null) total - avail else null
        SettingsMeterRow(
            label = "Memory",
            value = if (used != null && total != null) Fmt.bytes(used) + " of " + Fmt.bytes(total) else "—",
            fraction = if (total != null && total > 0 && used != null) used.toFloat() / total else null,
        )
        KeyValueRow(
            "Temperature",
            router.tempC?.let { String.format(Locale.US, "%.0f °C", it) } ?: "—",
        )
        val connCount = router.conntrack?.count
        val connMax = router.conntrack?.max
        if (connCount != null && connMax != null && connMax > 0) {
            SettingsMeterRow(
                label = "Connections",
                value = thousands(connCount.toLong()) + " of " + thousands(connMax.toLong()),
                fraction = connCount.toFloat() / connMax,
            )
        } else {
            KeyValueRow("Connections", connCount?.let { thousands(it.toLong()) } ?: "—")
        }
        if (router.storage.isEmpty()) {
            KeyValueRow("Storage", "Not reported")
        } else {
            router.storage.forEach { store ->
                val storeTotal = store.totalBytes
                val free = store.freeBytes
                val label = when (store.role) {
                    "data" -> "Storage"
                    "run" -> "RAM workspace"
                    else -> store.role?.takeIf { it.isNotBlank() } ?: store.path ?: "Storage"
                }
                SettingsMeterRow(
                    label = label,
                    value = if (free != null && storeTotal != null) {
                        Fmt.bytes(free) + " free of " + Fmt.bytes(storeTotal)
                    } else {
                        "—"
                    },
                    fraction = if (storeTotal != null && storeTotal > 0 && free != null) {
                        (storeTotal - free).toFloat() / storeTotal
                    } else {
                        null
                    },
                )
            }
        }
        Spacer(Modifier.height(10.dp))
        InsetDivider()
        Spacer(Modifier.height(10.dp))
        Text("lookout itself", style = MaterialTheme.typography.titleSmall, color = colors.text)
        Spacer(Modifier.height(2.dp))
        val self = router.self
        if (self == null) {
            KeyValueRow("Footprint", "Not reported")
        } else {
            KeyValueRow("Memory in use", Fmt.bytes(self.collectorRssBytes))
            KeyValueRow("Saved data", Fmt.bytes(self.dataBytes))
            KeyValueRow("Working files", Fmt.bytes(self.runBytes))
            val written = self.writtenTodayBytes
            val budget = self.writeBudgetBytes
            SettingsMeterRow(
                label = "Written today",
                value = if (written != null && budget != null) {
                    Fmt.bytes(written) + " of " + Fmt.bytes(budget)
                } else {
                    Fmt.bytes(written)
                },
                fraction = if (written != null && budget != null && budget > 0) {
                    written.toFloat() / budget
                } else {
                    null
                },
            )
        }
    }
}

/* ---------- 3. Updates ---------- */

@Composable
internal fun UpdatesPanel(
    update: Async<UpdateInfo>,
    checking: Boolean,
    installing: Boolean,
    installLost: Boolean,
    lastJob: UpdateJob?,
    installBaselineId: String?,
    notice: SectionNotice?,
    onCheck: () -> Unit,
    onInstall: () -> Unit,
    onRetry: () -> Unit,
    onOpenUrl: (String) -> Unit,
) {
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    val info = update.value
    if (info == null) {
        when {
            update.absent -> Panel {
                Text(
                    "This router's lookout doesn't offer update checks. Update lookout on the router itself.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = LookoutTheme.colors.textSecondary,
                )
            }
            update.error != null -> ErrorNotice(update.error, onRetry = onRetry)
            else -> Panel { SettingsLoadingRow("Checking for updates…") }
        }
        return
    }

    val colors = LookoutTheme.colors
    val documentedJob = info.install?.job ?: lastJob
    // While "Update now" starts, op=update still reports the last finished job: don't show its
    // steps as if they belong to this run.
    val job = if (installing && documentedJob?.id == installBaselineId) null else documentedJob
    val running = job != null && !job.done
    Panel {
        if (update.error != null) {
            ErrorNotice(update.error, onRetry = onRetry)
            Spacer(Modifier.height(12.dp))
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                "lookout " + info.current,
                style = MaterialTheme.typography.titleMedium,
                color = colors.text,
                modifier = Modifier.weight(1f),
            )
            when {
                info.newer -> Tag("Update available", Tone.Blue)
                info.status == "error" -> Tag("Couldn't check", Tone.Yellow)
            }
        }
        Spacer(Modifier.height(4.dp))
        Text(updateStatusText(info), style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
        Spacer(Modifier.height(4.dp))
        KeyValueRow("Last checked", info.checked?.let { Fmt.ago(it) } ?: "Never")
        info.latest?.takeIf { it.isNotBlank() && it != info.current }?.let {
            KeyValueRow("Newest version", it)
        }
        KeyValueRow("Automatic checks", if (info.auto) "On, every 6 hours" else "Off")
        if (!info.auto) {
            Text(
                "A check runs only when you tap Check now.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(bottom = 4.dp),
            )
        }
        if (info.status != "dev") {
            Spacer(Modifier.height(8.dp))
            Row(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.heightIn(min = 48.dp),
            ) {
                if (info.install?.can == true && !running && !installing) {
                    PrimaryButton("Update now", onClick = onInstall)
                }
                Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
                    OutlineButton(
                        text = if (checking) "Checking…" else "Check now",
                        onClick = onCheck,
                        enabled = !checking && !installing,
                        icon = Icons.Outlined.Refresh,
                    )
                }
            }
        }

        if (running || installing) {
            Spacer(Modifier.height(10.dp))
            InsetDivider()
            Spacer(Modifier.height(10.dp))
            Text(
                job?.to?.takeIf { it.isNotBlank() }?.let { "Updating lookout to " + it } ?: "Starting the update",
                style = MaterialTheme.typography.titleSmall,
                color = colors.text,
            )
            Spacer(Modifier.height(3.dp))
            Text(
                if (installLost) {
                    "The router isn't answering. lookout restarts during the update; the app keeps asking until it is back."
                } else {
                    "lookout restarts during the update. The app reconnects when lookout is back."
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
            Spacer(Modifier.height(8.dp))
            if (job != null) {
                JobSteps(job.steps)
            } else {
                SettingsLoadingRow("Starting the update…")
            }
        } else if (job != null && job.done && job.ok != true) {
            Spacer(Modifier.height(10.dp))
            InsetDivider()
            Spacer(Modifier.height(10.dp))
            Text(
                "The update to " + (job.to?.takeIf { it.isNotBlank() } ?: "lookout") + " didn't finish",
                style = MaterialTheme.typography.titleSmall,
                color = colors.redText,
            )
            job.reason?.takeIf { it.isNotBlank() }?.let {
                Spacer(Modifier.height(3.dp))
                Text(it, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            }
            Spacer(Modifier.height(3.dp))
            Text(
                if (job.rolledBack) {
                    "lookout " + (job.from ?: info.current) + " was put back and is running."
                } else {
                    "lookout " + info.current + " is running."
                },
                style = MaterialTheme.typography.bodySmall,
                color = colors.textSecondary,
            )
            if (job.steps.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                JobSteps(job.steps)
            }
            if (job.tail.isNotEmpty()) {
                Spacer(Modifier.height(8.dp))
                Text("What the installer printed", style = MaterialTheme.typography.labelMedium, color = colors.textTertiary)
                Spacer(Modifier.height(4.dp))
                MonoText(job.tail.takeLast(15).joinToString("\n"), color = colors.textTertiary, size = 11)
            }
        } else if (job != null && job.done && job.ok == true && job.ended != null) {
            Spacer(Modifier.height(8.dp))
            InsetDivider()
            KeyValueRow(
                "Last update",
                (job.to ?: "lookout") + " installed " + Fmt.ago(job.ended),
            )
            if (job.steps.isNotEmpty()) {
                Spacer(Modifier.height(6.dp))
                JobSteps(job.steps)
            }
        }

        if (info.newer) {
            Spacer(Modifier.height(10.dp))
            InsetDivider()
            Spacer(Modifier.height(10.dp))
            Text("What changed", style = MaterialTheme.typography.titleSmall, color = colors.text)
            Spacer(Modifier.height(6.dp))
            if (info.notes.isEmpty()) {
                Text(
                    "The release notes couldn't be loaded.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textSecondary,
                )
            } else {
                UpdateNotesList(info.notes.take(2), info.notes.size > 2)
            }
            info.link?.takeIf { it.isNotBlank() }?.let { url ->
                SettingsLinkRow("Read the release notes") { onOpenUrl(url) }
            }
        }
    }
}

private fun updateStatusText(info: UpdateInfo): String = when {
    info.status == "dev" -> "A development copy. It has no version number to compare."
    info.newer -> "lookout " + (info.latest ?: "on the router") + " is available for this router."
    info.status == "error" -> buildString {
        append("The router couldn't reach the update site.")
        if (info.auto) append(" It tries again in an hour.")
        info.latest?.let { append(" The last check found lookout " + it + ".") }
    }
    info.status == "never" ->
        if (info.auto) "The router checks every 6 hours. It hasn't checked yet." else "No check yet."
    else -> "This router runs the newest release."
}

@Composable
private fun UpdateNotesList(notes: List<UpdateNote>, more: Boolean) {
    val colors = LookoutTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        notes.forEach { note ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    "lookout " + note.version,
                    style = MaterialTheme.typography.labelLarge,
                    color = colors.text,
                )
                note.title?.takeIf { it.isNotBlank() }?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                }
                note.intro?.takeIf { it.isNotBlank() }?.let {
                    Text(it, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                }
                note.sections.forEach { section ->
                    section.h?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.labelMedium, color = colors.text)
                    }
                    section.p?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                    }
                    section.items.take(4).forEach { item ->
                        Row(verticalAlignment = Alignment.Top) {
                            Text("•", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                            Spacer(Modifier.width(6.dp))
                            Text(
                                item,
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textSecondary,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
                if (note.more > 0) {
                    Text(
                        if (note.more == 1) "One more change is in the release notes." else note.more.toString() + " more changes are in the release notes.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                }
            }
        }
        if (more) {
            Text(
                "Earlier releases are in the release notes.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
    }
}

@Composable
private fun JobSteps(steps: List<UpdateStep>) {
    val colors = LookoutTheme.colors
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        steps.forEach { step ->
            Row(verticalAlignment = Alignment.Top) {
                Box(Modifier.size(16.dp), contentAlignment = Alignment.Center) {
                    when (step.status) {
                        "ok" -> Icon(Icons.Outlined.Check, null, tint = colors.greenText, modifier = Modifier.size(14.dp))
                        "failed" -> Icon(Icons.Outlined.Close, null, tint = colors.redText, modifier = Modifier.size(14.dp))
                        "running" -> CircularProgressIndicator(
                            Modifier.size(13.dp),
                            strokeWidth = 1.6.dp,
                            color = colors.blue,
                        )
                        else -> Box(
                            Modifier.size(5.dp).clip(RoundedCornerShape(50)).background(colors.textTertiary),
                        )
                    }
                }
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        step.text,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (step.status == "ok" || step.status == "failed" || step.status == "running") colors.text else colors.textSecondary,
                    )
                    step.detail?.takeIf { it.isNotBlank() }?.let {
                        Text(it, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    }
                }
            }
        }
    }
}

/* ---------- 4. Ad blocker ---------- */

@Composable
internal fun AdblockPanel(
    info: AdblockInfo?,
    dashboard: DashboardState,
    pending: Boolean?,
    busy: Boolean,
    notice: SectionNotice?,
    onRetry: () -> Unit,
    onToggle: (Boolean) -> Unit,
    onUpdateList: () -> Unit,
    onOpenUrl: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    if (info == null) {
        when {
            dashboard.state == null && dashboard.error != null -> ErrorNotice(dashboard.error, onRetry = onRetry)
            dashboard.state == null -> Panel { SettingsLoadingRow("Reading the ad blocker…") }
            else -> Panel {
                EmptyState(
                    title = "No ad blocker",
                    body = "This router doesn't report an ad blocker. Blocking can also run in DNS on the router.",
                )
            }
        }
        return
    }
    val external = info.engine == "adguard" && !info.managed
    val on = pending ?: info.on
    val canControl = !external && !info.busy && !busy
    Panel {
        SettingsSwitchRow(
            title = "Block ads",
            description = if (external) {
                "AdGuard Home on this router owns blocking. Change it there."
            } else {
                "Blocks known ad and tracker domains for every device on the network."
            },
            checked = on,
            enabled = canControl,
            onCheckedChange = onToggle,
        )
        if (external && !info.link.isNullOrBlank()) {
            Spacer(Modifier.height(4.dp))
            Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
                OutlineButton(
                    "Open AdGuard Home",
                    onClick = { info.link?.let(onOpenUrl) },
                    icon = Icons.Outlined.OpenInNew,
                )
            }
        }
        if (info.busy) {
            SettingsLoadingRow("Updating the block list…")
        }
        Spacer(Modifier.height(8.dp))
        InsetDivider()
        Spacer(Modifier.height(4.dp))
        KeyValueRow("Blocked today", thousands(info.blockedToday))
        KeyValueRow("Domains on the list", thousands(info.count))
        KeyValueRow("Allowlist", if (info.allow.isEmpty()) "None" else thousands(info.allow.size.toLong()) + " entries")
        info.updated?.let { KeyValueRow("List updated", Fmt.ago(it)) }
        if (info.lists.isNotEmpty()) {
            KeyValueRow("Lists", info.lists.joinToString(", "))
        }
        if (!external) {
            Spacer(Modifier.height(4.dp))
            Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
                OutlineButton(
                    text = if (info.busy || busy) "Updating…" else "Update list",
                    onClick = onUpdateList,
                    enabled = canControl,
                    icon = Icons.Outlined.Refresh,
                )
            }
        }
        if (info.top.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            InsetDivider()
            Spacer(Modifier.height(10.dp))
            Text("Most blocked today", style = MaterialTheme.typography.titleSmall, color = colors.text)
            Spacer(Modifier.height(4.dp))
            info.top.take(8).forEach { row ->
                val domain = row.str(0)
                if (domain.isNotBlank()) {
                    Row(
                        Modifier.fillMaxWidth().padding(vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            domain,
                            style = MaterialTheme.typography.bodySmall,
                            color = colors.textSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        Text(thousands(row.num(1)), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    }
                }
            }
        }
    }
}

/* ---------- 5. Recording and privacy ---------- */

@Composable
internal fun RecordingPanel(
    dashboard: DashboardState,
    pending: Boolean?,
    busy: Boolean,
    pendingPerformance: Boolean?,
    perfBusy: Boolean,
    resetBusy: Boolean,
    notice: SectionNotice?,
    onRetry: () -> Unit,
    onSites: (Boolean) -> Unit,
    onPerformance: (Boolean) -> Unit,
    onResetAll: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val colors = LookoutTheme.colors
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    val state = dashboard.state
    if (state == null) {
        if (dashboard.error != null) {
            ErrorNotice(dashboard.error, onRetry = onRetry)
        } else {
            Panel { SettingsLoadingRow("Reading what lookout records…") }
        }
        return
    }
    val dns = state.dns
    val features = state.features
    val sync = state.sync
    val logging = dns?.logging == true
    val sites = pending ?: features?.perDeviceDomains ?: false
    val perfOn = pendingPerformance ?: features?.performanceOn ?: true
    val store = state.router?.storage?.firstOrNull { it.role == "data" } ?: state.router?.storage?.firstOrNull()
    Panel {
        Text("History storage", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(4.dp))
        if (store == null) {
            KeyValueRow("Storage", "Not reported")
        } else {
            KeyValueRow(
                "Stored on",
                when (store.mode) {
                    "usb" -> "USB drive"
                    "ram" -> "Memory" + if (store.fallback == true) " (USB disconnected)" else ""
                    "flash" -> "Router flash"
                    else -> store.mode?.replaceFirstChar { it.uppercase() } ?: store.path?.takeIf { it.isNotBlank() } ?: "Router storage"
                },
            )
            if (store.totalBytes != null && store.freeBytes != null) {
                SettingsMeterRow(
                    label = "Free space",
                    value = Fmt.bytes(store.freeBytes) + " free of " + Fmt.bytes(store.totalBytes),
                    fraction = if (store.totalBytes > 0) (store.totalBytes - store.freeBytes).toFloat() / store.totalBytes else null,
                )
            } else {
                KeyValueRow("Free space", store.freeBytes?.let { Fmt.bytes(it) } ?: "Not reported")
            }
            store.historyDays?.let { KeyValueRow("History kept for", if (it == 1) "1 day" else "$it days") }
        }
        Spacer(Modifier.height(6.dp))
        Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
            OutlineButton(
                "History settings on router",
                onClick = onOpenSettings,
                icon = Icons.Outlined.OpenInNew,
                enabled = !resetBusy,
            )
        }

        Spacer(Modifier.height(8.dp))
        InsetDivider()
        Spacer(Modifier.height(8.dp))
        Text("Recording", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(4.dp))
        SettingsSwitchRow(
            title = "Performance monitoring",
            description = "Reads the processor and memory by service every 30 seconds for the Performance page. Traffic tracking and the Home readings keep working when it is off.",
            checked = perfOn,
            enabled = features != null && !perfBusy,
            onCheckedChange = onPerformance,
        )
        if (features == null) {
            Text(
                "This router doesn't report this switch.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(top = 4.dp),
            )
        }
        Spacer(Modifier.height(8.dp))
        InsetDivider()
        Spacer(Modifier.height(6.dp))
        KeyValueRow(
            "DNS logging",
            when {
                dns == null -> "Not reported"
                logging -> "On"
                else -> "Off"
            },
        )
        Text(
            if (dns == null) {
                "This router doesn't report DNS logging."
            } else if (logging) {
                "The router notes which sites devices look up. App and site data comes from this."
            } else {
                "Off, so lookout doesn't keep the sites devices look up."
            },
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
            modifier = Modifier.padding(bottom = 8.dp),
        )
        InsetDivider()
        Spacer(Modifier.height(8.dp))
        SettingsSwitchRow(
            title = "Per-device site lists",
            description = when {
                features == null -> "This router doesn't report this setting."
                dns == null -> "This router doesn't report DNS logging."
                !logging -> "Needs DNS logging, which is off."
                else -> "Keeps the sites each device looked up. Anyone with the access key can read them."
            },
            checked = sites,
            enabled = logging && features != null && !busy,
            onCheckedChange = onSites,
        )
        Spacer(Modifier.height(6.dp))
        InsetDivider()
        Spacer(Modifier.height(4.dp))
        KeyValueRow(
            "Cloud sync",
            when {
                sync == null -> "Not reported"
                sync.on -> "On"
                else -> "Off"
            },
            valueColor = if (sync?.err != null) colors.redText else null,
        )
        Text(
            when {
                sync == null -> "This router doesn't report cloud sync."
                sync.err != null -> "A destination is failing. lookout retries on its own."
                !sync.on -> "Off. Nothing leaves the router."
                sync.queued > 0 -> sync.queued.toString() + " changes are waiting to be sent."
                else -> "Sending to a destination you set up on the router."
            },
            style = MaterialTheme.typography.bodySmall,
            color = if (sync?.err != null) colors.redText else colors.textTertiary,
            modifier = Modifier.padding(bottom = 4.dp),
        )
        sync?.lastOk?.let { KeyValueRow("Last sent", Fmt.ago(it)) }
        Spacer(Modifier.height(8.dp))
        InsetDivider()
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Erase all history", style = MaterialTheme.typography.titleSmall, color = colors.text)
                Text(
                    "Clears saved activity and pending uploads for every device. Settings and copies already sent are kept.",
                    style = MaterialTheme.typography.bodySmall,
                    color = colors.textTertiary,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
            Spacer(Modifier.width(10.dp))
            OutlineButton("Erase all", onClick = onResetAll, enabled = !resetBusy, danger = true)
        }
        Spacer(Modifier.height(10.dp))
        InsetDivider()
        Spacer(Modifier.height(10.dp))
        Text("Privacy", style = MaterialTheme.typography.titleSmall, color = colors.text)
        Spacer(Modifier.height(3.dp))
        Text(
            "Everything lookout records stays on the router. It has no account and sends nothing anywhere unless you set up cloud sync. Anyone with the access key can read what is kept.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
    }
}

/* ---------- 4b. Domain rules (built-in blocker) ---------- */

@Composable
internal fun DomainRulesPanel(
    info: AdblockInfo?,
    dashboard: DashboardState,
    busy: Boolean,
    notice: SectionNotice?,
    onDeny: (String) -> Unit,
    onUnDeny: (String) -> Unit,
    onAllow: (String) -> Unit,
    onUnAllow: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    val external = info?.engine == "adguard" && info.managed == false
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    if (info == null) {
        if (dashboard.state != null) return
        return
    }
    var denyText by remember { mutableStateOf("") }
    var allowText by remember { mutableStateOf("") }
    fun validDomain(raw: String): String? {
        val d = raw.trim().lowercase().removePrefix("http://").removePrefix("https://").trimEnd('/')
        if (d.isEmpty() || d.length > 253 || !Regex("^[a-z0-9][a-z0-9._-]*$").matches(d)) return null
        return d
    }
    Panel {
        Text("Blocked domains", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(4.dp))
        Text(
            if (external) "AdGuard Home owns blocking; manage its lists there."
            else "Exact site names blocked even when the automatic block list is off.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        if (!external) {
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = denyText,
                    onValueChange = { if (it.length <= 253) denyText = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("example.com", style = MaterialTheme.typography.bodySmall) },
                    singleLine = true,
                    shape = RoundedCornerShape(8.dp),
                )
                OutlineButton("Add", onClick = {
                    val d = validDomain(denyText)
                    if (d != null && !busy) { onDeny(d); denyText = "" }
                }, enabled = !busy && validDomain(denyText) != null)
            }
        }
        Spacer(Modifier.height(6.dp))
        if (info.deny.isEmpty()) {
            Text(
                if (external) "No custom blocked domains." else "No blocked domains yet.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        } else {
            info.deny.forEachIndexed { idx, domain ->
                if (idx > 0) InsetDivider()
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(domain, style = MaterialTheme.typography.bodyMedium, color = colors.text, modifier = Modifier.weight(1f))
                    if (!external) {
                        TextButton(onClick = { if (!busy) onUnDeny(domain) }, enabled = !busy) {
                            Text("Remove", style = MaterialTheme.typography.labelMedium, color = colors.textSecondary)
                        }
                    }
                }
            }
        }

        Spacer(Modifier.height(12.dp))
        InsetDivider()
        Spacer(Modifier.height(10.dp))
        Text("Allowed domains", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(4.dp))
        Text(
            if (external) "AdGuard Home owns its allowlist; manage it there."
            else "Exact names the built-in blocker lets through, even on its lists.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        if (!external) {
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = allowText,
                    onValueChange = { if (it.length <= 253) allowText = it },
                    modifier = Modifier.weight(1f),
                    placeholder = { Text("example.com", style = MaterialTheme.typography.bodySmall) },
                    singleLine = true,
                    shape = RoundedCornerShape(8.dp),
                )
                OutlineButton("Add", onClick = {
                    val d = validDomain(allowText)
                    if (d != null && !busy) { onAllow(d); allowText = "" }
                }, enabled = !busy && validDomain(allowText) != null)
            }
        }
        Spacer(Modifier.height(6.dp))
        if (info.allow.isEmpty()) {
            Text(
                "No allowed domains.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        } else {
            info.allow.forEachIndexed { idx, domain ->
                if (idx > 0) InsetDivider()
                Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(domain, style = MaterialTheme.typography.bodyMedium, color = colors.text, modifier = Modifier.weight(1f))
                    if (!external) {
                        TextButton(onClick = { if (!busy) onUnAllow(domain) }, enabled = !busy) {
                            Text("Remove", style = MaterialTheme.typography.labelMedium, color = colors.textSecondary)
                        }
                    }
                }
            }
        }
    }
}

/* ---------- 4c. Existing AdGuard Home connection ---------- */

private fun agStateLabel(doc: JsonObject?): String = when ((doc?.get("state") as? JsonPrimitive)?.contentOrNull) {
    "managed" -> "Managed by lookout"
    "connected" -> "Connected"
    "detected" -> "Found on this router"
    "unavailable" -> "Saved, not answering"
    "interrupted" -> "Installation interrupted"
    "unsupported" -> "Not supported here"
    "absent" -> "Not found"
    else -> "Not checked"
}

@Composable
internal fun AdGuardPanel(
    doc: Async<JsonObject>,
    busy: Boolean,
    notice: SectionNotice?,
    onRefresh: () -> Unit,
    onConnect: (url: String, user: String, password: String) -> Unit,
    onDisconnect: () -> Unit,
) {
    val colors = LookoutTheme.colors
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    val value = doc.value
    var dialog by remember { mutableStateOf(false) }
    var url by remember { mutableStateOf("") }
    var user by remember { mutableStateOf("") }
    var pass by remember { mutableStateOf("") }
    val state = (value?.get("state") as? JsonPrimitive)?.contentOrNull
    Panel {
        Text("AdGuard Home", style = MaterialTheme.typography.titleMedium, color = colors.text)
        Spacer(Modifier.height(4.dp))
        Text(
            "Read-only status of an AdGuard Home you already run. Connecting it does not change which DNS server devices use.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
        )
        Spacer(Modifier.height(8.dp))
        if (value == null && doc.error != null) {
            Text(doc.error, style = MaterialTheme.typography.bodySmall, color = colors.redText)
        } else if (value == null && doc.absent) {
            Text("This router doesn't report AdGuard Home status.", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        } else {
            KeyValueRow("Status", agStateLabel(value))
            (value?.get("url") as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Address", it) }
            (value?.get("version") as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Version", it) }
            if (state == "connected") {
                (value?.get("protection") as? JsonPrimitive)?.booleanOrNull?.let { KeyValueRow("Protection", if (it) "On" else "Off") }
                (value?.get("filtering") as? JsonPrimitive)?.booleanOrNull?.let { KeyValueRow("Filtering", if (it) "On" else "Off") }
                (value?.get("lists") as? JsonPrimitive)?.contentOrNull?.let { KeyValueRow("Enabled lists", it) }
                (value?.get("rules") as? JsonPrimitive)?.contentOrNull?.let { KeyValueRow("Rules", thousands(it.toLongOrNull() ?: 0L)) }
            }
            (value?.get("reason") as? JsonPrimitive)?.contentOrNull?.takeIf { it.isNotBlank() }?.let { reason ->
                val text = when (reason) {
                    "adguard_auth" -> "The saved sign-in was rejected. Reconnect with the current password."
                    "adguard_unreachable" -> "The server didn't answer. It may be off or busy."
                    "adguard_wait" -> "Too many attempts; wait 15 minutes before trying again."
                    else -> reason.replaceFirstChar { it.uppercase() }
                }
                Text(text, style = MaterialTheme.typography.bodySmall, color = colors.yellowText, modifier = Modifier.padding(top = 4.dp))
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlineButton(
                if (value == null) "Check" else "Refresh",
                onClick = onRefresh,
                enabled = !busy,
                icon = Icons.Outlined.Refresh,
            )
            when (state) {
                "connected", "unavailable" -> OutlineButton("Disconnect", onClick = onDisconnect, enabled = !busy)
                "absent", "detected" -> OutlineButton("Connect existing", onClick = {
                    url = (value?.get("url") as? JsonPrimitive)?.contentOrNull ?: ""
                    dialog = true
                }, enabled = !busy)
            }
        }
    }
    if (dialog) {
        AlertDialog(
            onDismissRequest = { dialog = false },
            containerColor = colors.card,
            titleContentColor = colors.text,
            textContentColor = colors.textSecondary,
            title = { Text("Connect existing AdGuard Home") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(
                        "Use its web address. For one on this router, http://127.0.0.1:3000 works. For one elsewhere on your network, use HTTPS and both fields.",
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                    )
                    OutlinedTextField(value = url, onValueChange = { url = it }, label = { Text("Address") }, singleLine = true, shape = RoundedCornerShape(8.dp))
                    OutlinedTextField(value = user, onValueChange = { user = it }, label = { Text("Username") }, singleLine = true, shape = RoundedCornerShape(8.dp))
                    OutlinedTextField(value = pass, onValueChange = { pass = it }, label = { Text("Password") }, singleLine = true, shape = RoundedCornerShape(8.dp))
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (url.isNotBlank()) {
                            dialog = false
                            onConnect(url.trim(), user.trim(), pass)
                            pass = ""
                        }
                    },
                    enabled = url.isNotBlank() && !busy,
                ) { Text("Verify and connect", color = colors.blue) }
            },
            dismissButton = { TextButton(onClick = { dialog = false }) { Text("Cancel", color = colors.textSecondary) } },
        )
    }
}

/* ---------- 6. Remote access ---------- */

private enum class ServiceTone { Good, Warn, Bad, Muted }

private data class ServiceState(val text: String, val tone: ServiceTone)

private fun tailscaleState(service: RemoteService?): ServiceState = when {
    service == null || !service.installed -> ServiceState("Not installed", ServiceTone.Muted)
    !service.running -> ServiceState("Installed, not running", ServiceTone.Bad)
    service.state == "NeedsLogin" -> ServiceState("Needs sign-in", ServiceTone.Warn)
    service.state == "NeedsMachineAuth" -> ServiceState("Waiting for approval", ServiceTone.Warn)
    service.state == "Starting" -> ServiceState("Starting", ServiceTone.Warn)
    service.state == "Stopped" -> ServiceState("Off", ServiceTone.Bad)
    service.state == "NoState" -> ServiceState("Not running", ServiceTone.Bad)
    else -> ServiceState("Connected", ServiceTone.Good)
}

private fun cloudflareState(service: RemoteService?): ServiceState = when {
    service == null || !service.installed -> ServiceState("Not installed", ServiceTone.Muted)
    !service.running -> ServiceState("Installed, not running", ServiceTone.Bad)
    else -> ServiceState("Running", ServiceTone.Good)
}

@Composable
private fun ServiceHeading(name: String, state: ServiceState) {
    val colors = LookoutTheme.colors
    val dot = when (state.tone) {
        ServiceTone.Good -> colors.green
        ServiceTone.Warn -> colors.yellow
        ServiceTone.Bad -> colors.red
        ServiceTone.Muted -> null
    }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 32.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(name, style = MaterialTheme.typography.titleSmall, color = colors.text, modifier = Modifier.weight(1f))
        if (dot != null) {
            StatusDot(dot, 6.dp)
            Spacer(Modifier.width(6.dp))
        }
        Text(
            state.text,
            style = MaterialTheme.typography.bodySmall,
            color = if (state.tone == ServiceTone.Muted) colors.textTertiary else colors.textSecondary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
internal fun RemotePanel(
    remote: Async<RemoteInfo>,
    notice: SectionNotice?,
    onRetry: () -> Unit,
    onOpenSettings: () -> Unit,
) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    val info = remote.value
    if (info == null) {
        when {
            remote.absent -> Panel {
                Text(
                    "This router doesn't report remote access.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.textSecondary,
                )
                Spacer(Modifier.height(10.dp))
                Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
                    OutlineButton("Open router settings", onClick = onOpenSettings, icon = Icons.Outlined.OpenInNew)
                }
            }
            remote.error != null -> ErrorNotice(remote.error, onRetry = onRetry)
            else -> Panel { SettingsLoadingRow("Reading remote access…") }
        }
        return
    }

    val tailscale = info.tailscale
    val cloudflare = info.cloudflare
    val neither = (tailscale == null || !tailscale.installed) && (cloudflare == null || !cloudflare.installed)
    Panel {
        Text(
            "Reaching the dashboard from outside your home. Remote access is set up on the router's settings page; this app only shows what is running.",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textSecondary,
        )
        Spacer(Modifier.height(12.dp))
        ServiceHeading("Tailscale", tailscaleState(tailscale))
        tailscale?.let { ts ->
            ts.ip4?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Address", it) }
            ts.name?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Name", it) }
            ts.version?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Version", it) }
            ts.rssKb?.let { KeyValueRow("Memory", Fmt.bytes(it * 1024)) }
        }
        Spacer(Modifier.height(10.dp))
        InsetDivider()
        Spacer(Modifier.height(10.dp))
        ServiceHeading("Cloudflare Tunnel", cloudflareState(cloudflare))
        cloudflare?.let { cf ->
            val links = cf.connections
            if (cf.running && links != null) {
                KeyValueRow("Connections", connectionsText(links))
            }
            cf.version?.takeIf { it.isNotBlank() }?.let { KeyValueRow("Version", it) }
            cf.rssKb?.let { KeyValueRow("Memory", Fmt.bytes(it * 1024)) }
        }
        if (neither) {
            Spacer(Modifier.height(6.dp))
            Text(
                "Neither is set up on this router. Choose one on the router's settings page.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        Spacer(Modifier.height(10.dp))
        Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.CenterStart) {
            OutlineButton("Open router settings", onClick = onOpenSettings, icon = Icons.Outlined.OpenInNew)
        }
    }
}

/* ---------- 7. Blocked devices ---------- */

@Composable
internal fun BlockedPanel(
    state: LookoutState?,
    dashboard: DashboardState,
    unblocking: String?,
    notice: SectionNotice?,
    onRetry: () -> Unit,
    onUnblock: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    if (state == null) {
        if (dashboard.error != null) {
            ErrorNotice(dashboard.error, onRetry = onRetry)
        } else {
            Panel { SettingsLoadingRow("Reading devices…") }
        }
        return
    }
    val blocked = state.allDevices().filter { it.blocked }
    if (blocked.isEmpty()) {
        Panel {
            EmptyState(
                title = "No blocked devices",
                body = "Devices you block from Devices appear here, so you can unblock them from this screen.",
                icon = Icons.Outlined.Block,
            )
        }
        return
    }
    Panel(padding = PaddingValues(0.dp)) {
        blocked.forEachIndexed { index, device ->
            if (index > 0) InsetDivider(Modifier.padding(start = 14.dp))
            BlockedDeviceRow(device, unblocking == device.mac) { onUnblock(device.mac) }
        }
    }
}

@Composable
private fun BlockedDeviceRow(device: ClientDevice, busy: Boolean, onUnblock: () -> Unit) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .padding(horizontal = 14.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        DeviceAvatar(device, 34.dp)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f).padding(end = 8.dp)) {
            Text(
                device.label,
                style = MaterialTheme.typography.titleSmall,
                color = colors.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            MonoText(device.mac, color = colors.textTertiary, size = 11)
        }
        Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
            if (busy) {
                CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 1.8.dp, color = colors.textSecondary)
            } else {
                OutlineButton("Unblock", onClick = onUnblock)
            }
        }
    }
}

/* ---------- 8. About ---------- */

@Composable
internal fun AboutPanel(
    routerVersion: String?,
    notice: SectionNotice?,
    onOpenUrl: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    var showLicences by remember { mutableStateOf(false) }
    SettingsNoticeBanner(notice)
    if (notice != null) Spacer(Modifier.height(10.dp))
    Panel {
        LookoutWordmark(size = 26.dp)
        Spacer(Modifier.height(12.dp))
        KeyValueRow("Android app", BuildConfig.VERSION_NAME)
        KeyValueRow("lookout on the router", routerVersion?.takeIf { it.isNotBlank() } ?: "Not reported")
        Spacer(Modifier.height(8.dp))
        Text("lookout is MIT licensed. Inter is used under the SIL Open Font License 1.1.", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
        Text("Made by TheRohit.", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
        Spacer(Modifier.height(8.dp))
        InsetDivider()
        SettingsLinkRow("Source code") { onOpenUrl("https://github.com/TheRohit/lookout") }
        SettingsLinkRow("MIT license") { onOpenUrl("https://github.com/TheRohit/lookout/blob/main/LICENSE") }
        SettingsLinkRow("Third-party notices", external = false) { showLicences = true }
    }
    if (showLicences) {
        val notices = remember {
            val read = { res: Int ->
                context.resources.openRawResource(res).bufferedReader().use { it.readText() }.trim()
            }
            read(R.raw.third_party_notices) to read(R.raw.inter_license)
        }
        AlertDialog(
            onDismissRequest = { showLicences = false },
            containerColor = colors.card,
            titleContentColor = colors.text,
            textContentColor = colors.textSecondary,
            title = { Text("Third-party notices") },
            text = {
                Column(Modifier.heightIn(max = 420.dp).verticalScroll(rememberScrollState())) {
                    Text(
                        notices.first,
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textSecondary,
                    )
                    Spacer(Modifier.height(18.dp))
                    Text("Inter font licence", style = MaterialTheme.typography.titleSmall, color = colors.text)
                    Spacer(Modifier.height(8.dp))
                    Text(
                        notices.second,
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.text,
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = { showLicences = false }) { Text("Close", color = colors.blue) }
            },
        )
    }
}