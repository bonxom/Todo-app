package click.orbittodo.android.feature.profile.edit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGhostButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSelectField
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStickyFormActions
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.feature.profile.R
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import click.orbittodo.android.core.ui.R as UiR

@Composable
internal fun EditProfileScreen(
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: EditProfileViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    EditProfileContent(
        state = state,
        onNameChange = viewModel::onNameChange,
        onEmailChange = viewModel::onEmailChange,
        onDobSelected = viewModel::onDobSelected,
        onNationalityChange = viewModel::onNationalityChange,
        onAvatarUrlChange = viewModel::onAvatarUrlChange,
        onSave = viewModel::save,
        onNavigateBack = onNavigateBack,
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun EditProfileContent(
    state: EditProfileUiState,
    onNameChange: (String) -> Unit,
    onEmailChange: (String) -> Unit,
    onDobSelected: (String) -> Unit,
    onNationalityChange: (String) -> Unit,
    onAvatarUrlChange: (String) -> Unit,
    onSave: () -> Unit,
    onNavigateBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var showDobPicker by remember { mutableStateOf(false) }

    val nameError = state.nameErrorText ?: state.nameErrorRes?.let { stringResource(it) }
    val emailError = state.emailErrorText ?: state.emailErrorRes?.let { stringResource(it) }
    val dobError = state.dobErrorText ?: state.dobErrorRes?.let { stringResource(it) }
    val nationalityError =
        state.nationalityErrorText ?: state.nationalityErrorRes?.let { stringResource(it) }
    val avatarUrlError =
        state.avatarUrlErrorText ?: state.avatarUrlErrorRes?.let { stringResource(it) }

    if (showDobPicker) {
        val datePickerState =
            rememberDatePickerState(initialSelectedDateMillis = parseIsoDateToUtcMillis(state.dob))
        val datePickerColors =
            DatePickerDefaults.colors(
                containerColor = OrbitTheme.v2Colors.surfaceSolid,
            )
        DatePickerDialog(
            onDismissRequest = { showDobPicker = false },
            shape = RoundedCornerShape(OrbitRadius.card),
            colors = datePickerColors,
            confirmButton = {
                OrbitPrimaryButton(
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
                )
            },
        ) {
            DatePicker(
                state = datePickerState,
                colors = datePickerColors,
                title = {
                    Text(
                        text = stringResource(UiR.string.auth_dob_picker_title),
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

    Scaffold(
        modifier = modifier,
        containerColor = Color.Transparent,
        contentColor = OrbitTheme.v2Colors.ink,
        contentWindowInsets = WindowInsets(0),
        topBar = {
            OrbitCompactHeader(
                title = stringResource(UiR.string.profile_edit_title),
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
                primaryLabel = stringResource(UiR.string.action_save),
                onPrimaryClick = onSave,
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
                    message = stringResource(UiR.string.profile_update_success),
                    tone = OrbitBannerTone.SUCCESS,
                )
            } else if (state.noChangesMessage) {
                OrbitStatusBanner(
                    message = stringResource(UiR.string.validation_no_changes),
                    tone = OrbitBannerTone.INFO,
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

                    OrbitSelectField(
                        label = stringResource(UiR.string.auth_label_dob),
                        value = state.dob,
                        placeholder = stringResource(UiR.string.auth_placeholder_dob),
                        errorText = dobError,
                        enabled = !state.isSubmitting,
                        leadingIcon = OrbitIcons.Calendar,
                        onClick = { showDobPicker = true },
                        modifier = Modifier.fillMaxWidth(),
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
                                imeAction = ImeAction.Next,
                            ),
                    )

                    OrbitTextField(
                        value = state.avatarUrl,
                        onValueChange = onAvatarUrlChange,
                        label = stringResource(UiR.string.auth_label_avatar_url),
                        placeholder = stringResource(UiR.string.auth_placeholder_avatar_url),
                        errorText = avatarUrlError,
                        enabled = !state.isSubmitting,
                        keyboardOptions =
                            KeyboardOptions(
                                keyboardType = KeyboardType.Uri,
                                imeAction = ImeAction.Done,
                            ),
                        keyboardActions = KeyboardActions(onDone = { onSave() }),
                    )
                }
            }
        }
    }
}

private fun formatUtcMillisToIsoDate(epochMillis: Long): String =
    Instant.ofEpochMilli(epochMillis).atZone(ZoneOffset.UTC).toLocalDate().toString()

private fun parseIsoDateToUtcMillis(isoDate: String): Long? =
    runCatching {
        if (isoDate.isBlank()) {
            null
        } else {
            LocalDate.parse(isoDate).atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()
        }
    }.getOrNull()
