package click.orbittodo.android.core.designsystem.component

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme

private val MinTouchTarget = 48.dp
private val HairlineWidth = 1.dp
private val SelectorIconSize = 18.dp
private val ChipIconSize = 16.dp
private const val DISABLED_CONTAINER_ALPHA = 0.55f
private const val DISABLED_BORDER_ALPHA = 0.5f
private const val DISABLED_CONTENT_ALPHA = 0.6f
private const val SEGMENTED_MAX_LINES = 2

@Composable
fun <T> OrbitSegmentedControl(
    options: List<T>,
    selected: T,
    onSelected: (T) -> Unit,
    label: @Composable (T) -> String,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    optionModifier: (T) -> Modifier = { Modifier },
) {
    if (options.isEmpty()) return

    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val pillShape = RoundedCornerShape(OrbitRadius.pill)
    val trackColor = if (solidSurface) v2Colors.surfaceSolid else v2Colors.shellFill

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = pillShape,
        color = trackColor,
        border = BorderStroke(width = HairlineWidth, color = v2Colors.border),
    ) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .height(IntrinsicSize.Min)
                    .selectableGroup()
                    .padding(all = OrbitSpacing.xs),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            options.forEach { option ->
                val isSelected = option == selected
                val segmentLabel = label(option)
                val contentColor =
                    when {
                        !enabled -> v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
                        isSelected -> v2Colors.onAccent
                        else -> v2Colors.ink
                    }

                Surface(
                    modifier =
                        optionModifier(option)
                            .weight(1f)
                            .fillMaxHeight()
                            .heightIn(min = MinTouchTarget)
                            .clip(pillShape)
                            .selectable(
                                selected = isSelected,
                                enabled = enabled,
                                role = Role.Tab,
                                onClick = { onSelected(option) },
                            ),
                    shape = pillShape,
                    color = if (isSelected) v2Colors.accent else Color.Transparent,
                    contentColor = contentColor,
                ) {
                    Box(
                        modifier =
                            Modifier.padding(
                                horizontal = OrbitSpacing.sm,
                                vertical = OrbitSpacing.xs,
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = segmentLabel,
                            style = MaterialTheme.typography.labelMedium,
                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Medium,
                            maxLines = SEGMENTED_MAX_LINES,
                            softWrap = true,
                            overflow = TextOverflow.Ellipsis,
                            textAlign = TextAlign.Center,
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun OrbitSelectField(
    label: String,
    value: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leadingIcon: ImageVector? = null,
    placeholder: String? = null,
    errorText: String? = null,
) {
    val v2Colors = OrbitTheme.v2Colors
    val semanticColors = OrbitTheme.semanticColors
    val solidSurface = LocalOrbitSolidSurface.current
    val isError = !errorText.isNullOrBlank()
    val controlShape = RoundedCornerShape(OrbitRadius.control)
    val baseFill = if (solidSurface) v2Colors.surfaceSolid else v2Colors.inputFill
    val containerColor = if (enabled) baseFill else baseFill.copy(alpha = DISABLED_CONTAINER_ALPHA)
    val borderColor =
        when {
            isError -> semanticColors.danger
            enabled -> v2Colors.border
            else -> v2Colors.border.copy(alpha = DISABLED_BORDER_ALPHA)
        }
    val displayText = value.ifBlank { placeholder.orEmpty() }
    val displayTextColor =
        when {
            !enabled -> v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
            value.isNotBlank() -> v2Colors.ink
            else -> v2Colors.muted
        }

    Surface(
        modifier =
            modifier
                .heightIn(min = MinTouchTarget)
                .clip(controlShape)
                .clickable(
                    enabled = enabled,
                    role = Role.Button,
                    onClick = onClick,
                ),
        shape = controlShape,
        color = containerColor,
        border = BorderStroke(width = HairlineWidth, color = borderColor),
    ) {
        Column(
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.md,
                    vertical = OrbitSpacing.sm,
                ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            ) {
                if (leadingIcon != null) {
                    Icon(
                        imageVector = leadingIcon,
                        contentDescription = null,
                        tint = if (enabled) v2Colors.muted else v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA),
                        modifier = Modifier.size(SelectorIconSize),
                    )
                }
                Column(
                    modifier = Modifier.weight(1f, fill = false),
                    verticalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    if (label.isNotBlank()) {
                        Text(
                            text = label,
                            style = MaterialTheme.typography.labelSmall,
                            color = if (isError) semanticColors.danger else v2Colors.muted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Text(
                        text = displayText,
                        style = MaterialTheme.typography.bodyMedium,
                        color = displayTextColor,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Icon(
                    imageVector = OrbitIcons.ChevronDown,
                    contentDescription = null,
                    tint = if (enabled) v2Colors.muted else v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA),
                    modifier = Modifier.size(SelectorIconSize),
                )
            }
            if (isError) {
                Text(
                    text = errorText.orEmpty(),
                    style = MaterialTheme.typography.labelSmall,
                    color = semanticColors.danger,
                )
            }
        }
    }
}

@Composable
fun OrbitSearchField(
    value: String,
    onValueChange: (String) -> Unit,
    onSearch: () -> Unit,
    placeholder: String,
    modifier: Modifier = Modifier,
    clearContentDescription: String = "",
    onClear: (() -> Unit)? = null,
    enabled: Boolean = true,
) {
    val v2Colors = OrbitTheme.v2Colors
    val containerColor = if (LocalOrbitSolidSurface.current) v2Colors.surfaceSolid else v2Colors.inputFill

    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = MinTouchTarget),
        placeholder = {
            Text(
                text = placeholder,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        },
        leadingIcon = {
            Icon(
                imageVector = OrbitIcons.Search,
                contentDescription = null,
                tint = v2Colors.muted,
                modifier = Modifier.size(SelectorIconSize),
            )
        },
        trailingIcon =
            if (value.isNotEmpty()) {
                {
                    OrbitIconButton(
                        icon = OrbitIcons.X,
                        contentDescription = clearContentDescription,
                        onClick = {
                            if (onClear != null) {
                                onClear()
                            } else {
                                onValueChange("")
                                onSearch()
                            }
                        },
                        enabled = enabled,
                        tint = v2Colors.muted,
                    )
                }
            } else {
                null
            },
        enabled = enabled,
        singleLine = true,
        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
        keyboardActions = KeyboardActions(onSearch = { onSearch() }),
        shape = RoundedCornerShape(OrbitRadius.control),
        colors =
            OutlinedTextFieldDefaults.colors(
                focusedContainerColor = containerColor,
                unfocusedContainerColor = containerColor,
                disabledContainerColor = containerColor.copy(alpha = DISABLED_CONTAINER_ALPHA),
                focusedBorderColor = v2Colors.accent,
                unfocusedBorderColor = v2Colors.border,
                disabledBorderColor = v2Colors.border.copy(alpha = DISABLED_BORDER_ALPHA),
                focusedTextColor = v2Colors.ink,
                unfocusedTextColor = v2Colors.ink,
                disabledTextColor = v2Colors.muted,
                cursorColor = v2Colors.accent,
            ),
    )
}

@Composable
fun OrbitFilterChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leadingIcon: ImageVector? = null,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val pillShape = RoundedCornerShape(OrbitRadius.pill)
    val unselectedFill = if (solidSurface) v2Colors.surfaceSolid else v2Colors.inputFill
    val containerColor =
        when {
            !enabled -> unselectedFill.copy(alpha = DISABLED_CONTAINER_ALPHA)
            selected -> v2Colors.accent
            else -> unselectedFill
        }
    val contentColor =
        when {
            !enabled -> v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
            selected -> v2Colors.onAccent
            else -> v2Colors.ink
        }

    Surface(
        modifier =
            modifier
                .heightIn(min = MinTouchTarget)
                .clip(pillShape)
                .selectable(
                    selected = selected,
                    enabled = enabled,
                    role = Role.Tab,
                    onClick = onClick,
                ),
        shape = pillShape,
        color = containerColor,
        contentColor = contentColor,
        border =
            if (selected) {
                null
            } else {
                BorderStroke(
                    width = HairlineWidth,
                    color = if (enabled) v2Colors.border else v2Colors.border.copy(alpha = DISABLED_BORDER_ALPHA),
                )
            },
    ) {
        Row(
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.md,
                    vertical = OrbitSpacing.sm,
                ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            if (leadingIcon != null) {
                Icon(
                    imageVector = leadingIcon,
                    contentDescription = null,
                    modifier = Modifier.size(ChipIconSize),
                )
            }
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
