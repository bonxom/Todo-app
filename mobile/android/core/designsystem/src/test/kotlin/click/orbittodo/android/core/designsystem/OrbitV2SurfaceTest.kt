package click.orbittodo.android.core.designsystem

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material3.Text
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitProgressBar
import click.orbittodo.android.core.designsystem.component.OrbitSegmentedControl
import click.orbittodo.android.core.designsystem.component.OrbitShellSurface
import click.orbittodo.android.core.designsystem.component.OrbitV2Backdrop
import click.orbittodo.android.core.designsystem.component.orbitGlassFill
import click.orbittodo.android.core.designsystem.component.orbitShellFill
import click.orbittodo.android.core.designsystem.component.resolveSolidSurfaceFallback
import click.orbittodo.android.core.designsystem.component.shouldDrawBackdropDecorations
import click.orbittodo.android.core.designsystem.theme.OrbitDarkV2Colors
import click.orbittodo.android.core.designsystem.theme.OrbitLightV2Colors
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.designsystem.theme.OrbitV2Colors
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class OrbitV2SurfaceTest {
    @get:Rule
    val composeRule = createComposeRule()

    @Test
    fun fillAndBackdropHelpersHonorSolidSurfaceFallback() {
        assertEquals(Color(0xADF8FFFD), orbitGlassFill(solidFallback = false, OrbitLightV2Colors))
        assertEquals(OrbitLightV2Colors.surfaceSolid, orbitGlassFill(solidFallback = true, OrbitLightV2Colors))
        assertEquals(Color(0x78F9FFFE), orbitShellFill(solidFallback = false, OrbitLightV2Colors))
        assertEquals(OrbitLightV2Colors.surfaceSolid, orbitShellFill(solidFallback = true, OrbitLightV2Colors))

        assertEquals(Color(0xC2193137), orbitGlassFill(solidFallback = false, OrbitDarkV2Colors))
        assertEquals(OrbitDarkV2Colors.surfaceSolid, orbitGlassFill(solidFallback = true, OrbitDarkV2Colors))
        assertEquals(Color(0x8F224146), orbitShellFill(solidFallback = false, OrbitDarkV2Colors))
        assertEquals(OrbitDarkV2Colors.surfaceSolid, orbitShellFill(solidFallback = true, OrbitDarkV2Colors))

        assertTrue(shouldDrawBackdropDecorations(solidFallback = false))
        assertFalse(shouldDrawBackdropDecorations(solidFallback = true))
    }

    @Test
    fun resolveSolidSurfaceFallbackTriggersOnHighContrastOrLowRam() {
        assertTrue(resolveSolidSurfaceFallback(highContrast = true, lowRamDevice = false))
        assertTrue(resolveSolidSurfaceFallback(highContrast = false, lowRamDevice = true))
        assertTrue(resolveSolidSurfaceFallback(highContrast = true, lowRamDevice = true))
        assertFalse(resolveSolidSurfaceFallback(highContrast = false, lowRamDevice = false))
    }

    @Test
    fun orbitThemeExposesLightAndDarkV2Colors() {
        var lightObserved: OrbitV2Colors? = null
        var darkObserved: OrbitV2Colors? = null

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                lightObserved = OrbitTheme.v2Colors
            }
            OrbitTheme(darkTheme = true) {
                darkObserved = OrbitTheme.v2Colors
            }
        }

        assertEquals(OrbitLightV2Colors, lightObserved)
        assertEquals(OrbitDarkV2Colors, darkObserved)
    }

    @Test
    fun backdropGlassPanelAndPrimaryButtonRenderUnderGlassAndSolidFallback() {
        var solidFallback by mutableStateOf(false)
        var clickCount = 0

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(LocalOrbitSolidSurface provides solidFallback) {
                    OrbitV2Backdrop {
                        OrbitGlassPanel {
                            OrbitPrimaryButton(
                                text = "Create task",
                                onClick = { clickCount++ },
                            )
                        }
                    }
                }
            }
        }

        composeRule
            .onNodeWithText("Create task")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(1, clickCount)

        composeRule.runOnIdle { solidFallback = true }
        composeRule
            .onNodeWithText("Create task")
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(2, clickCount)
    }

    @Test
    fun shellSurfaceAndIconButtonMeet48dpTargetsAndExposeBrandMark() {
        var clicked = false

        assertEquals(24.dp, OrbitIcons.BrandMark.defaultWidth)
        assertEquals(24.dp, OrbitIcons.BrandMark.defaultHeight)

        composeRule.setContent {
            OrbitTheme(darkTheme = true) {
                CompositionLocalProvider(LocalOrbitSolidSurface provides true) {
                    OrbitShellSurface {
                        Column {
                            Text("Orbit shell")
                            OrbitIconButton(
                                icon = Icons.Outlined.Add,
                                contentDescription = "Add item",
                                onClick = { clicked = true },
                            )
                        }
                    }
                }
            }
        }

        composeRule.onNodeWithText("Orbit shell").assertIsDisplayed()
        composeRule
            .onNodeWithContentDescription("Add item")
            .assertIsDisplayed()
            .assertWidthIsAtLeast(48.dp)
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(clicked)
    }

    @Test
    fun segmentedControlAndProgressBarExposeAccessibleSemanticsAtEnlargedFontScale() {
        var selectedMode = "Week"

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    var current by remember { mutableStateOf("Week") }
                    Column(modifier = Modifier.width(320.dp)) {
                        OrbitSegmentedControl(
                            options = listOf("Week", "Month", "Timeline"),
                            selected = current,
                            onSelected = {
                                current = it
                                selectedMode = it
                            },
                            label = { it },
                        )
                        OrbitProgressBar(
                            progress = 0.6f,
                            contentDescription = "60% completed",
                        )
                    }
                }
            }
        }

        composeRule
            .onNodeWithText("Week")
            .assertIsDisplayed()
            .assertIsSelected()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab))
            .assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithText("Timeline")
            .assertIsDisplayed()
            .assertIsNotSelected()
            .assertHeightIsAtLeast(48.dp)
            .performClick()

        assertEquals("Timeline", selectedMode)
        composeRule.onNodeWithText("Timeline").assertIsSelected()
        composeRule.onNodeWithContentDescription("60% completed").assertIsDisplayed()
    }
}
