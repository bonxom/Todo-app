package click.orbittodo.android.feature.profile

import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.feature.profile.edit.EditProfileContent
import click.orbittodo.android.feature.profile.edit.EditProfileUiState
import click.orbittodo.android.feature.profile.password.ChangePasswordContent
import click.orbittodo.android.feature.profile.password.ChangePasswordUiState
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import click.orbittodo.android.core.ui.R as UiR

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class ProfileScreensUiTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun editProfileShowsValidationErrorsAndInvokesSaveAndBack() {
        var saves = 0
        var backs = 0

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                EditProfileContent(
                    state =
                        EditProfileUiState(
                            name = "",
                            email = "invalid",
                            nameErrorText = context.getString(UiR.string.validation_name_required),
                            emailErrorText = context.getString(UiR.string.validation_email_invalid),
                            bannerError = OrbitError.Network("Offline"),
                        ),
                    onNameChange = {},
                    onEmailChange = {},
                    onDobSelected = {},
                    onNationalityChange = {},
                    onAvatarUrlChange = {},
                    onSave = { saves += 1 },
                    onNavigateBack = { backs += 1 },
                )
            }
        }

        composeRule.onNodeWithText(context.getString(UiR.string.validation_name_required)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(UiR.string.validation_email_invalid)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(UiR.string.profile_edit_title)).assertIsDisplayed()

        composeRule
            .onNodeWithContentDescription(context.getString(R.string.action_back))
            .performClick()
        composeRule
            .onNodeWithText(context.getString(UiR.string.action_save))
            .assertHeightIsAtLeast(48.dp).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)

        assertEquals(1, backs)
        assertEquals(1, saves)
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun editProfileSaveStaysReachableAtEnlargedFontScaleInVietnamese() {
        var saves = 0

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    EditProfileContent(
                        state =
                            EditProfileUiState(
                                name = "Nguyễn Văn An",
                                email = "an@orbittodo.click",
                                dob = "1995-04-12",
                                nationality = "Việt Nam",
                                avatarUrl = "https://cdn.orbittodo.click/avatar.png",
                            ),
                        onNameChange = {},
                        onEmailChange = {},
                        onDobSelected = {},
                        onNationalityChange = {},
                        onAvatarUrlChange = {},
                        onSave = { saves += 1 },
                        onNavigateBack = {},
                    )
                }
            }
        }

        composeRule.onNodeWithText(context.getString(UiR.string.profile_edit_title)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(UiR.string.auth_label_name)).assertIsDisplayed()
        composeRule.onNodeWithText(context.getString(UiR.string.auth_label_dob)).performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText("1995-04-12").performScrollTo().assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.action_save))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp).performSemanticsAction(SemanticsActions.OnClick)

        assertEquals(1, saves)
    }

    @Test
    fun changePasswordValidatesShowsErrorsTogglesVisibilityAndSubmits() {
        var submits = 0
        var toggles = 0

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                ChangePasswordContent(
                    state =
                        ChangePasswordUiState(
                            currentPassword = "old",
                            newPassword = "short",
                            confirmPassword = "different",
                            currentPasswordErrorText = context.getString(UiR.string.validation_password_required),
                            newPasswordErrorText = context.getString(UiR.string.validation_password_min_length),
                            confirmPasswordErrorText = context.getString(UiR.string.validation_password_mismatch),
                        ),
                    onCurrentPasswordChange = {},
                    onNewPasswordChange = {},
                    onConfirmPasswordChange = {},
                    onToggleCurrentPasswordVisibility = { toggles += 1 },
                    onToggleNewPasswordVisibility = {},
                    onToggleConfirmPasswordVisibility = {},
                    onSubmit = { submits += 1 },
                    onNavigateBack = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.validation_password_required))
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.validation_password_min_length))
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.validation_password_mismatch))
            .assertIsDisplayed()

        composeRule
            .onAllNodes(hasContentDescription(context.getString(UiR.string.auth_password_show)))
            .onFirst()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(1, toggles)

        composeRule
            .onNodeWithText(context.getString(UiR.string.password_change_submit))
            .assertHeightIsAtLeast(48.dp).assertIsDisplayed().performSemanticsAction(SemanticsActions.OnClick)
        assertEquals(1, submits)
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun changePasswordSubmitStaysReachableAtEnlargedFontScaleInVietnamese() {
        var submits = 0

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    ChangePasswordContent(
                        state =
                            ChangePasswordUiState(
                                currentPassword = "old-secret",
                                newPassword = "new-secret",
                                confirmPassword = "new-secret",
                            ),
                        onCurrentPasswordChange = {},
                        onNewPasswordChange = {},
                        onConfirmPasswordChange = {},
                        onToggleCurrentPasswordVisibility = {},
                        onToggleNewPasswordVisibility = {},
                        onToggleConfirmPasswordVisibility = {},
                        onSubmit = { submits += 1 },
                        onNavigateBack = {},
                    )
                }
            }
        }

        composeRule.onNodeWithText(context.getString(UiR.string.password_change_title)).assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.password_label_current))
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.password_label_confirm))
            .performScrollTo()
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.password_change_submit))
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp).performSemanticsAction(SemanticsActions.OnClick)

        assertEquals(1, submits)
    }

    @Test
    fun changePasswordShowsSuccessBannerAndBackInvokesCallback() {
        var back = 0

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                ChangePasswordContent(
                    state = ChangePasswordUiState(isSuccess = true),
                    onCurrentPasswordChange = {},
                    onNewPasswordChange = {},
                    onConfirmPasswordChange = {},
                    onToggleCurrentPasswordVisibility = {},
                    onToggleNewPasswordVisibility = {},
                    onToggleConfirmPasswordVisibility = {},
                    onSubmit = {},
                    onNavigateBack = { back += 1 },
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.password_change_success))
            .assertIsDisplayed()
        composeRule
            .onNodeWithContentDescription(context.getString(R.string.action_back))
            .performClick()
        assertTrue(back == 1)
    }
}
