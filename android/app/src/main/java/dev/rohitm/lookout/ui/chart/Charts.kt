package dev.rohitm.lookout.ui.chart

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.drawText
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.rohitm.lookout.ui.theme.LookoutTheme
import dev.rohitm.lookout.util.Fmt
import kotlin.math.max
import kotlin.math.min

private fun smoothPath(points: List<Offset>): Path {
    val path = Path()
    if (points.isEmpty()) return path
    path.moveTo(points.first().x, points.first().y)
    if (points.size == 1) return path
    for (i in 0 until points.size - 1) {
        val p0 = points[if (i == 0) 0 else i - 1]
        val p1 = points[i]
        val p2 = points[i + 1]
        val p3 = points[if (i + 2 >= points.size) points.lastIndex else i + 2]
        val c1x = p1.x + (p2.x - p0.x) / 6f
        val c1y = p1.y + (p2.y - p0.y) / 6f
        val c2x = p2.x - (p3.x - p1.x) / 6f
        val c2y = p2.y - (p3.y - p1.y) / 6f
        path.cubicTo(c1x, c1y, c2x, c2y, p2.x, p2.y)
    }
    return path
}

@Composable
fun Sparkline(
    values: List<Float>,
    modifier: Modifier = Modifier,
    color: Color = LookoutTheme.colors.viz,
    fill: Boolean = true,
    strokeWidth: Float = 1.6f,
    description: String = "Trend chart",
) {
    val colors = LookoutTheme.colors
    Canvas(modifier.semantics { contentDescription = description }) {
        if (values.size < 2) return@Canvas
        val maxValue = max(values.maxOrNull() ?: 1f, 0.0001f)
        val pts = values.mapIndexed { i, v ->
            Offset(
                x = i.toFloat() / (values.size - 1) * size.width,
                y = size.height - (v / maxValue) * (size.height - 4f) - 2f,
            )
        }
        val path = smoothPath(pts)
        if (fill) {
            val area = Path().apply {
                addPath(path)
                lineTo(size.width, size.height)
                lineTo(0f, size.height)
                close()
            }
            drawPath(area, Brush.verticalGradient(listOf(color.copy(alpha = 0.22f), color.copy(alpha = 0.0f))))
        }
        drawPath(path, color, style = Stroke(width = strokeWidth, cap = StrokeCap.Round))
        drawCircle(color, radius = 2.2f, center = pts.last())
    }
}

@Composable
fun TrafficChart(
    down: List<Float>,
    up: List<Float> = emptyList(),
    modifier: Modifier = Modifier,
    height: Dp = 200.dp,
    xLabels: List<String> = emptyList(),
    ySuffix: String = "",
    downColor: Color = LookoutTheme.colors.viz,
    upColor: Color = LookoutTheme.colors.upload,
    selectedIndex: Int? = null,
) {
    val colors = LookoutTheme.colors
    val textMeasurer = rememberTextMeasurer()
    val labelFamily = MaterialTheme.typography.labelSmall.fontFamily
    val lastDown = down.lastOrNull()
    val lastUp = up.lastOrNull()
    val chartDescription = if (down.isEmpty() && up.isEmpty()) {
        "Traffic chart with no readings yet."
    } else {
        buildString {
            append("Traffic chart.")
            if (lastDown != null) append(" Latest download ").append(Fmt.mbps(lastDown.toDouble())).append('.')
            if (lastUp != null) append(" Latest upload ").append(Fmt.mbps(lastUp.toDouble())).append('.')
            if (xLabels.isNotEmpty()) append(" From ").append(xLabels.first()).append(" to ").append(xLabels.last()).append('.')
        }
    }
    Box(modifier.fillMaxWidth().height(height).semantics { contentDescription = chartDescription }) {
        Canvas(Modifier.fillMaxWidth().height(height)) {
            val labelWidth = 38.dp.toPx()
            val bottom = 20.dp.toPx()
            val right = size.width - labelWidth
            // Leave a row above the top tick label for the unit suffix.
            val top = if (ySuffix.isNotBlank()) 24.dp.toPx() else 8.dp.toPx()
            val chartHeight = size.height - bottom - top
            if (chartHeight <= 0 || right <= 0) return@Canvas
            val all = (down + up).filter { it.isFinite() }
            val rawMax = (all.maxOrNull() ?: 0f).toDouble()
            val maxValue = max(Fmt.niceMax(rawMax * 1.08), 0.1).toFloat()
            val labelStyle = TextStyle(color = colors.textTertiary, fontSize = 10.sp, fontFamily = labelFamily)

            // horizontal grid, four bands
            for (i in 0..3) {
                val frac = i / 3f
                val y = top + chartHeight * frac
                drawLine(colors.line.copy(alpha = 0.7f), Offset(0f, y), Offset(right, y), strokeWidth = 1f)
                val value = maxValue * (1f - frac)
                val text = if (value >= 100) value.toInt().toString() else String.format(java.util.Locale.US, "%.1f", value).trimEnd('0').trimEnd('.')
                val layout = textMeasurer.measure(text, labelStyle)
                drawText(layout, topLeft = Offset(right + 8.dp.toPx(), y - layout.size.height / 2f))
            }

            fun drawSeries(values: List<Float>, color: Color, fillArea: Boolean) {
                if (values.size < 2) return
                val pts = values.mapIndexed { i, v ->
                    Offset(
                        x = i.toFloat() / (values.size - 1) * right,
                        y = top + (1f - (v / maxValue).coerceIn(0f, 1f)) * chartHeight,
                    )
                }
                val path = smoothPath(pts)
                if (fillArea) {
                    val area = Path().apply {
                        addPath(path)
                        lineTo(right, top + chartHeight)
                        lineTo(0f, top + chartHeight)
                        close()
                    }
                    drawPath(area, Brush.verticalGradient(listOf(color.copy(alpha = 0.20f), color.copy(alpha = 0.01f)), startY = top, endY = top + chartHeight))
                }
                drawPath(path, color, style = Stroke(width = 2f, cap = StrokeCap.Round))
                drawCircle(color, radius = 2.6f, center = pts.last())
            }

            drawSeries(up, upColor, fillArea = false)
            drawSeries(down, downColor, fillArea = true)

            if (selectedIndex != null && down.isNotEmpty()) {
                val i = selectedIndex.coerceIn(0, down.lastIndex)
                val x = if (down.size == 1) 0f else i.toFloat() / (down.size - 1) * right
                drawLine(colors.lineStrong, Offset(x, top), Offset(x, top + chartHeight), strokeWidth = 1f)
                val v = down.getOrNull(i) ?: 0f
                val y = top + (1f - (v / maxValue).coerceIn(0f, 1f)) * chartHeight
                drawCircle(colors.card, radius = 4.5f, center = Offset(x, y))
                drawCircle(downColor, radius = 3.2f, center = Offset(x, y))
            }

            if (xLabels.isNotEmpty()) {
                val n = xLabels.size
                xLabels.forEachIndexed { i, label ->
                    val x = if (n == 1) 0f else i.toFloat() / (n - 1) * (right - 24.dp.toPx()) + if (i == n - 1) 24.dp.toPx() else 0f
                    val layout = textMeasurer.measure(label, labelStyle.copy(fontSize = 10.sp))
                    val tx = when (i) {
                        0 -> 0f
                        n - 1 -> right - layout.size.width
                        else -> x - layout.size.width / 2f
                    }
                    drawText(layout, topLeft = Offset(tx.coerceIn(0f, right - layout.size.width), size.height - layout.size.height - 1.dp.toPx()))
                }
            }
            if (ySuffix.isNotBlank()) {
                val layout = textMeasurer.measure(ySuffix, labelStyle)
                drawText(layout, topLeft = Offset(right + 8.dp.toPx(), 1.dp.toPx()))
            }
        }
    }
}

@Composable
fun MiniBars(
    values: List<Float>,
    modifier: Modifier = Modifier,
    color: Color = LookoutTheme.colors.viz,
    selected: Int? = null,
    description: String = "Bar chart",
) {
    Canvas(modifier.semantics { contentDescription = description }) {
        if (values.isEmpty()) return@Canvas
        val maxValue = max(values.maxOrNull() ?: 1f, 0.0001f)
        val gap = 2.dp.toPx()
        val barWidth = max(1f, (size.width - gap * (values.size - 1)) / values.size)
        values.forEachIndexed { i, v ->
            val h = max(1f, (v / maxValue) * size.height)
            val c = if (selected != null && selected == i) color else color.copy(alpha = 0.45f)
            drawRoundRect(
                color = c,
                topLeft = Offset(i * (barWidth + gap), size.height - h),
                size = Size(barWidth, h),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(2.dp.toPx()),
            )
        }
    }
}

fun maxOfCharts(a: List<Double>, b: List<Double>): Double = max(a.maxOrNull() ?: 0.0, b.maxOrNull() ?: 0.0)
