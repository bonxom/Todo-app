package click.orbittodo.android

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.navigation.compose.composable
import androidx.navigation.toRoute
import click.orbittodo.android.core.data.repository.Snapshot
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.feature.calendar.navigation.CalendarRoute
import click.orbittodo.android.feature.categories.navigation.CategoriesRoute
import click.orbittodo.android.feature.projects.navigation.ProjectsRoute
import click.orbittodo.android.feature.tasks.navigation.TaskDetailRoute
import click.orbittodo.android.feature.tasks.navigation.TaskEditorRoute
import click.orbittodo.android.feature.tasks.navigation.TasksRoute
import click.orbittodo.android.navigation.OrbitWorkspaceGraphs
import java.time.Instant

internal const val TEST_TASK_ID = "task-1"
internal const val TEST_TASK_TITLE = "Prepare report"
internal const val TEST_TASK_DUE = "2026-12-31T10:00:00Z"

internal fun sampleTask(
    id: String = TEST_TASK_ID,
    title: String = TEST_TASK_TITLE,
): Task =
    Task(
        id = id,
        title = title,
        dueDate = Instant.parse(TEST_TASK_DUE),
    )

internal fun testWorkspaceGraphs(
    repository: FakeWorkspaceRepository =
        FakeWorkspaceRepository(tasks = listOf(sampleTask())),
): OrbitWorkspaceGraphs =
    OrbitWorkspaceGraphs(
        tasks = { onTask, onCreate, onCategories, onProjects ->
            composable<TasksRoute> {
                TestTasksScreen(
                    repository = repository,
                    onTask = onTask,
                    onCreate = onCreate,
                    onCategories = onCategories,
                    onProjects = onProjects,
                )
            }
        },
        categories = { onBack, _, _ ->
            composable<CategoriesRoute> {
                TestBackScreen(
                    screenTag = "workspace-categories",
                    title = "Test Categories",
                    backTag = "workspace-categories-back",
                    onBack = onBack,
                )
            }
        },
        projects = { onBack, _, _ ->
            composable<ProjectsRoute> {
                TestBackScreen(
                    screenTag = "workspace-projects",
                    title = "Test Projects",
                    backTag = "workspace-projects-back",
                    onBack = onBack,
                )
            }
        },
        calendar = { onTask, _, _ ->
            composable<CalendarRoute> {
                TestCalendarScreen(
                    repository = repository,
                    onTask = onTask,
                )
            }
        },
        taskEditor = { onBack, onEdit ->
            composable<TaskDetailRoute> { backStackEntry ->
                val route = backStackEntry.toRoute<TaskDetailRoute>()
                TestTaskDetailScreen(
                    repository = repository,
                    taskId = route.id,
                    onBack = onBack,
                    onEdit = { onEdit(route.id) },
                )
            }
            composable<TaskEditorRoute> {
                TestBackScreen(
                    screenTag = "workspace-task-editor",
                    title = "Test Task Editor",
                    backTag = "workspace-editor-back",
                    onBack = onBack,
                )
            }
        },
    )

@Composable
private fun TestTasksScreen(
    repository: FakeWorkspaceRepository,
    onTask: (String) -> Unit,
    onCreate: (String?) -> Unit,
    onCategories: () -> Unit,
    onProjects: () -> Unit,
) {
    var manageOpen by remember { mutableStateOf(false) }
    Column(modifier = Modifier.testTag("workspace-tasks")) {
        Text(text = "Test Tasks")
        Button(
            onClick = { manageOpen = !manageOpen },
            modifier = Modifier.testTag("workspace-manage"),
        ) {
            Text(text = "Manage")
        }
        Button(
            onClick = { onCreate(null) },
            modifier = Modifier.testTag("workspace-create"),
        ) {
            Text(text = "Create")
        }
        if (manageOpen) {
            Button(
                onClick = onCategories,
                modifier = Modifier.testTag("workspace-manage-categories"),
            ) {
                Text(text = "Categories")
            }
            Button(
                onClick = onProjects,
                modifier = Modifier.testTag("workspace-manage-projects"),
            ) {
                Text(text = "Projects")
            }
        }
        workspaceTasks(repository).forEach { task ->
            Button(
                onClick = { onTask(task.id) },
                modifier = Modifier.testTag("workspace-task-${task.id}"),
            ) {
                Text(text = task.title)
            }
        }
    }
}

@Composable
private fun TestCalendarScreen(
    repository: FakeWorkspaceRepository,
    onTask: (String) -> Unit,
) {
    Column(modifier = Modifier.testTag("workspace-calendar")) {
        Text(text = "Test Calendar")
        workspaceTasks(repository).filter { it.dueDate != null }.forEach { task ->
            Button(
                onClick = { onTask(task.id) },
                modifier = Modifier.testTag("workspace-calendar-task-${task.id}"),
            ) {
                Text(text = task.title)
            }
        }
    }
}

@Composable
private fun TestTaskDetailScreen(
    repository: FakeWorkspaceRepository,
    taskId: String,
    onBack: () -> Unit,
    onEdit: () -> Unit,
) {
    val snapshot by
        repository.observeTask(taskId).collectAsState(
            initial =
                Snapshot(
                    value = null,
                    syncedAt = null,
                    stale = false,
                    loading = false,
                    error = null,
                ),
        )
    Column(modifier = Modifier.testTag("workspace-task-detail")) {
        Text(text = snapshot.value?.title ?: "Missing task")
        Button(
            onClick = onEdit,
            modifier = Modifier.testTag("workspace-detail-edit"),
        ) {
            Text(text = "Edit")
        }
        Button(
            onClick = onBack,
            modifier = Modifier.testTag("workspace-detail-back"),
        ) {
            Text(text = "Back")
        }
    }
}

@Composable
private fun TestBackScreen(
    screenTag: String,
    title: String,
    backTag: String,
    onBack: () -> Unit,
) {
    Column(modifier = Modifier.testTag(screenTag)) {
        Text(text = title)
        Button(
            onClick = onBack,
            modifier = Modifier.testTag(backTag),
        ) {
            Text(text = "Back")
        }
    }
}

@Composable
private fun workspaceTasks(repository: FakeWorkspaceRepository): List<Task> {
    val snapshot by
        repository.observeTasks(TaskQuery()).collectAsState(
            initial =
                Snapshot(
                    value = emptyList(),
                    syncedAt = null,
                    stale = false,
                    loading = false,
                    error = null,
                ),
        )
    return snapshot.value.orEmpty()
}
