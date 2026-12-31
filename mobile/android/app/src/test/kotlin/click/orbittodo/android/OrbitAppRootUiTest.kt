package click.orbittodo.android

import android.content.Context
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.UserRole
import click.orbittodo.android.core.testing.sampleAdminUser
import click.orbittodo.android.core.testing.sampleUser
import click.orbittodo.android.navigation.OrbitAppRoot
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
@Config(sdk = [34])
class OrbitAppRootUiTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun checkingStateDisplaysBootstrapLoading() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitAppRoot(
                    sessionState = SessionState.Checking,
                    appVersionLabel = "1.0.0 (dev)",
                    onRetryBootstrap = {},
                    onSignOutFromBootstrap = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.bootstrap_loading))
            .assertIsDisplayed()
    }

    @Test
    fun bootstrapErrorStateDisplaysRetryAndSignOutAndInvokesCallbacks() {
        var retryClicked = false
        var signOutClicked = false

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitAppRoot(
                    sessionState = SessionState.BootstrapError(OrbitError.Network("Offline")),
                    appVersionLabel = "1.0.0 (dev)",
                    onRetryBootstrap = { retryClicked = true },
                    onSignOutFromBootstrap = { signOutClicked = true },
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.bootstrap_error_title))
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.action_retry))
            .performClick()
        assertTrue(retryClicked)

        composeRule
            .onNodeWithText(context.getString(UiR.string.action_sign_out))
            .performClick()
        assertTrue(signOutClicked)
    }

    @Test
    fun unauthenticatedSessionRevokedStateRoutesToAuthWithRevokedReason() {
        var receivedReason: UnauthenticatedReason? = null

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitAppRoot(
                    sessionState = SessionState.Unauthenticated(UnauthenticatedReason.SESSION_REVOKED),
                    appVersionLabel = "1.0.0 (dev)",
                    onRetryBootstrap = {},
                    onSignOutFromBootstrap = {},
                    authContent = { reason ->
                        receivedReason = reason
                        Text(
                            text =
                                if (reason == UnauthenticatedReason.SESSION_REVOKED) {
                                    context.getString(UiR.string.auth_banner_session_revoked)
                                } else {
                                    "Other auth state"
                                },
                        )
                    },
                )
            }
        }

        assertEquals(UnauthenticatedReason.SESSION_REVOKED, receivedReason)
        composeRule
            .onNodeWithText(context.getString(UiR.string.auth_banner_session_revoked))
            .assertIsDisplayed()
    }

    @Test
    fun authenticatedStateDisplaysFiveTabsAndSwitchesAcrossDestinations() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitAppRoot(
                    sessionState = SessionState.Authenticated(sampleUser(UserRole.USER), sessionRevision = 1L),
                    appVersionLabel = "1.0.0 (dev)",
                    onRetryBootstrap = {},
                    onSignOutFromBootstrap = {},
                    settingsContent = { _, _ ->
                        Text(text = "Settings Slot Content")
                    },
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.milestone_tasks_description))
            .assertIsDisplayed()

        composeRule
            .onNodeWithText(context.getString(UiR.string.nav_calendar))
            .performClick()
        composeRule
            .onNodeWithText(context.getString(UiR.string.milestone_calendar_description))
            .assertIsDisplayed()

        composeRule
            .onNodeWithText(context.getString(UiR.string.nav_ai_chat))
            .performClick()
        composeRule
            .onNodeWithText(context.getString(UiR.string.milestone_ai_chat_description))
            .assertIsDisplayed()

        composeRule
            .onNodeWithText(context.getString(UiR.string.nav_stats))
            .performClick()
        composeRule
            .onNodeWithText(context.getString(UiR.string.milestone_stats_description))
            .assertIsDisplayed()

        composeRule
            .onNodeWithText(context.getString(UiR.string.nav_settings))
            .performClick()
        composeRule
            .onNodeWithText("Settings Slot Content")
            .assertIsDisplayed()
    }

    @Test
    fun adminCanNavigateToAdminConsolePlaceholderAndBack() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitAppRoot(
                    sessionState = SessionState.Authenticated(sampleAdminUser(), sessionRevision = 1L),
                    appVersionLabel = "1.0.0 (dev)",
                    onRetryBootstrap = {},
                    onSignOutFromBootstrap = {},
                    settingsContent = { onOpenAdminConsole, _ ->
                        Button(onClick = onOpenAdminConsole) {
                            Text(text = "Open Admin")
                        }
                    },
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.nav_settings))
            .performClick()
        composeRule
            .onNodeWithText("Open Admin")
            .performClick()
        composeRule
            .onNodeWithText(context.getString(UiR.string.milestone_admin_description))
            .assertIsDisplayed()

        composeRule
            .onNodeWithContentDescription(context.getString(R.string.action_back))
            .performClick()
        composeRule
            .onNodeWithText("Open Admin")
            .assertIsDisplayed()
    }

    @Test
    fun resolveDarkThemeHonorsExplicitModeOverSystemSetting() {
        assertFalse(resolveDarkTheme(ThemeMode.LIGHT, systemInDarkTheme = true))
        assertTrue(resolveDarkTheme(ThemeMode.DARK, systemInDarkTheme = false))
        assertTrue(resolveDarkTheme(ThemeMode.SYSTEM, systemInDarkTheme = true))
        assertFalse(resolveDarkTheme(ThemeMode.SYSTEM, systemInDarkTheme = false))
    }
}
