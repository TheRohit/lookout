package dev.rohitm.lookout.ui.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.UiPrefs
import dev.rohitm.lookout.feature.aps.AccessPointsScreen
import dev.rohitm.lookout.feature.devices.DeviceDetailScreen
import dev.rohitm.lookout.feature.devices.DevicesScreen
import dev.rohitm.lookout.feature.home.HomeScreen
import dev.rohitm.lookout.feature.insights.InsightsScreen
import dev.rohitm.lookout.feature.live.LiveScreen
import dev.rohitm.lookout.feature.map.MapScreen
import dev.rohitm.lookout.feature.more.MoreScreen
import dev.rohitm.lookout.feature.performance.PerformanceScreen
import dev.rohitm.lookout.feature.settings.SettingsScreen
import dev.rohitm.lookout.feature.topology.TopologyScreen
import dev.rohitm.lookout.feature.vpn.VpnScreen
import dev.rohitm.lookout.feature.wifi.WifiScreen
import dev.rohitm.lookout.ui.LocalWindowClass
import dev.rohitm.lookout.ui.WindowClass
import dev.rohitm.lookout.ui.WindowSizeProvider
import dev.rohitm.lookout.ui.components.LookoutWordmark
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.launch

@Composable
fun LookoutShell(repository: LookoutRepository, uiPrefs: UiPrefs, routerName: String?) {
    val dashboard by repository.dashboard.collectAsStateWithLifecycle()
    val nav = rememberNavController()
    WindowSizeProvider {
        if (LocalWindowClass.current == WindowClass.Compact) {
            CompactShell(repository, uiPrefs, routerName, dashboard, nav)
        } else {
            TabletShell(repository, uiPrefs, routerName, dashboard, nav)
        }
    }
}

@Composable
private fun CompactShell(
    repository: LookoutRepository,
    uiPrefs: UiPrefs,
    routerName: String?,
    dashboard: DashboardState,
    nav: NavHostController,
) {
    val scope = rememberCoroutineScope()
    val current by nav.currentBackStackEntryAsState()
    val route = current?.destination?.route.orEmpty()
    Scaffold(
        containerColor = LookoutTheme.colors.page,
        topBar = {
            LookoutTopBar(
                routerName = routerName,
                dashboard = dashboard,
                onBack = when {
                    route in setOf("map", "topology", "wifi", "access-points", "vpn", "live", "performance", "settings") -> ({ nav.popBackStack(); Unit })
                    else -> null
                },
                onSettings = { nav.navigate(Dests.settings.route) { launchSingleTop = true } },
                showSettings = route != Dests.settings.route,
            )
        },
        bottomBar = { CompactBottomBar(route, nav) },
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            ConnectionBanner(dashboard, onRetry = { scope.launch { repository.refresh(showIndicator = true) } })
            LookoutNavHost(nav, repository, uiPrefs, dashboard)
        }
    }
}

@Composable
private fun TabletShell(
    repository: LookoutRepository,
    uiPrefs: UiPrefs,
    routerName: String?,
    dashboard: DashboardState,
    nav: NavHostController,
) {
    val scope = rememberCoroutineScope()
    val current by nav.currentBackStackEntryAsState()
    val route = current?.destination?.route.orEmpty()
    Row(Modifier.fillMaxSize().background(LookoutTheme.colors.page)) {
        LookoutRail(route, nav)
        Column(Modifier.weight(1f).fillMaxHeight()) {
            LookoutTopBar(
                routerName = routerName,
                dashboard = dashboard,
                onSettings = { nav.navigate(Dests.settings.route) { launchSingleTop = true } },
                showSettings = route != Dests.settings.route,
            )
            ConnectionBanner(dashboard, onRetry = { scope.launch { repository.refresh(showIndicator = true) } })
            Box(Modifier.weight(1f).fillMaxWidth().navigationBarsPadding(), contentAlignment = Alignment.TopCenter) {
                Box(Modifier.fillMaxHeight().widthIn(max = 1600.dp).fillMaxWidth()) {
                    LookoutNavHost(nav, repository, uiPrefs, dashboard)
                }
            }
        }
    }
}

@Composable
private fun LookoutTopBar(
    routerName: String?,
    dashboard: DashboardState,
    onBack: (() -> Unit)? = null,
    onSettings: () -> Unit,
    showSettings: Boolean = true,
) {
    val colors = LookoutTheme.colors
    Column(Modifier.fillMaxWidth().background(colors.page)) {
        Row(
            modifier = Modifier
                .statusBarsPadding()
                .fillMaxWidth()
                .height(52.dp)
                .padding(horizontal = 16.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onBack != null) {
                IconButton(onClick = onBack, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Outlined.ArrowBack, "Back", tint = colors.text, modifier = Modifier.size(21.dp))
                }
                Spacer(Modifier.width(2.dp))
            } else {
                LookoutWordmark(size = 22.dp)
                Spacer(Modifier.width(12.dp))
                Box(Modifier.width(1.dp).height(18.dp).background(colors.line))
                Spacer(Modifier.width(12.dp))
            }
            Text(
                routerName?.takeIf { it.isNotBlank() } ?: "lookout",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            if (dashboard.error != null && dashboard.state == null) {
                Tag("Offline", Tone.Red)
                Spacer(Modifier.width(4.dp))
            } else if (dashboard.error != null) {
                Tag("Reconnecting", Tone.Yellow)
                Spacer(Modifier.width(4.dp))
            }
            if (showSettings) {
                IconButton(onClick = onSettings, modifier = Modifier.size(48.dp)) {
                    Icon(Icons.Outlined.Settings, "Settings", tint = colors.textSecondary, modifier = Modifier.size(20.dp))
                }
            }
        }
        Box(Modifier.fillMaxWidth().height(1.dp).background(colors.line))
    }
}

@Composable
private fun ConnectionBanner(dashboard: DashboardState, onRetry: () -> Unit) {
    val colors = LookoutTheme.colors
    val error = dashboard.error ?: return
    if (dashboard.state == null) return
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(colors.yellow.copy(alpha = 0.10f))
            .padding(horizontal = 16.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            error + (if (dashboard.lastUpdated > 0) " Last reading " + Fmt.ago(dashboard.lastUpdated / 1000) + "." else ""),
            style = MaterialTheme.typography.bodySmall,
            color = colors.yellowText,
            modifier = Modifier.weight(1f),
        )
        TextButton(onClick = onRetry) { Text("Retry", color = colors.yellowText, style = MaterialTheme.typography.labelMedium) }
    }
}

@Composable
private fun CompactBottomBar(route: String, nav: NavHostController) {
    val colors = LookoutTheme.colors
    val selectedRoute = when {
        route.startsWith("device/") -> Dests.devices.route
        route in setOf("map", "topology", "wifi", "access-points", "vpn", "live", "performance", "settings") -> Dests.more.route
        else -> route
    }
    val items = Dests.phoneTabs + Dests.more
    NavigationBar(containerColor = colors.card, tonalElevation = 0.dp) {
        items.forEach { dest ->
            val selected = selectedRoute == dest.route
            NavigationBarItem(
                selected = selected,
                onClick = {
                    nav.navigate(dest.route) {
                        popUpTo(nav.graph.findStartDestination().id) { saveState = false }
                        launchSingleTop = true
                    }
                },
                icon = { Icon(dest.icon, dest.label, modifier = Modifier.size(22.dp)) },
                label = { Text(dest.label, style = MaterialTheme.typography.labelMedium) },
                colors = NavigationBarItemDefaults.colors(
                    selectedIconColor = colors.blue,
                    selectedTextColor = colors.blue,
                    unselectedIconColor = colors.textTertiary,
                    unselectedTextColor = colors.textTertiary,
                    indicatorColor = colors.blueSoft,
                ),
            )
        }
    }
}

@Composable
private fun LookoutRail(route: String, nav: NavHostController) {
    val colors = LookoutTheme.colors
    Column(
        modifier = Modifier
            .width(88.dp)
            .fillMaxHeight()
            .background(colors.card)
            .border(width = 1.dp, color = colors.line, shape = RoundedCornerShape(0.dp))
            .statusBarsPadding()
            .navigationBarsPadding(),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Spacer(Modifier.height(10.dp))
        Column(
            modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()).selectableGroup(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Dests.rail.forEach { dest ->
                val selected = route == dest.route || (dest == Dests.devices && route.startsWith("device/"))
                RailItem(dest, selected) {
                    nav.navigate(dest.route) {
                        popUpTo(nav.graph.findStartDestination().id) { saveState = false }
                        launchSingleTop = true
                    }
                }
            }
        }
        Spacer(Modifier.height(4.dp))
        Box(Modifier.width(44.dp).height(1.dp).background(colors.line))
        Spacer(Modifier.height(4.dp))
        RailItem(Dests.settings, route == Dests.settings.route) {
            nav.navigate(Dests.settings.route) { launchSingleTop = true }
        }
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun RailItem(dest: Dest, selected: Boolean, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    Column(
        modifier = Modifier
            .width(80.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(if (selected) colors.soft else Color.Transparent)
            .selectable(selected = selected, role = Role.Tab, onClick = onClick)
            .padding(vertical = 7.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Icon(dest.icon, dest.label, tint = if (selected) colors.blue else colors.textTertiary, modifier = Modifier.size(21.dp))
        Text(
            dest.label,
            style = MaterialTheme.typography.labelSmall.copy(fontSize = 10.sp),
            color = if (selected) colors.text else colors.textTertiary,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun LookoutNavHost(
    nav: NavHostController,
    repository: LookoutRepository,
    uiPrefs: UiPrefs,
    dashboard: DashboardState,
) {
    val scope = rememberCoroutineScope()
    val session by repository.session.collectAsStateWithLifecycle()
    var range by rememberSaveable { mutableStateOf(uiPrefs.range) }
    NavHost(navController = nav, startDestination = Dests.home.route, modifier = Modifier.fillMaxSize()) {
        composable(Dests.home.route) {
            HomeScreen(
                dashboard = dashboard,
                range = range,
                onRangeChange = { range = it; uiPrefs.range = it },
                onRefresh = { scope.launch { repository.refresh(showIndicator = true) } },
                onOpen = { route -> nav.navigate(route) { launchSingleTop = true } },
                onOpenDevice = { mac -> nav.navigate("device/" + android.net.Uri.encode(mac)) },
            )
        }
        composable(Dests.devices.route) {
            DevicesScreen(repository, dashboard, onOpenDevice = { mac -> nav.navigate("device/" + android.net.Uri.encode(mac)) })
        }
        composable("device/{mac}") { entry ->
            val mac = android.net.Uri.decode(entry.arguments?.getString("mac").orEmpty())
            DeviceDetailScreen(repository, mac = mac, onBack = { nav.popBackStack() })
        }
        composable(Dests.insights.route) { InsightsScreen(repository, dashboard) }
        composable(Dests.map.route) { MapScreen(repository) }
        composable(Dests.topology.route) {
            TopologyScreen(repository, dashboard, onOpenDevice = { mac -> nav.navigate("device/" + android.net.Uri.encode(mac)) })
        }
        composable(Dests.wifi.route) { WifiScreen(repository, dashboard) }
        composable(Dests.aps.route) { AccessPointsScreen(repository, dashboard) }
        composable(Dests.vpn.route) { VpnScreen(repository, dashboard) }
        composable(Dests.live.route) { LiveScreen(repository, dashboard) }
        composable(Dests.performance.route) { PerformanceScreen(repository) }
        composable(Dests.settings.route) { SettingsScreen(repository, onSignedOut = { }) }
        composable("more") {
            MoreScreen(
                routerName = session?.routerName,
                address = session?.baseUrl,
                onOpen = { route -> nav.navigate(route) { launchSingleTop = true } },
            )
        }
    }
}