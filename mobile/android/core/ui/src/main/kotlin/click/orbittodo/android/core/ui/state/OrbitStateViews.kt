package click.orbittodo.android.core.ui.state

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.ui.R

private const val DEFAULT_LIST_SKELETON_ROWS = 3
private const val CALENDAR_SKELETON_COLUMNS = 7
private const val CALENDAR_SKELETON_ROWS = 4
private const val SKELETON_TITLE_WIDE_FRACTION = 0.78f
private const val SKELETON_TITLE_COMPACT_FRACTION = 0.62f
private const val SKELETON_SOLID_ALPHA = 0.22f
private const val ERROR_BANNER_GLASS_TINT_ALPHA = 0.14f
private const val ERROR_BANNER_GLASS_BORDER_ALPHA = 0.35f

private val StateContainerPadding = 20.dp
private val LoadingIndicatorStroke = 3.dp
private val StateIconSize = 28.dp
private val ErrorIconSize = 36.dp
private val InlineErrorIconSize = 20.dp
private val SkeletonBarRadius = 6.dp
private val SkeletonTitleHeight = 16.dp
private val SkeletonMetaHeight = 12.dp
private val SkeletonMetaShortWidth = 72.dp
private val SkeletonMetaLongWidth = 104.dp
private val CalendarHeaderPillWidth = 112.dp
private val CalendarHeaderPillHeight = 28.dp
private val CalendarHeaderTitleWidth = 88.dp
private val CalendarHeaderTitleHeight = 18.dp
private val CalendarSegmentedHeight = 36.dp
private val CalendarCellHeight = 32.dp
private val HairlineBorderWidth = 1.dp

@Composable
fun OrbitFullScreenLoading(
    message: String,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors

    Box(
        modifier =
            modifier
                .fillMaxSize()
                .padding(StateContainerPadding),
        contentAlignment = Alignment.Center,
    ) {
        OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.lg),
            ) {
                CircularProgressIndicator(
                    color = v2Colors.accent,
                    strokeWidth = LoadingIndicatorStroke,
                )
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = v2Colors.muted,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

@Composable
fun OrbitFullScreenError(
    title: String,
    message: String,
    retryLabel: String,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    secondaryLabel: String? = null,
    onSecondaryAction: (() -> Unit)? = null,
) {
    val v2Colors = OrbitTheme.v2Colors

    Box(
        modifier =
            modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(StateContainerPadding),
        contentAlignment = Alignment.Center,
    ) {
        OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Icon(
                    imageVector = OrbitIcons.CloudOff,
                    contentDescription = null,
                    tint = OrbitTheme.semanticColors.danger,
                    modifier = Modifier.size(ErrorIconSize),
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.md))
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleLarge,
                    color = v2Colors.ink,
                    textAlign = TextAlign.Center,
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = v2Colors.muted,
                    textAlign = TextAlign.Center,
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.lg))
                OrbitPrimaryButton(
                    text = retryLabel,
                    onClick = onRetry,
                    modifier = Modifier.fillMaxWidth(),
                )
                if (secondaryLabel != null && onSecondaryAction != null) {
                    Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                    OrbitSecondaryButton(
                        text = secondaryLabel,
                        onClick = onSecondaryAction,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }
        }
    }
}

@Composable
fun OrbitMilestonePlaceholder(
    title: String,
    milestoneTag: String,
    description: String,
    icon: ImageVector,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors

    Box(
        modifier =
            modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(StateContainerPadding),
        contentAlignment = Alignment.Center,
    ) {
        OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                StateIconBadge(
                    icon = icon,
                    containerColor = MaterialTheme.colorScheme.primaryContainer,
                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.md))
                OrbitStatusPill(
                    text = milestoneTag,
                    color = v2Colors.accent,
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.md))
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleLarge,
                    color = v2Colors.ink,
                    textAlign = TextAlign.Center,
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                Text(
                    text = description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = v2Colors.muted,
                    textAlign = TextAlign.Center,
                )
            }
        }
    }
}

@Composable
fun OrbitListSkeleton(
    modifier: Modifier = Modifier,
    rowCount: Int = DEFAULT_LIST_SKELETON_ROWS,
) {
    val safeCount = rowCount.coerceAtLeast(1)
    val barColor = skeletonPlaceholderColor()
    val barShape = RoundedCornerShape(SkeletonBarRadius)
    val loadingDescription = stringResource(R.string.workspace_loading_list)

    OrbitGlassPanel(
        modifier =
            modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {
                    contentDescription = loadingDescription
                },
    ) {
        repeat(safeCount) { index ->
            val titleFraction =
                if (index % 2 == 0) {
                    SKELETON_TITLE_WIDE_FRACTION
                } else {
                    SKELETON_TITLE_COMPACT_FRACTION
                }
            Column(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = OrbitSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            ) {
                Box(
                    modifier =
                        Modifier
                            .fillMaxWidth(titleFraction)
                            .height(SkeletonTitleHeight)
                            .clip(barShape)
                            .background(barColor),
                )
                Row(
                    horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier =
                            Modifier
                                .width(SkeletonMetaShortWidth)
                                .height(SkeletonMetaHeight)
                                .clip(barShape)
                                .background(barColor),
                    )
                    Box(
                        modifier =
                            Modifier
                                .width(SkeletonMetaLongWidth)
                                .height(SkeletonMetaHeight)
                                .clip(barShape)
                                .background(barColor),
                    )
                }
            }
            if (index < safeCount - 1) {
                OrbitHairlineDivider()
            }
        }
    }
}

@Composable
fun OrbitCalendarSkeleton(modifier: Modifier = Modifier) {
    val barColor = skeletonPlaceholderColor()
    val pillShape = RoundedCornerShape(OrbitRadius.pill)
    val cellShape = RoundedCornerShape(OrbitRadius.control)
    val barShape = RoundedCornerShape(SkeletonBarRadius)
    val loadingDescription = stringResource(R.string.workspace_loading_calendar)

    OrbitGlassPanel(
        modifier =
            modifier
                .fillMaxWidth()
                .semantics(mergeDescendants = true) {
                    contentDescription = loadingDescription
                },
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier =
                        Modifier
                            .width(CalendarHeaderPillWidth)
                            .height(CalendarHeaderPillHeight)
                            .clip(pillShape)
                            .background(barColor),
                )
                Box(
                    modifier =
                        Modifier
                            .width(CalendarHeaderTitleWidth)
                            .height(CalendarHeaderTitleHeight)
                            .clip(barShape)
                            .background(barColor),
                )
            }
            Box(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .height(CalendarSegmentedHeight)
                        .clip(pillShape)
                        .background(barColor),
            )
            OrbitHairlineDivider()
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            ) {
                repeat(CALENDAR_SKELETON_ROWS) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
                    ) {
                        repeat(CALENDAR_SKELETON_COLUMNS) {
                            Box(
                                modifier =
                                    Modifier
                                        .weight(1f)
                                        .height(CalendarCellHeight)
                                        .clip(cellShape)
                                        .background(barColor),
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun OrbitEmptyState(
    title: String,
    message: String,
    modifier: Modifier = Modifier,
    icon: ImageVector = OrbitIcons.Tasks,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
    actionEnabled: Boolean = true,
) {
    val v2Colors = OrbitTheme.v2Colors

    OrbitGlassPanel(modifier = modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        ) {
            StateIconBadge(
                icon = icon,
                containerColor = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.xs))
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = v2Colors.ink,
                textAlign = TextAlign.Center,
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
                textAlign = TextAlign.Center,
            )
            if (actionLabel != null && onAction != null) {
                Spacer(modifier = Modifier.height(OrbitSpacing.xs))
                OrbitPrimaryButton(
                    text = actionLabel,
                    onClick = onAction,
                    enabled = actionEnabled,
                )
            }
        }
    }
}

@Composable
fun OrbitNoMatchesState(
    title: String,
    message: String,
    modifier: Modifier = Modifier,
    icon: ImageVector = OrbitIcons.Search,
    actionLabel: String? = null,
    onAction: (() -> Unit)? = null,
) {
    val v2Colors = OrbitTheme.v2Colors

    OrbitGlassPanel(modifier = modifier.fillMaxWidth()) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        ) {
            StateIconBadge(
                icon = icon,
                containerColor = MaterialTheme.colorScheme.secondaryContainer,
                contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.xs))
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = v2Colors.ink,
                textAlign = TextAlign.Center,
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
                textAlign = TextAlign.Center,
            )
            if (actionLabel != null && onAction != null) {
                Spacer(modifier = Modifier.height(OrbitSpacing.xs))
                OrbitSecondaryButton(
                    text = actionLabel,
                    onClick = onAction,
                )
            }
        }
    }
}

@Composable
fun OrbitInlineErrorBanner(
    message: String,
    modifier: Modifier = Modifier,
    retryLabel: String? = null,
    onRetry: (() -> Unit)? = null,
) {
    val solidFallback = LocalOrbitSolidSurface.current
    val dangerColor = OrbitTheme.semanticColors.danger
    val containerColor =
        if (solidFallback) {
            MaterialTheme.colorScheme.errorContainer
        } else {
            dangerColor.copy(alpha = ERROR_BANNER_GLASS_TINT_ALPHA)
        }
    val borderColor =
        if (solidFallback) {
            dangerColor
        } else {
            dangerColor.copy(alpha = ERROR_BANNER_GLASS_BORDER_ALPHA)
        }
    val iconTint =
        if (solidFallback) {
            MaterialTheme.colorScheme.onErrorContainer
        } else {
            dangerColor
        }
    val textColor =
        if (solidFallback) {
            MaterialTheme.colorScheme.onErrorContainer
        } else {
            OrbitTheme.v2Colors.ink
        }

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(OrbitRadius.control),
        color = containerColor,
        border = BorderStroke(width = HairlineBorderWidth, color = borderColor),
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(OrbitSpacing.md),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
                verticalAlignment = Alignment.Top,
            ) {
                Icon(
                    imageVector = OrbitIcons.AlertTriangle,
                    contentDescription = null,
                    tint = iconTint,
                    modifier = Modifier.size(InlineErrorIconSize),
                )
                Text(
                    text = message,
                    style = MaterialTheme.typography.bodyMedium,
                    color = textColor,
                    modifier = Modifier.weight(1f),
                )
            }
            if (retryLabel != null && onRetry != null) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.End,
                ) {
                    OrbitSecondaryButton(
                        text = retryLabel,
                        onClick = onRetry,
                    )
                }
            }
        }
    }
}

@Composable
private fun StateIconBadge(
    icon: ImageVector,
    containerColor: Color,
    contentColor: Color,
) {
    Surface(
        shape = RoundedCornerShape(OrbitRadius.control),
        color = containerColor,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = contentColor,
            modifier =
                Modifier
                    .padding(OrbitSpacing.md)
                    .size(StateIconSize),
        )
    }
}

@Composable
private fun skeletonPlaceholderColor(): Color {
    val v2Colors = OrbitTheme.v2Colors
    return if (LocalOrbitSolidSurface.current) {
        v2Colors.muted.copy(alpha = SKELETON_SOLID_ALPHA)
    } else {
        v2Colors.border
    }
}
