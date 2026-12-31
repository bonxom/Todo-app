package click.orbittodo.android.navigation

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.BarChart
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.TaskAlt
import androidx.compose.material.icons.rounded.AutoAwesome
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.CalendarMonth
import androidx.compose.material.icons.rounded.Settings
import androidx.compose.material.icons.rounded.TaskAlt
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.res.stringResource
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import click.orbittodo.android.R
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserRole
import click.orbittodo.android.core.ui.state.OrbitMilestonePlaceholder
import click.orbittodo.android.feature.profile.navigation.ChangePasswordRoute
import click.orbittodo.android.feature.profile.navigation.EditProfileRoute
import click.orbittodo.android.feature.profile.navigation.SettingsRoute
import click.orbittodo.android.feature.profile.navigation.profileGraph
import kotlinx.serialization.Serializable
import kotlin.reflect.KClass
import click.orbittodo.android.core.ui.R as UiR

@Serializable
data object TasksTabRoute

@Serializable
data object CalendarTabRoute

@Serializable
data object AiChatTabRoute

@Serializable
data object StatsTabRoute

@Serializable
data object SettingsTabRoute

@Serializable
data object AdminConsolePlaceholderRoute

private data class OrbitTabItem(
    val route: Any,
    val routeClass: KClass<*>,
    @StringRes val labelRes: Int,
    val selectedIcon: ImageVector,
    val unselectedIcon: ImageVector,
)

private val OrbitShellTabs =
    listOf(
        OrbitTabItem(
            route = TasksTabRoute,
            routeClass = TasksTabRoute::class,
            labelRes = UiR.string.nav_tasks,
            selectedIcon = Icons.Rounded.TaskAlt,
            unselectedIcon = Icons.Outlined.TaskAlt,
        ),
        OrbitTabItem(
            route = CalendarTabRoute,
            routeClass = CalendarTabRoute::class,
            labelRes = UiR.string.nav_calendar,
            selectedIcon = Icons.Rounded.CalendarMonth,
            unselectedIcon = Icons.Outlined.CalendarMonth,
        ),
        OrbitTabItem(
            route = AiChatTabRoute,
            routeClass = AiChatTabRoute::class,
            labelRes = UiR.string.nav_ai_chat,
            selectedIcon = Icons.Rounded.AutoAwesome,
            unselectedIcon = Icons.Outlined.AutoAwesome,
        ),
        OrbitTabItem(
            route = StatsTabRoute,
            routeClass = StatsTabRoute::class,
            labelRes = UiR.string.nav_stats,
            selectedIcon = Icons.Rounded.BarChart,
            unselectedIcon = Icons.Outlined.BarChart,
        ),
        OrbitTabItem(
            route = SettingsTabRoute,
            routeClass = SettingsTabRoute::class,
            labelRes = UiR.string.nav_settings,
            selectedIcon = Icons.Rounded.Settings,
            unselectedIcon = Icons.Outlined.Settings,
        ),
    )

@Composable
fun MainShellScreen(
    user: User,
    appVersionLabel: String,
    modifier: Modifier = Modifier,
    settingsContent: (
        @Composable (
            onOpenAdminConsole: () -> Unit,
            onBottomBarVisibilityChange: (Boolean) -> Unit,
        ) -> Unit
    )? = null,
) {
    val navController = rememberNavController()
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentDestination = backStackEntry?.destination
    var settingsShowsBottomBar by remember { mutableStateOf(true) }

    val isSettingsTab = currentDestination?.hasRoute(SettingsTabRoute::class) == true
    val isAdminConsole = currentDestination?.hasRoute(AdminConsolePlaceholderRoute::class) == true
    val showBottomBar = !isAdminConsole && (!isSettingsTab || settingsShowsBottomBar)

    val openAdminConsole: () -> Unit = {
        if (user.role == UserRole.ADMIN) {
            navController.navigate(AdminConsolePlaceholderRoute) {
                launchSingleTop = true
            }
        }
    }

    Scaffold(
        modifier = modifier,
        containerColor = MaterialTheme.colorScheme.background,
        bottomBar = {
            if (showBottomBar) {
                NavigationBar {
                    OrbitShellTabs.forEach { tab ->
                        val selected = currentDestination?.hasRoute(tab.routeClass) == true
                        val label = stringResource(tab.labelRes)
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = {
                                Icon(
                                    imageVector = if (selected) tab.selectedIcon else tab.unselectedIcon,
                                    contentDescription = label,
                                )
                            },
                            label = { Text(text = label) },
                        )
                    }
                }
            }
        },
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = TasksTabRoute,
            modifier =
                Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
        ) {
            composable<TasksTabRoute> {
                OrbitMilestonePlaceholder(
                    title = stringResource(UiR.string.milestone_tasks_title),
                    milestoneTag = stringResource(UiR.string.milestone_tasks_tag),
                    description = stringResource(UiR.string.milestone_tasks_description),
                    icon = Icons.Outlined.TaskAlt,
                )
            }
            composable<CalendarTabRoute> {
                OrbitMilestonePlaceholder(
                    title = stringResource(UiR.string.milestone_calendar_title),
                    milestoneTag = stringResource(UiR.string.milestone_calendar_tag),
                    description = stringResource(UiR.string.milestone_calendar_description),
                    icon = Icons.Outlined.CalendarMonth,
                )
            }
            composable<AiChatTabRoute> {
                OrbitMilestonePlaceholder(
                    title = stringResource(UiR.string.milestone_ai_chat_title),
                    milestoneTag = stringResource(UiR.string.milestone_ai_chat_tag),
                    description = stringResource(UiR.string.milestone_ai_chat_description),
                    icon = Icons.Outlined.AutoAwesome,
                )
            }
            composable<StatsTabRoute> {
                OrbitMilestonePlaceholder(
                    title = stringResource(UiR.string.milestone_stats_title),
                    milestoneTag = stringResource(UiR.string.milestone_stats_tag),
                    description = stringResource(UiR.string.milestone_stats_description),
                    icon = Icons.Outlined.BarChart,
                )
            }
            composable<SettingsTabRoute> {
                if (settingsContent != null) {
                    settingsContent(openAdminConsole) { visible ->
                        settingsShowsBottomBar = visible
                    }
                } else {
                    SettingsProfileHost(
                        appVersionLabel = appVersionLabel,
                        onOpenAdminConsole = openAdminConsole,
                        onBottomBarVisibilityChange = { visible ->
                            settingsShowsBottomBar = visible
                        },
                    )
                }
            }
            composable<AdminConsolePlaceholderRoute> {
                AdminConsolePlaceholderScreen(
                    isAuthorized = user.role == UserRole.ADMIN,
                    onNavigateBack = { navController.popBackStack() },
                )
            }
        }
    }
}

@Composable
private fun SettingsProfileHost(
    appVersionLabel: String,
    onOpenAdminConsole: () -> Unit,
    onBottomBarVisibilityChange: (Boolean) -> Unit,
) {
    val profileNavController = rememberNavController()
    val profileBackStackEntry by profileNavController.currentBackStackEntryAsState()
    val isOnSettingsRoot = profileBackStackEntry?.destination?.hasRoute(SettingsRoute::class) != false

    LaunchedEffect(isOnSettingsRoot) {
        onBottomBarVisibilityChange(isOnSettingsRoot)
    }

    NavHost(
        navController = profileNavController,
        startDestination = SettingsRoute,
        modifier = Modifier.fillMaxSize(),
    ) {
        profileGraph(
            appVersionLabel = appVersionLabel,
            onOpenAdminConsole = onOpenAdminConsole,
            onNavigateToEditProfile = {
                profileNavController.navigate(EditProfileRoute) {
                    launchSingleTop = true
                }
            },
            onNavigateToChangePassword = {
                profileNavController.navigate(ChangePasswordRoute) {
                    launchSingleTop = true
                }
            },
            onNavigateBack = {
                profileNavController.popBackStack()
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AdminConsolePlaceholderScreen(
    isAuthorized: Boolean,
    onNavigateBack: () -> Unit,
) {
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = { Text(text = stringResource(UiR.string.milestone_admin_title)) },
                navigationIcon = {
                    IconButton(onClick = onNavigateBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                            contentDescription = stringResource(R.string.action_back),
                        )
                    }
                },
            )
        },
    ) { innerPadding ->
        Box(
            modifier =
                Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
        ) {
            if (isAuthorized) {
                OrbitMilestonePlaceholder(
                    title = stringResource(UiR.string.milestone_admin_title),
                    milestoneTag = stringResource(UiR.string.milestone_admin_tag),
                    description = stringResource(UiR.string.milestone_admin_description),
                    icon = Icons.Outlined.AdminPanelSettings,
                )
            } else {
                OrbitMilestonePlaceholder(
                    title = stringResource(UiR.string.milestone_admin_title),
                    milestoneTag = stringResource(UiR.string.milestone_admin_tag),
                    description = stringResource(UiR.string.error_auth_forbidden),
                    icon = Icons.Outlined.AdminPanelSettings,
                )
            }
        }
    }
}
