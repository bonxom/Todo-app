package click.orbittodo.android.feature.categories.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import click.orbittodo.android.feature.categories.CategoriesScreen
import kotlinx.serialization.Serializable

@Serializable
data object CategoriesRoute

fun NavGraphBuilder.categoriesGraph(
    onBack: () -> Unit,
    onTask: (String) -> Unit,
    onCreateTask: (String) -> Unit,
) {
    composable<CategoriesRoute> {
        CategoriesScreen(
            onBack = onBack,
            onTask = onTask,
            onCreateTask = onCreateTask,
        )
    }
}
