package dev.rohitm.lookout.feature.map

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.Public
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.TextButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.MutableFloatState
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameMillis
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.rohitm.lookout.data.ApiException
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.feature.insights.dateKeyDaysAgo
import dev.rohitm.lookout.ui.brand.AppTile
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.KeyValueRow
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.RefreshAction
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.Tag
import dev.rohitm.lookout.ui.components.Tone
import dev.rohitm.lookout.ui.components.UsageBar
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import java.time.LocalDate
import java.util.Locale
import kotlin.math.PI
import kotlin.math.acos
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong
import kotlin.math.sin

private data class GeoSlice(
    val c: Map<String, Double> = emptyMap(),
    val o: Map<String, Double> = emptyMap(),
    val sr: Map<String, Double> = emptyMap(),
    val ca: Map<String, Map<String, Double>> = emptyMap(),
    val ai: Double = 0.0,
    val v: Int? = null,
)

private data class TopServer(
    val domain: String,
    val cc: String?,
    val ms: Double?,
    val how: String,
    val site: String?,
    val app: String?,
)

private data class ParsedIns(
    val days: Map<String, GeoSlice>,
    val now: GeoSlice?,
    val top: List<TopServer>,
    val homeCc: String?,
    val homeOrg: String?,
)

private data class GlobeArc(
    val code: String,
    val lon: Float,
    val lat: Float,
    val pct: Float,
)

private data class GlobeLabel(
    val text: String,
    val x: Float,
    val y: Float,
    val priority: Int,
)

private data class CarrierRow(
    val label: String,
    val caption: String,
    val bytes: Double,
    val muted: Boolean,
)

private fun JsonObject.stringValue(name: String): String? =
    (this[name] as? JsonPrimitive)?.contentOrNull

private fun JsonObject.doubleMap(name: String): Map<String, Double> {
    val obj = this[name] as? JsonObject ?: return emptyMap()
    return obj.entries.mapNotNull { (k, v) ->
        val d = (v as? JsonPrimitive)?.doubleOrNull ?: return@mapNotNull null
        if (d > 0.0) k to d else null
    }.toMap()
}

private fun parseSlice(obj: JsonObject?): GeoSlice? {
    if (obj == null) return null
    val caObj = obj["ca"] as? JsonObject
    val ca = caObj?.entries?.mapNotNull { (cc, appsEl) ->
        val appsObj = appsEl as? JsonObject ?: return@mapNotNull null
        val m = appsObj.entries.mapNotNull { (app, v) ->
            val d = (v as? JsonPrimitive)?.doubleOrNull
            if (d != null && d > 0.0) app to d else null
        }.toMap()
        if (m.isNotEmpty()) cc to m else null
    }?.toMap() ?: emptyMap()
    return GeoSlice(
        c = obj.doubleMap("c"),
        o = obj.doubleMap("o"),
        sr = obj.doubleMap("sr"),
        ca = ca,
        ai = (obj["ai"] as? JsonPrimitive)?.doubleOrNull ?: 0.0,
        v = (obj["v"] as? JsonPrimitive)?.intOrNull,
    )
}

private fun validCountryCode(raw: String?): String? {
    val c = raw?.trim()?.uppercase(Locale.ROOT) ?: return null
    return if (c.length == 2 && c[0] in 'A'..'Z' && c[1] in 'A'..'Z') c else null
}

private fun isRealCode(code: String): Boolean =
    code.length == 2 && code[0] in 'A'..'Z' && code[1] in 'A'..'Z'

private fun parseIns(doc: JsonObject): ParsedIns {
    val daysObj = doc["days"] as? JsonObject
    val days = daysObj?.entries?.mapNotNull { (date, el) ->
        val dayObj = el as? JsonObject ?: return@mapNotNull null
        val geoObj = dayObj["geo"] as? JsonObject ?: dayObj
        val slice = parseSlice(geoObj) ?: return@mapNotNull null
        val v = slice.v
        if (v != null && v != 2) return@mapNotNull null
        date to slice
    }?.toMap() ?: emptyMap()
    val nowObj = doc["now"] as? JsonObject
    val top = (nowObj?.get("top") as? JsonArray)?.mapNotNull { el ->
        val o = el as? JsonObject ?: return@mapNotNull null
        val d = o.stringValue("d")?.takeIf { it.isNotBlank() } ?: return@mapNotNull null
        TopServer(
            domain = d,
            cc = o.stringValue("cc"),
            ms = (o["ms"] as? JsonPrimitive)?.doubleOrNull,
            how = o.stringValue("h") ?: "",
            site = o.stringValue("k"),
            app = o.stringValue("a")?.takeIf { it.isNotBlank() },
        )
    } ?: emptyList()
    return ParsedIns(
        days = days,
        now = parseSlice(nowObj),
        top = top,
        homeCc = doc.stringValue("home_cc"),
        homeOrg = doc.stringValue("home_org")?.trim()?.takeIf { it.isNotBlank() },
    )
}

private fun MutableMap<String, Double>.mergeInto(src: Map<String, Double>) {
    src.forEach { (k, v) -> this[k] = (this[k] ?: 0.0) + v }
}

private fun sumSlices(slices: List<GeoSlice>): GeoSlice {
    if (slices.isEmpty()) return GeoSlice()
    val c = mutableMapOf<String, Double>()
    val o = mutableMapOf<String, Double>()
    val sr = mutableMapOf<String, Double>()
    val ca = mutableMapOf<String, MutableMap<String, Double>>()
    var ai = 0.0
    slices.forEach { s ->
        c.mergeInto(s.c)
        o.mergeInto(s.o)
        sr.mergeInto(s.sr)
        ai += s.ai
        s.ca.forEach { (cc, apps) ->
            val acc = ca.getOrPut(cc) { mutableMapOf() }
            acc.mergeInto(apps)
        }
    }
    return GeoSlice(c = c, o = o, sr = sr, ca = ca, ai = ai, v = null)
}

/** Sum the last [n] calendar days of geo data; today's slice is the day rollup
 *  when present, otherwise the live "now" snapshot. Returns slice to days used. */
private fun periodData(days: Map<String, GeoSlice>, now: GeoSlice?, n: Int): Pair<GeoSlice, Int> {
    val slices = mutableListOf<GeoSlice>()
    val today = LocalDate.now()
    for (i in 0 until n) {
        val key = today.minusDays(i.toLong()).toString()
        val s = days[key] ?: if (i == 0) now else null
        if (s != null) slices += s
    }
    return sumSlices(slices) to slices.size
}

private fun sharePct(v: Double, total: Double): Double = if (total > 0.0) v / total * 100.0 else 0.0

private fun fmtPct(pct: Double): String = when {
    pct <= 0.0 -> "0%"
    pct < 1.0 -> "<1%"
    pct < 10.0 -> {
        val s = String.format(Locale.US, "%.1f", pct)
        if (s.endsWith(".0")) s.dropLast(2) + "%" else s + "%"
    }
    else -> String.format(Locale.US, "%.0f", pct) + "%"
}

private fun countryName(code: String): String = Fmt.country(code)

private fun placeLabel(code: String?): String = when {
    code.isNullOrBlank() || code == "--" || code == "?U" -> "Couldn't place"
    code == "?A" -> "Abroad, country unknown"
    code == "?N" -> "Nearby, not confirmed"
    code == "?M" -> "Measuring…"
    code.startsWith("?") -> "Not located"
    else -> countryName(code)
}

private fun howHuman(code: String): String = when (code) {
    "lat" -> "Response time"
    "hdr" -> "Server says"
    "rdns" -> "Host name says"
    "regl" -> "Registration, timing agrees"
    "reg" -> "Registration only"
    "wait" -> "Measuring…"
    "none" -> "Doesn't answer"
    "" -> "Not placed"
    else -> code
}

private fun placementGroups(sr: Map<String, Double>): List<Pair<String, Double>> {
    val knownKeys = setOf("lat", "hdr", "rdns", "regl", "reg", "wait", "none")
    val known = listOf(
        "By response time" to (sr["lat"] ?: 0.0),
        "Reported by the server" to ((sr["hdr"] ?: 0.0) + (sr["rdns"] ?: 0.0)),
        "By registration, timing agrees" to (sr["regl"] ?: 0.0),
        "By registration only" to (sr["reg"] ?: 0.0),
        "Not placed yet" to ((sr["wait"] ?: 0.0) + (sr["none"] ?: 0.0)),
    )
    val extra = sr.entries
        .filter { (k, v) -> k !in knownKeys && v > 0.0 }
        .map { it.key to it.value }
    val total = sr.values.sum()
    return (known.filter { it.second > 0.0 } + extra)
        .filter { total <= 0.0 || it.second / total >= 0.005 }
        .sortedByDescending { it.second }
}

private fun msText(ms: Double): String {
    val s = if (ms < 10.0) String.format(Locale.US, "%.1f", ms) else String.format(Locale.US, "%.0f", ms)
    return if (ms < 10.0 && s.endsWith(".0")) s.dropLast(2) + " ms" else s + " ms"
}

private fun globeZ(lonDeg: Float, latDeg: Float, lamDeg: Float, phiDeg: Float): Float {
    val l = Math.toRadians((lonDeg - lamDeg).toDouble())
    val p = Math.toRadians(latDeg.toDouble())
    val f0 = Math.toRadians(phiDeg.toDouble())
    return (sin(f0) * sin(p) + cos(f0) * cos(p) * cos(l)).toFloat()
}

@Composable
fun MapScreen(repository: LookoutRepository) {
    val colors = LookoutTheme.colors
    val dashboard by repository.dashboard.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    var doc by remember { mutableStateOf<JsonObject?>(null) }
    var loading by remember { mutableStateOf(true) }
    var refreshing by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var noInsights by remember { mutableStateOf(false) }
    var geoBusy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var period by remember { mutableStateOf("today") }
    var selectedCc by remember { mutableStateOf<String?>(null) }
    var selectedHome by remember { mutableStateOf(repository.uiPrefs.mapHome) }
    var homeMenu by remember { mutableStateOf(false) }
    var localDays by remember { mutableStateOf(0) }
    var loadedDays by remember { mutableStateOf(1) }
    val turnCancelled = remember { mutableStateOf(false) }

    suspend fun loadMap(days: Int = 1) {
        refreshing = true
        if (doc == null) loading = true
        try {
            val base = repository.apiGet("ins", mapOf("map" to "1"))
            val local = (base["local_days"] as? JsonPrimitive)?.contentOrNull?.toIntOrNull() ?: 0
            localDays = local
            val archive = (base["archive"] as? JsonPrimitive)?.contentOrNull == "true" ||
                (base["archive"] as? JsonPrimitive)?.contentOrNull == "1"
            var merged = base
            if (days > 35 && archive) {
                val startDate = dateKeyDaysAgo(days - 1)
                val combinedDays = LinkedHashMap<String, kotlinx.serialization.json.JsonElement>()
                (base["days"] as? JsonObject)?.forEach { (k, v) -> combinedDays[k] = v }
                val outs = mutableListOf<kotlinx.serialization.json.JsonElement>()
                (base["out"] as? JsonArray)?.forEach { outs.add(it) }
                var next: String? = startDate
                var pages = 0
                while (next != null && pages++ < 16) {
                    val from = next
                    val page = runCatching { repository.apiGet("ins_archive", mapOf("from" to from)) }.getOrNull() ?: break
                    (page["days"] as? JsonObject)?.forEach { (k, v) -> if (k >= startDate) combinedDays[k] = v }
                    (page["out"] as? JsonArray)?.forEach { outs.add(it) }
                    next = (page["next"] as? JsonPrimitive)?.contentOrNull
                }
                merged = JsonObject(base.toMutableMap().also {
                    it["days"] = JsonObject(combinedDays)
                    it["out"] = JsonArray(outs)
                })
            }
            doc = merged
            loadedDays = days
            errorMessage = null
            noInsights = false
        } catch (e: ApiException) {
            if (e.status == 404 || e.code == "no insights yet" || e.code == "not found") {
                noInsights = true
                errorMessage = null
            } else {
                errorMessage = repository.messageFor(e)
            }
        } catch (e: Exception) {
            errorMessage = repository.messageFor(e)
        } finally {
            loading = false
            refreshing = false
        }
    }

    fun downloadGeo() {
        if (geoBusy) return
        geoBusy = true
        notice = null
        scope.launch {
            try {
                val res = repository.apiAction("geo_update", long = true)
                val err = (res["error"] as? JsonPrimitive)?.contentOrNull
                if (!err.isNullOrBlank()) {
                    notice = "The location table could not be downloaded. Try again."
                } else {
                    notice = "Location table downloaded. The map fills in as devices use the internet."
                    repository.refresh()
                    loadMap()
                }
            } catch (e: ApiException) {
                notice = if (e.code == "geo_failed" || e.code == "geo_unpublished") {
                    "The location table could not be downloaded. Try again."
                } else {
                    repository.messageFor(e)
                }
            } catch (e: Exception) {
                notice = repository.messageFor(e)
            } finally {
                geoBusy = false
            }
        }
    }

    LaunchedEffect(Unit) {
        loadMap(1)
        while (true) {
            delay(60_000)
            if (!geoBusy) loadMap(if (loadedDays > 35) loadedDays else 1)
        }
    }

    val parsed = remember(doc) { doc?.let { parseIns(it) } }
    val ispName = parsed?.homeOrg?.takeIf { it.isNotBlank() }
        ?: dashboard.state?.wan?.isp?.trim()?.takeIf { it.isNotBlank() }
        ?: ""

    val daysMap = parsed?.days.orEmpty()
    val nowSlice = parsed?.now
    val todayP = remember(parsed) { periodData(daysMap, nowSlice, 1) }
    val weekP = remember(parsed) { periodData(daysMap, nowSlice, 7) }
    val monthP = remember(parsed) { periodData(daysMap, nowSlice, 30) }
    val quarterP = remember(parsed) { periodData(daysMap, nowSlice, 90) }
    val yearP = remember(parsed) { periodData(daysMap, nowSlice, 365) }
    val periodOptions = buildList {
        add("today" to "Today")
        if (weekP.second >= 2) add("week" to "Last 7 days")
        if (monthP.second >= 2 && monthP.second > weekP.second) add("month" to "Last 30 days")
        if (localDays >= 90 || quarterP.second > monthP.second) add("quarter" to "Last 3 months")
        if (localDays >= 365 || yearP.second > quarterP.second) add("year" to "Last 12 months")
    }
    LaunchedEffect(periodOptions.joinToString(",") { it.first }) {
        if (periodOptions.none { it.first == period }) period = "today"
    }
    LaunchedEffect(period) {
        val want = when (period) {
            "quarter" -> 90
            "year" -> 365
            else -> if (loadedDays > 35) loadedDays else 1
        }
        if (want > loadedDays) loadMap(want)
    }
    val slice = when (period) {
        "week" -> weekP.first
        "month" -> monthP.first
        "quarter" -> quarterP.first
        "year" -> yearP.first
        else -> todayP.first
    }
    val daysUsed = when (period) {
        "week" -> weekP.second
        "month" -> monthP.second
        "quarter" -> quarterP.second
        "year" -> yearP.second
        else -> todayP.second
    }
    val periodLabel = when (period) {
        "week" -> "Last 7 days"
        "month" -> "Last 30 days"
        "quarter" -> "Last 3 months"
        "year" -> "Last 12 months"
        else -> "Today"
    }
    val periodPhrase = when (period) {
        "week" -> "in the last 7 days"
        "month" -> "in the last 30 days"
        "quarter" -> "in the last 3 months"
        "year" -> "in the last 12 months"
        else -> "today"
    }

    val total = slice.c.values.sum()
    val realCountries = slice.c.entries
        .filter { (k, v) -> isRealCode(k) && v > 0.0 }
        .sortedByDescending { it.value }
        .map { it.key to it.value }
    val autoHome = validCountryCode(parsed?.homeCc) ?: validCountryCode(dashboard.state?.wan?.homeCc)
    val homeCc = validCountryCode(selectedHome) ?: autoHome ?: realCountries.firstOrNull()?.first ?: "US"
    val homeName = countryName(homeCc)
    val homeBytes = slice.c[homeCc] ?: 0.0
    val unA = slice.c["?A"] ?: 0.0
    val unN = (slice.c["?N"] ?: 0.0) + (slice.c["?U"] ?: 0.0) + (slice.c["--"] ?: 0.0)
    val unM = slice.c["?M"] ?: 0.0

    val effectiveSelected = selectedCc?.takeIf { it == homeCc || slice.c.containsKey(it) }
    val largestReal = realCountries.firstOrNull()?.first
    val globeHome = WorldData.coords[homeCc] ?: largestReal?.let { WorldData.coords[it] }
    val arcs = realCountries
        .filter { it.first != homeCc }
        .mapNotNull { (cc, v) ->
            val ll = WorldData.coords[cc] ?: return@mapNotNull null
            GlobeArc(cc, ll.first, ll.second, sharePct(v, total).toFloat())
        }

    val abroadNames = realCountries.filter { it.first != homeCc }.take(2).joinToString(" and ") { countryName(it.first) }
    val air = min(slice.ai, homeBytes)
    val rest = max(0.0, homeBytes - air)
    val abroadBytes = realCountries.filter { it.first != homeCc }.sumOf { it.second } + unA
    val carriers = listOf(
        CarrierRow(
            label = if (ispName.isNotBlank()) "Inside $ispName" else "Inside your provider",
            caption = if (ispName.isNotBlank()) "Servers in $ispName's own network" else "Servers in your provider's own network",
            bytes = air,
            muted = false,
        ),
        CarrierRow(
            label = "Rest of $homeName",
            caption = "Other networks in $homeName",
            bytes = rest,
            muted = false,
        ),
        CarrierRow(
            label = "Abroad",
            caption = abroadNames.ifBlank { "No other countries" },
            bytes = abroadBytes,
            muted = false,
        ),
    ) + if (unN + unM > 0.0) {
        listOf(
            CarrierRow(
                label = "Couldn't place",
                caption = if (unM > 0.0) "Still being measured, or the server doesn't answer" else "The server doesn't answer, or timing alone can't decide",
                bytes = unN + unM,
                muted = true,
            )
        )
    } else {
        emptyList()
    }

    fun chooseCountry(cc: String) {
        turnCancelled.value = false
        selectedCc = if (selectedCc == cc) null else cc
    }

    val geoCap = dashboard.state?.caps?.geo
    val showGeoMissing = geoCap != null && !geoCap.ok && !loading && total <= 0.0 && (doc != null || noInsights)
    val geoMissingText = if (geoCap?.why == "geo_db_missing") {
        "The map needs a location table that has not been downloaded yet. It is saved with the history."
    } else {
        "This router cannot show where data goes yet. Downloading the location table may help, or try again after devices have used the internet for a few minutes."
    }
    val ownersTotal = slice.o.values.sum()

    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 720.dp
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 18.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            item {
                PageHeader(
                    "Map",
                    "Where your data goes",
                    actions = {
                        RefreshAction(refreshing) { scope.launch { loadMap() } }
                    },
                )
            }
            if (notice != null) {
                item {
                    Panel {
                        Text(notice!!, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary)
                    }
                }
            }
            if (errorMessage != null && doc != null) {
                item {
                    ErrorNotice(errorMessage!!, onRetry = { scope.launch { loadMap() } })
                }
            }
            when {
                loading && doc == null -> {
                    item { LoadingBlock(height = 320.dp) }
                    item { LoadingBlock(height = 180.dp) }
                }
                showGeoMissing -> {
                    item {
                        Panel {
                            EmptyState(
                                title = "The map isn't available",
                                body = geoMissingText,
                                icon = Icons.Outlined.Public,
                                actionText = if (geoBusy) "Downloading…" else "Download the location table",
                                onAction = { downloadGeo() },
                            )
                        }
                    }
                }
                noInsights -> {
                    item {
                        Panel {
                            EmptyState(
                                title = "Nothing on the map yet",
                                body = "Countries and companies show up a few minutes after devices start using the internet.",
                                icon = Icons.Outlined.Public,
                            )
                        }
                    }
                }
                errorMessage != null && doc == null -> {
                    item {
                        ErrorNotice(errorMessage!!, onRetry = { scope.launch { loadMap() } })
                    }
                }
                doc == null -> {
                    item { LoadingBlock(height = 240.dp) }
                }
                else -> {
                    item {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            SegmentedChips(
                                options = periodOptions,
                                selected = period,
                                onSelect = {
                                    period = it
                                    selectedCc = null
                                    turnCancelled.value = true
                                },
                                scrollable = true,
                                modifier = Modifier.weight(1f),
                            )
                            Box {
                                TextButton(onClick = { homeMenu = true }, contentPadding = PaddingValues(horizontal = 8.dp)) {
                                    Icon(Icons.Outlined.Public, null, tint = colors.textTertiary, modifier = Modifier.size(15.dp))
                                    Spacer(Modifier.width(5.dp))
                                    Text("Home: $homeName", style = MaterialTheme.typography.labelMedium, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Icon(Icons.Outlined.ExpandMore, null, tint = colors.textTertiary, modifier = Modifier.size(16.dp))
                                }
                                DropdownMenu(
                                    expanded = homeMenu,
                                    onDismissRequest = { homeMenu = false },
                                    modifier = Modifier.heightIn(max = 420.dp),
                                ) {
                                    DropdownMenuItem(
                                        text = {
                                            Text(
                                                "Automatic" + (autoHome?.let { " (${countryName(it)})" } ?: ""),
                                            )
                                        },
                                        onClick = {
                                            selectedHome = ""
                                            repository.uiPrefs.mapHome = ""
                                            selectedCc = null
                                            homeMenu = false
                                        },
                                    )
                                    WorldData.coords.keys.sortedBy { countryName(it) }.forEach { cc ->
                                        DropdownMenuItem(
                                            text = { Text(countryName(cc)) },
                                            onClick = {
                                                selectedHome = cc
                                                repository.uiPrefs.mapHome = cc
                                                selectedCc = null
                                                homeMenu = false
                                            },
                                        )
                                    }
                                }
                            }
                        }
                    }
                    if (total <= 0.0) {
                        item {
                            Panel {
                                EmptyState(
                                    title = "Nothing yet",
                                    body = "No traffic measured $periodPhrase. The map counts data while devices are online, from the next check.",
                                    icon = Icons.Outlined.Public,
                                )
                            }
                        }
                    } else if (wide) {
                        item {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                GlobePanel(
                                    modifier = Modifier.weight(1.08f),
                                    homeLonLat = globeHome,
                                    homeLabel = "Home · ${fmtPct(sharePct(homeBytes, total))}",
                                    arcs = arcs,
                                    selectedCc = effectiveSelected,
                                    onSelect = { cc -> if (cc == null) selectedCc = null else chooseCountry(cc) },
                                    turnCancelled = turnCancelled,
                                    height = 400.dp,
                                )
                                Column(
                                    modifier = Modifier.weight(0.92f),
                                    verticalArrangement = Arrangement.spacedBy(14.dp),
                                ) {
                                    HeroPanel(
                                        homeName = homeName,
                                        homePct = sharePct(homeBytes, total),
                                        countries = realCountries.size,
                                        total = total,
                                        periodLabel = periodLabel,
                                        daysUsed = daysUsed,
                                    )
                                    WhoCarriesPanel(rows = carriers, total = total)
                                }
                            }
                        }
                        item {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(14.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                CountriesPanel(
                                    modifier = Modifier.weight(1f),
                                    countries = realCountries,
                                    homeCc = homeCc,
                                    ca = slice.ca,
                                    total = total,
                                    unA = unA,
                                    unN = unN,
                                    unM = unM,
                                    selectedCc = effectiveSelected,
                                    onSelect = { chooseCountry(it) },
                                )
                                Column(
                                    modifier = Modifier.weight(1f),
                                    verticalArrangement = Arrangement.spacedBy(14.dp),
                                ) {
                                    if (ownersTotal > 0.0) {
                                        OwnersPanel(owners = slice.o, total = total)
                                    }
                                    PlacementPanel(
                                        sr = slice.sr,
                                        top = parsed?.top.orEmpty(),
                                        showTop = period == "today",
                                    )
                                }
                            }
                        }
                    } else {
                        item {
                            HeroPanel(
                                modifier = Modifier.fillMaxWidth(),
                                homeName = homeName,
                                homePct = sharePct(homeBytes, total),
                                countries = realCountries.size,
                                total = total,
                                periodLabel = periodLabel,
                                daysUsed = daysUsed,
                            )
                        }
                        item {
                            GlobePanel(
                                modifier = Modifier.fillMaxWidth(),
                                homeLonLat = globeHome,
                                homeLabel = "Home · ${fmtPct(sharePct(homeBytes, total))}",
                                arcs = arcs,
                                selectedCc = effectiveSelected,
                                onSelect = { cc -> if (cc == null) selectedCc = null else chooseCountry(cc) },
                                turnCancelled = turnCancelled,
                                height = 320.dp,
                            )
                        }
                        item { WhoCarriesPanel(rows = carriers, total = total) }
                        item {
                            CountriesPanel(
                                modifier = Modifier.fillMaxWidth(),
                                countries = realCountries,
                                homeCc = homeCc,
                                ca = slice.ca,
                                total = total,
                                unA = unA,
                                unN = unN,
                                unM = unM,
                                selectedCc = effectiveSelected,
                                onSelect = { chooseCountry(it) },
                            )
                        }
                        if (ownersTotal > 0.0) {
                            item { OwnersPanel(owners = slice.o, total = total) }
                        }
                        item {
                            PlacementPanel(
                                sr = slice.sr,
                                top = parsed?.top.orEmpty(),
                                showTop = period == "today",
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HeroPanel(
    homeName: String,
    homePct: Double,
    countries: Int,
    total: Double,
    periodLabel: String,
    daysUsed: Int,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Panel(modifier = modifier) {
        Text(fmtPct(homePct), style = MaterialTheme.typography.displaySmall, color = colors.text)
        Text(
            "of data stays in $homeName",
            style = MaterialTheme.typography.bodyMedium,
            color = colors.textSecondary,
            modifier = Modifier.padding(top = 2.dp),
        )
        Spacer(Modifier.height(10.dp))
        InsetDivider()
        Spacer(Modifier.height(4.dp))
        KeyValueRow("Countries reached", countries.toString())
        KeyValueRow("Total mapped", Fmt.bytes(total.roundToLong()))
        KeyValueRow("Period", if (daysUsed > 1) "$periodLabel · $daysUsed days" else periodLabel)
    }
}

@Composable
private fun WhoCarriesPanel(
    rows: List<CarrierRow>,
    total: Double,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Panel(modifier = modifier) {
        SectionHeader("Who carries it", note = "Share of data")
        Spacer(Modifier.height(10.dp))
        Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
            rows.forEach { row ->
                val pct = sharePct(row.bytes, total)
                Column {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text(
                            fmtPct(pct),
                            style = MaterialTheme.typography.headlineSmall,
                            color = colors.text,
                            modifier = Modifier.width(62.dp),
                        )
                        Column(Modifier.weight(1f)) {
                            Text(row.label, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 2)
                            Text(Fmt.bytes(row.bytes.roundToLong()), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                        }
                    }
                    Spacer(Modifier.height(5.dp))
                    UsageBar(
                        fraction = (pct / 100.0).toFloat(),
                        color = if (row.muted) colors.textTertiary else colors.viz,
                    )
                    if (row.caption.isNotBlank()) {
                        Spacer(Modifier.height(3.dp))
                        Text(row.caption, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                    }
                }
            }
        }
    }
}

@Composable
private fun CodeChip(
    text: String,
    home: Boolean,
    selected: Boolean,
    muted: Boolean = false,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    val bg = when {
        selected -> colors.blueSoft
        home && !muted -> colors.green.copy(alpha = 0.14f)
        else -> colors.soft
    }
    val fg = when {
        selected -> colors.blue
        home && !muted -> colors.greenText
        muted -> colors.textTertiary
        else -> colors.textSecondary
    }
    Box(
        modifier = modifier
            .width(32.dp)
            .height(24.dp)
            .clip(RoundedCornerShape(6.dp))
            .background(bg),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text.uppercase(Locale.ROOT),
            style = MaterialTheme.typography.labelSmall,
            color = fg,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1,
        )
    }
}

@Composable
private fun CountryUnknownRow(
    label: String,
    caption: String,
    bytes: Double,
    total: Double,
    cMax: Double,
) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CodeChip("?", home = false, selected = false, muted = true)
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 1)
            Spacer(Modifier.height(4.dp))
            UsageBar(fraction = (bytes / cMax).toFloat(), color = colors.textTertiary)
            Spacer(Modifier.height(3.dp))
            Text(caption, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(fmtPct(sharePct(bytes, total)), style = MaterialTheme.typography.bodyMedium, color = colors.text, fontWeight = FontWeight.Medium)
            Text(Fmt.bytes(bytes.roundToLong()), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        }
    }
}

@Composable
private fun CountriesPanel(
    countries: List<Pair<String, Double>>,
    homeCc: String,
    ca: Map<String, Map<String, Double>>,
    total: Double,
    unA: Double,
    unN: Double,
    unM: Double,
    selectedCc: String?,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Panel(modifier = modifier) {
        SectionHeader("Countries", note = "Tap to turn the globe")
        Spacer(Modifier.height(4.dp))
        if (countries.isEmpty()) {
            Text(
                "No countries measured yet.",
                style = MaterialTheme.typography.bodyMedium,
                color = colors.textSecondary,
                modifier = Modifier.padding(vertical = 10.dp),
            )
        }
        val shown = countries.take(10)
        val cMax = shown.firstOrNull()?.second ?: 1.0
        shown.forEach { (cc, v) ->
            val isHome = cc == homeCc
            val isSel = selectedCc == cc
            val dimmed = selectedCc != null && !isSel && !isHome
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (isSel) colors.soft else Color.Transparent)
                    .clickable { onSelect(cc) }
                    .padding(horizontal = 6.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CodeChip(cc, home = isHome, selected = isSel)
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            countryName(cc),
                            style = MaterialTheme.typography.titleSmall,
                            color = colors.text,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        ca[cc]?.entries
                            ?.filter { it.key != "~" }
                            ?.sortedByDescending { it.value }
                            ?.take(3)
                            ?.forEach { (app, _) ->
                                AppTile(app, 16.dp)
                                Spacer(Modifier.width(4.dp))
                            }
                        if (isHome) {
                            Tag("Home", Tone.Green)
                        }
                    }
                    Spacer(Modifier.height(4.dp))
                    UsageBar(
                        fraction = (v / cMax).toFloat(),
                        color = when {
                            isHome -> colors.green
                            dimmed -> colors.viz.copy(alpha = 0.35f)
                            else -> colors.viz
                        },
                    )
                }
                Spacer(Modifier.width(8.dp))
                Column(horizontalAlignment = Alignment.End) {
                    Text(fmtPct(sharePct(v, total)), style = MaterialTheme.typography.bodyMedium, color = colors.text, fontWeight = FontWeight.Medium)
                    Text(Fmt.bytes(v.roundToLong()), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                }
            }
        }
        if (countries.size > shown.size) {
            Text(
                "+${countries.size - shown.size} more countries",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
                modifier = Modifier.padding(start = 6.dp, top = 6.dp),
            )
        }
        if (unA > 0.0) {
            Spacer(Modifier.height(6.dp))
            InsetDivider()
            CountryUnknownRow(
                label = "Not located",
                caption = "Abroad, country unknown",
                bytes = unA,
                total = total,
                cMax = cMax,
            )
        }
        if (unN + unM > 0.0) {
            Spacer(Modifier.height(6.dp))
            InsetDivider()
            val parts = mutableListOf<String>()
            if (unN > 0.0) parts += "Nearby, not confirmed ${fmtPct(sharePct(unN, total))}"
            if (unM > 0.0) parts += "Still measuring ${fmtPct(sharePct(unM, total))}"
            Spacer(Modifier.height(2.dp))
            CountryUnknownRow(
                label = "Couldn't place",
                caption = parts.joinToString(" · "),
                bytes = unN + unM,
                total = total,
                cMax = cMax,
            )
        }
    }
}

@Composable
private fun OwnerRow(
    name: String,
    bytes: Double,
    total: Double,
    oMax: Double,
    showTile: Boolean,
    muted: Boolean = false,
) {
    val colors = LookoutTheme.colors
    Row(verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            if (showTile) AppTile(name, 24.dp)
        }
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(name, style = MaterialTheme.typography.titleSmall, color = colors.text, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(4.dp))
            UsageBar(
                fraction = (bytes / oMax).toFloat(),
                color = if (muted) colors.textTertiary else colors.viz,
            )
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(fmtPct(sharePct(bytes, total)), style = MaterialTheme.typography.bodyMedium, color = colors.text, fontWeight = FontWeight.Medium)
            Text(Fmt.bytes(bytes.roundToLong()), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
        }
    }
}

@Composable
private fun OwnersPanel(
    owners: Map<String, Double>,
    total: Double,
    modifier: Modifier = Modifier,
) {
    val named = owners.entries.filter { (k, v) -> k != "~" && v > 0.0 }.sortedByDescending { it.value }
    if (named.isEmpty() && (owners["~"] ?: 0.0) <= 0.0) return
    val shown = named.take(8)
    val elseBytes = (owners["~"] ?: 0.0) + named.drop(8).sumOf { it.value }
    val oMax = max(shown.firstOrNull()?.value ?: 0.0, elseBytes).coerceAtLeast(1.0)
    Panel(modifier = modifier) {
        SectionHeader("Who runs the servers", note = "Share of data")
        Spacer(Modifier.height(10.dp))
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            shown.forEach { entry ->
                OwnerRow(entry.key, entry.value, total, oMax, showTile = true)
            }
            if (elseBytes > 0.0) {
                OwnerRow("Everyone else", elseBytes, total, oMax, showTile = false, muted = true)
            }
        }
    }
}

@Composable
private fun PlacementPanel(
    sr: Map<String, Double>,
    top: List<TopServer>,
    showTop: Boolean,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    val srTotal = sr.values.sum()
    val showServers = showTop && top.isNotEmpty()
    if (srTotal <= 0.0 && !showServers) return
    Panel(modifier = modifier) {
        SectionHeader("How servers were placed", note = "Share of placed data")
        if (srTotal > 0.0) {
            Spacer(Modifier.height(10.dp))
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                placementGroups(sr).forEach { (label, v) ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(label, style = MaterialTheme.typography.titleSmall, color = colors.text)
                            Spacer(Modifier.height(4.dp))
                            UsageBar(fraction = (v / srTotal).toFloat(), color = colors.viz)
                        }
                        Spacer(Modifier.width(8.dp))
                        Column(horizontalAlignment = Alignment.End) {
                            Text(fmtPct(sharePct(v, srTotal)), style = MaterialTheme.typography.bodyMedium, color = colors.text, fontWeight = FontWeight.Medium)
                            Text(Fmt.bytes(v.roundToLong()), style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                        }
                    }
                }
            }
            Spacer(Modifier.height(10.dp))
            Text(
                "The router times how long each server takes to answer. A fast answer can only come from nearby, so timing rules out distant places. Where timing alone cannot decide, the server’s own report, its host name, or its registered country is used.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
        if (showServers) {
            if (srTotal > 0.0) {
                Spacer(Modifier.height(12.dp))
                InsetDivider()
                Spacer(Modifier.height(12.dp))
            } else {
                Spacer(Modifier.height(10.dp))
            }
            Text("Busiest servers now", style = MaterialTheme.typography.titleSmall, color = colors.text)
            Spacer(Modifier.height(8.dp))
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                top.take(8).forEach { server ->
                    Column {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            server.app?.let { app ->
                                AppTile(app, 18.dp)
                                Spacer(Modifier.width(6.dp))
                            }
                            Text(
                                server.domain,
                                style = MaterialTheme.typography.bodyMedium,
                                color = colors.text,
                                fontWeight = FontWeight.Medium,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f),
                            )
                            Text(server.ms?.let { msText(it) } ?: "—", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
                        }
                        Spacer(Modifier.height(3.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            val cc = server.cc
                            if (cc != null && isRealCode(cc)) {
                                CodeChip(cc, home = false, selected = false)
                                Spacer(Modifier.width(6.dp))
                                Text(countryName(cc), style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            } else {
                                Text(placeLabel(cc), style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
                            }
                            Spacer(Modifier.width(8.dp))
                            Text(
                                listOfNotNull(howHuman(server.how), server.site?.takeIf { it.isNotBlank() }).joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                                color = colors.textTertiary,
                            )
                        }
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            Text(
                "Response time is the fastest of three pings from the router. A fast answer rules out distant places, because data cannot travel faster than light in fibre.",
                style = MaterialTheme.typography.bodySmall,
                color = colors.textTertiary,
            )
        }
    }
}

@Composable
private fun GlobePanel(
    homeLonLat: Pair<Float, Float>?,
    homeLabel: String,
    arcs: List<GlobeArc>,
    selectedCc: String?,
    onSelect: (String?) -> Unit,
    turnCancelled: MutableState<Boolean>,
    height: Dp,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    val lamState = remember(homeLonLat) { mutableFloatStateOf(homeLonLat?.first ?: 20f) }
    val phiState = remember(homeLonLat) {
        mutableFloatStateOf(((homeLonLat?.second ?: 24f) * 0.7f).coerceIn(-35f, 45f))
    }

    LaunchedEffect(selectedCc, homeLonLat) {
        val cc = selectedCc ?: return@LaunchedEffect
        val ll = WorldData.coords[cc] ?: return@LaunchedEffect
        val startLam = lamState.floatValue
        val startPhi = phiState.floatValue
        var dLon = (ll.first - startLam) % 360f
        if (dLon > 180f) dLon -= 360f
        if (dLon < -180f) dLon += 360f
        val targetLam = startLam + dLon
        val targetPhi = (ll.second * 0.7f).coerceIn(-35f, 45f)
        var t0 = -1L
        while (true) {
            val now = withFrameMillis { it }
            if (turnCancelled.value) break
            if (t0 < 0L) t0 = now
            val k = ((now - t0) / 700f).coerceIn(0f, 1f)
            val e = 1f - (1f - k) * (1f - k) * (1f - k)
            lamState.floatValue = startLam + (targetLam - startLam) * e
            phiState.floatValue = startPhi + (targetPhi - startPhi) * e
            if (k >= 1f) break
        }
    }

    Panel(modifier = modifier) {
        SectionHeader("Where it goes", note = "Arcs from home, thicker for more data")
        Spacer(Modifier.height(8.dp))
        GlobeCanvas(
            homeLonLat = homeLonLat,
            homeLabel = homeLabel,
            arcs = arcs,
            selectedCc = selectedCc,
            lamState = lamState,
            phiState = phiState,
            onDragStart = { turnCancelled.value = true },
            height = height,
        )
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Drag to turn", style = MaterialTheme.typography.bodySmall, color = colors.textTertiary)
            Spacer(Modifier.weight(1f))
            if (selectedCc != null) {
                TextButton(onClick = { onSelect(null) }) {
                    Text("Show all", style = MaterialTheme.typography.labelMedium, color = colors.blue)
                }
            }
        }
        val lam = lamState.floatValue
        val phi = phiState.floatValue
        val behind = arcs
            .filter { it.pct >= 1f && globeZ(it.lon, it.lat, lam, phi) <= 0.08f }
            .sortedByDescending { it.pct }
            .take(4)
        if (behind.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            Text("Behind the globe", style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
            Spacer(Modifier.height(6.dp))
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                behind.chunked(2).forEach { rowArcs ->
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        rowArcs.forEach { arc ->
                            Box(
                                modifier = Modifier
                                    .height(32.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(colors.soft)
                                    .clickable { onSelect(arc.code) }
                                    .padding(horizontal = 10.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    "${countryName(arc.code)} · ${fmtPct(arc.pct.toDouble())}",
                                    style = MaterialTheme.typography.labelMedium,
                                    color = colors.text,
                                    maxLines = 1,
                                )
                            }
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Text(
            "Location data by DB-IP · Natural Earth",
            style = MaterialTheme.typography.labelSmall,
            color = colors.textTertiary,
        )
    }
}

@Composable
private fun GlobeCanvas(
    homeLonLat: Pair<Float, Float>?,
    homeLabel: String,
    arcs: List<GlobeArc>,
    selectedCc: String?,
    lamState: MutableFloatState,
    phiState: MutableFloatState,
    onDragStart: () -> Unit,
    height: Dp,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    val land = remember { WorldData.landDots() }
    val textMeasurer = rememberTextMeasurer()
    val labelStyle = MaterialTheme.typography.labelMedium.copy(color = colors.text, fontSize = 11.sp, fontWeight = FontWeight.Medium)
    Canvas(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .semantics { contentDescription = "Globe of the countries this network's data reaches. Drag to rotate." }
            .pointerInput(lamState, phiState) {
                detectDragGestures(
                    onDragStart = { onDragStart() },
                    onDrag = { change, dragAmount ->
                        change.consume()
                        val rPx = (min(size.width, size.height) / 2f - 18.dp.toPx()).coerceAtLeast(40f)
                        val k = 180f / (PI.toFloat() * rPx)
                        lamState.floatValue -= dragAmount.x * k
                        phiState.floatValue = (phiState.floatValue + dragAmount.y * k).coerceIn(-65f, 75f)
                    },
                )
            },
    ) {
        val w = size.width
        val h = size.height
        if (w <= 0f || h <= 0f) return@Canvas
        val inset = 18.dp.toPx()
        val radius = (min(w, h) / 2f - inset).coerceAtLeast(24.dp.toPx())
        val cx = w / 2f
        val cy = h / 2f
        val lamDeg = lamState.floatValue
        val phiDeg = phiState.floatValue
        val lamRad = Math.toRadians(lamDeg.toDouble())
        val phiRad = Math.toRadians(phiDeg.toDouble())
        val sinPhi = sin(phiRad)
        val cosPhi = cos(phiRad)

        fun project(lonDeg: Float, latDeg: Float, hgt: Float = 1f): FloatArray {
            val l = Math.toRadians((lonDeg - lamDeg).toDouble())
            val p = Math.toRadians(latDeg.toDouble())
            val cp = cos(p)
            val x = cp * sin(l)
            val y = cosPhi * sin(p) - sinPhi * cp * cos(l)
            val z = sinPhi * sin(p) + cosPhi * cp * cos(l)
            return floatArrayOf(
                (cx + radius * hgt * x).toFloat(),
                (cy - radius * hgt * y).toFloat(),
                z.toFloat(),
            )
        }

        drawCircle(color = colors.soft, radius = radius, center = Offset(cx, cy))
        drawCircle(
            color = colors.lineStrong,
            radius = radius,
            center = Offset(cx, cy),
            style = Stroke(width = 1.dp.toPx()),
        )

        val stepRad = Math.toRadians(WorldData.STEP_DEG.toDouble())
        val dotBase = radius * stepRad * 0.28
        for (dot in land) {
            val l = dot.lonRad.toDouble() - lamRad
            val cl = cos(l)
            val z = sinPhi * dot.sinLat + cosPhi * dot.cosLat * cl
            if (z <= 0.0) continue
            val x = dot.cosLat * sin(l)
            val y = cosPhi * dot.sinLat - sinPhi * dot.cosLat * cl
            val r = (dotBase * (0.55 + 0.45 * z)).toFloat().coerceAtLeast(0.8f)
            drawCircle(
                color = colors.textTertiary.copy(alpha = (0.30 + 0.70 * z).toFloat()),
                radius = r,
                center = Offset((cx + radius * x).toFloat(), (cy - radius * y).toFloat()),
            )
        }

        val homeProj = homeLonLat?.let { project(it.first, it.second) }
        val homeVisible = homeProj != null && homeProj[2] > 0.08f

        if (homeVisible && homeLonLat != null) {
            fun unit(lonDeg: Float, latDeg: Float): DoubleArray {
                val lo = Math.toRadians(lonDeg.toDouble())
                val la = Math.toRadians(latDeg.toDouble())
                return doubleArrayOf(cos(la) * cos(lo), cos(la) * sin(lo), sin(la))
            }
            val aVec = unit(homeLonLat.first, homeLonLat.second)
            for (arc in arcs) {
                val endProj = project(arc.lon, arc.lat)
                if (endProj[2] <= 0.08f) continue
                val bVec = unit(arc.lon, arc.lat)
                val dot = (aVec[0] * bVec[0] + aVec[1] * bVec[1] + aVec[2] * bVec[2]).coerceIn(-1.0, 1.0)
                val ang = acos(dot)
                val sinAng = sin(ang)
                val isSel = selectedCc != null && arc.code == selectedCc
                val dimmed = selectedCc != null && !isSel
                var alpha = 0.35f + min(0.6f, arc.pct / 25f)
                if (isSel) alpha = 1f else if (dimmed) alpha *= 0.30f
                var widthDp = 1.2f + min(4f, arc.pct / 10f)
                if (isSel) widthDp += 1.2f else if (dimmed) widthDp *= 0.8f
                val path = Path()
                var pen = false
                val steps = 48
                for (i in 0..steps) {
                    val t = i.toDouble() / steps
                    val lonLat: Pair<Double, Double> = if (sinAng < 1e-6) {
                        (homeLonLat.first + (arc.lon - homeLonLat.first) * t) to
                            (homeLonLat.second + (arc.lat - homeLonLat.second) * t)
                    } else {
                        val k1 = sin((1.0 - t) * ang) / sinAng
                        val k2 = sin(t * ang) / sinAng
                        val px = k1 * aVec[0] + k2 * bVec[0]
                        val py = k1 * aVec[1] + k2 * bVec[1]
                        val pz = k1 * aVec[2] + k2 * bVec[2]
                        Math.toDegrees(atan2(py, px)) to Math.toDegrees(asin(pz.coerceIn(-1.0, 1.0)))
                    }
                    val base = project(lonLat.first.toFloat(), lonLat.second.toFloat())
                    if (base[2] > 0.02f) {
                        val hgt = (1.0 + sin(PI * t) * min(0.10, ang * 0.08)).toFloat()
                        val px = cx + (base[0] - cx) * hgt
                        val py = cy + (base[1] - cy) * hgt
                        if (pen) path.lineTo(px, py) else path.moveTo(px, py)
                        pen = true
                    } else {
                        pen = false
                    }
                }
                drawPath(
                    path,
                    color = colors.viz.copy(alpha = alpha),
                    style = Stroke(width = widthDp.dp.toPx(), cap = StrokeCap.Round),
                )
            }
        }

        for (arc in arcs) {
            val pr = project(arc.lon, arc.lat)
            if (pr[2] <= 0.08f) continue
            val isSel = selectedCc != null && arc.code == selectedCc
            val r = (if (isSel) 4.5f else 3f).dp.toPx()
            drawCircle(colors.card, r + 1.8.dp.toPx(), Offset(pr[0], pr[1]))
            drawCircle(
                colors.viz.copy(alpha = if (selectedCc != null && !isSel) 0.45f else 1f),
                r,
                Offset(pr[0], pr[1]),
            )
        }

        if (homeVisible && homeProj != null) {
            val c = Offset(homeProj[0], homeProj[1])
            drawCircle(colors.green.copy(alpha = 0.16f), 10.dp.toPx(), c)
            drawCircle(colors.card, 6.dp.toPx(), c)
            drawCircle(colors.green, 4.2.dp.toPx(), c)
        }

        val jobs = mutableListOf<GlobeLabel>()
        if (homeVisible && homeProj != null) {
            jobs += GlobeLabel(homeLabel, homeProj[0], homeProj[1], 0)
        }
        val visibleArcs = arcs.map { it to project(it.lon, it.lat) }.filter { it.second[2] > 0.08f }
        if (selectedCc != null) {
            visibleArcs.firstOrNull { it.first.code == selectedCc }?.let { (arc, pr) ->
                jobs += GlobeLabel("${countryName(arc.code)} · ${fmtPct(arc.pct.toDouble())}", pr[0], pr[1], 1)
            }
        }
        visibleArcs
            .filter { it.first.pct >= 1f && it.first.code != selectedCc }
            .sortedByDescending { it.first.pct }
            .take(3)
            .forEach { (arc, pr) ->
                jobs += GlobeLabel("${countryName(arc.code)} · ${fmtPct(arc.pct.toDouble())}", pr[0], pr[1], 2)
            }

        val placed = mutableListOf<FloatArray>()
        for (job in jobs.sortedBy { it.priority }) {
            val layout = textMeasurer.measure(job.text, labelStyle)
            val padX = 6.dp.toPx()
            val padY = 3.dp.toPx()
            val pillW = layout.size.width + padX * 2f
            val pillH = layout.size.height + padY * 2f
            var left = job.x + 8.dp.toPx()
            if (left + pillW > cx + radius) left = job.x - pillW - 8.dp.toPx()
            if (left < 4f) left = 4f
            val maxTop = (h - pillH - 4f).coerceAtLeast(4f)
            val top = (job.y - layout.size.height / 2f - padY).coerceIn(4f, maxTop)
            val rect = floatArrayOf(left, top, left + pillW, top + pillH)
            val overlaps = placed.any { r -> rect[0] < r[2] && rect[2] > r[0] && rect[1] < r[3] && rect[3] > r[1] }
            if (overlaps) continue
            placed += rect
            drawRoundRect(
                color = colors.card.copy(alpha = 0.88f),
                topLeft = Offset(left, top),
                size = Size(pillW, pillH),
                cornerRadius = CornerRadius(6.dp.toPx()),
            )
            drawRoundRect(
                color = colors.line,
                topLeft = Offset(left, top),
                size = Size(pillW, pillH),
                cornerRadius = CornerRadius(6.dp.toPx()),
                style = Stroke(width = 1.dp.toPx()),
            )
            drawText(layout, topLeft = Offset(left + padX, top + padY))
        }
    }
}

