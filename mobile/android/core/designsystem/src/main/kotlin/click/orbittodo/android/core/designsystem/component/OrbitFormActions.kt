package click.orbittodo.android.core.designsystem.component

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme

@Composable
fun OrbitStickyActionBar(
    modifier: Modifier = Modifier,
    content: @Composable RowScope.() -> Unit,
) {
    val bottomInsets = WindowInsets.navigationBars.union(WindowInsets.ime)
    OrbitShellSurface(
        modifier =
            modifier
                .fillMaxWidth()
                .windowInsetsPadding(bottomInsets),
        shape =
            RoundedCornerShape(
                topStart = OrbitRadius.card,
                topEnd = OrbitRadius.card,
            ),
    ) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(
                        horizontal = OrbitSpacing.lg,
                        vertical = OrbitSpacing.md,
                    ),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
            verticalAlignment = Alignment.CenterVertically,
            content = content,
        )
    }
}

@Composable
fun OrbitStickyFormActions(
    primaryLabel: String,
    onPrimaryClick: () -> Unit,
    modifier: Modifier = Modifier,
    primaryEnabled: Boolean = true,
    primaryLoading: Boolean = false,
    primaryModifier: Modifier = Modifier,
    secondaryLabel: String? = null,
    onSecondaryClick: (() -> Unit)? = null,
    secondaryEnabled: Boolean = true,
    secondaryModifier: Modifier = Modifier,
) {
    OrbitStickyActionBar(modifier = modifier) {
        if (!secondaryLabel.isNullOrBlank() && onSecondaryClick != null) {
            OrbitSecondaryButton(
                text = secondaryLabel,
                onClick = onSecondaryClick,
                enabled = secondaryEnabled,
                modifier = secondaryModifier.weight(1f),
            )
        }
        OrbitPrimaryButton(
            text = primaryLabel,
            onClick = onPrimaryClick,
            enabled = primaryEnabled,
            isLoading = primaryLoading,
            modifier = primaryModifier.weight(1f),
        )
    }
}

@Composable
fun OrbitAlertDialog(
    onDismissRequest: () -> Unit,
    title: String,
    message: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    modifier: Modifier = Modifier,
    dismissLabel: String? = null,
    onDismiss: (() -> Unit)? = null,
    destructive: Boolean = false,
    confirmEnabled: Boolean = true,
    confirmLoading: Boolean = false,
    confirmModifier: Modifier = Modifier,
    dismissModifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    AlertDialog(
        onDismissRequest = onDismissRequest,
        modifier = modifier,
        shape = RoundedCornerShape(OrbitRadius.card),
        containerColor = v2Colors.surfaceSolid,
        titleContentColor = v2Colors.ink,
        textContentColor = v2Colors.muted,
        title = {
            Text(
                text = title,
                style = MaterialTheme.typography.titleLarge,
                color = v2Colors.ink,
            )
        },
        text = {
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
            )
        },
        confirmButton = {
            if (destructive) {
                OrbitDangerButton(
                    text = confirmLabel,
                    onClick = onConfirm,
                    enabled = confirmEnabled,
                    isLoading = confirmLoading,
                    modifier = confirmModifier,
                )
            } else {
                OrbitPrimaryButton(
                    text = confirmLabel,
                    onClick = onConfirm,
                    enabled = confirmEnabled,
                    isLoading = confirmLoading,
                    modifier = confirmModifier,
                )
            }
        },
        dismissButton =
            if (!dismissLabel.isNullOrBlank()) {
                {
                    OrbitSecondaryButton(
                        text = dismissLabel,
                        onClick = onDismiss ?: onDismissRequest,
                        modifier = dismissModifier,
                    )
                }
            } else {
                null
            },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OrbitBottomSheet(
    onDismissRequest: () -> Unit,
    modifier: Modifier = Modifier,
    title: String? = null,
    sheetState: SheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    content: @Composable ColumnScope.() -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    ModalBottomSheet(
        onDismissRequest = onDismissRequest,
        sheetState = sheetState,
        modifier = modifier,
        shape =
            RoundedCornerShape(
                topStart = OrbitRadius.card,
                topEnd = OrbitRadius.card,
            ),
        containerColor = v2Colors.surfaceSolid,
        contentColor = v2Colors.ink,
        dragHandle = {
            BottomSheetDefaults.DragHandle(color = v2Colors.border)
        },
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = OrbitSpacing.lg)
                    .padding(bottom = OrbitSpacing.lg),
        ) {
            if (!title.isNullOrBlank()) {
                Text(
                    text = title,
                    style = MaterialTheme.typography.titleLarge,
                    color = v2Colors.ink,
                    modifier = Modifier.padding(bottom = OrbitSpacing.md),
                )
            }
            content()
        }
    }
}
