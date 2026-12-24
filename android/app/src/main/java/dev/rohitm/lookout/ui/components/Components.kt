package dev.rohitm.lookout.ui.components

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Inbox
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rohitm.lookout.ui.theme.LookoutTheme

@Composable
fun Panel(
    modifier: Modifier = Modifier,
    padding: PaddingValues = PaddingValues(16.dp),
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = LookoutTheme.colors
    val shape = RoundedCornerShape(12.dp)
    val base = modifier
        .clip(shape)
        .background(colors.card)
        .border(1.dp, colors.line, shape)
        .then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier)
    Column(modifier = base.padding(padding), content = content)
}

typealias RowScopeActions = @Composable androidx.compose.foundation.layout.RowScope.() -> Unit

@Composable
fun PageHeader(
    title: String,
    subtitle: String? = null,
    modifier: Modifier = Modifier,
    actions: RowScopeActions = {},
) {
    val colors = LookoutTheme.colors
    Row(modifier = modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.headlineLarge, color = colors.text)
            if (!subtitle.isNullOrBlank()) {
                Text(
                    subtitle,
                    style = MaterialTheme.typography.bodyMedium,
                    color = colors.textSecondary,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
            actions()
        }
    }
}

@Composable
fun SectionHeader(
    title: String,
    note: String? = null,
    modifier: Modifier = Modifier,
    action: (@Composable () -> Unit)? = null,
) {
    val colors = LookoutTheme.colors
    Row(modifier = modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, style = MaterialTheme.typography.titleMedium, color = colors.text)
        if (!note.isNullOrBlank()) {
            Spacer(Modifier.width(8.dp))
            Text(note, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.weight(1f))
        action?.invoke()
    }
}

@Composable
fun KeyValueRow(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    valueColor: Color? = null,
    mono: Boolean = false,
    trailing: (@Composable () -> Unit)? = null,
) {
    val colors = LookoutTheme.colors
    Row(
        modifier = modifier.fillMaxWidth().padding(vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, modifier = Modifier.weight(1f))
        if (trailing != null) trailing()
        Text(
            value,
            style = MaterialTheme.typography.bodyMedium,
            color = valueColor ?: colors.text,
            fontWeight = FontWeight.Medium,
            maxLines = 2,
            textAlign = TextAlign.End,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun InsetDivider(modifier: Modifier = Modifier) {
    Box(modifier.fillMaxWidth().height(1.dp).background(LookoutTheme.colors.line))
}

enum class Tone { Neutral, Blue, Green, Red, Yellow }

@Composable
fun Tag(text: String, tone: Tone = Tone.Neutral, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val fg = when (tone) {
        Tone.Neutral -> colors.textSecondary
        Tone.Blue -> colors.blue
        Tone.Green -> colors.greenText
        Tone.Red -> colors.redText
        Tone.Yellow -> colors.yellowText
    }
    val bg = when (tone) {
        Tone.Neutral -> colors.soft
        Tone.Blue -> colors.blueSoft
        Tone.Green -> colors.green.copy(alpha = 0.14f)
        Tone.Red -> colors.red.copy(alpha = 0.14f)
        Tone.Yellow -> colors.yellow.copy(alpha = 0.14f)
    }
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(6.dp))
            .background(bg)
            .padding(horizontal = 6.dp, vertical = 2.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, style = MaterialTheme.typography.labelSmall, color = fg, maxLines = 1)
    }
}

@Composable
fun StatusDot(color: Color, size: Dp = 7.dp) {
    Box(Modifier.size(size).clip(RoundedCornerShape(50)).background(color))
}

@Composable
fun PrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    icon: ImageVector? = null,
) {
    val colors = LookoutTheme.colors
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 48.dp),
        color = if (enabled) colors.primaryFill else colors.soft,
        contentColor = if (enabled) colors.onPrimaryFill else colors.textTertiary,
        shape = RoundedCornerShape(8.dp),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (icon != null) Icon(icon, null, modifier = Modifier.size(16.dp))
            Text(text, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.Medium)
        }
    }
}

@Composable
fun OutlineButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
    enabled: Boolean = true,
    danger: Boolean = false,
) {
    val colors = LookoutTheme.colors
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.heightIn(min = 48.dp),
        color = Color.Transparent,
        contentColor = if (danger) colors.redText else colors.text,
        shape = RoundedCornerShape(8.dp),
        border = androidx.compose.foundation.BorderStroke(1.dp, colors.lineStrong),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (icon != null) Icon(icon, null, modifier = Modifier.size(15.dp))
            Text(text, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
fun IconAction(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    tint: Color = LookoutTheme.colors.textSecondary,
    enabled: Boolean = true,
) {
    IconButton(onClick = onClick, enabled = enabled, modifier = Modifier.size(48.dp)) {
        Icon(icon, contentDescription, tint = tint, modifier = Modifier.size(20.dp))
    }
}

@Composable
fun RefreshAction(refreshing: Boolean, onClick: () -> Unit) {
    val colors = LookoutTheme.colors
    IconButton(
        onClick = onClick,
        enabled = !refreshing,
        modifier = Modifier.size(48.dp),
    ) {
        if (refreshing) {
            CircularProgressIndicator(
                modifier = Modifier.size(17.dp).semantics { contentDescription = "Refreshing" },
                strokeWidth = 1.8.dp,
                color = colors.textSecondary,
            )
        } else {
            Icon(Icons.Outlined.Refresh, "Refresh", tint = colors.textSecondary, modifier = Modifier.size(20.dp))
        }
    }
}

@Composable
fun SegmentedChips(
    options: List<Pair<String, String>>,
    selected: String,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
    scrollable: Boolean = false,
) {
    val colors = LookoutTheme.colors
    val row = @Composable {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            options.forEach { (key, label) ->
                val on = key == selected
                Box(
                    modifier = Modifier
                        .height(48.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(if (on) colors.soft else Color.Transparent)
                        .border(1.dp, if (on) colors.lineStrong else Color.Transparent, RoundedCornerShape(8.dp))
                        .selectable(selected = on, role = Role.Tab) { onSelect(key) }
                        .padding(horizontal = 12.dp),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        label,
                        style = MaterialTheme.typography.labelLarge,
                        color = if (on) colors.text else colors.textSecondary,
                        fontWeight = if (on) FontWeight.Medium else FontWeight.Normal,
                    )
                }
            }
        }
    }
    if (scrollable) {
        Row(modifier = modifier.horizontalScroll(rememberScrollState())) { row() }
    } else {
        Box(modifier) { row() }
    }
}

@Composable
fun StatBlock(
    label: String,
    value: String,
    unit: String? = null,
    caption: String? = null,
    valueColor: Color? = null,
    modifier: Modifier = Modifier,
) {
    val colors = LookoutTheme.colors
    Column(modifier) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = colors.textSecondary)
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                value,
                style = MaterialTheme.typography.headlineMedium,
                color = valueColor ?: colors.text,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false),
            )
            if (!unit.isNullOrBlank()) {
                Text(unit, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, modifier = Modifier.padding(start = 4.dp, bottom = 3.dp))
            }
        }
        if (!caption.isNullOrBlank()) {
            Text(caption, style = MaterialTheme.typography.bodySmall, color = colors.textTertiary, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
fun EmptyState(
    title: String,
    body: String,
    modifier: Modifier = Modifier,
    icon: ImageVector = Icons.Outlined.Inbox,
    actionText: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val colors = LookoutTheme.colors
    Box(
        modifier = modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 40.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            modifier = Modifier.widthIn(max = 460.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Box(Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(colors.soft), contentAlignment = Alignment.Center) {
                Icon(icon, null, tint = colors.textSecondary, modifier = Modifier.size(22.dp))
            }
            Spacer(Modifier.height(14.dp))
            Text(title, style = MaterialTheme.typography.titleMedium, color = colors.text, textAlign = TextAlign.Center)
            Spacer(Modifier.height(5.dp))
            Text(body, style = MaterialTheme.typography.bodyMedium, color = colors.textSecondary, textAlign = TextAlign.Center)
            if (actionText != null && onAction != null) {
                Spacer(Modifier.height(16.dp))
                PrimaryButton(actionText, onAction)
            }
        }
    }
}

@Composable
fun ErrorNotice(message: String, onRetry: (() -> Unit)? = null, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    Row(
        modifier = modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(colors.red.copy(alpha = 0.09f))
            .border(1.dp, colors.red.copy(alpha = 0.28f), RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Icons.Outlined.ErrorOutline, null, tint = colors.redText, modifier = Modifier.size(18.dp))
        Text(message, style = MaterialTheme.typography.bodySmall, color = colors.redText, modifier = Modifier.weight(1f).padding(horizontal = 8.dp))
        if (onRetry != null) {
            TextButton(onClick = onRetry) { Text("Retry", color = colors.redText, style = MaterialTheme.typography.labelMedium) }
        }
    }
}

@Composable
fun LoadingBlock(modifier: Modifier = Modifier, height: Dp = 120.dp) {
    val colors = LookoutTheme.colors
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(12.dp))
            .background(colors.card)
            .border(1.dp, colors.line, RoundedCornerShape(12.dp))
            .semantics { contentDescription = "Loading" },
        contentAlignment = Alignment.Center,
    ) {
        CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp, color = colors.blue)
    }
}

@Composable
fun SkeletonPanel(height: Dp = 160.dp, modifier: Modifier = Modifier) {
    val colors = LookoutTheme.colors
    val transition = rememberInfiniteTransition(label = "skeleton")
    val alpha by transition.animateFloat(
        initialValue = 0.35f,
        targetValue = 0.75f,
        animationSpec = infiniteRepeatable(
            animation = tween(900),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "skeleton-alpha",
    )
    Panel(modifier = modifier, padding = PaddingValues(16.dp)) {
        Box(Modifier.fillMaxWidth(0.32f).height(12.dp).clip(RoundedCornerShape(4.dp)).background(colors.soft.copy(alpha = alpha)))
        Spacer(Modifier.height(12.dp))
        Box(Modifier.fillMaxWidth(0.68f).height(26.dp).clip(RoundedCornerShape(5.dp)).background(colors.soft.copy(alpha = alpha)))
        Spacer(Modifier.height(8.dp))
        Box(Modifier.fillMaxWidth(0.52f).height(12.dp).clip(RoundedCornerShape(4.dp)).background(colors.soft.copy(alpha = alpha * 0.8f)))
        Spacer(Modifier.height(height * 0.16f))
        Box(Modifier.fillMaxWidth().height(height * 0.2f).clip(RoundedCornerShape(6.dp)).background(colors.soft.copy(alpha = alpha * 0.55f)))
    }
}

@Composable
fun UsageBar(fraction: Float, modifier: Modifier = Modifier, color: Color = LookoutTheme.colors.blue, height: Dp = 6.dp) {
    val colors = LookoutTheme.colors
    val value = fraction.coerceIn(0f, 1f)
    Box(
        modifier
            .fillMaxWidth()
            .height(height)
            .clip(RoundedCornerShape(50))
            .background(colors.soft)
            .semantics { progressBarRangeInfo = ProgressBarRangeInfo(value, 0f..1f) },
    ) {
        Box(Modifier.fillMaxWidth(value).height(height).clip(RoundedCornerShape(50)).background(color))
    }
}

@Composable
fun MonoText(text: String, color: Color = LookoutTheme.colors.textSecondary, size: Int = 12) {
    Text(
        text,
        style = MaterialTheme.typography.bodySmall.copy(
            fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
            fontSize = size.sp,
        ),
        color = color,
    )
}
