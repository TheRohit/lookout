package dev.rohitm.lookout.feature.insights

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Devices
import androidx.compose.material.icons.outlined.Router
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.ClientDevice
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.data.NetworkEvent
import dev.rohitm.lookout.data.allDevices
import dev.rohitm.lookout.data.networkEvents
import dev.rohitm.lookout.ui.brand.DeviceAvatar
import dev.rohitm.lookout.ui.components.EmptyState
import dev.rohitm.lookout.ui.components.ErrorNotice
import dev.rohitm.lookout.ui.components.InsetDivider
import dev.rohitm.lookout.ui.components.LoadingBlock
import dev.rohitm.lookout.ui.components.Panel
import dev.rohitm.lookout.ui.components.SectionHeader
import dev.rohitm.lookout.ui.components.SegmentedChips
import dev.rohitm.lookout.ui.components.StatusDot
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private class EventResolver(
    private val devicesByMac: Map<String, ClientDevice>,
    private val nodeNamesByMac: Map<String, String>,
    private val routerName: String,
) {
    private val macPattern = Regex("""\b(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}\b""")

    fun device(mac: String): ClientDevice? = devicesByMac[mac.lowercase(Locale.US)]

    fun knownName(mac: String): String? {
        val key = mac.lowercase(Locale.US)
        devicesByMac[key]?.host?.takeIf { it.isNotBlank() }?.let { return it }
        return nodeNamesByMac[key]
    }

    fun whoName(mac: String): String {
        if (mac.equals("router", ignoreCase = true)) return routerName
        knownName(mac)?.let { return it }
        return if (mac.contains(':')) shortDeviceLabel(mac) else mac
    }

    fun resolvedText(text: String): String = macPattern.replace(text) { match ->
        knownName(match.value) ?: match.value
    }
}

private fun eventMatchesFilter(event: NetworkEvent, filter: String): Boolean {
    val level = event.level.lowercase(Locale.US)
    return when (filter) {
        "crash" -> level == "crash"
        "warn" -> level == "warn" || level == "warning"
        "router" -> event.mac.equals("router", ignoreCase = true) && level != "crash"
        "conn" -> level in setOf("join", "leave", "ip", "roam")
        else -> true
    }
}

private fun eventLevelLabel(level: String): String = when (level.lowercase(Locale.US)) {
    "crash" -> "Crash"
    "warn", "warning" -> "Warning"
    "join" -> "Joined"
    "leave" -> "Left"
    "reboot", "restart" -> "Restarted"
    else -> level
}

private fun eventDayKey(ts: Long): String =
    SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date(ts * 1000))

private fun eventDayLabel(dayKey: String): String {
    val today = Fmt.today()
    if (dayKey == today || dayKey == yesterdayDateKey(today)) return dateKeyLabel(dayKey)
    return runCatching {
        val parsed = SimpleDateFormat("yyyy-MM-dd", Locale.US).parse(dayKey) ?: return dayKey
        SimpleDateFormat("EEE, d MMM yyyy", Locale.getDefault()).format(parsed)
    }.getOrDefault(dayKey)
}

@Composable
internal fun EventsTab(
    repository: LookoutRepository,
    dashboard: DashboardState,
    wide: Boolean,
) {
    val scope = rememberCoroutineScope()
    var filter by rememberSaveable { mutableStateOf("all") }
    var query by rememberSaveable { mutableStateOf("") }
    val state = dashboard.state

    if (state == null) {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            if (dashboard.error != null && !dashboard.loading) {
                item {
                    ErrorNotice(dashboard.error, onRetry = { scope.launch { repository.refresh() } })
                }
            } else {
                item { LoadingBlock(height = 260.dp) }
            }
        }
        return
    }

    val resolver = remember(state) {
        EventResolver(
            devicesByMac = state.allDevices().associateBy { it.mac.lowercase(Locale.US) },
            nodeNamesByMac = state.nodes
                .mapNotNull { node -> node.mac?.lowercase(Locale.US)?.let { it to node.name } }
                .toMap(),
            routerName = state.router?.model?.takeIf { it.isNotBlank() } ?: "Router",
        )
    }
    val allEvents = remember(state) {
        state.networkEvents().sortedByDescending { it.ts }.take(200)
    }
    val counts = remember(allEvents) {
        listOf("all", "crash", "warn", "router", "conn").associateWith { key ->
            allEvents.count { eventMatchesFilter(it, key) }
        }
    }
    val filterOptions = remember(counts) {
        listOf(
            "all" to "All ${formatCount(counts["all"]?.toLong() ?: 0L)}",
            "crash" to "Crashes ${formatCount(counts["crash"]?.toLong() ?: 0L)}",
            "warn" to "Warnings ${formatCount(counts["warn"]?.toLong() ?: 0L)}",
            "router" to "Router ${formatCount(counts["router"]?.toLong() ?: 0L)}",
            "conn" to "Joins and leaves ${formatCount(counts["conn"]?.toLong() ?: 0L)}",
        )
    }
    val filtered = remember(allEvents, resolver, filter, query) {
        val needle = query.trim().lowercase(Locale.US)
        allEvents.filter { event ->
            if (!eventMatchesFilter(event, filter)) {
                false
            } else if (needle.isBlank()) {
                true
            } else {
                val haystack = buildString {
                    append(resolver.whoName(event.mac))
                    append(' ')
                    append(resolver.resolvedText(event.text))
                    append(' ')
                    append(event.mac)
                    append(' ')
                    append(eventLevelLabel(event.level))
                    append(' ')
                    append(event.level)
                }.lowercase(Locale.US)
                haystack.contains(needle)
            }
        }
    }
    val groups = remember(filtered) { filtered.groupBy { eventDayKey(it.ts) }.toList() }
    val clearFilters: () -> Unit = {
        query = ""
        filter = "all"
    }
    val emptyTitle = if (allEvents.isEmpty()) "No events yet" else "No matching events"
    val emptyBody = when {
        allEvents.isEmpty() -> "Events appear as devices join, leave, or have trouble."
        query.isNotBlank() -> "Nothing matches \"${query.trim()}\". Try a different search."
        else -> {
            val noun = when (filter) {
                "crash" -> "crashes"
                "warn" -> "warnings"
                "router" -> "router events"
                "conn" -> "joins or leaves"
                else -> "matching events"
            }
            "No $noun in the log."
        }
    }
    val clearActionText = if (allEvents.isNotEmpty() && (query.isNotBlank() || filter != "all")) {
        "Clear search"
    } else {
        null
    }

    if (wide) {
        Row(
            modifier = Modifier
                .fillMaxSize()
                .padding(start = 16.dp, top = 14.dp, end = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            EventsControlsPanel(
                options = filterOptions,
                filter = filter,
                onFilter = { filter = it },
                query = query,
                onQuery = { query = it },
                shown = filtered.size,
                total = allEvents.size,
                modifier = Modifier.width(280.dp),
            )
            LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(bottom = 28.dp),
            ) {
                eventItems(groups, resolver, emptyTitle, emptyBody, clearActionText, clearFilters)
            }
        }
    } else {
        LazyColumn(
            modifier = Modifier.fillMaxSize(),
            contentPadding = PaddingValues(start = 16.dp, top = 14.dp, end = 16.dp, bottom = 28.dp),
        ) {
            item {
                EventsControlsPanel(
                    options = filterOptions,
                    filter = filter,
                    onFilter = { filter = it },
                    query = query,
                    onQuery = { query = it },
                    shown = filtered.size,
                    total = allEvents.size,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            item { Spacer(Modifier.height(4.dp)) }
            eventItems(groups, resolver, emptyTitle, emptyBody, clearActionText, clearFilters)
        }
    }
}

private fun LazyListScope.eventItems(
    groups: List<Pair<String, List<NetworkEvent>>>,
    resolver: EventResolver,
    emptyTitle: String,
    emptyBody: String,
    clearActionText: String?,
    onClear: () -> Unit,
) {
    if (groups.isEmpty()) {
        item {
            Panel(Modifier.fillMaxWidth()) {
                EmptyState(
                    title = emptyTitle,
                    body = emptyBody,
                    actionText = clearActionText,
                    onAction = if (clearActionText != null) onClear else null,
                )
            }
        }
        return
    }
    groups.forEach { (dayKey, dayEvents) ->
        item(key = "day-$dayKey") {
            DayHeader(dayKey, dayEvents.size)
        }
        itemsIndexed(
            items = dayEvents,
            key = { index, event -> "$index-${event.ts}-${event.mac}-${event.level}-${event.text.hashCode()}" },
        ) { _, event ->
            EventRow(event, resolver)
        }
    }
}

@Composable
private fun EventsControlsPanel(
    options: List<Pair<String, String>>,
    filter: String,
    onFilter: (String) -> Unit,
    query: String,
    onQuery: (String) -> Unit,
    shown: Int,
    total: Int,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Panel(modifier) {
        SectionHeader(
            title = "Events",
            note = if (shown == total) "newest first" else "${formatCount(shown.toLong())} of ${formatCount(total.toLong())}",
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = query,
            onValueChange = onQuery,
            modifier = Modifier.fillMaxWidth(),
            singleLine = true,
            placeholder = { Text("Search events", color = colors.textTertiary) },
            leadingIcon = {
                Icon(
                    Icons.Outlined.Search,
                    contentDescription = null,
                    tint = colors.textTertiary,
                    modifier = Modifier.size(18.dp),
                )
            },
            trailingIcon = {
                if (query.isNotEmpty()) {
                    IconButton(onClick = { onQuery("") }) {
                        Icon(
                            Icons.Outlined.Close,
                            contentDescription = "Clear search",
                            tint = colors.textTertiary,
                            modifier = Modifier.size(18.dp),
                        )
                    }
                }
            },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            shape = RoundedCornerShape(8.dp),
            colors = searchFieldColors(),
            textStyle = MaterialTheme.typography.bodyLarge,
        )
        Spacer(Modifier.height(12.dp))
        SegmentedChips(
            options = options,
            selected = filter,
            onSelect = onFilter,
            modifier = Modifier.fillMaxWidth(),
            scrollable = true,
        )
    }
}

@Composable
private fun searchFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = LookoutTheme.colors.blue,
    unfocusedBorderColor = LookoutTheme.colors.lineStrong,
    focusedContainerColor = LookoutTheme.colors.soft.copy(alpha = 0.45f),
    unfocusedContainerColor = LookoutTheme.colors.soft.copy(alpha = 0.45f),
    cursorColor = LookoutTheme.colors.blue,
    focusedTextColor = LookoutTheme.colors.text,
    unfocusedTextColor = LookoutTheme.colors.text,
    focusedLabelColor = LookoutTheme.colors.blue,
    unfocusedLabelColor = LookoutTheme.colors.textSecondary,
)

@Composable
private fun DayHeader(dayKey: String, count: Int) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier.fillMaxWidth().padding(top = 18.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            eventDayLabel(dayKey),
            style = MaterialTheme.typography.titleSmall,
            color = colors.textSecondary,
            maxLines = 1,
        )
        Spacer(Modifier.width(8.dp))
        Text(
            if (count == 1) "1 event" else "${formatCount(count.toLong())} events",
            style = MaterialTheme.typography.bodySmall,
            color = colors.textTertiary,
            maxLines = 1,
        )
        Spacer(Modifier.width(12.dp))
        Box(Modifier.weight(1f).height(1.dp).background(colors.line))
    }
}

@Composable
private fun EventRow(event: NetworkEvent, resolver: EventResolver) {
    val colors = LookoutTheme.colors
    val level = event.level.lowercase(Locale.US)
    val markerColor = when (level) {
        "crash" -> colors.redText
        "warn", "warning" -> colors.yellow
        else -> colors.textTertiary
    }
    val prefix = when (level) {
        "crash" -> "Crash" to colors.redText
        "warn", "warning" -> "Warning" to colors.yellowText
        else -> null
    }
    val text = resolver.resolvedText(event.text)
    val annotated = buildAnnotatedString {
        if (prefix != null) {
            withStyle(SpanStyle(color = prefix.second, fontWeight = FontWeight.SemiBold)) {
                append(prefix.first)
                append(' ')
            }
        }
        append(text)
    }
    Column(Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp),
            verticalAlignment = Alignment.Top,
        ) {
            Box(
                modifier = Modifier.width(20.dp).padding(top = 8.dp),
                contentAlignment = Alignment.Center,
            ) {
                StatusDot(markerColor, 8.dp)
            }
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    EventAvatar(event.mac, resolver)
                    Spacer(Modifier.width(8.dp))
                    Text(
                        resolver.whoName(event.mac),
                        style = MaterialTheme.typography.titleSmall,
                        color = colors.text,
                        modifier = Modifier.weight(1f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Spacer(Modifier.width(8.dp))
                    Text(
                        Fmt.time(event.ts),
                        style = MaterialTheme.typography.bodySmall,
                        color = colors.textTertiary,
                        maxLines = 1,
                    )
                }
                Spacer(Modifier.height(5.dp))
                Text(
                    text = annotated,
                    style = MaterialTheme.typography.bodyMedium,
                    color = if (level == "warn" || level == "warning" || level == "crash") colors.text else colors.textSecondary,
                    modifier = Modifier.padding(start = 38.dp),
                )
            }
        }
        InsetDivider(Modifier.padding(start = 20.dp))
    }
}

@Composable
private fun EventAvatar(mac: String, resolver: EventResolver) {
    val colors = LookoutTheme.colors
    val device = resolver.device(mac)?.takeIf { !it.host.isNullOrBlank() }
    if (device != null) {
        DeviceAvatar(device, 30.dp)
        return
    }
    Box(
        modifier = Modifier
            .size(30.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(colors.soft),
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            if (mac.equals("router", ignoreCase = true)) Icons.Outlined.Router else Icons.Outlined.Devices,
            contentDescription = null,
            tint = colors.textSecondary,
            modifier = Modifier.size(17.dp),
        )
    }
}