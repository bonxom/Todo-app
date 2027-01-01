package click.orbittodo.android.feature.calendar.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import click.orbittodo.android.feature.calendar.CalendarScreenRoute
import kotlinx.serialization.Serializable

@Serializable
data object CalendarRoute

fun NavGraphBuilder.calendarGraph(
    onTask: (String) -> Unit,
    onCreateForDay: (String) -> Unit,
    onEditTask: (String) -> Unit,
) {
    composable<CalendarRoute> {
        CalendarScreenRoute(
            onTask = onTask,
            onCreateForDay = onCreateForDay,
            onEditTask = onEditTask,
        )
    }
}
