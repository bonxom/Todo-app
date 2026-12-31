package click.orbittodo.android.feature.auth

import app.cash.turbine.test
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.testing.FakeAuthRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import click.orbittodo.android.core.testing.sampleUser
import click.orbittodo.android.feature.auth.login.LoginViewModel
import kotlinx.coroutines.CompletableDeferred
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
class LoginViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun rejectsBlankEmailAndPasswordWithoutCallingRepository() =
        runTest {
            var loginCalls = 0
            val repo =
                FakeAuthRepository(
                    onLogin = { _, _ ->
                        loginCalls += 1
                        AppResult.Success(sampleUser())
                    },
                )
            val viewModel = LoginViewModel(repo)

            viewModel.onSubmit()

            val state = viewModel.uiState.value
            assertEquals(0, loginCalls)
            assertEquals(UiR.string.validation_email_required, state.emailErrorRes)
            assertEquals(UiR.string.validation_password_required, state.passwordErrorRes)
            assertFalse(state.isSubmitting)
        }

    @Test
    fun rejectsInvalidEmailWithoutCallingRepository() =
        runTest {
            var loginCalls = 0
            val repo =
                FakeAuthRepository(
                    onLogin = { _, _ ->
                        loginCalls += 1
                        AppResult.Success(sampleUser())
                    },
                )
            val viewModel = LoginViewModel(repo)

            viewModel.onEmailChange("not-an-email")
            viewModel.onPasswordChange("secret123")
            viewModel.onSubmit()

            val state = viewModel.uiState.value
            assertEquals(0, loginCalls)
            assertEquals(UiR.string.validation_email_invalid, state.emailErrorRes)
            assertNull(state.passwordErrorRes)
        }

    @Test
    fun trimsEmailAndTransitionsLoadingThenClearsErrorsOnSuccess() =
        runTest {
            val deferred = CompletableDeferred<AppResult<click.orbittodo.android.core.model.User>>()
            var capturedEmail = ""
            var capturedPassword = ""
            val repo =
                FakeAuthRepository(
                    onLogin = { email, password ->
                        capturedEmail = email
                        capturedPassword = password
                        deferred.await()
                    },
                )
            val viewModel = LoginViewModel(repo)

            viewModel.onEmailChange("  user@orbittodo.click  ")
            viewModel.onPasswordChange("secret123")

            viewModel.uiState.test {
                // initial state
                awaitItem()

                viewModel.onSubmit()
                val loadingState = awaitItem()
                assertTrue(loadingState.isSubmitting)
                assertNull(loadingState.bannerError)
                assertNull(loadingState.emailErrorRes)
                assertNull(loadingState.passwordErrorRes)

                deferred.complete(AppResult.Success(sampleUser()))
                val finishedState = awaitItem()
                assertFalse(finishedState.isSubmitting)
                assertNull(finishedState.bannerError)
                assertNull(finishedState.emailErrorText)
                assertNull(finishedState.passwordErrorText)
                cancelAndIgnoreRemainingEvents()
            }

            assertEquals("user@orbittodo.click", capturedEmail)
            assertEquals("secret123", capturedPassword)
        }

    @Test
    fun mapsValidationFieldErrorsAndPreservesDraft() =
        runTest {
            val repo =
                FakeAuthRepository(
                    onLogin = { _, _ ->
                        AppResult.Failure(
                            OrbitError.Validation(
                                message = "Invalid input",
                                fieldErrors = mapOf("email" to "Email format rejected by server"),
                                serverCode = OrbitErrorCodes.INVALID_PAYLOAD,
                            ),
                        )
                    },
                )
            val viewModel = LoginViewModel(repo)

            viewModel.onEmailChange("user@orbittodo.click")
            viewModel.onPasswordChange("secret123")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertEquals("Email format rejected by server", state.emailErrorText)
            assertNull(state.bannerError)
            assertEquals("user@orbittodo.click", state.email)
            assertEquals("secret123", state.password)
        }

    @Test
    fun fallsBackToBannerErrorForValidationWithoutMatchingFields() =
        runTest {
            val validationError =
                OrbitError.Validation(
                    message = "Bad payload",
                    fieldErrors = mapOf("unknown" to "Unexpected field"),
                    serverCode = OrbitErrorCodes.INVALID_PAYLOAD,
                )
            val repo = FakeAuthRepository(onLogin = { _, _ -> AppResult.Failure(validationError) })
            val viewModel = LoginViewModel(repo)

            viewModel.onEmailChange("user@orbittodo.click")
            viewModel.onPasswordChange("secret123")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertEquals(validationError, state.bannerError)
            assertNull(state.emailErrorText)
            assertNull(state.passwordErrorText)
        }

    @Test
    fun mapsInvalidCredentialsToBannerErrorAndPreservesDraft() =
        runTest {
            val invalidCreds =
                OrbitError.Unauthorized(
                    message = "Invalid credentials",
                    serverCode = OrbitErrorCodes.AUTH_INVALID_CREDENTIALS,
                )
            val repo = FakeAuthRepository(onLogin = { _, _ -> AppResult.Failure(invalidCreds) })
            val viewModel = LoginViewModel(repo)

            viewModel.onEmailChange("user@orbittodo.click")
            viewModel.onPasswordChange("wrongpass")
            viewModel.onSubmit()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSubmitting)
            assertEquals(invalidCreds, state.bannerError)
            assertEquals("user@orbittodo.click", state.email)
            assertEquals("wrongpass", state.password)
        }

    @Test
    fun togglePasswordVisibilityFlipsState() {
        val viewModel = LoginViewModel(FakeAuthRepository())
        assertFalse(viewModel.uiState.value.isPasswordVisible)

        viewModel.onTogglePasswordVisibility()
        assertTrue(viewModel.uiState.value.isPasswordVisible)

        viewModel.onTogglePasswordVisibility()
        assertFalse(viewModel.uiState.value.isPasswordVisible)
    }

    @Test
    fun editingFieldsClearsFieldAndBannerErrors() =
        runTest {
            val repo =
                FakeAuthRepository(
                    onLogin = { _, _ ->
                        AppResult.Failure(OrbitError.Network("Offline"))
                    },
                )
            val viewModel = LoginViewModel(repo)
            viewModel.onEmailChange("user@orbittodo.click")
            viewModel.onPasswordChange("secret123")
            viewModel.onSubmit()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.bannerError is OrbitError.Network)

            viewModel.onEmailChange("other@orbittodo.click")
            assertNull(viewModel.uiState.value.bannerError)
        }
}
