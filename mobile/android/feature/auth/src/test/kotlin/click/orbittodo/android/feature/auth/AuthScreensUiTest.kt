package click.orbittodo.android.feature.auth

import android.content.Context
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertWidthIsAtLeast
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.feature.auth.bootstrap.OrbitBootstrapScreen
import click.orbittodo.android.feature.auth.login.LoginContent
import click.orbittodo.android.feature.auth.login.LoginUiState
import click.orbittodo.android.feature.auth.register.RegisterContent
import click.orbittodo.android.feature.auth.register.RegisterUiState
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import click.orbittodo.android.core.ui.R as UiR

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class AuthScreensUiTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun loginScreenShowsOrbitBrandWordmarkAboveHeading() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                LoginContent(
                    state = LoginUiState(),
                    unauthenticatedReason = UnauthenticatedReason.NONE,
                    onEmailChange = {},
                    onPasswordChange = {},
                    onTogglePasswordVisibility = {},
                    onSubmit = {},
                    onNavigateToRegister = {},
                )
            }
        }

        val wordmark = composeRule.onNodeWithText(context.getString(UiR.string.app_name))
        wordmark.assertIsDisplayed()
        val heading =
            composeRule
                .onNodeWithText(context.getString(UiR.string.auth_login_title))
                .assertIsDisplayed()
        val wordmarkTop = wordmark.fetchSemanticsNode().boundsInRoot.top
        val headingTop = heading.fetchSemanticsNode().boundsInRoot.top
        assertTrue(
            "Orbit wordmark ($wordmarkTop) should sit above the login heading ($headingTop)",
            wordmarkTop <= headingTop,
        )
    }

    @Test
    fun registerScreenShowsOrbitBrandWordmarkAboveHeading() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                RegisterContent(
                    state = RegisterUiState(),
                    onNameChange = {},
                    onEmailChange = {},
                    onPasswordChange = {},
                    onDobSelected = {},
                    onNationalityChange = {},
                    onTogglePasswordVisibility = {},
                    onSubmit = {},
                    onNavigateToLogin = {},
                )
            }
        }

        val wordmark = composeRule.onNodeWithText(context.getString(UiR.string.app_name))
        wordmark.assertIsDisplayed()
        val heading =
            composeRule
                .onNodeWithText(context.getString(UiR.string.auth_register_title))
                .assertIsDisplayed()
        val wordmarkTop = wordmark.fetchSemanticsNode().boundsInRoot.top
        val headingTop = heading.fetchSemanticsNode().boundsInRoot.top
        assertTrue(
            "Orbit wordmark ($wordmarkTop) should sit above the register heading ($headingTop)",
            wordmarkTop <= headingTop,
        )
    }

    @Test
    fun bootstrapErrorRecoveryControlsMeetMinimumTouchTargets() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitBootstrapScreen(
                    isChecking = false,
                    error = OrbitError.Network("Offline"),
                    onRetry = {},
                    onSignOut = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.bootstrap_error_title))
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.action_retry))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .assertWidthIsAtLeast(48.dp)
        composeRule
            .onNodeWithText(context.getString(UiR.string.action_sign_out))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .assertWidthIsAtLeast(48.dp)
    }

    @Test
    fun loginScreenShowsRevokedSessionBannerWhenReasonIsSessionRevoked() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                LoginContent(
                    state = LoginUiState(),
                    unauthenticatedReason = UnauthenticatedReason.SESSION_REVOKED,
                    onEmailChange = {},
                    onPasswordChange = {},
                    onTogglePasswordVisibility = {},
                    onSubmit = {},
                    onNavigateToRegister = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.auth_banner_session_revoked))
            .assertIsDisplayed()
    }

    @Test
    fun loginScreenTogglesPasswordVisibilityAndInvokesSubmit() {
        var toggleClicked = false
        var submitClicked = false

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                LoginContent(
                    state = LoginUiState(email = "user@orbittodo.click", password = "secret"),
                    unauthenticatedReason = UnauthenticatedReason.NONE,
                    onEmailChange = {},
                    onPasswordChange = {},
                    onTogglePasswordVisibility = { toggleClicked = true },
                    onSubmit = { submitClicked = true },
                    onNavigateToRegister = {},
                )
            }
        }

        composeRule
            .onNodeWithContentDescription(context.getString(UiR.string.auth_password_show))
            .performClick()
        assertTrue(toggleClicked)

        composeRule
            .onNodeWithText(context.getString(UiR.string.auth_login_button))
            .performScrollTo()
            .performClick()
        assertTrue(submitClicked)
    }

    @Test
    fun bootstrapLoadingScreenDisplaysLoadingMessage() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitBootstrapScreen(
                    isChecking = true,
                    error = null,
                    onRetry = {},
                    onSignOut = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.bootstrap_loading))
            .assertIsDisplayed()
    }

    @Test
    fun bootstrapErrorScreenDisplaysRetryAndSignOutAndInvokesCallbacks() {
        var retryClicked = false
        var signOutClicked = false

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                OrbitBootstrapScreen(
                    isChecking = false,
                    error = OrbitError.Network("Offline"),
                    onRetry = { retryClicked = true },
                    onSignOut = { signOutClicked = true },
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.bootstrap_error_title))
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.error_network_offline))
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
    fun registerScreenShowsEmailExistedBannerAndDobField() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                RegisterContent(
                    state =
                        RegisterUiState(
                            dob = "1995-04-12",
                            bannerError =
                                OrbitError.Validation(
                                    message = "Email already exists",
                                    serverCode = OrbitErrorCodes.USER_EMAIL_EXISTED,
                                ),
                        ),
                    onNameChange = {},
                    onEmailChange = {},
                    onPasswordChange = {},
                    onDobSelected = {},
                    onNationalityChange = {},
                    onTogglePasswordVisibility = {},
                    onSubmit = {},
                    onNavigateToLogin = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.error_user_email_existed))
            .performScrollTo()
            .assertIsDisplayed()
        composeRule
            .onNodeWithText("1995-04-12")
            .performScrollTo()
            .assertIsDisplayed()
    }
}
