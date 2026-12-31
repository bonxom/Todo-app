package click.orbittodo.android.feature.profile.password

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.ui.error.toLocalizedMessage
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

@OptIn(ExperimentalMaterial3Api::class)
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
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = { Text(text = stringResource(UiR.string.password_change_title)) },
                navigationIcon = {
                    IconButton(onClick = onNavigateBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                            contentDescription = stringResource(R.string.action_back),
                        )
                    }
                },
                colors =
                    TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.background,
                    ),
            )
        },
    ) { innerPadding ->
        Column(
            modifier =
                Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.background)
                    .padding(innerPadding)
                    .imePadding()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 20.dp, vertical = 16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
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

            OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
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

                    Spacer(modifier = Modifier.height(4.dp))

                    OrbitPrimaryButton(
                        text = stringResource(UiR.string.password_change_submit),
                        onClick = onSubmit,
                        isLoading = state.isSubmitting,
                        modifier = Modifier.fillMaxWidth(),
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
            val icon =
                if (isVisible) {
                    Icons.Outlined.VisibilityOff
                } else {
                    Icons.Outlined.Visibility
                }
            val description =
                if (isVisible) {
                    stringResource(UiR.string.auth_password_hide)
                } else {
                    stringResource(UiR.string.auth_password_show)
                }
            IconButton(onClick = onToggleVisibility) {
                Icon(
                    imageVector = icon,
                    contentDescription = description,
                )
            }
        },
    )
}
