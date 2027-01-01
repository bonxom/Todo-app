package click.orbittodo.android.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Modifier
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.rememberNavController
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.feature.auth.bootstrap.OrbitBootstrapScreen
import click.orbittodo.android.feature.auth.navigation.LoginRoute
import click.orbittodo.android.feature.auth.navigation.RegisterRoute
import click.orbittodo.android.feature.auth.navigation.authGraph

@Composable
fun OrbitAppRoot(
    sessionState: SessionState,
    appVersionLabel: String,
    onRetryBootstrap: () -> Unit,
    onSignOutFromBootstrap: () -> Unit,
    modifier: Modifier = Modifier,
    authContent: (@Composable (UnauthenticatedReason) -> Unit)? = null,
    workspaceGraphs: OrbitWorkspaceGraphs = OrbitWorkspaceGraphs.default(),
    settingsContent: (
        @Composable (
            onOpenAdminConsole: () -> Unit,
            onBottomBarVisibilityChange: (Boolean) -> Unit,
        ) -> Unit
    )? = null,
) {
    when (sessionState) {
        SessionState.Checking -> {
            OrbitBootstrapScreen(
                isChecking = true,
                error = null,
                onRetry = onRetryBootstrap,
                onSignOut = onSignOutFromBootstrap,
                modifier = modifier,
            )
        }

        is SessionState.BootstrapError -> {
            OrbitBootstrapScreen(
                isChecking = false,
                error = sessionState.error,
                onRetry = onRetryBootstrap,
                onSignOut = onSignOutFromBootstrap,
                modifier = modifier,
            )
        }

        is SessionState.Unauthenticated -> {
            if (authContent != null) {
                authContent(sessionState.reason)
            } else {
                val authNavController = rememberNavController()
                NavHost(
                    navController = authNavController,
                    startDestination = LoginRoute,
                    modifier = modifier,
                ) {
                    authGraph(
                        unauthenticatedReason = sessionState.reason,
                        onNavigateToRegister = {
                            authNavController.navigate(RegisterRoute) {
                                launchSingleTop = true
                            }
                        },
                        onNavigateToLogin = {
                            authNavController.popBackStack()
                        },
                    )
                }
            }
        }

        is SessionState.Authenticated -> {
            key(sessionState.user.id, sessionState.sessionRevision) {
                MainShellScreen(
                    user = sessionState.user,
                    appVersionLabel = appVersionLabel,
                    workspaceGraphs = workspaceGraphs,
                    modifier = modifier,
                    settingsContent = settingsContent,
                )
            }
        }
    }
}
