package click.orbittodo.android.core.data

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.AuthRepositoryImpl
import click.orbittodo.android.core.data.session.SessionCoordinator
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.SessionState
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserRole
import click.orbittodo.android.core.network.api.AuthenticatedAuthApi
import click.orbittodo.android.core.network.api.PublicAuthApi
import click.orbittodo.android.core.network.dto.AuthSessionResponseDto
import click.orbittodo.android.core.network.dto.ChangePasswordRequestDto
import click.orbittodo.android.core.network.dto.LoginRequestDto
import click.orbittodo.android.core.network.dto.LogoutRequestDto
import click.orbittodo.android.core.network.dto.MessageResponseDto
import click.orbittodo.android.core.network.dto.RefreshResponseDto
import click.orbittodo.android.core.network.dto.RefreshTokenRequestDto
import click.orbittodo.android.core.network.dto.RegisterRequestDto
import click.orbittodo.android.core.network.dto.UpdateInfoRequestDto
import click.orbittodo.android.core.network.dto.UpdateInfoResponseDto
import click.orbittodo.android.core.network.dto.UserDto
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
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

class AuthRepositoryImplTest {
    @Test
    fun loginSavesTokensAndEstablishesAuthenticatedSession() =
        runTest {
            val tokenStore = LocalTokenStore()
            val coordinator = LocalSessionCoordinator(tokenStore)
            val publicApi =
                LocalPublicAuthApi(
                    onLogin = {
                        AuthSessionResponseDto(
                            user = sampleUserDto(),
                            accessToken = "access-1",
                            refreshToken = "refresh-1",
                        )
                    },
                )
            val repository = AuthRepositoryImpl(publicApi, LocalAuthenticatedAuthApi(), tokenStore, coordinator)

            val result = repository.login("orbit@example.com", "secret123")

            assertEquals(AppResult.Success(sampleUser()), result)
            assertEquals(AuthTokens("access-1", "refresh-1"), tokenStore.readTokens())
            assertTrue(coordinator.sessionState.value is SessionState.Authenticated)
        }

    @Test
    fun registerPassesOptionalNationalityAndEstablishesSession() =
        runTest {
            val tokenStore = LocalTokenStore()
            val coordinator = LocalSessionCoordinator(tokenStore)
            var capturedRequest: RegisterRequestDto? = null
            val publicApi =
                LocalPublicAuthApi(
                    onRegister = { request ->
                        capturedRequest = request
                        AuthSessionResponseDto(
                            user = sampleUserDto().copy(nationality = request.nationality),
                            accessToken = "access-2",
                            refreshToken = "refresh-2",
                        )
                    },
                )
            val repository = AuthRepositoryImpl(publicApi, LocalAuthenticatedAuthApi(), tokenStore, coordinator)

            val result =
                repository.register(
                    name = "Orbit User",
                    email = "orbit@example.com",
                    password = "secret123",
                    dob = "1995-04-12",
                    nationality = "VN",
                )

            assertEquals(
                RegisterRequestDto(
                    email = "orbit@example.com",
                    password = "secret123",
                    name = "Orbit User",
                    dob = "1995-04-12",
                    nationality = "VN",
                ),
                capturedRequest,
            )
            assertEquals(AppResult.Success(sampleUser()), result)
            assertEquals(AuthTokens("access-2", "refresh-2"), tokenStore.readTokens())
        }

    @Test
    fun logoutCallsEndpointAndClearsLocalSessionEvenWhenNetworkThrows() =
        runTest {
            val tokens = AuthTokens("access-1", "refresh-1")
            val tokenStore = LocalTokenStore(tokens)
            val coordinator = LocalSessionCoordinator(tokenStore)
            coordinator.establishSession(sampleUser(), tokens)
            var capturedLogout: LogoutRequestDto? = null
            val publicApi =
                LocalPublicAuthApi(
                    onLogout = { request ->
                        capturedLogout = request
                        throw IOException("network down")
                    },
                )
            val repository = AuthRepositoryImpl(publicApi, LocalAuthenticatedAuthApi(), tokenStore, coordinator)

            repository.logout()

            assertEquals(LogoutRequestDto(refreshToken = "refresh-1"), capturedLogout)
            assertNull(tokenStore.readTokens())
            assertEquals(
                SessionState.Unauthenticated(UnauthenticatedReason.LOGGED_OUT),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun selfDeleteClearsLocalSessionOnSuccessAndKeepsSessionOnForbidden() =
        runTest {
            val tokens = AuthTokens("access-1", "refresh-1")
            val tokenStore = LocalTokenStore(tokens)
            val coordinator = LocalSessionCoordinator(tokenStore)
            coordinator.establishSession(sampleUser(), tokens)

            val forbiddenRepository =
                AuthRepositoryImpl(
                    publicAuthApi = LocalPublicAuthApi(),
                    authenticatedAuthApi =
                        LocalAuthenticatedAuthApi(
                            onSelfDelete = {
                                throw httpException(
                                    statusCode = 403,
                                    body =
                                        """{"code":"${OrbitErrorCodes.AUTH_FORBIDDEN}",""" +
                                            """"message":"Admin cannot self delete"}""",
                                )
                            },
                        ),
                    tokenStore = tokenStore,
                    sessionCoordinator = coordinator,
                )

            val forbiddenResult = forbiddenRepository.selfDelete()
            assertTrue(forbiddenResult is AppResult.Failure)
            assertTrue((forbiddenResult as AppResult.Failure).error is OrbitError.Forbidden)
            assertTrue(coordinator.sessionState.value is SessionState.Authenticated)

            val successRepository =
                AuthRepositoryImpl(
                    publicAuthApi = LocalPublicAuthApi(),
                    authenticatedAuthApi =
                        LocalAuthenticatedAuthApi(onSelfDelete = { MessageResponseDto("deleted") }),
                    tokenStore = tokenStore,
                    sessionCoordinator = coordinator,
                )

            val successResult = successRepository.selfDelete()
            assertEquals(AppResult.Success(Unit), successResult)
            assertNull(tokenStore.readTokens())
            assertEquals(
                SessionState.Unauthenticated(UnauthenticatedReason.ACCOUNT_DELETED),
                coordinator.sessionState.value,
            )
        }

    @Test
    fun changePasswordWithUser0003ReturnsUnauthorizedFailureWithoutClearingSession() =
        runTest {
            val tokens = AuthTokens("access-1", "refresh-1")
            val tokenStore = LocalTokenStore(tokens)
            val coordinator = LocalSessionCoordinator(tokenStore)
            coordinator.establishSession(sampleUser(), tokens)
            val repository =
                AuthRepositoryImpl(
                    publicAuthApi = LocalPublicAuthApi(),
                    authenticatedAuthApi =
                        LocalAuthenticatedAuthApi(
                            onChangePassword = {
                                throw httpException(
                                    statusCode = 401,
                                    body =
                                        """{"code":"${OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT}",""" +
                                            """"message":"Current password is incorrect"}""",
                                )
                            },
                        ),
                    tokenStore = tokenStore,
                    sessionCoordinator = coordinator,
                )

            val result = repository.changePassword("wrong", "newPass123")

            assertTrue(result is AppResult.Failure)
            val error = (result as AppResult.Failure).error
            assertTrue(error is OrbitError.Unauthorized)
            assertEquals(OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT, error.serverCode)
            assertEquals(tokens, tokenStore.readTokens())
            assertTrue(coordinator.sessionState.value is SessionState.Authenticated)
        }

    @Test
    fun updateInfoCallsSyncUserOnSuccess() =
        runTest {
            val tokenStore = LocalTokenStore()
            val coordinator = LocalSessionCoordinator(tokenStore)
            coordinator.establishSession(sampleUser(), AuthTokens("access-1", "refresh-1"))
            val updatedDto = sampleUserDto().copy(name = "Renamed User")
            val repository =
                AuthRepositoryImpl(
                    publicAuthApi = LocalPublicAuthApi(),
                    authenticatedAuthApi =
                        LocalAuthenticatedAuthApi(
                            onUpdateInfo = { UpdateInfoResponseDto(user = updatedDto) },
                        ),
                    tokenStore = tokenStore,
                    sessionCoordinator = coordinator,
                )

            val result = repository.updateInfo(name = "Renamed User")

            assertEquals(AppResult.Success(updatedDto.toDomain()), result)
            assertEquals(listOf(updatedDto.toDomain()), coordinator.syncedUsers)
        }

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

    private class LocalTokenStore(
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

    private class LocalSessionCoordinator(
        private val tokenStore: TokenStore,
    ) : SessionCoordinator {
        private val _sessionState = MutableStateFlow<SessionState>(SessionState.Checking)
        override val sessionState: StateFlow<SessionState> = _sessionState.asStateFlow()
        private var revision = 0L
        val syncedUsers = mutableListOf<User>()

        override suspend fun bootstrap() = Unit

        override suspend fun establishSession(
            user: User,
            tokens: AuthTokens,
        ) {
            tokenStore.saveTokens(tokens)
            revision += 1L
            _sessionState.value = SessionState.Authenticated(user, revision)
        }

        override fun syncUser(user: User) {
            syncedUsers += user
            val current = _sessionState.value
            if (current is SessionState.Authenticated) {
                _sessionState.value = current.copy(user = user)
            }
        }

        override suspend fun clearLocalSession(reason: UnauthenticatedReason) {
            tokenStore.clearTokens()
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

    private class LocalPublicAuthApi(
        private val onLogin: suspend (LoginRequestDto) -> AuthSessionResponseDto = { error("Not stubbed") },
        private val onRegister: suspend (RegisterRequestDto) -> AuthSessionResponseDto = { error("Not stubbed") },
        private val onLogout: suspend (LogoutRequestDto) -> MessageResponseDto = { MessageResponseDto("ok") },
    ) : PublicAuthApi {
        override suspend fun login(body: LoginRequestDto): AuthSessionResponseDto = onLogin(body)

        override suspend fun register(body: RegisterRequestDto): AuthSessionResponseDto = onRegister(body)

        override suspend fun refresh(body: RefreshTokenRequestDto): RefreshResponseDto = error("Not stubbed")

        override suspend fun logout(body: LogoutRequestDto): MessageResponseDto = onLogout(body)
    }

    private class LocalAuthenticatedAuthApi(
        private val onUpdateInfo: suspend (UpdateInfoRequestDto) -> UpdateInfoResponseDto = { error("Not stubbed") },
        private val onChangePassword: suspend (ChangePasswordRequestDto) -> MessageResponseDto = {
            error("Not stubbed")
        },
        private val onSelfDelete: suspend () -> MessageResponseDto = { error("Not stubbed") },
    ) : AuthenticatedAuthApi {
        override suspend fun getMe(): UserDto = error("Not stubbed")

        override suspend fun updateInfo(body: UpdateInfoRequestDto): UpdateInfoResponseDto = onUpdateInfo(body)

        override suspend fun changePassword(body: ChangePasswordRequestDto): MessageResponseDto = onChangePassword(body)

        override suspend fun selfDelete(): MessageResponseDto = onSelfDelete()
    }
}
