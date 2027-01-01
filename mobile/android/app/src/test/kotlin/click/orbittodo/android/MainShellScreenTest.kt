package click.orbittodo.android

import android.content.Context
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasScrollAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.navigation.compose.composable
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.testing.sampleUser
import click.orbittodo.android.feature.tasks.navigation.TasksRoute
import click.orbittodo.android.navigation.MainShellScreen
import click.orbittodo.android.navigation.OrbitWorkspaceGraphs
import click.orbittodo.android.navigation.shouldShowTabBar
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import click.orbittodo.android.core.ui.R as UiR

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w360dp-h640dp-xhdpi")
class MainShellScreenTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    private val tabLabelRes =
        listOf(
            UiR.string.nav_tasks,
            UiR.string.nav_calendar,
            UiR.string.nav_ai_chat,
            UiR.string.nav_stats,
            UiR.string.nav_settings,
        )

    private fun tabLabels(): List<String> = tabLabelRes.map(context::getString)

    @Test
    fun shouldShowTabBarHidesOnlyWhenNotRootOrImeVisible() {
        assertTrue(shouldShowTabBar(isTabVisible = true, isImeVisible = false))
        assertFalse(shouldShowTabBar(isTabVisible = false, isImeVisible = false))
        assertFalse(shouldShowTabBar(isTabVisible = true, isImeVisible = true))
        assertFalse(shouldShowTabBar(isTabVisible = false, isImeVisible = true))
    }

    @Test
    fun rootShellRendersFiveSelectableTabTargetsAtLeast48Dp() {
        setShell()

        val tasksLabel = context.getString(UiR.string.nav_tasks)
        val calendarLabel = context.getString(UiR.string.nav_calendar)
        tabLabels().forEach { label ->
            composeRule
                .onNode(hasText(label) and hasClickAction())
                .assertIsDisplayed()
                .assertHeightIsAtLeast(48.dp)
                .assertWidthIsAtLeast(48.dp)
        }
        composeRule.onNode(hasText(tasksLabel) and hasClickAction()).assertIsSelected()
        composeRule.onNode(hasText(calendarLabel) and hasClickAction()).assertIsNotSelected()

        composeRule.onNode(hasText(calendarLabel) and hasClickAction()).performClick()
        composeRule.onNodeWithTag("workspace-calendar").assertIsDisplayed()
        composeRule.onNode(hasText(calendarLabel) and hasClickAction()).assertIsSelected()
        composeRule.onNode(hasText(tasksLabel) and hasClickAction()).assertIsNotSelected()
    }

    @Test
    fun switchingTabsPreservesSettingsDestinationState() {
        setShell(
            settingsContent = { _, _ ->
                var count by rememberSaveable { mutableStateOf(0) }
                Column {
                    Button(onClick = { count += 1 }) {
                        Text(text = "Increment")
                    }
                    Text(text = "Count: $count")
                }
            },
        )

        val settingsLabel = context.getString(UiR.string.nav_settings)
        val tasksLabel = context.getString(UiR.string.nav_tasks)
        composeRule.onNode(hasText(settingsLabel) and hasClickAction()).performClick()
        composeRule.onNodeWithText("Increment").performClick()
        composeRule.onNodeWithText("Count: 1").assertIsDisplayed()

        composeRule.onNode(hasText(tasksLabel) and hasClickAction()).performClick()
        composeRule.onNodeWithTag("workspace-tasks").assertIsDisplayed()

        composeRule.onNode(hasText(settingsLabel) and hasClickAction()).performClick()
        composeRule.onNodeWithText("Count: 1").assertIsDisplayed()
    }

    @Test
    fun parentSubRoutesHideTabBarAndRestoreOnBack() {
        setShell()

        composeRule.onNodeWithTag("workspace-manage").performClick()
        composeRule.onNodeWithTag("workspace-manage-categories").performClick()
        composeRule.onNodeWithTag("workspace-categories").assertIsDisplayed()
        tabLabels().forEach { label ->
            composeRule.onNode(hasText(label) and hasClickAction()).assertDoesNotExist()
        }

        composeRule.onNodeWithTag("workspace-categories-back").performClick()
        composeRule.onNodeWithTag("workspace-tasks").assertIsDisplayed()
        composeRule
            .onNode(hasText(context.getString(UiR.string.nav_tasks)) and hasClickAction())
            .assertIsDisplayed()
    }

    @Test
    fun taskDetailSubRouteHidesTabBarAndRestoresOnBack() {
        setShell()

        composeRule.onNodeWithTag("workspace-task-$TEST_TASK_ID").performClick()
        composeRule.onNodeWithTag("workspace-task-detail").assertIsDisplayed()
        tabLabels().forEach { label ->
            composeRule.onNode(hasText(label) and hasClickAction()).assertDoesNotExist()
        }

        composeRule.onNodeWithTag("workspace-detail-back").performClick()
        composeRule.onNodeWithTag("workspace-tasks").assertIsDisplayed()
        composeRule
            .onNode(hasText(context.getString(UiR.string.nav_tasks)) and hasClickAction())
            .assertIsDisplayed()
    }

    @Test
    @Config(sdk = [34], qualifiers = "en-w320dp-h680dp")
    fun measuredBottomBarClearanceKeepsLastScrolledItemAboveFloatingBarAtLargeFont() {
        val scrollableGraphs =
            OrbitWorkspaceGraphs(
                tasks = { _, _, _, _ ->
                    composable<TasksRoute> {
                        LazyColumn(modifier = Modifier.fillMaxSize()) {
                            items(30) { index ->
                                Box(
                                    modifier =
                                        Modifier
                                            .fillMaxWidth()
                                            .height(56.dp),
                                ) {
                                    Text(text = "Scrollable task $index")
                                }
                            }
                        }
                    }
                },
                categories = { _, _, _ -> },
                projects = { _, _, _ -> },
                calendar = { _, _, _ -> },
                taskEditor = { _, _ -> },
            )
        composeRule.setContent {
            val currentDensity = LocalDensity.current
            CompositionLocalProvider(
                LocalDensity provides Density(currentDensity.density, fontScale = 1.5f),
            ) {
                OrbitTheme(darkTheme = false) {
                    MainShellScreen(
                        user = sampleUser(),
                        appVersionLabel = "1.0.0 (dev)",
                        workspaceGraphs = scrollableGraphs,
                    )
                }
            }
        }

        tabLabels().forEach { label ->
            composeRule
                .onNode(hasText(label) and hasClickAction())
                .assertIsDisplayed()
                .assertHeightIsAtLeast(48.dp)
        }

        val calendar = composeRule.onNodeWithText(context.getString(UiR.string.nav_calendar), useUnmergedTree = true)
        val tasks = composeRule.onNodeWithText(context.getString(UiR.string.nav_tasks), useUnmergedTree = true)
        assertEquals(tasks.fetchSemanticsNode().size.height, calendar.fetchSemanticsNode().size.height)

        composeRule
            .onNode(hasScrollAction())
            .performScrollToNode(hasText("Scrollable task 29"))
        val lastItemBottom =
            composeRule
                .onNodeWithText("Scrollable task 29")
                .assertIsDisplayed()
                .fetchSemanticsNode()
                .boundsInRoot.bottom
        val tabBarTop =
            composeRule
                .onNode(
                    hasText(context.getString(UiR.string.nav_tasks)) and hasClickAction(),
                ).fetchSemanticsNode()
                .boundsInRoot.top
        assertTrue(
            "Last scrolled item bottom $lastItemBottom should clear tab bar top $tabBarTop",
            lastItemBottom <= tabBarTop + 1f,
        )
    }

    private fun setShell(
        settingsContent: (
            @Composable (
                onOpenAdminConsole: () -> Unit,
                onBottomBarVisibilityChange: (Boolean) -> Unit,
            ) -> Unit
        )? = { _, _ -> Text(text = "Settings Slot Content") },
    ) {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                MainShellScreen(
                    user = sampleUser(),
                    appVersionLabel = "1.0.0 (dev)",
                    workspaceGraphs = testWorkspaceGraphs(),
                    settingsContent = settingsContent,
                )
            }
        }
    }
}
