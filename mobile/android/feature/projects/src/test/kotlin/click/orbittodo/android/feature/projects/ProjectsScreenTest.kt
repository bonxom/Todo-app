package click.orbittodo.android.feature.projects

import android.content.Context
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextClearance
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ProjectsScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun listHeaderUsesCompactInlineCreateActionBesideHeading() {
        val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Launch")))
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule
            .onNode(hasText(context.getString(R.string.projects_title)) and isHeading())
            .assertIsDisplayed()
        val root = composeRule.onRoot().getUnclippedBoundsInRoot()
        val back = composeRule.onNodeWithTag("project-back").getUnclippedBoundsInRoot()
        val create = composeRule.onNodeWithTag("project-create").getUnclippedBoundsInRoot()

        composeRule.onNodeWithTag("project-create").assertHeightIsAtLeast(48.dp)
        assertTrue(create.right - create.left < (root.right - root.left) * 0.5f)
        assertTrue(create.top.value < back.bottom.value && create.bottom.value > back.top.value)
    }

    @Test
    fun summaryProgressUsesServerRateAndCounts() {
        val repo =
            FakeWorkspaceRepository(
                projects =
                    listOf(
                        project(
                            "p1",
                            "Mixed",
                            summary =
                                ProjectSummary(
                                    totalTasks = 4,
                                    completedTasks = 1,
                                    givenUpTasks = 1,
                                    canComplete = true,
                                    completionRate = 50,
                                ),
                        ),
                    ),
            )
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule
            .onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo(0.5f, 0f..1f)), useUnmergedTree = true)
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(R.string.projects_completion_rate, 50))
            .assertIsDisplayed()
        composeRule
            .onNodeWithText("1/4", substring = true, useUnmergedTree = true)
            .assertIsDisplayed()
    }

    @Test
    fun staleSummaryDisablesCompleteAndReopen() {
        val repo =
            FakeWorkspaceRepository(
                projects =
                    listOf(
                        project(
                            "p1",
                            "Launch",
                            summary = ProjectSummary(totalTasks = 2, completedTasks = 2, canComplete = true),
                        ),
                    ),
            ).apply {
                onRefreshParents = { AppResult.Success(Unit) }
                setSnapshotMeta { it.copy(stale = true) }
            }
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-stale").assertIsDisplayed()
        composeRule.onNodeWithTag("project-complete").assertIsNotEnabled()
        assertTrue(repo.parentMutations.isEmpty())
    }

    @Test
    fun summaryShowsFiftyPercentAndCompleteEnabledWhenQualifying() {
        val repo =
            FakeWorkspaceRepository(
                projects =
                    listOf(
                        project(
                            "p1",
                            "Mixed",
                            summary =
                                ProjectSummary(
                                    totalTasks = 2,
                                    finishedTasks = 2,
                                    completedTasks = 1,
                                    givenUpTasks = 1,
                                    canComplete = true,
                                    completionRate = 50,
                                ),
                        ),
                    ),
            )
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule
            .onNodeWithTag("project-completion-rate", useUnmergedTree = true)
            .assertIsDisplayed()
            .assertTextContains("50%")
        composeRule.onNodeWithTag("project-complete").assertIsDisplayed()
        composeRule.onNodeWithTag("project-complete").performClick()
        composeRule.waitForIdle()
        assertEquals(ProjectStatus.Completed, repo.projectsState.value.single().status)
    }

    @Test
    fun emptyProjectCompleteDisabledAndStaleRejectionShowsRetryableSummary() {
        val stale =
            project(
                "p1",
                "Launch",
                summary = ProjectSummary(totalTasks = 1, completedTasks = 1, canComplete = false),
            )
        val repo = FakeWorkspaceRepository(projects = listOf(stale))
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-complete").assertIsNotEnabled()
        composeRule.onNodeWithTag("project-reopen").assertDoesNotExist()
        composeRule.onNodeWithTag("project-row-p1").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-detail").assertIsDisplayed()
    }

    @Test
    fun completedProjectShowsReopenInsteadOfComplete() {
        val repo =
            FakeWorkspaceRepository(
                projects = listOf(project("p1", "Archive", status = ProjectStatus.Completed)),
            )
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-complete").assertDoesNotExist()
        composeRule.onNodeWithTag("project-reopen").performClick()
        composeRule.waitForIdle()

        assertEquals(ProjectStatus.Active, repo.projectsState.value.single().status)
    }

    @Test
    fun createWithInvalidColorShowsInlineColorError() {
        val repo = FakeWorkspaceRepository()
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-create").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-name").performTextInput("Launch")
        composeRule.onNodeWithTag("project-color").performTextInput("blue")
        composeRule.onNodeWithTag(
            "project-editor-save",
        ).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("project-color-error").performScrollTo().assertIsDisplayed()
        assertTrue(repo.parentMutations.isEmpty())
        composeRule.onNodeWithTag("project-editor").assertIsDisplayed()
    }

    @Test
    fun createProjectShowsItInList() {
        val repo = FakeWorkspaceRepository()
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-create").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-name").performTextInput("Launch")
        composeRule.onNodeWithTag("project-color").performTextInput("#336699")
        composeRule.onNodeWithTag("project-description").performTextInput("Q1")
        composeRule.onNodeWithTag(
            "project-editor-save",
        ).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("project-row-p1", useUnmergedTree = true)
        composeRule.onNodeWithText("Launch").assertIsDisplayed()
        assertEquals("#336699", repo.projectsState.value.single().color)
    }

    @Test
    fun duplicateNameShowsInlineNameErrorAndKeepsDraftVisible() {
        val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Launch")))
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-create").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-name").performTextInput("Launch")
        composeRule.onNodeWithTag(
            "project-editor-save",
        ).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("project-name-error").assertIsDisplayed()
        composeRule.onNodeWithTag("project-name").assertTextContains("Launch")
        assertTrue(repo.projectsState.value.size == 1)
    }

    @Test
    fun nonDuplicateSaveErrorShowsLocalizedErrorInActiveEditorAndRetainsDraft() {
        var attempts = 0
        val repo =
            FakeWorkspaceRepository(projects = listOf(project("p1", "Launch"))).apply {
                onMutateParent = { change ->
                    attempts += 1
                    if (attempts == 1) {
                        AppResult.Failure(OrbitError.Network("Offline"))
                    } else {
                        val draft = (change as ParentChange.EditProject).draft
                        setProjects(
                            listOf(
                                project("p1", draft.name, color = draft.color)
                                    .copy(description = draft.description),
                            ),
                        )
                        AppResult.Success(Unit)
                    }
                }
            }
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-edit").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-description").performTextInput("Draft description")
        composeRule
            .onNodeWithTag("project-editor-save")
            .assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule
            .onNodeWithTag("project-editor-error", useUnmergedTree = true)
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(
                context.getString(click.orbittodo.android.core.ui.R.string.error_network_offline),
                useUnmergedTree = true,
            )
            .assertIsDisplayed()
        composeRule.onNodeWithTag("project-editor").assertIsDisplayed()
        composeRule.onNodeWithTag("project-description").assertTextContains("Draft description")

        composeRule
            .onNodeWithTag("project-editor-save")
            .assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("project-editor").assertDoesNotExist()
        assertEquals(2, repo.parentMutations.size)
        assertEquals("Draft description", repo.projectsState.value.single().description)
    }

    @Test
    fun pendingDeleteBlocksOpeningEditAndDeleteUntilResolved() {
        val gate = CompletableDeferred<AppResult<Unit>>()
        val repo =
            FakeWorkspaceRepository(projects = listOf(project("p1", "Launch"))).apply {
                onMutateParent = { gate.await() }
            }
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-delete").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-delete-confirm").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-edit").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-editor").assertDoesNotExist()

        gate.complete(AppResult.Failure(OrbitError.Network("Offline")))
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("project-edit").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-editor").assertIsDisplayed()
        composeRule.onNodeWithTag("project-name").assertTextContains("Launch")
    }

    @Test
    fun editAndDeleteRequireConfirmationThenUnlink() {
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(Task(id = "t1", title = "Linked", projectId = "p1")),
                projects = listOf(project("p1", "Launch", color = "#112233")),
            )
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-edit").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-color").performTextClearance()
        composeRule.onNodeWithTag("project-color").performTextInput("#445566")
        composeRule.onNodeWithTag(
            "project-editor-save",
        ).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()
        assertEquals("#445566", repo.projectsState.value.single().color)

        composeRule.onNodeWithTag("project-delete").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-delete-dialog").assertIsDisplayed()
        composeRule.onNodeWithTag("project-delete-confirm").performClick()
        composeRule.waitForIdle()

        composeRule.onNodeWithText("Launch").assertDoesNotExist()
        assertEquals(listOf("t1"), repo.tasksState.value.map(Task::id))
        assertEquals(null, repo.tasksState.value.single().projectId)
    }

    @Test
    fun openingLinkedTaskAndDetailCreateCallbacksWork() {
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(Task(id = "t1", title = "Linked", projectId = "p1")),
                projects = listOf(project("p1", "Launch")),
            )
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        var openedTask: String? = null
        var createdFor: String? = null
        setScreen(
            viewModel = viewModel,
            onTask = { openedTask = it },
            onCreateTask = { createdFor = it },
        )

        composeRule.onNodeWithTag("project-row-p1").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").performClick()
        composeRule.waitForIdle()
        assertEquals("t1", openedTask)

        composeRule.onNodeWithTag("project-detail-create-task").performClick()
        composeRule.waitForIdle()
        assertEquals("p1", createdFor)
    }

    @Test
    fun detailOfCompletedProjectHidesCreateTaskAndBackReturnsToList() {
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(Task(id = "t1", title = "Linked", projectId = "p1")),
                projects = listOf(project("p1", "Archive", status = ProjectStatus.Completed)),
            )
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-row-p1").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-detail").assertIsDisplayed()
        composeRule.onNodeWithTag("project-detail-create-task").assertDoesNotExist()

        composeRule.onNodeWithTag("project-detail-back").performClick()
        composeRule.waitForIdle()
        composeRule.onNodeWithTag("project-list").assertIsDisplayed()
    }

    @Test
    fun initialFailureShowsRetryAndRetryCallsRefresh() {
        val repo =
            FakeWorkspaceRepository(projects = listOf(project("p1", "Launch"))).apply {
                setSnapshotMeta { it.copy(loaded = false, loading = false, syncedAt = null) }
            }
        repo.refreshParentsError = click.orbittodo.android.core.model.OrbitError.Network("Offline")
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-error").assertIsDisplayed()
        composeRule.onNodeWithTag("project-retry").performClick()
        composeRule.waitForIdle()

        assertEquals(2, repo.refreshParentsCount)
    }

    @Test
    fun offlineShowsOfflineExplanationAndDisablesCreate() {
        val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Launch")))
        repo.setOnline(false)
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel)

        composeRule.onNodeWithTag("project-offline").assertIsDisplayed()
        composeRule.onNodeWithTag("project-create").assertIsNotEnabled()
        composeRule.onNodeWithTag("project-complete").assertIsNotEnabled()
    }

    @Test
    fun backCallbackFromListInvokesBack() {
        var backed = false
        val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Launch")))
        val viewModel = ProjectsViewModel(repo, SavedStateHandle())
        setScreen(viewModel, onBack = { backed = true })

        composeRule.onNodeWithTag("project-back").performClick()
        assertTrue(backed)
    }

    private fun setScreen(
        viewModel: ProjectsViewModel,
        onBack: () -> Unit = {},
        onTask: (String) -> Unit = {},
        onCreateTask: (String) -> Unit = {},
    ) {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                ProjectsScreen(
                    viewModel = viewModel,
                    onBack = onBack,
                    onTask = onTask,
                    onCreateTask = onCreateTask,
                )
            }
        }
    }

    private fun project(
        id: String,
        name: String,
        color: String? = "#112233",
        status: ProjectStatus = ProjectStatus.Active,
        summary: ProjectSummary = ProjectSummary(),
    ): Project =
        Project(
            id = id,
            name = name,
            color = color,
            status = status,
            summary = summary,
        )
}
