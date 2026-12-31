package click.orbittodo.android.feature.auth.bootstrap

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitFullScreenError
import click.orbittodo.android.core.ui.state.OrbitFullScreenLoading
import click.orbittodo.android.core.ui.R as UiR

@Composable
fun OrbitBootstrapScreen(
    isChecking: Boolean,
    error: OrbitError?,
    onRetry: () -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (isChecking || error == null) {
        OrbitFullScreenLoading(
            message = stringResource(UiR.string.bootstrap_loading),
            modifier = modifier,
        )
    } else {
        OrbitFullScreenError(
            title = stringResource(UiR.string.bootstrap_error_title),
            message = error.toLocalizedMessage(),
            retryLabel = stringResource(UiR.string.action_retry),
            onRetry = onRetry,
            secondaryLabel = stringResource(UiR.string.action_sign_out),
            onSecondaryAction = onSignOut,
            modifier = modifier,
        )
    }
}
