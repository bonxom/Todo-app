package click.orbittodo.android.feature.calendar

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitBottomSheet
import click.orbittodo.android.core.designsystem.component.OrbitGhostButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSelectField
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Task
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.FormatStyle

private const val MILLIS_PER_DAY = 86_400_000L
private const val LARGE_FONT_SCALE_THRESHOLD = 1.3f
private const val TASK_TITLE_MAX_LINES = 2
private val ActionsStackWidthThreshold = 300.dp

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MoveTaskSheet(
    task: Task,
    zone: ZoneId,
    fallbackDate: LocalDate,
    online: Boolean,
    onMove: (LocalDate) -> Unit,
    onEdit: () -> Unit,
    onDismiss: () -> Unit,
    pending: Boolean = false,
) {
    val locales = LocalConfiguration.current.locales
    val locale = locales[0]
    val v2Colors = OrbitTheme.v2Colors
    val canWrite = online && !pending
    val initialDate = remember(task.id, fallbackDate) { initialMoveDate(task, zone, fallbackDate) }
    var selectedEpochDay by rememberSaveable(task.id, initialDate) { mutableStateOf(initialDate.toEpochDay()) }
    val selectedDate = LocalDate.ofEpochDay(selectedEpochDay)
    var pickerOpen by rememberSaveable { mutableStateOf(false) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    OrbitBottomSheet(
        onDismissRequest = onDismiss,
        modifier = Modifier.testTag("move-task-sheet"),
        title = stringResource(R.string.calendar_move_task_title),
        sheetState = sheetState,
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            Text(
                text = task.title,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
                maxLines = TASK_TITLE_MAX_LINES,
                overflow = TextOverflow.Ellipsis,
            )
            OrbitSelectField(
                label = stringResource(R.string.calendar_move_date),
                value = selectedDate.format(locale, FormatStyle.MEDIUM),
                onClick = { pickerOpen = true },
                enabled = canWrite,
                leadingIcon = OrbitIcons.Calendar,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .testTag("move-task-date"),
            )
            if (!online) {
                OrbitStatusBanner(
                    message = stringResource(R.string.calendar_offline_disabled),
                    tone = OrbitBannerTone.WARNING,
                )
            }
            MoveSheetActions(
                enabled = canWrite,
                onEdit = onEdit,
                onApply = { onMove(selectedDate) },
            )
        }
    }

    if (pickerOpen) {
        MoveDatePickerDialog(
            initialDate = selectedDate,
            onDismiss = { pickerOpen = false },
            onSelected = { date ->
                selectedEpochDay = date.toEpochDay()
                pickerOpen = false
            },
        )
    }
}

@Composable
private fun MoveSheetActions(
    enabled: Boolean,
    onEdit: () -> Unit,
    onApply: () -> Unit,
) {
    val fontScale = LocalDensity.current.fontScale

    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val stackActions = maxWidth < ActionsStackWidthThreshold && fontScale >= LARGE_FONT_SCALE_THRESHOLD
        if (stackActions) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            ) {
                OrbitPrimaryButton(
                    text = stringResource(R.string.calendar_move_apply),
                    onClick = onApply,
                    enabled = enabled,
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .testTag("move-task-apply"),
                )
                OrbitSecondaryButton(
                    text = stringResource(R.string.calendar_edit_task),
                    onClick = onEdit,
                    enabled = enabled,
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .testTag("move-task-edit"),
                )
            }
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
            ) {
                OrbitSecondaryButton(
                    text = stringResource(R.string.calendar_edit_task),
                    onClick = onEdit,
                    enabled = enabled,
                    modifier =
                        Modifier
                            .weight(1f)
                            .testTag("move-task-edit"),
                )
                OrbitPrimaryButton(
                    text = stringResource(R.string.calendar_move_apply),
                    onClick = onApply,
                    enabled = enabled,
                    modifier =
                        Modifier
                            .weight(1f)
                            .testTag("move-task-apply"),
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MoveDatePickerDialog(
    initialDate: LocalDate,
    onDismiss: () -> Unit,
    onSelected: (LocalDate) -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val state =
        rememberDatePickerState(
            initialSelectedDateMillis = initialDate.toEpochDay() * MILLIS_PER_DAY,
        )
    DatePickerDialog(
        onDismissRequest = onDismiss,
        modifier = Modifier.testTag("move-task-date-picker"),
        shape = RoundedCornerShape(OrbitRadius.card),
        colors = DatePickerDefaults.colors(containerColor = v2Colors.surfaceSolid),
        confirmButton = {
            OrbitGhostButton(
                text = stringResource(R.string.calendar_date_confirm),
                onClick = {
                    state.selectedDateMillis?.let { millis ->
                        onSelected(LocalDate.ofEpochDay(Math.floorDiv(millis, MILLIS_PER_DAY)))
                    } ?: onDismiss()
                },
                modifier = Modifier.testTag("move-task-date-confirm"),
            )
        },
        dismissButton = {
            OrbitGhostButton(
                text = stringResource(R.string.calendar_cancel),
                onClick = onDismiss,
                contentColor = v2Colors.muted,
                modifier = Modifier.testTag("move-task-date-cancel"),
            )
        },
    ) {
        DatePicker(
            state = state,
            modifier = Modifier.testTag("move-task-date-picker-body"),
            colors = DatePickerDefaults.colors(containerColor = v2Colors.surfaceSolid),
            title = {
                Text(
                    text = stringResource(R.string.calendar_pick_date),
                    style = MaterialTheme.typography.titleMedium,
                    color = v2Colors.ink,
                    modifier =
                        Modifier.padding(
                            start = OrbitSpacing.xl,
                            end = OrbitSpacing.md,
                            top = OrbitSpacing.lg,
                        ),
                )
            },
        )
    }
}

private fun initialMoveDate(
    task: Task,
    zone: ZoneId,
    fallbackDate: LocalDate,
): LocalDate =
    task.dueDate?.atZone(zone)?.toLocalDate()
        ?: fallbackDate.takeIf { it != LocalDate.MIN }
        ?: LocalDate.now(zone)
