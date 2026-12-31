package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.session.SessionCoordinator
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.network.api.AuthenticatedAuthApi
import click.orbittodo.android.core.network.api.PublicAuthApi
import click.orbittodo.android.core.network.dto.ChangePasswordRequestDto
import click.orbittodo.android.core.network.dto.LoginRequestDto
import click.orbittodo.android.core.network.dto.LogoutRequestDto
import click.orbittodo.android.core.network.dto.RegisterRequestDto
import click.orbittodo.android.core.network.dto.UpdateInfoRequestDto
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthRepositoryImpl
    @Inject
    constructor(
        private val publicAuthApi: PublicAuthApi,
        private val authenticatedAuthApi: AuthenticatedAuthApi,
        private val tokenStore: TokenStore,
        private val sessionCoordinator: SessionCoordinator,
    ) : AuthRepository {
        override suspend fun login(
            email: String,
            password: String,
        ): AppResult<User> =
            execute {
                val response = publicAuthApi.login(LoginRequestDto(email = email, password = password))
                val user = response.user.toDomain()
                sessionCoordinator.establishSession(user = user, tokens = response.toTokens())
                user
            }

        override suspend fun register(
            name: String,
            email: String,
            password: String,
            dob: String,
            nationality: String?,
        ): AppResult<User> =
            execute {
                val response =
                    publicAuthApi.register(
                        RegisterRequestDto(
                            email = email,
                            password = password,
                            name = name,
                            dob = dob,
                            nationality = nationality,
                        ),
                    )
                val user = response.user.toDomain()
                sessionCoordinator.establishSession(user = user, tokens = response.toTokens())
                user
            }

        override suspend fun refreshProfile(): AppResult<User> =
            execute {
                val user = authenticatedAuthApi.getMe().toDomain()
                sessionCoordinator.syncUser(user)
                user
            }

        override suspend fun updateInfo(
            email: String?,
            name: String?,
            dob: String?,
            nationality: String?,
            avatarUrl: String?,
        ): AppResult<User> =
            execute {
                val response =
                    authenticatedAuthApi.updateInfo(
                        UpdateInfoRequestDto(
                            email = email,
                            name = name,
                            dob = dob,
                            nationality = nationality,
                            avatarUrl = avatarUrl,
                        ),
                    )
                val user = response.user.toDomain()
                sessionCoordinator.syncUser(user)
                user
            }

        override suspend fun changePassword(
            currentPassword: String,
            newPassword: String,
        ): AppResult<Unit> =
            execute {
                authenticatedAuthApi.changePassword(
                    ChangePasswordRequestDto(
                        currentPassword = currentPassword,
                        newPassword = newPassword,
                    ),
                )
            }

        @Suppress("TooGenericExceptionCaught", "SwallowedException")
        override suspend fun logout(): AppResult<Unit> {
            val refreshToken = tokenStore.readTokens()?.refreshToken
            return try {
                publicAuthApi.logout(LogoutRequestDto(refreshToken = refreshToken))
                AppResult.Success(Unit)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Throwable) {
                // Best-effort remote revoke; local session teardown always runs in finally.
                AppResult.Success(Unit)
            } finally {
                withContext(NonCancellable) {
                    sessionCoordinator.clearLocalSession(UnauthenticatedReason.LOGGED_OUT)
                }
            }
        }

        override suspend fun selfDelete(): AppResult<Unit> =
            execute {
                authenticatedAuthApi.selfDelete()
                sessionCoordinator.clearLocalSession(UnauthenticatedReason.ACCOUNT_DELETED)
            }

        @Suppress("TooGenericExceptionCaught")
        private suspend fun <T> execute(block: suspend () -> T): AppResult<T> =
            try {
                AppResult.Success(block())
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                AppResult.Failure(OrbitErrorMapper.fromThrowable(error))
            }
    }
