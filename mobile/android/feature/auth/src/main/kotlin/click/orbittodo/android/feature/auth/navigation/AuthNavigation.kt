package click.orbittodo.android.feature.auth.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.feature.auth.login.LoginScreen
import click.orbittodo.android.feature.auth.register.RegisterScreen
import kotlinx.serialization.Serializable

@Serializable
data object LoginRoute

@Serializable
data object RegisterRoute

fun NavGraphBuilder.authGraph(
    unauthenticatedReason: UnauthenticatedReason,
    onNavigateToRegister: () -> Unit,
    onNavigateToLogin: () -> Unit,
) {
    composable<LoginRoute> {
        LoginScreen(
            unauthenticatedReason = unauthenticatedReason,
            onNavigateToRegister = onNavigateToRegister,
        )
    }
    composable<RegisterRoute> {
        RegisterScreen(
            onNavigateToLogin = onNavigateToLogin,
        )
    }
}
