package click.orbittodo.android.feature.profile.password

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStickyFormActions
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.feature.profile.R
import click.orbittodo.android.core.ui.R as UiR

@Composable
internal fun ChangePasswordScreen(
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: ChangePasswordViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    ChangePasswordContent(
        state = state,
        onCurrentPasswordChange = viewModel::onCurrentPasswordChange,
        onNewPasswordChange = viewModel::onNewPasswordChange,
        onConfirmPasswordChange = viewModel::onConfirmPasswordChange,
        onToggleCurrentPasswordVisibility = viewModel::onToggleCurrentPasswordVisibility,
        onToggleNewPasswordVisibility = viewModel::onToggleNewPasswordVisibility,
        onToggleConfirmPasswordVisibility = viewModel::onToggleConfirmPasswordVisibility,
        onSubmit = viewModel::onSubmit,
        onNavigateBack = onNavigateBack,
        modifier = modifier,
    )
}

@Composable
internal fun ChangePasswordContent(
    state: ChangePasswordUiState,
    onCurrentPasswordChange: (String) -> Unit,
    onNewPasswordChange: (String) -> Unit,
    onConfirmPasswordChange: (String) -> Unit,
    onToggleCurrentPasswordVisibility: () -> Unit,
    onToggleNewPasswordVisibility: () -> Unit,
    onToggleConfirmPasswordVisibility: () -> Unit,
    onSubmit: () -> Unit,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val currentError =
        state.currentPasswordErrorText ?: state.currentPasswordErrorRes?.let { stringResource(it) }
    val newError =
        state.newPasswordErrorText ?: state.newPasswordErrorRes?.let { stringResource(it) }
    val confirmError =
        state.confirmPasswordErrorText ?: state.confirmPasswordErrorRes?.let { stringResource(it) }

    Scaffold(
        modifier = modifier,
        containerColor = Color.Transparent,
        contentColor = OrbitTheme.v2Colors.ink,
        contentWindowInsets = WindowInsets(0),
        topBar = {
            OrbitCompactHeader(
                title = stringResource(UiR.string.password_change_title),
                onBack = onNavigateBack,
                backContentDescription = stringResource(R.string.action_back),
                modifier =
                    Modifier.padding(
                        start = OrbitSpacing.xs,
                        end = OrbitSpacing.lg,
                        top = OrbitSpacing.sm,
                        bottom = OrbitSpacing.xs,
                    ),
            )
        },
        bottomBar = {
            OrbitStickyFormActions(
                primaryLabel = stringResource(UiR.string.password_change_submit),
                onPrimaryClick = onSubmit,
                primaryEnabled = !state.isSubmitting,
                primaryLoading = state.isSubmitting,
            )
        },
    ) { innerPadding ->
        Column(
            modifier =
                Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = OrbitSpacing.lg, vertical = OrbitSpacing.md),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.lg),
        ) {
            state.bannerError?.let { error ->
                OrbitStatusBanner(
                    message = error.toLocalizedMessage(),
                    tone = OrbitBannerTone.ERROR,
                )
            }

            if (state.isSuccess) {
                OrbitStatusBanner(
                    message = stringResource(UiR.string.password_change_success),
                    tone = OrbitBannerTone.SUCCESS,
                )
            }

            OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
                ) {
                    PasswordField(
                        value = state.currentPassword,
                        onValueChange = onCurrentPasswordChange,
                        label = stringResource(UiR.string.password_label_current),
                        errorText = currentError,
                        enabled = !state.isSubmitting,
                        isVisible = state.isCurrentPasswordVisible,
                        onToggleVisibility = onToggleCurrentPasswordVisibility,
                        imeAction = ImeAction.Next,
                    )

                    PasswordField(
                        value = state.newPassword,
                        onValueChange = onNewPasswordChange,
                        label = stringResource(UiR.string.password_label_new),
                        errorText = newError,
                        enabled = !state.isSubmitting,
                        isVisible = state.isNewPasswordVisible,
                        onToggleVisibility = onToggleNewPasswordVisibility,
                        imeAction = ImeAction.Next,
                    )

                    PasswordField(
                        value = state.confirmPassword,
                        onValueChange = onConfirmPasswordChange,
                        label = stringResource(UiR.string.password_label_confirm),
                        errorText = confirmError,
                        enabled = !state.isSubmitting,
                        isVisible = state.isConfirmPasswordVisible,
                        onToggleVisibility = onToggleConfirmPasswordVisibility,
                        imeAction = ImeAction.Done,
                        onDone = onSubmit,
                    )
                }
            }
        }
    }
}

@Composable
private fun PasswordField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    errorText: String?,
    enabled: Boolean,
    isVisible: Boolean,
    onToggleVisibility: () -> Unit,
    imeAction: ImeAction,
    onDone: (() -> Unit)? = null,
) {
    OrbitTextField(
        value = value,
        onValueChange = onValueChange,
        label = label,
        errorText = errorText,
        enabled = enabled,
        visualTransformation =
            if (isVisible) {
                VisualTransformation.None
            } else {
                PasswordVisualTransformation()
            },
        keyboardOptions =
            KeyboardOptions(
                keyboardType = KeyboardType.Password,
                imeAction = imeAction,
            ),
        keyboardActions =
            if (onDone != null) {
                KeyboardActions(onDone = { onDone() })
            } else {
                KeyboardActions.Default
            },
        trailingIcon = {
            val icon = if (isVisible) OrbitIcons.EyeOff else OrbitIcons.Eye
            val description =
                if (isVisible) {
                    stringResource(UiR.string.auth_password_hide)
                } else {
                    stringResource(UiR.string.auth_password_show)
                }
            OrbitIconButton(
                icon = icon,
                contentDescription = description,
                onClick = onToggleVisibility,
                enabled = enabled,
                tint = OrbitTheme.v2Colors.muted,
            )
        },
    )
}
