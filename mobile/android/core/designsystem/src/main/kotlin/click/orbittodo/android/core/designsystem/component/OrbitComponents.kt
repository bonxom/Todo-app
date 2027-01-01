package click.orbittodo.android.core.designsystem.component

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme

private val MinTouchTarget = 48.dp
private val TextFieldMinHeight = 52.dp
private val HairlineWidth = 1.dp
private val SpinnerSize = 18.dp
private val SpinnerStrokeWidth = 2.dp
private val ButtonIconSize = 18.dp
private val ActionIconSize = 20.dp
private val BannerIconSize = 20.dp
private val DefaultButtonHorizontalPadding = 16.dp
private val DefaultButtonVerticalPadding = 10.dp
private val GhostButtonHorizontalPadding = 12.dp
private val BannerHorizontalPadding = 14.dp
private val BannerVerticalPadding = 12.dp
private val BannerSpacing = 10.dp
private const val LOADING_CONTAINER_ALPHA = 0.72f
private const val DISABLED_CONTAINER_ALPHA = 0.55f
private const val DISABLED_BORDER_ALPHA = 0.5f
private const val DISABLED_CONTENT_ALPHA = 0.6f
private const val BANNER_FILL_ALPHA = 0.14f
private const val BANNER_BORDER_ALPHA = 0.35f
private const val BUTTON_LABEL_MAX_LINES = 2

private val OrbitButtonContentPadding =
    PaddingValues(
        horizontal = DefaultButtonHorizontalPadding,
        vertical = DefaultButtonVerticalPadding,
    )

private val OrbitGhostButtonContentPadding =
    PaddingValues(
        horizontal = GhostButtonHorizontalPadding,
        vertical = DefaultButtonVerticalPadding,
    )

@Composable
fun OrbitSurfaceCard(
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    OrbitGlassPanel(
        modifier = modifier,
        padding = OrbitSpacing.lg,
        content = content,
    )
}

@Composable
fun OrbitPrimaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isLoading: Boolean = false,
    leadingIcon: ImageVector? = null,
    contentPadding: PaddingValues = OrbitButtonContentPadding,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val isInteractive = enabled && !isLoading
    val controlShape = RoundedCornerShape(OrbitRadius.control)
    val backgroundModifier =
        if (isInteractive && !solidSurface) {
            Modifier.background(
                brush = Brush.horizontalGradient(listOf(v2Colors.actionStart, v2Colors.actionEnd)),
                shape = controlShape,
            )
        } else {
            Modifier
        }

    Button(
        onClick = onClick,
        modifier = modifier.heightIn(min = MinTouchTarget).then(backgroundModifier),
        enabled = isInteractive,
        shape = controlShape,
        elevation = null,
        contentPadding = contentPadding,
        colors =
            ButtonDefaults.buttonColors(
                containerColor = if (solidSurface) v2Colors.accent else Color.Transparent,
                contentColor = v2Colors.onAccent,
                disabledContainerColor =
                    if (isLoading) {
                        v2Colors.accent.copy(alpha = LOADING_CONTAINER_ALPHA)
                    } else {
                        v2Colors.border
                    },
                disabledContentColor =
                    if (isLoading) {
                        v2Colors.onAccent
                    } else {
                        v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
                    },
            ),
    ) {
        OrbitButtonContent(
            text = text,
            isLoading = isLoading,
            leadingIcon = leadingIcon,
            spinnerColor = v2Colors.onAccent,
        )
    }
}

@Composable
fun OrbitSecondaryButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isLoading: Boolean = false,
    leadingIcon: ImageVector? = null,
    contentPadding: PaddingValues = OrbitButtonContentPadding,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val isInteractive = enabled && !isLoading
    val containerColor = if (solidSurface) v2Colors.surfaceSolid else v2Colors.inputFill

    OutlinedButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = MinTouchTarget),
        enabled = isInteractive,
        shape = RoundedCornerShape(OrbitRadius.control),
        contentPadding = contentPadding,
        border =
            BorderStroke(
                width = HairlineWidth,
                color = if (isInteractive) v2Colors.border else v2Colors.border.copy(alpha = DISABLED_BORDER_ALPHA),
            ),
        colors =
            ButtonDefaults.outlinedButtonColors(
                containerColor = containerColor,
                contentColor = v2Colors.ink,
                disabledContainerColor = containerColor.copy(alpha = DISABLED_CONTAINER_ALPHA),
                disabledContentColor = v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA),
            ),
    ) {
        OrbitButtonContent(
            text = text,
            isLoading = isLoading,
            leadingIcon = leadingIcon,
            spinnerColor = v2Colors.ink,
        )
    }
}

@Composable
fun OrbitGhostButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    leadingIcon: ImageVector? = null,
    contentColor: Color = OrbitTheme.v2Colors.accent,
    contentPadding: PaddingValues = OrbitGhostButtonContentPadding,
) {
    val v2Colors = OrbitTheme.v2Colors
    TextButton(
        onClick = onClick,
        modifier = modifier.heightIn(min = MinTouchTarget),
        enabled = enabled,
        shape = RoundedCornerShape(OrbitRadius.control),
        contentPadding = contentPadding,
        colors =
            ButtonDefaults.textButtonColors(
                contentColor = contentColor,
                disabledContentColor = v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA),
            ),
    ) {
        OrbitButtonContent(
            text = text,
            isLoading = false,
            leadingIcon = leadingIcon,
            spinnerColor = contentColor,
        )
    }
}

@Composable
fun OrbitDangerButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    isLoading: Boolean = false,
    leadingIcon: ImageVector? = null,
    contentPadding: PaddingValues = OrbitButtonContentPadding,
) {
    val semanticColors = OrbitTheme.semanticColors
    val v2Colors = OrbitTheme.v2Colors
    val contentColor = MaterialTheme.colorScheme.onError
    val isInteractive = enabled && !isLoading

    Button(
        onClick = onClick,
        modifier = modifier.heightIn(min = MinTouchTarget),
        enabled = isInteractive,
        shape = RoundedCornerShape(OrbitRadius.control),
        elevation = null,
        contentPadding = contentPadding,
        colors =
            ButtonDefaults.buttonColors(
                containerColor = semanticColors.danger,
                contentColor = contentColor,
                disabledContainerColor =
                    if (isLoading) {
                        semanticColors.danger.copy(alpha = LOADING_CONTAINER_ALPHA)
                    } else {
                        v2Colors.border
                    },
                disabledContentColor =
                    if (isLoading) {
                        contentColor
                    } else {
                        v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA)
                    },
            ),
    ) {
        OrbitButtonContent(
            text = text,
            isLoading = isLoading,
            leadingIcon = leadingIcon,
            spinnerColor = contentColor,
        )
    }
}

@Composable
fun OrbitIconButton(
    icon: ImageVector,
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    tint: Color = OrbitTheme.v2Colors.ink,
    containerColor: Color = Color.Transparent,
) {
    val v2Colors = OrbitTheme.v2Colors
    IconButton(
        onClick = onClick,
        enabled = enabled,
        modifier =
            modifier
                .sizeIn(minWidth = MinTouchTarget, minHeight = MinTouchTarget)
                .semantics { this.contentDescription = contentDescription },
        colors =
            IconButtonDefaults.iconButtonColors(
                containerColor = containerColor,
                contentColor = tint,
                disabledContainerColor = containerColor,
                disabledContentColor = v2Colors.muted.copy(alpha = DISABLED_CONTENT_ALPHA),
            ),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            modifier = Modifier.size(ActionIconSize),
        )
    }
}

@Composable
fun OrbitTextField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    modifier: Modifier = Modifier,
    placeholder: String? = null,
    errorText: String? = null,
    enabled: Boolean = true,
    singleLine: Boolean = true,
    visualTransformation: VisualTransformation = VisualTransformation.None,
    keyboardOptions: KeyboardOptions = KeyboardOptions.Default,
    keyboardActions: KeyboardActions = KeyboardActions.Default,
    trailingIcon: (@Composable () -> Unit)? = null,
    leadingIcon: (@Composable () -> Unit)? = null,
    maxLines: Int = if (singleLine) 1 else Int.MAX_VALUE,
    minLines: Int = 1,
) {
    val v2Colors = OrbitTheme.v2Colors
    val semanticColors = OrbitTheme.semanticColors
    val containerColor = if (LocalOrbitSolidSurface.current) v2Colors.surfaceSolid else v2Colors.inputFill
    val isError = !errorText.isNullOrBlank()

    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = TextFieldMinHeight),
        label = { Text(text = label) },
        placeholder = placeholder?.let { text -> { Text(text = text) } },
        supportingText =
            if (isError) {
                { Text(text = errorText.orEmpty()) }
            } else {
                null
            },
        isError = isError,
        enabled = enabled,
        singleLine = singleLine,
        maxLines = maxLines,
        minLines = minLines,
        visualTransformation = visualTransformation,
        keyboardOptions = keyboardOptions,
        keyboardActions = keyboardActions,
        leadingIcon = leadingIcon,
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
                errorSupportingTextColor = semanticColors.danger,
                focusedTextColor = v2Colors.ink,
                unfocusedTextColor = v2Colors.ink,
                disabledTextColor = v2Colors.muted,
                cursorColor = v2Colors.accent,
            ),
    )
}

enum class OrbitBannerTone {
    INFO,
    WARNING,
    ERROR,
    SUCCESS,
}

@Composable
fun OrbitStatusBanner(
    message: String,
    modifier: Modifier = Modifier,
    tone: OrbitBannerTone = OrbitBannerTone.INFO,
    action: (@Composable () -> Unit)? = null,
) {
    val semanticColors = OrbitTheme.semanticColors
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val (accentColor, icon) =
        when (tone) {
            OrbitBannerTone.INFO -> semanticColors.inProgress to OrbitIcons.Info
            OrbitBannerTone.WARNING -> semanticColors.givenUp to OrbitIcons.AlertTriangle
            OrbitBannerTone.ERROR -> semanticColors.danger to OrbitIcons.CircleX
            OrbitBannerTone.SUCCESS -> v2Colors.success to OrbitIcons.CircleCheck
        }

    Surface(
        modifier = modifier.fillMaxWidth(),
        shape = RoundedCornerShape(OrbitRadius.control),
        color = if (solidSurface) v2Colors.surfaceSolid else accentColor.copy(alpha = BANNER_FILL_ALPHA),
        border =
            BorderStroke(
                width = HairlineWidth,
                color = if (solidSurface) accentColor else accentColor.copy(alpha = BANNER_BORDER_ALPHA),
            ),
    ) {
        Row(
            modifier =
                Modifier.padding(
                    horizontal = BannerHorizontalPadding,
                    vertical = BannerVerticalPadding,
                ),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(BannerSpacing),
        ) {
            Icon(
                imageVector = icon,
                contentDescription = null,
                tint = accentColor,
                modifier = Modifier.size(BannerIconSize),
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.ink,
                modifier = Modifier.weight(1f),
            )
            action?.invoke()
        }
    }
}

@Composable
private fun OrbitButtonContent(
    text: String,
    isLoading: Boolean,
    leadingIcon: ImageVector?,
    spinnerColor: Color,
) {
    if (isLoading) {
        CircularProgressIndicator(
            modifier = Modifier.size(SpinnerSize),
            strokeWidth = SpinnerStrokeWidth,
            color = spinnerColor,
        )
        Spacer(modifier = Modifier.width(OrbitSpacing.sm))
    } else if (leadingIcon != null) {
        Icon(
            imageVector = leadingIcon,
            contentDescription = null,
            modifier = Modifier.size(ButtonIconSize),
        )
        Spacer(modifier = Modifier.width(OrbitSpacing.sm))
    }
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        maxLines = BUTTON_LABEL_MAX_LINES,
        overflow = TextOverflow.Ellipsis,
        textAlign = TextAlign.Center,
    )
}
