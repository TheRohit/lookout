package dev.rohitm.lookout.feature.insights

import dev.rohitm.lookout.data.asLongOrNull
import dev.rohitm.lookout.util.Fmt
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import java.text.NumberFormat
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

data class InsDay(
    val date: String,
    val rx: Long,
    val tx: Long,
    val pingSum: List<Double>,
    val pingCount: List<Long>,
    val lossCount: List<Long>,
    val gatewaySum: List<Double>,
    val gatewayCount: List<Long>,
) {
    val totalTraffic: Long get() = rx + tx
    val hasPing: Boolean get() = pingCount.any { it > 0 } || lossCount.any { it > 0 }
    val avgPing: Double?
        get() {
            val count = pingCount.sum()
            return if (count > 0) pingSum.sum() / count.toDouble() else null
        }
    val peakPing: Double?
        get() {
            var best: Double? = null
            for (hour in pingSum.indices) {
                val count = pingCount.getOrElse(hour) { 0L }
                if (count > 0) {
                    val value = pingSum[hour] / count.toDouble()
                    if (best == null || value > best!!) best = value
                }
            }
            return best
        }
}

data class InsOutage(
    val start: Long,
    val end: Long?,
    val kind: String,
    val how: String?,
)

data class InsightsDoc(
    val days: List<InsDay>,
    val outages: List<InsOutage>,
    val currentOutage: InsOutage?,
    val localDays: Int = 0,
    val archive: Boolean = false,
) {
    val allOutages: List<InsOutage>
        get() = (outages + listOfNotNull(currentOutage)).sortedByDescending { it.start }
}

data class NamedRank(val name: String, val value: Long)

data class DayDevice(
    val mac: String,
    val bytes: Long,
    val queries: Long?,
    val blocked: Long?,
    val appBytes: Map<String, Long>,
    val appLookups: Map<String, Long>,
    val domains: Map<String, Long>,
)

data class DayDoc(
    val date: String,
    val downloaded: Long?,
    val uploaded: Long?,
    val dnsLookups: Long?,
    val blocked: Long?,
    val appsBytes: Map<String, Long>,
    val appsLookups: Map<String, Long>,
    val blockedDomains: Map<String, Long>,
    val devices: List<DayDevice>,
) {
    val topAppsByBytes: List<NamedRank>
        get() = appsBytes.entries
            .filter { !it.key.startsWith("~") && it.key != "(other)" }
            .map { NamedRank(it.key, it.value) }
            .sortedByDescending { it.value }
            .take(6)

    val topAppsByLookups: List<NamedRank>
        get() = appsLookups.entries
            .filter { !it.key.startsWith("~") && it.key != "(other)" }
            .map { NamedRank(it.key, it.value) }
            .sortedByDescending { it.value }
            .take(6)

    val topSites: List<NamedRank>
        get() {
            val totals = mutableMapOf<String, Long>()
            devices.forEach { device ->
                device.domains.forEach { (domain, count) ->
                    if (domain != "(other)") totals[domain] = (totals[domain] ?: 0L) + count
                }
            }
            return totals.entries
                .map { NamedRank(it.key, it.value) }
                .sortedByDescending { it.value }
                .take(8)
        }
}

private fun JsonElement?.asDoubleValue(): Double? =
    (this as? JsonPrimitive)?.let { it.doubleOrNull ?: it.contentOrNull?.toDoubleOrNull() }

private fun JsonElement?.asTextValue(): String? = (this as? JsonPrimitive)?.contentOrNull

private fun JsonObject.longField(name: String): Long? = this[name].asLongOrNull()

private fun JsonObject.doubleList24(name: String): List<Double> {
    val array = this[name] as? JsonArray ?: return List(24) { 0.0 }
    return List(24) { hour -> array.getOrNull(hour).asDoubleValue() ?: 0.0 }
}

private fun JsonObject.longList24(name: String): List<Long> {
    val array = this[name] as? JsonArray ?: return List(24) { 0L }
    return List(24) { hour -> array.getOrNull(hour).asLongOrNull() ?: 0L }
}

private fun JsonObject.countMap(name: String): Map<String, Long> {
    val obj = this[name] as? JsonObject ?: return emptyMap()
    return obj.entries.mapNotNull { (key, value) ->
        val count = value.asLongOrNull() ?: return@mapNotNull null
        key to count
    }.toMap()
}

fun parseInsights(root: JsonObject): InsightsDoc {
    val daysObject = root["days"] as? JsonObject ?: emptyMap()
    val days = daysObject.entries.mapNotNull { (date, element) ->
        val obj = element as? JsonObject ?: return@mapNotNull null
        InsDay(
            date = date,
            rx = obj.longField("rx") ?: 0L,
            tx = obj.longField("tx") ?: 0L,
            pingSum = obj.doubleList24("p"),
            pingCount = obj.longList24("pn"),
            lossCount = obj.longList24("pl"),
            gatewaySum = obj.doubleList24("i"),
            gatewayCount = obj.longList24("ia"),
        )
    }.sortedBy { it.date }

    val outages = (root["out"] as? JsonArray).orEmpty().mapNotNull { element ->
        val array = element as? JsonArray ?: return@mapNotNull null
        val start = array.getOrNull(0).asLongOrNull() ?: return@mapNotNull null
        val kind = array.getOrNull(2).asTextValue()?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
        InsOutage(
            start = start,
            end = array.getOrNull(1).asLongOrNull(),
            kind = kind,
            how = array.getOrNull(3).asTextValue(),
        )
    }

    val currentOutage = (root["down"] as? JsonArray)?.let { array ->
        val start = array.getOrNull(0).asLongOrNull() ?: return@let null
        val secondText = array.getOrNull(1).asTextValue()
        if (secondText != null) {
            val kind = secondText.takeIf { it.isNotBlank() } ?: return@let null
            InsOutage(start = start, end = null, kind = kind, how = array.getOrNull(2).asTextValue())
        } else {
            val kind = array.getOrNull(2).asTextValue()?.takeIf { it.isNotBlank() } ?: return@let null
            InsOutage(
                start = start,
                end = array.getOrNull(1).asLongOrNull(),
                kind = kind,
                how = array.getOrNull(3).asTextValue(),
            )
        }
    }

    return InsightsDoc(
        days = days,
        outages = outages,
        currentOutage = currentOutage,
        localDays = (root["local_days"] as? JsonPrimitive)?.contentOrNull?.toIntOrNull() ?: 0,
        archive = (root["archive"] as? JsonPrimitive)?.contentOrNull == "true" || (root["archive"] as? JsonPrimitive)?.booleanOrNull == true,
    )
}

fun dateKeyDaysAgo(days: Int, today: String = Fmt.today()): String {
    val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    val date = runCatching { format.parse(today) }.getOrNull() ?: return today
    val cal = Calendar.getInstance()
    cal.time = date
    cal.add(Calendar.DAY_OF_YEAR, -days)
    return format.format(cal.time)
}

fun parseDay(root: JsonObject, fallbackDate: String): DayDoc {
    val devicesObject = root["dev"] as? JsonObject ?: emptyMap()
    val devices = devicesObject.entries.mapNotNull { (mac, element) ->
        val obj = element as? JsonObject ?: return@mapNotNull null
        val bytes = obj.longField("b") ?: 0L
        val queries = obj.longField("q")
        val blocked = obj.longField("blk")
        if (bytes <= 0L && (queries ?: 0L) <= 0L && (blocked ?: 0L) <= 0L) return@mapNotNull null
        DayDevice(
            mac = mac,
            bytes = bytes,
            queries = queries,
            blocked = blocked,
            appBytes = obj.countMap("ab"),
            appLookups = obj.countMap("app"),
            domains = obj.countMap("dom"),
        )
    }.sortedWith(compareByDescending<DayDevice> { it.bytes }.thenByDescending { it.queries ?: 0L })

    return DayDoc(
        date = root["day"].asTextValue()?.takeIf { it.isNotBlank() } ?: fallbackDate,
        downloaded = root.longField("rx"),
        uploaded = root.longField("tx"),
        dnsLookups = root.longField("dns"),
        blocked = root.longField("blocked"),
        appsBytes = root.countMap("ab"),
        appsLookups = root.countMap("apps"),
        blockedDomains = root.countMap("blk"),
        devices = devices,
    )
}

fun formatCount(value: Long): String =
    NumberFormat.getIntegerInstance(Locale.getDefault()).format(value)

fun formatMs(value: Double?): String {
    if (value == null || value.isNaN() || value.isInfinite()) return "—"
    val text = String.format(Locale.US, "%.1f", value)
    return if (text.contains('.')) text.trimEnd('0').trimEnd('.') else text
}

fun shortMac(mac: String): String = mac.takeLast(8).uppercase(Locale.US)

fun shortDeviceLabel(mac: String): String = "Device ${shortMac(mac)}"

fun yesterdayDateKey(dateKey: String): String {
    val format = SimpleDateFormat("yyyy-MM-dd", Locale.US)
    val date = format.parse(dateKey) ?: return dateKey
    val calendar = Calendar.getInstance()
    calendar.time = date
    calendar.add(Calendar.DAY_OF_YEAR, -1)
    return format.format(calendar.time)
}

fun dayKeyDateLabel(dateKey: String): String {
    return runCatching {
        val parsed = SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(dateKey) ?: return dateKey
        SimpleDateFormat("EEE, d MMM", Locale.getDefault()).format(parsed)
    }.getOrDefault(dateKey)
}

fun dateKeyLabel(dateKey: String): String {
    val today = Fmt.today()
    return when (dateKey) {
        today -> "Today"
        yesterdayDateKey(today) -> "Yesterday"
        else -> dayKeyDateLabel(dateKey)
    }
}

fun outageKindLabel(kind: String, how: String?): String {
    val label = when (kind.lowercase(Locale.US)) {
        "drop" -> if (how.equals("uplink", ignoreCase = true)) "Main router not answering" else "Internet dropped"
        "power" -> "Power cut"
        "crash" -> "Crashed"
        "restart" -> "Restarted remotely"
        "reboot", "boot" -> "Restarted"
        else -> kind.replaceFirstChar { it.uppercaseChar() }
    }
    return label.ifBlank { "Outage" }
}