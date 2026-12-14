package dev.rohitm.lookout.feature.devices

import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.asStringOrNull
import dev.rohitm.lookout.data.str
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

internal enum class DeviceType(val label: String) {
    Phone("Phone"),
    Laptop("Laptop"),
    Tablet("Tablet"),
    TV("TV"),
    Speaker("Speaker"),
    IoT("IoT"),
    Unknown("Unknown"),
}

internal data class MdnsInfo(
    val name: String?,
    val model: String?,
    val maker: String?,
    val services: List<String>,
)

internal data class DeviceInfo(
    val displayName: String,
    val type: DeviceType,
    val kindText: String,
    val vendorText: String?,
    val mdnsName: String?,
    val mdnsMaker: String?,
    val mdnsModel: String?,
    val services: List<String>,
) {
    val headline: String
        get() {
            val vendor = vendorText?.takeIf { it.isNotBlank() }
            return if (vendor == null || kindText.contains(vendor, ignoreCase = true)) kindText
            else "$kindText · $vendor"
        }
}

internal data class DeviceListItem(val device: ClientDevice, val info: DeviceInfo) {
    val connectionKey: String get() = connectionKeyOf(device)
}

internal fun mdnsInfoOf(device: ClientDevice): MdnsInfo? {
    val obj = device.mdns as? JsonObject ?: return null
    val name = obj["name"]?.asStringOrNull()?.takeIf { it.isNotBlank() }
    val model = obj["model"]?.asStringOrNull()?.takeIf { it.isNotBlank() }
    val maker = obj["maker"]?.asStringOrNull()?.takeIf { it.isNotBlank() }
    val services = (obj["services"] as? JsonArray)?.mapNotNull { it.asStringOrNull() } ?: emptyList()
    if (name == null && model == null && maker == null && services.isEmpty()) return null
    return MdnsInfo(name, model, maker, services)
}

internal fun prettyHost(host: String): String {
    var s = host.replace(Regex("(?i)^(MacBook)(Pro|Air)"), "$1 $2")
    s = s.replace(Regex("^(iPhone|iPad|iMac)(?=[A-Z0-9])"), "$1 ")
    return s.replace(Regex("[-_]+"), " ").trim()
}

internal fun displayNameOf(device: ClientDevice, mdns: MdnsInfo?): String =
    mdns?.name?.takeIf { it.isNotBlank() }
        ?: device.host?.let { prettyHost(it) }?.takeIf { it.isNotBlank() }
        ?: device.mac

// Maker prefixes the dashboard knows (router/www/app.js OUI). Only these four: anything else
// would be guessing a vendor from a MAC prefix we do not actually have a table for.
private val OuiVendors = mapOf(
    "38:9b:73" to "TCL",
    "d8:d6:68" to "Tuya",
    "60:32:b1" to "TP-Link",
    "3c:f7:5d" to "Airtel",
)

private fun hostVendor(h: String): String? = when {
    listOf("samsung", "galaxy").any { h.contains(it) } -> "Samsung"
    listOf("xiaomi", "redmi", "poco", "zhimi", "yeelink", "lumi").any { h.contains(it) } -> "Xiaomi"
    h.contains("oneplus") -> "OnePlus"
    h.contains("pixel") -> "Google"
    h.contains("espressif") -> "Espressif"
    else -> null
}

/**
 * Device type, kind and vendor inferred from the hostname and what the device announces
 * over mDNS, following the web dashboard's classify() (router/www/app.js). Guesses from
 * apps and domains are only used when neither gives an answer.
 */
internal fun classifyDevice(device: ClientDevice): DeviceInfo {
    val mdns = mdnsInfoOf(device)
    val displayName = displayNameOf(device, mdns)
    val h = (device.host ?: "").lowercase()
    val ouiVendor = OuiVendors[device.mac.lowercase().take(8)]

    var type = DeviceType.Unknown
    var kind = "Unknown device"
    var vendor: String? = mdns?.maker ?: ouiVendor

    fun set(t: DeviceType, k: String, v: String? = vendor) {
        type = t; kind = k; if (v != null) vendor = v
    }

    val isPad = h.contains("tablet") || Regex("(^|[-_])pad($|[-_0-9])").containsMatchIn(h) || h.contains("-pad-")
    when {
        h.contains("iphone") -> set(DeviceType.Phone, "iPhone", "Apple")
        h.contains("ipad") -> set(DeviceType.Tablet, "iPad", "Apple")
        isPad -> set(DeviceType.Tablet, "Tablet", hostVendor(h))
        h.contains("macbook") -> set(DeviceType.Laptop, "MacBook", "Apple")
        h.contains("imac") || h.contains("macmini") || h.contains("macpro") || h.contains("macstudio") ||
            h == "mac" || h.startsWith("mac-") -> set(DeviceType.Laptop, "Mac", "Apple")
        h.contains("oneplus") -> set(DeviceType.Phone, "OnePlus phone", "OnePlus")
        listOf("android", "galaxy", "redmi", "pixel", "vivo", "oppo", "realme", "poco").any { h.contains(it) } ->
            set(DeviceType.Phone, "Android phone", hostVendor(h))
        h.contains("homepod") -> set(DeviceType.Speaker, "HomePod", "Apple")
        listOf("echo", "nest", "speaker").any { h.contains(it) } -> set(DeviceType.Speaker, "Smart speaker")
        listOf("tv", "bravia", "roku", "firetv", "chromecast").any { h.contains(it) } -> set(DeviceType.TV, "TV")
        h.contains("playstation") || Regex("(^|[^a-z])ps[345]($|[^a-z0-9])").containsMatchIn(h) ->
            set(DeviceType.TV, if (h.contains("ps5")) "PlayStation 5" else if (h.contains("ps4")) "PlayStation 4" else "PlayStation")
        h.contains("printer") -> set(DeviceType.IoT, "Printer")
        listOf("diskstation", "synology", "qnap").any { h.contains(it) } ||
            Regex("(^|[^a-z])nas([^a-z]|$)").containsMatchIn(h) -> set(DeviceType.Laptop, "Network storage")
        h.contains("espressif") || h.contains("esp_") || h.contains("esp-") ->
            set(DeviceType.IoT, "Smart-home device", "Espressif")
        listOf("zhimi", "xiaomi", "mi-", "yeelink", "lumi").any { h.contains(it) } ->
            set(DeviceType.IoT, "Xiaomi device", "Xiaomi")
        h.startsWith("desktop-") || h.startsWith("laptop-") || h.contains("windows") ->
            set(DeviceType.Laptop, "Windows PC")
        ouiVendor == "TCL" -> set(DeviceType.TV, "TCL TV", "TCL")
        ouiVendor == "Tuya" -> set(DeviceType.IoT, "Tuya smart device", "Tuya")
        ouiVendor == "TP-Link" -> set(DeviceType.Unknown, "TP-Link router", "TP-Link")
    }

    // Guesses from traffic, only when the hostname said nothing.
    if (type == DeviceType.Unknown && kind == "Unknown device") {
        val apps = mutableSetOf<String>()
        device.dns?.apps?.forEach { if (it.isNotEmpty()) apps.add(it.str(0)) }
        device.appBytes.forEach { if (it.isNotEmpty()) apps.add(it.str(0)) }
        val doms = device.dns?.domains?.joinToString(" ") { it.str(0) }?.lowercase().orEmpty()
        when {
            (apps.contains("iCloud") || apps.contains("Apple")) && !doms.contains("gstatic") && !doms.contains("android") ->
                set(DeviceType.Phone, "Apple device", "Apple")
            listOf("connectivitycheck", "android.", "play.googleapis", "stayfree").any { doms.contains(it) } ->
                set(DeviceType.Phone, "Android phone", "Android")
            apps.contains("Microsoft") || doms.contains("msftconnecttest") || doms.contains("windowsupdate") ->
                set(DeviceType.Laptop, "Windows PC", "Microsoft")
            apps.contains("Grammarly") || doms.contains("signaler-pa") || doms.contains("clients6.google") || doms.contains("chrome") ->
                set(DeviceType.Laptop, "Laptop with Chrome", "Chrome")
            apps.contains("Tuya") -> set(DeviceType.IoT, "Tuya smart device", "Tuya")
            apps.contains("Xiaomi") -> set(DeviceType.IoT, "Xiaomi device", "Xiaomi")
        }
    }

    // What the device says about itself over mDNS beats any guess.
    val model = mdns?.model.orEmpty()
    val modelLow = model.lowercase()
    val svcs = mdns?.services?.map { it.lowercase() }?.toSet().orEmpty()
    val maker = mdns?.maker
    when {
        modelLow.startsWith("appletv") -> set(DeviceType.TV, "Apple TV", "Apple")
        modelLow.startsWith("audioaccessory") -> set(DeviceType.Speaker, "HomePod", "Apple")
        modelLow.startsWith("macbookair") -> set(DeviceType.Laptop, "MacBook Air", "Apple")
        modelLow.startsWith("macbookpro") -> set(DeviceType.Laptop, "MacBook Pro", "Apple")
        modelLow.startsWith("imac") || modelLow.startsWith("macmini") || modelLow.startsWith("macpro") ||
            modelLow.startsWith("macstudio") -> set(DeviceType.Laptop, "Mac", "Apple")
        modelLow.startsWith("macbook") || modelLow.startsWith("mac") -> set(DeviceType.Laptop, "Mac", "Apple")
        modelLow.startsWith("iphone") -> set(DeviceType.Phone, "iPhone", "Apple")
        modelLow.startsWith("ipad") -> set(DeviceType.Tablet, "iPad", "Apple")
        svcs.contains("cast") -> {
            val speakerish = listOf("mini", "audio", "home", "speaker", "hub").any { modelLow.contains(it) } &&
                !modelLow.contains("tv")
            if (speakerish) set(DeviceType.Speaker, model.ifBlank { "Google speaker" }, maker)
            else set(DeviceType.TV, model.ifBlank { "Chromecast" }, maker)
        }
        svcs.contains("firetv") -> set(DeviceType.TV, "Fire TV", maker)
        svcs.contains("androidtv") -> set(DeviceType.TV, "Android TV", "Android")
        svcs.contains("airplay") && maker != null -> set(DeviceType.TV, "$maker TV", maker)
        svcs.contains("airplay") -> set(DeviceType.TV, "AirPlay TV", maker)
        svcs.contains("printer") -> set(DeviceType.IoT, "Printer", maker)
        svcs.contains("homekit") -> set(DeviceType.IoT, "HomeKit device", maker)
        svcs.contains("companion") && type == DeviceType.Unknown -> set(DeviceType.Unknown, "Apple device", "Apple")
    }

    return DeviceInfo(
        displayName = displayName,
        type = type,
        kindText = kind,
        vendorText = vendor ?: ouiVendor,
        mdnsName = mdns?.name,
        mdnsMaker = mdns?.maker,
        mdnsModel = mdns?.model,
        services = mdns?.services.orEmpty(),
    )
}

internal fun connectionKeyOf(device: ClientDevice): String {
    if (device.offline) return "unknown"
    return when (device.link?.type) {
        "wifi" -> device.link?.band?.takeIf { it == "2.4" || it == "5" || it == "6" } ?: "unknown"
        "wired" -> "wired"
        else -> "unknown"
    }
}

internal fun connectionLabelOf(key: String): String = when (key) {
    "wired" -> "Wired"
    "unknown" -> "Unknown"
    else -> Fmt.band(key)
}

internal fun connectionTextOf(device: ClientDevice): String = when (connectionKeyOf(device)) {
    "wired" -> "Wired" + (device.link?.port?.takeIf { it.isNotBlank() }?.let { " · port $it" } ?: "")
    "unknown" -> if (device.offline) "Offline" else "Connection not known"
    else -> Fmt.band(device.link?.band)
}

internal fun isYouDevice(state: LookoutState, device: ClientDevice): Boolean =
    state.you?.mac?.equals(device.mac, ignoreCase = true) == true

internal fun hasVpn(device: ClientDevice): Boolean {
    val v = device.vpn ?: return false
    return v.state != "off"
}

internal fun nodeNameOf(state: LookoutState, device: ClientDevice): String? {
    val id = device.node?.takeIf { it.isNotBlank() } ?: return null
    return state.nodes.firstOrNull { it.id == id }?.name?.takeIf { it.isNotBlank() } ?: "Access point"
}

internal fun segmentLabelOf(state: LookoutState, segmentId: String?): String? {
    if (segmentId.isNullOrBlank()) return null
    val segments = state.lan?.segments.orEmpty()
    val seg = segments.firstOrNull { it.id == segmentId } ?: return segmentId
    if (segments.indexOf(seg) == 0) return "Main"
    val role = seg.role
    if (role == "guest" && segments.count { it.role == "guest" } == 1) return "Guest"
    if (role == "iot" && segments.count { it.role == "iot" } == 1) return "IoT"
    return seg.id ?: segmentId
}

internal fun searchHaystack(device: ClientDevice, info: DeviceInfo, segmentLabel: String?): String {
    val parts = mutableListOf<String>()
    parts += info.displayName
    parts += device.host.orEmpty()
    parts += device.mac
    parts += device.ip4.orEmpty()
    parts += device.ip6.joinToString(" ")
    parts += device.link?.ssid.orEmpty()
    parts += device.link?.port.orEmpty()
    parts += info.kindText
    parts += info.vendorText.orEmpty()
    parts += info.type.label
    parts += info.mdnsName.orEmpty()
    parts += info.mdnsMaker.orEmpty()
    parts += info.mdnsModel.orEmpty()
    parts += info.services.joinToString(" ")
    parts += segmentLabel.orEmpty()
    device.using?.apps?.forEach { parts += it.str(0) }
    device.using?.sites?.forEach { parts += it.str(0) }
    device.dns?.apps?.forEach { parts += it.str(0) }
    device.dns?.domains?.forEach { parts += it.str(0) }
    device.appBytes.forEach { parts += it.str(0) }
    device.flows.forEach { parts += it.str(0); parts += it.str(4) }
    return parts.joinToString(" ").lowercase()
}

private fun csvCell(value: String): String =
    if (value.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) "\"" + value.replace("\"", "\"\"") + "\"" else value

internal fun buildDevicesCsv(items: List<DeviceListItem>): String {
    val header = listOf("name", "mac", "ip", "connection", "signal_dbm", "download_bps", "upload_bps", "first_seen")
    val lines = mutableListOf(header.joinToString(",") { csvCell(it) })
    for (item in items) {
        val d = item.device
        val ip = d.ip4?.takeIf { it.isNotBlank() }
            ?: d.ip6.firstOrNull { !it.startsWith("fe80", ignoreCase = true) }
            ?: d.ip6.firstOrNull().orEmpty()
        val row = listOf(
            item.info.displayName,
            d.mac,
            ip,
            connectionLabelOf(item.connectionKey),
            d.signal?.toString().orEmpty(),
            d.downBps.toString(),
            d.upBps.toString(),
            d.firstSeen?.toString().orEmpty(),
        )
        lines += row.joinToString(",") { csvCell(it) }
    }
    return lines.joinToString("\n") + "\n"
}

/**
 * Names set in this session. ClientDevice has no field for the name a device was renamed to
 * (the router sends one, the DTO drops it), so renames are remembered here and applied over
 * the inferred name. Remove once the DTO carries the field.
 */
internal object DeviceNameOverrides {
    private val _names = MutableStateFlow<Map<String, String>>(emptyMap())
    val names: StateFlow<Map<String, String>> = _names.asStateFlow()

    fun set(mac: String, name: String) {
        val updated = _names.value.toMutableMap()
        if (name.isBlank()) updated.remove(mac.lowercase()) else updated[mac.lowercase()] = name
        _names.value = updated
    }
}

internal fun DeviceInfo.withNameOverride(mac: String, names: Map<String, String>): DeviceInfo =
    names[mac.lowercase()]?.takeIf { it.isNotBlank() }?.let { copy(displayName = it) } ?: this

// mDNS service keys as the dashboard words them (app.js SVC).
internal fun serviceLabel(key: String): String = when (key.lowercase()) {
    "airplay" -> "AirPlay"
    "raop" -> "AirPlay audio"
    "cast" -> "Google Cast"
    "homekit" -> "HomeKit"
    "spotify" -> "Spotify Connect"
    "printer" -> "printing"
    "firetv" -> "Fire TV"
    "androidtv" -> "Android TV remote"
    else -> key
}