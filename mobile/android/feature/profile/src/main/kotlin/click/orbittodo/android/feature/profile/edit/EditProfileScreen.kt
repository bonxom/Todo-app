package click.orbittodo.android.feature.profile.edit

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CalendarToday
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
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
import click.orbittodo.android.feature.profile.R
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import click.orbittodo.android.core.ui.R as UiR

private val DobFieldShape = RoundedCornerShape(14.dp)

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

    Scaffold(
        modifier = modifier,
        containerColor = MaterialTheme.colorScheme.background,
        topBar = {
            TopAppBar(
                title = { Text(text = stringResource(UiR.string.profile_edit_title)) },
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
                    message = stringResource(UiR.string.profile_update_success),
                    tone = OrbitBannerTone.SUCCESS,
                )
            } else if (state.noChangesMessage) {
                OrbitStatusBanner(
                    message = stringResource(UiR.string.validation_no_changes),
                    tone = OrbitBannerTone.INFO,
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

                    Spacer(modifier = Modifier.height(4.dp))

                    OrbitPrimaryButton(
                        text = stringResource(UiR.string.action_save),
                        onClick = onSave,
                        isLoading = state.isSubmitting,
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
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
