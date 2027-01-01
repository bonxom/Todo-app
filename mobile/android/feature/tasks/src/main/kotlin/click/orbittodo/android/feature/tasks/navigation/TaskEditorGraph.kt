package click.orbittodo.android.feature.tasks.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import androidx.navigation.toRoute
import click.orbittodo.android.feature.tasks.TaskDetailScreen
import click.orbittodo.android.feature.tasks.TaskEditorScreen
import kotlinx.serialization.Serializable

@Serializable
data class TaskDetailRoute(
    val id: String,
)

@Serializable
data class TaskEditorRoute(
    val id: String? = null,
    val day: String? = null,
    val categoryId: String? = null,
    val projectId: String? = null,
)

fun NavGraphBuilder.taskEditorGraph(
    onBack: () -> Unit,
    onEdit: (String) -> Unit,
) {
    composable<TaskDetailRoute> { backStackEntry ->
        val route = backStackEntry.toRoute<TaskDetailRoute>()
        TaskDetailScreen(
            onBack = onBack,
            onEdit = { onEdit(route.id) },
        )
    }
    composable<TaskEditorRoute> {
        TaskEditorScreen(
            onBack = onBack,
            onDone = onBack,
        )
    }
}
