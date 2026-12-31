package click.orbittodo.android.core.designsystem

import androidx.compose.ui.graphics.Color
import click.orbittodo.android.core.designsystem.theme.OrbitDarkColorScheme
import click.orbittodo.android.core.designsystem.theme.OrbitDarkSemanticColors
import click.orbittodo.android.core.designsystem.theme.OrbitLightColorScheme
import click.orbittodo.android.core.designsystem.theme.OrbitLightSemanticColors
import org.junit.Assert.assertEquals
import org.junit.Test

class OrbitThemeTest {
    @Test
    fun lightColorSchemeMatchesOrbitV2MintSpec() {
        assertEquals(Color(0xFFE7EFEF), OrbitLightColorScheme.background)
        assertEquals(Color(0xFFF2F8F7), OrbitLightColorScheme.surface)
        assertEquals(Color(0xFF213D43), OrbitLightColorScheme.onBackground)
        assertEquals(Color(0xFF213D43), OrbitLightColorScheme.onSurface)
        assertEquals(Color(0xFF526C72), OrbitLightColorScheme.onSurfaceVariant)
        assertEquals(Color(0xFF14675F), OrbitLightColorScheme.primary)
        assertEquals(Color(0xFFFFFFFF), OrbitLightColorScheme.onPrimary)
        assertEquals(Color(0xFFB25547), OrbitLightColorScheme.error)
    }

    @Test
    fun darkColorSchemeMatchesOrbitV2MintSpec() {
        assertEquals(Color(0xFF0C2233), OrbitDarkColorScheme.background)
        assertEquals(Color(0xFF1C3439), OrbitDarkColorScheme.surface)
        assertEquals(Color(0xFFE4F3EF), OrbitDarkColorScheme.onBackground)
        assertEquals(Color(0xFFE4F3EF), OrbitDarkColorScheme.onSurface)
        assertEquals(Color(0xFFADC5C8), OrbitDarkColorScheme.onSurfaceVariant)
        assertEquals(Color(0xFFA3E4CE), OrbitDarkColorScheme.primary)
        assertEquals(Color(0xFF123D35), OrbitDarkColorScheme.onPrimary)
        assertEquals(Color(0xFFF0A99E), OrbitDarkColorScheme.error)
    }

    @Test
    fun semanticColorsMatchOrbitV2MintSpec() {
        assertEquals(Color(0xFF667085), OrbitLightSemanticColors.pending)
        assertEquals(Color(0xFF456B8C), OrbitLightSemanticColors.inProgress)
        assertEquals(Color(0xFF23735C), OrbitLightSemanticColors.completed)
        assertEquals(Color(0xFF835815), OrbitLightSemanticColors.givenUp)
        assertEquals(Color(0xFFB25547), OrbitLightSemanticColors.danger)
        assertEquals(Color(0xFFF2F8F7), OrbitLightSemanticColors.surfaceCard)
        assertEquals(Color(0x26385D63), OrbitLightSemanticColors.borderSubtle)

        assertEquals(Color(0xFFA7B8CD), OrbitDarkSemanticColors.pending)
        assertEquals(Color(0xFF80B4D4), OrbitDarkSemanticColors.inProgress)
        assertEquals(Color(0xFFA3E4CE), OrbitDarkSemanticColors.completed)
        assertEquals(Color(0xFFEAC889), OrbitDarkSemanticColors.givenUp)
        assertEquals(Color(0xFFF0A99E), OrbitDarkSemanticColors.danger)
        assertEquals(Color(0xFF1C3439), OrbitDarkSemanticColors.surfaceCard)
        assertEquals(Color(0x26BEE8E5), OrbitDarkSemanticColors.borderSubtle)
    }
}
