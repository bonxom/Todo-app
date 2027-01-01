package click.orbittodo.android.core.ui.workspace

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPriorityIndicator
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.ui.R
import java.text.DateFormat
import java.util.Date
import java.util.Locale

private val MinTouchTarget = 48.dp
private val ProjectDotSize = 8.dp
private val MetaIconSize = 14.dp
private val ActionIconSize = 16.dp
private val BorderWidth = 1.dp
private const val ACTION_BORDER_ALPHA = 0.45f
private const val ACTION_FILL_ALPHA = 0.10f
private const val DISABLED_CONTENT_ALPHA = 0.6f

@Composable
fun WorkspaceTaskRow(
    task: Task,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    pending: Boolean = false,
    projectName: String? = null,
    projectColor: String? = null,
    categoryName: String? = null,
    online: Boolean = true,
    onPrimaryAction: ((TaskAction) -> Unit)? = null,
    primaryActionLabel: (@Composable (TaskAction) -> String)? = null,
    trailingAction: (@Composable () -> Unit)? = null,
) {
    val v2Colors = OrbitTheme.v2Colors
    val statusColor = task.status.statusColor()
    val priorityColor = task.priority.priorityColor()
    val locale = LocalConfiguration.current.locales[0]
    val dueLabel =
        task.dueDate?.let { due ->
            val formatted = formatLocalizedDateTime(due.toEpochMilli(), locale)
            stringResource(R.string.workspace_due_format, formatted)
        }
    val displayProjectName = projectName?.trim()?.takeIf { it.isNotEmpty() }
    val displayCategoryName =
        categoryName
            ?.trim()
            ?.takeIf { it.isNotEmpty() }
            ?.let { localizedCategoryName(it) }
    val primaryAction = if (onPrimaryAction != null) task.status.primaryAction() else null
    val resolvedPrimaryActionLabel =
        primaryAction?.let { action ->
            primaryActionLabel?.invoke(action)
                ?: action.primaryLabelRes()?.let { stringResource(it) }
        }
    val resolvedProjectColor = parseProjectColor(projectColor) ?: v2Colors.accent

    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .testTag("task-row-${task.id}")
                .heightIn(min = MinTouchTarget),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(
            modifier =
                Modifier
                    .weight(1f)
                    .clickable(
                        enabled = !pending,
                        role = Role.Button,
                        onClick = onClick,
                    )
                    .padding(
                        start = OrbitSpacing.lg,
                        top = OrbitSpacing.md,
                        end = if (trailingAction != null) OrbitSpacing.sm else OrbitSpacing.lg,
                        bottom = OrbitSpacing.md,
                    ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        ) {
            TaskRowTitleLine(
                title = task.title,
                pending = pending,
            )
            if (displayProjectName != null || displayCategoryName != null) {
                TaskRowContextLine(
                    projectName = displayProjectName,
                    projectDotColor = resolvedProjectColor,
                    categoryName = displayCategoryName,
                )
            }
            TaskRowStatusLine(
                task = task,
                statusColor = statusColor,
                priorityColor = priorityColor,
            )
            if (dueLabel != null || (primaryAction != null && resolvedPrimaryActionLabel != null)) {
                TaskRowFooterLine(
                    dueLabel = dueLabel,
                    action = primaryAction,
                    actionLabel = resolvedPrimaryActionLabel,
                    actionEnabled = online && !pending,
                    onPrimaryAction = onPrimaryAction,
                )
            }
        }
        if (trailingAction != null) {
            Box(
                modifier =
                    Modifier
                        .padding(end = OrbitSpacing.xs)
                        .sizeIn(minWidth = MinTouchTarget, minHeight = MinTouchTarget),
                contentAlignment = Alignment.Center,
            ) {
                trailingAction()
            }
        }
    }
}

@Composable
private fun TaskRowTitleLine(
    title: String,
    pending: Boolean,
) {
    val v2Colors = OrbitTheme.v2Colors
    Row(
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        verticalAlignment = Alignment.Top,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(
            text = title,
            style = MaterialTheme.typography.titleMedium,
            color = v2Colors.ink,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (pending) {
            OrbitStatusPill(
                text = stringResource(R.string.workspace_pending_sync),
                color = v2Colors.muted,
                icon = OrbitIcons.Clock,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaskRowContextLine(
    projectName: String?,
    projectDotColor: Color,
    categoryName: String?,
) {
    val mutedColor = OrbitTheme.v2Colors.muted
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        modifier = Modifier.fillMaxWidth(),
    ) {
        if (projectName != null) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier =
                        Modifier
                            .size(ProjectDotSize)
                            .clip(CircleShape)
                            .background(projectDotColor),
                )
                Icon(
                    imageVector = OrbitIcons.Folder,
                    contentDescription = null,
                    tint = mutedColor,
                    modifier = Modifier.size(MetaIconSize),
                )
                Text(
                    text = projectName,
                    style = MaterialTheme.typography.labelMedium,
                    color = mutedColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (categoryName != null) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(
                    imageVector = OrbitIcons.Tag,
                    contentDescription = null,
                    tint = mutedColor,
                    modifier = Modifier.size(MetaIconSize),
                )
                Text(
                    text = categoryName,
                    style = MaterialTheme.typography.labelMedium,
                    color = mutedColor,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaskRowStatusLine(
    task: Task,
    statusColor: Color,
    priorityColor: Color,
) {
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        modifier = Modifier.fillMaxWidth(),
    ) {
        OrbitStatusPill(
            text = stringResource(task.status.labelRes()),
            color = statusColor,
            icon = task.status.statusIcon(),
            modifier = Modifier.align(Alignment.CenterVertically),
        )
        OrbitPriorityIndicator(
            text = stringResource(task.priority.labelRes()),
            color = priorityColor,
            modifier = Modifier.align(Alignment.CenterVertically),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TaskRowFooterLine(
    dueLabel: String?,
    action: TaskAction?,
    actionLabel: String?,
    actionEnabled: Boolean,
    onPrimaryAction: ((TaskAction) -> Unit)?,
) {
    val hasAction = action != null && actionLabel != null && onPrimaryAction != null
    val horizontalArrangement =
        when {
            dueLabel != null && hasAction -> Arrangement.SpaceBetween
            hasAction -> Arrangement.End
            else -> Arrangement.Start
        }

    FlowRow(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = horizontalArrangement,
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
    ) {
        if (dueLabel != null) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
                modifier =
                    Modifier
                        .align(Alignment.CenterVertically)
                        .padding(end = if (hasAction) OrbitSpacing.sm else 0.dp),
            ) {
                Icon(
                    imageVector = OrbitIcons.Calendar,
                    contentDescription = null,
                    tint = OrbitTheme.v2Colors.muted,
                    modifier = Modifier.size(MetaIconSize),
                )
                Text(
                    text = dueLabel,
                    style = MaterialTheme.typography.labelMedium,
                    color = OrbitTheme.v2Colors.muted,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (action != null && actionLabel != null && onPrimaryAction != null) {
            TaskRowPrimaryActionButton(
                action = action,
                label = actionLabel,
                enabled = actionEnabled,
                onClick = { onPrimaryAction(action) },
                modifier = Modifier.align(Alignment.CenterVertically),
            )
        }
    }
}

@Composable
private fun TaskRowPrimaryActionButton(
    action: TaskAction,
    label: String,
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    val actionIcon = action.primaryActionIcon()
    OutlinedButton(
        onClick = onClick,
        enabled = enabled,
        modifier = modifier.defaultMinSize(minWidth = MinTouchTarget, minHeight = MinTouchTarget),
        shape = RoundedCornerShape(OrbitRadius.control),
        contentPadding = PaddingValues(horizontal = OrbitSpacing.md, vertical = OrbitSpacing.sm),
        border =
            BorderStroke(
                width = BorderWidth,
                color = if (enabled) v2Colors.accent.copy(alpha = ACTION_BORDER_ALPHA) else v2Colors.border,
            ),
        colors =
            ButtonDefaults.outlinedButtonColors(
                containerColor = if (enabled) v2Colors.accent.copy(alpha = ACTION_FILL_ALPHA) else Color.Transparent,
                contentColor = v2Colors.accent,
                disabledContainerColor = Color.Transparent,
                disabledContentColor = v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA),
            ),
    ) {
        if (actionIcon != null) {
            Icon(
                imageVector = actionIcon,
                contentDescription = null,
                modifier = Modifier.size(ActionIconSize),
            )
            Spacer(modifier = Modifier.width(OrbitSpacing.xs))
        }
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun WorkspaceNotice(
    online: Boolean,
    stale: Boolean,
    syncedAt: Long?,
    modifier: Modifier = Modifier,
) {
    val message =
        when {
            !online -> offlineNoticeMessage(syncedAt)
            stale -> staleNoticeMessage(syncedAt)
            else -> return
        }
    OrbitStatusBanner(
        message = message,
        modifier = modifier,
        tone = OrbitBannerTone.WARNING,
    )
}

@Composable
private fun offlineNoticeMessage(syncedAt: Long?): String =
    if (syncedAt != null) {
        stringResource(
            R.string.workspace_offline_with_sync,
            formatLocalizedDateTime(syncedAt, LocalConfiguration.current.locales[0]),
        )
    } else {
        stringResource(R.string.workspace_offline_no_sync)
    }

@Composable
private fun staleNoticeMessage(syncedAt: Long?): String =
    if (syncedAt != null) {
        stringResource(
            R.string.workspace_stale_with_sync,
            formatLocalizedDateTime(syncedAt, LocalConfiguration.current.locales[0]),
        )
    } else {
        stringResource(R.string.workspace_stale_no_sync)
    }

private fun formatLocalizedDateTime(
    epochMillis: Long,
    locale: Locale,
): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT, locale)
        .format(Date(epochMillis))

private fun TaskAction.primaryActionIcon(): ImageVector? =
    when (this) {
        TaskAction.Start -> OrbitIcons.Play
        TaskAction.Finish -> OrbitIcons.Check
        TaskAction.Restore -> OrbitIcons.Refresh
        TaskAction.GiveUp -> null
    }
