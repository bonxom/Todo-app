package click.orbittodo.android.feature.calendar

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitColorDot
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.ui.state.OrbitEmptyState
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import click.orbittodo.android.core.ui.workspace.statusColor
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.TextStyle
import java.util.Locale

private val MinTouchTarget = 48.dp
private val MinGridWidth = 336.dp
private val DayCellMinHeight = 48.dp
private val DayBadgeMinSize = 26.dp
private val TimelineDayBadgeMinSize = 36.dp
private val DayDotSize = 5.dp
private val DayDotSpacing = 3.dp
private val DayIndicatorMinHeight = 10.dp
private val SelectedHeaderTextSpacing = 2.dp
private val HairlineWidth = 1.dp
private val TodayRingWidth = 1.5.dp
private const val MAX_DAY_DOTS = 3
private const val OVERFLOW_VISIBLE_DOTS = 2
private const val WEEKDAY_MAX_LINES = 2
private const val SELECTED_CELL_ALPHA = 0.08f
private const val TODAY_CELL_ALPHA = 0.05f
private const val TODAY_BADGE_ALPHA = 0.14f
private const val OUTSIDE_MONTH_ALPHA = 0.55f
private const val HALF = 0.5f

internal const val DAYS_IN_WEEK = 7

@Composable
internal fun MonthGridContent(
    state: CalendarUiState,
    rows: List<List<CalendarDay>>,
    activeMonth: YearMonth?,
    tasksByDate: Map<LocalDate, List<Task>>,
    locale: Locale,
    onDateSelected: (LocalDate) -> Unit,
) {
    val weekdays =
        List(DAYS_IN_WEEK) { index ->
            if (state.visibleStart == LocalDate.MIN) {
                DayOfWeek.MONDAY.plus(index.toLong())
            } else {
                state.visibleStart.plusDays(index.toLong()).dayOfWeek
            }
        }
    val borderColor = OrbitTheme.v2Colors.border

    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val gridWidth = maxOf(maxWidth, MinGridWidth)
        Box(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
        ) {
            Column(modifier = Modifier.width(gridWidth)) {
                WeekdayHeaderRow(
                    weekdays = weekdays,
                    locale = locale,
                )
                rows.forEach { row ->
                    OrbitHairlineDivider()
                    MonthRow(
                        days = row,
                        activeMonth = activeMonth,
                        selectedDate = state.selectedDate,
                        today = state.today,
                        tasksByDate = tasksByDate,
                        borderColor = borderColor,
                        locale = locale,
                        onDateSelected = onDateSelected,
                    )
                }
            }
        }
    }
}

@Composable
internal fun WeekGridContent(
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
    val weekdays =
        if (dates.size == DAYS_IN_WEEK) {
            dates.map { it.dayOfWeek }
        } else {
            List(DAYS_IN_WEEK) { index -> DayOfWeek.MONDAY.plus(index.toLong()) }
        }
    val borderColor = OrbitTheme.v2Colors.border

    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val gridWidth = maxOf(maxWidth, MinGridWidth)
        Box(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
        ) {
            Column(modifier = Modifier.width(gridWidth)) {
                WeekdayHeaderRow(
                    weekdays = weekdays,
                    locale = locale,
                )
                OrbitHairlineDivider()
                Row(
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .height(IntrinsicSize.Min),
                ) {
                    dates.forEachIndexed { index, date ->
                        DayCell(
                            date = date,
                            isToday = date == state.today,
                            isSelected = date == state.selectedDate,
                            isOutsideMonth = false,
                            tasks = tasksByDate[date].orEmpty(),
                            locale = locale,
                            onClick = { onDateSelected(date) },
                            modifier =
                                Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .leftHairline(enabled = index > 0, color = borderColor),
                        )
                    }
                    repeat((DAYS_IN_WEEK - dates.size).coerceAtLeast(0)) { offset ->
                        Spacer(
                            modifier =
                                Modifier
                                    .weight(1f)
                                    .fillMaxHeight()
                                    .leftHairline(enabled = dates.size + offset > 0, color = borderColor),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun WeekdayHeaderRow(
    weekdays: List<DayOfWeek>,
    locale: Locale,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val stripColor = if (solidSurface) v2Colors.surfaceSolid else v2Colors.inputFill

    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .background(stripColor)
                .padding(vertical = OrbitSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        weekdays.forEach { day ->
            Text(
                text = day.getDisplayName(TextStyle.SHORT, locale).uppercase(locale),
                style = MaterialTheme.typography.labelSmall,
                fontWeight = FontWeight.SemiBold,
                color = v2Colors.muted,
                textAlign = TextAlign.Center,
                maxLines = WEEKDAY_MAX_LINES,
                softWrap = true,
                overflow = TextOverflow.Ellipsis,
                modifier =
                    Modifier
                        .weight(1f)
                        .padding(horizontal = OrbitSpacing.xs),
            )
        }
    }
}

@Composable
private fun MonthRow(
    days: List<CalendarDay>,
    activeMonth: YearMonth?,
    selectedDate: LocalDate,
    today: LocalDate,
    tasksByDate: Map<LocalDate, List<Task>>,
    borderColor: Color,
    locale: Locale,
    onDateSelected: (LocalDate) -> Unit,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .height(IntrinsicSize.Min),
    ) {
        days.forEachIndexed { index, day ->
            val isOutsideMonth = activeMonth != null && YearMonth.from(day.date) != activeMonth
            DayCell(
                date = day.date,
                isToday = day.date == today,
                isSelected = day.date == selectedDate,
                isOutsideMonth = isOutsideMonth,
                tasks = tasksByDate[day.date].orEmpty(),
                locale = locale,
                onClick = { onDateSelected(day.date) },
                modifier =
                    Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .leftHairline(enabled = index > 0, color = borderColor),
            )
        }
        repeat((DAYS_IN_WEEK - days.size).coerceAtLeast(0)) { offset ->
            Spacer(
                modifier =
                    Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .leftHairline(enabled = days.size + offset > 0, color = borderColor),
            )
        }
    }
}

@Composable
private fun DayCell(
    date: LocalDate,
    isToday: Boolean,
    isSelected: Boolean,
    isOutsideMonth: Boolean,
    tasks: List<Task>,
    locale: Locale,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    val formatted = date.format(locale)
    val taskCount = tasks.size
    val tasksCountText = pluralStringResource(R.plurals.calendar_tasks_count, taskCount, taskCount)
    val description =
        stringResource(
            when {
                isToday && isSelected -> R.string.calendar_day_today_selected_description
                isSelected -> R.string.calendar_day_selected_description
                isToday -> R.string.calendar_day_today_description
                else -> R.string.calendar_day_description
            },
            formatted,
            tasksCountText,
        )
    val cellBackground =
        when {
            isSelected -> v2Colors.accent.copy(alpha = SELECTED_CELL_ALPHA)
            isToday -> v2Colors.accent.copy(alpha = TODAY_CELL_ALPHA)
            else -> Color.Transparent
        }

    Box(
        modifier =
            modifier
                .heightIn(min = DayCellMinHeight)
                .background(cellBackground)
                .testTag("calendar-day-$date")
                .selectable(
                    selected = isSelected,
                    role = Role.Button,
                    onClick = onClick,
                )
                .semantics { contentDescription = description }
                .padding(horizontal = OrbitSpacing.xs, vertical = OrbitSpacing.xs),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            DayNumberBadge(
                dayOfMonth = date.dayOfMonth,
                isToday = isToday,
                isSelected = isSelected,
                isOutsideMonth = isOutsideMonth,
            )
            DayTaskIndicators(tasks = tasks)
        }
    }
}

@Composable
private fun DayNumberBadge(
    dayOfMonth: Int,
    isToday: Boolean,
    isSelected: Boolean,
    isOutsideMonth: Boolean,
) {
    val v2Colors = OrbitTheme.v2Colors
    val pillShape = RoundedCornerShape(OrbitRadius.pill)
    val containerColor =
        when {
            isSelected -> v2Colors.accent
            isToday -> v2Colors.accent.copy(alpha = TODAY_BADGE_ALPHA)
            else -> Color.Transparent
        }
    val textColor =
        when {
            isSelected -> v2Colors.onAccent
            isToday -> v2Colors.accent
            isOutsideMonth -> v2Colors.muted.copy(alpha = OUTSIDE_MONTH_ALPHA)
            else -> v2Colors.ink
        }
    val border =
        if (isToday && !isSelected) {
            BorderStroke(width = TodayRingWidth, color = v2Colors.accent)
        } else {
            null
        }

    Surface(
        shape = pillShape,
        color = containerColor,
        contentColor = textColor,
        border = border,
    ) {
        Box(
            modifier =
                Modifier
                    .defaultMinSize(minWidth = DayBadgeMinSize, minHeight = DayBadgeMinSize)
                    .padding(horizontal = OrbitSpacing.xs),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = dayOfMonth.toString(),
                style = MaterialTheme.typography.labelLarge,
                fontWeight =
                    when {
                        isSelected || isToday -> FontWeight.SemiBold
                        isOutsideMonth -> FontWeight.Normal
                        else -> FontWeight.Medium
                    },
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun DayTaskIndicators(tasks: List<Task>) {
    val v2Colors = OrbitTheme.v2Colors
    Box(
        modifier = Modifier.heightIn(min = DayIndicatorMinHeight),
        contentAlignment = Alignment.Center,
    ) {
        if (tasks.isEmpty()) {
            Spacer(modifier = Modifier.height(DayIndicatorMinHeight))
        } else if (tasks.size <= MAX_DAY_DOTS) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(DayDotSpacing),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                tasks.forEach { task ->
                    OrbitColorDot(
                        color = task.status.statusColor(),
                        size = DayDotSize,
                    )
                }
            }
        } else {
            Row(
                horizontalArrangement = Arrangement.spacedBy(DayDotSpacing),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                tasks.take(OVERFLOW_VISIBLE_DOTS).forEach { task ->
                    OrbitColorDot(
                        color = task.status.statusColor(),
                        size = DayDotSize,
                    )
                }
                Text(
                    text = "+${tasks.size - OVERFLOW_VISIBLE_DOTS}",
                    style = MaterialTheme.typography.labelSmall,
                    fontWeight = FontWeight.SemiBold,
                    color = v2Colors.accent,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
internal fun SelectedDayHeader(
    state: CalendarUiState,
    locale: Locale,
    taskCount: Int,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    val formattedDate = state.selectedDate.takeIf { it != LocalDate.MIN }?.format(locale).orEmpty()

    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(SelectedHeaderTextSpacing),
        ) {
            Text(
                text = stringResource(R.string.calendar_selected_day),
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.SemiBold,
                color = v2Colors.accent,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (formattedDate.isNotBlank()) {
                Text(
                    text = formattedDate,
                    style = MaterialTheme.typography.titleMedium,
                    color = v2Colors.ink,
                    maxLines = WEEKDAY_MAX_LINES,
                    softWrap = true,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        OrbitStatusPill(
            text = pluralStringResource(R.plurals.calendar_tasks_count, taskCount, taskCount),
            color = if (taskCount > 0) v2Colors.accent else v2Colors.muted,
        )
    }
}

@Composable
internal fun EmptyDayCard(
    state: CalendarUiState,
    locale: Locale,
) {
    val v2Colors = OrbitTheme.v2Colors
    OrbitGlassPanel(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("calendar-empty-day"),
        padding = 0.dp,
    ) {
        SelectedDayHeader(
            state = state,
            locale = locale,
            taskCount = 0,
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.lg,
                    vertical = OrbitSpacing.sm,
                ),
        )
        OrbitHairlineDivider()
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(OrbitSpacing.lg),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            Text(
                text = stringResource(R.string.calendar_empty_day),
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.ink,
            )
            Text(
                text = stringResource(R.string.calendar_empty_day_hint),
                style = MaterialTheme.typography.bodySmall,
                color = v2Colors.muted,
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
    modifier: Modifier = Modifier,
) {
    WorkspaceTaskRow(
        task = task,
        onClick = { onTaskSelected(task.id) },
        modifier = modifier,
        pending = pending,
        online = online,
        trailingAction = {
            OrbitIconButton(
                icon = OrbitIcons.CalendarEdit,
                contentDescription = stringResource(R.string.calendar_move_task),
                onClick = { onRequestMove(task.id) },
                enabled = online && !pending,
                tint = OrbitTheme.v2Colors.accent,
                modifier = Modifier.testTag("calendar-move-${task.id}"),
            )
        },
    )
}

@Composable
internal fun TimelineDayHeader(
    day: CalendarDay,
    selected: Boolean,
    isToday: Boolean,
    locale: Locale,
    onClick: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val formatted = day.date.format(locale)
    val taskCount = day.tasks.size
    val tasksCountText = pluralStringResource(R.plurals.calendar_tasks_count, taskCount, taskCount)
    val description =
        stringResource(
            when {
                isToday && selected -> R.string.calendar_day_today_selected_description
                selected -> R.string.calendar_day_selected_description
                isToday -> R.string.calendar_day_today_description
                else -> R.string.calendar_day_description
            },
            formatted,
            tasksCountText,
        )
    val headerBackground =
        when {
            selected -> v2Colors.accent.copy(alpha = SELECTED_CELL_ALPHA)
            isToday -> v2Colors.accent.copy(alpha = TODAY_CELL_ALPHA)
            else -> Color.Transparent
        }
    val badgeShape = RoundedCornerShape(OrbitRadius.pill)
    val badgeColor =
        when {
            selected -> v2Colors.accent
            isToday -> v2Colors.accent.copy(alpha = TODAY_BADGE_ALPHA)
            else -> v2Colors.inputFill
        }
    val badgeTextColor =
        when {
            selected -> v2Colors.onAccent
            isToday -> v2Colors.accent
            else -> v2Colors.ink
        }

    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = MinTouchTarget)
                .background(headerBackground)
                .testTag("calendar-day-${day.date}")
                .selectable(selected = selected, role = Role.Button, onClick = onClick)
                .semantics { contentDescription = description }
                .padding(horizontal = OrbitSpacing.lg, vertical = OrbitSpacing.md),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
    ) {
        Surface(
            shape = badgeShape,
            color = badgeColor,
            contentColor = badgeTextColor,
            border =
                if (isToday && !selected) {
                    BorderStroke(width = TodayRingWidth, color = v2Colors.accent)
                } else {
                    null
                },
        ) {
            Box(
                modifier =
                    Modifier
                        .defaultMinSize(
                            minWidth = TimelineDayBadgeMinSize,
                            minHeight = TimelineDayBadgeMinSize,
                        )
                        .padding(horizontal = OrbitSpacing.xs),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = day.date.dayOfMonth.toString(),
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                )
            }
        }
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(SelectedHeaderTextSpacing),
        ) {
            Text(
                text = day.date.dayOfWeek.getDisplayName(TextStyle.FULL, locale),
                style = MaterialTheme.typography.titleMedium,
                color = if (selected || isToday) v2Colors.accent else v2Colors.ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text = formatted,
                style = MaterialTheme.typography.bodySmall,
                color = v2Colors.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        OrbitStatusPill(
            text = tasksCountText,
            color = if (taskCount > 0) v2Colors.accent else v2Colors.muted,
        )
    }
}

@Composable
internal fun TimelineEmptyPeriod() {
    OrbitEmptyState(
        title = stringResource(R.string.calendar_no_tasks_timeline),
        message = stringResource(R.string.calendar_empty_day_hint),
        icon = OrbitIcons.Calendar,
    )
}

private fun Modifier.leftHairline(
    enabled: Boolean,
    color: Color,
): Modifier =
    if (!enabled) {
        this
    } else {
        drawBehind {
            val strokePx = HairlineWidth.toPx()
            val x = strokePx * HALF
            drawLine(
                color = color,
                start = Offset(x = x, y = 0f),
                end = Offset(x = x, y = size.height),
                strokeWidth = strokePx,
            )
        }
    }
