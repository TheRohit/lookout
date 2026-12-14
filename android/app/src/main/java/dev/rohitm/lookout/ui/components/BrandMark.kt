package dev.rohitm.lookout.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import dev.rohitm.lookout.ui.theme.LookoutTheme

@Composable
fun LookoutMark(modifier: Modifier = Modifier, size: Dp = 26.dp, tint: Color = LookoutTheme.colors.blue) {
    val colors = LookoutTheme.colors
    Canvas(modifier.size(size)) {
        val r = this.size.minDimension / 2f
        val c = Offset(this.size.width / 2f, this.size.height / 2f)
        drawCircle(tint.copy(alpha = 0.32f), radius = r * 0.92f, center = c, style = Stroke(width = r * 0.09f))
        drawCircle(tint.copy(alpha = 0.62f), radius = r * 0.58f, center = c, style = Stroke(width = r * 0.10f))
        drawCircle(colors.text, radius = r * 0.14f, center = c)
        drawLine(
            tint,
            start = c,
            end = Offset(this.size.width * 0.83f, this.size.height * 0.20f),
            strokeWidth = r * 0.10f,
            cap = StrokeCap.Round,
        )
    }
}

@Composable
fun LookoutWordmark(modifier: Modifier = Modifier, size: Dp = 24.dp, showName: Boolean = true) {
    val colors = LookoutTheme.colors
    Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        LookoutMark(size = size)
        if (showName) {
            Text(
                "lookout",
                style = MaterialTheme.typography.titleLarge.copy(fontWeight = FontWeight.SemiBold),
                color = colors.text,
            )
        }
    }
}