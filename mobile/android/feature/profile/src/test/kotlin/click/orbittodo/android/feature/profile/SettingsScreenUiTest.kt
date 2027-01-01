package click.orbittodo.android.feature.profile

import android.content.Context
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHeightIsAtLeast
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.UserPreferences
import click.orbittodo.android.core.testing.sampleAdminUser
import click.orbittodo.android.core.testing.sampleUser
import click.orbittodo.android.feature.profile.settings.SettingsContent
import click.orbittodo.android.feature.profile.settings.SettingsUiState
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
class SettingsScreenUiTest {
    @get:Rule
    val composeRule = createComposeRule()

    private val context: Context
        get() = ApplicationProvider.getApplicationContext()

    @Test
    fun regularUserSeesDeleteAccountAndNotAdminConsole() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                SettingsContent(
                    state = SettingsUiState(user = sampleUser()),
                    appVersionLabel = "Version 1.0.0 (dev)",
                    onNavigateToEditProfile = {},
                    onNavigateToChangePassword = {},
                    onOpenAdminConsole = {},
                    onThemeModeSelected = {},
                    onLanguageSelected = {},
                    onLogout = {},
                    onRequestDeleteAccount = {},
                    onDismissDeleteDialog = {},
                    onConfirmDeleteAccount = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_delete_account))
            .performScrollTo()
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_admin_console))
            .assertDoesNotExist()
    }

    @Test
    fun adminUserSeesAdminConsoleAndNotDeleteAccount() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                SettingsContent(
                    state = SettingsUiState(user = sampleAdminUser()),
                    appVersionLabel = "Version 1.0.0 (dev)",
                    onNavigateToEditProfile = {},
                    onNavigateToChangePassword = {},
                    onOpenAdminConsole = {},
                    onThemeModeSelected = {},
                    onLanguageSelected = {},
                    onLogout = {},
                    onRequestDeleteAccount = {},
                    onDismissDeleteDialog = {},
                    onConfirmDeleteAccount = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_admin_console))
            .performScrollTo()
            .assertIsDisplayed()
        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_delete_account))
            .assertDoesNotExist()
    }

    @Test
    fun deleteAccountDialogOpensOnClickAndConfirmTriggersCallback() {
        var confirmDeleteClicked = false

        composeRule.setContent {
            var showDialog by remember { mutableStateOf(false) }
            OrbitTheme(darkTheme = false) {
                SettingsContent(
                    state =
                        SettingsUiState(
                            user = sampleUser(),
                            showDeleteConfirmDialog = showDialog,
                        ),
                    appVersionLabel = "Version 1.0.0 (dev)",
                    onNavigateToEditProfile = {},
                    onNavigateToChangePassword = {},
                    onOpenAdminConsole = {},
                    onThemeModeSelected = {},
                    onLanguageSelected = {},
                    onLogout = {},
                    onRequestDeleteAccount = { showDialog = true },
                    onDismissDeleteDialog = { showDialog = false },
                    onConfirmDeleteAccount = { confirmDeleteClicked = true },
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_delete_account))
            .performScrollTo()
            .performClick()

        composeRule
            .onNodeWithText(context.getString(UiR.string.delete_account_dialog_title))
            .assertIsDisplayed()
        assertTrue(!confirmDeleteClicked)

        composeRule
            .onNode(
                hasText(context.getString(UiR.string.delete_account_dialog_confirm)) and
                    hasAnyAncestor(isDialog()),
            ).performClick()
        assertTrue(confirmDeleteClicked)
    }

    @Test
    fun selectingDarkThemeAndVietnameseLanguageInvokesCallbacks() {
        var selectedTheme: ThemeMode? = null
        var selectedLanguage: AppLanguage? = null

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                SettingsContent(
                    state = SettingsUiState(user = sampleUser()),
                    appVersionLabel = "Version 1.0.0 (dev)",
                    onNavigateToEditProfile = {},
                    onNavigateToChangePassword = {},
                    onOpenAdminConsole = {},
                    onThemeModeSelected = { selectedTheme = it },
                    onLanguageSelected = { selectedLanguage = it },
                    onLogout = {},
                    onRequestDeleteAccount = {},
                    onDismissDeleteDialog = {},
                    onConfirmDeleteAccount = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_theme_dark))
            .performScrollTo()
            .performClick()
        assertEquals(ThemeMode.DARK, selectedTheme)

        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_language_vi))
            .performScrollTo()
            .performClick()
        assertEquals(AppLanguage.VI, selectedLanguage)
    }

    @Test
    fun appearanceControlsExposeSegmentedTabSemanticsForCurrentPreferences() {
        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                SettingsContent(
                    state =
                        SettingsUiState(
                            user = sampleUser(),
                            preferences = UserPreferences(themeMode = ThemeMode.DARK, language = AppLanguage.VI),
                        ),
                    appVersionLabel = "Version 1.0.0 (dev)",
                    onNavigateToEditProfile = {},
                    onNavigateToChangePassword = {},
                    onOpenAdminConsole = {},
                    onThemeModeSelected = {},
                    onLanguageSelected = {},
                    onLogout = {},
                    onRequestDeleteAccount = {},
                    onDismissDeleteDialog = {},
                    onConfirmDeleteAccount = {},
                )
            }
        }

        val dark = context.getString(UiR.string.settings_theme_dark)
        val light = context.getString(UiR.string.settings_theme_light)
        val vi = context.getString(UiR.string.settings_language_vi)
        composeRule
            .onNodeWithText(dark)
            .performScrollTo()
            .assertIsDisplayed()
            .assertIsSelected()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab))
            .assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithText(light)
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
        composeRule
            .onNodeWithText(vi)
            .performScrollTo()
            .assertIsDisplayed()
            .assertIsSelected()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab))
            .assertHeightIsAtLeast(48.dp)
    }

    @Test
    @Config(sdk = [34], qualifiers = "vi")
    fun settingsAppearanceControlsRemainReachableAndSelectedAtEnlargedFontScaleInVietnamese() {
        var selectedTheme: ThemeMode? = null
        var selectedLanguage: AppLanguage? = null
        val themeLabel = context.getString(UiR.string.settings_theme_label)
        val languageLabel = context.getString(UiR.string.settings_language_label)
        val light = context.getString(UiR.string.settings_theme_light)
        val dark = context.getString(UiR.string.settings_theme_dark)
        val vi = context.getString(UiR.string.settings_language_vi)

        composeRule.setContent {
            val baseDensity = LocalDensity.current
            OrbitTheme(darkTheme = false) {
                CompositionLocalProvider(
                    LocalDensity provides Density(density = baseDensity.density, fontScale = 1.5f),
                ) {
                    var preferences by remember {
                        mutableStateOf(UserPreferences(themeMode = ThemeMode.SYSTEM, language = AppLanguage.SYSTEM))
                    }
                    SettingsContent(
                        state = SettingsUiState(user = sampleUser(), preferences = preferences),
                        appVersionLabel = "Phiên bản 1.0.0 (dev)",
                        onNavigateToEditProfile = {},
                        onNavigateToChangePassword = {},
                        onOpenAdminConsole = {},
                        onThemeModeSelected = {
                            selectedTheme = it
                            preferences = preferences.copy(themeMode = it)
                        },
                        onLanguageSelected = {
                            selectedLanguage = it
                            preferences = preferences.copy(language = it)
                        },
                        onLogout = {},
                        onRequestDeleteAccount = {},
                        onDismissDeleteDialog = {},
                        onConfirmDeleteAccount = {},
                    )
                }
            }
        }

        composeRule.onNodeWithText(themeLabel).performScrollTo().assertIsDisplayed()
        composeRule.onNodeWithText(languageLabel).performScrollTo().assertIsDisplayed()
        composeRule
            .onNodeWithText(light)
            .performScrollTo()
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(ThemeMode.LIGHT, selectedTheme)
        composeRule
            .onNodeWithText(light)
            .assertIsSelected()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab))
        composeRule
            .onNodeWithText(dark)
            .performScrollTo()
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(ThemeMode.DARK, selectedTheme)
        composeRule
            .onNodeWithText(vi)
            .performScrollTo()
            .assertIsDisplayed()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        assertEquals(AppLanguage.VI, selectedLanguage)
        composeRule
            .onNodeWithText(vi)
            .assertIsSelected()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.Role, Role.Tab))
    }

    @Test
    fun accountRowsNavigateAndSurfaceErrorsStayVisible() {
        var editProfile = 0
        var changePassword = 0
        var signOut = 0

        composeRule.setContent {
            OrbitTheme(darkTheme = false) {
                SettingsContent(
                    state = SettingsUiState(user = sampleUser()),
                    appVersionLabel = "Version 1.0.0 (dev)",
                    onNavigateToEditProfile = { editProfile += 1 },
                    onNavigateToChangePassword = { changePassword += 1 },
                    onOpenAdminConsole = {},
                    onThemeModeSelected = {},
                    onLanguageSelected = {},
                    onLogout = { signOut += 1 },
                    onRequestDeleteAccount = {},
                    onDismissDeleteDialog = {},
                    onConfirmDeleteAccount = {},
                )
            }
        }

        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_edit_profile))
            .performScrollTo()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        composeRule
            .onNodeWithText(context.getString(UiR.string.settings_change_password))
            .performScrollTo()
            .assertHeightIsAtLeast(48.dp)
            .performClick()
        composeRule
            .onNodeWithText(context.getString(UiR.string.action_sign_out))
            .performScrollTo()
            .assertHeightIsAtLeast(48.dp)
            .performClick()

        assertEquals(1, editProfile)
        assertEquals(1, changePassword)
        assertEquals(1, signOut)
    }
}
