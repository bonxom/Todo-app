package click.orbittodo.android.core.ui

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.EditCalendar
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.DEFAULT_CATEGORY_NAME
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.state.OrbitCalendarSkeleton
import click.orbittodo.android.core.ui.state.OrbitEmptyState
import click.orbittodo.android.core.ui.state.OrbitFullScreenError
import click.orbittodo.android.core.ui.state.OrbitInlineErrorBanner
import click.orbittodo.android.core.ui.state.OrbitListSkeleton
import click.orbittodo.android.core.ui.state.OrbitMilestonePlaceholder
import click.orbittodo.android.core.ui.state.OrbitNoMatchesState
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "en-w360dp-h800dp")
class OrbitStateViewsTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun listAndCalendarSkeletonsRenderWithoutEmptyOrErrorCopy() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                Column {
                    OrbitListSkeleton()
                    OrbitCalendarSkeleton()
                }
            }
        }

        composeRule.onRoot().assertIsDisplayed().assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithText("No tasks yet").assertDoesNotExist()
        composeRule.onNodeWithText("No matching tasks").assertDoesNotExist()
        composeRule.onNodeWithText(context.getString(R.string.action_retry)).assertDoesNotExist()
    }

    @Test
    fun emptyStateAndNoMatchesStateKeepDistinctCtasWith48dpTargets() {
        var filtered by mutableStateOf(false)
        var created = false
        var cleared = false

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                if (!filtered) {
                    OrbitEmptyState(
                        title = "No tasks yet",
                        message = "Create your first task to get started.",
                        actionLabel = "New task",
                        onAction = { created = true },
                    )
                } else {
                    OrbitNoMatchesState(
                        title = "No matching tasks",
                        message = "Adjust or clear your active filters.",
                        actionLabel = "Clear filters",
                        onAction = { cleared = true },
                    )
                }
            }
        }

        composeRule.onNodeWithText("No tasks yet").assertIsDisplayed()
        composeRule.onNodeWithText("Clear filters").assertDoesNotExist()
        composeRule
            .onNodeWithText("New task")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(created)

        composeRule.runOnIdle { filtered = true }
        composeRule.onNodeWithText("No matching tasks").assertIsDisplayed()
        composeRule.onNodeWithText("New task").assertDoesNotExist()
        composeRule
            .onNodeWithText("Clear filters")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(cleared)
    }

    @Test
    fun inlineErrorBannerKeepsCachedContentVisibleAndRetriesWith48dpTarget() {
        var retried = false
        val cachedTask = sampleTask(id = "cached-1", title = "Cached sprint task")

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                Column {
                    OrbitInlineErrorBanner(
                        message = "Could not refresh tasks.",
                        retryLabel = context.getString(R.string.action_retry),
                        onRetry = { retried = true },
                    )
                    WorkspaceTaskRow(
                        task = cachedTask,
                        onClick = {},
                    )
                }
            }
        }

        composeRule.onNodeWithText("Could not refresh tasks.").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-cached-1").assertIsDisplayed()
        composeRule.onNodeWithText("Cached sprint task").assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(R.string.action_retry))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(retried)
    }

    @Test
    fun fullScreenErrorShowsRetryAndOptionalSignOutWith48dpTargets() {
        var retried = false
        var signedOut = false
        var showSecondary by mutableStateOf(true)

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitFullScreenError(
                    title = context.getString(R.string.bootstrap_error_title),
                    message = "Network unavailable",
                    retryLabel = context.getString(R.string.action_retry),
                    onRetry = { retried = true },
                    secondaryLabel = if (showSecondary) context.getString(R.string.action_sign_out) else null,
                    onSecondaryAction = if (showSecondary) ({ signedOut = true }) else null,
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(R.string.action_retry))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(retried)

        composeRule
            .onNodeWithText(context.getString(R.string.action_sign_out))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(signedOut)

        composeRule.runOnIdle { showSecondary = false }
        composeRule.onNodeWithText(context.getString(R.string.action_sign_out)).assertDoesNotExist()
    }

    @Test
    fun milestonePlaceholderRendersInGlassPanelUnderGlassAndSolidFallback() {
        var solidFallback by mutableStateOf(false)

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(LocalOrbitSolidSurface provides solidFallback) {
                    OrbitMilestonePlaceholder(
                        title = context.getString(R.string.milestone_ai_chat_title),
                        milestoneTag = context.getString(R.string.milestone_ai_chat_tag),
                        description = context.getString(R.string.milestone_ai_chat_description),
                        icon = Icons.Outlined.AutoAwesome,
                    )
                }
            }
        }

        composeRule.onNodeWithText(context.getString(R.string.milestone_ai_chat_title)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.milestone_ai_chat_tag)).assertIsDisplayed()

        composeRule.runOnIdle { solidFallback = true }
        composeRule.onNodeWithText(context.getString(R.string.milestone_ai_chat_description)).assertIsDisplayed()
    }

    @Test
    fun compactHeaderExposesHeadingSemanticsAnd48dpBackAndTrailingTargets() {
        var backed = false
        var actionClicked = false

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitCompactHeader(
                    title = "Tasks",
                    subtitle = "Jan 1, 2027",
                    onBack = { backed = true },
                    backContentDescription = "Navigate back",
                    actions = {
                        OrbitIconButton(
                            icon = Icons.Outlined.EditCalendar,
                            contentDescription = "Manage workspace",
                            onClick = { actionClicked = true },
                        )
                    },
                )
            }
        }

        composeRule.onNodeWithText("Tasks").assertIsDisplayed().assert(isHeading())
        composeRule.onNodeWithText("Jan 1, 2027").assertIsDisplayed()
        composeRule
            .onNodeWithContentDescription("Navigate back")
            .assertIsDisplayed()
            .assertWidthIsAtLeast(48.dp)
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(backed)

        composeRule
            .onNodeWithContentDescription("Manage workspace")
            .assertIsDisplayed()
            .assertWidthIsAtLeast(48.dp)
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(actionClicked)
    }

    @Test
    fun workspaceTaskRowKeepsTagRendersMetadataAndPlacesTrailingActionInsideRow() {
        var rescheduled = false
        val task =
            sampleTask(
                id = "t-meta",
                title = "Finalize design tokens",
                status = TaskStatus.InProgress,
                priority = Priority.High,
                dueDate = Instant.parse("2027-01-02T15:30:00Z"),
            )

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                WorkspaceTaskRow(
                    task = task,
                    onClick = {},
                    projectName = "Orbit M1.5",
                    projectColor = "#14675F",
                    categoryName = DEFAULT_CATEGORY_NAME,
                    trailingAction = {
                        OrbitIconButton(
                            icon = Icons.Outlined.EditCalendar,
                            contentDescription = "Reschedule task",
                            onClick = { rescheduled = true },
                        )
                    },
                )
            }
        }

        composeRule.onNodeWithTag("task-row-t-meta").assertIsDisplayed()
        composeRule.onNodeWithText("Finalize design tokens").assertIsDisplayed()
        composeRule.onNodeWithText("Orbit M1.5").assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.workspace_uncategorized)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.workspace_status_in_progress)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.workspace_priority_high)).assertIsDisplayed()

        composeRule
            .onNode(
                hasContentDescription("Reschedule task") and
                    hasAnyAncestor(hasTestTag("task-row-t-meta")),
            )
            .assertIsDisplayed()
            .assertWidthIsAtLeast(48.dp)
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(rescheduled)
    }

    @Test
    fun workspaceTaskRowExposesSingleLegalPrimaryActionPerStatusWith48dpTarget() {
        var status by mutableStateOf(TaskStatus.Pending)
        val dispatched = mutableListOf<TaskAction>()

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                WorkspaceTaskRow(
                    task = sampleTask(id = "t-action", title = "Lifecycle task", status = status),
                    onClick = {},
                    onPrimaryAction = { dispatched += it },
                )
            }
        }

        composeRule.onNodeWithText("Give up").assertDoesNotExist()
        composeRule
            .onNodeWithText(context.getString(R.string.workspace_action_start))
            .assertIsDisplayed()
            .assertIsEnabled()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(listOf(TaskAction.Start), dispatched)

        composeRule.runOnIdle { status = TaskStatus.InProgress }
        composeRule
            .onNodeWithText(context.getString(R.string.workspace_action_finish))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(listOf(TaskAction.Start, TaskAction.Finish), dispatched)

        composeRule.runOnIdle { status = TaskStatus.Completed }
        composeRule
            .onNodeWithText(context.getString(R.string.workspace_action_restore))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(listOf(TaskAction.Start, TaskAction.Finish, TaskAction.Restore), dispatched)

        composeRule.runOnIdle { status = TaskStatus.GivenUp }
        composeRule
            .onNodeWithText(context.getString(R.string.workspace_action_restore))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(
            listOf(TaskAction.Start, TaskAction.Finish, TaskAction.Restore, TaskAction.Restore),
            dispatched,
        )
    }

    @Test
    fun workspaceTaskRowDisablesPrimaryActionWhenOfflineOrPending() {
        var online by mutableStateOf(false)
        var pending by mutableStateOf(false)
        var rowClicked = false
        var dispatchedAction: TaskAction? = null

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                WorkspaceTaskRow(
                    task = sampleTask(id = "t-offline", title = "Offline task", status = TaskStatus.Pending),
                    onClick = { rowClicked = true },
                    pending = pending,
                    online = online,
                    onPrimaryAction = { dispatchedAction = it },
                )
            }
        }

        val startLabel = context.getString(R.string.workspace_action_start)
        composeRule.onNodeWithText(startLabel).assertIsDisplayed().assertIsNotEnabled()
        composeRule.onNodeWithTag("task-row-t-offline").performClick()
        assertTrue(rowClicked)
        assertNull(dispatchedAction)

        composeRule.runOnIdle {
            online = true
            pending = true
        }
        composeRule.onNodeWithText(context.getString(R.string.workspace_pending_sync)).assertIsDisplayed()
        composeRule.onNodeWithText(startLabel).assertIsDisplayed().assertIsNotEnabled()
        assertNull(dispatchedAction)
    }

    private fun sampleTask(
        id: String,
        title: String,
        status: TaskStatus = TaskStatus.Pending,
        priority: Priority = Priority.Medium,
        dueDate: Instant? = null,
    ): Task =
        Task(
            id = id,
            title = title,
            status = status,
            priority = priority,
            dueDate = dueDate,
        )
}
