package click.orbittodo.android.feature.auth.login

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.AuthRepository
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.feature.auth.validation.AuthValidation
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import click.orbittodo.android.core.ui.R as UiR

internal data class LoginUiState(
    val email: String = "",
    val password: String = "",
    val isPasswordVisible: Boolean = false,
    val isSubmitting: Boolean = false,
    val emailErrorRes: Int? = null,
    val emailErrorText: String? = null,
    val passwordErrorRes: Int? = null,
    val passwordErrorText: String? = null,
    val bannerError: OrbitError? = null,
)

@HiltViewModel
internal class LoginViewModel
    @Inject
    constructor(
        private val authRepository: AuthRepository,
    ) : ViewModel() {
        private val _uiState = MutableStateFlow(LoginUiState())
        val uiState: StateFlow<LoginUiState> = _uiState.asStateFlow()

        fun onEmailChange(email: String) {
            _uiState.update { current ->
                current.copy(
                    email = email,
                    emailErrorRes = null,
                    emailErrorText = null,
                    bannerError = null,
                )
            }
        }

        fun onPasswordChange(password: String) {
            _uiState.update { current ->
                current.copy(
                    password = password,
                    passwordErrorRes = null,
                    passwordErrorText = null,
                    bannerError = null,
                )
            }
        }

        fun onTogglePasswordVisibility() {
            _uiState.update { current ->
                current.copy(isPasswordVisible = !current.isPasswordVisible)
            }
        }

        fun onSubmit() {
            val snapshot = _uiState.value
            if (snapshot.isSubmitting) return

            val emailErrorRes = AuthValidation.validateEmail(snapshot.email)
            val passwordErrorRes =
                if (snapshot.password.isBlank()) {
                    UiR.string.validation_password_required
                } else {
                    null
                }

            if (emailErrorRes != null || passwordErrorRes != null) {
                _uiState.update { current ->
                    current.copy(
                        emailErrorRes = emailErrorRes,
                        emailErrorText = null,
                        passwordErrorRes = passwordErrorRes,
                        passwordErrorText = null,
                        bannerError = null,
                    )
                }
                return
            }

            val trimmedEmail = snapshot.email.trim()
            val password = snapshot.password

            _uiState.update { current ->
                current.copy(
                    isSubmitting = true,
                    emailErrorRes = null,
                    emailErrorText = null,
                    passwordErrorRes = null,
                    passwordErrorText = null,
                    bannerError = null,
                )
            }

            viewModelScope.launch {
                when (val result = authRepository.login(trimmedEmail, password)) {
                    is AppResult.Success -> {
                        _uiState.update { current ->
                            current.copy(
                                isSubmitting = false,
                                emailErrorRes = null,
                                emailErrorText = null,
                                passwordErrorRes = null,
                                passwordErrorText = null,
                                bannerError = null,
                            )
                        }
                    }

                    is AppResult.Failure -> handleLoginFailure(result.error)
                }
            }
        }

        private fun handleLoginFailure(error: OrbitError) {
            if (error is OrbitError.Validation) {
                val emailErrorText = error.fieldErrors[FIELD_EMAIL]
                val passwordErrorText = error.fieldErrors[FIELD_PASSWORD]
                val hasMappedFieldErrors = emailErrorText != null || passwordErrorText != null
                _uiState.update { current ->
                    current.copy(
                        isSubmitting = false,
                        emailErrorText = emailErrorText,
                        passwordErrorText = passwordErrorText,
                        bannerError = if (hasMappedFieldErrors) null else error,
                    )
                }
            } else {
                _uiState.update { current ->
                    current.copy(
                        isSubmitting = false,
                        bannerError = error,
                    )
                }
            }
        }

        private companion object {
            const val FIELD_EMAIL = "email"
            const val FIELD_PASSWORD = "password"
        }
    }
