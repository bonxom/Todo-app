package click.orbittodo.android.core.designsystem.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf

val LocalOrbitSemanticColors = staticCompositionLocalOf { OrbitLightSemanticColors }

@Composable
fun OrbitTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    val colorScheme = if (darkTheme) OrbitDarkColorScheme else OrbitLightColorScheme
    val semanticColors = if (darkTheme) OrbitDarkSemanticColors else OrbitLightSemanticColors

    CompositionLocalProvider(LocalOrbitSemanticColors provides semanticColors) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = OrbitTypography,
            content = content,
        )
    }
}

object OrbitTheme {
    val semanticColors: OrbitSemanticColors
        @Composable
        @ReadOnlyComposable
        get() = LocalOrbitSemanticColors.current
}
