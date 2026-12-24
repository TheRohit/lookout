package dev.rohitm.lookout.feature.devices

import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.LookoutState
import dev.rohitm.lookout.data.asStringOrNull
import dev.rohitm.lookout.data.str
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

internal enum class DeviceType(val key: String, val label: String) {
    Appliance("appliance", "Appliance"),
    Audio("audio", "Audio receiver or soundbar"),
    Camera("camera", "Camera"),
    Climate("climate", "Climate control"),
    Pc("pc", "Desktop"),
    Reader("reader", "E-reader"),
    Energy("energy", "Energy monitor"),
    Console("console", "Game console"),
    Laptop("laptop", "Laptop"),
    Light("light", "Light"),
    Lock("lock", "Lock or garage door"),
    Media("media", "Media player"),
    Storage("storage", "Network storage"),
    Network("network", "Network equipment"),
    Phone("phone", "Phone"),
    Plug("plug", "Plug or switch"),
    Printer("printer", "Printer"),
    Vacuum("vacuum", "Robot vacuum"),
    Gw("gw", "Router"),
    Sensor("sensor", "Sensor"),
    Server("server", "Server"),
    Board("board", "Single-board computer"),
    Hub("hub", "Smart hub"),
    Iot("iot", "Smart-home device"),
    Speaker("speaker", "Speaker"),
    Tablet("tablet", "Tablet"),
    Tv("tv", "TV"),
    Vehicle("vehicle", "Vehicle or charger"),
    Wearable("wearable", "Wearable"),
    Unknown("unknown", "Unknown device");

    companion object {
        private val byKey = entries.associateBy { it.key }
        fun fromKey(key: String?): DeviceType? = key?.let { byKey[it] }
        /** Types a person can choose for a device (Unknown is automatic only). */
        val choices: List<DeviceType> = entries.filter { it != Unknown }
    }
}

internal data class MdnsInfo(
    val name: String?,
    val model: String?,
    val maker: String?,
    val services: List<String>,
    val category: Int? = null,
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
    val confidence: String = "Unknown",
    val reason: String = "Not enough device details",
    val brand: String? = null,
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
    val category = (obj["category"] as? JsonPrimitive)?.contentOrNull?.toIntOrNull()
    if (name == null && model == null && maker == null && services.isEmpty() && category == null) return null
    return MdnsInfo(name, model, maker, services, category)
}

internal fun prettyHost(host: String): String {
    var s = host.replace(Regex("(?i)^(MacBook)(Pro|Air)"), "$1 $2")
    s = s.replace(Regex("^(iPhone|iPad|iMac)(?=[A-Z0-9])"), "$1 ")
    return s.replace(Regex("[-_]+"), " ").trim()
}

internal fun displayNameOf(device: ClientDevice, mdns: MdnsInfo?): String =
    device.name?.takeIf { it.isNotBlank() }
        ?: mdns?.name?.takeIf { it.isNotBlank() }
        ?: device.host?.let { prettyHost(it) }?.takeIf { it.isNotBlank() }
        ?: device.mac

internal val DeviceOuiVendors: Map<String, String> = mapOf(
    "38:9b:73" to "TCL",
    "d8:d6:68" to "Tuya",
    "60:32:b1" to "TP-Link",
    "3c:f7:5d" to "Airtel",
    "d8:a0:11" to "WiZ",
    "44:4f:8e" to "WiZ",
    "6c:29:90" to "WiZ",
    "cc:40:85" to "WiZ",
    "24:0f:9b" to "Hikvision",
    "44:a6:42" to "Hikvision",
    "0c:75:d2" to "Hikvision",
    "24:28:fd" to "Hikvision",
    "24:48:45" to "Hikvision",
    "54:8c:81" to "Hikvision",
    "8c:e7:48" to "Hikvision",
    "ec:c8:9c" to "Hikvision",
    "ec:71:db" to "Reolink",
    "34:3e:a4" to "Ring",
    "54:e0:19" to "Ring",
    "5c:47:5e" to "Ring",
    "9c:76:13" to "Ring",
    "ac:9f:c3" to "Ring",
    "cc:3b:fb" to "Ring",
    "00:17:88" to "Philips Hue",
    "ec:b5:fa" to "Philips Hue",
    "84:00:ec" to "Shelly",
    "f8:24:41" to "Yeelight",
    "1c:90:ff" to "Tuya",
    "38:1f:8d" to "Tuya",
    "cc:8c:bf" to "Tuya",
    "e4:ae:e4" to "Tuya",
    "fc:3c:d7" to "Tuya",
    "fc:67:1f" to "Tuya",
    "34:ab:95" to "Espressif",
    "34:b4:72" to "Espressif",
    "94:e6:86" to "Espressif",
    "b4:8a:0a" to "Espressif",
    "d4:8a:fc" to "Espressif",
    "e4:65:b8" to "Espressif",
    "20:d5:c2" to "Espressif",
    "30:e8:b9" to "Espressif",
    "6c:e2:10" to "Espressif",
    "9c:e0:87" to "Espressif",
    "b8:bb:11" to "Espressif",
    "c4:9a:90" to "Espressif",
    "7c:a4:49" to "Xiaomi",
    "b8:ea:98" to "Xiaomi",
    "cc:eb:5e" to "Xiaomi",
    "dc:6a:e7" to "Xiaomi",
    "f4:1a:9c" to "Xiaomi",
    "f8:ab:82" to "Xiaomi",
    "24:9e:7d" to "Roborock",
    "b0:4a:39" to "Roborock",
    "c8:c9:92" to "Roborock",
    "4c:b9:ea" to "iRobot",
    "ac:f4:73" to "iRobot",
    "50:14:79" to "iRobot",
    "44:61:32" to "ecobee",
    "00:1d:c0" to "Enphase",
    "00:0e:58" to "Sonos",
    "34:7e:5c" to "Sonos",
    "54:2a:1b" to "Sonos",
    "74:ca:60" to "Sonos",
    "78:28:ca" to "Sonos",
    "f0:f6:c1" to "Sonos",
    "00:04:1f" to "Sony",
    "00:13:15" to "Sony",
    "00:1d:0d" to "Sony",
    "00:24:8d" to "Sony",
    "00:24:1e" to "Nintendo",
    "00:24:44" to "Nintendo",
    "1c:45:86" to "Nintendo",
    "40:d2:8a" to "Nintendo",
    "8c:56:c5" to "Nintendo",
    "a4:5c:27" to "Nintendo",
    "34:51:80" to "TCL",
    "3c:59:1e" to "TCL",
    "5c:36:b8" to "TCL",
    "cc:a1:2b" to "TCL",
    "d8:14:df" to "TCL",
    "10:59:32" to "Roku",
    "34:5e:08" to "Roku",
    "9c:f1:d4" to "Roku",
    "a8:b5:7c" to "Roku",
    "b0:ee:7b" to "Roku",
    "d8:31:34" to "Roku",
    "08:91:a3" to "Amazon",
    "28:73:f6" to "Amazon",
    "6c:0c:9a" to "Amazon",
    "84:28:59" to "Amazon",
    "e0:cb:1d" to "Amazon",
    "fc:d7:49" to "Amazon",
    "00:05:4f" to "Garmin",
    "0c:7e:24" to "Garmin",
    "10:4e:89" to "Garmin",
    "14:13:0b" to "Garmin",
    "b4:c2:6a" to "Garmin",
    "e0:48:24" to "Garmin",
    "2c:cf:67" to "Raspberry Pi",
    "88:a2:9e" to "Raspberry Pi",
    "98:fe:54" to "Raspberry Pi",
    "b8:27:eb" to "Raspberry Pi",
    "dc:a6:32" to "Raspberry Pi",
    "e4:5f:01" to "Raspberry Pi",
    "00:11:32" to "Synology",
    "90:09:d0" to "Synology",
    "24:5e:be" to "QNAP",
    "e8:43:b6" to "QNAP",
    "50:c7:bf" to "TP-Link",
    "14:cc:20" to "TP-Link",
    "c0:4a:00" to "TP-Link",
    "f4:f2:6d" to "TP-Link",
    "98:da:c4" to "TP-Link",
    "ec:08:6b" to "TP-Link",
    "24:5a:4c" to "Ubiquiti",
    "74:83:c2" to "Ubiquiti",
    "78:8a:20" to "Ubiquiti",
    "80:2a:a8" to "Ubiquiti",
    "e0:63:da" to "Ubiquiti",
    "f0:9f:c2" to "Ubiquiti",
)

private val ProductBrands: List<Pair<Regex, Pair<String, String?>>> = listOf(
    Regex("\\b(playstation|ps[345])\\b") to ("playstation" to "Sony"),
    Regex("\\bxbox\\b") to ("xbox" to "Microsoft"),
    Regex("^mac$|\\b(iphone\\w*|ipad\\w*|macbook\\w*|imac\\w*|mac ?(mini|studio|pro)|apple ?(tv|watch)|homepod)\\b") to ("apple" to "Apple"),
    Regex("\\b(galaxy|samsung)\\b") to ("samsung" to "Samsung"),
    Regex("\\b(pixel|chromecast|google (home|nest|tv)|nest (mini|hub|audio))\\b") to ("google" to "Google"),
    Regex("\\b(one ?plus|oneplus\\d+)\\b") to ("oneplus" to "OnePlus"),
    Regex("\\b(xiaomi|redmi|poco|mi box)\\b") to ("xiaomi" to "Xiaomi"),
    Regex("\\b(tp ?link|tapo|archer|deco)\\b") to ("tplink" to "TP-Link"),
    Regex("\\b(kindle|fire ?tv|echo (dot|show|studio))\\b") to ("amazon" to "Amazon"),
    Regex("\\b(hue bridge|philips hue)\\b") to ("philipshue" to "Philips Hue"),
    Regex("\\b(raspberry ?pi\\d*|raspi\\d*)\\b") to ("raspberrypi" to "Raspberry Pi"),
    Regex("\\b(thinkpad|ideapad)\\b") to ("lenovo" to "Lenovo"),
    Regex("\\b(bravia|sony)\\b") to ("sony" to "Sony"),
    Regex("\\b(roomba|irobot)\\b") to ("irobot" to "iRobot"),
    Regex("\\b(deebot|ecovacs)\\b") to ("ecovacs" to "Ecovacs"),
    Regex("\\b(unifi|ubiquiti)\\b") to ("ubiquiti" to "Ubiquiti"),
    Regex("\\b(shelly\\w*)\\b") to ("shelly" to "Shelly"),
    Regex("\\b(esp|esp32|esp8266|espressif)\\b") to ("espressif" to "Espressif"),
    Regex("\\b(steam ?deck)\\b") to ("steam" to "Valve"),
    Regex("\\b(meta quest|oculus)\\b") to ("meta" to "Meta"),
    Regex("\\bhome ?assistant\\b") to ("homeassistant" to null),
    Regex("\\bchromebook\\b") to ("chrome" to null),
    Regex("\\bandroid\\b") to ("android" to null),
    Regex("^(desktop |laptop |windows\\b)") to ("windows" to null),
)

private val OuiTypeHints: Map<String, DeviceType> = mapOf(
    "WiZ" to DeviceType.Light, "Hikvision" to DeviceType.Camera, "Reolink" to DeviceType.Camera,
    "Tuya" to DeviceType.Iot, "Roborock" to DeviceType.Vacuum, "iRobot" to DeviceType.Vacuum,
    "Enphase" to DeviceType.Energy, "Sonos" to DeviceType.Speaker, "Sony" to DeviceType.Console,
    "Nintendo" to DeviceType.Console, "Raspberry Pi" to DeviceType.Board,
)

private val CategoryTypes: Map<Int, DeviceType> = mapOf(
    2 to DeviceType.Hub, 3 to DeviceType.Climate, 4 to DeviceType.Lock, 5 to DeviceType.Light,
    6 to DeviceType.Lock, 7 to DeviceType.Plug, 8 to DeviceType.Plug, 9 to DeviceType.Climate,
    10 to DeviceType.Sensor, 15 to DeviceType.Plug, 16 to DeviceType.Network, 17 to DeviceType.Camera,
    18 to DeviceType.Camera, 19 to DeviceType.Climate, 20 to DeviceType.Climate, 21 to DeviceType.Climate,
    22 to DeviceType.Climate, 23 to DeviceType.Climate, 24 to DeviceType.Media, 25 to DeviceType.Speaker,
    26 to DeviceType.Speaker, 27 to DeviceType.Gw, 31 to DeviceType.Tv, 33 to DeviceType.Gw,
    34 to DeviceType.Audio, 35 to DeviceType.Media, 36 to DeviceType.Media,
)

private val ServiceTypes: Map<String, DeviceType> = mapOf(
    "printer" to DeviceType.Printer,
    "androidtv" to DeviceType.Tv,
    "firetv" to DeviceType.Media,
    "cast" to DeviceType.Tv,
    "raop" to DeviceType.Speaker,
    "homekit" to DeviceType.Iot,
)

private val ModelRules: List<Pair<Regex, Pair<DeviceType, String>>> = listOf(
    Regex("^Mac16,(12|13)$", RegexOption.IGNORE_CASE) to (DeviceType.Laptop to "Apple"),
    Regex("^MacBook(Air|Pro)?\\d", RegexOption.IGNORE_CASE) to (DeviceType.Laptop to "Apple"),
    Regex("^(iMac|Macmini|MacPro|MacStudio)\\d", RegexOption.IGNORE_CASE) to (DeviceType.Pc to "Apple"),
    Regex("^iPhone\\d", RegexOption.IGNORE_CASE) to (DeviceType.Phone to "Apple"),
    Regex("^iPad\\d", RegexOption.IGNORE_CASE) to (DeviceType.Tablet to "Apple"),
    Regex("^Watch\\d", RegexOption.IGNORE_CASE) to (DeviceType.Wearable to "Apple"),
    Regex("^AudioAccessory\\d", RegexOption.IGNORE_CASE) to (DeviceType.Speaker to "Apple"),
    Regex("^AppleTV\\d", RegexOption.IGNORE_CASE) to (DeviceType.Media to "Apple"),
    Regex("^SM-T\\d", RegexOption.IGNORE_CASE) to (DeviceType.Tablet to "Samsung"),
    Regex("^SM-[SAG]\\d", RegexOption.IGNORE_CASE) to (DeviceType.Phone to "Samsung"),
)

private val NameRules: List<Pair<DeviceType, Regex>> = listOf(
    DeviceType.Light to Regex("\\b((smart|down|spot|ceiling|led)?light(s| ?strip)?|bulb|lamp|yeelight|wiz|yeelink light)\\b"),
    DeviceType.Camera to Regex("\\b(ip ?cam(era)?|cam(era)?|doorbell|nvr|dvr|hikvision|reolink|tapo c\\d+)\\b"),
    DeviceType.Speaker to Regex("\\b(speaker|homepod|echo( dot)?|nest mini|google home( mini)?|sonos one)\\b"),
    DeviceType.Plug to Regex("\\b((smart ?)?plug|smart ?switch|wall switch|outlet|shellyplug\\w*|tapo p\\d+)\\b"),
    DeviceType.Climate to Regex("\\b(thermostat|air ?con(ditioner)?|hvac|heat pump|air purifier|humidifier)\\b"),
    DeviceType.Console to Regex("\\b(xbox|nintendo ?switch|game console|playstation|ps[345])\\b"),
    DeviceType.Printer to Regex("\\b(printer|laserjet|deskjet|officejet|ecotank|brother (hl|mfc|dcp))\\b"),
    DeviceType.Server to Regex("\\b(server|homeserver|proxmox)\\b"),
    DeviceType.Storage to Regex("\\b(nas\\d*|diskstation|truenas|qnap nas)\\b"),
    DeviceType.Board to Regex("\\b(raspberry ?pi\\d*|raspi\\d*|orangepi\\d*|beaglebone)\\b"),
    DeviceType.Wearable to Regex("\\b(apple ?watch|galaxy ?watch\\d*|pixel watch|fitbit|smartwatch|fitness tracker)\\b"),
    DeviceType.Vacuum to Regex("\\b(vacuum|roomba|roborock|deebot|robot mop)\\b"),
    DeviceType.Appliance to Regex("\\b(washer|washing machine|fridge|refrigerator|dishwasher|dryer|oven|coffee maker)\\b"),
    DeviceType.Media to Regex("\\b(apple ?tv|chromecast|fire ?tv( stick)?|roku stick|streaming stick|set top box)\\b"),
    DeviceType.Hub to Regex("\\b(hue bridge|smart ?hub|home assistant|homeassistant|smartthings hub|zigbee (hub|bridge))\\b"),
    DeviceType.Sensor to Regex("\\b(sensor|motion detector|smoke detector|weather station|lumi sensor)\\b"),
    DeviceType.Lock to Regex("\\b(smart ?lock|door ?lock|garage (door )?opener|garage door)\\b"),
    DeviceType.Network to Regex("\\b(access point|extender|repeater|mesh node|wifi ap|network switch|unifi ap)\\b"),
    DeviceType.Gw to Regex("\\b(router|gateway|openwrt|fritz box)\\b"),
    DeviceType.Vehicle to Regex("\\b(car|vehicle|ev charger|wallbox|model [3sxy])\\b"),
    DeviceType.Energy to Regex("\\b(inverter|smart meter|powerwall|solar gateway)\\b"),
    DeviceType.Audio to Regex("\\b(sound ?bar|amplifier|av receiver|stereo|headphones|sonos (beam|arc))\\b"),
    DeviceType.Reader to Regex("\\b(kindle(?! fire)( paperwhite| oasis)?|kobo|ereader|e reader)\\b"),
    DeviceType.Tablet to Regex("\\b(ipad\\w*|tablet|galaxy tab\\w*|pixel tablet|fire hd|kindle fire)\\b"),
    DeviceType.Phone to Regex("\\b(iphone\\w*|phone|galaxy [saz]\\d+\\w*|pixel \\d+\\w*|oneplus nord|redmi note)\\b"),
    DeviceType.Pc to Regex("\\b(desktop|imac\\w*|mac ?(mini|studio|pro)|workstation)\\b"),
    DeviceType.Laptop to Regex("\\b(laptop|macbook\\w*|chromebook|thinkpad|notebook)\\b"),
    DeviceType.Tv to Regex("\\b(tv\\d*|smarttv|androidtv|bravia|roku tv)\\b"),
    DeviceType.Iot to Regex("\\b(espressif|esp|esp32|esp8266|tuya|shelly\\w*|lumi|zhimi)\\b"),
)

private fun normalizeText(text: String?): String =
    text.orEmpty().lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()

private fun productBrand(text: String?): Pair<String, String?>? {
    val normalized = normalizeText(text)
    if (normalized.isEmpty()) return null
    for ((pattern, brand) in ProductBrands) {
        if (pattern.containsMatchIn(normalized)) return brand
    }
    return null
}

/** Device type, kind and vendor inferred from the device's own clues, following the web dashboard. */
internal fun classifyDevice(device: ClientDevice): DeviceInfo {
    val mdns = mdnsInfoOf(device)
    val displayName = displayNameOf(device, mdns)
    val mac = device.mac.lowercase()
    val ouiVendor = DeviceOuiVendors[mac.take(8)]
    val mdnsMaker = mdns?.maker
    val mdnsModel = mdns?.model
    val modelRule = mdnsModel?.let { model -> ModelRules.firstOrNull { it.first.containsMatchIn(model) } }
    val reportedMaker = mdnsMaker?.takeIf { it.isNotBlank() } ?: modelRule?.second?.second ?: ouiVendor
    val product = productBrand(mdnsModel) ?: productBrand(device.host) ?: productBrand(mdns?.name) ?: productBrand(device.name)
    val vendor = reportedMaker ?: product?.second ?: ouiVendor

    fun result(type: DeviceType, confidence: String, reason: String, kind: String = type.label): DeviceInfo = DeviceInfo(
        displayName = displayName,
        type = type,
        kindText = kind,
        vendorText = vendor,
        mdnsName = mdns?.name,
        mdnsMaker = mdnsMaker,
        mdnsModel = mdnsModel,
        services = mdns?.services.orEmpty(),
        confidence = confidence,
        reason = reason,
        brand = product?.first,
    )

    // The owner's choice wins, except while privacy mode hides it.
    val chosen = if (device.isPrivate) null else DeviceType.fromKey(device.deviceType)
    if (chosen != null) return result(chosen, "Confirmed", "Confirmed by you")

    data class Vote(var rank: Int, val sources: MutableSet<String> = mutableSetOf())
    val votes = mutableMapOf<DeviceType, Vote>()
    fun vote(type: DeviceType, source: String, rank: Int) {
        if (type == DeviceType.Unknown) return
        val v = votes.getOrPut(type) { Vote(rank) }
        if (rank > v.rank) v.rank = rank
        v.sources.add(source)
    }
    fun words(text: String?, source: String, rank: Int) {
        val value = normalizeText(text)
        if (value.isEmpty()) return
        for ((type, regex) in NameRules) {
            if (!regex.containsMatchIn(value)) continue
            val generic = type == DeviceType.Iot || (type == DeviceType.Tv && !Regex("bravia|android ?tv|smart ?tv|roku tv").containsMatchIn(value))
            vote(type, source, if (generic) 1 else rank)
        }
    }

    val services = mdns?.services?.map { it.lowercase() }.orEmpty()
    if (services.contains("homekit")) {
        mdns?.category?.let { CategoryTypes[it] }?.let { vote(it, "accessory category", 7) }
        vote(DeviceType.Iot, "smart-home service", 1)
    }
    if (modelRule != null) {
        vote(modelRule.second.first, "model", 7)
    } else {
        words(mdnsModel, "model", 6)
    }
    for (service in services) ServiceTypes[service]?.let { vote(it, "advertised service", 5) }
    if (services.contains("airplay") && mdnsMaker != null) vote(DeviceType.Tv, "advertised service", 5)
    // Specialist makers vote once; generic makers like TP-Link do not.
    OuiTypeHints[ouiVendor]?.let { hint ->
        if (reportedMaker?.contains(ouiVendor ?: "", ignoreCase = true) == true || reportedMaker == null) {
            vote(hint, "manufacturer", 4)
        }
    }
    words(device.host, "hostname", 3)
    words(mdns?.name, "advertised name", 3)
    words(device.name, "custom name", 2)

    // Traffic clues corroborate a type, but never establish one on their own.
    if (device.host != null || mdns?.name != null) {
        val apps = mutableSetOf<String>()
        device.dns?.apps?.forEach { if (it.isNotEmpty()) apps.add(it.str(0)) }
        device.appBytes.forEach { if (it.isNotEmpty()) apps.add(it.str(0)) }
        if (votes.containsKey(DeviceType.Speaker) && services.contains("raop")) vote(DeviceType.Speaker, "audio service", 1)
        if (votes.containsKey(DeviceType.Console) && apps.contains("PlayStation")) vote(DeviceType.Console, "app activity", 1)
    }
    if (votes.isEmpty()) {
        // Fall back to traffic when the device gave no labels at all.
        val apps = mutableSetOf<String>()
        device.dns?.apps?.forEach { if (it.isNotEmpty()) apps.add(it.str(0)) }
        device.appBytes.forEach { if (it.isNotEmpty()) apps.add(it.str(0)) }
        val doms = device.dns?.domains?.joinToString(" ") { it.str(0) }?.lowercase().orEmpty()
        when {
            (apps.contains("iCloud") || apps.contains("Apple")) && !doms.contains("gstatic") && !doms.contains("android") ->
                vote(DeviceType.Phone, "app activity", 2)
            listOf("connectivitycheck", "android.", "play.googleapis", "stayfree").any { doms.contains(it) } ->
                vote(DeviceType.Phone, "app activity", 2)
            apps.contains("Microsoft") || doms.contains("msftconnecttest") || doms.contains("windowsupdate") ->
                vote(DeviceType.Pc, "app activity", 2)
            apps.contains("Grammarly") || doms.contains("signaler-pa") || doms.contains("clients6.google") || doms.contains("chrome") ->
                vote(DeviceType.Laptop, "app activity", 2)
            apps.contains("Tuya") -> vote(DeviceType.Iot, "app activity", 2)
            apps.contains("Xiaomi") -> vote(DeviceType.Iot, "app activity", 2)
        }
    }

    val scored = votes.entries.sortedByDescending { (it.value.rank * 10 + it.value.sources.size) }
    if (scored.isEmpty()) return result(DeviceType.Unknown, "Unknown", "Not enough device details")
    val best = scored.first()
    val next = scored.getOrNull(1)
    fun score(v: Vote) = v.rank * 10 + v.sources.size
    if (next != null && score(best.value) == score(next.value)) {
        return result(DeviceType.Unknown, "Unknown", "Conflicting device details")
    }
    val source = best.value.sources.sorted().firstOrNull() ?: "device details"
    val confidence = if (best.value.rank >= 5) "Identified" else "Likely"
    val reason = if (best.value.rank >= 5) "Identified by $source" else "Likely match from $source"
    return result(best.key, confidence, reason)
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