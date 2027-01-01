package click.orbittodo.android.feature.calendar

import android.text.format.DateFormat
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitAlertDialog
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGhostButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitSegmentedControl
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitCalendarSkeleton
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import kotlinx.coroutines.delay
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

private val MinTouchTarget = 48.dp
private val HairlineWidth = 1.dp
private val PeriodPillInnerSpacing = 2.dp
private val PeriodStackWidthThreshold = 260.dp
private val AddIconSize = 20.dp
private const val LARGE_FONT_SCALE_THRESHOLD = 1.3f
private const val DISABLED_CONTENT_ALPHA = 0.6f
private const val PERIOD_TITLE_MAX_LINES = 2
private const val HEADER_DATE_SKELETON = "EEEMMMd"
private const val MONTH_YEAR_PATTERN = "MMMM yyyy"
private const val WEEK_START_PATTERN = "d MMM"
private const val WEEK_END_PATTERN = "d MMM yyyy"

private val CALENDAR_MODE_ORDER =
    listOf(
        CalendarMode.Week,
        CalendarMode.Month,
        CalendarMode.Timeline,
    )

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

    Box(modifier = modifier.fillMaxSize()) {
        CalendarBody(
            state = state,
            locale = locale,
            onModeSelected = onModeSelected,
            onPreviousPeriod = onPreviousPeriod,
            onNextPeriod = onNextPeriod,
            onToday = onToday,
            onDateSelected = onDateSelected,
            onTaskSelected = onTaskSelected,
            onCreateForDay = onCreateForDay,
            onRequestMove = onRequestMove,
            onRefresh = onRefresh,
        )

        state.movingTask?.let { moving ->
            MoveTaskSheet(
                task = moving,
                zone = zone,
                fallbackDate = state.selectedDate,
                online = state.online,
                pending = moving.id in state.pendingIds,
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
private fun CalendarBody(
    state: CalendarUiState,
    locale: Locale,
    onModeSelected: (CalendarMode) -> Unit,
    onPreviousPeriod: () -> Unit,
    onNextPeriod: () -> Unit,
    onToday: () -> Unit,
    onDateSelected: (LocalDate) -> Unit,
    onTaskSelected: (String) -> Unit,
    onCreateForDay: (String) -> Unit,
    onRequestMove: (String) -> Unit,
    onRefresh: () -> Unit,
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
    val showBanners = !state.online || state.stale || (state.incomplete && !state.initialLoading)

    LazyColumn(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag(modeTag),
        contentPadding =
            PaddingValues(
                horizontal = OrbitSpacing.md,
                vertical = OrbitSpacing.sm,
            ),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        item(key = "header") {
            OrbitCompactHeader(
                title = stringResource(R.string.calendar_title),
                subtitle = headerDateSubtitle(state, locale),
                actions = {
                    OrbitIconButton(
                        icon = OrbitIcons.Refresh,
                        contentDescription = stringResource(R.string.calendar_refresh),
                        onClick = onRefresh,
                        enabled = state.query != null,
                        modifier = Modifier.testTag("calendar-refresh"),
                    )
                },
            )
        }

        if (showBanners) {
            item(key = "banners") {
                CalendarBanners(
                    state = state,
                    onRefresh = onRefresh,
                )
            }
        }

        if (state.initialLoading) {
            item(key = "loading") {
                CalendarLoading()
            }
        } else if (unavailable) {
            item(key = "unavailable-toolbar") {
                CalendarSurfacePanel(
                    state = state,
                    locale = locale,
                    onModeSelected = onModeSelected,
                    onPreviousPeriod = onPreviousPeriod,
                    onNextPeriod = onNextPeriod,
                    onToday = onToday,
                    onCreateForDay = onCreateForDay,
                )
            }
        } else if (state.mode == CalendarMode.Timeline) {
            item(key = "timeline-toolbar") {
                CalendarSurfacePanel(
                    state = state,
                    locale = locale,
                    onModeSelected = onModeSelected,
                    onPreviousPeriod = onPreviousPeriod,
                    onNextPeriod = onNextPeriod,
                    onToday = onToday,
                    onCreateForDay = onCreateForDay,
                )
            }
            val timelineDays =
                state.days.filter { day ->
                    day.tasks.isNotEmpty() || day.date == state.selectedDate
                }
            if (timelineDays.isEmpty()) {
                item(key = "timeline-empty") {
                    TimelineEmptyPeriod()
                }
            } else {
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
            }
        } else {
            item(key = "calendar-panel") {
                CalendarSurfacePanel(
                    state = state,
                    locale = locale,
                    onModeSelected = onModeSelected,
                    onPreviousPeriod = onPreviousPeriod,
                    onNextPeriod = onNextPeriod,
                    onToday = onToday,
                    onCreateForDay = onCreateForDay,
                    gridContent = {
                        OrbitHairlineDivider()
                        if (state.mode == CalendarMode.Month) {
                            MonthGridContent(
                                state = state,
                                rows = monthRows(state),
                                activeMonth = displayedMonth(state),
                                tasksByDate = tasksByDate,
                                locale = locale,
                                onDateSelected = onDateSelected,
                            )
                        } else {
                            WeekGridContent(
                                state = state,
                                tasksByDate = tasksByDate,
                                locale = locale,
                                onDateSelected = onDateSelected,
                            )
                        }
                    },
                )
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
private fun CalendarSurfacePanel(
    state: CalendarUiState,
    locale: Locale,
    onModeSelected: (CalendarMode) -> Unit,
    onPreviousPeriod: () -> Unit,
    onNextPeriod: () -> Unit,
    onToday: () -> Unit,
    onCreateForDay: (String) -> Unit,
    gridContent: (@Composable () -> Unit)? = null,
) {
    val prefill = state.prefillDay ?: state.selectedDate.takeIf { it != LocalDate.MIN }?.toString()
    val canCreate = state.online && state.pendingIds.isEmpty() && prefill != null
    val enlarged = LocalDensity.current.fontScale >= LARGE_FONT_SCALE_THRESHOLD
    val addAction: @Composable () -> Unit = {
        CalendarAddButton(
            enabled = canCreate,
            onClick = { prefill?.let(onCreateForDay) },
            modifier = Modifier.testTag("calendar-add"),
        )
    }

    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = 0.dp,
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = OrbitSpacing.md, vertical = OrbitSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        ) {
            CalendarPeriodBar(
                state = state,
                locale = locale,
                onPreviousPeriod = onPreviousPeriod,
                onNextPeriod = onNextPeriod,
                onToday = onToday,
                trailingAction = if (enlarged) addAction else null,
            )
            CalendarModeAndAddBar(
                selected = state.mode,
                onModeSelected = onModeSelected,
                trailingAction = if (enlarged) null else addAction,
            )
        }
        gridContent?.invoke()
    }
}

@Composable
private fun CalendarPeriodBar(
    state: CalendarUiState,
    locale: Locale,
    onPreviousPeriod: () -> Unit,
    onNextPeriod: () -> Unit,
    onToday: () -> Unit,
    trailingAction: (@Composable () -> Unit)?,
) {
    val title = periodLabel(state, locale)
    val fontScale = LocalDensity.current.fontScale

    BoxWithConstraints(modifier = Modifier.fillMaxWidth()) {
        val stackTitle = maxWidth < PeriodStackWidthThreshold || fontScale >= LARGE_FONT_SCALE_THRESHOLD
        if (stackTitle) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            ) {
                PeriodNavPill(
                    onPreviousPeriod = onPreviousPeriod,
                    onToday = onToday,
                    onNextPeriod = onNextPeriod,
                )
                Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    PeriodTitleText(
                        title = title,
                        textAlign = TextAlign.Start,
                        modifier = Modifier.weight(1f),
                    )
                    trailingAction?.invoke()
                }
            }
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            ) {
                PeriodNavPill(
                    onPreviousPeriod = onPreviousPeriod,
                    onToday = onToday,
                    onNextPeriod = onNextPeriod,
                )
                if (title.isNotBlank()) {
                    PeriodTitleText(
                        title = title,
                        textAlign = TextAlign.End,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

@Composable
private fun PeriodNavPill(
    onPreviousPeriod: () -> Unit,
    onToday: () -> Unit,
    onNextPeriod: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val pillShape = RoundedCornerShape(OrbitRadius.pill)
    val trackColor = if (solidSurface) v2Colors.surfaceSolid else v2Colors.shellFill
    val todayFill = if (solidSurface) v2Colors.surfaceSolid else v2Colors.inputFill

    Surface(
        shape = pillShape,
        color = trackColor,
        border = BorderStroke(width = HairlineWidth, color = v2Colors.border),
    ) {
        Row(
            modifier = Modifier.padding(OrbitSpacing.xs),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(PeriodPillInnerSpacing),
        ) {
            OrbitIconButton(
                icon = OrbitIcons.ChevronLeft,
                contentDescription = stringResource(R.string.calendar_previous_period),
                onClick = onPreviousPeriod,
                modifier = Modifier.testTag("calendar-previous"),
            )
            Surface(
                modifier =
                    Modifier
                        .heightIn(min = MinTouchTarget)
                        .widthIn(min = MinTouchTarget)
                        .clip(pillShape)
                        .clickable(role = Role.Button, onClick = onToday)
                        .testTag("calendar-today"),
                shape = pillShape,
                color = todayFill,
                contentColor = v2Colors.ink,
                border = BorderStroke(width = HairlineWidth, color = v2Colors.border),
            ) {
                Box(
                    modifier =
                        Modifier.padding(
                            horizontal = OrbitSpacing.md,
                            vertical = OrbitSpacing.xs,
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = stringResource(R.string.calendar_today),
                        style = MaterialTheme.typography.labelLarge,
                        color = v2Colors.ink,
                        maxLines = PERIOD_TITLE_MAX_LINES,
                        softWrap = true,
                        textAlign = TextAlign.Center,
                    )
                }
            }
            OrbitIconButton(
                icon = OrbitIcons.ChevronRight,
                contentDescription = stringResource(R.string.calendar_next_period),
                onClick = onNextPeriod,
                modifier = Modifier.testTag("calendar-next"),
            )
        }
    }
}

@Composable
private fun PeriodTitleText(
    title: String,
    textAlign: TextAlign,
    modifier: Modifier = Modifier,
) {
    Text(
        text = title,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.SemiBold,
        color = OrbitTheme.v2Colors.ink,
        textAlign = textAlign,
        maxLines = PERIOD_TITLE_MAX_LINES,
        softWrap = true,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier,
    )
}

@Composable
private fun CalendarModeAndAddBar(
    selected: CalendarMode,
    onModeSelected: (CalendarMode) -> Unit,
    trailingAction: (@Composable () -> Unit)?,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        OrbitSegmentedControl(
            options = CALENDAR_MODE_ORDER,
            selected = selected,
            onSelected = onModeSelected,
            label = { mode ->
                when (mode) {
                    CalendarMode.Week -> stringResource(R.string.calendar_mode_week)
                    CalendarMode.Month -> stringResource(R.string.calendar_mode_month)
                    CalendarMode.Timeline -> stringResource(R.string.calendar_mode_timeline)
                }
            },
            modifier = Modifier.weight(1f),
            optionModifier = { mode ->
                Modifier.testTag("calendar-mode-${mode.name.lowercase(Locale.ROOT)}")
            },
        )
        trailingAction?.invoke()
    }
}

@Composable
private fun CalendarAddButton(
    enabled: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val addLabel = stringResource(R.string.calendar_add_task)
    val controlShape = RoundedCornerShape(OrbitRadius.control)
    val backgroundModifier =
        if (enabled && !solidSurface) {
            Modifier.background(
                brush = Brush.horizontalGradient(listOf(v2Colors.actionStart, v2Colors.actionEnd)),
                shape = controlShape,
            )
        } else {
            Modifier
        }
    val containerColor =
        when {
            !enabled -> v2Colors.border
            solidSurface -> v2Colors.accent
            else -> Color.Transparent
        }
    val contentColor =
        if (enabled) {
            v2Colors.onAccent
        } else {
            v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
        }

    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier =
            modifier
                .sizeIn(minWidth = MinTouchTarget, minHeight = MinTouchTarget)
                .then(backgroundModifier)
                .semantics { contentDescription = addLabel },
        shape = controlShape,
        color = containerColor,
        contentColor = contentColor,
    ) {
        Box(
            modifier = Modifier.size(MinTouchTarget),
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = OrbitIcons.Plus,
                contentDescription = null,
                modifier = Modifier.size(AddIconSize),
            )
        }
    }
}

@Composable
private fun CalendarBanners(
    state: CalendarUiState,
    onRefresh: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm)) {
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
    val title = stringResource(R.string.calendar_incomplete_title)
    val detail = errorMessage ?: stringResource(R.string.calendar_incomplete_message)
    OrbitStatusBanner(
        message = "$title — $detail",
        tone = OrbitBannerTone.WARNING,
        modifier = Modifier.testTag("calendar-incomplete"),
        action = {
            OrbitGhostButton(
                text = stringResource(R.string.calendar_retry),
                onClick = onRefresh,
                contentColor = OrbitTheme.semanticColors.givenUp,
                modifier = Modifier.testTag("calendar-retry"),
            )
        },
    )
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
    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = 0.dp,
    ) {
        TimelineDayHeader(
            day = day,
            selected = day.date == state.selectedDate,
            isToday = day.date == state.today,
            locale = locale,
            onClick = { onDateSelected(day.date) },
        )
        if (day.tasks.isNotEmpty()) {
            OrbitHairlineDivider()
            day.tasks.forEachIndexed { index, task ->
                CalendarTaskRow(
                    task = task,
                    pending = task.id in state.pendingIds,
                    online = state.online,
                    onTaskSelected = onTaskSelected,
                    onRequestMove = onRequestMove,
                )
                if (index < day.tasks.lastIndex) {
                    OrbitHairlineDivider()
                }
            }
        }
    }
}

@Composable
private fun CalendarLoading() {
    val loadingLabel = stringResource(R.string.calendar_loading)
    OrbitCalendarSkeleton(
        modifier =
            Modifier
                .testTag("calendar-loading")
                .semantics { contentDescription = loadingLabel },
    )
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
        EmptyDayCard(
            state = state,
            locale = locale,
        )
        return
    }

    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = 0.dp,
    ) {
        SelectedDayHeader(
            state = state,
            locale = locale,
            taskCount = sorted.size,
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.lg,
                    vertical = OrbitSpacing.sm,
                ),
        )
        OrbitHairlineDivider()
        sorted.forEachIndexed { index, task ->
            CalendarTaskRow(
                task = task,
                pending = task.id in state.pendingIds,
                online = state.online,
                onTaskSelected = onTaskSelected,
                onRequestMove = onRequestMove,
            )
            if (index < sorted.lastIndex) {
                OrbitHairlineDivider()
            }
        }
        Spacer(modifier = Modifier.height(OrbitSpacing.xs))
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
    OrbitAlertDialog(
        onDismissRequest = onDismissMoveError,
        title = stringResource(R.string.calendar_move_error_title),
        message = message,
        confirmLabel = stringResource(R.string.calendar_dismiss),
        onConfirm = onDismissMoveError,
        modifier = Modifier.testTag("calendar-move-error"),
        confirmModifier = Modifier.testTag("calendar-move-error-dismiss"),
    )
}

private fun monthRows(state: CalendarUiState): List<List<CalendarDay>> {
    if (state.days.isEmpty()) return emptyList()
    return state.days.chunked(DAYS_IN_WEEK)
}

private fun displayedMonth(state: CalendarUiState): YearMonth? {
    val start = state.visibleStart
    if (start == LocalDate.MIN) return null
    return YearMonth.from(start.plusDays(DAYS_IN_WEEK - 1L))
}

private fun headerDateSubtitle(
    state: CalendarUiState,
    locale: Locale,
): String? {
    val anchorDate =
        state.today.takeIf { it != LocalDate.MIN }
            ?: state.selectedDate.takeIf { it != LocalDate.MIN }
            ?: return null
    val pattern =
        runCatching { DateFormat.getBestDateTimePattern(locale, HEADER_DATE_SKELETON) }
            .getOrNull()
    val formatted =
        if (!pattern.isNullOrBlank()) {
            runCatching { DateTimeFormatter.ofPattern(pattern, locale).format(anchorDate) }
                .getOrElse { anchorDate.format(locale, FormatStyle.MEDIUM) }
        } else {
            anchorDate.format(locale, FormatStyle.MEDIUM)
        }
    return formatted.capitalizeFirst(locale)
}

private fun periodLabel(
    state: CalendarUiState,
    locale: Locale,
): String {
    val start = state.visibleStart
    val end = state.visibleEnd
    if (start == LocalDate.MIN || end == LocalDate.MIN) return ""
    return when (state.mode) {
        CalendarMode.Month, CalendarMode.Timeline -> {
            DateTimeFormatter
                .ofPattern(MONTH_YEAR_PATTERN, locale)
                .format(start.plusDays(DAYS_IN_WEEK - 1L))
                .capitalizeFirst(locale)
        }
        CalendarMode.Week -> {
            val first = DateTimeFormatter.ofPattern(WEEK_START_PATTERN, locale).format(start)
            val last = DateTimeFormatter.ofPattern(WEEK_END_PATTERN, locale).format(end)
            "$first – $last"
        }
    }
}

private fun String.capitalizeFirst(locale: Locale): String =
    replaceFirstChar { ch ->
        if (ch.isLowerCase()) ch.titlecase(locale) else ch.toString()
    }

internal fun safeZone(zoneId: String): ZoneId = runCatching { ZoneId.of(zoneId) }.getOrDefault(ZoneId.systemDefault())

internal fun LocalDate.format(
    locale: Locale,
    style: FormatStyle = FormatStyle.MEDIUM,
): String = format(DateTimeFormatter.ofLocalizedDate(style).withLocale(locale))
