package click.orbittodo.android.feature.auth.register

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGhostButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.feature.auth.AuthBrandHeader
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import click.orbittodo.android.core.ui.R as UiR

private val MaxAuthContentWidth = 440.dp
private val DobFieldMinHeight = 52.dp
private val DobIconSize = 20.dp
private const val DISABLED_CONTAINER_ALPHA = 0.55f
private const val DISABLED_BORDER_ALPHA = 0.5f
private const val DISABLED_CONTENT_ALPHA = 0.6f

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
    val v2Colors = OrbitTheme.v2Colors
    val bottomInsets = WindowInsets.navigationBars.union(WindowInsets.ime)

    if (showDobPicker) {
        val initialSelectedMillis = parseIsoDateToUtcMillis(state.dob)
        val datePickerState = rememberDatePickerState(initialSelectedDateMillis = initialSelectedMillis)
        val pickerColors = DatePickerDefaults.colors(containerColor = v2Colors.surfaceSolid)
        DatePickerDialog(
            onDismissRequest = { showDobPicker = false },
            shape = RoundedCornerShape(OrbitRadius.card),
            colors = pickerColors,
            confirmButton = {
                OrbitGhostButton(
                    text = stringResource(UiR.string.auth_dob_picker_confirm),
                    onClick = {
                        datePickerState.selectedDateMillis?.let { millis ->
                            onDobSelected(formatUtcMillisToIsoDate(millis))
                        }
                        showDobPicker = false
                    },
                )
            },
            dismissButton = {
                OrbitGhostButton(
                    text = stringResource(UiR.string.action_cancel),
                    onClick = { showDobPicker = false },
                    contentColor = v2Colors.muted,
                )
            },
        ) {
            DatePicker(
                state = datePickerState,
                colors = pickerColors,
                title = {
                    Text(
                        text = stringResource(UiR.string.auth_dob_picker_title),
                        style = MaterialTheme.typography.labelLarge,
                        color = v2Colors.muted,
                        modifier =
                            Modifier.padding(
                                start = OrbitSpacing.xl,
                                end = OrbitSpacing.md,
                                top = OrbitSpacing.lg,
                            ),
                    )
                },
            )
        }
    }

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .statusBarsPadding()
                .windowInsetsPadding(bottomInsets)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = OrbitSpacing.lg, vertical = OrbitSpacing.xl),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .widthIn(max = MaxAuthContentWidth),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.lg),
        ) {
            AuthBrandHeader(
                title = stringResource(UiR.string.auth_register_title),
                subtitle = stringResource(UiR.string.auth_register_subtitle),
            )

            state.bannerError?.let { error ->
                OrbitStatusBanner(
                    message = error.toLocalizedMessage(),
                    tone = OrbitBannerTone.ERROR,
                )
            }

            OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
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
                                    OrbitIcons.EyeOff
                                } else {
                                    OrbitIcons.Eye
                                }
                            val description =
                                if (state.isPasswordVisible) {
                                    stringResource(UiR.string.auth_password_hide)
                                } else {
                                    stringResource(UiR.string.auth_password_show)
                                }
                            OrbitIconButton(
                                icon = icon,
                                contentDescription = description,
                                onClick = onTogglePasswordVisibility,
                                enabled = !state.isSubmitting,
                                tint = v2Colors.muted,
                            )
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

                    Spacer(modifier = Modifier.height(OrbitSpacing.xs))

                    OrbitPrimaryButton(
                        text = stringResource(UiR.string.auth_register_button),
                        onClick = onSubmit,
                        isLoading = state.isSubmitting,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
            }

            OrbitGhostButton(
                text = stringResource(UiR.string.auth_register_to_login),
                onClick = onNavigateToLogin,
                enabled = !state.isSubmitting,
                modifier = Modifier.fillMaxWidth(),
            )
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
    val v2Colors = OrbitTheme.v2Colors
    val semanticColors = OrbitTheme.semanticColors
    val containerColor = if (LocalOrbitSolidSurface.current) v2Colors.surfaceSolid else v2Colors.inputFill
    val isError = !errorText.isNullOrBlank()
    val pickerTitle = stringResource(UiR.string.auth_dob_picker_title)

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
                    .heightIn(min = DobFieldMinHeight),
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
                    imageVector = OrbitIcons.Calendar,
                    contentDescription = pickerTitle,
                    tint =
                        if (enabled) {
                            v2Colors.muted
                        } else {
                            v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
                        },
                    modifier = Modifier.size(DobIconSize),
                )
            },
            shape = RoundedCornerShape(OrbitRadius.control),
            colors =
                OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = containerColor,
                    unfocusedContainerColor = containerColor,
                    disabledContainerColor = containerColor.copy(alpha = DISABLED_CONTAINER_ALPHA),
                    errorContainerColor = containerColor,
                    focusedBorderColor = v2Colors.accent,
                    unfocusedBorderColor = v2Colors.border,
                    disabledBorderColor = v2Colors.border.copy(alpha = DISABLED_BORDER_ALPHA),
                    errorBorderColor = semanticColors.danger,
                    focusedLabelColor = v2Colors.accent,
                    unfocusedLabelColor = v2Colors.muted,
                    errorLabelColor = semanticColors.danger,
                    errorSupportingTextColor = semanticColors.danger,
                    focusedTextColor = v2Colors.ink,
                    unfocusedTextColor = v2Colors.ink,
                    disabledTextColor = v2Colors.muted,
                    cursorColor = v2Colors.accent,
                ),
        )
        Box(
            modifier =
                Modifier
                    .matchParentSize()
                    .clickable(
                        enabled = enabled,
                        role = Role.Button,
                        onClickLabel = pickerTitle,
                        onClick = onClick,
                    ),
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
