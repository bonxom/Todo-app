package click.orbittodo.android.feature.profile.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.KeyboardArrowRight
import androidx.compose.material.icons.outlined.AdminPanelSettings
import androidx.compose.material.icons.outlined.Lock
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitDangerButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import coil3.compose.AsyncImage
import click.orbittodo.android.core.ui.R as UiR

private val BadgeShape = RoundedCornerShape(999.dp)

@Composable
internal fun SettingsScreen(
    appVersionLabel: String,
    onOpenAdminConsole: () -> Unit,
    onNavigateToEditProfile: () -> Unit,
    onNavigateToChangePassword: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: SettingsViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    SettingsContent(
        state = state,
        appVersionLabel = appVersionLabel,
        onNavigateToEditProfile = onNavigateToEditProfile,
        onNavigateToChangePassword = onNavigateToChangePassword,
        onOpenAdminConsole = onOpenAdminConsole,
        onThemeModeSelected = viewModel::onThemeModeSelected,
        onLanguageSelected = viewModel::onLanguageSelected,
        onLogout = viewModel::onLogout,
        onRequestDeleteAccount = viewModel::onRequestDeleteAccount,
        onDismissDeleteDialog = viewModel::onDismissDeleteDialog,
        onConfirmDeleteAccount = viewModel::onConfirmDeleteAccount,
        modifier = modifier,
    )
}

@Composable
internal fun SettingsContent(
    state: SettingsUiState,
    appVersionLabel: String,
    onNavigateToEditProfile: () -> Unit,
    onNavigateToChangePassword: () -> Unit,
    onOpenAdminConsole: () -> Unit,
    onThemeModeSelected: (ThemeMode) -> Unit,
    onLanguageSelected: (AppLanguage) -> Unit,
    onLogout: () -> Unit,
    onRequestDeleteAccount: () -> Unit,
    onDismissDeleteDialog: () -> Unit,
    onConfirmDeleteAccount: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val user = state.user
    val isBusy = state.isSigningOut || state.isDeletingAccount

    if (state.showDeleteConfirmDialog && user?.canSelfDelete == true) {
        AlertDialog(
            onDismissRequest = onDismissDeleteDialog,
            title = { Text(text = stringResource(UiR.string.delete_account_dialog_title)) },
            text = { Text(text = stringResource(UiR.string.delete_account_dialog_message)) },
            confirmButton = {
                TextButton(onClick = onConfirmDeleteAccount) {
                    Text(
                        text = stringResource(UiR.string.delete_account_dialog_confirm),
                        color = OrbitTheme.semanticColors.danger,
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = onDismissDeleteDialog) {
                    Text(text = stringResource(UiR.string.action_cancel))
                }
            },
        )
    }

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .statusBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        Text(
            text = stringResource(UiR.string.settings_title),
            style = MaterialTheme.typography.headlineMedium,
            color = MaterialTheme.colorScheme.onBackground,
        )

        state.bannerError?.let { error ->
            OrbitStatusBanner(
                message = error.toLocalizedMessage(),
                tone = OrbitBannerTone.ERROR,
            )
        }

        if (user != null) {
            ProfileHeaderCard(user = user)
        }

        SettingsSectionLabel(text = stringResource(UiR.string.settings_section_account))
        OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
            SettingsActionRow(
                icon = Icons.Outlined.PersonOutline,
                title = stringResource(UiR.string.settings_edit_profile),
                subtitle = stringResource(UiR.string.settings_edit_profile_subtitle),
                enabled = !isBusy,
                onClick = onNavigateToEditProfile,
            )
            HorizontalDivider(
                modifier = Modifier.padding(vertical = 8.dp),
                color = OrbitTheme.semanticColors.borderSubtle,
            )
            SettingsActionRow(
                icon = Icons.Outlined.Lock,
                title = stringResource(UiR.string.settings_change_password),
                subtitle = stringResource(UiR.string.settings_change_password_subtitle),
                enabled = !isBusy,
                onClick = onNavigateToChangePassword,
            )
        }

        SettingsSectionLabel(text = stringResource(UiR.string.settings_section_appearance))
        AppearanceCard(
            selectedTheme = state.preferences.themeMode,
            selectedLanguage = state.preferences.language,
            onThemeModeSelected = onThemeModeSelected,
            onLanguageSelected = onLanguageSelected,
        )

        if (user?.isAdmin == true) {
            SettingsSectionLabel(text = stringResource(UiR.string.settings_section_admin))
            OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                SettingsActionRow(
                    icon = Icons.Outlined.AdminPanelSettings,
                    title = stringResource(UiR.string.settings_admin_console),
                    subtitle = stringResource(UiR.string.settings_admin_console_subtitle),
                    enabled = !isBusy,
                    onClick = onOpenAdminConsole,
                )
            }
        }

        if (user?.canSelfDelete == true) {
            SettingsSectionLabel(text = stringResource(UiR.string.settings_section_danger))
            OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = stringResource(UiR.string.settings_delete_account_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(modifier = Modifier.height(12.dp))
                OrbitDangerButton(
                    text = stringResource(UiR.string.settings_delete_account),
                    onClick = onRequestDeleteAccount,
                    enabled = !state.isSigningOut,
                    isLoading = state.isDeletingAccount,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }

        OrbitSecondaryButton(
            text = stringResource(UiR.string.action_sign_out),
            onClick = onLogout,
            enabled = !isBusy,
            modifier = Modifier.fillMaxWidth(),
        )

        SettingsSectionLabel(text = stringResource(UiR.string.settings_section_about))
        OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = appVersionLabel,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun ProfileHeaderCard(user: User) {
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            UserAvatar(name = user.name, avatarUrl = user.avatarUrl)
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(
                    text = user.name,
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = user.email,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                val roleLabel =
                    if (user.isAdmin) {
                        stringResource(UiR.string.settings_role_admin)
                    } else {
                        stringResource(UiR.string.settings_role_user)
                    }
                val badgeColor =
                    if (user.isAdmin) {
                        MaterialTheme.colorScheme.primaryContainer
                    } else {
                        MaterialTheme.colorScheme.surfaceVariant
                    }
                val badgeTextColor =
                    if (user.isAdmin) {
                        MaterialTheme.colorScheme.onPrimaryContainer
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    }
                Surface(
                    shape = BadgeShape,
                    color = badgeColor,
                ) {
                    Text(
                        text = roleLabel,
                        style = MaterialTheme.typography.labelSmall,
                        fontWeight = FontWeight.SemiBold,
                        color = badgeTextColor,
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun UserAvatar(
    name: String,
    avatarUrl: String,
) {
    var imageLoadFailed by remember(avatarUrl) { mutableStateOf(false) }
    val initials = remember(name) { extractInitials(name) }

    Box(
        modifier =
            Modifier
                .size(56.dp)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.primaryContainer),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initials,
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onPrimaryContainer,
            fontWeight = FontWeight.SemiBold,
        )
        if (avatarUrl.isNotBlank() && !imageLoadFailed) {
            AsyncImage(
                model = avatarUrl,
                contentDescription = name,
                contentScale = ContentScale.Crop,
                onError = { imageLoadFailed = true },
                modifier = Modifier.matchParentSize(),
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AppearanceCard(
    selectedTheme: ThemeMode,
    selectedLanguage: AppLanguage,
    onThemeModeSelected: (ThemeMode) -> Unit,
    onLanguageSelected: (AppLanguage) -> Unit,
) {
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = stringResource(UiR.string.settings_theme_label),
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.height(8.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            FilterChip(
                selected = selectedTheme == ThemeMode.SYSTEM,
                onClick = { onThemeModeSelected(ThemeMode.SYSTEM) },
                label = { Text(text = stringResource(UiR.string.settings_theme_system)) },
                modifier = Modifier.heightIn(min = 48.dp),
            )
            FilterChip(
                selected = selectedTheme == ThemeMode.LIGHT,
                onClick = { onThemeModeSelected(ThemeMode.LIGHT) },
                label = { Text(text = stringResource(UiR.string.settings_theme_light)) },
                modifier = Modifier.heightIn(min = 48.dp),
            )
            FilterChip(
                selected = selectedTheme == ThemeMode.DARK,
                onClick = { onThemeModeSelected(ThemeMode.DARK) },
                label = { Text(text = stringResource(UiR.string.settings_theme_dark)) },
                modifier = Modifier.heightIn(min = 48.dp),
            )
        }

        HorizontalDivider(
            modifier = Modifier.padding(vertical = 12.dp),
            color = OrbitTheme.semanticColors.borderSubtle,
        )

        Text(
            text = stringResource(UiR.string.settings_language_label),
            style = MaterialTheme.typography.titleSmall,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.height(8.dp))
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            FilterChip(
                selected = selectedLanguage == AppLanguage.SYSTEM,
                onClick = { onLanguageSelected(AppLanguage.SYSTEM) },
                label = { Text(text = stringResource(UiR.string.settings_language_system)) },
                modifier = Modifier.heightIn(min = 48.dp),
            )
            FilterChip(
                selected = selectedLanguage == AppLanguage.EN,
                onClick = { onLanguageSelected(AppLanguage.EN) },
                label = { Text(text = stringResource(UiR.string.settings_language_en)) },
                modifier = Modifier.heightIn(min = 48.dp),
            )
            FilterChip(
                selected = selectedLanguage == AppLanguage.VI,
                onClick = { onLanguageSelected(AppLanguage.VI) },
                label = { Text(text = stringResource(UiR.string.settings_language_vi)) },
                modifier = Modifier.heightIn(min = 48.dp),
            )
        }
    }
}

@Composable
private fun SettingsActionRow(
    icon: ImageVector,
    title: String,
    subtitle: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .clickable(enabled = enabled, onClick = onClick)
                .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(22.dp),
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Icon(
            imageVector = Icons.AutoMirrored.Outlined.KeyboardArrowRight,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun SettingsSectionLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
        modifier = Modifier.padding(top = 4.dp),
    )
}

internal fun extractInitials(name: String): String {
    val parts =
        name
            .trim()
            .split(Regex("\\s+"))
            .filter { it.isNotEmpty() }
    return when {
        parts.isEmpty() -> "?"
        parts.size == 1 -> parts[0].take(2).uppercase()
        else -> "${parts.first().first()}${parts.last().first()}".uppercase()
    }
}
