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
import kotlinx.serialization.json.JsonObject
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

    var selectedKey by rememberSaveable { mutableStateOf(SettingsSection.Network.key) }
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
    var perfPending by remember { mutableStateOf<Boolean?>(null) }
    var perfBusy by remember { mutableStateOf(false) }
    var dnsPending by remember { mutableStateOf<String?>(null) }
    var dnsBusy by remember { mutableStateOf(false) }
    var domainBusy by remember { mutableStateOf(false) }
    var adguard by remember { mutableStateOf(Async<JsonObject>()) }
    var adguardBusy by remember { mutableStateOf(false) }
    var resetBusy by remember { mutableStateOf(false) }
    var unblocking by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<SectionNotice?>(null) }
    var confirmSignOut by remember { mutableStateOf(false) }
    var confirmInstall by remember { mutableStateOf(false) }
    var confirmResetAll by remember { mutableStateOf(false) }

    fun say(section: SettingsSection, text: String, tone: NoticeTone, panel: String? = null) {
        notice = SectionNotice(section.key, text, tone, panel)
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

    fun openRouterSettings(path: String = "/settings") {
        val base = session?.baseUrl
        if (base.isNullOrBlank()) {
            say(SettingsSection.Access, "The router's address isn't known.", NoticeTone.Failure, "remote")
        } else {
            openExternal(SettingsSection.Access, base.trimEnd('/') + path)
        }
    }

    fun checkNow() {
        if (checking || installing) return
        checking = true
        notice = null
        scope.launch {
            try {
                repository.apiAction("update_check", long = true)
                loadUpdate()
                val doc = update.value
                val text = when {
                    doc == null -> "Checked, but the answer couldn't be read."
                    doc.status == "error" -> "The router couldn't reach the update site."
                    doc.newer -> if (doc.latest != null) "lookout " + doc.latest + " is available." else "A newer version is available."
                    else -> "lookout is up to date."
                }
                val tone = if (doc == null || doc.status == "error") NoticeTone.Warning else NoticeTone.Success
                say(SettingsSection.System, text, tone, "updates")
            } catch (e: ApiException) {
                val text = when (e.code) {
                    "busy" -> "A check is already running. Try again in a minute."
                    "update_failed" -> "The router couldn't check for updates."
                    else -> repository.messageFor(e)
                }
                say(SettingsSection.System, text, NoticeTone.Failure, "updates")
                loadUpdate()
            } catch (e: Exception) {
                say(SettingsSection.System, repository.messageFor(e), NoticeTone.Failure, "updates")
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
                authEnded -> say(SettingsSection.System, "Your session ended. Sign in again.", NoticeTone.Failure, "updates")
                job != null && job.done && job.ok == true ->
                    say(
                        SettingsSection.System,
                        "lookout " + (job.to ?: "is updated") + " is installed.",
                        NoticeTone.Success,
                        "updates",
                    )
                job != null && job.done -> say(
                    SettingsSection.System,
                    "The update to " + (job.to ?: "lookout") + " didn't finish." +
                        (job.from?.let { " lookout " + it + " is running." } ?: ""),
                    NoticeTone.Failure,
                    "updates",
                )
                job != null && !job.done -> say(
                    SettingsSection.System,
                    "The update is still running on the router. Open Updates again in a few minutes to see the result.",
                    NoticeTone.Warning,
                    "updates",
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
                    say(SettingsSection.System, text, NoticeTone.Failure, "updates")
                }
                lost -> say(
                    SettingsSection.System,
                    "The router hasn't answered. The update may still be running on it.",
                    NoticeTone.Warning,
                    "updates",
                )
                else -> say(
                    SettingsSection.System,
                    "The router didn't report the update. Check again in a minute.",
                    NoticeTone.Warning,
                    "updates",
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
                say(SettingsSection.Blocking, if (on) "Ad blocking is on." else "Ad blocking is off.", NoticeTone.Success, "adblock")
            } catch (e: Exception) {
                adPending = null
                say(SettingsSection.Blocking, repository.messageFor(e), NoticeTone.Failure, "adblock")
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
                say(SettingsSection.Blocking, "The block list was updated.", NoticeTone.Success, "adblock")
            } catch (e: Exception) {
                say(SettingsSection.Blocking, repository.messageFor(e), NoticeTone.Failure, "adblock")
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

    fun setPerformance(on: Boolean) {
        if (perfBusy) return
        perfPending = on
        perfBusy = true
        scope.launch {
            try {
                repository.apiAction(
                    "features",
                    buildJsonObject { put("set", buildJsonObject { put("performance", on) }) },
                )
                repository.refresh()
                say(
                    SettingsSection.Recording,
                    if (on) "Performance monitoring is on." else "Performance monitoring is off. The Performance charts show a gap for now.",
                    NoticeTone.Success,
                )
            } catch (e: Exception) {
                perfPending = null
                say(SettingsSection.Recording, repository.messageFor(e), NoticeTone.Failure)
            } finally {
                perfBusy = false
            }
        }
    }

    fun setDnsProvider(provider: String) {
        if (dnsBusy) return
        dnsPending = provider
        dnsBusy = true
        notice = null
        scope.launch {
            try {
                repository.apiAction("dns_provider", buildJsonObject { put("provider", provider) })
                repository.refresh()
                val label = when (provider) {
                    "google" -> "Google"
                    "cloudflare" -> "Cloudflare"
                    else -> "your provider's own"
                }
                say(SettingsSection.Network, "DNS lookups now use $label servers.", NoticeTone.Success, "dns")
            } catch (e: Exception) {
                dnsPending = null
                say(SettingsSection.Network, repository.messageFor(e), NoticeTone.Failure, "dns")
            } finally {
                dnsBusy = false
            }
        }
    }

    fun setDomain(domain: String, deny: Boolean, add: Boolean) {
        if (domainBusy) return
        domainBusy = true
        notice = null
        scope.launch {
            try {
                val body = buildJsonObject {
                    put("domain", domain)
                    if (deny) put("block", add) else put("allow", add)
                }
                repository.apiAction(if (deny) "adblock_deny" else "adblock_allow", body)
                repository.refresh()
                val verb = when {
                    deny && add -> "blocked"
                    deny -> "no longer blocked"
                    add -> "allowed"
                    else -> "no longer allowed"
                }
                say(SettingsSection.Blocking, "$domain is $verb.", NoticeTone.Success, "domains")
            } catch (e: Exception) {
                say(SettingsSection.Blocking, repository.messageFor(e), NoticeTone.Failure, "domains")
            } finally {
                domainBusy = false
            }
        }
    }

    suspend fun loadAdguard() {
        adguard = adguard.copy(loading = true, error = null)
        try {
            val reply = repository.apiAction(
                "adguard_connection",
                buildJsonObject { put("action", "status") },
                long = true,
            )
            adguard = Async(value = reply)
        } catch (e: ApiException) {
            adguard = if (e.code == "op" || e.status == 404) Async(absent = true)
            else Async(error = repository.messageFor(e))
        } catch (e: Exception) {
            adguard = Async(error = repository.messageFor(e))
        }
    }

    fun adguardAction(body: JsonObject) {
        if (adguardBusy) return
        adguardBusy = true
        adguard = adguard.copy(loading = true, error = null)
        scope.launch {
            try {
                val reply = repository.apiAction("adguard_connection", body, long = true)
                adguard = Async(value = reply)
                repository.refresh()
            } catch (e: Exception) {
                adguard = adguard.copy(loading = false, error = repository.messageFor(e))
            } finally {
                adguardBusy = false
            }
        }
    }

    fun resetAllHistory() {
        if (resetBusy) return
        resetBusy = true
        notice = null
        scope.launch {
            try {
                repository.apiAction("reset_all", long = true)
                repository.refresh()
                say(SettingsSection.Recording, "Saved history was erased. Recording starts again.", NoticeTone.Success)
            } catch (e: Exception) {
                say(SettingsSection.Recording, repository.messageFor(e), NoticeTone.Failure)
            } finally {
                resetBusy = false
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
                say(SettingsSection.Blocking, "The device was unblocked.", NoticeTone.Success, "blocked")
            } catch (e: Exception) {
                say(SettingsSection.Blocking, repository.messageFor(e), NoticeTone.Failure, "blocked")
            } finally {
                unblocking = null
            }
        }
    }

    LaunchedEffect(Unit) {
        loadUpdate()
        loadRemote()
        loadAdguard()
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
    val perfValue = dashboard.state?.features?.performanceOn
    LaunchedEffect(perfValue, perfPending) {
        if (perfPending != null && perfValue == perfPending) perfPending = null
    }
    LaunchedEffect(perfPending) {
        val pending = perfPending ?: return@LaunchedEffect
        delay(PENDING_TIMEOUT_MS)
        if (perfPending == pending) perfPending = null
    }
    val dnsValue = dashboard.state?.dns?.upstream?.provider
    LaunchedEffect(dnsValue, dnsPending) {
        if (dnsPending != null && dnsValue == dnsPending) dnsPending = null
    }
    LaunchedEffect(dnsPending) {
        val pending = dnsPending ?: return@LaunchedEffect
        delay(PENDING_TIMEOUT_MS)
        if (dnsPending == pending) dnsPending = null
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
        perfPending = perfPending,
        perfBusy = perfBusy,
        dnsPending = dnsPending,
        dnsBusy = dnsBusy,
        domainBusy = domainBusy,
        adguard = adguard,
        adguardBusy = adguardBusy,
        resetBusy = resetBusy,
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
        onPerformance = { setPerformance(it) },
        onDnsProvider = { setDnsProvider(it) },
        onDeny = { setDomain(it, deny = true, add = true) },
        onUnDeny = { setDomain(it, deny = true, add = false) },
        onAllow = { setDomain(it, deny = false, add = true) },
        onUnAllow = { setDomain(it, deny = false, add = false) },
        onAdguardRefresh = { scope.launch { loadAdguard() } },
        onAdguardConnect = { url, user, pass ->
            adguardAction(buildJsonObject {
                put("action", "connect"); put("url", url); put("user", user); put("password", pass)
            })
        },
        onAdguardDisconnect = { adguardAction(buildJsonObject { put("action", "disconnect") }) },
        onResetAll = { confirmResetAll = true },
        onUnblock = { unblock(it) },
        onOpenUrl = { section, url -> openExternal(section, url) },
        onOpenRouterSettings = { path -> openRouterSettings(path) },
    )

    val compactLayout = LocalWindowClass.current != WindowClass.Expanded
    if (compactLayout) {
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

    if (confirmResetAll) {
        AlertDialog(
            onDismissRequest = { confirmResetAll = false },
            title = { Text("Erase all local history?") },
            text = {
                Text("This permanently removes recorded activity, queued uploads and saved names and icons for offline devices. Your settings and copies already sent to the cloud stay in place.")
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmResetAll = false
                    resetAllHistory()
                }) { Text("Erase all history", color = colors.redText) }
            },
            dismissButton = {
                TextButton(onClick = { confirmResetAll = false }) { Text("Cancel", color = colors.textSecondary) }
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
    val onPerformance: (Boolean) -> Unit,
    val onDnsProvider: (String) -> Unit,
    val onDeny: (String) -> Unit,
    val onUnDeny: (String) -> Unit,
    val onAllow: (String) -> Unit,
    val onUnAllow: (String) -> Unit,
    val onAdguardRefresh: () -> Unit,
    val onAdguardConnect: (String, String, String) -> Unit,
    val onAdguardDisconnect: () -> Unit,
    val onResetAll: () -> Unit,
    val onUnblock: (String) -> Unit,
    val onOpenUrl: (SettingsSection, String) -> Unit,
    val onOpenRouterSettings: (String) -> Unit,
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
    val perfPending: Boolean?,
    val perfBusy: Boolean,
    val dnsPending: String?,
    val dnsBusy: Boolean,
    val domainBusy: Boolean,
    val adguard: Async<JsonObject>,
    val adguardBusy: Boolean,
    val resetBusy: Boolean,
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
    fun noticeFor(panel: String? = null): SectionNotice? =
        ui.notice?.takeIf { it.section == section.key && (it.panel == null || it.panel == panel) }
    val dashboard = ui.dashboard
    when (section) {
        SettingsSection.Network -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            RouterPanel(
                state = dashboard.state,
                dashboard = dashboard,
                onRetry = actions.onRetryDashboard,
            )
            DnsProviderPanel(
                dns = dashboard.state?.dns,
                pending = ui.dnsPending,
                busy = ui.dnsBusy,
                notice = noticeFor("dns"),
                onProvider = actions.onDnsProvider,
            )
        }
        SettingsSection.Recording -> RecordingPanel(
            dashboard = dashboard,
            pending = ui.sitesPending,
            busy = ui.featuresBusy,
            pendingPerformance = ui.perfPending,
            perfBusy = ui.perfBusy,
            resetBusy = ui.resetBusy,
            notice = noticeFor(),
            onRetry = actions.onRetryDashboard,
            onSites = actions.onSites,
            onPerformance = actions.onPerformance,
            onResetAll = actions.onResetAll,
            onOpenSettings = { actions.onOpenRouterSettings("/settings#sRecording") },
        )
        SettingsSection.Blocking -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            AdblockPanel(
                info = dashboard.state?.adblock,
                dashboard = dashboard,
                pending = ui.adPending,
                busy = ui.adBusy,
                notice = noticeFor("adblock"),
                onRetry = actions.onRetryDashboard,
                onToggle = actions.onAdblock,
                onUpdateList = actions.onAdblockUpdate,
                onOpenUrl = { url -> actions.onOpenUrl(section, url) },
            )
            DomainRulesPanel(
                info = dashboard.state?.adblock,
                dashboard = dashboard,
                busy = ui.domainBusy,
                notice = noticeFor("domains"),
                onDeny = actions.onDeny,
                onUnDeny = actions.onUnDeny,
                onAllow = actions.onAllow,
                onUnAllow = actions.onUnAllow,
            )
            AdGuardPanel(
                doc = ui.adguard,
                busy = ui.adguardBusy,
                notice = noticeFor("adguard"),
                onRefresh = actions.onAdguardRefresh,
                onConnect = actions.onAdguardConnect,
                onDisconnect = actions.onAdguardDisconnect,
            )
            BlockedPanel(
                state = dashboard.state,
                dashboard = dashboard,
                unblocking = ui.unblocking,
                notice = noticeFor("blocked"),
                onRetry = actions.onRetryDashboard,
                onUnblock = actions.onUnblock,
            )
        }
        SettingsSection.Access -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ConnectionPanel(
                session = ui.session,
                routerName = ui.routerName,
                model = dashboard.state?.router?.model,
                notice = noticeFor("connection"),
                onSignOut = actions.onSignOut,
            )
            RemotePanel(
                remote = ui.remote,
                notice = noticeFor("remote"),
                onRetry = actions.onRetryRemote,
                onOpenSettings = { actions.onOpenRouterSettings("/settings#sRemoteC") },
            )
        }
        SettingsSection.System -> Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            UpdatesPanel(
                update = ui.update,
                checking = ui.checking,
                installing = ui.installing,
                installLost = ui.installLost,
                lastJob = ui.lastJob,
                installBaselineId = ui.installBaselineId,
                notice = noticeFor("updates"),
                onCheck = actions.onCheckUpdate,
                onInstall = actions.onAskInstall,
                onRetry = actions.onRetryUpdate,
                onOpenUrl = { url -> actions.onOpenUrl(section, url) },
            )
            AboutPanel(
                routerVersion = dashboard.state?.version,
                notice = noticeFor("about"),
                onOpenUrl = { url -> actions.onOpenUrl(section, url) },
            )
        }
        SettingsSection.Appearance -> AppearancePanel(
            theme = ui.theme,
            onTheme = actions.onTheme,
            notice = noticeFor(),
        )
    }
}
