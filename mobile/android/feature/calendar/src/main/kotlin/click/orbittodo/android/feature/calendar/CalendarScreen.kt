package click.orbittodo.android.feature.calendar

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.ChevronLeft
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

@Composable
internal fun CalendarScreenRoute(
    onTask: (String) -> Unit,
    onCreateForDay: (String) -> Unit,
    onEditTask: (String) -> Unit,
    viewModel: CalendarViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val lifecycleOwner = LocalLifecycleOwner.current
    var skipNextResume by
        remember(lifecycleOwner) {
            mutableStateOf(!lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
        }

    DisposableEffect(lifecycleOwner) {
        val observer =
            LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_RESUME) {
                    if (skipNextResume) {
                        skipNextResume = false
                    } else {
                        viewModel.onResume()
                    }
                }
            }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(state.zoneId, state.today) {
        while (true) {
            delay(viewModel.millisUntilNextLocalMidnight())
            viewModel.onForegroundTick()
        }
    }

    CalendarContent(
        state = state,
        onModeSelected = viewModel::onModeSelected,
        onPreviousPeriod = viewModel::onPreviousPeriod,
        onNextPeriod = viewModel::onNextPeriod,
        onToday = viewModel::onToday,
        onDateSelected = viewModel::onDateSelected,
        onTaskSelected = onTask,
        onCreateForDay = onCreateForDay,
        onMoveTask = viewModel::onTaskMovedToDate,
        onEditTask = { taskId ->
            viewModel.onMoveTaskDismissed()
            onEditTask(taskId)
        },
        onRequestMove = viewModel::onTaskMoveRequested,
        onRefresh = viewModel::onRefresh,
        onDismissMoveError = viewModel::onMoveErrorDismissed,
        onDismissMoveTask = viewModel::onMoveTaskDismissed,
    )
}

@Composable
internal fun CalendarContent(
    state: CalendarUiState,
    onModeSelected: (CalendarMode) -> Unit,
    onPreviousPeriod: () -> Unit,
    onNextPeriod: () -> Unit,
    onToday: () -> Unit,
    onDateSelected: (LocalDate) -> Unit,
    onTaskSelected: (String) -> Unit,
    onCreateForDay: (String) -> Unit,
    onMoveTask: (String, LocalDate) -> Unit,
    onEditTask: (String) -> Unit,
    onRefresh: () -> Unit,
    onDismissMoveError: () -> Unit,
    modifier: Modifier = Modifier,
    onRequestMove: (String) -> Unit = {},
    onDismissMoveTask: () -> Unit = {},
) {
    val zone = remember(state.zoneId) { safeZone(state.zoneId) }
    val locale = LocalConfiguration.current.locales[0]
    Box(
        modifier =
            modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background),
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxSize()
                    .padding(horizontal = 12.dp, vertical = 6.dp),
        ) {
            CalendarTopBar(
                state = state,
                onRefresh = onRefresh,
                onCreateForDay = onCreateForDay,
            )
            CalendarPeriodBar(
                state = state,
                locale = locale,
                onPreviousPeriod = onPreviousPeriod,
                onNextPeriod = onNextPeriod,
                onToday = onToday,
            )
            CalendarModeBar(
                selected = state.mode,
                onModeSelected = onModeSelected,
            )
            CalendarBanners(
                state = state,
                onRefresh = onRefresh,
            )
            CalendarBody(
                state = state,
                locale = locale,
                onDateSelected = onDateSelected,
                onTaskSelected = onTaskSelected,
                onRequestMove = onRequestMove,
            )
        }

        state.movingTask?.let { moving ->
            MoveTaskSheet(
                task = moving,
                zone = zone,
                fallbackDate = state.selectedDate,
                online = state.online,
                onMove = { date -> onMoveTask(moving.id, date) },
                onEdit = { onEditTask(moving.id) },
                onDismiss = onDismissMoveTask,
            )
        }
    }

    if (state.showMoveError && state.error != null) {
        CalendarMoveErrorDialog(
            state = state,
            onDismissMoveError = onDismissMoveError,
        )
    }
}

@Composable
private fun CalendarTopBar(
    state: CalendarUiState,
    onRefresh: () -> Unit,
    onCreateForDay: (String) -> Unit,
) {
    val prefill = state.prefillDay ?: state.selectedDate.takeIf { it != LocalDate.MIN }?.toString()
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(
            text = stringResource(R.string.calendar_title),
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onBackground,
            modifier = Modifier.weight(1f),
        )
        IconButton(
            onClick = onRefresh,
            enabled = state.query != null,
            modifier =
                Modifier
                    .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                    .testTag("calendar-refresh"),
        ) {
            Icon(
                imageVector = Icons.Outlined.Refresh,
                contentDescription = stringResource(R.string.calendar_refresh),
            )
        }
        OrbitPrimaryButton(
            text = stringResource(R.string.calendar_add_task),
            onClick = { prefill?.let(onCreateForDay) },
            enabled = state.online && prefill != null,
            modifier = Modifier.testTag("calendar-add"),
        )
    }
}

@Composable
private fun CalendarPeriodBar(
    state: CalendarUiState,
    locale: Locale,
    onPreviousPeriod: () -> Unit,
    onNextPeriod: () -> Unit,
    onToday: () -> Unit,
) {
    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val fontScale = LocalDensity.current.fontScale
        val compactToday = maxWidth < 360.dp || fontScale > 1f
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            IconButton(
                onClick = onPreviousPeriod,
                modifier =
                    Modifier
                        .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                        .testTag("calendar-previous"),
            ) {
                Icon(
                    imageVector = Icons.Outlined.ChevronLeft,
                    contentDescription = stringResource(R.string.calendar_previous_period),
                )
            }
            Text(
                text = periodLabel(state, locale),
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onBackground,
                textAlign = TextAlign.Center,
                modifier = Modifier.weight(1f),
            )
            if (compactToday) {
                IconButton(
                    onClick = onToday,
                    modifier =
                        Modifier
                            .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                            .testTag("calendar-today"),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.CalendarToday,
                        contentDescription = stringResource(R.string.calendar_today),
                    )
                }
            } else {
                TextButton(
                    onClick = onToday,
                    modifier =
                        Modifier
                            .heightIn(min = 48.dp)
                            .testTag("calendar-today"),
                ) {
                    Text(text = stringResource(R.string.calendar_today))
                }
            }
            IconButton(
                onClick = onNextPeriod,
                modifier =
                    Modifier
                        .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                        .testTag("calendar-next"),
            ) {
                Icon(
                    imageVector = Icons.Outlined.ChevronRight,
                    contentDescription = stringResource(R.string.calendar_next_period),
                )
            }
        }
    }
}

@Composable
private fun CalendarModeBar(
    selected: CalendarMode,
    onModeSelected: (CalendarMode) -> Unit,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        CalendarMode.entries.forEach { mode ->
            val label =
                when (mode) {
                    CalendarMode.Month -> stringResource(R.string.calendar_mode_month)
                    CalendarMode.Week -> stringResource(R.string.calendar_mode_week)
                    CalendarMode.Timeline -> stringResource(R.string.calendar_mode_timeline)
                }
            ModeChip(
                label = label,
                selected = selected == mode,
                tag = "calendar-mode-${mode.name.lowercase(Locale.ROOT)}",
                onClick = { onModeSelected(mode) },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun ModeChip(
    label: String,
    selected: Boolean,
    tag: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MaterialTheme.colorScheme
    Surface(
        modifier =
            modifier
                .heightIn(min = 48.dp)
                .selectable(selected = selected, role = Role.Tab, onClick = onClick)
                .testTag(tag),
        shape = RoundedCornerShape(10.dp),
        color = if (selected) colors.primaryContainer else colors.surface,
        contentColor = if (selected) colors.onPrimaryContainer else colors.onSurfaceVariant,
        border =
            BorderStroke(
                width = 1.dp,
                color = if (selected) colors.primary else OrbitTheme.semanticColors.borderSubtle,
            ),
    ) {
        Box(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .padding(horizontal = 4.dp, vertical = 6.dp),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                textAlign = TextAlign.Center,
            )
        }
    }
}

@Composable
private fun CalendarBanners(
    state: CalendarUiState,
    onRefresh: () -> Unit,
) {
    Column(
        modifier = Modifier.padding(vertical = 2.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        WorkspaceNotice(
            online = state.online,
            stale = state.stale,
            syncedAt = state.syncedAt,
        )
        if (state.incomplete && !state.initialLoading) {
            IncompleteBanner(
                errorMessage = state.error?.toLocalizedMessage(),
                onRefresh = onRefresh,
            )
        }
    }
}

@Composable
private fun IncompleteBanner(
    errorMessage: String?,
    onRefresh: () -> Unit,
) {
    Surface(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("calendar-incomplete"),
        shape = RoundedCornerShape(12.dp),
        color = OrbitTheme.semanticColors.givenUp.copy(alpha = 0.14f),
        border = BorderStroke(1.dp, OrbitTheme.semanticColors.givenUp.copy(alpha = 0.35f)),
    ) {
        Row(
            modifier = Modifier.padding(start = 10.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = stringResource(R.string.calendar_incomplete_title),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                Text(
                    text = errorMessage ?: stringResource(R.string.calendar_incomplete_message),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            TextButton(
                onClick = onRefresh,
                modifier = Modifier.testTag("calendar-retry"),
            ) {
                Text(text = stringResource(R.string.calendar_retry))
            }
        }
    }
}

@Composable
private fun CalendarBody(
    state: CalendarUiState,
    locale: Locale,
    onDateSelected: (LocalDate) -> Unit,
    onTaskSelected: (String) -> Unit,
    onRequestMove: (String) -> Unit,
) {
    val tasksByDate = remember(state.days) { state.days.associate { it.date to it.tasks } }
    val modeTag =
        when (state.mode) {
            CalendarMode.Month -> "calendar-month"
            CalendarMode.Week -> "calendar-week"
            CalendarMode.Timeline -> "calendar-timeline"
        }
    val unavailable =
        !state.initialLoading &&
            state.incomplete &&
            state.syncedAt == null &&
            state.tasks.isEmpty() &&
            state.days.none { it.tasks.isNotEmpty() }
    LazyColumn(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag(modeTag),
        contentPadding = PaddingValues(bottom = 8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        if (state.initialLoading) {
            item(key = "loading") { CalendarLoading() }
        } else if (!unavailable && state.mode == CalendarMode.Timeline) {
            item(key = "timeline-summary") {
                SelectedDayHeader(
                    state = state,
                    locale = locale,
                    taskCount = tasksByDate.values.sumOf { it.size },
                )
            }
            val timelineDays =
                state.days.filter { day ->
                    day.tasks.isNotEmpty() || day.date == state.selectedDate
                }
            if (timelineDays.isEmpty()) {
                item(key = "timeline-empty") { TimelineEmptyPeriod() }
            }
            items(
                items = timelineDays,
                key = { day -> "timeline-${day.date}" },
            ) { day ->
                TimelineDay(
                    day = day,
                    state = state,
                    locale = locale,
                    onDateSelected = onDateSelected,
                    onTaskSelected = onTaskSelected,
                    onRequestMove = onRequestMove,
                )
            }
        } else if (!unavailable) {
            if (state.mode == CalendarMode.Month) {
                item(key = "month-card") {
                    MonthGridCard(state, tasksByDate, locale, onDateSelected)
                }
            } else {
                item(key = "week") {
                    WeekGrid(
                        state = state,
                        tasksByDate = tasksByDate,
                        locale = locale,
                        onDateSelected = onDateSelected,
                    )
                }
            }
            item(key = "selected-agenda") {
                SelectedDayAgenda(
                    state = state,
                    locale = locale,
                    tasksByDate = tasksByDate,
                    onTaskSelected = onTaskSelected,
                    onRequestMove = onRequestMove,
                )
            }
        }
    }
}

@Composable
private fun MonthGridCard(
    state: CalendarUiState,
    tasksByDate: Map<LocalDate, List<Task>>,
    locale: Locale,
    onDateSelected: (LocalDate) -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = OrbitTheme.semanticColors.surfaceCard,
        contentColor = MaterialTheme.colorScheme.onSurface,
        border = BorderStroke(1.dp, OrbitTheme.semanticColors.borderSubtle),
    ) {
        BoxWithConstraints(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 6.dp),
        ) {
            val gridWidth = maxOf(maxWidth, 336.dp)
            Box(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .horizontalScroll(rememberScrollState()),
            ) {
                Column(
                    modifier =
                        Modifier
                            .widthIn(min = 336.dp)
                            .width(gridWidth)
                            .padding(vertical = 4.dp),
                ) {
                    MonthWeekHeader(state.visibleStart, locale)
                    monthRows(state).forEach { row ->
                        MonthRow(
                            days = row,
                            selectedDate = state.selectedDate,
                            today = state.today,
                            tasksByDate = tasksByDate,
                            locale = locale,
                            onDateSelected = onDateSelected,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun TimelineDay(
    day: CalendarDay,
    state: CalendarUiState,
    locale: Locale,
    onDateSelected: (LocalDate) -> Unit,
    onTaskSelected: (String) -> Unit,
    onRequestMove: (String) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        TimelineDayHeader(
            day = day,
            selected = day.date == state.selectedDate,
            locale = locale,
            onClick = { onDateSelected(day.date) },
        )
        day.tasks.forEach { task ->
            CalendarTaskRow(
                task = task,
                pending = task.id in state.pendingIds,
                online = state.online,
                onTaskSelected = onTaskSelected,
                onRequestMove = onRequestMove,
            )
        }
    }
}

@Composable
private fun CalendarLoading() {
    Column(
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(vertical = 20.dp)
                .testTag("calendar-loading"),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CircularProgressIndicator(
            modifier = Modifier.size(24.dp),
            strokeWidth = 3.dp,
            color = MaterialTheme.colorScheme.primary,
        )
        Text(
            text = stringResource(R.string.calendar_loading),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun SelectedDayAgenda(
    state: CalendarUiState,
    locale: Locale,
    tasksByDate: Map<LocalDate, List<Task>>,
    onTaskSelected: (String) -> Unit,
    onRequestMove: (String) -> Unit,
) {
    val selected = state.selectedDate
    val tasks =
        tasksByDate[selected]
            ?: state.days.firstOrNull { it.date == selected }?.tasks
            ?: emptyList()
    val sorted = remember(tasks) { tasks.sortedWith(compareBy({ it.dueDate }, { it.id })) }
    if (sorted.isEmpty()) {
        EmptyDayCard()
        return
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        SelectedDayHeader(state = state, locale = locale, taskCount = sorted.size)
        sorted.forEach { task ->
            CalendarTaskRow(
                task = task,
                pending = task.id in state.pendingIds,
                online = state.online,
                onTaskSelected = onTaskSelected,
                onRequestMove = onRequestMove,
            )
        }
    }
}

@Composable
private fun CalendarMoveErrorDialog(
    state: CalendarUiState,
    onDismissMoveError: () -> Unit,
) {
    val error = state.error ?: return
    val message =
        if (error is OrbitError.Validation &&
            error.fieldErrors[CalendarViewModel.ERROR_KEY] == CalendarViewModel.ERROR_DST_GAP
        ) {
            stringResource(R.string.calendar_dst_gap_error)
        } else {
            error.toLocalizedMessage()
        }
    AlertDialog(
        onDismissRequest = onDismissMoveError,
        modifier = Modifier.testTag("calendar-move-error"),
        title = { Text(text = stringResource(R.string.calendar_move_error_title)) },
        text = { Text(text = message) },
        confirmButton = {
            TextButton(
                onClick = onDismissMoveError,
                modifier = Modifier.testTag("calendar-move-error-dismiss"),
            ) {
                Text(text = stringResource(R.string.calendar_dismiss))
            }
        },
    )
}

private fun monthRows(state: CalendarUiState): List<List<CalendarDay>> {
    if (state.days.isEmpty()) return emptyList()
    return state.days.chunked(DAYS_IN_WEEK)
}

private fun periodLabel(
    state: CalendarUiState,
    locale: Locale,
): String {
    val start = state.visibleStart
    val end = state.visibleEnd
    if (start == LocalDate.MIN || end == LocalDate.MIN) return ""
    return when (state.mode) {
        CalendarMode.Month, CalendarMode.Timeline ->
            DateTimeFormatter.ofPattern("MMMM yyyy", locale).format(start.plusDays(DAYS_IN_WEEK - 1L))
        CalendarMode.Week -> {
            val first = DateTimeFormatter.ofPattern("d MMM", locale).format(start)
            val last = DateTimeFormatter.ofPattern("d MMM yyyy", locale).format(end)
            "$first – $last"
        }
    }
}

internal fun safeZone(zoneId: String): ZoneId = runCatching { ZoneId.of(zoneId) }.getOrDefault(ZoneId.systemDefault())

internal fun LocalDate.format(
    locale: Locale,
    style: FormatStyle = FormatStyle.MEDIUM,
): String = format(DateTimeFormatter.ofLocalizedDate(style).withLocale(locale))
