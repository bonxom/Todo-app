package click.orbittodo.android.feature.tasks

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performImeAction
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.testing.MainDispatcherRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TasksScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun searchDraftSubmitsOnImeActionAndShowsClearFilters() {
        var submitted = false
        var state by mutableStateOf(
            TasksUiState(
                initialLoading = false,
                tasks = listOf(task("t1", "Prepare report")),
            ),
        )

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state = state,
                    onSearchDraftChange = { state = state.copy(searchDraft = it) },
                    onSearchSubmit = {
                        submitted = true
                        val search = state.searchDraft.trim().takeIf(String::isNotEmpty)
                        state = state.copy(searchDraft = search.orEmpty(), query = TaskQuery(search = search))
                    },
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-search").performTextInput("report")
        composeRule.waitForIdle()
        assertEquals("report", state.searchDraft)
        composeRule.onNodeWithTag("task-clear-filters").assertDoesNotExist()

        composeRule.onNodeWithTag("task-search").performImeAction()
        composeRule.waitForIdle()
        assertTrue(submitted)
        composeRule.onNodeWithTag("task-clear-filters").assertIsDisplayed()
        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
    }

    @Test
    fun clearFiltersButtonInvokesCallback() {
        var cleared = false
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            searchDraft = "report",
                            query = TaskQuery(search = "report", status = TaskStatus.Pending),
                            tasks = listOf(task("t1", "Prepare report", status = TaskStatus.Pending)),
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = { cleared = true },
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-clear-filters").performClick()

        assertTrue(cleared)
    }

    @Test
    fun statusAndProjectChipsExposeSelectionAndInvokeCallbacks() {
        var selectedStatus: TaskStatus? = null
        var statusSelected = false
        var selectedProject: String? = null
        var projectSelected = false
        val projects = listOf(Project(id = "p1", name = "Work"), Project(id = "p2", name = "Home"))

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            query = TaskQuery(projectId = "p1"),
                            projects = projects,
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {
                        statusSelected = true
                        selectedStatus = it
                    },
                    onProjectSelected = {
                        projectSelected = true
                        selectedProject = it
                    },
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithText("All statuses").performClick()
        composeRule.onNodeWithTag("task-step-status-all").assertIsSelected()
        composeRule.onNodeWithTag("task-status-completed").performClick()
        assertTrue(statusSelected)
        assertEquals(TaskStatus.Completed, selectedStatus)

        composeRule.onNodeWithText("All statuses").performClick()
        composeRule.onNodeWithTag("task-step-status-all").assertIsSelected()
        composeRule.onNodeWithTag("task-status-in-progress").performClick()
        assertEquals(TaskStatus.InProgress, selectedStatus)

        composeRule.onNodeWithTag("task-project-standalone").performClick()
        assertTrue(projectSelected)
        assertEquals(STANDALONE_PROJECT_ID, selectedProject)

        composeRule.onNodeWithTag("task-project-p1").assertIsSelected()
        composeRule.onNodeWithTag("task-project-p1").performClick()
        assertEquals("p1", selectedProject)
    }

    @Test
    fun rowClickSelectionAndManageAndCreateControlsAreAccessible() {
        var clickedTaskId: String? = null
        var createClicked = false
        var categoriesClicked = false
        var projectsClicked = false

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            tasks = listOf(task("t1", "Prepare report"), task("t2", "Review report")),
                            selectedTaskId = "t1",
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = { clickedTaskId = it },
                    onCreateTask = { createClicked = true },
                    onManageCategories = { categoriesClicked = true },
                    onManageProjects = { projectsClicked = true },
                )
            }
        }

        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsSelected()
        composeRule.onNodeWithTag("task-row-t1").performClick()
        assertEquals("t1", clickedTaskId)
        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-row-t2"))
        composeRule.onNodeWithText("Review report").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-manage"))

        composeRule
            .onNodeWithTag("task-create")
            .performScrollTo()
            .assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.ContentDescription))
            .assertHeightIsAtLeast(48.dp)
            .assertIsDisplayed()
            .performSemanticsAction(SemanticsActions.OnClick)
        assertTrue(createClicked)
        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-manage"))

        composeRule.onNodeWithTag("task-manage").performClick()
        composeRule.onNodeWithTag("task-manage-categories").performClick()
        assertTrue(categoriesClicked)

        composeRule.onNodeWithTag("task-manage").performClick()
        composeRule.onNodeWithTag("task-manage-projects").performClick()
        assertTrue(projectsClicked)
    }

    @Test
    fun emptyListShowsEmptyStateNotNoMatches() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state = TasksUiState(initialLoading = false, tasks = emptyList()),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-empty").assertIsDisplayed()
        composeRule.onNodeWithTag("task-no-matches").assertDoesNotExist()
        composeRule.onNodeWithTag("task-error").assertDoesNotExist()
        composeRule.onNodeWithTag("task-clear-filters").assertDoesNotExist()
    }

    @Test
    fun filteredEmptyListShowsNoMatchesAndResetAction() {
        var cleared = false
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            searchDraft = "missing",
                            query = TaskQuery(search = "missing"),
                            tasks = emptyList(),
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = { cleared = true },
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-no-matches").assertIsDisplayed()
        composeRule.onNodeWithTag("task-empty").assertDoesNotExist()
        composeRule.onNodeWithTag("task-clear-filters").performClick()
        assertTrue(cleared)
    }

    @Test
    fun initialLoadingShowsProgressAndNoEmptyOrErrorState() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state = TasksUiState(initialLoading = true),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-loading").assertIsDisplayed()
        composeRule.onNodeWithTag("task-empty").assertDoesNotExist()
        composeRule.onNodeWithTag("task-no-matches").assertDoesNotExist()
        composeRule.onNodeWithTag("task-error").assertDoesNotExist()
    }

    @Test
    fun initialFailureShowsRetryInsteadOfEmptyList() {
        var retried = false
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            error = OrbitError.Network("Offline"),
                            syncedAt = null,
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = { retried = true },
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-error").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("task-empty").assertDoesNotExist()
        composeRule.onNodeWithTag("task-no-matches").assertDoesNotExist()
        composeRule.onNodeWithTag("task-retry").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        assertTrue(retried)
    }

    @Test
    fun offlineWithoutCachedTasksShowsRetryWithoutClaimingSavedData() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            online = false,
                            initialLoading = false,
                            error = OrbitError.Network("Offline"),
                            tasks = emptyList(),
                            syncedAt = null,
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithText("Retry").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText("Showing saved data", substring = true).assertDoesNotExist()
    }

    @Test
    fun failedRefreshWithContentKeepsRowsAndOffersRetry() {
        var retried = false
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            tasks = listOf(task("t1", "Prepare report")),
                            stale = true,
                            syncedAt = 1_700_000_000_000L,
                            error = OrbitError.Network("Offline"),
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = { retried = true },
                    onLoadMore = {},
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-row-t1"))
        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("task-error").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("task-retry").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        assertTrue(retried)
    }

    @Test
    fun loadMoreErrorKeepsRowsAndRetryCallsLoadMore() {
        var loadMoreCalls = 0
        val tasks = (1..12).map { index -> task("t$index", "Task $index") }
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            tasks = tasks,
                            hasMore = true,
                            loadMoreError = OrbitError.Network("Offline"),
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = { loadMoreCalls += 1 },
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-load-more-retry"))
        composeRule.onNodeWithTag("task-load-more-error").assertIsDisplayed()
        composeRule.onNodeWithTag(
            "task-load-more-retry",
        ).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        assertEquals(1, loadMoreCalls)
    }

    @Test
    fun loadMoreButtonCallsLoadMoreWhenMoreRowsExist() {
        var loadMoreCalls = 0
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            tasks = listOf(task("t1", "Prepare report")),
                            hasMore = true,
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {},
                    onProjectSelected = {},
                    onClearFilters = {},
                    onRefresh = {},
                    onLoadMore = { loadMoreCalls += 1 },
                    onTaskSelected = {},
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                )
            }
        }

        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-load-more"))
        composeRule.onNodeWithTag("task-load-more").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        assertEquals(1, loadMoreCalls)
    }

    private fun task(
        id: String,
        title: String,
        status: TaskStatus = TaskStatus.InProgress,
        projectId: String? = null,
        categoryId: String? = null,
    ): Task =
        Task(
            id = id,
            title = title,
            status = status,
            priority = Priority.Medium,
            projectId = projectId,
            categoryId = categoryId,
        )
}
