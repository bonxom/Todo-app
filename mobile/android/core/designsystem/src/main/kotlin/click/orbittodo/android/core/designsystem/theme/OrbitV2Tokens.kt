package click.orbittodo.android.core.designsystem.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Shapes
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

object OrbitRadius {
    val card: Dp = 24.dp
    val control: Dp = 12.dp
    val pill: Dp = 999.dp
}

object OrbitSpacing {
    val xs: Dp = 4.dp
    val sm: Dp = 8.dp
    val md: Dp = 12.dp
    val lg: Dp = 16.dp
    val xl: Dp = 24.dp
}

object OrbitElevation {
    val none: Dp = 0.dp
    val sm: Dp = 2.dp
    val md: Dp = 6.dp
    val lg: Dp = 12.dp
}

val OrbitShapes =
    Shapes(
        extraSmall = RoundedCornerShape(OrbitSpacing.sm),
        small = RoundedCornerShape(OrbitRadius.control),
        medium = RoundedCornerShape(OrbitRadius.control),
        large = RoundedCornerShape(OrbitRadius.card),
        extraLarge = RoundedCornerShape(OrbitRadius.card),
    )
