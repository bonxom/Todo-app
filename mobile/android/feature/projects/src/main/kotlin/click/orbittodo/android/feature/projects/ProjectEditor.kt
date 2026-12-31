package click.orbittodo.android.feature.projects

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.ui.error.toLocalizedMessage

@Composable
internal fun ProjectEditor(
    state: ProjectEditorState,
    canWrite: Boolean,
    onNameChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onColorChange: (String) -> Unit,
    onSave: () -> Unit,
    onCancel: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val nameError =
        state.nameErrorRes?.let { stringResource(it) } ?: state.nameErrorText
    val colorError = state.colorErrorRes?.let { stringResource(it) }
    val descriptionError = state.descriptionErrorRes?.let { stringResource(it) }
    val submitError = state.submitError?.toLocalizedMessage()
    val editable = canWrite && !state.isSubmitting
    Column(
        modifier =
            modifier
                .fillMaxSize()
                .testTag("project-editor")
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text =
                stringResource(
                    if (state.projectId == null) {
                        R.string.projects_editor_create_title
                    } else {
                        R.string.projects_editor_edit_title
                    },
                ),
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
        )
        if (submitError != null) {
            OrbitStatusBanner(
                message = submitError,
                tone = OrbitBannerTone.ERROR,
                modifier =
                    Modifier
                        .testTag("project-editor-error")
                        .semantics { liveRegion = LiveRegionMode.Assertive },
            )
        }
        OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                LabeledField(
                    value = state.name,
                    onValueChange = onNameChange,
                    label = stringResource(R.string.projects_field_name),
                    tag = "project-name",
                    error = nameError,
                    errorTag = "project-name-error",
                    enabled = editable,
                )
                LabeledField(
                    value = state.description,
                    onValueChange = onDescriptionChange,
                    label = stringResource(R.string.projects_field_description),
                    tag = "project-description",
                    error = descriptionError,
                    errorTag = "project-description-error",
                    enabled = editable,
                    singleLine = false,
                )
                LabeledField(
                    value = state.color,
                    onValueChange = onColorChange,
                    label = stringResource(R.string.projects_field_color),
                    tag = "project-color",
                    error = colorError,
                    errorTag = "project-color-error",
                    enabled = editable,
                    keyboardOptions =
                        KeyboardOptions(capitalization = KeyboardCapitalization.None),
                )
                Text(
                    text = stringResource(R.string.projects_color_hint),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OrbitSecondaryButton(
                text = stringResource(R.string.projects_cancel),
                onClick = onCancel,
                enabled = !state.isSubmitting,
                modifier =
                    Modifier
                        .weight(1f)
                        .testTag("project-editor-cancel"),
            )
            OrbitPrimaryButton(
                text = stringResource(R.string.projects_save),
                onClick = onSave,
                enabled = canWrite && !state.isSubmitting,
                isLoading = state.isSubmitting,
                modifier =
                    Modifier
                        .weight(1f)
                        .testTag("project-editor-save"),
            )
        }
    }
}

@Composable
private fun LabeledField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    tag: String,
    error: String?,
    errorTag: String,
    enabled: Boolean,
    singleLine: Boolean = true,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            label = { Text(text = label) },
            isError = error != null,
            enabled = enabled,
            singleLine = singleLine,
            keyboardOptions = keyboardOptions,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 52.dp)
                    .testTag(tag)
                    .semantics {
                        if (error != null) {
                            this.error(error)
                        }
                    },
        )
        if (error != null) {
            Text(
                text = error,
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier =
                    Modifier
                        .padding(start = 4.dp)
                        .testTag(errorTag)
                        .semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
}
