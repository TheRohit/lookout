package dev.rohitm.lookout.feature.insights

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.data.DashboardState
import dev.rohitm.lookout.data.LookoutRepository
import dev.rohitm.lookout.ui.LocalWindowClass
import dev.rohitm.lookout.ui.WindowClass
import dev.rohitm.lookout.ui.components.PageHeader
import dev.rohitm.lookout.ui.components.RefreshAction
import dev.rohitm.lookout.ui.theme.LookoutTheme

private val InsightTabs = listOf(
    "overview" to "Overview",
    "usage" to "Usage",
    "events" to "Events",
)

@Composable
fun InsightsScreen(repository: LookoutRepository, dashboard: DashboardState) {
    var tab by rememberSaveable { mutableStateOf("overview") }
    var usageDate by rememberSaveable { mutableStateOf("") }
    var refreshTick by remember { mutableIntStateOf(0) }
    var overviewLoading by remember { mutableStateOf(false) }
    var usageLoading by remember { mutableStateOf(false) }
    val wide = LocalWindowClass.current == WindowClass.Expanded
    val eventsLoading = dashboard.loading && dashboard.state == null
    val refreshing = when (tab) {
        "usage" -> usageLoading
        "events" -> eventsLoading
        else -> overviewLoading
    }
    val subtitle = when (tab) {
        "usage" -> "Daily usage"
        "events" -> "Newest first"
        else -> "Reliability and usage"
    }

    Column(Modifier.fillMaxSize()) {
        Column(Modifier.padding(start = 16.dp, top = 18.dp, end = 16.dp)) {
            PageHeader(
                title = "Insights",
                subtitle = subtitle,
                actions = {
                    RefreshAction(refreshing = refreshing, onClick = { refreshTick++ })
                },
            )
            Spacer(Modifier.height(16.dp))
            InsightsTabs(selected = tab, onSelect = { tab = it })
        }
        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.TopCenter) {
            Box(Modifier.fillMaxHeight().widthIn(max = 1200.dp).fillMaxWidth()) {
                when (tab) {
                    "usage" -> UsageTab(
                        repository = repository,
                        dashboard = dashboard,
                        selectedDate = usageDate,
                        onDateChange = { usageDate = it },
                        refreshTick = refreshTick,
                        onLoadingChange = { usageLoading = it },
                        wide = wide,
                    )
                    "events" -> EventsTab(
                        repository = repository,
                        dashboard = dashboard,
                        wide = wide,
                    )
                    else -> OverviewTab(
                        repository = repository,
                        refreshTick = refreshTick,
                        onLoadingChange = { overviewLoading = it },
                        wide = wide,
                    )
                }
            }
        }
    }
}

@Composable
private fun InsightsTabs(selected: String, onSelect: (String) -> Unit) {
    val colors = LookoutTheme.colors
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(48.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(colors.soft)
            .border(1.dp, colors.line, RoundedCornerShape(12.dp))
            .selectableGroup()
            .padding(4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        InsightTabs.forEach { (key, label) ->
            val on = key == selected
            Box(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (on) colors.card else Color.Transparent)
                    .border(
                        1.dp,
                        if (on) colors.lineStrong else Color.Transparent,
                        RoundedCornerShape(8.dp),
                    )
                    .selectable(selected = on, role = Role.Tab) { onSelect(key) },
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    label,
                    style = MaterialTheme.typography.labelLarge,
                    color = if (on) colors.text else colors.textSecondary,
                    fontWeight = if (on) FontWeight.Medium else FontWeight.Normal,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}