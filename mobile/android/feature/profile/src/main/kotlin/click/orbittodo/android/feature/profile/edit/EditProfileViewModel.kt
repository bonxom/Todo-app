package click.orbittodo.android.feature.profile.edit

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.AuthRepository
import click.orbittodo.android.core.data.session.SessionCoordinator
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.User
import click.orbittodo.android.feature.profile.validation.ProfileValidation
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject
import click.orbittodo.android.core.ui.R as UiR

internal data class EditProfileUiState(
    val name: String = "",
    val email: String = "",
    val dob: String = "",
    val nationality: String = "",
    val avatarUrl: String = "",
    val isSubmitting: Boolean = false,
    val isSuccess: Boolean = false,
    val noChangesMessage: Boolean = false,
    val nameErrorRes: Int? = null,
    val nameErrorText: String? = null,
    val emailErrorRes: Int? = null,
    val emailErrorText: String? = null,
    val dobErrorRes: Int? = null,
    val dobErrorText: String? = null,
    val nationalityErrorRes: Int? = null,
    val nationalityErrorText: String? = null,
    val avatarUrlErrorRes: Int? = null,
    val avatarUrlErrorText: String? = null,
    val bannerError: OrbitError? = null,
)

private data class ProfileSnapshot(
    val name: String,
    val email: String,
    val dob: String,
    val nationality: String,
    val avatarUrl: String,
)

@HiltViewModel
internal class EditProfileViewModel
    @Inject
    constructor(
        sessionCoordinator: SessionCoordinator,
        private val authRepository: AuthRepository,
    ) : ViewModel() {
        private var baselineSnapshot: ProfileSnapshot? = null
        private val _uiState = MutableStateFlow(EditProfileUiState())
        val uiState: StateFlow<EditProfileUiState> = _uiState.asStateFlow()

        init {
            val user = (sessionCoordinator.sessionState.value as? SessionState.Authenticated)?.user
            if (user != null) {
                val snapshot = user.toSnapshot()
                baselineSnapshot = snapshot
                _uiState.value =
                    EditProfileUiState(
                        name = snapshot.name,
                        email = snapshot.email,
                        dob = snapshot.dob,
                        nationality = snapshot.nationality,
                        avatarUrl = snapshot.avatarUrl,
                    )
            }
        }

        fun onNameChange(name: String) {
            _uiState.update { current ->
                current.clearStatus().copy(
                    name = name,
                    nameErrorRes = null,
                    nameErrorText = null,
                )
            }
        }

        fun onEmailChange(email: String) {
            _uiState.update { current ->
                current.clearStatus().copy(
                    email = email,
                    emailErrorRes = null,
                    emailErrorText = null,
                )
            }
        }

        fun onDobSelected(dob: String) {
            _uiState.update { current ->
                current.clearStatus().copy(
                    dob = ProfileValidation.normalizeIsoDate(dob),
                    dobErrorRes = null,
                    dobErrorText = null,
                )
            }
        }

        fun onNationalityChange(nationality: String) {
            _uiState.update { current ->
                current.clearStatus().copy(
                    nationality = nationality,
                    nationalityErrorRes = null,
                    nationalityErrorText = null,
                )
            }
        }

        fun onAvatarUrlChange(avatarUrl: String) {
            _uiState.update { current ->
                current.clearStatus().copy(
                    avatarUrl = avatarUrl,
                    avatarUrlErrorRes = null,
                    avatarUrlErrorText = null,
                )
            }
        }

        fun save() {
            val current = _uiState.value
            if (current.isSubmitting) return

            if (!validateClientFields(current)) return

            val diff = computeChangedFields(current, baselineSnapshot)
            if (diff.hasNoChanges) {
                _uiState.update { state ->
                    state.clearErrors().copy(
                        isSuccess = false,
                        noChangesMessage = true,
                    )
                }
                return
            }

            submitChanges(diff)
        }

        private fun validateClientFields(current: EditProfileUiState): Boolean {
            val nameErrorRes =
                if (current.name.isBlank()) UiR.string.validation_name_required else null
            val emailErrorRes = ProfileValidation.validateEmail(current.email)
            val avatarUrlErrorRes = ProfileValidation.validateAvatarUrl(current.avatarUrl)

            val hasError = nameErrorRes != null || emailErrorRes != null || avatarUrlErrorRes != null
            if (hasError) {
                _uiState.update { state ->
                    state.clearErrors().copy(
                        isSuccess = false,
                        noChangesMessage = false,
                        nameErrorRes = nameErrorRes,
                        emailErrorRes = emailErrorRes,
                        avatarUrlErrorRes = avatarUrlErrorRes,
                    )
                }
            }
            return !hasError
        }

        private fun submitChanges(diff: ProfileDiff) {
            _uiState.update { state ->
                state.clearErrors().copy(
                    isSubmitting = true,
                    isSuccess = false,
                    noChangesMessage = false,
                )
            }

            viewModelScope.launch {
                val result =
                    authRepository.updateInfo(
                        email = diff.email,
                        name = diff.name,
                        dob = diff.dob,
                        nationality = diff.nationality,
                        avatarUrl = diff.avatarUrl,
                    )
                when (result) {
                    is AppResult.Success -> handleUpdateSuccess(result.data)
                    is AppResult.Failure -> handleUpdateFailure(result.error)
                }
            }
        }

        private fun handleUpdateSuccess(updatedUser: User) {
            val snapshot = updatedUser.toSnapshot()
            baselineSnapshot = snapshot
            _uiState.update {
                EditProfileUiState(
                    name = snapshot.name,
                    email = snapshot.email,
                    dob = snapshot.dob,
                    nationality = snapshot.nationality,
                    avatarUrl = snapshot.avatarUrl,
                    isSubmitting = false,
                    isSuccess = true,
                )
            }
        }

        private fun handleUpdateFailure(error: OrbitError) {
            if (error is OrbitError.Validation && error.fieldErrors.isNotEmpty()) {
                val nameErrorText = error.fieldErrors[FIELD_NAME]
                val emailErrorText = error.fieldErrors[FIELD_EMAIL]
                val dobErrorText = error.fieldErrors[FIELD_DOB]
                val nationalityErrorText = error.fieldErrors[FIELD_NATIONALITY]
                val avatarUrlErrorText =
                    error.fieldErrors[FIELD_AVATAR_URL] ?: error.fieldErrors[FIELD_AVATAR_URL_SNAKE]
                val hasMappedError =
                    nameErrorText != null ||
                        emailErrorText != null ||
                        dobErrorText != null ||
                        nationalityErrorText != null ||
                        avatarUrlErrorText != null
                _uiState.update { state ->
                    state.copy(
                        isSubmitting = false,
                        nameErrorText = nameErrorText,
                        emailErrorText = emailErrorText,
                        dobErrorText = dobErrorText,
                        nationalityErrorText = nationalityErrorText,
                        avatarUrlErrorText = avatarUrlErrorText,
                        bannerError = if (hasMappedError) null else error,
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

        private fun computeChangedFields(
            current: EditProfileUiState,
            baseline: ProfileSnapshot?,
        ): ProfileDiff {
            val trimmedName = current.name.trim()
            val trimmedEmail = current.email.trim()
            val normalizedDob = ProfileValidation.normalizeIsoDate(current.dob)
            val trimmedNationality = current.nationality.trim()
            val trimmedAvatarUrl = current.avatarUrl.trim()

            return ProfileDiff(
                email = if (baseline == null || trimmedEmail != baseline.email) trimmedEmail else null,
                name = if (baseline == null || trimmedName != baseline.name) trimmedName else null,
                dob =
                    if (baseline == null || normalizedDob != baseline.dob) {
                        normalizedDob.ifBlank { null }
                    } else {
                        null
                    },
                nationality =
                    if (baseline == null || trimmedNationality != baseline.nationality) {
                        trimmedNationality
                    } else {
                        null
                    },
                avatarUrl =
                    if (baseline == null || trimmedAvatarUrl != baseline.avatarUrl) {
                        trimmedAvatarUrl
                    } else {
                        null
                    },
            )
        }

        private fun User.toSnapshot(): ProfileSnapshot =
            ProfileSnapshot(
                name = name.trim(),
                email = email.trim(),
                dob = ProfileValidation.normalizeIsoDate(dob),
                nationality = nationality.orEmpty().trim(),
                avatarUrl = avatarUrl.trim(),
            )

        private fun EditProfileUiState.clearStatus(): EditProfileUiState =
            copy(
                isSuccess = false,
                noChangesMessage = false,
                bannerError = null,
            )

        private fun EditProfileUiState.clearErrors(): EditProfileUiState =
            copy(
                nameErrorRes = null,
                nameErrorText = null,
                emailErrorRes = null,
                emailErrorText = null,
                dobErrorRes = null,
                dobErrorText = null,
                nationalityErrorRes = null,
                nationalityErrorText = null,
                avatarUrlErrorRes = null,
                avatarUrlErrorText = null,
                bannerError = null,
            )

        private data class ProfileDiff(
            val email: String?,
            val name: String?,
            val dob: String?,
            val nationality: String?,
            val avatarUrl: String?,
        ) {
            val hasNoChanges: Boolean
                get() =
                    email == null &&
                        name == null &&
                        dob == null &&
                        nationality == null &&
                        avatarUrl == null
        }

        private companion object {
            const val FIELD_NAME = "name"
            const val FIELD_EMAIL = "email"
            const val FIELD_DOB = "dob"
            const val FIELD_NATIONALITY = "nationality"
            const val FIELD_AVATAR_URL = "avatarUrl"
            const val FIELD_AVATAR_URL_SNAKE = "avatar_url"
        }
    }
