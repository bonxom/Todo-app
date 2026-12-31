package click.orbittodo.android.core.network.auth

import click.orbittodo.android.core.common.JwtExpiryParser
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.network.api.PublicAuthApi
import click.orbittodo.android.core.network.dto.RefreshTokenRequestDto
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.SerializationException
import retrofit2.HttpException
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

sealed interface RefreshOutcome {
    data class Refreshed(val accessToken: String) : RefreshOutcome

    data class TerminalFailure(val reason: UnauthenticatedReason) : RefreshOutcome

    data class TransientFailure(val error: OrbitError) : RefreshOutcome

    data object StaleSession : RefreshOutcome
}

@Singleton
class TokenRefresher
    @Inject
    constructor(
        private val tokenStore: TokenStore,
        private val publicAuthApi: PublicAuthApi,
        private val sessionEventSink: SessionEventSink,
        private val timeProvider: TimeProvider,
    ) {
        private val mutex = Mutex()

        suspend fun refreshIfNeeded(
            failedAccessToken: String?,
            expectedRevision: Long,
        ): RefreshOutcome =
            mutex.withLock {
                if (sessionEventSink.currentSessionRevision() != expectedRevision) {
                    return@withLock RefreshOutcome.StaleSession
                }

                val stored =
                    tokenStore.readTokens()
                        ?: return@withLock RefreshOutcome.TerminalFailure(UnauthenticatedReason.SESSION_EXPIRED)

                val reusableToken = findReusableAccessToken(stored, failedAccessToken)
                if (reusableToken != null) {
                    return@withLock RefreshOutcome.Refreshed(reusableToken)
                }

                performRefresh(stored = stored, expectedRevision = expectedRevision)
            }

        private fun findReusableAccessToken(
            stored: AuthTokens,
            failedAccessToken: String?,
        ): String? {
            val isFresh = !JwtExpiryParser.isExpiringWithin(stored.accessToken, timeProvider.nowEpochMillis())
            val alreadyRotated = failedAccessToken != null && stored.accessToken != failedAccessToken && isFresh
            val proactiveNotNeeded = failedAccessToken == null && isFresh
            return if (alreadyRotated || proactiveNotNeeded) stored.accessToken else null
        }

        private suspend fun performRefresh(
            stored: AuthTokens,
            expectedRevision: Long,
        ): RefreshOutcome =
            try {
                val response = publicAuthApi.refresh(RefreshTokenRequestDto(refreshToken = stored.refreshToken))
                val rotated = response.toTokens()
                persistRotatedTokens(
                    previousRefreshToken = stored.refreshToken,
                    rotated = rotated,
                    expectedRevision = expectedRevision,
                )
            } catch (error: HttpException) {
                handleHttpFailure(error = error, expectedRevision = expectedRevision)
            } catch (error: IOException) {
                RefreshOutcome.TransientFailure(OrbitErrorMapper.fromThrowable(error))
            } catch (error: SerializationException) {
                RefreshOutcome.TransientFailure(OrbitErrorMapper.fromThrowable(error))
            } catch (error: IllegalStateException) {
                RefreshOutcome.TransientFailure(OrbitErrorMapper.fromThrowable(error))
            }

        private suspend fun persistRotatedTokens(
            previousRefreshToken: String,
            rotated: AuthTokens,
            expectedRevision: Long,
        ): RefreshOutcome {
            if (sessionEventSink.currentSessionRevision() != expectedRevision) {
                return RefreshOutcome.StaleSession
            }
            val currentStored = tokenStore.readTokens()
            if (currentStored?.refreshToken != previousRefreshToken) {
                return RefreshOutcome.StaleSession
            }
            tokenStore.saveTokens(rotated)
            return RefreshOutcome.Refreshed(rotated.accessToken)
        }

        private suspend fun handleHttpFailure(
            error: HttpException,
            expectedRevision: Long,
        ): RefreshOutcome {
            if (error.code() != HTTP_UNAUTHORIZED && error.code() != HTTP_FORBIDDEN) {
                return RefreshOutcome.TransientFailure(OrbitErrorMapper.fromThrowable(error))
            }

            val rawBody =
                try {
                    error.response()?.errorBody()?.string()
                } catch (_: IOException) {
                    null
                }
            val errorCode = OrbitErrorMapper.parseErrorCode(rawBody)
            val reason =
                if (errorCode == OrbitErrorCodes.AUTH_SESSION_REVOKED) {
                    UnauthenticatedReason.SESSION_REVOKED
                } else {
                    UnauthenticatedReason.SESSION_EXPIRED
                }
            sessionEventSink.onTerminalAuthFailure(expectedRevision = expectedRevision, reason = reason)
            return RefreshOutcome.TerminalFailure(reason)
        }

        companion object {
            private const val HTTP_UNAUTHORIZED = 401
            private const val HTTP_FORBIDDEN = 403
        }
    }
