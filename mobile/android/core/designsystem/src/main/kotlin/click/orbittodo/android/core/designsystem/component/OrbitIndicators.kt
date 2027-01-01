package click.orbittodo.android.core.designsystem.component

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme

private val HairlineWidth = 1.dp
private val PillIconSize = 14.dp
private val PriorityDotSize = 8.dp
private val DefaultDotSize = 10.dp
private val DefaultProgressHeight = 6.dp
private const val PILL_FILL_ALPHA = 0.14f
private const val PILL_BORDER_ALPHA = 0.35f
private const val SOLID_PILL_BORDER_ALPHA = 0.7f
private const val MIN_PROGRESS = 0f
private const val MAX_PROGRESS = 1f

@Composable
fun OrbitStatusPill(
    text: String,
    color: Color,
    modifier: Modifier = Modifier,
    icon: ImageVector? = null,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current

    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(OrbitRadius.pill),
        color = if (solidSurface) v2Colors.surfaceSolid else color.copy(alpha = PILL_FILL_ALPHA),
        border =
            BorderStroke(
                width = HairlineWidth,
                color = color.copy(alpha = if (solidSurface) SOLID_PILL_BORDER_ALPHA else PILL_BORDER_ALPHA),
            ),
    ) {
        Row(
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.sm,
                    vertical = OrbitSpacing.xs,
                ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            if (icon != null) {
                Icon(
                    imageVector = icon,
                    contentDescription = null,
                    tint = color,
                    modifier = Modifier.size(PillIconSize),
                )
            }
            Text(
                text = text,
                style = MaterialTheme.typography.labelMedium,
                color = color,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
fun OrbitPriorityIndicator(
    text: String,
    color: Color,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier,
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
    ) {
        OrbitColorDot(
            color = color,
            size = PriorityDotSize,
        )
        Text(
            text = text,
            style = MaterialTheme.typography.labelMedium,
            color = OrbitTheme.v2Colors.ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun OrbitColorDot(
    color: Color,
    modifier: Modifier = Modifier,
    size: Dp = DefaultDotSize,
) {
    Box(
        modifier =
            modifier
                .size(size)
                .clip(CircleShape)
                .background(color),
    )
}

@Composable
fun OrbitProgressBar(
    progress: Float,
    contentDescription: String,
    modifier: Modifier = Modifier,
    trackHeight: Dp = DefaultProgressHeight,
) {
    val v2Colors = OrbitTheme.v2Colors
    val clampedProgress = progress.takeIf { !it.isNaN() }?.coerceIn(MIN_PROGRESS, MAX_PROGRESS) ?: MIN_PROGRESS
    val pillShape = RoundedCornerShape(OrbitRadius.pill)

    Box(
        modifier =
            modifier
                .fillMaxWidth()
                .height(trackHeight)
                .clip(pillShape)
                .background(v2Colors.border)
                .semantics(mergeDescendants = true) {
                    this.contentDescription = contentDescription
                    this.progressBarRangeInfo =
                        ProgressBarRangeInfo(
                            current = clampedProgress,
                            range = MIN_PROGRESS..MAX_PROGRESS,
                        )
                },
    ) {
        if (clampedProgress > MIN_PROGRESS) {
            Box(
                modifier =
                    Modifier
                        .fillMaxHeight()
                        .fillMaxWidth(fraction = clampedProgress)
                        .clip(pillShape)
                        .background(
                            brush =
                                Brush.horizontalGradient(
                                    colors = listOf(v2Colors.progressStart, v2Colors.progressEnd),
                                ),
                        ),
            )
        }
    }
}
