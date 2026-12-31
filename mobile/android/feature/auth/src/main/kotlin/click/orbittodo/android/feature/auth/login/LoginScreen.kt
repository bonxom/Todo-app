package click.orbittodo.android.feature.auth.login

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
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
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.R as UiR

@Composable
internal fun LoginScreen(
    unauthenticatedReason: UnauthenticatedReason,
    onNavigateToRegister: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: LoginViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    LoginContent(
        state = state,
        unauthenticatedReason = unauthenticatedReason,
        onEmailChange = viewModel::onEmailChange,
        onPasswordChange = viewModel::onPasswordChange,
        onTogglePasswordVisibility = viewModel::onTogglePasswordVisibility,
        onSubmit = viewModel::onSubmit,
        onNavigateToRegister = onNavigateToRegister,
        modifier = modifier,
    )
}

@Composable
internal fun LoginContent(
    state: LoginUiState,
    unauthenticatedReason: UnauthenticatedReason,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onTogglePasswordVisibility: () -> Unit,
    onSubmit: () -> Unit,
    onNavigateToRegister: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val emailError = state.emailErrorText ?: state.emailErrorRes?.let { stringResource(it) }
    val passwordError = state.passwordErrorText ?: state.passwordErrorRes?.let { stringResource(it) }

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = stringResource(UiR.string.auth_login_title),
                    style = MaterialTheme.typography.headlineMedium,
                    color = MaterialTheme.colorScheme.onBackground,
                )
                Text(
                    text = stringResource(UiR.string.auth_login_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            UnauthenticatedReasonBanner(reason = unauthenticatedReason)

            state.bannerError?.let { error ->
                OrbitStatusBanner(
                    message = error.toLocalizedMessage(),
                    tone = OrbitBannerTone.ERROR,
                )
            }

            OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    OrbitTextField(
                        value = state.email,
                        onValueChange = onEmailChange,
                        label = stringResource(UiR.string.auth_label_email),
                        placeholder = stringResource(UiR.string.auth_placeholder_email),
                        errorText = emailError,
                        enabled = !state.isSubmitting,
                        keyboardOptions =
                            KeyboardOptions(
                                keyboardType = KeyboardType.Email,
                                imeAction = ImeAction.Next,
                            ),
                    )

                    OrbitTextField(
                        value = state.password,
                        onValueChange = onPasswordChange,
                        label = stringResource(UiR.string.auth_label_password),
                        placeholder = stringResource(UiR.string.auth_placeholder_password),
                        errorText = passwordError,
                        enabled = !state.isSubmitting,
                        visualTransformation =
                            if (state.isPasswordVisible) {
                                VisualTransformation.None
                            } else {
                                PasswordVisualTransformation()
                            },
                        keyboardOptions =
                            KeyboardOptions(
                                keyboardType = KeyboardType.Password,
                                imeAction = ImeAction.Done,
                            ),
                        keyboardActions = KeyboardActions(onDone = { onSubmit() }),
                        trailingIcon = {
                            val icon =
                                if (state.isPasswordVisible) {
                                    Icons.Outlined.VisibilityOff
                                } else {
                                    Icons.Outlined.Visibility
                                }
                            val description =
                                if (state.isPasswordVisible) {
                                    stringResource(UiR.string.auth_password_hide)
                                } else {
                                    stringResource(UiR.string.auth_password_show)
                                }
                            IconButton(onClick = onTogglePasswordVisibility) {
                                Icon(
                                    imageVector = icon,
                                    contentDescription = description,
                                )
                            }
                        },
                    )

                    Spacer(modifier = Modifier.height(4.dp))

                    OrbitPrimaryButton(
                        text = stringResource(UiR.string.auth_login_button),
                        onClick = onSubmit,
                        isLoading = state.isSubmitting,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            TextButton(
                onClick = onNavigateToRegister,
                enabled = !state.isSubmitting,
                modifier = Modifier.align(Alignment.CenterHorizontally),
            ) {
                Text(
                    text = stringResource(UiR.string.auth_login_to_register),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}

@Composable
private fun UnauthenticatedReasonBanner(reason: UnauthenticatedReason) {
    val bannerSpec =
        when (reason) {
            UnauthenticatedReason.SESSION_REVOKED ->
                UiR.string.auth_banner_session_revoked to OrbitBannerTone.ERROR
            UnauthenticatedReason.SESSION_EXPIRED ->
                UiR.string.auth_banner_session_expired to OrbitBannerTone.WARNING
            UnauthenticatedReason.LOGGED_OUT ->
                UiR.string.auth_banner_logged_out to OrbitBannerTone.INFO
            UnauthenticatedReason.ACCOUNT_DELETED ->
                UiR.string.auth_banner_account_deleted to OrbitBannerTone.INFO
            UnauthenticatedReason.NONE -> null
        }

    bannerSpec?.let { (messageRes, tone) ->
        OrbitStatusBanner(
            message = stringResource(messageRes),
            tone = tone,
        )
    }
}
