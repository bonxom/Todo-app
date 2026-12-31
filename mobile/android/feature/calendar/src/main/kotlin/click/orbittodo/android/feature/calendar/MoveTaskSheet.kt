package click.orbittodo.android.feature.calendar

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Task
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.FormatStyle

private const val MILLIS_PER_DAY = 86_400_000L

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
) {
    val locales = LocalConfiguration.current.locales
    val locale = locales[0]
    val initialDate = remember(task.id, fallbackDate) { initialMoveDate(task, zone, fallbackDate) }
    var selectedEpochDay by rememberSaveable(task.id, initialDate) { mutableStateOf(initialDate.toEpochDay()) }
    val selectedDate = LocalDate.ofEpochDay(selectedEpochDay)
    var pickerOpen by rememberSaveable { mutableStateOf(false) }
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = sheetState,
        modifier = Modifier.testTag("move-task-sheet"),
        containerColor = MaterialTheme.colorScheme.surface,
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp)
                    .padding(bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text(
                text = stringResource(R.string.calendar_move_task_title),
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = task.title,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            DateField(
                selectedDate = selectedDate,
                locale = locale,
                enabled = online,
                onClick = { pickerOpen = true },
            )
            if (!online) {
                Text(
                    text = stringResource(R.string.calendar_offline_disabled),
                    style = MaterialTheme.typography.bodySmall,
                    color = OrbitTheme.semanticColors.danger,
                )
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                OrbitSecondaryButton(
                    text = stringResource(R.string.calendar_edit_task),
                    onClick = onEdit,
                    enabled = online,
                    modifier =
                        Modifier
                            .weight(1f)
                            .testTag("move-task-edit"),
                )
                OrbitPrimaryButton(
                    text = stringResource(R.string.calendar_move_apply),
                    onClick = { onMove(selectedDate) },
                    enabled = online,
                    modifier =
                        Modifier
                            .weight(1f)
                            .testTag("move-task-apply"),
                )
            }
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
private fun DateField(
    selectedDate: LocalDate,
    locale: java.util.Locale,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .testTag("move-task-date"),
        onClick = onClick,
        enabled = enabled,
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurface,
        border = BorderStroke(1.dp, OrbitTheme.semanticColors.borderSubtle),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.calendar_move_date),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    text = selectedDate.format(locale, FormatStyle.MEDIUM),
                    style = MaterialTheme.typography.bodyLarge,
                    color = MaterialTheme.colorScheme.onSurface,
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
    val state =
        rememberDatePickerState(
            initialSelectedDateMillis = initialDate.toEpochDay() * MILLIS_PER_DAY,
        )
    DatePickerDialog(
        onDismissRequest = onDismiss,
        modifier = Modifier.testTag("move-task-date-picker"),
        confirmButton = {
            TextButton(
                onClick = {
                    state.selectedDateMillis?.let { millis ->
                        onSelected(LocalDate.ofEpochDay(Math.floorDiv(millis, MILLIS_PER_DAY)))
                    } ?: onDismiss()
                },
                modifier = Modifier.testTag("move-task-date-confirm"),
            ) {
                Text(text = stringResource(R.string.calendar_date_confirm))
            }
        },
        dismissButton = {
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.testTag("move-task-date-cancel"),
            ) {
                Text(text = stringResource(R.string.calendar_cancel))
            }
        },
    ) {
        DatePicker(
            state = state,
            modifier = Modifier.testTag("move-task-date-picker-body"),
            title = {
                Text(
                    text = stringResource(R.string.calendar_pick_date),
                    modifier = Modifier.padding(start = 24.dp, end = 12.dp, top = 16.dp),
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
