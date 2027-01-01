package click.orbittodo.android.feature.projects

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.error
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStickyFormActions
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.parseProjectColor

private const val DESCRIPTION_MIN_LINES = 3
private const val DISABLED_CONTAINER_ALPHA = 0.55f
private const val DISABLED_BORDER_ALPHA = 0.5f
private const val DISABLED_SWATCH_ALPHA = 0.45f
private const val PREVIEW_NAME_MAX_LINES = 1

private val TextFieldMinHeight = 52.dp
private val SwatchTouchTarget = 48.dp
private val SwatchSelectedRingSize = 36.dp
private val SwatchSelectedRingStroke = 2.dp
private val SwatchSelectedDotSize = 28.dp
private val SwatchDefaultDotSize = 30.dp
private val PreviewDotSize = 20.dp
private val HairlineWidth = 1.dp

private val ProjectColorSwatches =
    listOf(
        "#14675F",
        "#456B8C",
        "#2F7D5A",
        "#6C8060",
        "#BB8A60",
        "#8C81A5",
        "#B25547",
        "#06B6D4",
        "#3B82F6",
        "#8B5CF6",
        "#EC4899",
        "#64748B",
    )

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
    online: Boolean = true,
    stale: Boolean = false,
    syncedAt: Long? = null,
) {
    val v2Colors = OrbitTheme.v2Colors
    val nameError = state.nameErrorRes?.let { stringResource(it) } ?: state.nameErrorText
    val colorError = state.colorErrorRes?.let { stringResource(it) }
    val descriptionError = state.descriptionErrorRes?.let { stringResource(it) }
    val submitError = state.submitError?.toLocalizedMessage()
    val editable = canWrite && !state.isSubmitting
    val titleRes =
        if (state.projectId == null) {
            R.string.projects_editor_create_title
        } else {
            R.string.projects_editor_edit_title
        }

    Scaffold(
        modifier =
            modifier
                .fillMaxSize()
                .testTag("project-editor"),
        containerColor = Color.Transparent,
        contentColor = v2Colors.ink,
        contentWindowInsets = WindowInsets(0),
        topBar = {
            OrbitCompactHeader(
                title = stringResource(titleRes),
                onBack = onCancel,
                backContentDescription = stringResource(R.string.projects_back),
                backModifier = Modifier.testTag("project-editor-back"),
                modifier =
                    Modifier.padding(
                        start = OrbitSpacing.xs,
                        end = OrbitSpacing.lg,
                        top = OrbitSpacing.xs,
                        bottom = OrbitSpacing.xs,
                    ),
            )
        },
        bottomBar = {
            OrbitStickyFormActions(
                primaryLabel = stringResource(R.string.projects_save),
                onPrimaryClick = onSave,
                primaryEnabled = canWrite && !state.isSubmitting,
                primaryLoading = state.isSubmitting,
                primaryModifier = Modifier.testTag("project-editor-save"),
                secondaryLabel = stringResource(R.string.projects_cancel),
                onSecondaryClick = onCancel,
                secondaryEnabled = !state.isSubmitting,
                secondaryModifier = Modifier.testTag("project-editor-cancel"),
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
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            if (!online || stale) {
                WorkspaceNotice(
                    online = online,
                    stale = stale,
                    syncedAt = syncedAt,
                )
            }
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
            OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
                Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md)) {
                    ProjectLabeledField(
                        value = state.name,
                        onValueChange = onNameChange,
                        label = stringResource(R.string.projects_field_name),
                        tag = "project-name",
                        error = nameError,
                        errorTag = "project-name-error",
                        enabled = editable,
                    )
                    ProjectLabeledField(
                        value = state.description,
                        onValueChange = onDescriptionChange,
                        label = stringResource(R.string.projects_field_description),
                        tag = "project-description",
                        error = descriptionError,
                        errorTag = "project-description-error",
                        enabled = editable,
                        singleLine = false,
                        minLines = DESCRIPTION_MIN_LINES,
                    )
                    OrbitHairlineDivider()
                    ProjectColorPreview(
                        name = state.name,
                        colorHex = state.color,
                    )
                    ProjectColorSwatches(
                        selectedColor = state.color,
                        enabled = editable,
                        onSelectColor = onColorChange,
                    )
                    ProjectLabeledField(
                        value = state.color,
                        onValueChange = onColorChange,
                        label = stringResource(R.string.projects_field_color),
                        tag = "project-color",
                        error = colorError,
                        errorTag = "project-color-error",
                        enabled = editable,
                        keyboardOptions =
                            KeyboardOptions(capitalization = KeyboardCapitalization.None),
                        trailingIcon =
                            if (state.color.isNotEmpty()) {
                                {
                                    OrbitIconButton(
                                        icon = OrbitIcons.X,
                                        contentDescription = stringResource(R.string.projects_color_clear),
                                        onClick = { onColorChange("") },
                                        enabled = editable,
                                        tint = v2Colors.muted,
                                    )
                                }
                            } else {
                                null
                            },
                    )
                    Text(
                        text = stringResource(R.string.projects_color_hint),
                        style = MaterialTheme.typography.bodySmall,
                        color = v2Colors.muted,
                    )
                }
            }
        }
    }
}

@Composable
private fun ProjectColorPreview(
    name: String,
    colorHex: String,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val trimmedHex = colorHex.trim()
    val parsedColor = parseProjectColor(trimmedHex)
    val previewName =
        name.trim().ifEmpty {
            stringResource(R.string.projects_color_preview_placeholder)
        }
    val hexLabel =
        if (parsedColor != null) {
            trimmedHex.uppercase()
        } else {
            stringResource(R.string.projects_color_none)
        }

    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(OrbitRadius.control),
        color = if (solidSurface) v2Colors.surfaceSolid else v2Colors.inputFill,
        border = BorderStroke(width = HairlineWidth, color = v2Colors.border),
    ) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = OrbitSpacing.md, vertical = OrbitSpacing.md),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                modifier =
                    Modifier
                        .size(PreviewDotSize)
                        .clip(CircleShape)
                        .background(parsedColor ?: v2Colors.border)
                        .border(width = HairlineWidth, color = v2Colors.border, shape = CircleShape),
            )
            Text(
                text = previewName,
                style = MaterialTheme.typography.titleMedium,
                color = v2Colors.ink,
                maxLines = PREVIEW_NAME_MAX_LINES,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = hexLabel,
                style = MaterialTheme.typography.labelMedium,
                color = v2Colors.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProjectColorSwatches(
    selectedColor: String,
    enabled: Boolean,
    onSelectColor: (String) -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val normalizedSelected = selectedColor.trim().uppercase()

    Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs)) {
        Text(
            text = stringResource(R.string.projects_color_swatches_label),
            style = MaterialTheme.typography.labelMedium,
            color = v2Colors.muted,
        )
        FlowRow(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .selectableGroup(),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            ProjectColorSwatches.forEach { hex ->
                val swatchColor = parseProjectColor(hex) ?: v2Colors.accent
                val isSelected = normalizedSelected == hex
                val description = stringResource(R.string.projects_color_swatch_select, hex)
                val renderedColor =
                    if (enabled) swatchColor else swatchColor.copy(alpha = DISABLED_SWATCH_ALPHA)

                Box(
                    modifier =
                        Modifier
                            .sizeIn(minWidth = SwatchTouchTarget, minHeight = SwatchTouchTarget)
                            .clip(CircleShape)
                            .selectable(
                                selected = isSelected,
                                enabled = enabled,
                                role = Role.RadioButton,
                                onClick = { onSelectColor(hex) },
                            )
                            .semantics { contentDescription = description },
                    contentAlignment = Alignment.Center,
                ) {
                    if (isSelected) {
                        Box(
                            modifier =
                                Modifier
                                    .size(SwatchSelectedRingSize)
                                    .clip(CircleShape)
                                    .background(v2Colors.surfaceSolid)
                                    .border(
                                        width = SwatchSelectedRingStroke,
                                        color = v2Colors.accent,
                                        shape = CircleShape,
                                    ),
                            contentAlignment = Alignment.Center,
                        ) {
                            Box(
                                modifier =
                                    Modifier
                                        .size(SwatchSelectedDotSize)
                                        .clip(CircleShape)
                                        .background(renderedColor),
                            )
                        }
                    } else {
                        Box(
                            modifier =
                                Modifier
                                    .size(SwatchDefaultDotSize)
                                    .clip(CircleShape)
                                    .background(renderedColor)
                                    .border(
                                        width = HairlineWidth,
                                        color = v2Colors.border,
                                        shape = CircleShape,
                                    ),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ProjectLabeledField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    tag: String,
    error: String?,
    errorTag: String,
    enabled: Boolean,
    singleLine: Boolean = true,
    minLines: Int = 1,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    trailingIcon: (@Composable () -> Unit)? = null,
) {
    val v2Colors = OrbitTheme.v2Colors
    val semanticColors = OrbitTheme.semanticColors
    val containerColor =
        if (LocalOrbitSolidSurface.current) v2Colors.surfaceSolid else v2Colors.inputFill

    Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs)) {
        OutlinedTextField(
            value = value,
            onValueChange = onValueChange,
            label = { Text(text = label) },
            isError = error != null,
            enabled = enabled,
            singleLine = singleLine,
            minLines = minLines,
            keyboardOptions = keyboardOptions,
            trailingIcon = trailingIcon,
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
                    focusedTextColor = v2Colors.ink,
                    unfocusedTextColor = v2Colors.ink,
                    disabledTextColor = v2Colors.muted,
                    cursorColor = v2Colors.accent,
                ),
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = TextFieldMinHeight)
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
                color = semanticColors.danger,
                modifier =
                    Modifier
                        .padding(start = OrbitSpacing.xs)
                        .testTag(errorTag)
                        .semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
}
