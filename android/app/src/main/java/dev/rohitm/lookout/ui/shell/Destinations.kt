package dev.rohitm.lookout.ui.shell

import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountTree
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Insights
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Public
import androidx.compose.material.icons.outlined.Router
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Shield
import androidx.compose.material.icons.outlined.Wifi
import androidx.compose.ui.graphics.vector.ImageVector

data class Dest(
    val route: String,
    val label: String,
    val icon: ImageVector,
    val description: String = "",
)

object Dests {
    val home = Dest("home", "Home", Icons.Outlined.Home, "Internet, traffic and what is on the network")
    val devices = Dest("devices", "Devices", Icons.Outlined.Devices, "Every phone, computer and smart device")
    val insights = Dest("insights", "Insights", Icons.Outlined.Insights, "Daily usage, events and the last 30 days")
    val map = Dest("map", "Map", Icons.Outlined.Public, "Where the network's data goes")
    val topology = Dest("topology", "Topology", Icons.Outlined.AccountTree, "How the network is wired")
    val wifi = Dest("wifi", "Wi-Fi", Icons.Outlined.Wifi, "Radios, channels and signal")
    val aps = Dest("access-points", "Access points", Icons.Outlined.Router, "Every box that gives out Wi-Fi")
    val vpn = Dest("vpn", "VPN", Icons.Outlined.Shield, "Send chosen devices through a connection")
    val live = Dest("live", "Live", Icons.Outlined.Bolt, "Connections as they open")
    val performance = Dest("performance", "Performance", Icons.Outlined.Memory, "Processor, memory and services")
    val settings = Dest("settings", "Settings", Icons.Outlined.Settings, "Router, updates, ad blocker and privacy")

    val more = Dest("more", "More", Icons.Outlined.MoreHoriz, "Every other part of lookout")
    val phoneTabs = listOf(home, devices, insights)
    val rail = listOf(home, devices, insights, map, topology, wifi, aps, vpn, live, performance)
}