package click.orbittodo.android.core.designsystem

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import click.orbittodo.android.core.designsystem.theme.OrbitDarkColorScheme
import click.orbittodo.android.core.designsystem.theme.OrbitDarkSemanticColors
import click.orbittodo.android.core.designsystem.theme.OrbitDarkV2Colors
import click.orbittodo.android.core.designsystem.theme.OrbitLightColorScheme
import click.orbittodo.android.core.designsystem.theme.OrbitLightSemanticColors
import click.orbittodo.android.core.designsystem.theme.OrbitLightV2Colors
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitTypography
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

    @Test
    fun lightV2ColorsMatchOrbitV2MintSpec() {
        assertEquals(Color(0xFFE7EFEF), OrbitLightV2Colors.canvas)
        assertEquals(Color(0xFF213D43), OrbitLightV2Colors.ink)
        assertEquals(Color(0xFF526C72), OrbitLightV2Colors.muted)
        assertEquals(Color(0xFF14675F), OrbitLightV2Colors.accent)
        assertEquals(Color(0xFFFFFFFF), OrbitLightV2Colors.onAccent)
        assertEquals(Color(0xFF23735C), OrbitLightV2Colors.success)
        assertEquals(OrbitLightSemanticColors.completed, OrbitLightV2Colors.success)
        assertEquals(Color(0xFF835815), OrbitLightV2Colors.warning)
        assertEquals(Color(0xFFF2F8F7), OrbitLightV2Colors.surfaceSolid)
        assertEquals(Color(0xADF8FFFD), OrbitLightV2Colors.glassFill)
        assertEquals(Color(0x78F9FFFE), OrbitLightV2Colors.shellFill)
        assertEquals(Color(0xE0FFFFFF), OrbitLightV2Colors.glassBorder)
        assertEquals(Color(0x26385D63), OrbitLightV2Colors.border)
        assertEquals(Color(0x0A3D6A71), OrbitLightV2Colors.grid)
        assertEquals(Color(0xC2FFFFFF), OrbitLightV2Colors.inputFill)
        assertEquals(Color(0x7375DECA), OrbitLightV2Colors.glow1)
        assertEquals(Color(0x6B7DC9F4), OrbitLightV2Colors.glow2)
        assertEquals(Color(0xFF087566), OrbitLightV2Colors.actionStart)
        assertEquals(Color(0xFF066D86), OrbitLightV2Colors.actionEnd)
        assertEquals(Color(0xFF14675F), OrbitLightV2Colors.progressStart)
        assertEquals(Color(0xFF2DD4BF), OrbitLightV2Colors.progressEnd)
    }

    @Test
    fun darkV2ColorsMatchOrbitV2MintSpec() {
        assertEquals(Color(0xFF0C2233), OrbitDarkV2Colors.canvas)
        assertEquals(Color(0xFFE4F3EF), OrbitDarkV2Colors.ink)
        assertEquals(Color(0xFFADC5C8), OrbitDarkV2Colors.muted)
        assertEquals(Color(0xFFA3E4CE), OrbitDarkV2Colors.accent)
        assertEquals(Color(0xFF123D35), OrbitDarkV2Colors.onAccent)
        assertEquals(Color(0xFFA3E4CE), OrbitDarkV2Colors.success)
        assertEquals(OrbitDarkSemanticColors.completed, OrbitDarkV2Colors.success)
        assertEquals(Color(0xFFEAC889), OrbitDarkV2Colors.warning)
        assertEquals(Color(0xFF1C3439), OrbitDarkV2Colors.surfaceSolid)
        assertEquals(Color(0xC2193137), OrbitDarkV2Colors.glassFill)
        assertEquals(Color(0x8F224146), OrbitDarkV2Colors.shellFill)
        assertEquals(Color(0x40CDF5ED), OrbitDarkV2Colors.glassBorder)
        assertEquals(Color(0x26BEE8E5), OrbitDarkV2Colors.border)
        assertEquals(Color(0x08AFDED9), OrbitDarkV2Colors.grid)
        assertEquals(Color(0xE00F252A), OrbitDarkV2Colors.inputFill)
        assertEquals(Color(0x85087B83), OrbitDarkV2Colors.glow1)
        assertEquals(Color(0x7A18754D), OrbitDarkV2Colors.glow2)
        assertEquals(Color(0xFF52E3B0), OrbitDarkV2Colors.actionStart)
        assertEquals(Color(0xFF34CDE4), OrbitDarkV2Colors.actionEnd)
        assertEquals(Color(0xFF14675F), OrbitDarkV2Colors.progressStart)
        assertEquals(Color(0xFF2DD4BF), OrbitDarkV2Colors.progressEnd)
    }

    @Test
    fun radiusAndTypographyTokensMatchOrbitV2Spec() {
        assertEquals(24.dp, OrbitRadius.card)
        assertEquals(12.dp, OrbitRadius.control)
        assertEquals(999.dp, OrbitRadius.pill)

        assertEquals(FontFamily.SansSerif, OrbitTypography.titleLarge.fontFamily)
        assertEquals(20.sp, OrbitTypography.titleLarge.fontSize)
        assertEquals(26.sp, OrbitTypography.titleLarge.lineHeight)

        assertEquals(FontFamily.SansSerif, OrbitTypography.titleMedium.fontFamily)
        assertEquals(16.sp, OrbitTypography.titleMedium.fontSize)
        assertEquals(24.sp, OrbitTypography.titleMedium.lineHeight)
        assertEquals(FontWeight.SemiBold, OrbitTypography.titleMedium.fontWeight)

        assertEquals(FontFamily.SansSerif, OrbitTypography.bodyMedium.fontFamily)
        assertEquals(14.sp, OrbitTypography.bodyMedium.fontSize)
        assertEquals(20.sp, OrbitTypography.bodyMedium.lineHeight)

        assertEquals(FontFamily.SansSerif, OrbitTypography.labelMedium.fontFamily)
        assertEquals(12.sp, OrbitTypography.labelMedium.fontSize)
        assertEquals(16.sp, OrbitTypography.labelMedium.lineHeight)
    }
}
