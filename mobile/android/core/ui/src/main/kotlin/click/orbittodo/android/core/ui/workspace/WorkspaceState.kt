package click.orbittodo.android.core.ui.workspace

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Cancel
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Schedule
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.R
import java.text.DateFormat
import java.util.Date

private val TaskRowShape = RoundedCornerShape(16.dp)
private val StatusPillShape = RoundedCornerShape(10.dp)

@Composable
fun WorkspaceTaskRow(
    task: Task,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    pending: Boolean = false,
) {
    val semanticColors = OrbitTheme.semanticColors
    val statusColor = task.status.statusColor()
    val locale = LocalConfiguration.current.locales[0]
    val dueLabel =
        task.dueDate?.let { due ->
            val formatted = formatLocalizedDateTime(due.toEpochMilli(), locale)
            stringResource(R.string.workspace_due_format, formatted)
        }
    val priorityLabel = stringResource(task.priority.labelRes())
    val metaLabel = if (dueLabel != null) "$priorityLabel · $dueLabel" else priorityLabel

    Surface(
        modifier = modifier.testTag("task-row-${task.id}"),
        onClick = onClick,
        enabled = !pending,
        shape = TaskRowShape,
        color = semanticColors.surfaceCard,
        contentColor = MaterialTheme.colorScheme.onSurface,
        border = BorderStroke(width = 1.dp, color = semanticColors.borderSubtle),
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Icon(
                    imageVector = task.status.statusIcon(),
                    contentDescription = null,
                    tint = statusColor,
                    modifier = Modifier.size(20.dp),
                )
                Text(
                    text = task.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (pending) {
                    Text(
                        text = stringResource(R.string.workspace_pending_sync),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Surface(
                    shape = StatusPillShape,
                    color = statusColor.copy(alpha = 0.14f),
                ) {
                    Text(
                        text = stringResource(task.status.labelRes()),
                        style = MaterialTheme.typography.labelMedium,
                        color = statusColor,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                    )
                }
            }
            Text(
                text = metaLabel,
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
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
    locale: java.util.Locale,
): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT, locale)
        .format(Date(epochMillis))

private fun TaskStatus.statusIcon(): ImageVector =
    when (this) {
        TaskStatus.Pending -> Icons.Outlined.Schedule
        TaskStatus.InProgress -> Icons.Outlined.PlayArrow
        TaskStatus.Completed -> Icons.Outlined.CheckCircle
        TaskStatus.GivenUp -> Icons.Outlined.Cancel
    }
