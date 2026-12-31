package click.orbittodo.android.feature.auth.register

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

internal data class RegisterUiState(
    val name: String = "",
    val email: String = "",
    val password: String = "",
    val dob: String = "",
    val nationality: String = "",
    val isPasswordVisible: Boolean = false,
    val isSubmitting: Boolean = false,
    val nameErrorRes: Int? = null,
    val nameErrorText: String? = null,
    val emailErrorRes: Int? = null,
    val emailErrorText: String? = null,
    val passwordErrorRes: Int? = null,
    val passwordErrorText: String? = null,
    val dobErrorRes: Int? = null,
    val dobErrorText: String? = null,
    val nationalityErrorRes: Int? = null,
    val nationalityErrorText: String? = null,
    val bannerError: OrbitError? = null,
)

@HiltViewModel
internal class RegisterViewModel
    @Inject
    constructor(
        private val authRepository: AuthRepository,
    ) : ViewModel() {
        private val _uiState = MutableStateFlow(RegisterUiState())
        val uiState: StateFlow<RegisterUiState> = _uiState.asStateFlow()

        fun onNameChange(name: String) {
            _uiState.update { current ->
                current.copy(
                    name = name,
                    nameErrorRes = null,
                    nameErrorText = null,
                    bannerError = null,
                )
            }
        }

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

        fun onDobSelected(dob: String) {
            _uiState.update { current ->
                current.copy(
                    dob = dob,
                    dobErrorRes = null,
                    dobErrorText = null,
                    bannerError = null,
                )
            }
        }

        fun onNationalityChange(nationality: String) {
            _uiState.update { current ->
                current.copy(
                    nationality = nationality,
                    nationalityErrorRes = null,
                    nationalityErrorText = null,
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

            val nameErrorRes =
                if (snapshot.name.isBlank()) UiR.string.validation_name_required else null
            val emailErrorRes = AuthValidation.validateEmail(snapshot.email)
            val passwordErrorRes =
                if (snapshot.password.length < AuthValidation.MIN_PASSWORD_LENGTH) {
                    UiR.string.validation_password_min_length
                } else {
                    null
                }
            val dobErrorRes =
                if (snapshot.dob.isBlank()) UiR.string.validation_dob_required else null

            val hasClientError =
                nameErrorRes != null ||
                    emailErrorRes != null ||
                    passwordErrorRes != null ||
                    dobErrorRes != null

            if (hasClientError) {
                _uiState.update { current ->
                    current.copy(
                        nameErrorRes = nameErrorRes,
                        nameErrorText = null,
                        emailErrorRes = emailErrorRes,
                        emailErrorText = null,
                        passwordErrorRes = passwordErrorRes,
                        passwordErrorText = null,
                        dobErrorRes = dobErrorRes,
                        dobErrorText = null,
                        nationalityErrorRes = null,
                        nationalityErrorText = null,
                        bannerError = null,
                    )
                }
                return
            }

            val trimmedName = snapshot.name.trim()
            val trimmedEmail = snapshot.email.trim()
            val password = snapshot.password
            val trimmedDob = snapshot.dob.trim()
            val normalizedNationality = snapshot.nationality.trim().ifBlank { null }

            _uiState.update { current ->
                current.clearErrors().copy(isSubmitting = true)
            }

            viewModelScope.launch {
                val result =
                    authRepository.register(
                        name = trimmedName,
                        email = trimmedEmail,
                        password = password,
                        dob = trimmedDob,
                        nationality = normalizedNationality,
                    )
                when (result) {
                    is AppResult.Success -> {
                        _uiState.update { current ->
                            current.clearErrors().copy(isSubmitting = false)
                        }
                    }

                    is AppResult.Failure -> handleRegisterFailure(result.error)
                }
            }
        }

        private fun handleRegisterFailure(error: OrbitError) {
            if (error is OrbitError.Validation) {
                val nameErrorText = error.fieldErrors[FIELD_NAME]
                val emailErrorText = error.fieldErrors[FIELD_EMAIL]
                val passwordErrorText = error.fieldErrors[FIELD_PASSWORD]
                val dobErrorText = error.fieldErrors[FIELD_DOB]
                val nationalityErrorText = error.fieldErrors[FIELD_NATIONALITY]
                val hasMappedFieldErrors =
                    nameErrorText != null ||
                        emailErrorText != null ||
                        passwordErrorText != null ||
                        dobErrorText != null ||
                        nationalityErrorText != null

                _uiState.update { current ->
                    current.copy(
                        isSubmitting = false,
                        nameErrorText = nameErrorText,
                        emailErrorText = emailErrorText,
                        passwordErrorText = passwordErrorText,
                        dobErrorText = dobErrorText,
                        nationalityErrorText = nationalityErrorText,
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

        private fun RegisterUiState.clearErrors(): RegisterUiState =
            copy(
                nameErrorRes = null,
                nameErrorText = null,
                emailErrorRes = null,
                emailErrorText = null,
                passwordErrorRes = null,
                passwordErrorText = null,
                dobErrorRes = null,
                dobErrorText = null,
                nationalityErrorRes = null,
                nationalityErrorText = null,
                bannerError = null,
            )

        private companion object {
            const val FIELD_NAME = "name"
            const val FIELD_EMAIL = "email"
            const val FIELD_PASSWORD = "password"
            const val FIELD_DOB = "dob"
            const val FIELD_NATIONALITY = "nationality"
        }
    }
