package click.orbittodo.android.feature.profile.navigation

import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import click.orbittodo.android.feature.profile.edit.EditProfileScreen
import click.orbittodo.android.feature.profile.password.ChangePasswordScreen
import click.orbittodo.android.feature.profile.settings.SettingsScreen
import kotlinx.serialization.Serializable

@Serializable
data object SettingsRoute

@Serializable
data object EditProfileRoute

@Serializable
data object ChangePasswordRoute

fun NavGraphBuilder.profileGraph(
    appVersionLabel: String,
    onOpenAdminConsole: () -> Unit,
    onNavigateToEditProfile: () -> Unit,
    onNavigateToChangePassword: () -> Unit,
    onNavigateBack: () -> Unit,
) {
    composable<SettingsRoute> {
        SettingsScreen(
            appVersionLabel = appVersionLabel,
            onOpenAdminConsole = onOpenAdminConsole,
            onNavigateToEditProfile = onNavigateToEditProfile,
            onNavigateToChangePassword = onNavigateToChangePassword,
        )
    }
    composable<EditProfileRoute> {
        EditProfileScreen(
            onNavigateBack = onNavigateBack,
        )
    }
    composable<ChangePasswordRoute> {
        ChangePasswordScreen(
            onNavigateBack = onNavigateBack,
        )
    }
}
