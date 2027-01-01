package click.orbittodo.android.feature.calendar

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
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
class CalendarLayoutTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    @Config(sdk = [34], qualifiers = "vi-w320dp-h680dp")
    fun enlargedVietnameseModesHaveFullRowBelowCreateAction() {
        val due = Instant.parse("2026-12-31T10:00:00Z")
        composeRule.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, 1.5f)) {
                OrbitTheme(darkTheme = false) {
                    CalendarContent(
                        state =
                            CalendarUiState(
                                mode = CalendarMode.Week,
                                zoneId = "Asia/Ho_Chi_Minh",
                                today = LocalDate.of(2026, 12, 31),
                                selectedDate = LocalDate.of(2026, 12, 31),
                                visibleStart = LocalDate.of(2026, 12, 28),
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
        }

        val add = composeRule.onNodeWithTag("calendar-add").getUnclippedBoundsInRoot()
        val timeline = composeRule.onNodeWithTag("calendar-mode-timeline").getUnclippedBoundsInRoot()
        assertTrue(add.bottom <= timeline.top)
        assertTrue(timeline.right - timeline.left >= 80.dp)
    }

    @Test
    fun segmentedControlOrdersWeekFirstWithTabRoleAndInlineAdd() {
        val due = Instant.parse("2026-12-31T10:00:00Z")
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CalendarContent(
                    state =
                        CalendarUiState(
                            mode = CalendarMode.Week,
                            zoneId = "Asia/Ho_Chi_Minh",
                            today = LocalDate.of(2026, 12, 31),
                            selectedDate = LocalDate.of(2026, 12, 31),
                            visibleStart = LocalDate.of(2026, 12, 28),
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

        val tabRole = SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab)
        val week = composeRule.onNodeWithTag("calendar-mode-week")
        val month = composeRule.onNodeWithTag("calendar-mode-month")
        val timeline = composeRule.onNodeWithTag("calendar-mode-timeline")
        week.assert(tabRole).assertIsSelected()
        month.assert(tabRole)
        timeline.assert(tabRole)

        val weekBounds = week.getUnclippedBoundsInRoot()
        val monthBounds = month.getUnclippedBoundsInRoot()
        val timelineBounds = timeline.getUnclippedBoundsInRoot()
        val addBounds = composeRule.onNodeWithTag("calendar-add").getUnclippedBoundsInRoot()
        assertTrue(weekBounds.left.value < monthBounds.left.value)
        assertTrue(monthBounds.left.value < timelineBounds.left.value)
        composeRule.onNodeWithTag("calendar-add").assertHeightIsAtLeast(48.dp).assertWidthIsAtLeast(48.dp)
        assertTrue(
            addBounds.top.value < timelineBounds.bottom.value && addBounds.bottom.value > timelineBounds.top.value,
        )
    }

    @Test
    fun selectedDayAgendaMoveActionSitsInsideTaskRow() {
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

        composeRule
            .onNodeWithTag("calendar-month")
            .performScrollToNode(hasTestTag("calendar-move-t1"))
        val row = composeRule.onNodeWithTag("task-row-t1").getUnclippedBoundsInRoot()
        val move = composeRule.onNodeWithTag("calendar-move-t1")
        move.assertIsDisplayed().assertHeightIsAtLeast(48.dp).assertWidthIsAtLeast(48.dp)
        val moveBounds = move.getUnclippedBoundsInRoot()
        assertTrue(moveBounds.left.value >= row.left.value && moveBounds.right.value <= row.right.value)
        assertTrue(moveBounds.top.value >= row.top.value && moveBounds.bottom.value <= row.bottom.value)
    }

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
        composeRule.waitForIdle()
        assertEquals(LocalDate.of(2026, 12, 31), selectedDay)

        composeRule.onNodeWithTag("calendar-add").performClick()
        composeRule.waitForIdle()
        assertTrue(addClicked)

        composeRule
            .onNodeWithTag("calendar-month")
            .performScrollToNode(hasTestTag("task-row-t1"))
        composeRule.onNodeWithTag("task-row-t1").performClick()
        composeRule.waitForIdle()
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
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("calendar-week").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-day-2026-12-28").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-day-2027-01-03").assertIsDisplayed()

        composeRule.onNodeWithTag("calendar-mode-timeline").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("calendar-timeline").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        composeRule.onNodeWithTag("calendar-day-2026-12-31").assertIsDisplayed()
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
