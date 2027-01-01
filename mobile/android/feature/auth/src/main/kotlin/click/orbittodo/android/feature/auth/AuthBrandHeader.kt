package click.orbittodo.android.feature.auth

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.ui.R as UiR

private val BrandBadgeSize = 48.dp
private val BrandMarkSize = 28.dp
private val HairlineWidth = 1.dp
private const val BADGE_FILL_ALPHA = 0.14f
private const val BADGE_BORDER_ALPHA = 0.35f

@Composable
internal fun AuthBrandHeader(
    title: String,
    subtitle: String,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val badgeFill =
        if (solidSurface) {
            MaterialTheme.colorScheme.primaryContainer
        } else {
            v2Colors.accent.copy(alpha = BADGE_FILL_ALPHA)
        }
    val badgeBorder =
        if (solidSurface) {
            v2Colors.border
        } else {
            v2Colors.accent.copy(alpha = BADGE_BORDER_ALPHA)
        }
    val markTint =
        if (solidSurface) {
            MaterialTheme.colorScheme.onPrimaryContainer
        } else {
            v2Colors.accent
        }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            Surface(
                modifier = Modifier.size(BrandBadgeSize),
                shape = RoundedCornerShape(OrbitRadius.control),
                color = badgeFill,
                border = BorderStroke(width = HairlineWidth, color = badgeBorder),
            ) {
                Box(contentAlignment = Alignment.Center) {
                    Icon(
                        imageVector = OrbitIcons.BrandMark,
                        contentDescription = null,
                        tint = markTint,
                        modifier = Modifier.size(BrandMarkSize),
                    )
                }
            }

            Text(
                text = stringResource(UiR.string.app_name),
                style = MaterialTheme.typography.titleLarge,
                color = v2Colors.ink,
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs)) {
            Text(
                text = title,
                style = MaterialTheme.typography.headlineMedium,
                color = v2Colors.ink,
                modifier = Modifier.semantics { heading() },
            )
            Text(
                text = subtitle,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
            )
        }
    }
}
