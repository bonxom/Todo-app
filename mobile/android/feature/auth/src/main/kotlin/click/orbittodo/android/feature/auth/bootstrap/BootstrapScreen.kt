package click.orbittodo.android.feature.auth.bootstrap

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitFullScreenError
import click.orbittodo.android.core.ui.state.OrbitFullScreenLoading
import click.orbittodo.android.core.ui.R as UiR

private val MaxBootstrapContentWidth = 440.dp

@Composable
fun OrbitBootstrapScreen(
    isChecking: Boolean,
    error: OrbitError?,
    onRetry: () -> Unit,
    onSignOut: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val contentModifier = Modifier.widthIn(max = MaxBootstrapContentWidth)
    Box(
        modifier =
            modifier
                .fillMaxSize()
                .systemBarsPadding(),
        contentAlignment = Alignment.Center,
    ) {
        if (isChecking || error == null) {
            OrbitFullScreenLoading(
                message = stringResource(UiR.string.bootstrap_loading),
                modifier = contentModifier,
            )
        } else {
            OrbitFullScreenError(
                title = stringResource(UiR.string.bootstrap_error_title),
                message = error.toLocalizedMessage(),
                retryLabel = stringResource(UiR.string.action_retry),
                onRetry = onRetry,
                secondaryLabel = stringResource(UiR.string.action_sign_out),
                onSecondaryAction = onSignOut,
                modifier = contentModifier,
            )
        }
    }
}
