package click.orbittodo.android.feature.tasks

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.DEFAULT_CATEGORY_NAME
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant
import click.orbittodo.android.core.ui.R as UiR

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TaskDetailScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun pendingTaskOffersOnlyStartAndHidesGiveUpFinishRestore() {
        var selectedAction: TaskAction? = null
        setContent(
            TaskDetailUiState(
                task = task(status = TaskStatus.Pending),
                isOnline = true,
            ),
            onAction = { selectedAction = it },
        )

        composeRule.onNodeWithTag("task-start").assertIsDisplayed().performClick()
        composeRule.onNodeWithTag("task-finish").assertDoesNotExist()
        composeRule.onNodeWithTag("task-give-up").assertDoesNotExist()
        composeRule.onNodeWithTag("task-restore").assertDoesNotExist()
        assertEquals(TaskAction.Start, selectedAction)
    }

    @Test
    fun inProgressTaskOffersFinishAndGiveUp() {
        val actions = mutableListOf<TaskAction>()
        setContent(
            TaskDetailUiState(
                task = task(status = TaskStatus.InProgress),
                isOnline = true,
            ),
            onAction = { actions += it },
        )

        composeRule.onNodeWithTag("task-start").assertDoesNotExist()
        composeRule.onNodeWithTag("task-restore").assertDoesNotExist()
        composeRule.onNodeWithTag("task-finish").performClick()
        composeRule.onNodeWithTag("task-give-up").performClick()

        assertEquals(listOf(TaskAction.Finish, TaskAction.GiveUp), actions)
    }

    @Test
    fun completedTaskOffersRestoreOnly() {
        setContent(
            TaskDetailUiState(
                task = task(status = TaskStatus.Completed),
                isOnline = true,
            ),
        )
        composeRule.onNodeWithTag("task-restore").assertIsDisplayed()
        composeRule.onNodeWithTag("task-start").assertDoesNotExist()
        composeRule.onNodeWithTag("task-finish").assertDoesNotExist()
        composeRule.onNodeWithTag("task-give-up").assertDoesNotExist()
    }

    @Test
    fun givenUpTaskOffersRestoreOnly() {
        setContent(
            TaskDetailUiState(
                task = task(status = TaskStatus.GivenUp),
                isOnline = true,
            ),
        )
        composeRule.onNodeWithTag("task-restore").assertIsDisplayed()
        composeRule.onNodeWithTag("task-start").assertDoesNotExist()
        composeRule.onNodeWithTag("task-finish").assertDoesNotExist()
        composeRule.onNodeWithTag("task-give-up").assertDoesNotExist()
    }

    @Test
    fun detailShowsDescriptionAssignmentsTimesAndEdit() {
        var editClicked = false
        setContent(
            TaskDetailUiState(
                task =
                    task(
                        description = "Detailed description",
                        categoryId = "c1",
                        projectId = "p1",
                        startDate = Instant.parse("2026-12-30T01:00:00Z"),
                        dueDate = Instant.parse("2026-12-31T10:00:00Z"),
                    ),
                categoryName = "Work",
                projectName = "Launch",
                isOnline = true,
            ),
            onEdit = { editClicked = true },
        )

        composeRule.onNodeWithTag("task-detail-title").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-description").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-category").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-project").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-start").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-due").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-edit").performScrollTo().performClick()
        assertTrue(editClicked)
    }

    @Test
    fun deleteRequiresConfirmationAndInvokesCallbacks() {
        var deleteRequested = false
        var dismissRequested = false
        var confirmRequested = false
        var state by mutableStateOf(
            TaskDetailUiState(task = task(), isOnline = true),
        )
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TaskDetailContent(
                    state = state,
                    onBack = {},
                    onEdit = {},
                    onAction = {},
                    onRequestDelete = {
                        deleteRequested = true
                        state = state.copy(showDeleteDialog = true)
                    },
                    onDismissDelete = {
                        dismissRequested = true
                        state = state.copy(showDeleteDialog = false)
                    },
                    onConfirmDelete = { confirmRequested = true },
                    onRefresh = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-detail-delete").performClick()
        assertTrue(deleteRequested)
        composeRule.onNodeWithTag("task-delete-confirm").assertIsDisplayed()
        composeRule.onNodeWithTag("task-delete-cancel").performClick()
        assertTrue(dismissRequested)
        composeRule.onNodeWithTag("task-delete-confirm").assertDoesNotExist()
        assertFalse(confirmRequested)

        composeRule.onNodeWithTag("task-detail-delete").performClick()
        composeRule.onNodeWithTag("task-delete-confirm").performClick()
        assertTrue(confirmRequested)
    }

    @Test
    fun offlineDisablesEditTransitionsAndDelete() {
        val actions = mutableListOf<TaskAction>()
        setContent(
            TaskDetailUiState(
                task = task(status = TaskStatus.InProgress),
                isOnline = false,
            ),
            onAction = { actions += it },
        )

        composeRule.onNodeWithTag("task-detail-offline").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-edit").assertIsNotEnabled()
        composeRule.onNodeWithTag("task-detail-delete").assertIsNotEnabled()
        composeRule.onNodeWithTag("task-finish").assertIsNotEnabled()
        composeRule.onNodeWithTag("task-give-up").assertIsNotEnabled()
        assertTrue(actions.isEmpty())
    }

    @Test
    fun errorShowsRetryAndCallsRefresh() {
        var retried = false
        setContent(
            TaskDetailUiState(
                task = task(),
                error = OrbitError.Network("Offline"),
                isOnline = true,
            ),
            onRefresh = { retried = true },
        )

        composeRule.onNodeWithTag("task-detail-error").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-retry").performClick()
        assertTrue(retried)
    }

    @Test
    fun missingTaskShowsNotAvailableInsteadOfEmptyDetail() {
        setContent(
            TaskDetailUiState(
                task = null,
                loading = false,
                missing = true,
                isOnline = true,
            ),
        )

        composeRule.onNodeWithTag("task-detail-missing").assertIsDisplayed()
        composeRule.onNodeWithTag("task-detail-edit").assertDoesNotExist()
        composeRule.onNodeWithTag("task-detail-delete").assertDoesNotExist()
        composeRule.onNodeWithTag("task-detail-title").assertDoesNotExist()
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun protectedCategoryIsLocalizedInVietnameseDetail() {
        val context = ApplicationProvider.getApplicationContext<android.content.Context>()
        setContent(
            TaskDetailUiState(
                task = task(categoryId = "default"),
                categoryName = DEFAULT_CATEGORY_NAME,
                isOnline = true,
            ),
        )

        composeRule.onNodeWithTag("task-detail-category").assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.workspace_uncategorized))
            .assertIsDisplayed()
        composeRule.onNodeWithText(DEFAULT_CATEGORY_NAME).assertDoesNotExist()
    }

    @Test
    fun actionHierarchySeparatesDangerDeleteAndMeetsTouchTargets() {
        setContent(
            TaskDetailUiState(
                task = task(status = TaskStatus.Pending, priority = Priority.High),
                isOnline = true,
            ),
        )

        composeRule
            .onNodeWithTag("task-start")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithTag("task-detail-edit")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithTag("task-detail-delete")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
    }

    private fun setContent(
        state: TaskDetailUiState,
        onAction: (TaskAction) -> Unit = {},
        onBack: () -> Unit = {},
        onEdit: () -> Unit = {},
        onRequestDelete: () -> Unit = {},
        onDismissDelete: () -> Unit = {},
        onConfirmDelete: () -> Unit = {},
        onRefresh: () -> Unit = {},
    ) {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TaskDetailContent(
                    state = state,
                    onBack = onBack,
                    onEdit = onEdit,
                    onAction = onAction,
                    onRequestDelete = onRequestDelete,
                    onDismissDelete = onDismissDelete,
                    onConfirmDelete = onConfirmDelete,
                    onRefresh = onRefresh,
                )
            }
        }
    }

    private fun task(
        id: String = "t1",
        title: String = "Prepare report",
        description: String? = null,
        status: TaskStatus = TaskStatus.Pending,
        priority: Priority = Priority.Medium,
        categoryId: String? = null,
        projectId: String? = null,
        startDate: Instant? = null,
        dueDate: Instant? = null,
    ): Task =
        Task(
            id = id,
            title = title,
            description = description,
            status = status,
            priority = priority,
            categoryId = categoryId,
            projectId = projectId,
            startDate = startDate,
            dueDate = dueDate,
        )
}

@OptIn(ExperimentalCoroutinesApi::class)
class TaskDetailViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun loadsTaskAndSendsAllowedLifecycleTransition() =
        runTest {
            val repo = FakeWorkspaceRepository(tasks = listOf(task(status = TaskStatus.Pending)))
            val viewModel = TaskDetailViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()

            val loaded = viewModel.uiState.value
            assertEquals("t1", loaded.task?.id)
            assertFalse(loaded.loading)
            assertEquals(listOf("t1"), repo.refreshedTaskIds)

            viewModel.onAction(TaskAction.Finish)
            viewModel.onAction(TaskAction.GiveUp)
            advanceUntilIdle()

            assertTrue(repo.taskMutations.isEmpty())
            viewModel.onAction(TaskAction.Start)
            advanceUntilIdle()

            assertEquals(
                listOf(TaskChange.Transition(id = "t1", action = TaskAction.Start)),
                repo.taskMutations,
            )
            assertEquals(TaskStatus.InProgress, viewModel.uiState.value.task?.status)
        }

    @Test
    fun guardsDuplicateActionsWhileInFlight() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(tasks = listOf(task(status = TaskStatus.InProgress))).apply {
                    onMutate = { gate.await() }
                }
            val viewModel = TaskDetailViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()

            viewModel.onAction(TaskAction.Finish)
            viewModel.onAction(TaskAction.Finish)
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.isBusy)
            assertEquals(1, repo.taskMutations.size)

            gate.complete(AppResult.Success(Unit))
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.isBusy)
            assertEquals(1, repo.taskMutations.size)
        }

    @Test
    fun offlineBlocksLifecycleAndDelete() =
        runTest {
            val repo = FakeWorkspaceRepository(tasks = listOf(task(status = TaskStatus.Pending)))
            val viewModel = TaskDetailViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            repo.setOnline(false)
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.isOnline)
            viewModel.onAction(TaskAction.Start)
            viewModel.onRequestDelete()
            advanceUntilIdle()

            assertTrue(repo.taskMutations.isEmpty())
            assertFalse(viewModel.uiState.value.showDeleteDialog)
            assertEquals("t1", viewModel.uiState.value.task?.id)
        }

    @Test
    fun staleTransitionConflictReloadsAndExplains() =
        runTest {
            val staleTask = task(status = TaskStatus.InProgress)
            val error =
                OrbitError.Validation(
                    message = "Already completed",
                    serverCode = OrbitErrorCodes.TASK_CANNOT_FINISH,
                )
            var mutated = false
            val repo =
                FakeWorkspaceRepository(tasks = listOf(staleTask)).apply {
                    onMutate = {
                        mutated = true
                        AppResult.Failure(error)
                    }
                    onRefreshTask = {
                        if (mutated) {
                            setTasks(listOf(staleTask.copy(status = TaskStatus.Completed)))
                        }
                        AppResult.Success(Unit)
                    }
                }
            val viewModel = TaskDetailViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()

            viewModel.onAction(TaskAction.Finish)
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertTrue(state.conflict)
            assertEquals(error, state.error)
            assertFalse(state.isBusy)
            assertEquals(listOf("t1", "t1"), repo.refreshedTaskIds)
            assertEquals(TaskStatus.Completed, state.task?.status)
        }

    @Test
    fun refreshFailureIsTransientAndClearedAfterSuccessfulRetry() =
        runTest {
            val existing = task(title = "Existing report")
            val error = OrbitError.Network("Offline")
            var refreshCalls = 0
            val repo =
                FakeWorkspaceRepository(tasks = listOf(existing)).apply {
                    onRefreshTask = {
                        refreshCalls += 1
                        if (refreshCalls == 2) AppResult.Failure(error) else AppResult.Success(Unit)
                    }
                }
            val viewModel = TaskDetailViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            assertEquals(existing, viewModel.uiState.value.task)

            viewModel.refresh()
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertEquals(error, failed.error)
            assertFalse(failed.conflict)
            assertEquals(existing, failed.task)

            viewModel.refresh()
            advanceUntilIdle()

            val recovered = viewModel.uiState.value
            assertNull(recovered.error)
            assertFalse(recovered.conflict)
            assertEquals(existing, recovered.task)
            assertEquals(listOf("t1", "t1", "t1"), repo.refreshedTaskIds)
        }

    @Test
    fun deletesOnlyAfterConfirmationAndSignalsClosed() =
        runTest {
            val repo = FakeWorkspaceRepository(tasks = listOf(task()))
            val viewModel = TaskDetailViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()

            viewModel.onRequestDelete()
            assertTrue(viewModel.uiState.value.showDeleteDialog)
            viewModel.onDismissDelete()
            assertFalse(viewModel.uiState.value.showDeleteDialog)
            assertTrue(repo.taskMutations.isEmpty())

            viewModel.onRequestDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.showDeleteDialog)
            assertTrue(viewModel.uiState.value.deleted)
            assertEquals(listOf(TaskChange.Delete("t1")), repo.taskMutations)
            assertNull(viewModel.uiState.value.task)
        }

    @Test
    fun deleteFailureKeepsTaskAndErrorAndPreventsDuplicateConfirm() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(tasks = listOf(task())).apply {
                    onMutate = { gate.await() }
                }
            val viewModel = TaskDetailViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            viewModel.onRequestDelete()
            viewModel.onConfirmDelete()
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.isBusy)
            assertEquals(1, repo.taskMutations.size)

            gate.complete(AppResult.Failure(OrbitError.Network("Offline")))
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(OrbitError.Network("Offline"), state.error)
            assertFalse(state.deleted)
            assertFalse(state.showDeleteDialog)
            assertFalse(state.isBusy)
            assertEquals("t1", state.task?.id)
        }

    private fun task(
        id: String = "t1",
        title: String = "Prepare report",
        status: TaskStatus = TaskStatus.Pending,
    ): Task = Task(id = id, title = title, status = status)
}
