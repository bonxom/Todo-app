package click.orbittodo.android.feature.profile

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.ThemeMode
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
}
