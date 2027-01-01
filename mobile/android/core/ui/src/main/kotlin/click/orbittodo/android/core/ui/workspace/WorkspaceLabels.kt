package click.orbittodo.android.core.ui.workspace

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.R

@StringRes
fun TaskStatus.labelRes(): Int =
    when (this) {
        TaskStatus.Pending -> R.string.workspace_status_pending
        TaskStatus.InProgress -> R.string.workspace_status_in_progress
        TaskStatus.Completed -> R.string.workspace_status_completed
        TaskStatus.GivenUp -> R.string.workspace_status_given_up
    }

@StringRes
fun Priority.labelRes(): Int =
    when (this) {
        Priority.Low -> R.string.workspace_priority_low
        Priority.Medium -> R.string.workspace_priority_medium
        Priority.High -> R.string.workspace_priority_high
    }

@Composable
fun TaskStatus.statusColor(): Color =
    when (this) {
        TaskStatus.Pending -> OrbitTheme.semanticColors.pending
        TaskStatus.InProgress -> OrbitTheme.semanticColors.inProgress
        TaskStatus.Completed -> OrbitTheme.semanticColors.completed
        TaskStatus.GivenUp -> OrbitTheme.semanticColors.givenUp
    }
