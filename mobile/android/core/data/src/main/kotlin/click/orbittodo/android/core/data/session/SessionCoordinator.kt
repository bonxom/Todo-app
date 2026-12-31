package click.orbittodo.android.core.data.session

import click.orbittodo.android.core.database.SessionCacheCleaner
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.network.api.AuthenticatedAuthApi
import click.orbittodo.android.core.network.auth.SessionEventSink
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.atomic.AtomicLong
import javax.inject.Inject
import javax.inject.Provider
import javax.inject.Singleton

interface SessionCoordinator {
    val sessionState: StateFlow<SessionState>

    suspend fun bootstrap()

    suspend fun establishSession(
        user: User,
        tokens: AuthTokens,
    )

    fun syncUser(user: User)

    suspend fun clearLocalSession(reason: UnauthenticatedReason)
}

@Singleton
class SessionCoordinatorImpl
    @Inject
    constructor(
        // Use Provider to break the Hilt cycle:
        // AuthenticatedAuthApi -> OkHttp -> AuthInterceptor/TokenRefreshAuthenticator -> SessionEventSink.
        private val authenticatedAuthApiProvider: Provider<AuthenticatedAuthApi>,
        private val tokenStore: TokenStore,
        private val sessionCacheCleaners: Set<@JvmSuppressWildcards SessionCacheCleaner>,
    ) : SessionCoordinator,
        SessionEventSink {
        private val _sessionState = MutableStateFlow<SessionState>(SessionState.Checking)
        override val sessionState: StateFlow<SessionState> = _sessionState.asStateFlow()

        private val sessionRevision = AtomicLong(0L)
        private val teardownMutex = Mutex()

        @Suppress("TooGenericExceptionCaught")
        override suspend fun bootstrap() {
            val revision = sessionRevision.get()
            _sessionState.value = SessionState.Checking

            val tokens = tokenStore.readTokens()
            if (tokens == null) {
                if (sessionRevision.get() == revision) {
                    _sessionState.value = SessionState.Unauthenticated(UnauthenticatedReason.NONE)
                }
                return
            }

            try {
                val user = authenticatedAuthApiProvider.get().getMe().toDomain()
                if (sessionRevision.get() == revision) {
                    _sessionState.value = SessionState.Authenticated(user = user, sessionRevision = revision)
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                handleBootstrapError(revision = revision, error = error)
            }
        }

        override suspend fun establishSession(
            user: User,
            tokens: AuthTokens,
        ) {
            teardownMutex.withLock {
                tokenStore.saveTokens(tokens)
                val newRevision = sessionRevision.incrementAndGet()
                _sessionState.value = SessionState.Authenticated(user = user, sessionRevision = newRevision)
            }
        }

        override fun syncUser(user: User) {
            _sessionState.update { current ->
                if (current is SessionState.Authenticated) {
                    current.copy(user = user)
                } else {
                    current
                }
            }
        }

        override fun currentSessionRevision(): Long = sessionRevision.get()

        override suspend fun onTerminalAuthFailure(
            expectedRevision: Long,
            reason: UnauthenticatedReason,
        ) {
            teardownMutex.withLock {
                if (sessionRevision.get() != expectedRevision) {
                    return@withLock
                }
                clearSessionLocked(reason)
            }
        }

        override suspend fun clearLocalSession(reason: UnauthenticatedReason) {
            teardownMutex.withLock {
                clearSessionLocked(reason)
            }
        }

        private suspend fun handleBootstrapError(
            revision: Long,
            error: Throwable,
        ) {
            when (val mapped = OrbitErrorMapper.fromThrowable(error)) {
                is OrbitError.SessionRevoked ->
                    onTerminalAuthFailure(revision, UnauthenticatedReason.SESSION_REVOKED)
                is OrbitError.Unauthorized ->
                    onTerminalAuthFailure(revision, UnauthenticatedReason.SESSION_EXPIRED)
                else ->
                    if (sessionRevision.get() == revision) {
                        _sessionState.value = SessionState.BootstrapError(mapped)
                    }
            }
        }

        @Suppress("TooGenericExceptionCaught", "SwallowedException")
        private suspend fun clearSessionLocked(reason: UnauthenticatedReason) {
            sessionCacheCleaners.forEach { cleaner ->
                try {
                    cleaner.clear()
                } catch (error: CancellationException) {
                    throw error
                } catch (_: Throwable) {
                    // Best-effort cleanup so a single failing cleaner cannot skip remaining cleaners or token wipe.
                }
            }
            tokenStore.clearTokens()
            sessionRevision.incrementAndGet()
            _sessionState.value = SessionState.Unauthenticated(reason)
        }
    }
