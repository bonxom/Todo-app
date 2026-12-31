package click.orbittodo.android.feature.tasks

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en")
class TaskEditorScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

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
}
