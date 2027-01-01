package click.orbittodo.android.feature.calendar

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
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
    fun offlineOrPendingTaskDisablesInsideRowReschedule() {
        val due = Instant.parse("2026-12-31T10:00:00Z")
        var state by
            mutableStateOf(
                CalendarUiState(
                    mode = CalendarMode.Month,
                    zoneId = "Asia/Ho_Chi_Minh",
                    today = LocalDate.of(2026, 12, 31),
                    selectedDate = LocalDate.of(2026, 12, 31),
                    visibleStart = LocalDate.of(2026, 11, 30),
                    visibleEnd = LocalDate.of(2027, 1, 3),
                    days = sampleDays(due),
                    tasks = listOf(task("t1", "Prepare report", due)),
                    online = false,
                ),
            )
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state = state,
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

        composeRule
            .onNodeWithTag("calendar-month")
            .performScrollToNode(hasTestTag("calendar-move-t1"))
        composeRule.onNodeWithTag("calendar-move-t1").assertIsNotEnabled()
        state = state.copy(online = true, pendingIds = setOf("t1"))
        composeRule.waitForIdle()
        composeRule
            .onNodeWithTag("calendar-month")
            .performScrollToNode(hasTestTag("calendar-move-t1"))
        composeRule.onNodeWithTag("calendar-move-t1").assertIsNotEnabled()
        composeRule
            .onNodeWithTag("calendar-month")
            .performScrollToNode(hasTestTag("calendar-add"))
        composeRule.onNodeWithTag("calendar-add").assertIsNotEnabled()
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
        composeRule.waitForIdle()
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
        composeRule.waitForIdle()
        assertEquals("t1", movedTask)
        assertEquals(LocalDate.of(2026, 12, 31), movedDate)

        composeRule.onNodeWithTag("move-task-edit").performScrollTo().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()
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
        composeRule.waitForIdle()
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
        composeRule.waitForIdle()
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
        composeRule.onNodeWithTag("calendar-retry").assertIsDisplayed().performClick()
        composeRule.waitForIdle()
        assertTrue(retried)
        composeRule
            .onNodeWithTag("calendar-month")
            .performScrollToNode(hasTestTag("task-row-t1"))
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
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
        composeRule.waitForIdle()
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
        composeRule.waitForIdle()
        assertTrue(dismissed)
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
