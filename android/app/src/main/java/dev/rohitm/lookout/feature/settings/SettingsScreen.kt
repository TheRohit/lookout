package dev.rohitm.lookout.feature.settings

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.AuthException
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.Session
import dev.rohitm.lookout.ui.LocalWindowClass
import dev.rohitm.lookout.ui.WindowClass
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.theme.LookoutTheme
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

private const val INSTALL_WATCH_MS = 6 * 60 * 1000L
private const val INSTALL_START_GRACE_MS = 90 * 1000L
private const val PENDING_TIMEOUT_MS = 20 * 1000L

@Composable
fun SettingsScreen(repository: LookoutRepository, onSignedOut: () -> Unit) {
    val colors = LookoutTheme.colors
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val dashboard by repository.dashboard.collectAsStateWithLifecycle()
    val theme by repository.uiPrefs.theme.collectAsStateWithLifecycle()
    val session by repository.session.collectAsStateWithLifecycle()

    var selectedKey by rememberSaveable { mutableStateOf(SettingsSection.Connection.key) }
    var update by remember { mutableStateOf(Async<UpdateInfo>()) }
    var remote by remember { mutableStateOf(Async<RemoteInfo>()) }
    var checking by remember { mutableStateOf(false) }
    var installing by remember { mutableStateOf(false) }
    var installLost by remember { mutableStateOf(false) }
    var lastJob by remember { mutableStateOf<UpdateJob?>(null) }
    var installBaselineId by remember { mutableStateOf<String?>(null) }
    var adPending by remember { mutableStateOf<Boolean?>(null) }
    var adBusy by remember { mutableStateOf(false) }
    var sitesPending by remember { mutableStateOf<Boolean?>(null) }
    var featuresBusy by remember { mutableStateOf(false) }
    var unblocking by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<SectionNotice?>(null) }
    var confirmSignOut by remember { mutableStateOf(false) }
    var confirmInstall by remember { mutableStateOf(false) }

    fun say(section: SettingsSection, text: String, tone: NoticeTone) {
        notice = SectionNotice(section.key, text, tone)
    }

    suspend fun loadUpdate() {
        update = update.copy(loading = true, error = null)
        try {
            val doc = repository.apiGet("update").toUpdateInfo()
            update = if (doc == null) {
                Async(error = "The router's update answer couldn't be read.")
            } else {
                Async(value = doc)
            }
        } catch (e: ApiException) {
            update = if (e.code == "not found" || e.status == 404) {
                Async(absent = true)
            } else {
                Async(error = repository.messageFor(e))
            }
        } catch (e: Exception) {
            update = Async(error = repository.messageFor(e))
        }
    }

    suspend fun loadRemote() {
        remote = remote.copy(loading = true, error = null)
        try {
            val doc = repository.apiGet("remote").toRemoteInfo()
            remote = if (doc == null) {
                Async(error = "The router's remote access answer couldn't be read.")
            } else {
                Async(value = doc)
            }
        } catch (e: ApiException) {
            remote = if (e.code == "not found" || e.status == 404) {
                Async(absent = true)
            } else {
                Async(error = repository.messageFor(e))
            }
        } catch (e: Exception) {
            remote = Async(error = repository.messageFor(e))
        }
    }

    fun openExternal(section: SettingsSection, url: String) {
        if (url.isBlank()) return
        val opened = runCatching {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        }.isSuccess
        if (!opened) say(section, "No app on this device can open that page.", NoticeTone.Failure)
    }

    fun openRouterSettings() {
        val base = session?.baseUrl
        if (base.isNullOrBlank()) {
            say(SettingsSection.Remote, "The router's address isn't known.", NoticeTone.Failure)
        } else {
            openExternal(SettingsSection.Remote, base.trimEnd('/') + "/settings#sRemoteC")
        }
    }

    fun checkNow() {
        if (checking || installing) return
        checking = true
        notice = null
        scope.launch {
            try {
                repository.apiAction("update_check")
                loadUpdate()
                val doc = update.value
                val text = when {
                    doc == null -> "Checked, but the answer couldn't be read."
                    doc.status == "error" -> "The router couldn't reach the update site."
                    doc.newer -> if (doc.latest != null) "lookout " + doc.latest + " is available." else "A newer version is available."
                    else -> "lookout is up to date."
                }
                val tone = if (doc == null || doc.status == "error") NoticeTone.Warning else NoticeTone.Success
                say(SettingsSection.Updates, text, tone)
            } catch (e: ApiException) {
                val text = when (e.code) {
                    "busy" -> "A check is already running. Try again in a minute."
                    "update_failed" -> "The router couldn't check for updates."
                    else -> repository.messageFor(e)
                }
                say(SettingsSection.Updates, text, NoticeTone.Failure)
                loadUpdate()
            } catch (e: Exception) {
                say(SettingsSection.Updates, repository.messageFor(e), NoticeTone.Failure)
            } finally {
                checking = false
            }
        }
    }

    fun installNow() {
        if (installing || checking) return
        val baseline = update.value?.install?.job?.id
        installBaselineId = baseline
        lastJob = null
        // The last job stays in the document until the new one starts: hide it so the panel
        // shows "Starting the update" instead of steps from an older run.
        update.value?.let { info ->
            info.install?.let { install -> update = Async(value = info.copy(install = install.copy(job = null))) }
        }
        installing = true
        installLost = false
        notice = null
        var actionFailure: Throwable? = null
        val actionJob = scope.launch {
            try {
                repository.apiAction("update_install", long = true)
            } catch (e: Exception) {
                actionFailure = e
            }
        }
        scope.launch {
            val started = System.currentTimeMillis()
            var seen: UpdateJob? = null
            var finished = false
            var timedOut = false
            var lost = false
            var authEnded = false
            try {
                while (System.currentTimeMillis() - started < INSTALL_WATCH_MS) {
                    delay(2_000)
                    val doc = try {
                        val fresh = repository.apiGet("update").toUpdateInfo()
                        if (fresh != null) {
                            update = Async(value = fresh)
                            installLost = false
                            lost = false
                        }
                        fresh
                    } catch (e: AuthException) {
                        throw e
                    } catch (e: Exception) {
                        installLost = true
                        lost = true
                        null
                    }
                    val job = doc?.install?.job ?: lastJob
                    if (job != null) lastJob = job
                    val isNew = job != null && (baseline == null || job.id != baseline)
                    if (isNew) {
                        seen = job
                        if (job?.done == true) {
                            finished = true
                            break
                        }
                    } else if (actionFailure is ApiException && System.currentTimeMillis() - started > 20_000L) {
                        // The router refused it (a check runs, no newer version, setup unfinished):
                        // no job will appear, so there is nothing to wait for.
                        timedOut = true
                        break
                    } else if (System.currentTimeMillis() - started > INSTALL_START_GRACE_MS) {
                        timedOut = true
                        break
                    }
                }
            } catch (e: AuthException) {
                authEnded = true
            } finally {
                actionJob.cancel()
                installing = false
                installLost = false
                if (finished || seen != null) {
                    try {
                        loadUpdate()
                    } catch (_: Exception) {
                    }
                }
            }
            val job = seen
            when {
                authEnded -> say(SettingsSection.Updates, "Your session ended. Sign in again.", NoticeTone.Failure)
                job != null && job.done && job.ok == true ->
                    say(
                        SettingsSection.Updates,
                        "lookout " + (job.to ?: "is updated") + " is installed.",
                        NoticeTone.Success,
                    )
                job != null && job.done -> say(
                    SettingsSection.Updates,
                    "The update to " + (job.to ?: "lookout") + " didn't finish." +
                        (job.from?.let { " lookout " + it + " is running." } ?: ""),
                    NoticeTone.Failure,
                )
                job != null && !job.done -> say(
                    SettingsSection.Updates,
                    "The update is still running on the router. Open Updates again in a few minutes to see the result.",
                    NoticeTone.Warning,
                )
                timedOut -> {
                    val why = (actionFailure as? ApiException)?.code
                    val text = when (why) {
                        "update_running" -> "An update is already running."
                        "update_no_update" -> "This router already runs the newest version."
                        "update_kind" -> "This install can't update itself. Update it over SSH on the router instead."
                        "update_setup" -> "Finish lookout's setup on the router first."
                        "update_spawn" -> "The update couldn't start. Try again, or update it over SSH on the router."
                        else -> "The update didn't start."
                    }
                    say(SettingsSection.Updates, text, NoticeTone.Failure)
                }
                lost -> say(
                    SettingsSection.Updates,
                    "The router hasn't answered. The update may still be running on it.",
                    NoticeTone.Warning,
                )
                else -> say(
                    SettingsSection.Updates,
                    "The router didn't report the update. Check again in a minute.",
                    NoticeTone.Warning,
                )
            }
        }
    }

    fun signOut() {
        scope.launch {
            repository.logout()
            onSignedOut()
        }
    }

    fun setAdblock(on: Boolean) {
        if (adBusy) return
        adPending = on
        adBusy = true
        scope.launch {
            try {
                repository.apiAction("adblock", buildJsonObject { put("on", on) })
                say(SettingsSection.Adblock, if (on) "Ad blocking is on." else "Ad blocking is off.", NoticeTone.Success)
            } catch (e: Exception) {
                adPending = null
                say(SettingsSection.Adblock, repository.messageFor(e), NoticeTone.Failure)
            } finally {
                adBusy = false
            }
        }
    }

    fun updateAdblockList() {
        if (adBusy) return
        adBusy = true
        scope.launch {
            try {
                repository.apiAction("adblock_update", long = true)
                say(SettingsSection.Adblock, "The block list was updated.", NoticeTone.Success)
            } catch (e: Exception) {
                say(SettingsSection.Adblock, repository.messageFor(e), NoticeTone.Failure)
            } finally {
                adBusy = false
            }
        }
    }

    fun setSites(on: Boolean) {
        if (featuresBusy) return
        sitesPending = on
        featuresBusy = true
        scope.launch {
            try {
                repository.apiAction(
                    "features",
                    buildJsonObject { put("set", buildJsonObject { put("per_device_domains", on) }) },
                )
                repository.refresh()
                say(
                    SettingsSection.Recording,
                    if (on) "Per-device site lists are on." else "Per-device site lists are off. App totals are still kept.",
                    NoticeTone.Success,
                )
            } catch (e: Exception) {
                sitesPending = null
                say(SettingsSection.Recording, repository.messageFor(e), NoticeTone.Failure)
            } finally {
                featuresBusy = false
            }
        }
    }

    fun unblock(mac: String) {
        if (unblocking != null) return
        unblocking = mac
        scope.launch {
            try {
                repository.apiAction("unblock", buildJsonObject { put("mac", mac) })
                repository.refresh()
                say(SettingsSection.Blocked, "The device was unblocked.", NoticeTone.Success)
            } catch (e: Exception) {
                say(SettingsSection.Blocked, repository.messageFor(e), NoticeTone.Failure)
            } finally {
                unblocking = null
            }
        }
    }

    LaunchedEffect(Unit) {
        loadUpdate()
        loadRemote()
    }

    val adValue = dashboard.state?.adblock?.on
    LaunchedEffect(adValue, adPending) {
        if (adPending != null && adValue == adPending) adPending = null
    }
    LaunchedEffect(adPending) {
        val pending = adPending ?: return@LaunchedEffect
        delay(PENDING_TIMEOUT_MS)
        if (adPending == pending) adPending = null
    }
    val sitesValue = dashboard.state?.features?.perDeviceDomains
    LaunchedEffect(sitesValue, sitesPending) {
        if (sitesPending != null && sitesValue == sitesPending) sitesPending = null
    }
    LaunchedEffect(sitesPending) {
        val pending = sitesPending ?: return@LaunchedEffect
        delay(PENDING_TIMEOUT_MS)
        if (sitesPending == pending) sitesPending = null
    }

    val routerName = session?.routerName?.takeIf { it.isNotBlank() }
        ?: dashboard.state?.router?.hostname?.takeIf { it.isNotBlank() }
        ?: dashboard.state?.router?.model

    val ui = SettingsUi(
        dashboard = dashboard,
        session = session,
        routerName = routerName,
        theme = theme,
        update = update,
        remote = remote,
        checking = checking,
        installing = installing,
        installLost = installLost,
        lastJob = lastJob,
        installBaselineId = installBaselineId,
        notice = notice,
        adPending = adPending,
        adBusy = adBusy,
        sitesPending = sitesPending,
        featuresBusy = featuresBusy,
        unblocking = unblocking,
    )

    val actions = SettingsActions(
        onTheme = repository.uiPrefs::setTheme,
        onSignOut = { confirmSignOut = true },
        onRetryDashboard = { scope.launch { repository.refresh() } },
        onCheckUpdate = { checkNow() },
        onAskInstall = { confirmInstall = true },
        onRetryUpdate = { scope.launch { loadUpdate() } },
        onRetryRemote = { scope.launch { loadRemote() } },
        onAdblock = { setAdblock(it) },
        onAdblockUpdate = { updateAdblockList() },
        onSites = { setSites(it) },
        onUnblock = { unblock(it) },
        onOpenUrl = { section, url -> openExternal(section, url) },
        onOpenRouterSettings = { openRouterSettings() },
    )

    val isCompact = LocalWindowClass.current != WindowClass.Expanded
    if (isCompact) {
        CompactSettings(ui, actions)
    } else {
        TabletSettings(ui, actions, selectedKey, onSelect = { selectedKey = it })
    }

    if (confirmSignOut) {
        AlertDialog(
            onDismissRequest = { confirmSignOut = false },
            title = { Text("Sign out of lookout?") },
            text = {
                Text("This device forgets the router's address and access key. You will need the key to sign in again.")
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmSignOut = false
                    signOut()
                }) {
                    Text("Sign out", color = colors.redText)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmSignOut = false }) {
                    Text("Cancel", color = colors.textSecondary)
                }
            },
            containerColor = colors.card,
            titleContentColor = colors.text,
            textContentColor = colors.textSecondary,
        )
    }

    if (confirmInstall) {
        val latest = update.value?.latest
        AlertDialog(
            onDismissRequest = { confirmInstall = false },
            title = { Text("Update lookout?") },
            text = {
                Text(
                    "lookout " + (latest ?: "on the router") + " installs on the router now. lookout restarts during the update," +
                        " so this app loses its connection for about a minute and remote access drops with it." +
                        " Settings and history are kept.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmInstall = false
                    installNow()
                }) {
                    Text("Update now", color = colors.redText)
                }
            },
            dismissButton = {
                TextButton(onClick = { confirmInstall = false }) {
                    Text("Cancel", color = colors.textSecondary)
                }
            },
            containerColor = colors.card,
            titleContentColor = colors.text,
            textContentColor = colors.textSecondary,
        )
    }
}

private class SettingsActions(
    val onTheme: (String) -> Unit,
    val onSignOut: () -> Unit,
    val onRetryDashboard: () -> Unit,
    val onCheckUpdate: () -> Unit,
    val onAskInstall: () -> Unit,
    val onRetryUpdate: () -> Unit,
    val onRetryRemote: () -> Unit,
    val onAdblock: (Boolean) -> Unit,
    val onAdblockUpdate: () -> Unit,
    val onSites: (Boolean) -> Unit,
    val onUnblock: (String) -> Unit,
    val onOpenUrl: (SettingsSection, String) -> Unit,
    val onOpenRouterSettings: () -> Unit,
)

private data class SettingsUi(
    val dashboard: DashboardState,
    val session: Session?,
    val routerName: String?,
    val theme: String,
    val update: Async<UpdateInfo>,
    val remote: Async<RemoteInfo>,
    val checking: Boolean,
    val installing: Boolean,
    val installLost: Boolean,
    val lastJob: UpdateJob?,
    val installBaselineId: String?,
    val notice: SectionNotice?,
    val adPending: Boolean?,
    val adBusy: Boolean,
    val sitesPending: Boolean?,
    val featuresBusy: Boolean,
    val unblocking: String?,
)

private val SettingsSections = SettingsSection.entries.toList()

@Composable
private fun CompactSettings(ui: SettingsUi, actions: SettingsActions) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val active by remember {
        derivedStateOf {
            val index = (listState.firstVisibleItemIndex - 2).coerceAtLeast(0)
            SettingsSections.getOrNull(index) ?: SettingsSections.first()
        }
    }
    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        item(key = "header") {
            PageHeader("Settings", "This router, updates and what lookout records")
        }
        item(key = "index") {
            SegmentedChips(
                options = SettingsSections.map { it.key to it.title },
                selected = active.key,
                onSelect = { key ->
                    val index = SettingsSections.indexOfFirst { it.key == key }
                    if (index >= 0) scope.launch { listState.animateScrollToItem(index + 2) }
                },
                scrollable = true,
            )
        }
        SettingsSections.forEach { section ->
            item(key = section.key) {
                Column {
                    SectionHeader(section.title)
                    Spacer(Modifier.height(10.dp))
                    SettingsSectionBody(section, ui, actions)
                }
            }
        }
    }
}

@Composable
private fun TabletSettings(
    ui: SettingsUi,
    actions: SettingsActions,
    selectedKey: String,
    onSelect: (String) -> Unit,
) {
    val colors = LookoutTheme.colors
    val selected = SettingsSections.firstOrNull { it.key == selectedKey } ?: SettingsSections.first()
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val listWidth = if (maxWidth >= 900.dp) 280.dp else 220.dp
        Row(Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier
                    .width(listWidth)
                    .fillMaxHeight()
                    .background(colors.card)
                    .padding(horizontal = 10.dp, vertical = 14.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                SettingsSections.forEach { section ->
                    CategoryRow(section, section.key == selected.key) { onSelect(section.key) }
                }
            }
            Box(Modifier.width(1.dp).fillMaxHeight().background(colors.line))
            Column(Modifier.weight(1f).fillMaxHeight()) {
                Column(Modifier.padding(start = 20.dp, top = 18.dp, end = 20.dp)) {
                    PageHeader("Settings", "This router, updates and what lookout records")
                }
                key(selected.key) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState())
                            .padding(start = 20.dp, top = 14.dp, end = 20.dp, bottom = 28.dp),
                    ) {
                        Column(Modifier.widthIn(max = 760.dp)) {
                            SectionHeader(selected.title)
                            Spacer(Modifier.height(10.dp))
                            SettingsSectionBody(selected, ui, actions)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CategoryRow(section: SettingsSection, selected: Boolean, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) colors.soft else Color.Transparent)
            .clickable(onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(
                section.title,
                style = MaterialTheme.typography.bodyMedium,
                color = if (selected) colors.text else colors.textSecondary,
                fontWeight = if (selected) FontWeight.Medium else FontWeight.Normal,
            )
            Text(
                section.summary,
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun SettingsSectionBody(section: SettingsSection, ui: SettingsUi, actions: SettingsActions) {
    val sectionNotice = ui.notice?.takeIf { it.section == section.key }
    val dashboard = ui.dashboard
    when (section) {
        SettingsSection.Connection -> ConnectionPanel(
            session = ui.session,
            routerName = ui.routerName,
            model = dashboard.state?.router?.model,
            theme = ui.theme,
            notice = sectionNotice,
            onTheme = actions.onTheme,
            onSignOut = actions.onSignOut,
        )
        SettingsSection.Router -> RouterPanel(
            state = dashboard.state,
            dashboard = dashboard,
            onRetry = actions.onRetryDashboard,
        )
        SettingsSection.Updates -> UpdatesPanel(
            update = ui.update,
            checking = ui.checking,
            installing = ui.installing,
            installLost = ui.installLost,
            lastJob = ui.lastJob,
            installBaselineId = ui.installBaselineId,
            notice = sectionNotice,
            onCheck = actions.onCheckUpdate,
            onInstall = actions.onAskInstall,
            onRetry = actions.onRetryUpdate,
            onOpenUrl = { url -> actions.onOpenUrl(section, url) },
        )
        SettingsSection.Adblock -> AdblockPanel(
            info = dashboard.state?.adblock,
            dashboard = dashboard,
            pending = ui.adPending,
            busy = ui.adBusy,
            notice = sectionNotice,
            onRetry = actions.onRetryDashboard,
            onToggle = actions.onAdblock,
            onUpdateList = actions.onAdblockUpdate,
            onOpenUrl = { url -> actions.onOpenUrl(section, url) },
        )
        SettingsSection.Recording -> RecordingPanel(
            dns = dashboard.state?.dns,
            features = dashboard.state?.features,
            sync = dashboard.state?.sync,
            pending = ui.sitesPending,
            busy = ui.featuresBusy,
            notice = sectionNotice,
            onSites = actions.onSites,
        )
        SettingsSection.Remote -> RemotePanel(
            remote = ui.remote,
            notice = sectionNotice,
            onRetry = actions.onRetryRemote,
            onOpenSettings = actions.onOpenRouterSettings,
        )
        SettingsSection.Blocked -> BlockedPanel(
            state = dashboard.state,
            dashboard = dashboard,
            unblocking = ui.unblocking,
            notice = sectionNotice,
            onRetry = actions.onRetryDashboard,
            onUnblock = actions.onUnblock,
        )
        SettingsSection.About -> AboutPanel(
            routerVersion = dashboard.state?.version,
            notice = sectionNotice,
            onOpenUrl = { url -> actions.onOpenUrl(section, url) },
        )
    }
}
