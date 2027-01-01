package click.orbittodo.android.core.ui

import android.content.Context
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.component.OrbitSegmentedControl
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.DEFAULT_CATEGORY_NAME
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.state.OrbitFullScreenError
import click.orbittodo.android.core.ui.state.OrbitInlineErrorBanner
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "vi-w320dp-h640dp")
class OrbitV2AccessibilityTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun workspaceTaskRowLocalizesProtectedUncategorizedAndMeets48dpAtEnlargedFontScaleInVietnamese() {
        var triggeredAction: TaskAction? = null

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    Column(modifier = Modifier.width(320.dp)) {
                        WorkspaceTaskRow(
                            task =
                                Task(
                                    id = "t-vi",
                                    title = "Kiểm tra bản phát hành giao diện",
                                    status = TaskStatus.Pending,
                                    priority = Priority.High,
                                    dueDate = Instant.parse("2027-01-03T09:00:00Z"),
                                ),
                            onClick = {},
                            projectName = "Orbit M1.5",
                            projectColor = "#14675F",
                            categoryName = DEFAULT_CATEGORY_NAME,
                            online = true,
                            onPrimaryAction = { triggeredAction = it },
                        )
                    }
                }
            }
        }

        composeRule.onNodeWithTag("task-row-t-vi").assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.workspace_uncategorized)).assertIsDisplayed()
        composeRule.onNodeWithText(DEFAULT_CATEGORY_NAME).assertDoesNotExist()
        composeRule.onNodeWithText(context.getString(R.string.workspace_status_pending)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(R.string.workspace_priority_high)).assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(R.string.workspace_action_start))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(TaskAction.Start, triggeredAction)
    }

    @Test
    fun segmentedControlWrapsVietnameseLabelsAtEnlargedFontScaleWith48dpTargets() {
        val systemLabel = context.getString(R.string.settings_theme_system)
        val lightLabel = context.getString(R.string.settings_theme_light)
        val darkLabel = context.getString(R.string.settings_theme_dark)
        var chosen = systemLabel

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    var selected by remember { mutableStateOf(systemLabel) }
                    Column(modifier = Modifier.width(320.dp)) {
                        OrbitSegmentedControl(
                            options = listOf(systemLabel, lightLabel, darkLabel),
                            selected = selected,
                            onSelected = {
                                selected = it
                                chosen = it
                            },
                            label = { it },
                        )
                    }
                }
            }
        }

        composeRule.onNodeWithText(systemLabel).assertIsDisplayed().assertIsSelected().assertHeightIsAtLeast(48.dp)
        composeRule.onNodeWithText(lightLabel).assertIsDisplayed().assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithText(darkLabel)
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()

        assertEquals(darkLabel, chosen)
        composeRule.onNodeWithText(darkLabel).assertIsSelected()
    }

    @Test
    fun compactHeaderAndInlineErrorMeet48dpTargetsAtEnlargedFontScaleInVietnamese() {
        var backed = false
        var inlineRetried = false

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = true) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    Column(modifier = Modifier.width(320.dp)) {
                        OrbitCompactHeader(
                            title = context.getString(R.string.nav_tasks),
                            subtitle = "01/01/2027",
                            onBack = { backed = true },
                            backContentDescription = "Quay lại",
                        )
                        OrbitInlineErrorBanner(
                            message = context.getString(R.string.error_network_offline),
                            retryLabel = context.getString(R.string.action_retry),
                            onRetry = { inlineRetried = true },
                        )
                    }
                }
            }
        }

        composeRule.onNodeWithText(context.getString(R.string.nav_tasks)).assertIsDisplayed().assert(isHeading())
        composeRule
            .onNodeWithContentDescription("Quay lại")
            .assertIsDisplayed()
            .assertWidthIsAtLeast(48.dp)
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(backed)

        composeRule
            .onNodeWithText(context.getString(R.string.action_retry))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(inlineRetried)
    }

    @Test
    fun fullScreenErrorActionsMeet48dpTargetsAtEnlargedFontScaleInVietnamese() {
        var fullScreenRetried = false
        var signedOut = false

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = true) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    OrbitFullScreenError(
                        title = context.getString(R.string.bootstrap_error_title),
                        message = context.getString(R.string.error_server_generic),
                        retryLabel = context.getString(R.string.action_retry),
                        onRetry = { fullScreenRetried = true },
                        secondaryLabel = context.getString(R.string.action_sign_out),
                        onSecondaryAction = { signedOut = true },
                    )
                }
            }
        }

        composeRule
            .onNodeWithText(context.getString(R.string.action_retry))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(fullScreenRetried)

        composeRule
            .onNodeWithText(context.getString(R.string.action_sign_out))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertTrue(signedOut)
    }
}
