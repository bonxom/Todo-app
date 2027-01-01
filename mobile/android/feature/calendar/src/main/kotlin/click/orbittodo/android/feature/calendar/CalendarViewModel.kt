package click.orbittodo.android.feature.calendar

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.ScheduleMoveResult
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.calendarWindow
import click.orbittodo.android.core.model.groupTasksByDueDate
import click.orbittodo.android.core.model.moveTaskToDate
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.TemporalAdjusters
import javax.inject.Inject

enum class CalendarMode {
    Month,
    Week,
    Timeline,
}

data class CalendarDay(
    val date: LocalDate,
    val isToday: Boolean,
    val tasks: List<Task>,
)

data class CalendarUiState(
    val mode: CalendarMode = CalendarMode.Month,
    val zoneId: String = "",
    val today: LocalDate = LocalDate.MIN,
    val selectedDate: LocalDate = LocalDate.MIN,
    val visibleStart: LocalDate = LocalDate.MIN,
    val visibleEnd: LocalDate = LocalDate.MIN,
    val days: List<CalendarDay> = emptyList(),
    val tasks: List<Task> = emptyList(),
    val query: TaskQuery? = null,
    val pendingIds: Set<String> = emptySet(),
    val incomplete: Boolean = false,
    val initialLoading: Boolean = false,
    val refreshing: Boolean = false,
    val stale: Boolean = false,
    val syncedAt: Long? = null,
    val online: Boolean = true,
    val error: OrbitError? = null,
    val prefillDay: String? = null,
    val movingTask: Task? = null,
    val showMoveError: Boolean = false,
)

@HiltViewModel
class CalendarViewModel
    @Inject
    constructor(
        private val repository: WorkspaceRepository,
        private val savedStateHandle: SavedStateHandle,
        private val timeProvider: TimeProvider,
    ) : ViewModel() {
        private val _uiState = MutableStateFlow(initialState())
        val uiState: StateFlow<CalendarUiState> = _uiState.asStateFlow()

        private var observationJob: Job? = null
        private var observedQuery: TaskQuery? = null

        init {
            observeOnline()
            observeQuery(requireNotNull(_uiState.value.query))
            refreshCurrent()
        }

        fun onModeSelected(mode: CalendarMode) {
            val state = _uiState.value
            if (state.mode == mode) return
            savedStateHandle[KEY_MODE] = mode.name
            val anchor =
                when (mode) {
                    CalendarMode.Month, CalendarMode.Timeline -> YearMonth.from(state.selectedDate).atDay(1)
                    CalendarMode.Week -> state.selectedDate
                }
            rebuild(mode = mode, selected = state.selectedDate, anchor = anchor)
        }

        fun onPreviousPeriod() {
            rebuildShifted(-1)
        }

        fun onNextPeriod() {
            rebuildShifted(1)
        }

        fun onToday() {
            val today = localToday()
            val state = _uiState.value
            savedStateHandle[KEY_SELECTED] = today.toString()
            val anchor =
                when (state.mode) {
                    CalendarMode.Month, CalendarMode.Timeline -> YearMonth.from(today).atDay(1)
                    CalendarMode.Week -> today
                }
            rebuild(mode = state.mode, selected = today, anchor = anchor)
        }

        fun onDateSelected(date: LocalDate) {
            savedStateHandle[KEY_SELECTED] = date.toString()
            _uiState.update { it.copy(selectedDate = date, prefillDay = date.toString()) }
        }

        fun onZoneChanged() {
            val state = _uiState.value
            val newZone = currentZone()
            val today = localToday(newZone)
            val selected =
                when {
                    state.selectedDate == LocalDate.MIN -> today
                    state.selectedDate == state.today -> today
                    else -> state.selectedDate
                }
            savedStateHandle[KEY_SELECTED] = selected.toString()
            val anchor =
                when (state.mode) {
                    CalendarMode.Month, CalendarMode.Timeline -> YearMonth.from(selected).atDay(1)
                    CalendarMode.Week -> selected
                }
            rebuild(
                mode = state.mode,
                selected = selected,
                anchor = anchor,
                zoneOverride = newZone.id,
                todayOverride = today,
            )
        }

        fun onResume() {
            if (handleTimeOrZoneChange()) return
            refreshCurrent()
        }

        fun onForegroundTick() {
            handleTimeOrZoneChange()
        }

        fun onRefresh() {
            refreshCurrent()
        }

        fun millisUntilNextLocalMidnight(): Long {
            val zone = currentZone()
            val nowMillis = timeProvider.nowEpochMillis()
            val localDate = Instant.ofEpochMilli(nowMillis).atZone(zone).toLocalDate()
            val nextMidnight = localDate.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
            return (nextMidnight - nowMillis).coerceAtLeast(1L)
        }

        fun onTaskMoveRequested(taskId: String) {
            val task = _uiState.value.tasks.firstOrNull { it.id == taskId } ?: return
            _uiState.update { it.copy(movingTask = task, showMoveError = false, error = null) }
        }

        fun onTaskMovedToDate(
            taskId: String,
            targetDate: LocalDate,
        ) {
            val state = _uiState.value
            if (!state.online) return
            val task = state.tasks.firstOrNull { it.id == taskId } ?: return
            val zone = zoneOf(state.zoneId)
            val change =
                when (val result = moveTaskToDate(task, targetDate, zone)) {
                    is ScheduleMoveResult.MissingDueDate -> return
                    is ScheduleMoveResult.NonExistentLocalTime -> {
                        _uiState.update {
                            it.copy(
                                movingTask = null,
                                error =
                                    OrbitError.Validation(
                                        message = "",
                                        fieldErrors = mapOf(ERROR_KEY to ERROR_DST_GAP),
                                    ),
                                showMoveError = true,
                            )
                        }
                        return
                    }
                    is ScheduleMoveResult.Updated -> {
                        TaskChange.Edit(
                            id = task.id,
                            before = task,
                            after =
                                task.toDraft().copy(
                                    startDate = result.startDate,
                                    dueDate = result.dueDate,
                                ),
                        )
                    }
                }
            val optimistic =
                task.copy(
                    startDate = change.after.startDate,
                    dueDate = change.after.dueDate,
                )
            _uiState.update { it.copy(movingTask = null, error = null, showMoveError = false) }
            applyVisibleTasks(state.tasks.map { if (it.id == task.id) optimistic else it })
            viewModelScope.launch {
                when (val result = repository.mutate(change)) {
                    is AppResult.Success -> {
                        injectMovedTask(optimistic)
                        refreshAfterMove(targetDate, state.query)
                    }
                    is AppResult.Failure -> {
                        val latest = _uiState.value
                        applyVisibleTasks(latest.tasks.map { if (it.id == task.id) task else it })
                        _uiState.update {
                            it.copy(
                                error = result.error,
                                showMoveError = true,
                                movingTask = null,
                            )
                        }
                    }
                }
            }
        }

        fun onMoveTaskDismissed() {
            _uiState.update { it.copy(movingTask = null) }
        }

        fun onMoveErrorDismissed() {
            _uiState.update { it.copy(error = null, showMoveError = false) }
        }

        private fun observeOnline() {
            viewModelScope.launch {
                repository.online.collect { online -> _uiState.update { it.copy(online = online) } }
            }
        }

        private fun observeQuery(query: TaskQuery) {
            if (observedQuery == query && observationJob != null) return
            observedQuery = query
            observationJob?.cancel()
            observationJob =
                viewModelScope.launch {
                    repository.observeTasks(query).collect { snapshot ->
                        if (_uiState.value.query != query) return@collect
                        val state = _uiState.value
                        val tasks = snapshot.value ?: state.tasks
                        val failed = snapshot.error != null
                        _uiState.update {
                            it.copy(
                                tasks = tasks,
                                pendingIds = snapshot.pendingIds,
                                stale = snapshot.stale,
                                syncedAt = snapshot.syncedAt,
                                initialLoading = snapshot.value == null && snapshot.loading,
                                incomplete = failed,
                                error =
                                    when {
                                        failed -> snapshot.error
                                        it.incomplete -> null
                                        else -> it.error
                                    },
                                refreshing = snapshot.loading && snapshot.value != null,
                            )
                        }
                        applyVisibleTasks(tasks, snapshot.pendingIds)
                    }
                }
        }

        private fun rebuild(
            mode: CalendarMode,
            selected: LocalDate,
            anchor: LocalDate,
            zoneOverride: String? = null,
            todayOverride: LocalDate? = null,
        ) {
            val state = _uiState.value
            val zoneId = zoneOverride ?: currentZone().id
            val today = todayOverride ?: localToday(ZoneId.of(zoneId))
            val bounds = periodBounds(mode, anchor)
            val query = queryFor(zoneId, bounds)
            val sameQuery = query == state.query && zoneId == state.zoneId
            val carriedTasks = if (sameQuery) state.tasks else emptyList()
            _uiState.value =
                state.copy(
                    mode = mode,
                    zoneId = zoneId,
                    today = today,
                    selectedDate = selected,
                    visibleStart = bounds.first,
                    visibleEnd = bounds.second,
                    days = emptyList(),
                    tasks = carriedTasks,
                    query = query,
                    pendingIds = if (sameQuery) state.pendingIds else emptySet(),
                    prefillDay = selected.takeIf { it != LocalDate.MIN }?.toString(),
                    incomplete = if (sameQuery) state.incomplete else false,
                    initialLoading = !sameQuery,
                    refreshing = false,
                    stale = if (sameQuery) state.stale else false,
                    error = if (sameQuery) state.error else null,
                    movingTask = if (sameQuery) state.movingTask else null,
                    showMoveError = if (sameQuery) state.showMoveError else false,
                )
            observeQuery(query)
            if (sameQuery) {
                applyVisibleTasks(carriedTasks)
            }
            refreshCurrent()
        }

        private fun rebuildShifted(delta: Long) {
            val state = _uiState.value
            val anchor =
                when (state.mode) {
                    CalendarMode.Month -> shiftMonthAnchor(state.visibleStart, delta)
                    CalendarMode.Timeline -> YearMonth.from(state.visibleStart).plusMonths(delta).atDay(1)
                    CalendarMode.Week -> state.visibleStart.plusWeeks(delta)
                }
            rebuild(mode = state.mode, selected = state.selectedDate, anchor = anchor)
        }

        private fun shiftMonthAnchor(
            visibleStart: LocalDate,
            delta: Long,
        ): LocalDate {
            val candidate = YearMonth.from(visibleStart)
            val startMonth =
                if (periodBounds(CalendarMode.Month, candidate.atDay(1)).first == visibleStart) {
                    candidate
                } else {
                    candidate.plusMonths(1)
                }
            return startMonth.plusMonths(delta).atDay(1)
        }

        private fun refreshCurrent() {
            val query = _uiState.value.query ?: return
            viewModelScope.launch {
                _uiState.update { it.copy(refreshing = true) }
                repository.refresh(query)
                _uiState.update { it.copy(refreshing = false) }
            }
        }

        private suspend fun refreshAfterMove(
            targetDate: LocalDate,
            previousQuery: TaskQuery?,
        ) {
            val state = _uiState.value
            val targetQuery = queryForTargetDate(targetDate, state.mode)
            previousQuery?.let { repository.refresh(it) }
            if (targetQuery != previousQuery) {
                repository.refresh(targetQuery)
            }
        }

        private fun handleTimeOrZoneChange(): Boolean {
            val state = _uiState.value
            val zone = currentZone()
            val today = localToday(zone)
            if (zone.id != state.zoneId) {
                onZoneChanged()
                return true
            }
            if (today != state.today) {
                if (state.selectedDate == state.today) {
                    savedStateHandle[KEY_SELECTED] = today.toString()
                    val anchor =
                        when (state.mode) {
                            CalendarMode.Month, CalendarMode.Timeline -> YearMonth.from(today).atDay(1)
                            CalendarMode.Week -> today
                        }
                    rebuild(mode = state.mode, selected = today, anchor = anchor)
                } else {
                    _uiState.update { it.copy(today = today) }
                    applyVisibleTasks(state.tasks)
                    refreshCurrent()
                }
                return true
            }
            return false
        }

        private fun injectMovedTask(task: Task) {
            val state = _uiState.value
            val withoutTask = state.tasks.filterNot { it.id == task.id }
            applyVisibleTasks(withoutTask + task)
        }

        private fun applyVisibleTasks(
            tasks: List<Task>,
            pendingIds: Set<String> = _uiState.value.pendingIds,
        ) {
            val state = _uiState.value
            val zone = zoneOf(state.zoneId)
            val window = state.query?.window
            val visible =
                tasks
                    .filter { task -> window == null || task.dueDate?.let(window::contains) == true }
                    .distinctBy(Task::id)
                    .sortedWith(compareBy({ it.dueDate }, { it.id }))
            val grouping = groupTasksByDueDate(visible, zone)
            val dates = dateRange(state.visibleStart, state.visibleEnd)
            val days =
                dates.map { date ->
                    CalendarDay(
                        date = date,
                        isToday = date == state.today,
                        tasks = grouping[date].orEmpty(),
                    )
                }
            _uiState.update { it.copy(tasks = visible, days = days, pendingIds = pendingIds) }
        }

        private fun initialState(): CalendarUiState {
            val zone = currentZone()
            val today = localToday(zone)
            val mode =
                savedStateHandle.get<String>(KEY_MODE)?.let { name ->
                    CalendarMode.entries.firstOrNull { it.name == name }
                } ?: CalendarMode.Month
            val selected =
                savedStateHandle.get<String>(KEY_SELECTED)?.let { raw ->
                    runCatching { LocalDate.parse(raw) }.getOrNull()
                } ?: today
            val anchor =
                when (mode) {
                    CalendarMode.Month, CalendarMode.Timeline -> YearMonth.from(selected).atDay(1)
                    CalendarMode.Week -> selected
                }
            val bounds = periodBounds(mode, anchor)
            return CalendarUiState(
                mode = mode,
                zoneId = zone.id,
                today = today,
                selectedDate = selected,
                visibleStart = bounds.first,
                visibleEnd = bounds.second,
                query = queryFor(zone.id, bounds),
                prefillDay = selected.toString(),
                initialLoading = true,
            )
        }

        private fun currentZone(): ZoneId =
            runCatching { ZoneId.of(timeProvider.defaultZoneId()) }.getOrDefault(ZoneId.systemDefault())

        private fun zoneOf(zoneId: String): ZoneId =
            runCatching { ZoneId.of(zoneId) }.getOrDefault(ZoneId.systemDefault())

        private fun localToday(zone: ZoneId = currentZone()): LocalDate =
            Instant.ofEpochMilli(timeProvider.nowEpochMillis()).atZone(zone).toLocalDate()

        private fun periodBounds(
            mode: CalendarMode,
            anchor: LocalDate,
        ): Pair<LocalDate, LocalDate> =
            when (mode) {
                CalendarMode.Month -> {
                    val month = YearMonth.from(anchor)
                    val start = month.atDay(1).with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
                    val end = month.atEndOfMonth().with(TemporalAdjusters.nextOrSame(DayOfWeek.SUNDAY))
                    start to end
                }
                CalendarMode.Week -> {
                    val start = anchor.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
                    start to start.plusDays(DAYS_IN_WEEK - 1L)
                }
                CalendarMode.Timeline -> {
                    val month = YearMonth.from(anchor)
                    month.atDay(1) to month.atEndOfMonth()
                }
            }

        private fun queryFor(
            zoneId: String,
            bounds: Pair<LocalDate, LocalDate>,
        ): TaskQuery =
            TaskQuery(
                window =
                    calendarWindow(
                        first = bounds.first,
                        after = bounds.second.plusDays(1),
                        zone = ZoneId.of(zoneId),
                    ),
                zoneId = zoneId,
            )

        private fun queryForTargetDate(
            targetDate: LocalDate,
            mode: CalendarMode,
        ): TaskQuery {
            val bounds = periodBounds(mode, targetDate)
            return queryFor(_uiState.value.zoneId.ifBlank { currentZone().id }, bounds)
        }

        private fun dateRange(
            start: LocalDate,
            end: LocalDate,
        ): List<LocalDate> {
            if (start == LocalDate.MIN || end == LocalDate.MIN || end.isBefore(start)) return emptyList()
            val count = end.toEpochDay() - start.toEpochDay() + 1
            return List(count.toInt()) { offset -> start.plusDays(offset.toLong()) }
        }

        companion object {
            const val ERROR_KEY = "schedule"
            const val ERROR_DST_GAP = "dst_gap"
            private const val KEY_MODE = "calendar_mode"
            private const val KEY_SELECTED = "calendar_selected_date"
            private const val DAYS_IN_WEEK = 7
        }
    }
