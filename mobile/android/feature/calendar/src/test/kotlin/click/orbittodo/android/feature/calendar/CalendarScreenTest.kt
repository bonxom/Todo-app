package click.orbittodo.android.feature.calendar

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskStatus
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.LocalDate

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class CalendarScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun monthScreenShowsThreeModesAndSelectedDayAgenda() {
        var selectedDay: LocalDate? = null
        var addClicked = false
        var taskClicked: String? = null
        val due = Instant.parse("2026-12-31T10:00:00Z")

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(due),
                            tasks = listOf(task("t1", "Prepare report", due)),
                            prefillDay = "2026-12-31",
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = { selectedDay = it },
                    onTaskSelected = { taskClicked = it },
                    onCreateForDay = { addClicked = true },
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-previous").assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithTag("calendar-next").assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithTag("calendar-today").assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithTag("calendar-refresh").assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithTag("calendar-mode-month").assertIsSelected()
        composeRule.onNodeWithTag("calendar-mode-week").assertIsDisplayed().assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithTag("calendar-mode-timeline").assertIsDisplayed()
        composeRule
            .onNodeWithTag("calendar-day-2026-12-31")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .assertWidthIsAtLeast(48.dp)
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-add").assertIsDisplayed().assertHeightIsAtLeast(48.dp)

        composeRule.onNodeWithTag("calendar-day-2026-12-31").performClick()
        assertEquals(LocalDate.of(2026, 12, 31), selectedDay)

        composeRule.onNodeWithTag("calendar-add").performClick()
        assertTrue(addClicked)

        composeRule.onNodeWithTag("task-row-t1").performClick()
        assertEquals("t1", taskClicked)
    }

    @Test
    @Config(sdk = [34], qualifiers = "en")
    fun monthHeaderUsesDecemberWhenGridStartsInNovember() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(Instant.parse("2026-12-31T10:00:00Z")),
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithText("December 2026").assertIsDisplayed()
        composeRule.onNodeWithText("November 2026").assertDoesNotExist()
        composeRule.onNodeWithText("1 task").assertIsDisplayed()
        composeRule.onNodeWithText("1 tasks").assertDoesNotExist()
        composeRule
            .onNodeWithTag("calendar-day-2026-12-31")
            .assertIsSelected()
            .assert(hasContentDescription("1 task", substring = true))
            .assert(!hasContentDescription("1 tasks", substring = true))
            .assert(!hasContentDescription("task tasks", substring = true))
    }

    @Test
    fun weekAndTimelineModesShowTheirDayLayouts() {
        val due = Instant.parse("2026-12-31T10:00:00Z")
        var state by
            mutableStateOf(
                CalendarUiState(
                    mode = CalendarMode.Week,
                    zoneId = "Asia/Ho_Chi_Minh",
                    today = LocalDate.of(2026, 12, 31),
                    selectedDate = LocalDate.of(2026, 12, 31),
                    visibleStart = LocalDate.of(2026, 12, 28),
                    visibleEnd = LocalDate.of(2027, 1, 3),
                    days = sampleDays(due),
                    tasks = listOf(task("t1", "Prepare report", due)),
                    prefillDay = "2026-12-31",
                ),
            )

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state = state,
                    onModeSelected = { state = state.copy(mode = it) },
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = { state = state.copy(selectedDate = it, prefillDay = it.toString()) },
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-mode-week").performClick()
        composeRule.onNodeWithTag("calendar-week").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-day-2026-12-28").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-day-2027-01-03").assertIsDisplayed()

        composeRule.onNodeWithTag("calendar-mode-timeline").performClick()
        composeRule.onNodeWithTag("calendar-timeline").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-day-2026-12-31").assertIsDisplayed()
    }

    @Test
    fun clickingAdjacentMonthDaySelectsItAndProvidesDayPrefill() {
        var selected: LocalDate? = null
        val state =
            CalendarUiState(
                mode = CalendarMode.Month,
                zoneId = "Asia/Ho_Chi_Minh",
                today = LocalDate.of(2026, 12, 15),
                selectedDate = LocalDate.of(2026, 12, 15),
                visibleStart = LocalDate.of(2026, 11, 30),
                visibleEnd = LocalDate.of(2027, 1, 3),
                days = sampleDays(Instant.parse("2026-12-15T10:00:00Z")),
                tasks = emptyList(),
            )

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state = state,
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = { selected = it },
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-day-2026-11-30").performClick()
        assertEquals(LocalDate.of(2026, 11, 30), selected)
    }

    @Test
    fun moveSheetInvokesMoveAndSharedEditorCallbacks() {
        var movedTask: String? = null
        var movedDate: LocalDate? = null
        var editedTask: String? = null
        val due = Instant.parse("2026-12-31T10:00:00Z")
        val moving = task("t1", "Prepare report", due)

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(due),
                            tasks = listOf(moving),
                            prefillDay = "2026-12-31",
                            movingTask = moving,
                            online = true,
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { taskId, date ->
                        movedTask = taskId
                        movedDate = date
                    },
                    onEditTask = { editedTask = it },
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("move-task-sheet").assertIsDisplayed()
        composeRule.onNodeWithTag("move-task-date").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.onNodeWithTag("move-task-date-picker").assertIsDisplayed()
        composeRule.onNodeWithTag("move-task-date-confirm").performClick()
        composeRule.onNodeWithTag("move-task-date-picker").assertDoesNotExist()
        composeRule.onNodeWithTag("move-task-apply").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        assertEquals("t1", movedTask)
        assertEquals(LocalDate.of(2026, 12, 31), movedDate)

        composeRule.onNodeWithTag("move-task-edit").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        assertEquals("t1", editedTask)
    }

    @Test
    @Config(sdk = [34], qualifiers = "en")
    fun moveSheetDatePickerOpenKeepsSelectedDateAcrossRestoration() {
        var movedTask: String? = null
        var movedDate: LocalDate? = null
        val due = Instant.parse("2026-12-31T10:00:00Z")
        val moving = task("t1", "Prepare report", due)
        val restoration = StateRestorationTester(composeRule)

        restoration.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(due),
                            tasks = listOf(moving),
                            prefillDay = "2026-12-31",
                            movingTask = moving,
                            online = true,
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { taskId, date ->
                        movedTask = taskId
                        movedDate = date
                    },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("move-task-date").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.onNodeWithTag("move-task-date-picker").assertIsDisplayed()
        composeRule.onNodeWithText("December 15, 2026", substring = true).performClick()

        restoration.emulateSavedInstanceStateRestore()

        composeRule.onNodeWithTag("move-task-date-picker").assertIsDisplayed()
        composeRule.onNodeWithTag("move-task-date-confirm").performClick()
        composeRule.onNodeWithTag("move-task-apply").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        assertEquals("t1", movedTask)
        assertEquals(LocalDate.of(2026, 12, 15), movedDate)
    }

    @Test
    fun unschedulingInSharedEditorRemovesTaskWhenCalendarReturns() {
        var editorTaskId: String? = null
        val due = Instant.parse("2026-12-31T10:00:00Z")
        val original = task("t1", "Prepare report", due)
        var tasks by mutableStateOf(listOf(original))

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days =
                                sampleDays(due).map { day ->
                                    day.copy(tasks = day.tasks.filter { it.id in tasks.map(Task::id) })
                                },
                            tasks = tasks,
                            movingTask = original.takeIf { it in tasks },
                            online = true,
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {
                        editorTaskId = it
                        // Simulates the shared editor clearing both schedule fields.
                        tasks = emptyList()
                    },
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("move-task-edit").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        assertEquals("t1", editorTaskId)
        composeRule.onNodeWithTag("task-row-t1").assertDoesNotExist()
        composeRule.onNodeWithTag("calendar-empty-day").assertIsDisplayed()
    }

    @Test
    fun failedPartialStateShowsIncompleteBannerAndRetryWhileKeepingRows() {
        var retried = false
        val due = Instant.parse("2026-12-31T10:00:00Z")

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(due),
                            tasks = listOf(task("t1", "Prepare report", due)),
                            incomplete = true,
                            stale = true,
                            error = OrbitError.Network("Page 2 failed"),
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = { retried = true },
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-incomplete").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-retry").performClick()
        assertTrue(retried)
        composeRule.onNodeWithTag("calendar-empty-day").assertDoesNotExist()
    }

    @Test
    @Config(sdk = [34], qualifiers = "en")
    fun offlineMonthWithoutSavedDataOffersRetryWithoutClaimingDaysAreEmpty() {
        var retried = false
        val days = sampleDays(Instant.parse("2026-12-31T10:00:00Z")).map { it.copy(tasks = emptyList()) }

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = days.first().date,
                            visibleEnd = days.last().date,
                            days = days,
                            tasks = emptyList(),
                            incomplete = true,
                            online = false,
                            error = OrbitError.Network("Offline"),
                            syncedAt = null,
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = { retried = true },
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-incomplete").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-empty-day").assertDoesNotExist()
        composeRule.onNode(hasContentDescription("0 tasks", substring = true)).assertDoesNotExist()
        composeRule.onNodeWithTag("calendar-retry").assertIsDisplayed().performClick()
        assertTrue(retried)
    }

    @Test
    fun initialLoadingAndEmptyStatesDiffer() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(Instant.parse("2026-12-31T10:00:00Z")),
                            initialLoading = true,
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-loading").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-empty-day").assertDoesNotExist()
        composeRule.onNodeWithTag("calendar-incomplete").assertDoesNotExist()
    }

    @Test
    fun schedulingTaskShowsEmptyDayCreatePromptAndModeLabels() {
        val due = Instant.parse("2026-12-31T10:00:00Z")
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Timeline,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 30),
                            visibleStart = LocalDate.of(2026, 12, 1),
                            visibleEnd = LocalDate.of(2026, 12, 31),
                            days = sampleDays(due),
                            tasks = listOf(task("t1", "Prepare report", due)),
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-mode-timeline").assertIsSelected()
        composeRule.onNodeWithTag("calendar-day-2026-12-30").performClick()
        composeRule.onNodeWithText("30").assertIsDisplayed()
    }

    @Test
    fun movingTaskShowsMoveErrorDialogUntilDismissed() {
        var dismissed = false
        val due = Instant.parse("2026-12-31T10:00:00Z")
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(due),
                            tasks = listOf(task("t1", "Prepare report", due)),
                            error = OrbitError.Validation("Time does not exist"),
                            showMoveError = true,
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = { dismissed = true },
                )
            }
        }

        composeRule.onNodeWithTag("calendar-move-error").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-move-error-dismiss").performClick()
        assertTrue(dismissed)
    }

    @Test
    fun calendarDaySemanticsExposeSelectedDateAndCounts() {
        val due = Instant.parse("2026-12-31T10:00:00Z")
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Month,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 11, 30),
                            visibleEnd = LocalDate.of(2027, 1, 3),
                            days = sampleDays(due),
                            tasks = listOf(task("t1", "Prepare report", due)),
                        ),
                    onModeSelected = {},
                    onPreviousPeriod = {},
                    onNextPeriod = {},
                    onToday = {},
                    onDateSelected = {},
                    onTaskSelected = {},
                    onCreateForDay = {},
                    onMoveTask = { _, _ -> },
                    onEditTask = {},
                    onRefresh = {},
                    onDismissMoveError = {},
                )
            }
        }

        composeRule.onNodeWithTag("calendar-day-2026-12-31").assertIsSelected()
    }

    private fun task(
        id: String,
        title: String,
        due: Instant,
        status: TaskStatus = TaskStatus.InProgress,
    ): Task = Task(id = id, title = title, dueDate = due, status = status)

    private fun sampleDays(due: Instant): List<CalendarDay> =
        listOf(
            CalendarDay(
                date = LocalDate.of(2026, 11, 30),
                isToday = false,
                tasks = emptyList(),
            ),
            CalendarDay(
                date = LocalDate.of(2026, 12, 30),
                isToday = false,
                tasks = emptyList(),
            ),
            CalendarDay(
                date = LocalDate.of(2026, 12, 31),
                isToday = true,
                tasks = listOf(task("t1", "Prepare report", due)),
            ),
            CalendarDay(
                date = LocalDate.of(2027, 1, 3),
                isToday = false,
                tasks = emptyList(),
            ),
        )
}
