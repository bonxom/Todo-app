package click.orbittodo.android.core.data

import app.cash.turbine.test
import click.orbittodo.android.core.data.session.SessionCoordinatorImpl
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.SessionCacheCleaner
import click.orbittodo.android.core.datastore.WorkspaceCleanupStore
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserRole
import click.orbittodo.android.core.network.api.AuthenticatedAuthApi
import click.orbittodo.android.core.network.dto.ChangePasswordRequestDto
import click.orbittodo.android.core.network.dto.MessageResponseDto
import click.orbittodo.android.core.network.dto.UpdateInfoRequestDto
import click.orbittodo.android.core.network.dto.UpdateInfoResponseDto
import click.orbittodo.android.core.network.dto.UserDto
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException
import javax.inject.Provider

@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
class SessionCoordinatorTest {
    @Test
    fun bootstrapWithEmptyTokenStoreTransitionsToUnauthenticatedNone() =
        runTest {
            val tokenStore = LocalFakeTokenStore()
            val coordinator = createCoordinator(tokenStore = tokenStore)

            coordinator.sessionState.test {
                assertEquals(SessionState.Checking, awaitItem())
                coordinator.bootstrap()
                assertEquals(SessionState.Unauthenticated(UnauthenticatedReason.NONE), awaitItem())
                cancelAndIgnoreRemainingEvents()
            }
        }

    @Test
    fun bootstrapWithStoredTokensAndGetMeSuccessTransitionsToAuthenticated() =
        runTest {
            val tokenStore = LocalFakeTokenStore(initialTokens = sampleTokens())
            val api = LocalFakeAuthenticatedAuthApi(getMeResult = { sampleUserDto() })
            val coordinator = createCoordinator(tokenStore = tokenStore, api = api)

            coordinator.sessionState.test {
                assertEquals(SessionState.Checking, awaitItem())
                coordinator.bootstrap()
                val state = awaitItem()
                assertTrue(state is SessionState.Authenticated)
                val authenticated = state as SessionState.Authenticated
                assertEquals(sampleUser(), authenticated.user)
                assertEquals(0L, authenticated.sessionRevision)
                cancelAndIgnoreRemainingEvents()
            }
        }

    @Test
    fun bootstrapWithNetworkFailurePreservesTokensAndEmitsBootstrapError() =
        runTest {
            val tokens = sampleTokens()
            val tokenStore = LocalFakeTokenStore(initialTokens = tokens)
            val cleaner = LocalFakeCleaner()
            val api = LocalFakeAuthenticatedAuthApi(getMeResult = { throw IOException("offline") })
            val coordinator = createCoordinator(tokenStore = tokenStore, api = api, cleaners = setOf(cleaner))

            coordinator.bootstrap()

            val state = coordinator.sessionState.value
            assertTrue(state is SessionState.BootstrapError)
            assertTrue((state as SessionState.BootstrapError).error is OrbitError.Network)
            assertEquals(tokens, tokenStore.readTokens())
            assertEquals(0, cleaner.clearCount)
        }

    @Test
    fun bootstrapWithSessionRevokedRunsCleanersClearsTokensAndEmitsSessionRevoked() =
        runTest {
            val tokenStore = LocalFakeTokenStore(initialTokens = sampleTokens())
            val cleaner = LocalFakeCleaner()
            val api =
                LocalFakeAuthenticatedAuthApi(
                    getMeResult = {
                        throw httpException(
                            statusCode = 401,
                            body = """{"code":"${OrbitErrorCodes.AUTH_SESSION_REVOKED}","message":"revoked"}""",
                        )
                    },
                )
            val coordinator = createCoordinator(tokenStore = tokenStore, api = api, cleaners = setOf(cleaner))

            coordinator.bootstrap()

            assertEquals(
                SessionState.Unauthenticated(UnauthenticatedReason.SESSION_REVOKED),
                coordinator.sessionState.value,
            )
            assertNull(tokenStore.readTokens())
            assertEquals(1, cleaner.clearCount)
            assertEquals(1L, coordinator.currentSessionRevision())
        }

    @Test
    fun onTerminalAuthFailureRunsAllCleanersClearsTokensAndIncrementsRevision() =
        runTest {
            val tokenStore = LocalFakeTokenStore()
            val firstCleaner = LocalFakeCleaner(failOnClear = true)
            val secondCleaner = LocalFakeCleaner()
            val coordinator =
                createCoordinator(
                    tokenStore = tokenStore,
                    cleaners = setOf(firstCleaner, secondCleaner),
                )

            coordinator.establishSession(sampleUser(), sampleTokens())
            val establishedRevision = coordinator.currentSessionRevision()
            assertEquals(1L, establishedRevision)

            coordinator.onTerminalAuthFailure(establishedRevision, UnauthenticatedReason.SESSION_REVOKED)

            assertEquals(1, firstCleaner.clearCount)
            assertEquals(1, secondCleaner.clearCount)
            assertNull(tokenStore.readTokens())
            assertEquals(establishedRevision + 1L, coordinator.currentSessionRevision())
            assertEquals(
                SessionState.Unauthenticated(UnauthenticatedReason.SESSION_REVOKED),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun onTerminalAuthFailureWithStaleRevisionIsIgnored() =
        runTest {
            val tokens = sampleTokens()
            val tokenStore = LocalFakeTokenStore()
            val cleaner = LocalFakeCleaner()
            val coordinator = createCoordinator(tokenStore = tokenStore, cleaners = setOf(cleaner))

            coordinator.establishSession(sampleUser(), tokens)
            val currentRevision = coordinator.currentSessionRevision()

            coordinator.onTerminalAuthFailure(
                expectedRevision = currentRevision - 1L,
                reason = UnauthenticatedReason.SESSION_REVOKED,
            )

            assertEquals(0, cleaner.clearCount)
            assertEquals(tokens, tokenStore.readTokens())
            assertEquals(currentRevision, coordinator.currentSessionRevision())
            assertEquals(
                SessionState.Authenticated(sampleUser(), currentRevision),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun syncUserUpdatesUserWithoutChangingSessionRevision() =
        runTest {
            val coordinator = createCoordinator()
            coordinator.establishSession(sampleUser(), sampleTokens())
            val revisionBefore = coordinator.currentSessionRevision()
            val updated = sampleUser().copy(name = "Updated Orbit User")

            coordinator.syncUser(updated)

            assertEquals(revisionBefore, coordinator.currentSessionRevision())
            assertEquals(
                SessionState.Authenticated(updated, revisionBefore),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun commitIfCurrentRunsWriteForCurrentAuthenticatedSession() =
        runTest {
            val coordinator = createCoordinator()
            coordinator.establishSession(sampleUser(), sampleTokens())
            val session = WorkspaceSession(sampleUser().id, coordinator.currentSessionRevision())
            var writes = 0

            val committed =
                coordinator.commitIfCurrent(session) {
                    writes += 1
                }

            assertTrue(committed)
            assertEquals(1, writes)
        }

    @Test
    fun oldRevisionCannotCommitAfterSameUserSignsOutAndLogsBackIn() =
        runTest {
            val coordinator = createCoordinator()
            val user = sampleUser()
            coordinator.establishSession(user, sampleTokens())
            val original = WorkspaceSession(user.id, coordinator.currentSessionRevision())

            coordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)
            coordinator.establishSession(user, sampleTokens())
            val reloggedIn = WorkspaceSession(user.id, coordinator.currentSessionRevision())
            var staleWrites = 0

            val committed =
                coordinator.commitIfCurrent(original) {
                    staleWrites += 1
                }

            assertFalse(committed)
            assertEquals(0, staleWrites)
            assertNotEquals(original, reloggedIn)
        }

    @Test
    fun oldRevisionCannotCommitAfterAnotherUserLogsIn() =
        runTest {
            val coordinator = createCoordinator()
            val firstUser = sampleUser()
            coordinator.establishSession(firstUser, sampleTokens())
            val oldSession = WorkspaceSession(firstUser.id, coordinator.currentSessionRevision())

            coordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)
            val secondUser = sampleUser().copy(id = "user-2", email = "second@example.com")
            coordinator.establishSession(secondUser, sampleTokens())
            var writes = 0

            val committed =
                coordinator.commitIfCurrent(oldSession) {
                    writes += 1
                }

            assertFalse(committed)
            assertEquals(0, writes)
            assertEquals(
                SessionState.Authenticated(secondUser, coordinator.currentSessionRevision()),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun tokenRotationKeepsCurrentSessionCommittable() =
        runTest {
            val tokenStore = LocalFakeTokenStore()
            val coordinator = createCoordinator(tokenStore = tokenStore)
            coordinator.establishSession(sampleUser(), sampleTokens())
            val session = WorkspaceSession(sampleUser().id, coordinator.currentSessionRevision())

            tokenStore.saveTokens(AuthTokens(accessToken = "access-rotated", refreshToken = "refresh-rotated"))

            var writes = 0
            val committed =
                coordinator.commitIfCurrent(session) {
                    writes += 1
                }
            assertTrue(committed)
            assertEquals(1, writes)
            assertEquals(session.revision, coordinator.currentSessionRevision())
        }

    @Test
    fun terminalRevocationRejectsCommitFromRevokedRevision() =
        runTest {
            val coordinator = createCoordinator()
            coordinator.establishSession(sampleUser(), sampleTokens())
            val session = WorkspaceSession(sampleUser().id, coordinator.currentSessionRevision())

            coordinator.onTerminalAuthFailure(session.revision, UnauthenticatedReason.SESSION_REVOKED)
            var writes = 0

            val committed =
                coordinator.commitIfCurrent(session) {
                    writes += 1
                }

            assertFalse(committed)
            assertEquals(0, writes)
        }

    @Test
    fun teardownWaitsForInFlightCommitAndFencesLateWrite() =
        runTest {
            val cleaner = LocalFakeCleaner()
            val coordinator = createCoordinator(cleaners = setOf(cleaner))
            coordinator.establishSession(sampleUser(), sampleTokens())
            val session = WorkspaceSession(sampleUser().id, coordinator.currentSessionRevision())
            val writeStarted = CompletableDeferred<Unit>()
            val releaseWrite = CompletableDeferred<Unit>()
            var writeFinished = false

            val commit =
                async {
                    coordinator.commitIfCurrent(session) {
                        writeStarted.complete(Unit)
                        releaseWrite.await()
                        writeFinished = true
                    }
                }
            writeStarted.await()

            val teardown =
                async {
                    coordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)
                }
            runCurrent()
            assertEquals(0, cleaner.clearCount)
            assertFalse(writeFinished)

            releaseWrite.complete(Unit)
            assertTrue(commit.await())
            teardown.await()
            assertTrue(writeFinished)
            assertEquals(1, cleaner.clearCount)
        }

    @Test
    fun commitStartedDuringTeardownIsRejectedAfterRevisionAdvances() =
        runTest {
            val cleanerStarted = CompletableDeferred<Unit>()
            val releaseCleaner = CompletableDeferred<Unit>()
            val cleaner =
                LocalFakeCleaner(
                    onClear = {
                        cleanerStarted.complete(Unit)
                        releaseCleaner.await()
                    },
                )
            val coordinator = createCoordinator(cleaners = setOf(cleaner))
            coordinator.establishSession(sampleUser(), sampleTokens())
            val session = WorkspaceSession(sampleUser().id, coordinator.currentSessionRevision())

            val teardown =
                async {
                    coordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)
                }
            cleanerStarted.await()
            var writes = 0
            val commit =
                async {
                    coordinator.commitIfCurrent(session) {
                        writes += 1
                    }
                }
            runCurrent()
            releaseCleaner.complete(Unit)
            teardown.await()

            assertFalse(commit.await())
            assertEquals(0, writes)
        }

    @Test
    fun teardownMarksCleanupRequiredBeforeCleanersAndClearsOnlyAfterSuccess() =
        runTest {
            val cleanupStore = LocalFakeWorkspaceCleanupStore()
            val observedDuringClean = mutableListOf<Boolean>()
            val cleaner =
                LocalFakeCleaner(
                    onClear = {
                        observedDuringClean += cleanupStore.cleanupRequiredNow
                    },
                )
            val coordinator = createCoordinator(cleaners = setOf(cleaner), cleanupStore = cleanupStore)
            coordinator.establishSession(sampleUser(), sampleTokens())

            coordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)

            assertEquals(listOf(true), observedDuringClean)
            assertFalse(cleanupStore.cleanupRequiredNow)
            assertEquals(1, cleanupStore.clearCount)
        }

    @Test
    fun cleanerFailureKeepsCleanupFlagRequiredAndStillClearsTokens() =
        runTest {
            val cleanupStore = LocalFakeWorkspaceCleanupStore()
            val failingCleaner = LocalFakeCleaner(failOnClear = true)
            val secondCleaner = LocalFakeCleaner()
            val tokenStore = LocalFakeTokenStore()
            val coordinator =
                createCoordinator(
                    tokenStore = tokenStore,
                    cleaners = setOf(failingCleaner, secondCleaner),
                    cleanupStore = cleanupStore,
                )
            coordinator.establishSession(sampleUser(), sampleTokens())

            coordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)

            assertEquals(1, failingCleaner.clearCount)
            assertEquals(1, secondCleaner.clearCount)
            assertTrue(cleanupStore.cleanupRequiredNow)
            assertEquals(0, cleanupStore.clearCount)
            assertNull(tokenStore.readTokens())
            assertEquals(
                SessionState.Unauthenticated(UnauthenticatedReason.LOGGED_OUT),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun bootstrapRetriesPendingCleanupBeforeReadingCachedSession() =
        runTest {
            val cleanupStore = LocalFakeWorkspaceCleanupStore(initialRequired = true)
            val cleaner = LocalFakeCleaner()
            val coordinator = createCoordinator(cleaners = setOf(cleaner), cleanupStore = cleanupStore)

            coordinator.bootstrap()

            assertEquals(1, cleaner.clearCount)
            assertFalse(cleanupStore.cleanupRequiredNow)
            assertEquals(1, cleanupStore.clearCount)
            assertEquals(
                SessionState.Unauthenticated(UnauthenticatedReason.NONE),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun persistedCleanupFlagRetriesBeforeCacheReuseAfterRestart() =
        runTest {
            val cleanupStore = LocalFakeWorkspaceCleanupStore(initialRequired = true)
            val cleaner = LocalFakeCleaner()
            val tokenStore = LocalFakeTokenStore()
            val coordinator =
                createCoordinator(
                    tokenStore = tokenStore,
                    cleaners = setOf(cleaner),
                    cleanupStore = cleanupStore,
                )

            coordinator.establishSession(sampleUser(), sampleTokens())

            assertEquals(1, cleaner.clearCount)
            assertFalse(cleanupStore.cleanupRequiredNow)
            assertEquals(1, cleanupStore.clearCount)
            assertEquals(sampleTokens(), tokenStore.readTokens())
            assertTrue(coordinator.sessionState.value is SessionState.Authenticated)
        }

    @Test
    fun failedCleanupRetryDoesNotRetainNewTokensOrAuthenticate() =
        runTest {
            val cleanupStore = LocalFakeWorkspaceCleanupStore(initialRequired = true)
            val cleaner = LocalFakeCleaner(failOnClear = true)
            val tokenStore = LocalFakeTokenStore()
            val coordinator =
                createCoordinator(
                    tokenStore = tokenStore,
                    cleaners = setOf(cleaner),
                    cleanupStore = cleanupStore,
                )

            coordinator.establishSession(sampleUser(), sampleTokens())

            assertTrue(cleanupStore.cleanupRequiredNow)
            assertNull(tokenStore.readTokens())
            assertFalse(coordinator.sessionState.value is SessionState.Authenticated)
        }

    private fun createCoordinator(
        tokenStore: TokenStore = LocalFakeTokenStore(),
        api: AuthenticatedAuthApi = LocalFakeAuthenticatedAuthApi(),
        cleaners: Set<SessionCacheCleaner> = emptySet(),
        cleanupStore: WorkspaceCleanupStore = LocalFakeWorkspaceCleanupStore(),
    ): SessionCoordinatorImpl =
        SessionCoordinatorImpl(
            authenticatedAuthApiProvider = Provider { api },
            tokenStore = tokenStore,
            sessionCacheCleaners = cleaners,
            workspaceCleanupStore = cleanupStore,
        )

    private fun sampleUser(): User =
        User(
            id = "user-1",
            email = "orbit@example.com",
            name = "Orbit User",
            dob = "1995-04-12",
            nationality = "VN",
            role = UserRole.USER,
        )

    private fun sampleUserDto(): UserDto =
        UserDto(
            id = "user-1",
            email = "orbit@example.com",
            name = "Orbit User",
            dob = "1995-04-12",
            nationality = "VN",
            role = "USER",
        )

    private fun sampleTokens(): AuthTokens =
        AuthTokens(
            accessToken = "access-token",
            refreshToken = "refresh-token",
        )

    private fun httpException(
        statusCode: Int,
        body: String,
    ): HttpException =
        HttpException(
            Response.error<Unit>(
                statusCode,
                body.toResponseBody("application/json".toMediaType()),
            ),
        )

    private class LocalFakeTokenStore(
        initialTokens: AuthTokens? = null,
    ) : TokenStore {
        private var stored: AuthTokens? = initialTokens

        override suspend fun readTokens(): AuthTokens? = stored

        override suspend fun saveTokens(tokens: AuthTokens) {
            stored = tokens
        }

        override suspend fun clearTokens() {
            stored = null
        }
    }

    private class LocalFakeCleaner(
        private val failOnClear: Boolean = false,
        private val onClear: suspend () -> Unit = {},
    ) : SessionCacheCleaner {
        var clearCount: Int = 0
            private set

        override suspend fun clear() {
            clearCount += 1
            onClear()
            if (failOnClear) {
                error("cleaner failure")
            }
        }
    }

    private class LocalFakeWorkspaceCleanupStore(
        initialRequired: Boolean = false,
    ) : WorkspaceCleanupStore {
        private val required = MutableStateFlow(initialRequired)
        override val cleanupRequired: Flow<Boolean> = required
        val clearCount: Int
            get() = clearCalls
        private var clearCalls = 0

        override suspend fun markCleanupRequired() {
            required.value = true
        }

        override suspend fun clearCleanupRequired() {
            clearCalls += 1
            required.value = false
        }

        val cleanupRequiredNow: Boolean
            get() = required.value
    }

    private class LocalFakeAuthenticatedAuthApi(
        private val getMeResult: suspend () -> UserDto = { error("Not stubbed") },
    ) : AuthenticatedAuthApi {
        override suspend fun getMe(): UserDto = getMeResult()

        override suspend fun updateInfo(body: UpdateInfoRequestDto): UpdateInfoResponseDto = error("Not stubbed")

        override suspend fun changePassword(body: ChangePasswordRequestDto): MessageResponseDto = error("Not stubbed")

        override suspend fun selfDelete(): MessageResponseDto = error("Not stubbed")
    }
}
