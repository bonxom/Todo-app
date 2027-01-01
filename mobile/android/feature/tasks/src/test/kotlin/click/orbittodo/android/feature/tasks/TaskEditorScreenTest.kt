package click.orbittodo.android.feature.tasks

import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import click.orbittodo.android.core.ui.R as UiR

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class TaskEditorScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun datePickerOpenKeepsPickedDateAcrossRestoration() {
        var state by
            mutableStateOf(
                TaskEditorUiState(
                    title = "Prepare report",
                    dueDate = Instant.parse("2026-12-31T10:00:00Z"),
                    isOnline = true,
                ),
            )
        val restoration = StateRestorationTester(composeRule)

        restoration.setContent {
            OrbitTheme(darkTheme = false) {
                TaskEditorContent(
                    state = state,
                    onTitleChange = { state = state.copy(title = it) },
                    onDescriptionChange = { state = state.copy(description = it) },
                    onPriorityChange = { state = state.copy(priority = it) },
                    onCategorySelected = { state = state.copy(categoryId = it) },
                    onProjectSelected = { state = state.copy(projectId = it) },
                    onStartDateChange = { state = state.copy(startDate = it) },
                    onDueDateChange = { state = state.copy(dueDate = it) },
                    onSave = {},
                    onBack = {},
                    onDismissDiscard = {},
                    onConfirmDiscard = {},
                    onRetry = {},
                )
            }
        }

        composeRule
            .onAllNodes(hasScrollAction())[0]
            .performScrollToNode(hasTestTag("task-editor-due-pick"))
        composeRule.onNodeWithTag("task-editor-due-pick").performClick()
        composeRule.onNodeWithText("Select date").assertIsDisplayed()
        composeRule.onNodeWithText("December 15, 2026", substring = true).performClick()

        restoration.emulateSavedInstanceStateRestore()

        composeRule.onNodeWithText("Select date").assertIsDisplayed()
        composeRule.onNodeWithText("Confirm").performClick()
        composeRule.onNodeWithText("Select time").assertIsDisplayed()
        composeRule.onNodeWithText("Confirm").performClick()

        val localDue = state.dueDate?.atZone(ZoneId.systemDefault())?.toLocalDate()
        assertEquals(LocalDate.of(2026, 12, 15), localDue)
    }

    @Test
    fun prioritySegmentedControlExposesTabSemanticsAndDispatchesSelection() {
        var state by
            mutableStateOf(
                TaskEditorUiState(
                    taskId = "t1",
                    title = "Prepare report",
                    priority = Priority.Medium,
                    isDirty = true,
                    isOnline = true,
                ),
            )

        setContent(
            state = { state },
            onPriorityChange = { state = state.copy(priority = it) },
        )

        composeRule
            .onNodeWithTag("task-editor-priority-medium")
            .assertIsDisplayed()
            .assertIsSelected()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab))
            .assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithTag("task-editor-priority-high")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()

        assertEquals(Priority.High, state.priority)
        composeRule.onNodeWithTag("task-editor-priority-high").assertIsSelected()
    }

    @Test
    fun stickySaveBarStaysVisibleAboveLongFormAndReflectsSaveEligibility() {
        var saves = 0
        var state by
            mutableStateOf(
                TaskEditorUiState(
                    taskId = "t1",
                    title = "Prepare report",
                    description = "Detailed notes ".repeat(80),
                    isDirty = true,
                    isOnline = true,
                ),
            )

        setContent(
            state = { state },
            onSave = { saves += 1 },
        )

        composeRule
            .onNodeWithTag("task-editor-save")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp).performSemanticsAction(SemanticsActions.OnClick)
        assertEquals(1, saves)

        composeRule.runOnIdle {
            state = state.copy(isOnline = true, isDirty = false)
        }
        composeRule
            .onNodeWithTag("task-editor-save")
            .assertIsDisplayed()
            .assertIsNotEnabled()

        composeRule.runOnIdle {
            state = state.copy(isOnline = false, isDirty = true)
        }
        composeRule
            .onNodeWithTag("task-editor-save")
            .assertIsDisplayed()
            .assertIsNotEnabled()
        assertEquals(1, saves)
    }

    @Test
    fun headerBackInvokesCallbackAndDiscardDialogUsesExistingTags() {
        var backs = 0
        var dismisses = 0
        var confirms = 0

        setContent(
            state = {
                TaskEditorUiState(
                    taskId = "t1",
                    title = "Prepare report",
                    isDirty = true,
                    isOnline = true,
                    showDiscardDialog = true,
                )
            },
            onBack = { backs += 1 },
            onDismissDiscard = { dismisses += 1 },
            onConfirmDiscard = { confirms += 1 },
        )

        composeRule.onNodeWithTag("task-editor-back").performClick()
        assertEquals(1, backs)

        composeRule.onNodeWithTag("task-editor-discard-cancel").performClick()
        assertEquals(1, dismisses)
        composeRule.onNodeWithTag("task-editor-discard-confirm").performClick()
        assertEquals(1, confirms)
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun categoryAndProjectPickersLocalizeProtectedCategoryAndInvokeCallbacks() {
        var state by
            mutableStateOf(
                TaskEditorUiState(
                    taskId = "t1",
                    title = "Chuẩn bị báo cáo",
                    isDirty = true,
                    isOnline = true,
                    categories =
                        listOf(
                            Category(id = "default", name = "Uncategorized"),
                            Category(id = "c1", name = "Công việc"),
                        ),
                    projects =
                        listOf(
                            Project(
                                id = "p1",
                                name = "Ra mắt",
                                color = "#336699",
                                status = ProjectStatus.Active,
                            ),
                        ),
                ),
            )

        setContent(
            state = { state },
            onCategorySelected = { state = state.copy(categoryId = it) },
            onProjectSelected = { state = state.copy(projectId = it) },
        )

        composeRule
            .onNodeWithText(context.getString(R.string.task_editor_category_none))
            .performScrollTo()
            .performClick()
        composeRule.waitForIdle()
        composeRule
            .onNodeWithTag("task-editor-category-default")
            .assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        assertEquals("default", state.categoryId)
        composeRule
            .onNodeWithText(context.getString(UiR.string.workspace_uncategorized))
            .assertIsDisplayed()
        composeRule.onNodeWithText("Uncategorized").assertDoesNotExist()

        composeRule
            .onNodeWithText(context.getString(R.string.task_editor_project_none))
            .performScrollTo()
            .performClick()
        composeRule.waitForIdle()
        composeRule
            .onNodeWithTag("task-editor-project-p1")
            .assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()
        assertEquals("p1", state.projectId)

        composeRule
            .onAllNodes(hasText("Ra mắt"))
            .onFirst()
            .performScrollTo()
            .performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag(
            "task-editor-project-none",
        ).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()
        assertEquals(null, state.projectId)
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun stickySaveAndPriorityRemainReachableAtEnlargedFontScaleInVietnamese() {
        var saves = 0
        var backs = 0

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    TaskEditorContent(
                        state =
                            TaskEditorUiState(
                                taskId = "t1",
                                title = "Chuẩn bị báo cáo hàng tuần",
                                description = "Ghi chú chi tiết ".repeat(80),
                                isDirty = true,
                                isOnline = true,
                            ),
                        onTitleChange = {},
                        onDescriptionChange = {},
                        onPriorityChange = {},
                        onCategorySelected = {},
                        onProjectSelected = {},
                        onStartDateChange = {},
                        onDueDateChange = {},
                        onSave = { saves += 1 },
                        onBack = { backs += 1 },
                        onDismissDiscard = {},
                        onConfirmDiscard = {},
                        onRetry = {},
                    )
                }
            }
        }

        composeRule
            .onNodeWithTag("task-editor-back")
            .assertIsDisplayed()
            .performClick()
        assertEquals(1, backs)

        composeRule
            .onAllNodes(hasScrollAction())[0]
            .performScrollToNode(hasTestTag("task-editor-priority-low"))
        Priority.entries.forEach { priority ->
            composeRule
                .onNodeWithTag("task-editor-priority-${priority.name.lowercase()}")
                .assertIsDisplayed()
                .assertHeightIsAtLeast(48.dp)
        }

        composeRule
            .onNodeWithTag("task-editor-save")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp).performSemanticsAction(SemanticsActions.OnClick)
        assertEquals(1, saves)
    }

    private fun setContent(
        state: () -> TaskEditorUiState,
        onPriorityChange: (Priority) -> Unit = {},
        onCategorySelected: (String?) -> Unit = {},
        onProjectSelected: (String?) -> Unit = {},
        onSave: () -> Unit = {},
        onBack: () -> Unit = {},
        onDismissDiscard: () -> Unit = {},
        onConfirmDiscard: () -> Unit = {},
    ) {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TaskEditorContent(
                    state = state(),
                    onTitleChange = {},
                    onDescriptionChange = {},
                    onPriorityChange = onPriorityChange,
                    onCategorySelected = onCategorySelected,
                    onProjectSelected = onProjectSelected,
                    onStartDateChange = {},
                    onDueDateChange = {},
                    onSave = onSave,
                    onBack = onBack,
                    onDismissDiscard = onDismissDiscard,
                    onConfirmDiscard = onConfirmDiscard,
                    onRetry = {},
                )
            }
        }
    }
}
