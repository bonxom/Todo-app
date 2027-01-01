package click.orbittodo.android.core.designsystem.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.runtime.staticCompositionLocalOf
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.rememberOrbitSolidSurfaceFallback

val LocalOrbitSemanticColors = staticCompositionLocalOf { OrbitLightSemanticColors }
val LocalOrbitV2Colors = staticCompositionLocalOf { OrbitLightV2Colors }

@Composable
fun OrbitTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    solidSurfaceFallback: Boolean = rememberOrbitSolidSurfaceFallback(),
    content: @Composable () -> Unit,
) {
    val colorScheme = if (darkTheme) OrbitDarkColorScheme else OrbitLightColorScheme
    val semanticColors = if (darkTheme) OrbitDarkSemanticColors else OrbitLightSemanticColors
    val v2Colors = if (darkTheme) OrbitDarkV2Colors else OrbitLightV2Colors

    CompositionLocalProvider(
        LocalOrbitSemanticColors provides semanticColors,
        LocalOrbitV2Colors provides v2Colors,
        LocalOrbitSolidSurface provides solidSurfaceFallback,
    ) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = OrbitTypography,
            shapes = OrbitShapes,
            content = content,
        )
    }
}

object OrbitTheme {
    val semanticColors: OrbitSemanticColors
        @Composable
        @ReadOnlyComposable
        get() = LocalOrbitSemanticColors.current

    val v2Colors: OrbitV2Colors
        @Composable
        @ReadOnlyComposable
        get() = LocalOrbitV2Colors.current

    val solidSurface: Boolean
        @Composable
        @ReadOnlyComposable
        get() = LocalOrbitSolidSurface.current

    val radius: OrbitRadius
        get() = OrbitRadius

    val spacing: OrbitSpacing
        get() = OrbitSpacing

    val elevation: OrbitElevation
        get() = OrbitElevation
}
