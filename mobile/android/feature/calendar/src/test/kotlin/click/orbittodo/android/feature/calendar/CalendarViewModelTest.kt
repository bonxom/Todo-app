package click.orbittodo.android.feature.calendar

import androidx.lifecycle.SavedStateHandle
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.model.CalendarWindow
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.calendarWindow
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId

@OptIn(ExperimentalCoroutinesApi::class)
class CalendarViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val hcm = "Asia/Ho_Chi_Minh"

    @Test
    fun monthModeQueriesDisplayedGridIncludingAdjacentMonthCells() =
        runTest {
            val now = Instant.parse("2026-12-15T03:00:00Z")
            val clock = FixedTimeProvider(now, hcm)
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("nov30", "November tail", Instant.parse("2026-11-30T10:00:00Z")),
                            task("dec01", "December first", Instant.parse("2026-12-01T10:00:00Z")),
                            task("dec31", "New Year eve", Instant.parse("2026-12-31T10:00:00Z")),
                            task("jan01", "January head", Instant.parse("2027-01-01T10:00:00Z")),
                            task("feb01", "Next month", Instant.parse("2027-02-01T10:00:00Z")),
                            unscheduled("backlog", "Backlog"),
                        ),
                )
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(CalendarMode.Month, state.mode)
            assertEquals(LocalDate.of(2026, 12, 15), state.selectedDate)
            val expectedStart = LocalDate.of(2026, 11, 30)
            val expectedEnd = LocalDate.of(2027, 1, 3)
            assertEquals(expectedStart, state.visibleStart)
            assertEquals(expectedEnd, state.visibleEnd)
            assertEquals(
                TaskQuery(
                    window = calendarWindow(expectedStart, expectedEnd.plusDays(1), ZoneId.of(hcm)),
                    zoneId = hcm,
                ),
                state.query,
            )
            assertEquals(
                listOf(TaskQuery(window = expectedWindow(expectedStart, expectedEnd), zoneId = hcm)),
                repo.refreshedQueries,
            )
            assertEquals(setOf("nov30", "dec01", "dec31", "jan01"), state.tasks.map(Task::id).toSet())
            assertFalse(state.tasks.any { it.id == "backlog" })
            assertEquals(35, state.days.size)
            assertEquals(LocalDate.of(2027, 1, 3), state.days.last().date)
            assertEquals(
                listOf("dec31"),
                state.days.first { it.date == LocalDate.of(2026, 12, 31) }.tasks.map(Task::id),
            )
        }

    @Test
    fun todayRecomputedAtLocalMidnightUsesCalendarDateNotUtcDate() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-31T17:30:00Z"), hcm)
            val repo = FakeWorkspaceRepository()
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            assertEquals(LocalDate.of(2027, 1, 1), viewModel.uiState.value.selectedDate)
            assertEquals(LocalDate.of(2027, 1, 1), viewModel.uiState.value.today)
            assertEquals(LocalDate.of(2026, 12, 28), viewModel.uiState.value.visibleStart)
            assertEquals(LocalDate.of(2027, 1, 31), viewModel.uiState.value.visibleEnd)
        }

    @Test
    fun monthRolloverAcrossYearRebuildsSelectedDateBoundsQueryAndDaysAtMidnight() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-31T03:00:00Z"), hcm)
            val repo = FakeWorkspaceRepository()
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            var state = viewModel.uiState.value
            assertEquals(CalendarMode.Month, state.mode)
            assertEquals(LocalDate.of(2026, 12, 31), state.selectedDate)
            assertEquals(LocalDate.of(2026, 11, 30), state.visibleStart)
            assertEquals(LocalDate.of(2027, 1, 3), state.visibleEnd)
            assertEquals(35, state.days.size)
            assertEquals(50400000L, viewModel.millisUntilNextLocalMidnight())
            repo.refreshedQueries.clear()

            clock.millis = Instant.parse("2026-12-31T17:05:00Z").toEpochMilli()
            viewModel.onForegroundTick()
            advanceUntilIdle()

            state = viewModel.uiState.value
            assertEquals(LocalDate.of(2027, 1, 1), state.today)
            assertEquals(LocalDate.of(2027, 1, 1), state.selectedDate)
            assertEquals("2027-01-01", state.prefillDay)
            assertEquals(LocalDate.of(2026, 12, 28), state.visibleStart)
            assertEquals(LocalDate.of(2027, 1, 31), state.visibleEnd)
            assertEquals(35, state.days.size)
            assertEquals(LocalDate.of(2026, 12, 28), state.days.first().date)
            assertEquals(LocalDate.of(2027, 1, 31), state.days.last().date)
            val expectedQuery =
                TaskQuery(
                    window = expectedWindow(LocalDate.of(2026, 12, 28), LocalDate.of(2027, 1, 31)),
                    zoneId = hcm,
                )
            assertEquals(expectedQuery, state.query)
            assertEquals(listOf(expectedQuery), repo.refreshedQueries)
        }

    @Test
    fun weekRolloverAcrossYearRebuildsWeekBoundsAndQueryWhenTodayMovesToNewWeek() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-27T03:00:00Z"), hcm)
            val repo = FakeWorkspaceRepository()
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()
            viewModel.onModeSelected(CalendarMode.Week)
            advanceUntilIdle()

            var state = viewModel.uiState.value
            assertEquals(CalendarMode.Week, state.mode)
            assertEquals(LocalDate.of(2026, 12, 27), state.selectedDate)
            assertEquals(LocalDate.of(2026, 12, 21), state.visibleStart)
            assertEquals(LocalDate.of(2026, 12, 27), state.visibleEnd)
            assertEquals(7, state.days.size)
            assertEquals(50400000L, viewModel.millisUntilNextLocalMidnight())
            repo.refreshedQueries.clear()

            clock.millis = Instant.parse("2026-12-27T17:05:00Z").toEpochMilli()
            viewModel.onForegroundTick()
            advanceUntilIdle()

            state = viewModel.uiState.value
            assertEquals(CalendarMode.Week, state.mode)
            assertEquals(LocalDate.of(2026, 12, 28), state.today)
            assertEquals(LocalDate.of(2026, 12, 28), state.selectedDate)
            assertEquals("2026-12-28", state.prefillDay)
            assertEquals(LocalDate.of(2026, 12, 28), state.visibleStart)
            assertEquals(LocalDate.of(2027, 1, 3), state.visibleEnd)
            assertEquals(7, state.days.size)
            assertEquals(LocalDate.of(2026, 12, 28), state.days.first().date)
            assertEquals(LocalDate.of(2027, 1, 3), state.days.last().date)
            val expectedQuery =
                TaskQuery(
                    window = expectedWindow(LocalDate.of(2026, 12, 28), LocalDate.of(2027, 1, 3)),
                    zoneId = hcm,
                )
            assertEquals(expectedQuery, state.query)
            assertEquals(listOf(expectedQuery), repo.refreshedQueries)
        }

    @Test
    fun weekModeShowsSevenLocalDaysAndNavigatesPreviousAndToday() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-31T05:00:00Z"), hcm)
            val repo = FakeWorkspaceRepository(tasks = listOf(task("t1", "Due", Instant.parse("2026-12-31T16:30:00Z"))))
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            viewModel.onModeSelected(CalendarMode.Week)
            advanceUntilIdle()

            var state = viewModel.uiState.value
            assertEquals(CalendarMode.Week, state.mode)
            assertEquals(LocalDate.of(2026, 12, 28), state.visibleStart)
            assertEquals(LocalDate.of(2027, 1, 3), state.visibleEnd)
            assertEquals(7, state.days.size)
            assertEquals(listOf("t1"), state.days.first { it.date == LocalDate.of(2026, 12, 31) }.tasks.map(Task::id))
            assertEquals(
                TaskQuery(window = expectedWindow(LocalDate.of(2026, 12, 28), LocalDate.of(2027, 1, 3)), zoneId = hcm),
                state.query,
            )

            viewModel.onPreviousPeriod()
            advanceUntilIdle()
            state = viewModel.uiState.value
            assertEquals(LocalDate.of(2026, 12, 21), state.visibleStart)
            assertEquals(LocalDate.of(2026, 12, 27), state.visibleEnd)
            assertEquals(LocalDate.of(2026, 12, 31), state.today)

            viewModel.onToday()
            advanceUntilIdle()
            state = viewModel.uiState.value
            assertEquals(LocalDate.of(2026, 12, 28), state.visibleStart)
            assertEquals(LocalDate.of(2026, 12, 31), state.selectedDate)
        }

    @Test
    fun timelineModeGroupsMonthChronologicallyAndNavigatesPeriods() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("late", "Later", Instant.parse("2026-12-31T09:00:00Z")),
                            task("early", "Earlier", Instant.parse("2026-12-01T09:00:00Z")),
                            task("tie-b", "Tie B", Instant.parse("2026-12-10T09:00:00Z")),
                            task("tie-a", "Tie A", Instant.parse("2026-12-10T09:00:00Z")),
                            task("other", "Other month", Instant.parse("2027-01-01T01:00:00Z")),
                        ),
                )
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            viewModel.onModeSelected(CalendarMode.Timeline)
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(CalendarMode.Timeline, state.mode)
            assertEquals(LocalDate.of(2026, 12, 1), state.visibleStart)
            assertEquals(LocalDate.of(2026, 12, 31), state.visibleEnd)
            assertEquals(listOf("early", "tie-a", "tie-b", "late"), state.tasks.map(Task::id))
            assertEquals(
                listOf(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 10), LocalDate.of(2026, 12, 31)),
                state.days.filter { it.tasks.isNotEmpty() }.map { it.date },
            )
            assertEquals(
                listOf("tie-a", "tie-b"),
                state.days.first { it.date == LocalDate.of(2026, 12, 10) }.tasks.map(Task::id),
            )
            assertEquals(
                TaskQuery(window = expectedWindow(LocalDate.of(2026, 12, 1), LocalDate.of(2026, 12, 31)), zoneId = hcm),
                state.query,
            )

            viewModel.onNextPeriod()
            advanceUntilIdle()
            val next = viewModel.uiState.value
            assertEquals(LocalDate.of(2027, 1, 1), next.visibleStart)
            assertEquals(LocalDate.of(2027, 1, 31), next.visibleEnd)
            assertEquals(listOf("other"), next.tasks.map(Task::id))
        }

    @Test
    fun dayClickSelectsDateAndCreateCallbackReceivesIsoDayPrefill() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val repo = FakeWorkspaceRepository()
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            viewModel.onDateSelected(LocalDate.of(2026, 12, 31))
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(LocalDate.of(2026, 12, 31), state.selectedDate)
            assertEquals("2026-12-31", state.prefillDay)
            assertEquals(LocalDate.of(2026, 12, 31), state.days.first { it.date == state.selectedDate }.date)
        }

    @Test
    fun zoneChangeRecomputesPeriodsSelectionTodayAndIssuesNewWindowQueries() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-31T20:00:00Z"), hcm)
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("hcm-new-year", "HCM Jan first", Instant.parse("2026-12-31T17:30:00Z")),
                            task("ny-eve", "NY Dec thirty first", Instant.parse("2027-01-01T02:00:00Z")),
                        ),
                )
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            assertEquals(LocalDate.of(2027, 1, 1), viewModel.uiState.value.today)
            viewModel.onModeSelected(CalendarMode.Week)
            viewModel.onDateSelected(LocalDate.of(2026, 12, 31))
            advanceUntilIdle()
            val hcmState = viewModel.uiState.value
            assertEquals(setOf("hcm-new-year", "ny-eve"), hcmState.tasks.map(Task::id).toSet())
            assertTrue(hcmState.days.first { it.date == LocalDate.of(2026, 12, 31) }.tasks.isEmpty())
            assertEquals(
                setOf("hcm-new-year", "ny-eve"),
                hcmState.days.first { it.date == LocalDate.of(2027, 1, 1) }.tasks.map(Task::id).toSet(),
            )
            repo.refreshedQueries.clear()

            clock.zoneId = "America/New_York"
            clock.millis = Instant.parse("2027-01-01T02:00:00Z").toEpochMilli()
            viewModel.onZoneChanged()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals("America/New_York", state.zoneId)
            assertEquals(LocalDate.of(2026, 12, 31), state.today)
            assertEquals(LocalDate.of(2026, 12, 28), state.visibleStart)
            assertEquals(LocalDate.of(2027, 1, 3), state.visibleEnd)
            assertEquals(
                setOf("hcm-new-year", "ny-eve"),
                state.days.first { it.date == LocalDate.of(2026, 12, 31) }.tasks.map(Task::id).toSet(),
            )
            assertTrue(state.days.first { it.date == LocalDate.of(2027, 1, 1) }.tasks.isEmpty())
            assertEquals(
                TaskQuery(
                    window =
                        calendarWindow(
                            LocalDate.of(2026, 12, 28),
                            LocalDate.of(2027, 1, 4),
                            ZoneId.of("America/New_York"),
                        ),
                    zoneId = "America/New_York",
                ),
                repo.refreshedQueries.last(),
            )
        }

    @Test
    fun failedCalendarLoadExposesIncompleteStateInsteadOfZeroTasksAndRetryWorks() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val error = OrbitError.Network("Page 2 failed")
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(task("t1", "Visible", Instant.parse("2026-12-15T03:00:00Z"))),
                ).apply {
                    onRefresh = { query ->
                        setQueryError(query, error)
                        setSnapshotMeta { it.copy(stale = true, error = error) }
                        AppResult.Failure(error)
                    }
                }
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertTrue(failed.incomplete)
            assertEquals(error, failed.error)
            assertTrue(failed.stale)
            assertEquals(listOf("t1"), failed.tasks.map(Task::id))
            assertEquals(1, failed.days.count { it.date == LocalDate.of(2026, 12, 15) && it.tasks.isNotEmpty() })

            repo.onRefresh = null
            repo.refreshError = null
            repo.setSnapshotMeta { it.copy(stale = false, error = null) }
            repo.setQueryError(requireNotNull(viewModel.uiState.value.query), null)
            viewModel.onRefresh()
            advanceUntilIdle()

            val recovered = viewModel.uiState.value
            assertFalse(recovered.incomplete)
            assertNull(recovered.error)
            assertFalse(recovered.stale)
        }

    @Test
    fun moveByDayPreservesLocalWallClockAndRefreshesOldAndNewPeriods() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-31T03:00:00Z"), hcm)
            val moving =
                Task(
                    id = "t1",
                    title = "Move me",
                    startDate = Instant.parse("2026-12-30T17:00:00Z"),
                    dueDate = Instant.parse("2026-12-31T10:00:00Z"),
                )
            val repo = FakeWorkspaceRepository(tasks = listOf(moving))
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()
            repo.refreshedQueries.clear()

            viewModel.onTaskMovedToDate("t1", LocalDate.of(2027, 2, 1))
            advanceUntilIdle()

            val edit = repo.taskMutations.single() as TaskChange.Edit
            assertEquals("t1", edit.id)
            assertEquals(moving, edit.before)
            assertEquals(Instant.parse("2027-01-31T17:00:00Z"), edit.after.startDate)
            assertEquals(Instant.parse("2027-02-01T10:00:00Z"), edit.after.dueDate)
            val oldPeriod =
                TaskQuery(
                    window =
                        calendarWindow(
                            LocalDate.of(2026, 11, 30),
                            LocalDate.of(2027, 1, 4),
                            ZoneId.of(hcm),
                        ),
                    zoneId = hcm,
                )
            val newPeriod =
                TaskQuery(
                    window =
                        calendarWindow(
                            LocalDate.of(2027, 2, 1),
                            LocalDate.of(2027, 3, 1),
                            ZoneId.of(hcm),
                        ),
                    zoneId = hcm,
                )
            assertTrue(repo.refreshedQueries.contains(oldPeriod))
            assertTrue(repo.refreshedQueries.contains(newPeriod))
            assertTrue(viewModel.uiState.value.tasks.none { it.id == "t1" })
        }

    @Test
    fun failedMoveRollsBackOptimisticScheduleAndShowsError() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val original = task("t1", "Keep day", Instant.parse("2026-12-15T10:00:00Z"))
            val error = OrbitError.Network("Offline")
            val repo =
                FakeWorkspaceRepository(tasks = listOf(original)).apply {
                    onMutate = { AppResult.Failure(error) }
                }
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            viewModel.onTaskMovedToDate("t1", LocalDate.of(2026, 12, 16))
            advanceUntilIdle()

            val edit = repo.taskMutations.single() as TaskChange.Edit
            assertEquals(Instant.parse("2026-12-16T10:00:00Z"), edit.after.dueDate)
            val state = viewModel.uiState.value
            assertEquals(error, state.error)
            assertTrue(state.showMoveError)
            assertEquals(listOf("t1"), state.days.first { it.date == LocalDate.of(2026, 12, 15) }.tasks.map(Task::id))
            assertTrue(state.days.first { it.date == LocalDate.of(2026, 12, 16) }.tasks.isEmpty())
            assertEquals(original.dueDate, state.tasks.single().dueDate)
        }

    @Test
    fun successfulMoveUpdatesVisibleDayWithoutWaitingForRefresh() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val original = task("t1", "Move me", Instant.parse("2026-12-15T10:00:00Z"))
            val repo = FakeWorkspaceRepository(tasks = listOf(original))
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            viewModel.onTaskMovedToDate("t1", LocalDate.of(2026, 12, 16))
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertNull(state.error)
            assertTrue(state.days.first { it.date == LocalDate.of(2026, 12, 15) }.tasks.isEmpty())
            assertEquals(listOf("t1"), state.days.first { it.date == LocalDate.of(2026, 12, 16) }.tasks.map(Task::id))
            assertEquals(Instant.parse("2026-12-16T10:00:00Z"), state.tasks.single().dueDate)
        }

    @Test
    fun returningFromSharedEditorAfterUnscheduleRefreshesCalendar() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val original = task("t1", "Clear from editor", Instant.parse("2026-12-15T10:00:00Z"))
            val repo = FakeWorkspaceRepository(tasks = listOf(original))
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()
            assertEquals(listOf("t1"), viewModel.uiState.value.tasks.map(Task::id))

            repo.setTasks(emptyList())
            viewModel.onResume()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.tasks.isEmpty())
            assertEquals(
                TaskQuery(
                    window = expectedWindow(LocalDate.of(2026, 11, 30), LocalDate.of(2027, 1, 3)),
                    zoneId = hcm,
                ),
                repo.refreshedQueries.last(),
            )
        }

    @Test
    fun moveAcrossDstKeepsLocalWallTimeAndRejectsNonexistentTime() =
        runTest {
            val newYork = "America/New_York"
            val clock = FixedTimeProvider(Instant.parse("2026-03-07T15:00:00Z"), newYork)
            val moving = task("dst", "DST move", Instant.parse("2026-03-07T19:30:00Z"))
            val repo = FakeWorkspaceRepository(tasks = listOf(moving))
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            viewModel.onModeSelected(CalendarMode.Week)
            viewModel.onTaskMovedToDate("dst", LocalDate.of(2026, 3, 8))
            advanceUntilIdle()

            val edit = repo.taskMutations.single() as TaskChange.Edit
            assertEquals(Instant.parse("2026-03-08T18:30:00Z"), edit.after.dueDate)
            assertNull(edit.after.startDate)

            val gapTask =
                Task(
                    id = "gap",
                    title = "At gap",
                    startDate =
                        LocalDate.of(2026, 3, 7)
                            .atTime(LocalTime.of(2, 30))
                            .atZone(ZoneId.of(newYork))
                            .toInstant(),
                    dueDate = Instant.parse("2026-03-07T20:00:00Z"),
                )
            repo.setTasks(listOf(gapTask))
            advanceUntilIdle()
            repo.taskMutations.clear()

            viewModel.onTaskMovedToDate("gap", LocalDate.of(2026, 3, 8))
            advanceUntilIdle()

            assertTrue(repo.taskMutations.isEmpty())
            assertNotNull(viewModel.uiState.value.error)
            assertTrue(viewModel.uiState.value.showMoveError)
        }

    @Test
    fun selectionAndModeSurviveRotationThroughSavedStateHandle() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val repo = FakeWorkspaceRepository()
            val savedState = SavedStateHandle()
            val original = CalendarViewModel(repo, savedState, clock)
            advanceUntilIdle()

            original.onModeSelected(CalendarMode.Timeline)
            original.onDateSelected(LocalDate.of(2026, 12, 31))
            advanceUntilIdle()

            val restored = CalendarViewModel(repo, savedState, clock)
            advanceUntilIdle()

            val state = restored.uiState.value
            assertEquals(CalendarMode.Timeline, state.mode)
            assertEquals(LocalDate.of(2026, 12, 31), state.selectedDate)
            assertEquals("2026-12-31", state.prefillDay)
            assertEquals(LocalDate.of(2026, 12, 1), state.visibleStart)
            assertEquals(LocalDate.of(2026, 12, 31), state.visibleEnd)
        }

    @Test
    fun dismissingMoveErrorClearsDialogState() =
        runTest {
            val clock = FixedTimeProvider(Instant.parse("2026-12-15T03:00:00Z"), hcm)
            val original = task("t1", "Move me", Instant.parse("2026-12-15T10:00:00Z"))
            val repo =
                FakeWorkspaceRepository(tasks = listOf(original)).apply {
                    onMutate = { AppResult.Failure(OrbitError.Network("Offline")) }
                }
            val viewModel = CalendarViewModel(repo, SavedStateHandle(), clock)
            advanceUntilIdle()

            viewModel.onTaskMovedToDate("t1", LocalDate.of(2026, 12, 16))
            advanceUntilIdle()
            assertNotNull(viewModel.uiState.value.error)

            viewModel.onMoveErrorDismissed()
            assertNull(viewModel.uiState.value.error)
            assertFalse(viewModel.uiState.value.showMoveError)
        }

    private fun expectedWindow(
        first: LocalDate,
        last: LocalDate,
    ): CalendarWindow = calendarWindow(first, last.plusDays(1), ZoneId.of(hcm))

    private fun task(
        id: String,
        title: String,
        due: Instant,
    ): Task = Task(id = id, title = title, dueDate = due)

    private fun unscheduled(
        id: String,
        title: String,
    ): Task = Task(id = id, title = title, status = TaskStatus.Pending)

    private class FixedTimeProvider(
        var millis: Long,
        var zoneId: String,
    ) : TimeProvider {
        constructor(
            instant: Instant,
            zoneId: String,
        ) : this(instant.toEpochMilli(), zoneId)

        override fun nowEpochMillis(): Long = millis

        override fun defaultZoneId(): String = zoneId
    }
}
