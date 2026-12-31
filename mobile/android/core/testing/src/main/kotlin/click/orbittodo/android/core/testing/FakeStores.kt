package click.orbittodo.android.core.testing

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.AuthRepository
import click.orbittodo.android.core.data.session.SessionCoordinator
import click.orbittodo.android.core.database.SessionCacheCleaner
import click.orbittodo.android.core.datastore.UserPreferencesStore
import click.orbittodo.android.core.model.AppLanguage
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.ThemeMode
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserPreferences
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

class FakeTokenStore(
    initialTokens: AuthTokens? = null,
) : TokenStore {
    private var tokens: AuthTokens? = initialTokens
    var clearCount: Int = 0
        private set

    override suspend fun readTokens(): AuthTokens? = tokens

    override suspend fun saveTokens(tokens: AuthTokens) {
        this.tokens = tokens
    }

    override suspend fun clearTokens() {
        tokens = null
        clearCount += 1
    }
}

class FakeUserPreferencesStore(
    initialPreferences: UserPreferences = UserPreferences(),
) : UserPreferencesStore {
    private val _preferences = MutableStateFlow(initialPreferences)
    override val preferences: Flow<UserPreferences> = _preferences.asStateFlow()

    override suspend fun setThemeMode(mode: ThemeMode) {
        _preferences.update { it.copy(themeMode = mode) }
    }

    override suspend fun setLanguage(language: AppLanguage) {
        _preferences.update { it.copy(language = language) }
    }
}

class FakeSessionCacheCleaner(
    private val onClear: suspend () -> Unit = {},
) : SessionCacheCleaner {
    var clearCount: Int = 0
        private set

    override suspend fun clear() {
        clearCount += 1
        onClear()
    }
}

class FakeAuthRepository(
    var onLogin: suspend (email: String, password: String) -> AppResult<User> = { _, _ ->
        AppResult.Success(sampleUser())
    },
    var onRegister: suspend (
        name: String,
        email: String,
        password: String,
        dob: String,
        nationality: String?,
    ) -> AppResult<User> = { _, _, _, _, _ -> AppResult.Success(sampleUser()) },
    var onRefreshProfile: suspend () -> AppResult<User> = { AppResult.Success(sampleUser()) },
    var onUpdateInfo: suspend (
        email: String?,
        name: String?,
        dob: String?,
        nationality: String?,
        avatarUrl: String?,
    ) -> AppResult<User> = { _, _, _, _, _ -> AppResult.Success(sampleUser()) },
    var onChangePassword: suspend (currentPassword: String, newPassword: String) -> AppResult<Unit> = { _, _ ->
        AppResult.Success(Unit)
    },
    var onLogout: suspend () -> AppResult<Unit> = { AppResult.Success(Unit) },
    var onSelfDelete: suspend () -> AppResult<Unit> = { AppResult.Success(Unit) },
) : AuthRepository {
    override suspend fun login(
        email: String,
        password: String,
    ): AppResult<User> = onLogin(email, password)

    override suspend fun register(
        name: String,
        email: String,
        password: String,
        dob: String,
        nationality: String?,
    ): AppResult<User> = onRegister(name, email, password, dob, nationality)

    override suspend fun refreshProfile(): AppResult<User> = onRefreshProfile()

    override suspend fun updateInfo(
        email: String?,
        name: String?,
        dob: String?,
        nationality: String?,
        avatarUrl: String?,
    ): AppResult<User> = onUpdateInfo(email, name, dob, nationality, avatarUrl)

    override suspend fun changePassword(
        currentPassword: String,
        newPassword: String,
    ): AppResult<Unit> = onChangePassword(currentPassword, newPassword)

    override suspend fun logout(): AppResult<Unit> = onLogout()

    override suspend fun selfDelete(): AppResult<Unit> = onSelfDelete()
}

class FakeSessionCoordinator(
    initialState: SessionState = SessionState.Checking,
    initialRevision: Long = 0L,
) : SessionCoordinator {
    private val _sessionState = MutableStateFlow(initialState)
    override val sessionState: StateFlow<SessionState> = _sessionState.asStateFlow()

    private var revision: Long = initialRevision
    var bootstrapCount: Int = 0
        private set
    val syncedUsers = mutableListOf<User>()
    val clearedReasons = mutableListOf<UnauthenticatedReason>()

    fun setState(state: SessionState) {
        _sessionState.value = state
    }

    override suspend fun bootstrap() {
        bootstrapCount += 1
    }

    override suspend fun establishSession(
        user: User,
        tokens: AuthTokens,
    ) {
        revision += 1L
        _sessionState.value = SessionState.Authenticated(user = user, sessionRevision = revision)
    }

    override fun syncUser(user: User) {
        syncedUsers += user
        _sessionState.update { current ->
            if (current is SessionState.Authenticated) {
                current.copy(user = user)
            } else {
                current
            }
        }
    }

    override suspend fun clearLocalSession(reason: UnauthenticatedReason) {
        clearedReasons += reason
        revision += 1L
        _sessionState.value = SessionState.Unauthenticated(reason)
    }

    override fun currentSessionRevision(): Long = revision

    override suspend fun onTerminalAuthFailure(
        expectedRevision: Long,
        reason: UnauthenticatedReason,
    ) {
        if (expectedRevision == revision) {
            clearLocalSession(reason)
        }
    }
}
