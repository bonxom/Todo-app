package click.orbittodo.android

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.data.repository.UserPreferencesRepository
import click.orbittodo.android.core.data.session.SessionCoordinator
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.UserPreferences
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

private const val STOP_TIMEOUT_MILLIS = 5_000L

@HiltViewModel
class MainViewModel
    @Inject
    constructor(
        private val sessionCoordinator: SessionCoordinator,
        userPreferencesRepository: UserPreferencesRepository,
    ) : ViewModel() {
        val sessionState: StateFlow<SessionState> = sessionCoordinator.sessionState

        val userPreferences: StateFlow<UserPreferences> =
            userPreferencesRepository.preferences.stateIn(
                scope = viewModelScope,
                started = SharingStarted.WhileSubscribed(STOP_TIMEOUT_MILLIS),
                initialValue = UserPreferences(),
            )

        init {
            retryBootstrap()
        }

        fun retryBootstrap() {
            viewModelScope.launch {
                sessionCoordinator.bootstrap()
            }
        }

        fun signOutFromBootstrap() {
            viewModelScope.launch {
                sessionCoordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)
            }
        }
    }
