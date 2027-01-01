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
private val MintLightGlassFill = Color(0xADF8FFFD)
private val MintLightShellFill = Color(0x78F9FFFE)
private val MintLightGlassBorder = Color(0xE0FFFFFF)
private val MintLightGrid = Color(0x0A3D6A71)
private val MintLightInputFill = Color(0xC2FFFFFF)
private val MintLightGlow1 = Color(0x7375DECA)
private val MintLightGlow2 = Color(0x6B7DC9F4)
private val MintLightActionStart = Color(0xFF087566)
private val MintLightActionEnd = Color(0xFF066D86)
private val MintLightProgressStart = Color(0xFF14675F)
private val MintLightProgressEnd = Color(0xFF2DD4BF)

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
private val MintDarkGlassFill = Color(0xC2193137)
private val MintDarkShellFill = Color(0x8F224146)
private val MintDarkGlassBorder = Color(0x40CDF5ED)
private val MintDarkGrid = Color(0x08AFDED9)
private val MintDarkInputFill = Color(0xE00F252A)
private val MintDarkGlow1 = Color(0x85087B83)
private val MintDarkGlow2 = Color(0x7A18754D)
private val MintDarkActionStart = Color(0xFF52E3B0)
private val MintDarkActionEnd = Color(0xFF34CDE4)
private val MintDarkProgressStart = Color(0xFF14675F)
private val MintDarkProgressEnd = Color(0xFF2DD4BF)

@Immutable
data class OrbitV2Colors(
    val canvas: Color,
    val ink: Color,
    val muted: Color,
    val accent: Color,
    val onAccent: Color,
    val success: Color,
    val warning: Color,
    val surfaceSolid: Color,
    val glassFill: Color,
    val shellFill: Color,
    val glassBorder: Color,
    val border: Color,
    val grid: Color,
    val inputFill: Color,
    val glow1: Color,
    val glow2: Color,
    val actionStart: Color,
    val actionEnd: Color,
    val progressStart: Color,
    val progressEnd: Color,
)

val OrbitLightV2Colors =
    OrbitV2Colors(
        canvas = MintLightCanvas,
        ink = MintLightInk,
        muted = MintLightMuted,
        accent = MintLightAccent,
        onAccent = MintLightOnAccent,
        success = MintLightCompleted,
        warning = MintLightGivenUp,
        surfaceSolid = MintLightSurfaceSolid,
        glassFill = MintLightGlassFill,
        shellFill = MintLightShellFill,
        glassBorder = MintLightGlassBorder,
        border = MintLightBorderSubtle,
        grid = MintLightGrid,
        inputFill = MintLightInputFill,
        glow1 = MintLightGlow1,
        glow2 = MintLightGlow2,
        actionStart = MintLightActionStart,
        actionEnd = MintLightActionEnd,
        progressStart = MintLightProgressStart,
        progressEnd = MintLightProgressEnd,
    )

val OrbitDarkV2Colors =
    OrbitV2Colors(
        canvas = MintDarkCanvas,
        ink = MintDarkInk,
        muted = MintDarkMuted,
        accent = MintDarkAccent,
        onAccent = MintDarkOnAccent,
        success = MintDarkCompleted,
        warning = MintDarkGivenUp,
        surfaceSolid = MintDarkSurfaceSolid,
        glassFill = MintDarkGlassFill,
        shellFill = MintDarkShellFill,
        glassBorder = MintDarkGlassBorder,
        border = MintDarkBorderSubtle,
        grid = MintDarkGrid,
        inputFill = MintDarkInputFill,
        glow1 = MintDarkGlow1,
        glow2 = MintDarkGlow2,
        actionStart = MintDarkActionStart,
        actionEnd = MintDarkActionEnd,
        progressStart = MintDarkProgressStart,
        progressEnd = MintDarkProgressEnd,
    )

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
