package click.orbittodo.android.feature.profile

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.UserPreferencesRepository
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserPreferences
import click.orbittodo.android.core.model.UserRole
import click.orbittodo.android.core.testing.FakeAuthRepository
import click.orbittodo.android.core.testing.FakeSessionCoordinator
import click.orbittodo.android.core.testing.MainDispatcherRule
import click.orbittodo.android.core.testing.sampleAdminUser
import click.orbittodo.android.core.testing.sampleUser
import click.orbittodo.android.feature.profile.edit.EditProfileViewModel
import click.orbittodo.android.feature.profile.password.ChangePasswordViewModel
import click.orbittodo.android.feature.profile.settings.SettingsViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import click.orbittodo.android.core.ui.R as UiR

private class FakeUserPreferencesRepository(
    initial: UserPreferences = UserPreferences(),
) : UserPreferencesRepository {
    private val _preferences = MutableStateFlow(initial)
    override val preferences: Flow<UserPreferences> = _preferences.asStateFlow()

    override suspend fun setThemeMode(mode: ThemeMode) {
        _preferences.update { it.copy(themeMode = mode) }
    }

    override suspend fun setLanguage(language: AppLanguage) {
        _preferences.update { it.copy(language = language) }
    }
}

private data class UpdateInfoCall(
    val email: String?,
    val name: String?,
    val dob: String?,
    val nationality: String?,
    val avatarUrl: String?,
)

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileViewModelsTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    // --- EditProfileViewModel ---

    @Test
    fun editProfileSeedsFieldsAndStripsIsoTimestampFromDob() {
        val user =
            sampleUser().copy(
                dob = "1995-04-12T00:00:00.000Z",
                avatarUrl = "https://cdn.orbittodo.click/avatar.png",
            )
        val coordinator =
            FakeSessionCoordinator(
                initialState = SessionState.Authenticated(user = user, sessionRevision = 1L),
            )

        val viewModel = EditProfileViewModel(coordinator, FakeAuthRepository())
        val state = viewModel.uiState.value

        assertEquals(user.name, state.name)
        assertEquals(user.email, state.email)
        assertEquals("1995-04-12", state.dob)
        assertEquals("VN", state.nationality)
        assertEquals("https://cdn.orbittodo.click/avatar.png", state.avatarUrl)
    }

    @Test
    fun editProfileSendsOnlyChangedFieldsToRepository() =
        runTest {
            val user =
                sampleUser().copy(
                    dob = "1995-04-12T00:00:00.000Z",
                    nationality = "VN",
                    avatarUrl = "https://cdn.orbittodo.click/a.png",
                )
            val updatedUser = user.copy(name = "Updated Name")
            val calls = mutableListOf<UpdateInfoCall>()
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = user, sessionRevision = 1L),
                )
            val repo =
                FakeAuthRepository(
                    onUpdateInfo = { email, name, dob, nationality, avatarUrl ->
                        calls += UpdateInfoCall(email, name, dob, nationality, avatarUrl)
                        AppResult.Success(updatedUser)
                    },
                )

            val viewModel = EditProfileViewModel(coordinator, repo)
            viewModel.onNameChange("  Updated Name  ")
            viewModel.save()
            advanceUntilIdle()

            assertEquals(1, calls.size)
            assertEquals(
                UpdateInfoCall(
                    email = null,
                    name = "Updated Name",
                    dob = null,
                    nationality = null,
                    avatarUrl = null,
                ),
                calls.single(),
            )
            assertTrue(viewModel.uiState.value.isSuccess)
            assertFalse(viewModel.uiState.value.noChangesMessage)

            // Saving again immediately without edits should NOT call the API
            viewModel.save()
            advanceUntilIdle()

            assertEquals(1, calls.size)
            assertTrue(viewModel.uiState.value.noChangesMessage)
            assertFalse(viewModel.uiState.value.isSuccess)
        }

    @Test
    fun editProfileDoesNotCallUpdateInfoWhenNoFieldsChanged() =
        runTest {
            var updateCalls = 0
            val user = sampleUser().copy(dob = "1995-04-12T00:00:00.000Z")
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = user, sessionRevision = 1L),
                )
            val repo =
                FakeAuthRepository(
                    onUpdateInfo = { _, _, _, _, _ ->
                        updateCalls += 1
                        AppResult.Success(user)
                    },
                )

            val viewModel = EditProfileViewModel(coordinator, repo)
            viewModel.save()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(0, updateCalls)
            assertTrue(state.noChangesMessage)
            assertFalse(state.isSuccess)
            assertFalse(state.isSubmitting)
        }

    @Test
    fun editProfileValidatesNameEmailAndAvatarUrlClientSide() =
        runTest {
            var updateCalls = 0
            val user = sampleUser()
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = user, sessionRevision = 1L),
                )
            val repo =
                FakeAuthRepository(
                    onUpdateInfo = { _, _, _, _, _ ->
                        updateCalls += 1
                        AppResult.Success(user)
                    },
                )

            val viewModel = EditProfileViewModel(coordinator, repo)
            viewModel.onNameChange("   ")
            viewModel.onEmailChange("not-an-email")
            viewModel.onAvatarUrlChange("ftp://invalid.example/pic.png")
            viewModel.save()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(0, updateCalls)
            assertEquals(UiR.string.validation_name_required, state.nameErrorRes)
            assertEquals(UiR.string.validation_email_invalid, state.emailErrorRes)
            assertEquals(R.string.validation_avatar_url_invalid, state.avatarUrlErrorRes)
        }

    @Test
    fun editProfileMapsEmailExistedAndFieldErrorsAndPreservesDraft() =
        runTest {
            val user = sampleUser()
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = user, sessionRevision = 1L),
                )
            val emailTakenError =
                OrbitError.Validation(
                    message = "Email already exists",
                    serverCode = OrbitErrorCodes.USER_EMAIL_EXISTED,
                )
            val repo =
                FakeAuthRepository(
                    onUpdateInfo = { _, _, _, _, _ -> AppResult.Failure(emailTakenError) },
                )

            val viewModel = EditProfileViewModel(coordinator, repo)
            viewModel.onEmailChange("taken@orbittodo.click")
            viewModel.save()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertFalse(state.isSuccess)
            assertEquals(emailTakenError, state.bannerError)
            assertEquals("taken@orbittodo.click", state.email)

            repo.onUpdateInfo = { _, _, _, _, _ ->
                AppResult.Failure(
                    OrbitError.Validation(
                        message = "Validation error",
                        fieldErrors = mapOf("name" to "Name is too short"),
                        serverCode = OrbitErrorCodes.INVALID_PAYLOAD,
                    ),
                )
            }
            viewModel.onNameChange("A")
            viewModel.save()
            advanceUntilIdle()

            val fieldErrorState = viewModel.uiState.value
            assertEquals("Name is too short", fieldErrorState.nameErrorText)
            assertNull(fieldErrorState.bannerError)
            assertEquals("A", fieldErrorState.name)
        }

    // --- ChangePasswordViewModel ---

    @Test
    fun changePasswordValidatesAllClientSideRulesWithoutCallingRepository() =
        runTest {
            var calls = 0
            val repo =
                FakeAuthRepository(
                    onChangePassword = { _, _ ->
                        calls += 1
                        AppResult.Success(Unit)
                    },
                )
            val viewModel = ChangePasswordViewModel(repo)

            // 1. Blank current, short new, mismatched confirm
            viewModel.onNewPasswordChange("123")
            viewModel.onConfirmPasswordChange("456")
            viewModel.onSubmit()
            val first = viewModel.uiState.value
            assertEquals(0, calls)
            assertEquals(UiR.string.validation_current_password_required, first.currentPasswordErrorRes)
            assertEquals(UiR.string.validation_password_min_length, first.newPasswordErrorRes)
            assertEquals(UiR.string.validation_password_mismatch, first.confirmPasswordErrorRes)

            // 2. New password same as current
            viewModel.onCurrentPasswordChange("secret123")
            viewModel.onNewPasswordChange("secret123")
            viewModel.onConfirmPasswordChange("secret123")
            viewModel.onSubmit()
            val second = viewModel.uiState.value
            assertEquals(0, calls)
            assertNull(second.currentPasswordErrorRes)
            assertEquals(UiR.string.validation_password_same_as_current, second.newPasswordErrorRes)
            assertNull(second.confirmPasswordErrorRes)
        }

    @Test
    fun changePasswordMapsUser0003InlineWithoutClearingSession() =
        runTest {
            val user = sampleUser()
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = user, sessionRevision = 1L),
                )
            val repo =
                FakeAuthRepository(
                    onChangePassword = { _, _ ->
                        AppResult.Failure(
                            OrbitError.Unauthorized(
                                message = "Current password incorrect",
                                serverCode = OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT,
                            ),
                        )
                    },
                )
            val viewModel = ChangePasswordViewModel(repo)

            viewModel.onCurrentPasswordChange("wrong-pass")
            viewModel.onNewPasswordChange("new-pass-1")
            viewModel.onConfirmPasswordChange("new-pass-1")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertFalse(state.isSuccess)
            assertEquals(UiR.string.error_user_current_password_incorrect, state.currentPasswordErrorRes)
            assertNull(state.bannerError)
            assertEquals("wrong-pass", state.currentPassword)
            assertTrue(coordinator.clearedReasons.isEmpty())
            assertTrue(coordinator.sessionState.value is SessionState.Authenticated)
        }

    @Test
    fun changePasswordMapsUser0004ToNewPasswordError() =
        runTest {
            val repo =
                FakeAuthRepository(
                    onChangePassword = { _, _ ->
                        AppResult.Failure(
                            OrbitError.Validation(
                                message = "New password matches current",
                                serverCode = OrbitErrorCodes.USER_NEW_PASSWORD_SAME_AS_CURRENT,
                            ),
                        )
                    },
                )
            val viewModel = ChangePasswordViewModel(repo)

            viewModel.onCurrentPasswordChange("old-pass-1")
            viewModel.onNewPasswordChange("new-pass-2")
            viewModel.onConfirmPasswordChange("new-pass-2")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertEquals(UiR.string.error_user_new_password_same, state.newPasswordErrorRes)
            assertNull(state.bannerError)
        }

    @Test
    fun changePasswordClearsFieldsAndMarksSuccessOn200() =
        runTest {
            var capturedCurrent = ""
            var capturedNew = ""
            val repo =
                FakeAuthRepository(
                    onChangePassword = { current, new ->
                        capturedCurrent = current
                        capturedNew = new
                        AppResult.Success(Unit)
                    },
                )
            val viewModel = ChangePasswordViewModel(repo)

            viewModel.onCurrentPasswordChange("old-secret")
            viewModel.onNewPasswordChange("new-secret")
            viewModel.onConfirmPasswordChange("new-secret")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals("old-secret", capturedCurrent)
            assertEquals("new-secret", capturedNew)
            assertTrue(state.isSuccess)
            assertFalse(state.isSubmitting)
            assertEquals("", state.currentPassword)
            assertEquals("", state.newPassword)
            assertEquals("", state.confirmPassword)
            assertNull(state.bannerError)
        }

    // --- SettingsViewModel ---

    @Test
    fun settingsUpdatesThemeModeAndLanguagePreferences() =
        runTest {
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = sampleUser(), sessionRevision = 1L),
                )
            val prefsRepo = FakeUserPreferencesRepository()
            val viewModel = SettingsViewModel(coordinator, prefsRepo, FakeAuthRepository())

            viewModel.onThemeModeSelected(ThemeMode.DARK)
            viewModel.onLanguageSelected(AppLanguage.VI)
            advanceUntilIdle()

            assertEquals(ThemeMode.DARK, viewModel.uiState.value.preferences.themeMode)
            assertEquals(AppLanguage.VI, viewModel.uiState.value.preferences.language)
        }

    @Test
    fun settingsInvokesLogoutAndSelfDeleteForRegularUser() =
        runTest {
            var logoutCalls = 0
            var selfDeleteCalls = 0
            val user: User = sampleUser(role = UserRole.USER)
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = user, sessionRevision = 1L),
                )
            val repo =
                FakeAuthRepository(
                    onLogout = {
                        logoutCalls += 1
                        AppResult.Success(Unit)
                    },
                    onSelfDelete = {
                        selfDeleteCalls += 1
                        AppResult.Success(Unit)
                    },
                )
            val viewModel = SettingsViewModel(coordinator, FakeUserPreferencesRepository(), repo)

            viewModel.onLogout()
            advanceUntilIdle()
            assertEquals(1, logoutCalls)
            assertFalse(viewModel.uiState.value.isSigningOut)

            viewModel.onRequestDeleteAccount()
            assertTrue(viewModel.uiState.value.showDeleteConfirmDialog)

            viewModel.onConfirmDeleteAccount()
            advanceUntilIdle()
            assertEquals(1, selfDeleteCalls)
            assertFalse(viewModel.uiState.value.showDeleteConfirmDialog)
            assertFalse(viewModel.uiState.value.isDeletingAccount)
        }

    @Test
    fun settingsRefusesSelfDeleteForAdminUser() =
        runTest {
            var selfDeleteCalls = 0
            val admin = sampleAdminUser()
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = admin, sessionRevision = 1L),
                )
            val repo =
                FakeAuthRepository(
                    onSelfDelete = {
                        selfDeleteCalls += 1
                        AppResult.Success(Unit)
                    },
                )
            val viewModel = SettingsViewModel(coordinator, FakeUserPreferencesRepository(), repo)

            viewModel.onRequestDeleteAccount()
            assertFalse(viewModel.uiState.value.showDeleteConfirmDialog)

            viewModel.onConfirmDeleteAccount()
            advanceUntilIdle()
            assertEquals(0, selfDeleteCalls)
            assertFalse(viewModel.uiState.value.showDeleteConfirmDialog)
        }

    @Test
    fun settingsSelfDeleteFailureDismissesDialogAndSetsBannerError() =
        runTest {
            val serverError = OrbitError.Server(httpStatus = 500, message = "Boom")
            val coordinator =
                FakeSessionCoordinator(
                    initialState = SessionState.Authenticated(user = sampleUser(), sessionRevision = 1L),
                )
            val repo =
                FakeAuthRepository(
                    onSelfDelete = { AppResult.Failure(serverError) },
                )
            val viewModel = SettingsViewModel(coordinator, FakeUserPreferencesRepository(), repo)

            viewModel.onRequestDeleteAccount()
            assertTrue(viewModel.uiState.value.showDeleteConfirmDialog)

            viewModel.onConfirmDeleteAccount()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.showDeleteConfirmDialog)
            assertFalse(state.isDeletingAccount)
            assertEquals(serverError, state.bannerError)
            assertTrue(coordinator.sessionState.value is SessionState.Authenticated)
        }
}
