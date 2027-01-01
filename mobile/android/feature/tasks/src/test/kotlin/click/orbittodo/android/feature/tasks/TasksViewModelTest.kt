package click.orbittodo.android.feature.tasks

import androidx.lifecycle.SavedStateHandle
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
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

@OptIn(ExperimentalCoroutinesApi::class)
class TasksViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun coldListRefreshShowsLoadingUntilFirstSnapshotThenLoadsRows() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(tasks = listOf(task("t1", "Prepare report"))).apply {
                    setSnapshotMeta {
                        it.copy(loaded = false, loading = true, syncedAt = null)
                    }
                    onRefreshParents = { AppResult.Success(Unit) }
                    onRefresh = {
                        gate.await()
                        setSnapshotMeta {
                            it.copy(loaded = true, loading = false, syncedAt = 42L)
                        }
                        AppResult.Success(Unit)
                    }
                }

            val viewModel = TasksViewModel(repo, SavedStateHandle())

            val loadingState = viewModel.uiState.value
            assertTrue(loadingState.initialLoading)
            assertTrue(loadingState.tasks.isEmpty())
            assertNull(loadingState.error)
            assertEquals(listOf(TaskQuery()), repo.refreshedQueries)
            assertEquals(1, repo.refreshedQueries.size)

            gate.complete(AppResult.Success(Unit))
            advanceUntilIdle()

            val loadedState = viewModel.uiState.value
            assertFalse(loadedState.initialLoading)
            assertEquals(listOf("t1"), loadedState.tasks.map(Task::id))
            assertEquals(42L, loadedState.syncedAt)
            assertNull(loadedState.error)
            assertEquals(1, repo.refreshedQueries.size)
        }

    @Test
    fun exposesProjectsForFilterChips() =
        runTest {
            val projects = listOf(project("p1", "Work"), project("p2", "Home"))
            val repo = FakeWorkspaceRepository(projects = projects)

            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            assertEquals(projects, viewModel.uiState.value.projects)
        }

    @Test
    fun searchDraftDoesNotQueryUntilTrimmedSubmitViaIme() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            repo.refreshedQueries.clear()

            viewModel.onSearchDraftChange("  report  ")
            advanceUntilIdle()

            assertEquals("  report  ", viewModel.uiState.value.searchDraft)
            assertEquals(TaskQuery(), viewModel.uiState.value.query)
            assertTrue(repo.refreshedQueries.isEmpty())

            viewModel.onSearchSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals("report", state.searchDraft)
            assertEquals(TaskQuery(search = "report"), state.query)
            assertEquals(listOf(TaskQuery(search = "report")), repo.refreshedQueries)
        }

    @Test
    fun filtersAndStandaloneSelectionBuildQueryAndResetDraftSearch() =
        runTest {
            val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Work")))
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            repo.refreshedQueries.clear()

            viewModel.onSearchDraftChange("report")
            viewModel.onSearchSubmit()
            viewModel.onStatusSelected(TaskStatus.Completed)
            advanceUntilIdle()

            assertEquals(
                TaskQuery(search = "report", status = TaskStatus.Completed),
                viewModel.uiState.value.query,
            )

            viewModel.onProjectSelected("p1")
            advanceUntilIdle()
            assertEquals(
                TaskQuery(search = "report", status = TaskStatus.Completed, projectId = "p1"),
                viewModel.uiState.value.query,
            )

            viewModel.onProjectSelected(STANDALONE_PROJECT_ID)
            advanceUntilIdle()
            assertEquals(STANDALONE_PROJECT_ID, viewModel.uiState.value.query.projectId)

            assertEquals(
                listOf(
                    TaskQuery(search = "report"),
                    TaskQuery(search = "report", status = TaskStatus.Completed),
                    TaskQuery(search = "report", status = TaskStatus.Completed, projectId = "p1"),
                    TaskQuery(
                        search = "report",
                        status = TaskStatus.Completed,
                        projectId = STANDALONE_PROJECT_ID,
                    ),
                ),
                repo.refreshedQueries,
            )
        }

    @Test
    fun clearFiltersResetsQueryAndDraftAndRefreshes() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            viewModel.onSearchDraftChange("report")
            viewModel.onSearchSubmit()
            viewModel.onStatusSelected(TaskStatus.Pending)
            viewModel.onProjectSelected("p1")
            advanceUntilIdle()
            repo.refreshedQueries.clear()

            viewModel.onClearFilters()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals("", state.searchDraft)
            assertEquals(TaskQuery(), state.query)
            assertEquals(listOf(TaskQuery()), repo.refreshedQueries)
        }

    @Test
    fun rapidQueryChangesUseLatestQueryAndIgnoreLateFailure() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("old", "old report", status = TaskStatus.Pending),
                            task("new", "new report", status = TaskStatus.Completed),
                        ),
                ).apply {
                    onRefresh = { query ->
                        if (query.search == "old") {
                            gate.await()
                        } else {
                            AppResult.Success(Unit)
                        }
                    }
                }
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onSearchDraftChange("old")
            viewModel.onSearchSubmit()
            advanceUntilIdle()
            assertEquals("old", viewModel.uiState.value.query.search)

            viewModel.onSearchDraftChange("new")
            viewModel.onSearchSubmit()
            advanceUntilIdle()

            val latest = viewModel.uiState.value
            assertEquals("new", latest.query.search)
            assertEquals(listOf("new"), latest.tasks.map(Task::id))
            assertNull(latest.error)

            gate.complete(AppResult.Failure(OrbitError.Network("late failure")))
            advanceUntilIdle()

            val afterLateFailure = viewModel.uiState.value
            assertEquals("new", afterLateFailure.query.search)
            assertEquals(listOf("new"), afterLateFailure.tasks.map(Task::id))
            assertNull(afterLateFailure.error)
        }

    @Test
    fun statusAndStandaloneQueriesReturnOnlyMatchingTasks() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("t1", status = TaskStatus.Pending, projectId = "p1"),
                            task("t2", status = TaskStatus.Completed, projectId = null),
                            task("t3", status = TaskStatus.Completed, projectId = "p1"),
                        ),
                )
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onStatusSelected(TaskStatus.Completed)
            advanceUntilIdle()
            assertEquals(listOf("t2", "t3"), viewModel.uiState.value.tasks.map(Task::id))

            viewModel.onProjectSelected(STANDALONE_PROJECT_ID)
            advanceUntilIdle()
            assertEquals(
                TaskQuery(status = TaskStatus.Completed, projectId = STANDALONE_PROJECT_ID),
                viewModel.uiState.value.query,
            )
            assertEquals(listOf("t2"), viewModel.uiState.value.tasks.map(Task::id))
        }

    @Test
    fun initialFailureWithoutContentExposesErrorInsteadOfEmptyList() =
        runTest {
            val error = OrbitError.Network("Offline")
            val repo =
                FakeWorkspaceRepository(tasks = listOf(task("t1"))).apply {
                    setSnapshotMeta {
                        it.copy(loaded = false, loading = true, syncedAt = null, error = error)
                    }
                    onRefresh = {
                        setSnapshotMeta {
                            it.copy(loaded = false, loading = false, syncedAt = null, error = error)
                        }
                        AppResult.Failure(error)
                    }
                }

            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.initialLoading)
            assertTrue(state.tasks.isEmpty())
            assertNull(state.syncedAt)
            assertEquals(error, state.error)
        }

    @Test
    fun failedRefreshKeepsLastGoodTasksAndReportsStaleError() =
        runTest {
            val repo =
                FakeWorkspaceRepository(tasks = listOf(task("t1", "Keep me"))).apply {
                    onRefreshParents = { AppResult.Success(Unit) }
                }
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            val syncedAt = viewModel.uiState.value.syncedAt
            assertNotNull(syncedAt)

            repo.setSnapshotMeta { it.copy(stale = true) }
            repo.refreshError = OrbitError.Network("Offline")
            viewModel.onRefresh()
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertEquals(listOf("t1"), failed.tasks.map(Task::id))
            assertTrue(failed.stale)
            assertEquals(syncedAt, failed.syncedAt)
            assertEquals(OrbitError.Network("Offline"), failed.error)
            assertFalse(failed.refreshing)

            repo.refreshError = null
            repo.setSnapshotMeta { it.copy(stale = false) }
            viewModel.onRefresh()
            advanceUntilIdle()

            val recovered = viewModel.uiState.value
            assertNull(recovered.error)
            assertFalse(recovered.stale)
            assertEquals(listOf("t1"), recovered.tasks.map(Task::id))
            assertEquals(3, repo.refreshedQueries.size)
        }

    @Test
    fun refreshWithContentReportsRefreshingWhileKeepingRows() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo = FakeWorkspaceRepository(tasks = listOf(task("t1")))
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            assertEquals(listOf("t1"), viewModel.uiState.value.tasks.map(Task::id))

            repo.onRefresh = { gate.await() }
            viewModel.onRefresh()

            val refreshing = viewModel.uiState.value
            assertTrue(refreshing.refreshing)
            assertEquals(listOf("t1"), refreshing.tasks.map(Task::id))

            gate.complete(AppResult.Success(Unit))
            advanceUntilIdle()
            assertFalse(viewModel.uiState.value.refreshing)
        }

    @Test
    fun loadMoreAppendsUniqueIdsInServerOrderAndClearsHasMore() =
        runTest {
            val first = task("t1", "First")
            val second = task("t2", "Second")
            val repo =
                FakeWorkspaceRepository(tasks = listOf(first)).apply {
                    val query = TaskQuery()
                    setQueryHasMore(query, true)
                    onLoadMore = {
                        setTasks(listOf(first, second, first.copy(title = "Duplicate")))
                        setQueryHasMore(query, false)
                        AppResult.Success(Unit)
                    }
                }
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.hasMore)

            viewModel.onLoadMore()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(listOf("t1", "t2"), state.tasks.map(Task::id))
            assertEquals("First", state.tasks.first().title)
            assertFalse(state.hasMore)
            assertFalse(state.loadingMore)
            assertNull(state.loadMoreError)
            assertEquals(listOf(TaskQuery()), repo.loadedMoreQueries)
        }

    @Test
    fun loadMoreFailureKeepsRowsAndRetryCanAppend() =
        runTest {
            val first = task("t1", "First")
            val second = task("t2", "Second")
            val repo =
                FakeWorkspaceRepository(tasks = listOf(first)).apply {
                    val query = TaskQuery()
                    setQueryHasMore(query, true)
                }
            var attempts = 0
            repo.onLoadMore = {
                attempts += 1
                if (attempts == 1) {
                    AppResult.Failure(OrbitError.Network("Offline"))
                } else {
                    repo.setTasks(listOf(first, second))
                    repo.setQueryHasMore(TaskQuery(), false)
                    AppResult.Success(Unit)
                }
            }
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onLoadMore()
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertEquals(listOf("t1"), failed.tasks.map(Task::id))
            assertEquals(OrbitError.Network("Offline"), failed.loadMoreError)
            assertTrue(failed.hasMore)
            assertFalse(failed.loadingMore)

            viewModel.onLoadMore()
            advanceUntilIdle()

            val recovered = viewModel.uiState.value
            assertEquals(listOf("t1", "t2"), recovered.tasks.map(Task::id))
            assertNull(recovered.loadMoreError)
            assertFalse(recovered.hasMore)
            assertEquals(2, attempts)
        }

    @Test
    fun restoresQueryDraftAndSelectedTaskFromSavedStateHandle() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("t1", "report draft", status = TaskStatus.Completed, projectId = "p1"),
                            task("t2", "report final", status = TaskStatus.Completed, projectId = "p1"),
                        ),
                    projects = listOf(project("p1", "Work")),
                )
            val savedState = SavedStateHandle()
            val original = TasksViewModel(repo, savedState)
            original.onSearchDraftChange("report")
            original.onSearchSubmit()
            original.onStatusSelected(TaskStatus.Completed)
            original.onProjectSelected("p1")
            advanceUntilIdle()
            original.onTaskSelected("t2")

            val restored = TasksViewModel(repo, savedState)
            advanceUntilIdle()
            restored.onRefresh()
            advanceUntilIdle()

            val state = restored.uiState.value
            assertEquals("report", state.searchDraft)
            assertEquals(
                TaskQuery(search = "report", status = TaskStatus.Completed, projectId = "p1"),
                state.query,
            )
            assertEquals("t2", state.selectedTaskId)
            assertEquals(listOf("t1", "t2"), state.tasks.map(Task::id))
        }

    @Test
    fun coldStartRefreshesParentsSoFreshProjectsAppearWithoutCachedRows() =
        runTest {
            val freshProjects = listOf(project("p1", "Work"), project("p2", "Home"))
            val repo =
                FakeWorkspaceRepository(projects = emptyList()).apply {
                    onRefreshParents = {
                        setProjects(freshProjects)
                        AppResult.Success(Unit)
                    }
                }

            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            assertEquals(1, repo.refreshParentsCount)
            assertEquals(freshProjects, viewModel.uiState.value.projects)
        }

    @Test
    fun resumeRefreshesParentsAfterInitialColdLoadAndReturn() =
        runTest {
            val coldProjects = listOf(project("p1", "Work"))
            val returnedProjects = listOf(project("p1", "Work"), project("p2", "Home"))
            val repo =
                FakeWorkspaceRepository(projects = coldProjects).apply {
                    onRefreshParents = { AppResult.Success(Unit) }
                }
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            assertEquals(1, repo.refreshParentsCount)

            repo.onRefreshParents = {
                repo.setProjects(returnedProjects)
                AppResult.Success(Unit)
            }
            viewModel.onResume()
            advanceUntilIdle()
            assertEquals(1, repo.refreshParentsCount)

            viewModel.onResume()
            advanceUntilIdle()

            assertEquals(2, repo.refreshParentsCount)
            assertEquals(returnedProjects, viewModel.uiState.value.projects)
        }

    @Test
    fun reconnectRefreshesParentsSoProjectsAppearAfterOfflineColdStart() =
        runTest {
            val freshProjects = listOf(project("p1", "Work"), project("p2", "Home"))
            val repo =
                FakeWorkspaceRepository(projects = emptyList()).apply {
                    setOnline(false)
                    onRefreshParents = { AppResult.Success(Unit) }
                }
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            assertEquals(1, repo.refreshParentsCount)
            assertTrue(viewModel.uiState.value.projects.isEmpty())

            repo.onRefreshParents = {
                repo.setProjects(freshProjects)
                AppResult.Success(Unit)
            }
            repo.setOnline(true)
            advanceUntilIdle()

            assertEquals(2, repo.refreshParentsCount)
            assertEquals(freshProjects, viewModel.uiState.value.projects)
        }

    @Test
    fun savedProjectFilterSurvivesStaleEmptyRoomUntilFreshParentsArrive() =
        runTest {
            val freshProjects = listOf(project("p1", "Work"))
            val repo =
                FakeWorkspaceRepository(projects = emptyList()).apply {
                    setSnapshotMeta { it.copy(loaded = true, stale = true) }
                    onRefresh = { AppResult.Success(Unit) }
                    onRefreshParents = { AppResult.Success(Unit) }
                }
            val savedState =
                SavedStateHandle(
                    mapOf(
                        "tasks_query_search" to "report",
                        "tasks_query_status" to TaskStatus.InProgress.name,
                        "tasks_query_project" to "p1",
                    ),
                )

            val viewModel = TasksViewModel(repo, savedState)
            advanceUntilIdle()

            assertEquals(
                TaskQuery(
                    search = "report",
                    status = TaskStatus.InProgress,
                    projectId = "p1",
                ),
                viewModel.uiState.value.query,
            )

            repo.onRefreshParents = {
                repo.setProjects(freshProjects)
                repo.setSnapshotMeta { it.copy(loaded = true, stale = false) }
                AppResult.Success(Unit)
            }
            viewModel.onResume()
            advanceUntilIdle()
            viewModel.onResume()
            advanceUntilIdle()

            assertEquals(
                TaskQuery(
                    search = "report",
                    status = TaskStatus.InProgress,
                    projectId = "p1",
                ),
                viewModel.uiState.value.query,
            )
            assertEquals(freshProjects, viewModel.uiState.value.projects)
            assertTrue(repo.refreshedQueries.all { it.projectId == "p1" })
        }

    @Test
    fun exposesCategoriesForTaskRowMetadata() =
        runTest {
            val categories =
                listOf(
                    Category(id = "c1", name = "Work"),
                    Category(id = "default", name = click.orbittodo.android.core.model.DEFAULT_CATEGORY_NAME),
                )
            val repo = FakeWorkspaceRepository(categories = categories)

            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            assertEquals(categories, viewModel.uiState.value.categories)
        }

    @Test
    fun quickActionDispatchesAllowedTransitionAndUpdatesObservedTask() =
        runTest {
            val repo = FakeWorkspaceRepository(tasks = listOf(task("t1", status = TaskStatus.Pending)))
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onTaskQuickAction("t1", TaskAction.Start)
            advanceUntilIdle()

            assertEquals(
                listOf(TaskChange.Transition(id = "t1", action = TaskAction.Start)),
                repo.taskMutations,
            )
            assertEquals(TaskStatus.InProgress, viewModel.uiState.value.tasks.single().status)
            assertNull(viewModel.uiState.value.error)
        }

    @Test
    fun quickActionRejectsIllegalOfflinePendingAndMissingTaskActions() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("pending", status = TaskStatus.Pending),
                            task("done", status = TaskStatus.Completed),
                        ),
                )
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onTaskQuickAction("pending", TaskAction.Finish)
            viewModel.onTaskQuickAction("pending", TaskAction.GiveUp)
            viewModel.onTaskQuickAction("pending", TaskAction.Restore)
            viewModel.onTaskQuickAction("done", TaskAction.Start)
            viewModel.onTaskQuickAction("missing", TaskAction.Start)
            advanceUntilIdle()
            assertTrue(repo.taskMutations.isEmpty())

            repo.setSnapshotMeta { meta -> meta.copy(pendingIds = setOf("pending")) }
            advanceUntilIdle()
            viewModel.onTaskQuickAction("pending", TaskAction.Start)
            advanceUntilIdle()
            assertTrue(repo.taskMutations.isEmpty())
            assertTrue("pending" in viewModel.uiState.value.pendingIds)

            repo.setSnapshotMeta { meta -> meta.copy(pendingIds = emptySet()) }
            repo.setOnline(false)
            advanceUntilIdle()
            viewModel.onTaskQuickAction("pending", TaskAction.Start)
            advanceUntilIdle()
            assertTrue(repo.taskMutations.isEmpty())
            assertFalse(viewModel.uiState.value.online)

            repo.setOnline(true)
            advanceUntilIdle()
            viewModel.onTaskQuickAction("pending", TaskAction.Start)
            advanceUntilIdle()
            assertEquals(
                listOf(TaskChange.Transition(id = "pending", action = TaskAction.Start)),
                repo.taskMutations,
            )
        }

    @Test
    fun quickActionRollsBackOnFailureSurfacesErrorAndClearsAfterRefresh() =
        runTest {
            val original = task("t1", status = TaskStatus.Pending)
            val optimistic = original.copy(status = TaskStatus.InProgress)
            val failure = OrbitError.Network("Could not update task")
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(tasks = listOf(original)).apply {
                    onMutate = {
                        setSnapshotMeta { meta -> meta.copy(pendingIds = setOf("t1")) }
                        setTasks(listOf(optimistic))
                        gate.await()
                    }
                }
            val viewModel = TasksViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onTaskQuickAction("t1", TaskAction.Start)
            advanceUntilIdle()

            val pendingState = viewModel.uiState.value
            assertEquals(listOf(TaskChange.Transition(id = "t1", action = TaskAction.Start)), repo.taskMutations)
            assertTrue("t1" in pendingState.pendingIds)
            assertEquals(TaskStatus.InProgress, pendingState.tasks.single().status)

            viewModel.onTaskQuickAction("t1", TaskAction.Finish)
            advanceUntilIdle()
            assertEquals(1, repo.taskMutations.size)

            repo.setSnapshotMeta { meta -> meta.copy(pendingIds = emptySet()) }
            repo.setTasks(listOf(original))
            gate.complete(AppResult.Failure(failure))
            advanceUntilIdle()

            val rolledBack = viewModel.uiState.value
            assertEquals(failure, rolledBack.error)
            assertEquals(TaskStatus.Pending, rolledBack.tasks.single().status)
            assertTrue(rolledBack.pendingIds.isEmpty())
            assertFalse(rolledBack.refreshing)

            repo.onMutate = null
            viewModel.onRefresh()
            advanceUntilIdle()

            val refreshed = viewModel.uiState.value
            assertNull(refreshed.error)
            assertEquals(TaskStatus.Pending, refreshed.tasks.single().status)
        }

    private fun task(
        id: String,
        title: String = id,
        status: TaskStatus = TaskStatus.InProgress,
        projectId: String? = null,
    ): Task =
        Task(
            id = id,
            title = title,
            status = status,
            priority = Priority.Medium,
            projectId = projectId,
        )

    private fun project(
        id: String,
        name: String,
    ): Project = Project(id = id, name = name)
}
