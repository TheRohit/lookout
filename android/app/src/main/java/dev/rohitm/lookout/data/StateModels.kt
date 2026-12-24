package dev.rohitm.lookout.data

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.longOrNull

@Serializable
data class YouInfo(val ip: String? = null, val mac: String? = null)

@Serializable
data class LookoutState(
    val you: YouInfo? = null,
    val schema: Int = 2,
    val ts: Long = 0L,
    val version: String? = null,
    @SerialName("interval_s") val intervalSeconds: Int? = null,
    val router: RouterInfo? = null,
    val wan: WanInfo? = null,
    val wans: List<WanInfo> = emptyList(),
    val uplink: JsonElement? = null,
    val lan: LanInfo? = null,
    val dns: DnsInfo? = null,
    val adblock: AdblockInfo? = null,
    @SerialName("wifi_health") val wifiHealth: WifiHealth? = null,
    val features: FeatureFlags? = null,
    val setup: SetupInfo? = null,
    val sync: SyncInfo? = null,
    val caps: CapsInfo? = null,
    val vpn: VpnInfo? = null,
    val nodes: List<NodeInfo> = emptyList(),
    val lookouts: List<LookoutPeer> = emptyList(),
    @SerialName("lookouts_more") val lookoutsMore: Int? = null,
    @SerialName("lookouts_unlisted") val lookoutsUnlisted: List<LookoutPeer> = emptyList(),
    @SerialName("lookouts_missing") val lookoutsMissing: List<LookoutPeer> = emptyList(),
    val devices: List<ClientDevice> = emptyList(),
    val offline: List<OfflineClient> = emptyList(),
    val radios: List<RadioInfo> = emptyList(),
    val events: List<List<JsonElement>> = emptyList(),
    val feed: List<List<JsonElement>> = emptyList(),
    val history: Map<String, JsonElement> = emptyMap(),
    @SerialName("app_bytes") val appBytes: List<List<JsonElement>> = emptyList(),
    val days: List<String> = emptyList(),
    val health: List<JsonElement> = emptyList(),
)

@Serializable
data class RouterInfo(
    @SerialName("cpu_pct") val cpuPct: Double? = null,
    @SerialName("load1") val load1: Double? = null,
    @SerialName("uptime_s") val uptimeSeconds: Long? = null,
    @SerialName("temp_c") val tempC: Double? = null,
    @SerialName("mem_total_bytes") val memTotalBytes: Long? = null,
    @SerialName("mem_avail_bytes") val memAvailBytes: Long? = null,
    @SerialName("mem_hist") val memHist: List<Double> = emptyList(),
    @SerialName("cpu_hist") val cpuHist: List<Double> = emptyList(),
    val model: String? = null,
    val soc: String? = null,
    val firmware: String? = null,
    val kernel: String? = null,
    val hostname: String? = null,
    val target: String? = null,
    val openwrt: String? = null,
    val conntrack: Conntrack? = null,
    val storage: List<StorageInfo> = emptyList(),
    val self: RouterSelf? = null,
)

@Serializable
data class Conntrack(val count: Int? = null, val max: Int? = null)

@Serializable
data class StorageInfo(
    val role: String? = null,
    val tier: String? = null,
    val mode: String? = null,
    val path: String? = null,
    @SerialName("free_bytes") val freeBytes: Long? = null,
    @SerialName("total_bytes") val totalBytes: Long? = null,
    @SerialName("used_bytes") val usedBytes: Long? = null,
    @SerialName("history_days") val historyDays: Int? = null,
    val fallback: Boolean? = null,
)

@Serializable
data class RouterSelf(
    @SerialName("collector_rss_bytes") val collectorRssBytes: Long? = null,
    @SerialName("run_bytes") val runBytes: Long? = null,
    @SerialName("data_bytes") val dataBytes: Long? = null,
    @SerialName("written_today_bytes") val writtenTodayBytes: Long? = null,
    @SerialName("write_budget_bytes") val writeBudgetBytes: Long? = null,
)

@Serializable
data class WanInfo(
    val up: Boolean = false,
    val ip4: String? = null,
    val ip6: String? = null,
    val isp: String? = null,
    val proto: String? = null,
    val kind: String? = null,
    val gateway: String? = null,
    val peer: String? = null,
    @SerialName("down_bps") val downBps: Long = 0L,
    @SerialName("up_bps") val upBps: Long = 0L,
    @SerialName("latency_ms") val latencyMs: Map<String, Double> = emptyMap(),
    @SerialName("today_rx_bytes") val todayRxBytes: Long = 0L,
    @SerialName("today_tx_bytes") val todayTxBytes: Long = 0L,
    val since: Long? = null,
    @SerialName("home_cc") val homeCc: String? = null,
    @SerialName("spark_down_mbps") val sparkDownMbps: List<Double> = emptyList(),
)

@Serializable
data class LanInfo(val segments: List<SegmentInfo> = emptyList())

@Serializable
data class SegmentInfo(
    val ifname: String? = null,
    val id: String? = null,
    val role: String? = null,
    @SerialName("ip4") val ip4: String? = null,
    @SerialName("cidr4") val cidr4: String? = null,
    val listed: Boolean = false,
)

@Serializable
data class DnsInfo(
    val logging: Boolean = false,
    val source: String? = null,
    @SerialName("all_clients") val allClients: Boolean = false,
    val today: DnsToday? = null,
    val apps: List<List<JsonElement>> = emptyList(),
    val upstream: DnsUpstream? = null,
)

@Serializable
data class DnsToday(
    val queries: Long = 0L,
    val cached: Long = 0L,
    val blocked: Long = 0L,
    val forwarded: Long = 0L,
    val failed: Long = 0L,
)

@Serializable
data class DnsUpstream(val provider: String? = null, val editable: Boolean = false)

@Serializable
data class AdblockInfo(
    val on: Boolean = false,
    val engine: String? = null,
    val managed: Boolean = false,
    @SerialName("blocked_today") val blockedToday: Long = 0L,
    val count: Long = 0L,
    val busy: Boolean = false,
    val lists: List<String> = emptyList(),
    val top: List<List<JsonElement>> = emptyList(),
    val allow: List<String> = emptyList(),
    val deny: List<String> = emptyList(),
    val updated: Long? = null,
    val link: String? = null,
)

@Serializable
data class WifiHealth(@SerialName("retry_hist") val retryHist: Map<String, List<Int>> = emptyMap())

@Serializable
data class FeatureFlags(
    @SerialName("per_device_domains") val perDeviceDomains: Boolean = false,
    val performance: Boolean? = null,
    @SerialName("update_check") val updateCheck: Boolean? = null,
) {
    /** Performance monitoring is on unless the router explicitly turned it off. */
    val performanceOn: Boolean get() = performance != false
}

@Serializable
data class SetupInfo(val tier: String? = null, val topology: String? = null)

@Serializable
data class SyncInfo(val on: Boolean = false, val queued: Int = 0, @SerialName("last_ok") val lastOk: Long? = null, val err: String? = null)

@Serializable
data class CapsInfo(
    val wifi: Cap? = null,
    @SerialName("wifi_retries") val wifiRetries: Cap? = null,
    val flows: Cap? = null,
    @SerialName("flow_bytes") val flowBytes: Cap? = null,
    @SerialName("host_rates") val hostRates: Cap? = null,
    val capture: Cap? = null,
    val block: Cap? = null,
    val adblock: Cap? = null,
    val dns: Cap? = null,
    @SerialName("dns_blocked") val dnsBlocked: Cap? = null,
    val vpn: Cap? = null,
    val geo: Cap? = null,
    val crash: Cap? = null,
    val mdns: Cap? = null,
    val ipv6: Cap? = null,
    @SerialName("wired_hosts") val wiredHosts: Cap? = null,
    val sync: Cap? = null,
)

@Serializable
data class Cap(@SerialName("ok") val ok: Boolean = false, val why: String? = null, val src: String? = null)

@Serializable
data class VpnInfo(val max: Int = 4, val conns: List<VpnConn> = emptyList(), val other: Boolean? = null)

@Serializable
data class VpnConn(
    val id: String = "",
    val name: String = "",
    val kind: String = "",
    val owned: Boolean = false,
    val enabled: Boolean = true,
    val dev: String? = null,
    val why: String? = null,
    val state: String = "down",
    val since: Long? = null,
    val handshake: Long? = null,
    @SerialName("rx_bytes") val rxBytes: Long? = null,
    @SerialName("tx_bytes") val txBytes: Long? = null,
    val server: String? = null,
    val ip4: String? = null,
    val endpoint: String? = null,
    @SerialName("down_bps") val downBps: Long? = null,
    @SerialName("up_bps") val upBps: Long? = null,
    val down: String = "direct",
    val dns: Boolean = false,
    val dns4: List<String> = emptyList(),
    @SerialName("has_key") val hasKey: Boolean = false,
    val devices: Int = 0,
)

@Serializable
data class ClientDevice(
    val mac: String = "",
    val name: String? = null,
    val host: String? = null,
    val ip4: String? = null,
    val ip6: List<String> = emptyList(),
    val segment: String? = null,
    val blocked: Boolean = false,
    @SerialName("private") val isPrivate: Boolean = false,
    @SerialName("device_type") val deviceType: String? = null,
    val fwd: List<DeviceFwd> = emptyList(),
    @SerialName("first_seen") val firstSeen: Long? = null,
    @SerialName("down_bps") val downBps: Long = 0L,
    @SerialName("up_bps") val upBps: Long = 0L,
    val link: DeviceLink? = null,
    @SerialName("rate_src") val rateSrc: String? = null,
    val node: String? = null,
    val upstream: Boolean? = null,
    val held: Boolean? = null,
    val mdns: JsonElement? = null,
    val vpn: DeviceVpn? = null,
    val using: UsingInfo? = null,
    val dns: DeviceDns? = null,
    val flows: List<List<JsonElement>> = emptyList(),
    @SerialName("app_bytes") val appBytes: List<List<JsonElement>> = emptyList(),
    @SerialName("spark_down_mbps") val sparkDownMbps: List<Double> = emptyList(),
    @SerialName("sig_hist") val signalHistory: List<Int> = emptyList(),
    val act: List<Double> = emptyList(),
    // Filled in locally for entries from the offline list.
    val offline: Boolean = false,
    @SerialName("last_seen") val lastSeen: Long? = null,
) {
    val label: String
        get() = name?.takeUnless { it.isBlank() }
            ?: host?.takeUnless { it.isBlank() }
                ?.replace('-', ' ')
                ?.replace('_', ' ')
                ?.trim()
                ?.takeUnless { it.isBlank() }
            ?: mac
    val isWifi: Boolean get() = link?.type == "wifi"
    val signal: Int? get() = link?.signalDbm
}

@Serializable
data class DeviceLink(
    val type: String? = null,
    val band: String? = null,
    val radio: String? = null,
    @SerialName("signal_dbm") val signalDbm: Int? = null,
    @SerialName("tx_rate_bps") val txRateBps: Long? = null,
    @SerialName("rx_rate_bps") val rxRateBps: Long? = null,
    @SerialName("connected_s") val connectedSeconds: Long? = null,
    @SerialName("retry_pct") val retryPct: Double? = null,
    val ssid: String? = null,
    val ifname: String? = null,
    val channel: Int? = null,
    val standard: String? = null,
    @SerialName("inactive_ms") val inactiveMs: Long? = null,
    val port: String? = null,
    @SerialName("speed_mbps") val speedMbps: Double? = null,
    @SerialName("latency_ms") val latencyMs: Double? = null,
)

@Serializable
data class DeviceFwd(
    val proto: String = "",
    val port: Int? = null,
    val last: Int? = null,
    val name: String? = null,
    val upnp: Boolean? = null,
)

@Serializable
data class DeviceVpn(val via: String = "", val state: String = "on", val down: String? = null, val dns: Boolean? = null)

@Serializable
data class UsingInfo(
    val ips: Int = 0,
    val apps: List<List<JsonElement>> = emptyList(),
    val sites: List<List<JsonElement>> = emptyList(),
    val fresh: List<List<String>> = emptyList(),
    val media: List<JsonElement> = emptyList(),
    val rates: List<List<JsonElement>> = emptyList(),
)

@Serializable
data class DeviceDns(
    @SerialName("blocked_today") val blockedToday: Long = 0L,
    val domains: List<List<JsonElement>> = emptyList(),
    val apps: List<List<JsonElement>> = emptyList(),
)

@Serializable
data class OfflineClient(
    val mac: String = "",
    val name: String? = null,
    val host: String? = null,
    val ip4: String? = null,
    val ip6: List<String> = emptyList(),
    @SerialName("last_seen") val lastSeen: Long? = null,
    val blocked: Boolean = false,
    val segment: String? = null,
    val mdns: JsonElement? = null,
    @SerialName("private") val isPrivate: Boolean = false,
    @SerialName("device_type") val deviceType: String? = null,
    val fwd: List<DeviceFwd> = emptyList(),
    val vpn: DeviceVpn? = null,
)

@Serializable
data class RadioInfo(
    val id: String = "",
    val band: String = "",
    val phy: String? = null,
    val channel: Int? = null,
    @SerialName("width_mhz") val widthMhz: Int? = null,
    @SerialName("widths_mhz") val widthsMhz: List<Int> = emptyList(),
    @SerialName("width_set_mhz") val widthSetMhz: Int? = null,
    @SerialName("txpower_dbm") val txpowerDbm: Double? = null,
    val standard: String? = null,
    @SerialName("freq_mhz") val freqMhz: Int? = null,
    @SerialName("noise_dbm") val noiseDbm: Int? = null,
    val bss: List<BssInfo> = emptyList(),
)

@Serializable
data class BssInfo(
    val ifname: String? = null,
    val ssid: String? = null,
    val bssid: String? = null,
    val stations: Int = 0,
    val segment: String? = null,
    val hidden: Boolean? = null,
)

@Serializable
data class NodeInfo(
    val id: String = "",
    val kind: String = "ap",
    val name: String = "",
    val model: String? = null,
    val mac: String? = null,
    val ip4: String? = null,
    val self: Boolean = false,
    val ssh: Boolean? = null,
    val source: String? = null,
    val state: String = "unknown",
    val why: String? = null,
    @SerialName("last_ok") val lastOk: Long? = null,
    @SerialName("latency_ms") val latencyMs: Double? = null,
    @SerialName("uptime_s") val uptimeSeconds: Long? = null,
    val load1: Double? = null,
    @SerialName("mem_total_bytes") val memTotalBytes: Long? = null,
    @SerialName("mem_avail_bytes") val memAvailBytes: Long? = null,
    val firmware: String? = null,
    @SerialName("os_version") val osVersion: String? = null,
    val stations: Int? = null,
    val radios: Int? = null,
    @SerialName("ap_id") val apId: String? = null,
    val via: String? = null,
    val transport: String? = null,
    @SerialName("last_poll") val lastPoll: Long? = null,
    val checked: Long? = null,
    val live: String? = null,
    val ports: List<NodePort> = emptyList(),
    val parent: NodeParent? = null,
    @SerialName("flash_total_kb") val flashTotalKb: Long? = null,
    @SerialName("flash_avail_kb") val flashAvailKb: Long? = null,
    val target: String? = null,
    @SerialName("rootfs_type") val rootfsType: String? = null,
)

@Serializable
data class NodePort(
    val name: String = "",
    val up: Boolean = false,
    @SerialName("speed_mbps") val speedMbps: Long? = null,
    val uplink: Boolean = false,
    val n: Int = 0,
    val macs: List<String> = emptyList(),
)

@Serializable
data class NodeParent(val node: String = "", val port: String = "")

@Serializable
data class LookoutPeer(
    val id: String = "",
    val name: String = "",
    val model: String? = null,
    val mode: String = "ap",
    val url: String = "",
    @SerialName("last_seen") val lastSeen: Long? = null,
    val found: String? = null,
    val confirmed: Boolean = false,
    @SerialName("confirmed_addr") val confirmedAddr: String? = null,
    @SerialName("same_id") val sameId: Boolean? = null,
    val missing: Boolean = false,
)

@Serializable
data class TrafficSeries(
    val d: List<Double> = emptyList(),
    val u: List<Double> = emptyList(),
    val w: List<Double> = emptyList(),
    val c: List<Double> = emptyList(),
)

@Serializable
data class HistoryTotals(
    @SerialName("rx_bytes") val rxBytes: Long = 0L,
    @SerialName("tx_bytes") val txBytes: Long = 0L,
    @SerialName("wifi_bytes") val wifiBytes: Long = 0L,
    @SerialName("span_s") val spanSeconds: Long = 0L,
)

data class NetworkEvent(val ts: Long, val mac: String, val level: String, val text: String) {
    val isWarning get() = level == "warn"
    val isJoin get() = level == "join"
    val isLeave get() = level == "leave"
    val isReboot get() = level == "reboot"
}

data class FlowEvent(val ts: Long, val ip: String, val domain: String, val proto: String, val port: Int, val bytes: Long)

data class NamedValue(val name: String, val value: Long)

val Ranges = listOf("h1" to "1H", "d1" to "24H", "w1" to "7D", "m1" to "30D")

fun LookoutState.allDevices(): List<ClientDevice> = devices + offline.map {
    ClientDevice(
        mac = it.mac,
        name = it.name,
        ip4 = it.ip4,
        offline = true,
        blocked = it.blocked,
        segment = it.segment,
        host = it.host,
        ip6 = it.ip6,
        lastSeen = it.lastSeen,
        mdns = it.mdns,
        isPrivate = it.isPrivate,
        deviceType = it.deviceType,
        fwd = it.fwd,
        vpn = it.vpn,
    )
}

fun LookoutState.onlineDevices(): List<ClientDevice> = devices

fun LookoutState.device(mac: String): ClientDevice? = allDevices().firstOrNull { it.mac.equals(mac, true) }

fun JsonElement?.asLongOrNull(): Long? = when (this) {
    is JsonPrimitive -> longOrNull ?: contentOrNull?.toLongOrNull()
    else -> null
}

fun JsonElement?.asIntOrNull(): Int? = when (this) {
    is JsonPrimitive -> intOrNull ?: contentOrNull?.toIntOrNull()
    else -> null
}

fun JsonElement?.asStringOrNull(): String? = (this as? JsonPrimitive)?.contentOrNull

fun List<JsonElement>.str(i: Int): String = getOrNull(i)?.asStringOrNull() ?: ""
fun List<JsonElement>.num(i: Int): Long = getOrNull(i)?.asLongOrNull() ?: 0L

fun LookoutState.networkEvents(): List<NetworkEvent> = events.mapNotNull { row ->
    if (row.size < 4) null else NetworkEvent(
        ts = row.num(0),
        mac = row.str(1),
        level = row.str(2),
        text = row.str(3),
    )
}

fun LookoutState.flowEvents(): List<FlowEvent> = feed.mapNotNull { row ->
    if (row.size < 6) null else FlowEvent(
        ts = row.num(0),
        ip = row.str(1),
        domain = row.str(2),
        proto = row.str(3),
        port = row.getOrNull(4)?.asIntOrNull() ?: 0,
        bytes = row.num(5),
    )
}

fun LookoutState.namedValues(): List<NamedValue> = appBytes.mapNotNull { row ->
    if (row.size < 2) null else NamedValue(row.str(0), row.num(1))
}.sortedByDescending { it.value }

fun LookoutState.rangeSeries(range: String): TrafficSeries? =
    history[range]?.let { runCatching { StateCodec.json.decodeFromJsonElement(TrafficSeries.serializer(), it) }.getOrNull() }

fun LookoutState.rangeTotals(range: String): HistoryTotals? =
    history["totals"]?.jsonObject?.get(range)?.let {
        runCatching { StateCodec.json.decodeFromJsonElement(HistoryTotals.serializer(), it) }.getOrNull()
    }

fun JsonObject.pairs(): List<NamedValue> = entries.mapNotNull { (k, v) ->
    NamedValue(k, v.asLongOrNull() ?: 0L)
}