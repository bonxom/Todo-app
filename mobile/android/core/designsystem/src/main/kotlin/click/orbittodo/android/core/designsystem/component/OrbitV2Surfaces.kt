package click.orbittodo.android.core.designsystem.component

import android.app.ActivityManager
import android.app.UiModeManager
import android.content.Context
import android.os.Build
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.drawOutline
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.theme.OrbitElevation
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.designsystem.theme.OrbitV2Colors

private const val DEFAULT_CONTRAST = 0f
private const val HIGH_CONTRAST_THRESHOLD = 0.5f
private const val ZERO_PX = 0f
private const val HALF = 0.5f
private const val GRID_STROKE_WIDTH_PX = 1f
private const val GLOW_TOP_RIGHT_X_FRACTION = 0.83f
private const val GLOW_TOP_RIGHT_Y_FRACTION = 0.04f
private const val GLOW_TOP_RIGHT_RADIUS_FRACTION = 0.58f
private const val GLOW_BOTTOM_LEFT_X_FRACTION = 0.12f
private const val GLOW_BOTTOM_LEFT_Y_FRACTION = 0.65f
private const val GLOW_BOTTOM_LEFT_RADIUS_FRACTION = 0.60f

private val BackdropGridSpacing = 28.dp
private val HairlineWidth = 1.dp

val LocalOrbitSolidSurface = staticCompositionLocalOf { false }

internal fun resolveSolidSurfaceFallback(
    highContrast: Boolean,
    lowRamDevice: Boolean,
): Boolean = highContrast || lowRamDevice

internal fun orbitGlassFill(
    solidFallback: Boolean,
    colors: OrbitV2Colors,
): Color = if (solidFallback) colors.surfaceSolid else colors.glassFill

internal fun orbitShellFill(
    solidFallback: Boolean,
    colors: OrbitV2Colors,
): Color = if (solidFallback) colors.surfaceSolid else colors.shellFill

internal fun shouldDrawBackdropDecorations(solidFallback: Boolean): Boolean = !solidFallback

private fun orbitSurfaceBorder(
    solidFallback: Boolean,
    colors: OrbitV2Colors,
): Color = if (solidFallback) colors.border else colors.glassBorder

private fun isHighContrastEnabled(context: Context): Boolean =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        val uiModeManager = context.getSystemService(UiModeManager::class.java)
        (uiModeManager?.contrast ?: DEFAULT_CONTRAST) >= HIGH_CONTRAST_THRESHOLD
    } else {
        false
    }

private fun isLowRamDevice(context: Context): Boolean =
    context.getSystemService(ActivityManager::class.java)?.isLowRamDevice == true

@Composable
fun rememberOrbitSolidSurfaceFallback(): Boolean {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    return remember(context, configuration) {
        resolveSolidSurfaceFallback(
            highContrast = isHighContrastEnabled(context),
            lowRamDevice = isLowRamDevice(context),
        )
    }
}

@Composable
fun OrbitV2Backdrop(
    modifier: Modifier = Modifier,
    content: @Composable BoxScope.() -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidFallback = LocalOrbitSolidSurface.current
    val drawDecorations = shouldDrawBackdropDecorations(solidFallback)

    Box(
        modifier =
            modifier
                .fillMaxSize()
                .drawWithCache {
                    val canvasColor = v2Colors.canvas
                    val gridColor = v2Colors.grid
                    val maxDimension = maxOf(size.width, size.height)
                    val canDrawDecorations = drawDecorations && maxDimension > ZERO_PX
                    val gridStepPx = BackdropGridSpacing.toPx()
                    val topRightGlow =
                        if (canDrawDecorations) {
                            Brush.radialGradient(
                                colors = listOf(v2Colors.glow1, Color.Transparent),
                                center =
                                    Offset(
                                        x = size.width * GLOW_TOP_RIGHT_X_FRACTION,
                                        y = size.height * GLOW_TOP_RIGHT_Y_FRACTION,
                                    ),
                                radius = maxDimension * GLOW_TOP_RIGHT_RADIUS_FRACTION,
                            )
                        } else {
                            null
                        }
                    val bottomLeftGlow =
                        if (canDrawDecorations) {
                            Brush.radialGradient(
                                colors = listOf(v2Colors.glow2, Color.Transparent),
                                center =
                                    Offset(
                                        x = size.width * GLOW_BOTTOM_LEFT_X_FRACTION,
                                        y = size.height * GLOW_BOTTOM_LEFT_Y_FRACTION,
                                    ),
                                radius = maxDimension * GLOW_BOTTOM_LEFT_RADIUS_FRACTION,
                            )
                        } else {
                            null
                        }

                    onDrawBehind {
                        drawRect(color = canvasColor)
                        if (topRightGlow != null) {
                            drawRect(brush = topRightGlow)
                        }
                        if (bottomLeftGlow != null) {
                            drawRect(brush = bottomLeftGlow)
                        }
                        if (canDrawDecorations && gridStepPx > ZERO_PX) {
                            var x = gridStepPx
                            while (x < size.width) {
                                drawLine(
                                    color = gridColor,
                                    start = Offset(x = x, y = ZERO_PX),
                                    end = Offset(x = x, y = size.height),
                                    strokeWidth = GRID_STROKE_WIDTH_PX,
                                )
                                x += gridStepPx
                            }
                            var y = gridStepPx
                            while (y < size.height) {
                                drawLine(
                                    color = gridColor,
                                    start = Offset(x = ZERO_PX, y = y),
                                    end = Offset(x = size.width, y = y),
                                    strokeWidth = GRID_STROKE_WIDTH_PX,
                                )
                                y += gridStepPx
                            }
                        }
                    }
                },
        content = content,
    )
}

@Composable
fun OrbitGlassPanel(
    modifier: Modifier = Modifier,
    padding: Dp = OrbitSpacing.lg,
    content: @Composable ColumnScope.() -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidFallback = LocalOrbitSolidSurface.current
    val shape = RoundedCornerShape(OrbitRadius.card)

    Surface(
        modifier = modifier.glassEdge(shape, v2Colors.border, solidFallback),
        shape = shape,
        color = orbitGlassFill(solidFallback = solidFallback, colors = v2Colors),
        contentColor = v2Colors.ink,
        tonalElevation = OrbitElevation.none,
        border = BorderStroke(width = HairlineWidth, color = orbitSurfaceBorder(solidFallback, v2Colors)),
    ) {
        Column(
            modifier =
                Modifier
                    .topEdgeHighlight(enabled = !solidFallback, color = v2Colors.glassBorder)
                    .padding(padding),
            content = content,
        )
    }
}

@Composable
fun OrbitShellSurface(
    modifier: Modifier = Modifier,
    shape: Shape = RoundedCornerShape(OrbitRadius.card),
    content: @Composable () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidFallback = LocalOrbitSolidSurface.current

    Surface(
        modifier = modifier.glassEdge(shape, v2Colors.border, solidFallback),
        shape = shape,
        color = orbitShellFill(solidFallback = solidFallback, colors = v2Colors),
        contentColor = v2Colors.ink,
        tonalElevation = OrbitElevation.none,
        border = BorderStroke(width = HairlineWidth, color = orbitSurfaceBorder(solidFallback, v2Colors)),
    ) {
        Box(
            modifier = Modifier.topEdgeHighlight(enabled = !solidFallback, color = v2Colors.glassBorder),
        ) {
            content()
        }
    }
}

@Composable
fun OrbitHairlineDivider(modifier: Modifier = Modifier) {
    HorizontalDivider(
        modifier = modifier,
        thickness = HairlineWidth,
        color = OrbitTheme.v2Colors.border,
    )
}

private fun Modifier.topEdgeHighlight(
    enabled: Boolean,
    color: Color,
): Modifier =
    if (!enabled) {
        this
    } else {
        drawWithCache {
            val strokeWidthPx = HairlineWidth.toPx()
            val highlightY = strokeWidthPx * HALF
            val brush =
                Brush.horizontalGradient(
                    colors = listOf(Color.Transparent, color, Color.Transparent),
                )
            onDrawWithContent {
                drawContent()
                if (size.width > ZERO_PX) {
                    drawLine(
                        brush = brush,
                        start = Offset(x = ZERO_PX, y = highlightY),
                        end = Offset(x = size.width, y = highlightY),
                        strokeWidth = strokeWidthPx,
                    )
                }
            }
        }
    }

// Platform elevation casts a dark inner rectangle through translucent panels on some GPUs.
private fun Modifier.glassEdge(
    shape: Shape,
    color: Color,
    solid: Boolean,
): Modifier {
    if (solid) return this
    return drawWithCache {
        val outline = shape.createOutline(size, layoutDirection, this)
        val rim = Stroke(width = OrbitElevation.sm.toPx())
        val halo = Stroke(width = OrbitElevation.md.toPx())
        val edge = color.copy(alpha = color.alpha * HALF)
        val outer = edge.copy(alpha = edge.alpha * HALF)
        onDrawBehind {
            drawOutline(outline, outer, style = halo)
            drawOutline(outline, edge, style = rim)
        }
    }
}
