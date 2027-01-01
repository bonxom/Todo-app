package click.orbittodo.android.feature.profile.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitAlertDialog
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitDangerButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSegmentedControl
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import coil3.compose.AsyncImage
import click.orbittodo.android.core.ui.R as UiR

private val AvatarSize = 56.dp
private val AvatarBorderWidth = 1.dp
private val ActionRowMinHeight = 56.dp
private val ActionIconSize = 20.dp
private val SectionIconSize = 18.dp
private val ActionTextSpacing = 2.dp
private const val PROFILE_TEXT_MAX_LINES = 2
private const val DISABLED_CONTENT_ALPHA = 0.6f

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
        OrbitAlertDialog(
            onDismissRequest = onDismissDeleteDialog,
            title = stringResource(UiR.string.delete_account_dialog_title),
            message = stringResource(UiR.string.delete_account_dialog_message),
            confirmLabel = stringResource(UiR.string.delete_account_dialog_confirm),
            onConfirm = onConfirmDeleteAccount,
            dismissLabel = stringResource(UiR.string.action_cancel),
            onDismiss = onDismissDeleteDialog,
            destructive = true,
            confirmEnabled = !isBusy,
            confirmLoading = state.isDeletingAccount,
        )
    }

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = OrbitSpacing.lg, vertical = OrbitSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.lg),
    ) {
        OrbitCompactHeader(
            title = stringResource(UiR.string.settings_title),
        )

        state.bannerError?.let { error ->
            OrbitStatusBanner(
                message = error.toLocalizedMessage(),
                tone = OrbitBannerTone.ERROR,
            )
        }

        if (user != null) {
            ProfileHeaderPanel(user = user)
        }

        AccountPanel(
            isBusy = isBusy,
            onNavigateToEditProfile = onNavigateToEditProfile,
            onNavigateToChangePassword = onNavigateToChangePassword,
        )

        AppearancePanel(
            selectedTheme = state.preferences.themeMode,
            selectedLanguage = state.preferences.language,
            onThemeModeSelected = onThemeModeSelected,
            onLanguageSelected = onLanguageSelected,
        )

        if (user?.isAdmin == true) {
            AdminPanel(
                isBusy = isBusy,
                onOpenAdminConsole = onOpenAdminConsole,
            )
        }

        DangerZonePanel(
            canSelfDelete = user?.canSelfDelete == true,
            isSigningOut = state.isSigningOut,
            isDeletingAccount = state.isDeletingAccount,
            onLogout = onLogout,
            onRequestDeleteAccount = onRequestDeleteAccount,
        )

        SettingsVersionFooter(appVersionLabel = appVersionLabel)
    }
}

@Composable
private fun ProfileHeaderPanel(user: User) {
    val v2Colors = OrbitTheme.v2Colors
    val semanticColors = OrbitTheme.semanticColors

    OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.lg),
        ) {
            UserAvatar(name = user.name, avatarUrl = user.avatarUrl)
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            ) {
                Text(
                    text = user.name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = v2Colors.ink,
                    maxLines = PROFILE_TEXT_MAX_LINES,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = user.email,
                    style = MaterialTheme.typography.bodyMedium,
                    color = v2Colors.muted,
                    maxLines = PROFILE_TEXT_MAX_LINES,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(modifier = Modifier.height(ActionTextSpacing))
                OrbitStatusPill(
                    text =
                        stringResource(
                            if (user.isAdmin) {
                                UiR.string.settings_role_admin
                            } else {
                                UiR.string.settings_role_user
                            },
                        ),
                    color = if (user.isAdmin) v2Colors.accent else semanticColors.inProgress,
                    icon = if (user.isAdmin) OrbitIcons.ShieldCheck else OrbitIcons.User,
                )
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
                .size(AvatarSize)
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.primaryContainer)
                .border(
                    width = AvatarBorderWidth,
                    color = OrbitTheme.v2Colors.border,
                    shape = CircleShape,
                ),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = initials,
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onPrimaryContainer,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.clearAndSetSemantics {},
        )
        if (avatarUrl.isNotBlank() && !imageLoadFailed) {
            AsyncImage(
                model = avatarUrl,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onError = { imageLoadFailed = true },
                modifier = Modifier.matchParentSize(),
            )
        }
    }
}

@Composable
private fun AccountPanel(
    isBusy: Boolean,
    onNavigateToEditProfile: () -> Unit,
    onNavigateToChangePassword: () -> Unit,
) {
    OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
        SettingsPanelHeading(text = stringResource(UiR.string.settings_section_account))
        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        SettingsActionRow(
            icon = OrbitIcons.User,
            title = stringResource(UiR.string.settings_edit_profile),
            subtitle = stringResource(UiR.string.settings_edit_profile_subtitle),
            enabled = !isBusy,
            onClick = onNavigateToEditProfile,
        )
        OrbitHairlineDivider(modifier = Modifier.padding(vertical = OrbitSpacing.xs))
        SettingsActionRow(
            icon = OrbitIcons.Lock,
            title = stringResource(UiR.string.settings_change_password),
            subtitle = stringResource(UiR.string.settings_change_password_subtitle),
            enabled = !isBusy,
            onClick = onNavigateToChangePassword,
        )
    }
}

@Composable
private fun AppearancePanel(
    selectedTheme: ThemeMode,
    selectedLanguage: AppLanguage,
    onThemeModeSelected: (ThemeMode) -> Unit,
    onLanguageSelected: (AppLanguage) -> Unit,
) {
    val themeIcon = if (selectedTheme == ThemeMode.DARK) OrbitIcons.Moon else OrbitIcons.Sun

    OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
        SettingsPanelHeading(text = stringResource(UiR.string.settings_section_appearance))
        Spacer(modifier = Modifier.height(OrbitSpacing.md))

        AppearanceSubsectionLabel(
            icon = themeIcon,
            text = stringResource(UiR.string.settings_theme_label),
        )
        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        OrbitSegmentedControl(
            options = listOf(ThemeMode.SYSTEM, ThemeMode.LIGHT, ThemeMode.DARK),
            selected = selectedTheme,
            onSelected = onThemeModeSelected,
            label = { mode ->
                when (mode) {
                    ThemeMode.SYSTEM -> stringResource(UiR.string.settings_theme_system)
                    ThemeMode.LIGHT -> stringResource(UiR.string.settings_theme_light)
                    ThemeMode.DARK -> stringResource(UiR.string.settings_theme_dark)
                }
            },
        )

        OrbitHairlineDivider(modifier = Modifier.padding(vertical = OrbitSpacing.md))

        AppearanceSubsectionLabel(
            icon = OrbitIcons.Languages,
            text = stringResource(UiR.string.settings_language_label),
        )
        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        OrbitSegmentedControl(
            options = listOf(AppLanguage.SYSTEM, AppLanguage.EN, AppLanguage.VI),
            selected = selectedLanguage,
            onSelected = onLanguageSelected,
            label = { language ->
                when (language) {
                    AppLanguage.SYSTEM -> stringResource(UiR.string.settings_language_system)
                    AppLanguage.EN -> stringResource(UiR.string.settings_language_en)
                    AppLanguage.VI -> stringResource(UiR.string.settings_language_vi)
                }
            },
        )
    }
}

@Composable
private fun AppearanceSubsectionLabel(
    icon: ImageVector,
    text: String,
) {
    val v2Colors = OrbitTheme.v2Colors
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = v2Colors.accent,
            modifier = Modifier.size(SectionIconSize),
        )
        Text(
            text = text,
            style = MaterialTheme.typography.titleSmall,
            color = v2Colors.ink,
        )
    }
}

@Composable
private fun AdminPanel(
    isBusy: Boolean,
    onOpenAdminConsole: () -> Unit,
) {
    OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
        SettingsPanelHeading(text = stringResource(UiR.string.settings_section_admin))
        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        SettingsActionRow(
            icon = OrbitIcons.Shield,
            title = stringResource(UiR.string.settings_admin_console),
            subtitle = stringResource(UiR.string.settings_admin_console_subtitle),
            enabled = !isBusy,
            onClick = onOpenAdminConsole,
        )
    }
}

@Composable
private fun DangerZonePanel(
    canSelfDelete: Boolean,
    isSigningOut: Boolean,
    isDeletingAccount: Boolean,
    onLogout: () -> Unit,
    onRequestDeleteAccount: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val isBusy = isSigningOut || isDeletingAccount

    OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
        SettingsPanelHeading(
            text = stringResource(UiR.string.settings_section_danger),
            color = OrbitTheme.semanticColors.danger,
        )
        Spacer(modifier = Modifier.height(OrbitSpacing.md))
        OrbitSecondaryButton(
            text = stringResource(UiR.string.action_sign_out),
            onClick = onLogout,
            enabled = !isBusy,
            isLoading = isSigningOut,
            leadingIcon = OrbitIcons.LogOut,
            modifier = Modifier.fillMaxWidth(),
        )
        if (canSelfDelete) {
            OrbitHairlineDivider(modifier = Modifier.padding(vertical = OrbitSpacing.md))
            Text(
                text = stringResource(UiR.string.settings_delete_account_subtitle),
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.md))
            OrbitDangerButton(
                text = stringResource(UiR.string.settings_delete_account),
                onClick = onRequestDeleteAccount,
                enabled = !isSigningOut,
                isLoading = isDeletingAccount,
                leadingIcon = OrbitIcons.Trash,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun SettingsVersionFooter(appVersionLabel: String) {
    val v2Colors = OrbitTheme.v2Colors
    Column(
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(vertical = OrbitSpacing.xs),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
    ) {
        Text(
            text = stringResource(UiR.string.settings_section_about),
            style = MaterialTheme.typography.labelMedium,
            color = v2Colors.muted,
            textAlign = TextAlign.Center,
        )
        Text(
            text = appVersionLabel,
            style = MaterialTheme.typography.bodySmall,
            color = v2Colors.muted,
            textAlign = TextAlign.Center,
        )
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
    val v2Colors = OrbitTheme.v2Colors
    val rowShape = RoundedCornerShape(OrbitRadius.control)
    val iconTint = if (enabled) v2Colors.accent else v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
    val titleColor = if (enabled) v2Colors.ink else v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
    val subtitleColor = if (enabled) v2Colors.muted else v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)

    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = ActionRowMinHeight)
                .clip(rowShape)
                .clickable(
                    enabled = enabled,
                    role = Role.Button,
                    onClick = onClick,
                ).padding(vertical = OrbitSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = iconTint,
            modifier = Modifier.size(ActionIconSize),
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(ActionTextSpacing),
        ) {
            Text(
                text = title,
                style = MaterialTheme.typography.titleMedium,
                color = titleColor,
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodyMedium,
                color = subtitleColor,
            )
        }
        Icon(
            imageVector = OrbitIcons.ChevronRight,
            contentDescription = null,
            tint = subtitleColor,
            modifier = Modifier.size(ActionIconSize),
        )
    }
}

@Composable
private fun SettingsPanelHeading(
    text: String,
    color: Color = OrbitTheme.v2Colors.muted,
) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        fontWeight = FontWeight.SemiBold,
        color = color,
        modifier = Modifier.semantics { heading() },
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
