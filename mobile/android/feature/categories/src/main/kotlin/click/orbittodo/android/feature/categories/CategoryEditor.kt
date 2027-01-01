package click.orbittodo.android.feature.categories

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStickyFormActions
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader

private const val DESCRIPTION_MIN_LINES = 3
private const val DESCRIPTION_MAX_LINES = 6

@Composable
internal fun CategoryEditor(
    state: CategoryEditorState,
    onNameChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onSave: () -> Unit,
    onCancel: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val focusManager = LocalFocusManager.current
    val editable = state.isOnline && !state.isSaving
    val nameError = state.nameErrorRes?.let { stringResource(it) }
    val descriptionError = state.descriptionErrorRes?.let { stringResource(it) }
    val titleRes =
        if (state.categoryId == null) {
            R.string.category_editor_create_title
        } else {
            R.string.category_editor_edit_title
        }

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .testTag("category-editor"),
    ) {
        OrbitCompactHeader(
            title = stringResource(titleRes),
            onBack = {
                if (!state.isSaving) {
                    onCancel()
                }
            },
            backContentDescription = stringResource(R.string.category_back),
            backModifier = Modifier.testTag("category-editor-back"),
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.sm,
                    vertical = OrbitSpacing.xs,
                ),
        )
        Column(
            modifier =
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(
                        horizontal = OrbitSpacing.lg,
                        vertical = OrbitSpacing.sm,
                    ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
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
            OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
                OrbitTextField(
                    value = state.name,
                    onValueChange = onNameChange,
                    label = stringResource(R.string.category_field_name),
                    modifier = Modifier.testTag("category-name"),
                    errorText = nameError,
                    enabled = editable,
                    singleLine = true,
                    keyboardOptions =
                        KeyboardOptions(
                            capitalization = KeyboardCapitalization.Sentences,
                            imeAction = ImeAction.Next,
                        ),
                    keyboardActions =
                        KeyboardActions(
                            onNext = { focusManager.moveFocus(FocusDirection.Down) },
                        ),
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.md))
                OrbitTextField(
                    value = state.description,
                    onValueChange = onDescriptionChange,
                    label = stringResource(R.string.category_field_description),
                    modifier = Modifier.testTag("category-description"),
                    errorText = descriptionError,
                    enabled = editable,
                    singleLine = false,
                    minLines = DESCRIPTION_MIN_LINES,
                    maxLines = DESCRIPTION_MAX_LINES,
                    keyboardOptions =
                        KeyboardOptions(
                            capitalization = KeyboardCapitalization.Sentences,
                            imeAction = ImeAction.Default,
                        ),
                )
            }
        }
        OrbitStickyFormActions(
            primaryLabel = stringResource(R.string.category_save),
            onPrimaryClick = onSave,
            primaryEnabled = editable,
            primaryLoading = state.isSaving,
            primaryModifier = Modifier.testTag("category-save"),
            secondaryLabel = stringResource(R.string.category_cancel),
            onSecondaryClick = onCancel,
            secondaryEnabled = !state.isSaving,
            secondaryModifier = Modifier.testTag("category-cancel"),
        )
    }
}
