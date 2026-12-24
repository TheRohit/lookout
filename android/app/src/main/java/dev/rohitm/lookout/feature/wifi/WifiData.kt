package dev.rohitm.lookout.feature.wifi

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.asIntOrNull
import dev.rohitm.lookout.data.asLongOrNull
import dev.rohitm.lookout.data.asStringOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull

/** Bands in the order the dashboard lists them. */
internal val WifiBands = listOf("5", "2.4", "6")

internal const val SignalGoodDbm = -70

/* ---------------------------------------------------------------- reading the router's documents */

private fun JsonObject.textAt(key: String): String? = this[key]?.asStringOrNull()?.takeUnless { it.isBlank() }
private fun JsonObject.intAt(key: String): Int? = this[key]?.asIntOrNull()
private fun JsonObject.longAt(key: String): Long? = this[key]?.asLongOrNull()
private fun JsonObject.doubleAt(key: String): Double? = (this[key] as? JsonPrimitive)?.doubleOrNull
private fun JsonObject.boolAt(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull
private fun JsonObject.objectAt(key: String): JsonObject? = this[key] as? JsonObject

/**
 * An array field. The router's Lua encoder writes an empty list as {} , so a missing array, an
 * empty array and an empty object all read as "nothing here".
 */
private fun JsonObject.arrayAt(key: String): List<JsonElement> = (this[key] as? JsonArray)?.toList().orEmpty()

/* ---------------------------------------------------------------- op=channels */

internal data class NeighborNet(
    val bssid: String,
    val ssid: String?,
    val channel: Int,
    val widthMhz: Int,
    val below: Boolean,
    val signalDbm: Int?,
    val generation: Int?,
)

internal data class ChannelRadio(
    val id: String,
    val band: String,
    val ssid: String?,
    val channel: Int?,
    val widthMhz: Int?,
    val widthSetMhz: Int?,
    val busy: Map<Int, Int?>,
    val nets: List<NeighborNet>,
    val scannedAt: Long?,
) {
    val primary: Int? get() = channel
    val width: Int get() = widthMhz ?: 20
    val block: List<Int> get() = channel?.let { channelBlock(band, it, width) } ?: emptyList()
}

internal data class ChannelsDoc(
    val unsupported: Boolean = false,
    val pending: Boolean = false,
    val error: String? = null,
    val radios: List<ChannelRadio> = emptyList(),
)

internal fun parseChannels(root: JsonObject): ChannelsDoc {
    val radios = root.arrayAt("radios").mapNotNull { element ->
        (element as? JsonObject)?.let { parseChannelRadio(it) }
    }
    return ChannelsDoc(
        unsupported = root.boolAt("unsupported") == true,
        pending = root.boolAt("pending") == true,
        error = root.textAt("error"),
        radios = radios,
    )
}

private fun parseChannelRadio(obj: JsonObject): ChannelRadio? {
    val id = obj.textAt("id") ?: return null
    val band = obj.textAt("band") ?: return null
    val busy = (obj["busy"] as? JsonObject)?.entries?.mapNotNull { (key, value) ->
        key.toIntOrNull()?.let { it to value.asIntOrNull() }
    }?.toMap().orEmpty()
    val nets = obj.arrayAt("nets").mapNotNull { element -> (element as? JsonObject)?.let { parseNet(it) } }
    return ChannelRadio(
        id = id,
        band = band,
        ssid = obj.textAt("ssid"),
        channel = obj.intAt("channel"),
        widthMhz = obj.intAt("width_mhz"),
        widthSetMhz = obj.intAt("width_set_mhz"),
        busy = busy,
        nets = nets,
        scannedAt = obj.longAt("scanned_at"),
    )
}

private fun parseNet(obj: JsonObject): NeighborNet? {
    val channel = obj.intAt("ch") ?: return null
    return NeighborNet(
        bssid = obj.textAt("bssid") ?: "",
        ssid = obj.textAt("ssid"),
        channel = channel,
        widthMhz = obj.intAt("width_mhz") ?: 20,
        below = obj.boolAt("below") == true,
        signalDbm = obj.intAt("signal_dbm"),
        generation = obj.intAt("gen"),
    )
}

/* ---------------------------------------------------------------- op=wifi (coverage) */

internal data class RoomReading(
    val signalDbm: Int,
    val linkMbps: Int?,
    val retryPct: Double?,
    val at: Long?,
    val node: String?,
)

internal data class CoverageRoom(val name: String, val readings: Map<String, RoomReading>)

internal data class StationReading(
    val signalDbm: Int,
    val band: String?,
    val ssid: String?,
    val linkMbps: Double?,
    val txPackets: Long?,
    val txRetries: Long?,
    val node: String?,
)

internal data class WifiDoc(
    val rooms: List<CoverageRoom> = emptyList(),
    val mac: String? = null,
    val ip: String? = null,
    val station: StationReading? = null,
    val error: String? = null,
)

internal fun parseWifi(root: JsonObject): WifiDoc {
    val rooms = root.arrayAt("rooms").mapNotNull { element ->
        (element as? JsonObject)?.let { parseRoom(it) }
    }
    val station = root.objectAt("sta")?.let { sta ->
        val signal = sta.intAt("sig") ?: return@let null
        StationReading(
            signalDbm = signal,
            band = sta.textAt("band"),
            ssid = sta.textAt("ssid"),
            linkMbps = sta.doubleAt("link"),
            txPackets = sta.longAt("txp"),
            txRetries = sta.longAt("txr"),
            node = sta.textAt("node"),
        )
    }
    return WifiDoc(
        rooms = rooms,
        mac = root.textAt("mac"),
        ip = root.textAt("ip"),
        station = station,
        error = root.textAt("error"),
    )
}

private fun parseRoom(obj: JsonObject): CoverageRoom? {
    val name = obj.textAt("n") ?: return null
    val raw = obj.objectAt("r")
    val readings = buildMap {
        WifiBands.forEach { band ->
            val entry = raw?.objectAt(band) ?: return@forEach
            val signal = entry.intAt("sig") ?: return@forEach
            put(
                band,
                RoomReading(
                    signalDbm = signal,
                    linkMbps = entry.intAt("link"),
                    retryPct = entry.doubleAt("rt"),
                    at = entry.longAt("t"),
                    node = entry.textAt("node"),
                ),
            )
        }
    }
    return CoverageRoom(name, readings)
}

/* ---------------------------------------------------------------- channels on the air */

private val Channels5: List<List<Int>> = listOf(
    listOf(36, 40, 44, 48, 52, 56, 60, 64),
    listOf(100, 104, 108, 112, 116, 120, 124, 128, 132, 136, 140, 144),
    listOf(149, 153, 157, 161, 165),
)

private val Channels6: List<List<Int>> = listOf(
    (1..93 step 4).toList(),
    (97..113 step 4).toList(),
    (117..185 step 4).toList(),
    (189..233 step 4).toList(),
)

/** The channels a radio of this width covers, the same way the dashboard works them out. */
internal fun channelBlock(band: String, channel: Int, widthMhz: Int, below: Boolean = false): List<Int> = when (band) {
    "2.4" -> {
        if (widthMhz >= 40) {
            val low = if (channel > 7) channel - 6 else channel - 2
            val high = if (channel <= 7) channel + 6 else channel + 2
            (low..high).filter { it in 1..13 }
        } else {
            (channel - 2..channel + 2).filter { it in 1..13 }
        }
    }
    "5" -> blockIn(Channels5, channel, widthMhz)
    "6" -> blockIn(Channels6, channel, widthMhz)
    else -> listOf(channel)
}

private fun blockIn(groups: List<List<Int>>, channel: Int, widthMhz: Int): List<Int> {
    val group = groups.firstOrNull { it.contains(channel) } ?: return listOf(channel)
    if (widthMhz <= 20) return listOf(channel)
    val cells = (widthMhz / 20).coerceAtMost(group.size)
    if (cells <= 1) return listOf(channel)
    val start = (group.indexOf(channel) / cells) * cells
    return group.subList(start, minOf(start + cells, group.size))
}

/** Channel numbers for the axis under the spectrum. */
internal fun channelAxis(radio: ChannelRadio): List<Int> = when (radio.band) {
    "2.4" -> (1..13).toList()
    "5" -> Channels5.flatten()
    else -> {
        val used = sortedSetOf<Int>()
        radio.channel?.let { used.addAll(channelBlock(radio.band, it, radio.width)) }
        radio.nets.forEach { used.addAll(channelBlock(radio.band, it.channel, it.widthMhz, it.below)) }
        used.toList()
    }
}

internal fun blocksOverlap(a: List<Int>, b: List<Int>): Boolean = a.any { it in b }

internal fun channelSpan(block: List<Int>): String =
    if (block.size <= 1) (block.firstOrNull()?.toString() ?: "—") else "${block.first()}–${block.last()}"

/* ---------------------------------------------------------------- polling */

internal data class RemoteDoc<T>(
    val data: T? = null,
    val loading: Boolean = true,
    val error: String? = null,
    val updatedAt: Long = 0L,
)

/** The channels document, refreshed at the pace the router rebuilds it (about a minute). */
@Composable
internal fun rememberChannels(repository: LookoutRepository, reload: Int = 0): RemoteDoc<ChannelsDoc> {
    var doc by remember { mutableStateOf(RemoteDoc<ChannelsDoc>()) }
    LaunchedEffect(repository, reload) {
        while (true) {
            try {
                val parsed = parseChannels(repository.apiGet("channels"))
                doc = RemoteDoc(parsed, loading = false, error = null, updatedAt = System.currentTimeMillis())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                doc = doc.copy(loading = false, error = repository.messageFor(e))
            }
            delay(45_000)
        }
    }
    return doc
}

/** The coverage document and this phone's own link, refreshed quickly enough to follow a measurement. */
@Composable
internal fun rememberCoverage(repository: LookoutRepository, reload: Int): RemoteDoc<WifiDoc> {
    var doc by remember { mutableStateOf(RemoteDoc<WifiDoc>()) }
    LaunchedEffect(repository, reload) {
        while (true) {
            try {
                val parsed = parseWifi(repository.apiGet("wifi"))
                doc = RemoteDoc(parsed, loading = false, error = null, updatedAt = System.currentTimeMillis())
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                doc = doc.copy(loading = false, error = repository.messageFor(e))
            }
            delay(8_000)
        }
    }
    return doc
}

internal fun median(values: List<Int>): Int? {
    if (values.isEmpty()) return null
    val sorted = values.sorted()
    val middle = sorted.size / 2
    return if (sorted.size % 2 == 1) sorted[middle] else (sorted[middle - 1] + sorted[middle]) / 2
}
