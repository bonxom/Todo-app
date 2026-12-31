package click.orbittodo.android.navigation

import androidx.navigation.NavGraphBuilder
import click.orbittodo.android.feature.calendar.navigation.calendarGraph
import click.orbittodo.android.feature.categories.navigation.categoriesGraph
import click.orbittodo.android.feature.projects.navigation.projectsGraph
import click.orbittodo.android.feature.tasks.navigation.taskEditorGraph
import click.orbittodo.android.feature.tasks.navigation.tasksGraph

class OrbitWorkspaceGraphs(
    val tasks: NavGraphBuilder.(
        onTask: (String) -> Unit,
        onCreate: (String?) -> Unit,
        onCategories: () -> Unit,
        onProjects: () -> Unit,
    ) -> Unit,
    val categories: NavGraphBuilder.(
        onBack: () -> Unit,
        onTask: (String) -> Unit,
        onCreateTask: (String) -> Unit,
    ) -> Unit,
    val projects: NavGraphBuilder.(
        onBack: () -> Unit,
        onTask: (String) -> Unit,
        onCreateTask: (String) -> Unit,
    ) -> Unit,
    val calendar: NavGraphBuilder.(
        onTask: (String) -> Unit,
        onCreateForDay: (String) -> Unit,
        onEditTask: (String) -> Unit,
    ) -> Unit,
    val taskEditor: NavGraphBuilder.(
        onBack: () -> Unit,
        onEdit: (String) -> Unit,
    ) -> Unit,
) {
    fun registerTasks(
        builder: NavGraphBuilder,
        onTask: (String) -> Unit,
        onCreate: (String?) -> Unit,
        onCategories: () -> Unit,
        onProjects: () -> Unit,
    ) {
        builder.tasks(onTask, onCreate, onCategories, onProjects)
    }

    fun registerCategories(
        builder: NavGraphBuilder,
        onBack: () -> Unit,
        onTask: (String) -> Unit,
        onCreateTask: (String) -> Unit,
    ) {
        builder.categories(onBack, onTask, onCreateTask)
    }

    fun registerProjects(
        builder: NavGraphBuilder,
        onBack: () -> Unit,
        onTask: (String) -> Unit,
        onCreateTask: (String) -> Unit,
    ) {
        builder.projects(onBack, onTask, onCreateTask)
    }

    fun registerCalendar(
        builder: NavGraphBuilder,
        onTask: (String) -> Unit,
        onCreateForDay: (String) -> Unit,
        onEditTask: (String) -> Unit,
    ) {
        builder.calendar(onTask, onCreateForDay, onEditTask)
    }

    fun registerTaskEditor(
        builder: NavGraphBuilder,
        onBack: () -> Unit,
        onEdit: (String) -> Unit,
    ) {
        builder.taskEditor(onBack, onEdit)
    }

    companion object {
        fun default(): OrbitWorkspaceGraphs =
            OrbitWorkspaceGraphs(
                tasks = { onTask, onCreate, onCategories, onProjects ->
                    tasksGraph(
                        onTask = onTask,
                        onCreate = onCreate,
                        onCategories = onCategories,
                        onProjects = onProjects,
                    )
                },
                categories = { onBack, onTask, onCreateTask ->
                    categoriesGraph(
                        onBack = onBack,
                        onTask = onTask,
                        onCreateTask = onCreateTask,
                    )
                },
                projects = { onBack, onTask, onCreateTask ->
                    projectsGraph(
                        onBack = onBack,
                        onTask = onTask,
                        onCreateTask = onCreateTask,
                    )
                },
                calendar = { onTask, onCreateForDay, onEditTask ->
                    calendarGraph(
                        onTask = onTask,
                        onCreateForDay = onCreateForDay,
                        onEditTask = onEditTask,
                    )
                },
                taskEditor = { onBack, onEdit ->
                    taskEditorGraph(
                        onBack = onBack,
                        onEdit = onEdit,
                    )
                },
            )
    }
}
