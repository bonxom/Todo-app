package click.orbittodo.android.feature.tasks.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import click.orbittodo.android.feature.tasks.TasksScreenRoute
import kotlinx.serialization.Serializable

@Serializable
data object TasksRoute

fun NavGraphBuilder.tasksGraph(
    onTask: (String) -> Unit,
    onCreate: (String?) -> Unit,
    onCategories: () -> Unit,
    onProjects: () -> Unit,
) {
    composable<TasksRoute> {
        TasksScreenRoute(
            onTask = onTask,
            onCreate = onCreate,
            onManageCategories = onCategories,
            onManageProjects = onProjects,
        )
    }
}
