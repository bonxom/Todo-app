package click.orbittodo.android.core.data

import app.cash.turbine.test
import click.orbittodo.android.core.data.session.SessionCoordinatorImpl
import click.orbittodo.android.core.database.SessionCacheCleaner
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
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException
import javax.inject.Provider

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

    private fun createCoordinator(
        tokenStore: TokenStore = LocalFakeTokenStore(),
        api: AuthenticatedAuthApi = LocalFakeAuthenticatedAuthApi(),
        cleaners: Set<SessionCacheCleaner> = emptySet(),
    ): SessionCoordinatorImpl =
        SessionCoordinatorImpl(
            authenticatedAuthApiProvider = Provider { api },
            tokenStore = tokenStore,
            sessionCacheCleaners = cleaners,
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
    ) : SessionCacheCleaner {
        var clearCount: Int = 0
            private set

        override suspend fun clear() {
            clearCount += 1
            if (failOnClear) {
                error("cleaner failure")
            }
        }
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
