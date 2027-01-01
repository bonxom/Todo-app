package click.orbittodo.android.core.ui.workspace

import androidx.annotation.StringRes
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.DEFAULT_CATEGORY_NAME
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.allowedActions
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.ui.R

private val HEX_PROJECT_COLOR_REGEX = Regex("^#[0-9A-Fa-f]{6}$")
private const val OPAQUE_ALPHA_MASK = 0xFF000000L
private const val HEX_RADIX = 16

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

@Composable
fun Priority.priorityColor(): Color =
    when (this) {
        Priority.Low -> OrbitTheme.semanticColors.pending
        Priority.Medium -> OrbitTheme.semanticColors.inProgress
        Priority.High -> OrbitTheme.v2Colors.warning
    }

fun TaskStatus.statusIcon(): ImageVector =
    when (this) {
        TaskStatus.Pending -> OrbitIcons.Clock
        TaskStatus.InProgress -> OrbitIcons.Play
        TaskStatus.Completed -> OrbitIcons.CircleCheck
        TaskStatus.GivenUp -> OrbitIcons.CircleX
    }

fun TaskStatus.primaryAction(): TaskAction? {
    val legal = allowedActions(this)
    return when (this) {
        TaskStatus.Pending -> TaskAction.Start.takeIf { it in legal }
        TaskStatus.InProgress -> TaskAction.Finish.takeIf { it in legal }
        TaskStatus.Completed, TaskStatus.GivenUp -> TaskAction.Restore.takeIf { it in legal }
    }
}

@StringRes
fun TaskAction.primaryLabelRes(): Int? =
    when (this) {
        TaskAction.Start -> R.string.workspace_action_start
        TaskAction.Finish -> R.string.workspace_action_finish
        TaskAction.Restore -> R.string.workspace_action_restore
        TaskAction.GiveUp -> null
    }

@Composable
fun localizedCategoryName(name: String): String =
    if (name == DEFAULT_CATEGORY_NAME) {
        stringResource(R.string.workspace_uncategorized)
    } else {
        name
    }

@Composable
fun Category.localizedName(): String =
    if (isProtectedCategory(this)) {
        stringResource(R.string.workspace_uncategorized)
    } else {
        name
    }

fun parseProjectColor(color: String?): Color? {
    val trimmed = color?.trim() ?: return null
    if (!HEX_PROJECT_COLOR_REGEX.matches(trimmed)) return null
    val rgb = trimmed.substring(1).toLongOrNull(HEX_RADIX) ?: return null
    return Color(OPAQUE_ALPHA_MASK or rgb)
}
