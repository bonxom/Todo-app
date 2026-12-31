package click.orbittodo.android.feature.auth

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.testing.FakeAuthRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import click.orbittodo.android.core.testing.sampleUser
import click.orbittodo.android.feature.auth.register.RegisterViewModel
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import click.orbittodo.android.core.ui.R as UiR

@OptIn(ExperimentalCoroutinesApi::class)
class RegisterViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun validatesRequiredFieldsAndPasswordLengthClientSide() =
        runTest {
            var registerCalls = 0
            val repo =
                FakeAuthRepository(
                    onRegister = { _, _, _, _, _ ->
                        registerCalls += 1
                        AppResult.Success(sampleUser())
                    },
                )
            val viewModel = RegisterViewModel(repo)

            viewModel.onNameChange("   ")
            viewModel.onEmailChange("bad-email")
            viewModel.onPasswordChange("12345")
            viewModel.onDobSelected("")
            viewModel.onSubmit()

            val state = viewModel.uiState.value
            assertEquals(0, registerCalls)
            assertEquals(UiR.string.validation_name_required, state.nameErrorRes)
            assertEquals(UiR.string.validation_email_invalid, state.emailErrorRes)
            assertEquals(UiR.string.validation_password_min_length, state.passwordErrorRes)
            assertEquals(UiR.string.validation_dob_required, state.dobErrorRes)
            assertFalse(state.isSubmitting)
        }

    @Test
    fun convertsBlankNationalityToNullAndTrimsFieldsOnSubmit() =
        runTest {
            var capturedName = ""
            var capturedEmail = ""
            var capturedPassword = ""
            var capturedDob = ""
            var capturedNationality: String? = "SENTINEL"

            val repo =
                FakeAuthRepository(
                    onRegister = { name, email, password, dob, nationality ->
                        capturedName = name
                        capturedEmail = email
                        capturedPassword = password
                        capturedDob = dob
                        capturedNationality = nationality
                        AppResult.Success(sampleUser())
                    },
                )
            val viewModel = RegisterViewModel(repo)

            viewModel.onNameChange("  Orbit User  ")
            viewModel.onEmailChange("  user@orbittodo.click  ")
            viewModel.onPasswordChange("secret1")
            viewModel.onDobSelected("1995-04-12")
            viewModel.onNationalityChange("   ")
            viewModel.onSubmit()
            advanceUntilIdle()

            assertEquals("Orbit User", capturedName)
            assertEquals("user@orbittodo.click", capturedEmail)
            assertEquals("secret1", capturedPassword)
            assertEquals("1995-04-12", capturedDob)
            assertNull(capturedNationality)
            assertFalse(viewModel.uiState.value.isSubmitting)
        }

    @Test
    fun sendsNonBlankNationalityTrimmed() =
        runTest {
            var capturedNationality: String? = null
            val repo =
                FakeAuthRepository(
                    onRegister = { _, _, _, _, nationality ->
                        capturedNationality = nationality
                        AppResult.Success(sampleUser())
                    },
                )
            val viewModel = RegisterViewModel(repo)

            viewModel.onNameChange("Orbit User")
            viewModel.onEmailChange("user@orbittodo.click")
            viewModel.onPasswordChange("secret1")
            viewModel.onDobSelected("1995-04-12")
            viewModel.onNationalityChange("  Vietnamese  ")
            viewModel.onSubmit()
            advanceUntilIdle()

            assertEquals("Vietnamese", capturedNationality)
        }

    @Test
    fun mapsEmailExistedErrorToBannerAndPreservesDraft() =
        runTest {
            val emailExisted =
                OrbitError.Validation(
                    message = "Email already exists",
                    serverCode = OrbitErrorCodes.USER_EMAIL_EXISTED,
                )
            val repo = FakeAuthRepository(onRegister = { _, _, _, _, _ -> AppResult.Failure(emailExisted) })
            val viewModel = RegisterViewModel(repo)

            viewModel.onNameChange("Orbit User")
            viewModel.onEmailChange("taken@orbittodo.click")
            viewModel.onPasswordChange("secret1")
            viewModel.onDobSelected("1995-04-12")
            viewModel.onNationalityChange("VN")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertEquals(emailExisted, state.bannerError)
            assertEquals("Orbit User", state.name)
            assertEquals("taken@orbittodo.click", state.email)
            assertEquals("secret1", state.password)
            assertEquals("1995-04-12", state.dob)
            assertEquals("VN", state.nationality)
        }

    @Test
    fun mapsServerFieldErrorsPerFieldAndPreservesDraft() =
        runTest {
            val validationError =
                OrbitError.Validation(
                    message = "Validation failed",
                    fieldErrors =
                        mapOf(
                            "name" to "Name too short",
                            "email" to "Email invalid",
                            "password" to "Password too weak",
                            "dob" to "Must be YYYY-MM-DD",
                            "nationality" to "Unsupported value",
                        ),
                    serverCode = OrbitErrorCodes.INVALID_PAYLOAD,
                )
            val repo = FakeAuthRepository(onRegister = { _, _, _, _, _ -> AppResult.Failure(validationError) })
            val viewModel = RegisterViewModel(repo)

            viewModel.onNameChange("O")
            viewModel.onEmailChange("user@orbittodo.click")
            viewModel.onPasswordChange("secret1")
            viewModel.onDobSelected("1995-04-12")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals("Name too short", state.nameErrorText)
            assertEquals("Email invalid", state.emailErrorText)
            assertEquals("Password too weak", state.passwordErrorText)
            assertEquals("Must be YYYY-MM-DD", state.dobErrorText)
            assertEquals("Unsupported value", state.nationalityErrorText)
            assertNull(state.bannerError)
            assertEquals("O", state.name)
        }

    @Test
    fun togglePasswordVisibilityFlipsState() {
        val viewModel = RegisterViewModel(FakeAuthRepository())
        assertFalse(viewModel.uiState.value.isPasswordVisible)

        viewModel.onTogglePasswordVisibility()
        assertTrue(viewModel.uiState.value.isPasswordVisible)
    }
}
