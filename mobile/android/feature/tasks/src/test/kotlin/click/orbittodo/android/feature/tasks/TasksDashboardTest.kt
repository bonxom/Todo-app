package click.orbittodo.android.feature.tasks

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import click.orbittodo.android.core.ui.R as UiR

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class TasksDashboardTest {
    @get:Rule
    val composeRule = createComposeRule()

    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun projectRailShowsServerSummaryProgressAndNoKpiWidgets() {
        val repo =
            FakeWorkspaceRepository(
                projects =
                    listOf(
                        Project(
                            id = "p1",
                            name = "Launch",
                            color = "#14675F",
                            summary =
                                ProjectSummary(
                                    totalTasks = 4,
                                    completedTasks = 3,
                                    completionRate = 75,
                                    canComplete = true,
                                ),
                        ),
                    ),
            )
        setRepositoryContent(repo)

        composeRule.onNodeWithTag("task-project-all").assertIsDisplayed().assertIsSelected()
        composeRule.onNodeWithTag("task-project-standalone").assertIsDisplayed()
        composeRule.onNodeWithTag("task-project-p1").assertIsDisplayed()
        composeRule.onNodeWithText("Launch").assertIsDisplayed()
        composeRule.onNodeWithText("3/4 completed").assertIsDisplayed()
        composeRule
            .onNode(
                SemanticsMatcher("progress description contains 75%") { node ->
                    node.config.getOrNull(SemanticsProperties.ContentDescription)
                        ?.any { it.contains("75%") } == true
                },
            ).assertIsDisplayed()
        composeRule.onNodeWithText("Overdue").assertDoesNotExist()
        composeRule.onNodeWithText("Today's Focus").assertDoesNotExist()
        composeRule.onNodeWithText("Ask AI to plan today").assertDoesNotExist()
    }

    @Test
    fun statusDropdownOpensFromSelectedLabelAndSelectsAllStatuses() {
        var selectedStatus: TaskStatus? = TaskStatus.Pending
        var changes = 0
        var query by mutableStateOf(TaskQuery(status = TaskStatus.Pending))
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                TasksContent(
                    state =
                        TasksUiState(
                            initialLoading = false,
                            query = query,
                            tasks = listOf(task("t1", "Prepare report", status = TaskStatus.InProgress)),
                        ),
                    onSearchDraftChange = {},
                    onSearchSubmit = {},
                    onStatusSelected = {
                        selectedStatus = it
                        changes += 1
                        query = TaskQuery(status = it)
                    },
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

        composeRule.onNodeWithText("Pending").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.onNodeWithTag("task-status-pending").assertIsSelected()
        composeRule.onNodeWithTag("task-step-status-all").performClick()
        composeRule.waitForIdle()
        assertEquals(null, selectedStatus)
        assertEquals(1, changes)

        composeRule.onNodeWithText("All statuses").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.onNodeWithTag("task-status-given-up").performClick()
        composeRule.waitForIdle()
        assertEquals(TaskStatus.GivenUp, selectedStatus)
        composeRule.onNodeWithText("Given up").assertIsDisplayed()
    }

    @Test
    fun rowsShowProjectAndCategoryMetadataAndInlineQuickAction() {
        val repo =
            FakeWorkspaceRepository(
                tasks =
                    listOf(
                        task(
                            id = "t1",
                            title = "Prepare report",
                            status = TaskStatus.Pending,
                            projectId = "p1",
                            categoryId = "c1",
                        ),
                        task(
                            id = "t2",
                            title = "Unfiled work",
                            status = TaskStatus.InProgress,
                            categoryId = "default",
                        ),
                    ),
                categories =
                    listOf(
                        Category(id = "c1", name = "Work"),
                        Category(id = "default", name = "Uncategorized"),
                    ),
                projects = listOf(Project(id = "p1", name = "Launch", color = "#14675F")),
            )
        setRepositoryContent(repo)

        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
        composeRule.onNode(hasText("Launch") and hasAnyAncestor(hasTestTag("task-row-t1"))).assertIsDisplayed()
        composeRule.onNode(hasText("Work") and hasAnyAncestor(hasTestTag("task-row-t1"))).assertIsDisplayed()
        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-row-t2"))
        composeRule
            .onNode(hasText("Uncategorized") and hasAnyAncestor(hasTestTag("task-row-t2")))
            .performScrollTo()
            .assertIsDisplayed()
        composeRule.onNode(
            rowAction("t1", "Start"),
        ).performScrollTo().assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()
        assertEquals(TaskStatus.InProgress, repo.tasksState.value.first { it.id == "t1" }.status)

        composeRule.onNode(
            rowAction("t2", "Finish"),
        ).performScrollTo().assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()
        assertEquals(TaskStatus.Completed, repo.tasksState.value.first { it.id == "t2" }.status)
        composeRule.onNode(rowAction("t1", "Restore")).assertDoesNotExist()
        composeRule.onNode(rowAction("t2", "Restore")).performScrollTo().assertIsDisplayed()
    }

    @Test
    fun quickActionFailureRollsBackToPreviousStatusAndShowsError() {
        val original = task("t1", "Prepare report", status = TaskStatus.Pending)
        val repo =
            FakeWorkspaceRepository(tasks = listOf(original)).apply {
                onMutate = {
                    AppResult.Failure(OrbitError.Network("Could not update task"))
                }
            }
        setRepositoryContent(repo)

        composeRule.onNode(
            rowAction("t1", "Start"),
        ).performScrollTo().assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.waitForIdle()

        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
        composeRule.onNode(rowAction("t1", "Start")).assertIsDisplayed().assertIsEnabled()
        composeRule.onNode(rowAction("t1", "Finish")).assertDoesNotExist()
        assertEquals(1, repo.taskMutations.size)
        assertEquals(TaskStatus.Pending, repo.tasksState.value.single().status)
        composeRule.onNodeWithTag("task-retry").performScrollTo().assertIsDisplayed()

        repo.onMutate = null
        composeRule.onNodeWithTag("task-retry").performClick()
        composeRule.waitForIdle()
        assertEquals(2, repo.refreshedQueries.size)
    }

    @Test
    fun pendingRowDisablesInlineQuickAction() {
        val repo =
            FakeWorkspaceRepository(tasks = listOf(task("t1", "Prepare report", status = TaskStatus.Pending))).apply {
                setSnapshotMeta { it.copy(pendingIds = setOf("t1")) }
            }
        setRepositoryContent(repo)

        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
        composeRule.onNode(rowAction("t1", "Start")).assertIsDisplayed().assertIsNotEnabled()
    }

    @Test
    fun offlineDisablesQuickActionAndCreateWhileRowsRemainVisible() {
        val repo =
            FakeWorkspaceRepository(
                tasks = listOf(task("t1", "Cached task", status = TaskStatus.Pending)),
            ).apply { setOnline(false) }
        setRepositoryContent(repo)

        composeRule.onNodeWithTag("task-stale").assertIsDisplayed()
        composeRule.onNodeWithTag("tasks-results").performScrollToNode(hasTestTag("task-row-t1"))
        composeRule.onNodeWithTag("task-row-t1").performScrollTo().assertIsDisplayed()
        composeRule.onNode(rowAction("t1", "Start")).assertIsDisplayed().assertIsNotEnabled()
        composeRule.onNodeWithTag("task-create").performScrollTo().assertIsNotEnabled()
        assertTrue(repo.taskMutations.isEmpty())
    }

    @Test
    fun quickActionButtonMeetsMinimumTouchTarget() {
        setRepositoryContent(
            FakeWorkspaceRepository(
                tasks = listOf(task("t1", "Prepare report", status = TaskStatus.Pending)),
            ),
        )

        composeRule
            .onNode(rowAction("t1", "Start"))
            .performScrollTo()
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun vietnameseLargeFontControlsAndQuickActionRemainReachable() {
        setRepositoryContent(
            FakeWorkspaceRepository(
                tasks = listOf(task("t1", "Chuẩn bị báo cáo", status = TaskStatus.InProgress)),
                projects = listOf(Project(id = "p1", name = "Dự án")),
            ),
            fontScale = 1.5f,
        )

        composeRule.onNodeWithText("Công việc").assertIsDisplayed()
        composeRule.onNodeWithText("Tất cả trạng thái").assertIsDisplayed().assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithTag("task-create").assertIsDisplayed().assertIsEnabled()
        val finishLabel =
            ApplicationProvider
                .getApplicationContext<android.content.Context>()
                .getString(UiR.string.workspace_action_finish)
        composeRule
            .onNode(rowAction("t1", finishLabel))
            .performScrollTo()
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
    }

    @Test
    @Config(sdk = [34], qualifiers = "en")
    fun largeFontKeepsStatusDropdownItemsClickable() {
        var selected: TaskStatus? = TaskStatus.Pending
        var state by mutableStateOf(
            TasksUiState(initialLoading = false, query = TaskQuery(status = TaskStatus.Pending)),
        )
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                LargeFont {
                    TasksContent(
                        state = state,
                        onSearchDraftChange = {},
                        onSearchSubmit = {},
                        onStatusSelected = {
                            selected = it
                            state = state.copy(query = TaskQuery(status = it))
                        },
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
        }

        composeRule.onNodeWithText("Pending").assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        composeRule.onNodeWithTag(
            "task-status-completed",
        ).assertIsDisplayed().assertHeightIsAtLeast(48.dp).performClick()
        assertEquals(TaskStatus.Completed, selected)
    }

    private fun rowAction(
        taskId: String,
        label: String,
    ): SemanticsMatcher = hasText(label) and hasAnyAncestor(hasTestTag("task-row-$taskId"))

    private fun setRepositoryContent(
        repo: FakeWorkspaceRepository,
        fontScale: Float? = null,
    ) {
        val viewModel = TasksViewModel(repo, SavedStateHandle())
        composeRule.setContent {
            val state by viewModel.uiState.collectAsState()
            val content: @Composable () -> Unit = {
                TasksContent(
                    state = state,
                    onSearchDraftChange = viewModel::onSearchDraftChange,
                    onSearchSubmit = viewModel::onSearchSubmit,
                    onStatusSelected = viewModel::onStatusSelected,
                    onProjectSelected = viewModel::onProjectSelected,
                    onClearFilters = viewModel::onClearFilters,
                    onRefresh = viewModel::onRefresh,
                    onLoadMore = viewModel::onLoadMore,
                    onTaskSelected = viewModel::onTaskSelected,
                    onCreateTask = {},
                    onManageCategories = {},
                    onManageProjects = {},
                    onTaskQuickAction = viewModel::onTaskQuickAction,
                )
            }
            OrbitTheme(darkTheme = false) {
                if (fontScale == null) {
                    content()
                } else {
                    LargeFont(fontScale, content)
                }
            }
        }
        composeRule.waitForIdle()
    }

    @Composable
    private fun LargeFont(
        fontScale: Float = 1.5f,
        content: @Composable () -> Unit,
    ) {
        val density = LocalDensity.current
        CompositionLocalProvider(
            LocalDensity provides Density(density.density, fontScale),
            content = content,
        )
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
