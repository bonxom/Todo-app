package click.orbittodo.android.feature.calendar

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale

@Composable
internal fun MonthWeekHeader(
    start: LocalDate,
    locale: Locale,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .height(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        repeat(DAYS_IN_WEEK) { index ->
            val day =
                if (start == LocalDate.MIN) {
                    DayOfWeek.MONDAY.plus(index.toLong())
                } else {
                    start.plusDays(index.toLong()).dayOfWeek
                }
            Text(
                text = day.getDisplayName(TextStyle.SHORT, locale),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                textAlign = TextAlign.Center,
                maxLines = 1,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
internal fun MonthRow(
    days: List<CalendarDay>,
    selectedDate: LocalDate,
    today: LocalDate,
    tasksByDate: Map<LocalDate, List<Task>>,
    locale: Locale,
    onDateSelected: (LocalDate) -> Unit,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .height(42.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        days.forEach { day ->
            DayCell(
                date = day.date,
                isToday = day.date == today,
                isSelected = day.date == selectedDate,
                taskCount = tasksByDate[day.date].orEmpty().size,
                locale = locale,
                compact = true,
                onClick = { onDateSelected(day.date) },
                modifier = Modifier.weight(1f),
            )
        }
        repeat(DAYS_IN_WEEK - days.size) {
            Spacer(modifier = Modifier.weight(1f))
        }
    }
}

@Composable
internal fun WeekGrid(
    state: CalendarUiState,
    tasksByDate: Map<LocalDate, List<Task>>,
    locale: Locale,
    onDateSelected: (LocalDate) -> Unit,
) {
    val start = state.visibleStart
    val end = state.visibleEnd
    val dates =
        if (start == LocalDate.MIN || end == LocalDate.MIN || end.isBefore(start)) {
            state.days.map { it.date }
        } else {
            val count = (end.toEpochDay() - start.toEpochDay() + 1).toInt()
            List(count) { offset -> start.plusDays(offset.toLong()) }
        }
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        dates.forEach { date ->
            Column(
                modifier = Modifier.weight(1f),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = date.dayOfWeek.getDisplayName(TextStyle.SHORT, locale),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                DayCell(
                    date = date,
                    isToday = date == state.today,
                    isSelected = date == state.selectedDate,
                    taskCount = tasksByDate[date].orEmpty().size,
                    locale = locale,
                    compact = false,
                    onClick = { onDateSelected(date) },
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun DayCell(
    date: LocalDate,
    isToday: Boolean,
    isSelected: Boolean,
    taskCount: Int,
    locale: Locale,
    compact: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    val formatted = date.format(locale)
    val description =
        stringResource(
            when {
                isToday && isSelected -> R.string.calendar_day_today_selected_description
                isSelected -> R.string.calendar_day_selected_description
                isToday -> R.string.calendar_day_today_description
                else -> R.string.calendar_day_description
            },
            formatted,
            taskCount,
        )
    val containerColor =
        when {
            isSelected -> colors.primaryContainer
            isToday -> colors.primary.copy(alpha = 0.12f)
            else -> colors.surface.copy(alpha = 0f)
        }
    val contentColor =
        when {
            isSelected -> colors.onPrimaryContainer
            isToday -> colors.primary
            else -> colors.onSurface
        }
    Surface(
        modifier =
            modifier
                .height(42.dp)
                .padding(horizontal = 1.dp, vertical = 1.dp),
        shape = RoundedCornerShape(10.dp),
        color = containerColor,
        contentColor = contentColor,
        border =
            if (isToday && !isSelected) {
                BorderStroke(1.dp, colors.primary.copy(alpha = 0.5f))
            } else {
                null
            },
    ) {
        Box(
            modifier =
                Modifier
                    .fillMaxSize()
                    .testTag("calendar-day-$date")
                    .selectable(
                        selected = isSelected,
                        role = Role.Button,
                        onClick = onClick,
                    ).semantics { contentDescription = description },
            contentAlignment = Alignment.Center,
        ) {
            if (compact) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = date.dayOfMonth.toString(),
                        style = MaterialTheme.typography.labelMedium,
                        fontWeight = if (isSelected || isToday) FontWeight.SemiBold else FontWeight.Normal,
                        maxLines = 1,
                    )
                    if (taskCount > 0) {
                        Text(
                            text = taskCount.toString(),
                            style = MaterialTheme.typography.labelSmall,
                            color = contentColor.copy(alpha = 0.8f),
                            maxLines = 1,
                        )
                    }
                }
            } else {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = date.dayOfMonth.toString(),
                        style = MaterialTheme.typography.titleMedium,
                        fontWeight = if (isSelected || isToday) FontWeight.SemiBold else FontWeight.Normal,
                        maxLines = 1,
                    )
                    if (taskCount > 0) {
                        Text(
                            text = stringResource(R.string.calendar_tasks_count, taskCount),
                            style = MaterialTheme.typography.labelSmall,
                            color = contentColor.copy(alpha = 0.8f),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
            }
        }
    }
}

@Composable
internal fun SelectedDayHeader(
    state: CalendarUiState,
    locale: Locale,
    taskCount: Int,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(top = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = stringResource(R.string.calendar_selected_day),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.primary,
        )
        Text(
            text = state.selectedDate.takeIf { it != LocalDate.MIN }?.format(locale).orEmpty(),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            text = stringResource(R.string.calendar_tasks_count, taskCount),
            style = MaterialTheme.typography.labelSmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 1,
        )
    }
}

@Composable
internal fun EmptyDayCard() {
    Surface(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("calendar-empty-day"),
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, OrbitTheme.semanticColors.borderSubtle),
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = stringResource(R.string.calendar_empty_day),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = stringResource(R.string.calendar_empty_day_hint),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
internal fun CalendarTaskRow(
    task: Task,
    pending: Boolean,
    online: Boolean,
    onTaskSelected: (String) -> Unit,
    onRequestMove: (String) -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        WorkspaceTaskRow(
            task = task,
            onClick = { onTaskSelected(task.id) },
            pending = pending,
            modifier = Modifier.weight(1f),
        )
        IconButton(
            onClick = { onRequestMove(task.id) },
            enabled = online,
            modifier = Modifier.testTag("calendar-move-${task.id}"),
        ) {
            Icon(
                imageVector = Icons.Outlined.EditCalendar,
                contentDescription = stringResource(R.string.calendar_move_task),
                tint = MaterialTheme.colorScheme.primary,
            )
        }
    }
}

@Composable
internal fun TimelineDayHeader(
    day: CalendarDay,
    selected: Boolean,
    locale: Locale,
    onClick: () -> Unit,
) {
    val formatted = day.date.format(locale)
    val description =
        stringResource(
            if (selected) R.string.calendar_day_selected_description else R.string.calendar_day_description,
            formatted,
            day.tasks.size,
        )
    Surface(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("calendar-day-${day.date}")
                .selectable(selected = selected, role = Role.Button, onClick = onClick)
                .semantics { contentDescription = description },
        shape = RoundedCornerShape(12.dp),
        color = if (selected) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surface,
        contentColor =
            if (selected) {
                MaterialTheme.colorScheme.onPrimaryContainer
            } else {
                MaterialTheme.colorScheme.onSurface
            },
        border = BorderStroke(1.dp, OrbitTheme.semanticColors.borderSubtle),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text(
                text = day.date.dayOfMonth.toString(),
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
            )
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = day.date.dayOfWeek.getDisplayName(TextStyle.FULL, locale),
                    style = MaterialTheme.typography.labelMedium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = formatted,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                text = stringResource(R.string.calendar_tasks_count, day.tasks.size),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                maxLines = 1,
            )
        }
    }
}

@Composable
internal fun TimelineEmptyPeriod() {
    Box(
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(vertical = 20.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = stringResource(R.string.calendar_no_tasks_timeline),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textAlign = TextAlign.Center,
        )
    }
}

internal const val DAYS_IN_WEEK = 7
