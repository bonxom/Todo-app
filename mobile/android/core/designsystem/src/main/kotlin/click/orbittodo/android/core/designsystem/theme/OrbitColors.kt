package click.orbittodo.android.core.designsystem.theme

import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Immutable
import androidx.compose.ui.graphics.Color

// Orbit V2 Mint Light palette tokens
private val MintLightCanvas = Color(0xFFE7EFEF)
private val MintLightSurfaceSolid = Color(0xFFF2F8F7)
private val MintLightInk = Color(0xFF213D43)
private val MintLightMuted = Color(0xFF526C72)
private val MintLightAccent = Color(0xFF14675F)
private val MintLightOnAccent = Color(0xFFFFFFFF)
private val MintLightPending = Color(0xFF667085)
private val MintLightInProgress = Color(0xFF456B8C)
private val MintLightCompleted = Color(0xFF23735C)
private val MintLightGivenUp = Color(0xFF835815)
private val MintLightDanger = Color(0xFFB25547)
private val MintLightBorderSubtle = Color(0x26385D63)

// Orbit V2 Mint Dark palette tokens
private val MintDarkCanvas = Color(0xFF0C2233)
private val MintDarkSurfaceSolid = Color(0xFF1C3439)
private val MintDarkInk = Color(0xFFE4F3EF)
private val MintDarkMuted = Color(0xFFADC5C8)
private val MintDarkAccent = Color(0xFFA3E4CE)
private val MintDarkOnAccent = Color(0xFF123D35)
private val MintDarkPending = Color(0xFFA7B8CD)
private val MintDarkInProgress = Color(0xFF80B4D4)
private val MintDarkCompleted = Color(0xFFA3E4CE)
private val MintDarkGivenUp = Color(0xFFEAC889)
private val MintDarkDanger = Color(0xFFF0A99E)
private val MintDarkBorderSubtle = Color(0x26BEE8E5)

@Immutable
data class OrbitSemanticColors(
    val pending: Color,
    val inProgress: Color,
    val completed: Color,
    val givenUp: Color,
    val danger: Color,
    val surfaceCard: Color,
    val borderSubtle: Color,
)

val OrbitLightSemanticColors =
    OrbitSemanticColors(
        pending = MintLightPending,
        inProgress = MintLightInProgress,
        completed = MintLightCompleted,
        givenUp = MintLightGivenUp,
        danger = MintLightDanger,
        surfaceCard = MintLightSurfaceSolid,
        borderSubtle = MintLightBorderSubtle,
    )

val OrbitDarkSemanticColors =
    OrbitSemanticColors(
        pending = MintDarkPending,
        inProgress = MintDarkInProgress,
        completed = MintDarkCompleted,
        givenUp = MintDarkGivenUp,
        danger = MintDarkDanger,
        surfaceCard = MintDarkSurfaceSolid,
        borderSubtle = MintDarkBorderSubtle,
    )

val OrbitLightColorScheme =
    lightColorScheme(
        primary = MintLightAccent,
        onPrimary = MintLightOnAccent,
        primaryContainer = Color(0xFFD0EAE5),
        onPrimaryContainer = Color(0xFF0E4741),
        secondary = MintLightInProgress,
        onSecondary = Color(0xFFFFFFFF),
        secondaryContainer = Color(0xFFDCE8F2),
        onSecondaryContainer = Color(0xFF1F384E),
        tertiary = MintLightGivenUp,
        onTertiary = Color(0xFFFFFFFF),
        tertiaryContainer = Color(0xFFF4E6CF),
        onTertiaryContainer = Color(0xFF472F0A),
        error = MintLightDanger,
        onError = Color(0xFFFFFFFF),
        errorContainer = Color(0xFFF6DFDC),
        onErrorContainer = Color(0xFF6F2E25),
        background = MintLightCanvas,
        onBackground = MintLightInk,
        surface = MintLightSurfaceSolid,
        onSurface = MintLightInk,
        surfaceVariant = Color(0xFFDAE6E5),
        onSurfaceVariant = MintLightMuted,
        surfaceContainerLowest = Color(0xFFFFFFFF),
        surfaceContainerLow = MintLightSurfaceSolid,
        surfaceContainer = Color(0xFFEAF2F1),
        surfaceContainerHigh = Color(0xFFE1ECEB),
        surfaceContainerHighest = Color(0xFFD7E5E4),
        outline = MintLightMuted,
        outlineVariant = MintLightBorderSubtle,
    )

val OrbitDarkColorScheme =
    darkColorScheme(
        primary = MintDarkAccent,
        onPrimary = MintDarkOnAccent,
        primaryContainer = Color(0xFF174D43),
        onPrimaryContainer = Color(0xFFCFF2E5),
        secondary = MintDarkInProgress,
        onSecondary = Color(0xFF0B2C40),
        secondaryContainer = Color(0xFF1B3F56),
        onSecondaryContainer = Color(0xFFD6EBF7),
        tertiary = MintDarkGivenUp,
        onTertiary = Color(0xFF3E2908),
        tertiaryContainer = Color(0xFF4D3A19),
        onTertiaryContainer = Color(0xFFFAE8C5),
        error = MintDarkDanger,
        onError = Color(0xFF491A13),
        errorContainer = Color(0xFF5B2720),
        onErrorContainer = Color(0xFFFCE4E0),
        background = MintDarkCanvas,
        onBackground = MintDarkInk,
        surface = MintDarkSurfaceSolid,
        onSurface = MintDarkInk,
        surfaceVariant = Color(0xFF234047),
        onSurfaceVariant = MintDarkMuted,
        surfaceContainerLowest = Color(0xFF091B29),
        surfaceContainerLow = Color(0xFF122A37),
        surfaceContainer = MintDarkSurfaceSolid,
        surfaceContainerHigh = Color(0xFF223E45),
        surfaceContainerHighest = Color(0xFF2A4A52),
        outline = MintDarkMuted,
        outlineVariant = MintDarkBorderSubtle,
    )
