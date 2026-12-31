package click.orbittodo.android.feature.profile.password

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.AuthRepository
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.feature.profile.validation.ProfileValidation
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import click.orbittodo.android.core.ui.R as UiR

internal data class ChangePasswordUiState(
    val currentPassword: String = "",
    val newPassword: String = "",
    val confirmPassword: String = "",
    val isCurrentPasswordVisible: Boolean = false,
    val isNewPasswordVisible: Boolean = false,
    val isConfirmPasswordVisible: Boolean = false,
    val isSubmitting: Boolean = false,
    val isSuccess: Boolean = false,
    val currentPasswordErrorRes: Int? = null,
    val currentPasswordErrorText: String? = null,
    val newPasswordErrorRes: Int? = null,
    val newPasswordErrorText: String? = null,
    val confirmPasswordErrorRes: Int? = null,
    val confirmPasswordErrorText: String? = null,
    val bannerError: OrbitError? = null,
)

@HiltViewModel
internal class ChangePasswordViewModel
    @Inject
    constructor(
        private val authRepository: AuthRepository,
    ) : ViewModel() {
        private val _uiState = MutableStateFlow(ChangePasswordUiState())
        val uiState: StateFlow<ChangePasswordUiState> = _uiState.asStateFlow()

        fun onCurrentPasswordChange(value: String) {
            _uiState.update { current ->
                current.copy(
                    currentPassword = value,
                    currentPasswordErrorRes = null,
                    currentPasswordErrorText = null,
                    bannerError = null,
                    isSuccess = false,
                )
            }
        }

        fun onNewPasswordChange(value: String) {
            _uiState.update { current ->
                current.copy(
                    newPassword = value,
                    newPasswordErrorRes = null,
                    newPasswordErrorText = null,
                    bannerError = null,
                    isSuccess = false,
                )
            }
        }

        fun onConfirmPasswordChange(value: String) {
            _uiState.update { current ->
                current.copy(
                    confirmPassword = value,
                    confirmPasswordErrorRes = null,
                    confirmPasswordErrorText = null,
                    bannerError = null,
                    isSuccess = false,
                )
            }
        }

        fun onToggleCurrentPasswordVisibility() {
            _uiState.update { it.copy(isCurrentPasswordVisible = !it.isCurrentPasswordVisible) }
        }

        fun onToggleNewPasswordVisibility() {
            _uiState.update { it.copy(isNewPasswordVisible = !it.isNewPasswordVisible) }
        }

        fun onToggleConfirmPasswordVisibility() {
            _uiState.update { it.copy(isConfirmPasswordVisible = !it.isConfirmPasswordVisible) }
        }

        fun onSubmit() {
            val current = _uiState.value
            if (current.isSubmitting) return

            val currentError =
                if (current.currentPassword.isBlank()) {
                    UiR.string.validation_current_password_required
                } else {
                    null
                }
            val newError =
                when {
                    current.newPassword.length < ProfileValidation.MIN_PASSWORD_LENGTH ->
                        UiR.string.validation_password_min_length
                    current.newPassword == current.currentPassword ->
                        UiR.string.validation_password_same_as_current
                    else -> null
                }
            val confirmError =
                if (current.confirmPassword != current.newPassword) {
                    UiR.string.validation_password_mismatch
                } else {
                    null
                }

            if (currentError != null || newError != null || confirmError != null) {
                _uiState.update { state ->
                    state.clearErrors().copy(
                        isSuccess = false,
                        currentPasswordErrorRes = currentError,
                        newPasswordErrorRes = newError,
                        confirmPasswordErrorRes = confirmError,
                    )
                }
                return
            }

            _uiState.update { state ->
                state.clearErrors().copy(isSubmitting = true, isSuccess = false)
            }

            viewModelScope.launch {
                val result =
                    authRepository.changePassword(
                        currentPassword = current.currentPassword,
                        newPassword = current.newPassword,
                    )
                when (result) {
                    is AppResult.Success -> {
                        _uiState.update { state ->
                            ChangePasswordUiState(
                                isCurrentPasswordVisible = state.isCurrentPasswordVisible,
                                isNewPasswordVisible = state.isNewPasswordVisible,
                                isConfirmPasswordVisible = state.isConfirmPasswordVisible,
                                isSuccess = true,
                            )
                        }
                    }
                    is AppResult.Failure -> handleChangePasswordFailure(result.error)
                }
            }
        }

        private fun handleChangePasswordFailure(error: OrbitError) {
            when (error.serverCode) {
                OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT -> {
                    _uiState.update { state ->
                        state.clearErrors().copy(
                            isSubmitting = false,
                            currentPasswordErrorRes = UiR.string.error_user_current_password_incorrect,
                        )
                    }
                }
                OrbitErrorCodes.USER_NEW_PASSWORD_SAME_AS_CURRENT -> {
                    _uiState.update { state ->
                        state.clearErrors().copy(
                            isSubmitting = false,
                            newPasswordErrorRes = UiR.string.error_user_new_password_same,
                        )
                    }
                }
                else -> handleOtherFailure(error)
            }
        }

        private fun handleOtherFailure(error: OrbitError) {
            if (error is OrbitError.Validation && error.fieldErrors.isNotEmpty()) {
                val currentText = error.fieldErrors[FIELD_CURRENT_PASSWORD]
                val newText = error.fieldErrors[FIELD_NEW_PASSWORD]
                val confirmText = error.fieldErrors[FIELD_CONFIRM_PASSWORD]
                val hasMapped = currentText != null || newText != null || confirmText != null
                _uiState.update { state ->
                    state.copy(
                        isSubmitting = false,
                        currentPasswordErrorText = currentText,
                        newPasswordErrorText = newText,
                        confirmPasswordErrorText = confirmText,
                        bannerError = if (hasMapped) null else error,
                    )
                }
            } else {
                _uiState.update { state ->
                    state.copy(
                        isSubmitting = false,
                        bannerError = error,
                    )
                }
            }
        }

        private fun ChangePasswordUiState.clearErrors(): ChangePasswordUiState =
            copy(
                currentPasswordErrorRes = null,
                currentPasswordErrorText = null,
                newPasswordErrorRes = null,
                newPasswordErrorText = null,
                confirmPasswordErrorRes = null,
                confirmPasswordErrorText = null,
                bannerError = null,
            )

        private companion object {
            const val FIELD_CURRENT_PASSWORD = "currentPassword"
            const val FIELD_NEW_PASSWORD = "newPassword"
            const val FIELD_CONFIRM_PASSWORD = "confirmPassword"
        }
    }
