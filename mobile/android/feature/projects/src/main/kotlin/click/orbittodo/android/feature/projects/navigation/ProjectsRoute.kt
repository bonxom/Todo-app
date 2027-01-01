package click.orbittodo.android.feature.projects.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import click.orbittodo.android.feature.projects.ProjectsScreenRoute
import kotlinx.serialization.Serializable

@Serializable
data object ProjectsRoute

fun NavGraphBuilder.projectsGraph(
    onBack: () -> Unit,
    onTask: (String) -> Unit,
    onCreateTask: (String) -> Unit,
) {
    composable<ProjectsRoute> {
        ProjectsScreenRoute(
            onBack = onBack,
            onTask = onTask,
            onCreateTask = onCreateTask,
        )
    }
}
