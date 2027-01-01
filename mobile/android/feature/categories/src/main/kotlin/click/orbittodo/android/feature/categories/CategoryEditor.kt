package click.orbittodo.android.feature.categories

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.ui.error.toLocalizedMessage

@Composable
internal fun CategoryEditor(
    state: CategoryEditorState,
    onNameChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onSave: () -> Unit,
    onCancel: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val editable = state.isOnline && !state.isSaving
    val nameError = state.nameErrorRes?.let { stringResource(it) }
    val descriptionError = state.descriptionErrorRes?.let { stringResource(it) }
    Column(
        modifier =
            modifier
                .fillMaxSize()
                .testTag("category-editor")
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            text =
                stringResource(
                    if (state.categoryId == null) {
                        R.string.category_editor_create_title
                    } else {
                        R.string.category_editor_edit_title
                    },
                ),
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
        )
        if (!state.isOnline) {
            OrbitStatusBanner(
                message = stringResource(R.string.category_offline_message),
                tone = OrbitBannerTone.WARNING,
                modifier = Modifier.testTag("category-editor-offline"),
            )
        }
        if (state.bannerError != null) {
            OrbitStatusBanner(
                message = state.bannerError.toLocalizedMessage(),
                tone = OrbitBannerTone.ERROR,
                modifier = Modifier.testTag("category-editor-error"),
            )
        }
        OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OrbitTextField(
                    value = state.name,
                    onValueChange = onNameChange,
                    label = stringResource(R.string.category_field_name),
                    modifier = Modifier.testTag("category-name"),
                    errorText = nameError,
                    enabled = editable,
                )
                OrbitTextField(
                    value = state.description,
                    onValueChange = onDescriptionChange,
                    label = stringResource(R.string.category_field_description),
                    modifier = Modifier.testTag("category-description"),
                    errorText = descriptionError,
                    enabled = editable,
                    singleLine = false,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OrbitSecondaryButton(
                text = stringResource(R.string.category_cancel),
                onClick = onCancel,
                enabled = !state.isSaving,
                modifier = Modifier.weight(1f),
            )
            OrbitPrimaryButton(
                text = stringResource(R.string.category_save),
                onClick = onSave,
                enabled = editable,
                isLoading = state.isSaving,
                modifier =
                    Modifier
                        .weight(1f)
                        .testTag("category-save"),
            )
        }
    }
}
