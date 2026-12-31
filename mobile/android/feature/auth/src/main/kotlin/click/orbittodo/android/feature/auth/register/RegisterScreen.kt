package click.orbittodo.android.feature.auth.register

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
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
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import click.orbittodo.android.core.ui.R as UiR

private val DobFieldShape = RoundedCornerShape(14.dp)

@Composable
internal fun RegisterScreen(
    onNavigateToLogin: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: RegisterViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    RegisterContent(
        state = state,
        onNameChange = viewModel::onNameChange,
        onEmailChange = viewModel::onEmailChange,
        onPasswordChange = viewModel::onPasswordChange,
        onDobSelected = viewModel::onDobSelected,
        onNationalityChange = viewModel::onNationalityChange,
        onTogglePasswordVisibility = viewModel::onTogglePasswordVisibility,
        onSubmit = viewModel::onSubmit,
        onNavigateToLogin = onNavigateToLogin,
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun RegisterContent(
    state: RegisterUiState,
    onNameChange: (String) -> Unit,
    onEmailChange: (String) -> Unit,
    onPasswordChange: (String) -> Unit,
    onDobSelected: (String) -> Unit,
    onNationalityChange: (String) -> Unit,
    onTogglePasswordVisibility: () -> Unit,
    onSubmit: () -> Unit,
    onNavigateToLogin: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var showDobPicker by remember { mutableStateOf(false) }

    val nameError = state.nameErrorText ?: state.nameErrorRes?.let { stringResource(it) }
    val emailError = state.emailErrorText ?: state.emailErrorRes?.let { stringResource(it) }
    val passwordError = state.passwordErrorText ?: state.passwordErrorRes?.let { stringResource(it) }
    val dobError = state.dobErrorText ?: state.dobErrorRes?.let { stringResource(it) }
    val nationalityError =
        state.nationalityErrorText ?: state.nationalityErrorRes?.let { stringResource(it) }

    if (showDobPicker) {
        val initialSelectedMillis = parseIsoDateToUtcMillis(state.dob)
        val datePickerState = rememberDatePickerState(initialSelectedDateMillis = initialSelectedMillis)
        DatePickerDialog(
            onDismissRequest = { showDobPicker = false },
            confirmButton = {
                TextButton(
                    onClick = {
                        datePickerState.selectedDateMillis?.let { millis ->
                            onDobSelected(formatUtcMillisToIsoDate(millis))
                        }
                        showDobPicker = false
                    },
                ) {
                    Text(text = stringResource(UiR.string.auth_dob_picker_confirm))
                }
            },
            dismissButton = {
                TextButton(onClick = { showDobPicker = false }) {
                    Text(text = stringResource(UiR.string.action_cancel))
                }
            },
        ) {
            DatePicker(
                state = datePickerState,
                title = {
                    Text(
                        text = stringResource(UiR.string.auth_dob_picker_title),
                        modifier = Modifier.padding(start = 24.dp, end = 12.dp, top = 16.dp),
                    )
                },
            )
        }
    }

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
                    text = stringResource(UiR.string.auth_register_title),
                    style = MaterialTheme.typography.headlineMedium,
                    color = MaterialTheme.colorScheme.onBackground,
                )
                Text(
                    text = stringResource(UiR.string.auth_register_subtitle),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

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
                        value = state.name,
                        onValueChange = onNameChange,
                        label = stringResource(UiR.string.auth_label_name),
                        placeholder = stringResource(UiR.string.auth_placeholder_name),
                        errorText = nameError,
                        enabled = !state.isSubmitting,
                        keyboardOptions =
                            KeyboardOptions(
                                capitalization = KeyboardCapitalization.Words,
                                imeAction = ImeAction.Next,
                            ),
                    )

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
                                imeAction = ImeAction.Next,
                            ),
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

                    DobSelectorField(
                        dob = state.dob,
                        errorText = dobError,
                        enabled = !state.isSubmitting,
                        onClick = { showDobPicker = true },
                    )

                    OrbitTextField(
                        value = state.nationality,
                        onValueChange = onNationalityChange,
                        label = stringResource(UiR.string.auth_label_nationality),
                        placeholder = stringResource(UiR.string.auth_placeholder_nationality),
                        errorText = nationalityError,
                        enabled = !state.isSubmitting,
                        keyboardOptions =
                            KeyboardOptions(
                                capitalization = KeyboardCapitalization.Words,
                                imeAction = ImeAction.Done,
                            ),
                        keyboardActions = KeyboardActions(onDone = { onSubmit() }),
                    )

                    Spacer(modifier = Modifier.height(4.dp))

                    OrbitPrimaryButton(
                        text = stringResource(UiR.string.auth_register_button),
                        onClick = onSubmit,
                        isLoading = state.isSubmitting,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            TextButton(
                onClick = onNavigateToLogin,
                enabled = !state.isSubmitting,
                modifier = Modifier.align(Alignment.CenterHorizontally),
            ) {
                Text(
                    text = stringResource(UiR.string.auth_register_to_login),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
        }
    }
}

@Composable
private fun DobSelectorField(
    dob: String,
    errorText: String?,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    val isError = !errorText.isNullOrBlank()
    Box(modifier = Modifier.fillMaxWidth()) {
        OutlinedTextField(
            value = dob,
            onValueChange = {},
            readOnly = true,
            enabled = enabled,
            singleLine = true,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp),
            label = { Text(text = stringResource(UiR.string.auth_label_dob)) },
            placeholder = { Text(text = stringResource(UiR.string.auth_placeholder_dob)) },
            supportingText =
                if (isError) {
                    { Text(text = errorText.orEmpty()) }
                } else {
                    null
                },
            isError = isError,
            trailingIcon = {
                Icon(
                    imageVector = Icons.Outlined.CalendarToday,
                    contentDescription = stringResource(UiR.string.auth_dob_picker_title),
                )
            },
            shape = DobFieldShape,
            colors =
                OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = MaterialTheme.colorScheme.primary,
                    unfocusedBorderColor = OrbitTheme.semanticColors.borderSubtle,
                    errorBorderColor = OrbitTheme.semanticColors.danger,
                    errorSupportingTextColor = OrbitTheme.semanticColors.danger,
                    errorLabelColor = OrbitTheme.semanticColors.danger,
                ),
        )
        Box(
            modifier =
                Modifier
                    .matchParentSize()
                    .clickable(enabled = enabled, onClick = onClick),
        )
    }
}

internal fun formatUtcMillisToIsoDate(epochMillis: Long): String =
    Instant.ofEpochMilli(epochMillis).atZone(ZoneOffset.UTC).toLocalDate().toString()

internal fun parseIsoDateToUtcMillis(isoDate: String): Long? =
    runCatching {
        if (isoDate.isBlank()) {
            null
        } else {
            LocalDate.parse(isoDate).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        }
    }.getOrNull()
