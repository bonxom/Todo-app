package click.orbittodo.android.feature.profile.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.AuthRepository
import click.orbittodo.android.core.data.repository.UserPreferencesRepository
import click.orbittodo.android.core.data.session.SessionCoordinator
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserPreferences
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

internal data class SettingsUiState(
    val user: User? = null,
    val preferences: UserPreferences = UserPreferences(),
    val isSigningOut: Boolean = false,
    val isDeletingAccount: Boolean = false,
    val showDeleteConfirmDialog: Boolean = false,
    val bannerError: OrbitError? = null,
)

private data class LocalSettingsState(
    val isSigningOut: Boolean = false,
    val isDeletingAccount: Boolean = false,
    val showDeleteConfirmDialog: Boolean = false,
    val bannerError: OrbitError? = null,
)

@HiltViewModel
internal class SettingsViewModel
    @Inject
    constructor(
        sessionCoordinator: SessionCoordinator,
        private val userPreferencesRepository: UserPreferencesRepository,
        private val authRepository: AuthRepository,
    ) : ViewModel() {
        private val localState = MutableStateFlow(LocalSettingsState())

        val uiState: StateFlow<SettingsUiState> =
            combine(
                sessionCoordinator.sessionState,
                userPreferencesRepository.preferences,
                localState,
            ) { session, preferences, local ->
                SettingsUiState(
                    user = (session as? SessionState.Authenticated)?.user,
                    preferences = preferences,
                    isSigningOut = local.isSigningOut,
                    isDeletingAccount = local.isDeletingAccount,
                    showDeleteConfirmDialog = local.showDeleteConfirmDialog,
                    bannerError = local.bannerError,
                )
            }.stateIn(
                scope = viewModelScope,
                started = SharingStarted.Eagerly,
                initialValue =
                    SettingsUiState(
                        user = (sessionCoordinator.sessionState.value as? SessionState.Authenticated)?.user,
                    ),
            )

        fun onThemeModeSelected(mode: ThemeMode) {
            viewModelScope.launch {
                userPreferencesRepository.setThemeMode(mode)
            }
        }

        fun onLanguageSelected(language: AppLanguage) {
            viewModelScope.launch {
                userPreferencesRepository.setLanguage(language)
            }
        }

        fun onLogout() {
            val current = localState.value
            if (current.isSigningOut || current.isDeletingAccount) return
            localState.update { it.copy(isSigningOut = true, bannerError = null) }
            viewModelScope.launch {
                when (val result = authRepository.logout()) {
                    is AppResult.Success -> {
                        localState.update { it.copy(isSigningOut = false) }
                    }
                    is AppResult.Failure -> {
                        localState.update {
                            it.copy(
                                isSigningOut = false,
                                bannerError = result.error,
                            )
                        }
                    }
                }
            }
        }

        fun onRequestDeleteAccount() {
            val currentUser = uiState.value.user ?: return
            if (!currentUser.canSelfDelete) return
            localState.update { it.copy(showDeleteConfirmDialog = true, bannerError = null) }
        }

        fun onDismissDeleteDialog() {
            localState.update { it.copy(showDeleteConfirmDialog = false) }
        }

        fun onConfirmDeleteAccount() {
            val currentUser = uiState.value.user
            if (currentUser == null || !currentUser.canSelfDelete) {
                localState.update { it.copy(showDeleteConfirmDialog = false) }
                return
            }
            val current = localState.value
            if (current.isDeletingAccount || current.isSigningOut) return
            localState.update {
                it.copy(
                    isDeletingAccount = true,
                    showDeleteConfirmDialog = false,
                    bannerError = null,
                )
            }
            viewModelScope.launch {
                when (val result = authRepository.selfDelete()) {
                    is AppResult.Success -> {
                        localState.update { it.copy(isDeletingAccount = false) }
                    }
                    is AppResult.Failure -> {
                        localState.update {
                            it.copy(
                                isDeletingAccount = false,
                                showDeleteConfirmDialog = false,
                                bannerError = result.error,
                            )
                        }
                    }
                }
            }
        }
    }
