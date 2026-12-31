package click.orbittodo.android.core.data.session

import click.orbittodo.android.core.database.SessionCacheCleaner
import click.orbittodo.android.core.datastore.WorkspaceCleanupStore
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
import kotlinx.coroutines.flow.first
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
        private val workspaceCleanupStore: WorkspaceCleanupStore,
    ) : SessionCoordinator,
        SessionEventSink {
        private val _sessionState = MutableStateFlow<SessionState>(SessionState.Checking)
        override val sessionState: StateFlow<SessionState> = _sessionState.asStateFlow()

        private val sessionRevision = AtomicLong(0L)
        private val teardownMutex = Mutex()
        private var pendingCleanupInMemory = false

        @Suppress("TooGenericExceptionCaught")
        override suspend fun bootstrap() {
            val revision = prepareBootstrapRevision() ?: return

            val tokens =
                try {
                    tokenStore.readTokens()
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Throwable) {
                    handleBootstrapError(revision = revision, error = error)
                    return
                }
            if (tokens == null) {
                teardownMutex.withLock {
                    if (sessionRevision.get() == revision) {
                        _sessionState.value = SessionState.Unauthenticated(UnauthenticatedReason.NONE)
                    }
                }
                return
            }

            try {
                val user = authenticatedAuthApiProvider.get().getMe().toDomain()
                completeBootstrap(revision = revision, user = user)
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
                if (!ensureCleanupCompleteLocked()) {
                    failClosedCleanupLocked()
                    return@withLock
                }
                saveTokensOrFailClosedLocked(tokens)
                val newRevision = sessionRevision.incrementAndGet()
                _sessionState.value = SessionState.Authenticated(user = user, sessionRevision = newRevision)
            }
        }

        override fun syncUser(user: User) {
            _sessionState.update { current ->
                if (current is SessionState.Authenticated && current.user.id == user.id) {
                    current.copy(user = user)
                } else {
                    current
                }
            }
        }

        override fun currentSessionRevision(): Long = sessionRevision.get()

        internal suspend fun commitIfCurrent(
            session: WorkspaceSession,
            write: suspend () -> Unit,
        ): Boolean =
            teardownMutex.withLock {
                if (!isCurrentSessionLocked(session)) {
                    return@withLock false
                }
                write()
                true
            }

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

        private suspend fun prepareBootstrapRevision(): Long? =
            teardownMutex.withLock {
                val currentRevision = sessionRevision.get()
                _sessionState.value = SessionState.Checking
                if (!ensureCleanupCompleteLocked()) {
                    failClosedCleanupLocked()
                    return@withLock null
                }
                currentRevision
            }

        private suspend fun completeBootstrap(
            revision: Long,
            user: User,
        ) {
            teardownMutex.withLock {
                if (sessionRevision.get() != revision) {
                    return@withLock
                }
                if (!ensureCleanupCompleteLocked()) {
                    failClosedCleanupLocked()
                } else {
                    _sessionState.value = SessionState.Authenticated(user = user, sessionRevision = revision)
                }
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
                    teardownMutex.withLock {
                        if (sessionRevision.get() == revision) {
                            _sessionState.value = SessionState.BootstrapError(mapped)
                        }
                    }
            }
        }

        private suspend fun clearSessionLocked(reason: UnauthenticatedReason) {
            pendingCleanupInMemory = true
            runBestEffort { workspaceCleanupStore.markCleanupRequired() }
            sessionRevision.incrementAndGet()
            runBestEffort { tokenStore.clearTokens() }
            _sessionState.value = SessionState.Unauthenticated(reason)

            val allCleanersSucceeded = runAllCleanersLocked()
            if (allCleanersSucceeded && runBestEffort { workspaceCleanupStore.clearCleanupRequired() }) {
                pendingCleanupInMemory = false
            }
        }

        private suspend fun ensureCleanupCompleteLocked(): Boolean {
            if (!isCleanupRequiredFailClosedLocked()) {
                return true
            }
            pendingCleanupInMemory = true
            if (!runAllCleanersLocked()) {
                return false
            }
            val cleared = runBestEffort { workspaceCleanupStore.clearCleanupRequired() }
            if (cleared) {
                pendingCleanupInMemory = false
            }
            return cleared
        }

        private suspend fun failClosedCleanupLocked() {
            runBestEffort { tokenStore.clearTokens() }
            sessionRevision.incrementAndGet()
            _sessionState.value = SessionState.BootstrapError(OrbitError.Unknown(CLEANUP_FAILED_MESSAGE))
        }

        @Suppress("TooGenericExceptionCaught")
        private suspend fun saveTokensOrFailClosedLocked(tokens: AuthTokens) {
            try {
                tokenStore.saveTokens(tokens)
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                runBestEffort { tokenStore.clearTokens() }
                sessionRevision.incrementAndGet()
                if (_sessionState.value is SessionState.Authenticated) {
                    _sessionState.value = SessionState.Unauthenticated(UnauthenticatedReason.NONE)
                }
                throw error
            }
        }

        private suspend fun isCurrentSessionLocked(session: WorkspaceSession): Boolean {
            val currentSession = WorkspaceSession.fromSessionState(_sessionState.value)
            if (currentSession != session || sessionRevision.get() != session.revision) {
                return false
            }
            return !isCleanupRequiredFailClosedLocked()
        }

        @Suppress("TooGenericExceptionCaught", "SwallowedException")
        private suspend fun isCleanupRequiredFailClosedLocked(): Boolean {
            if (pendingCleanupInMemory) {
                return true
            }
            return try {
                workspaceCleanupStore.cleanupRequired.first()
            } catch (error: CancellationException) {
                throw error
            } catch (_: Throwable) {
                pendingCleanupInMemory = true
                true
            }
        }

        private suspend fun runAllCleanersLocked(): Boolean {
            var allSucceeded = true
            sessionCacheCleaners.forEach { cleaner ->
                if (!runBestEffort { cleaner.clear() }) {
                    allSucceeded = false
                }
            }
            return allSucceeded
        }

        @Suppress("TooGenericExceptionCaught", "SwallowedException")
        private suspend fun runBestEffort(action: suspend () -> Unit): Boolean =
            try {
                action()
                true
            } catch (error: CancellationException) {
                throw error
            } catch (_: Throwable) {
                false
            }

        private companion object {
            const val CLEANUP_FAILED_MESSAGE = "Failed to clear cached workspace data."
        }
    }
