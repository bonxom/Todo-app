package click.orbittodo.android.core.network.auth

import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import kotlinx.coroutines.runBlocking
import okhttp3.Authenticator
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class TokenRefreshAuthenticator
    @Inject
    constructor(
        private val tokenRefresher: TokenRefresher,
        private val sessionEventSink: SessionEventSink,
    ) : Authenticator {
        override fun authenticate(
            route: Route?,
            response: Response,
        ): Request? {
            val errorCode = extractErrorCode(response)
            if (isCurrentPasswordIncorrectOnChangePassword(errorCode, response)) {
                return null
            }

            val tag = response.request.tag(RequestSessionTag::class.java)
            val expectedRevision = tag?.revision ?: sessionEventSink.currentSessionRevision()

            val terminalReason = detectTerminalReason(errorCode, tag, response)
            if (terminalReason != null) {
                runBlocking {
                    sessionEventSink.onTerminalAuthFailure(
                        expectedRevision = expectedRevision,
                        reason = terminalReason,
                    )
                }
                return null
            }

            val failedToken =
                response.request
                    .header(AuthInterceptor.AUTHORIZATION_HEADER)
                    ?.removePrefix(AuthInterceptor.BEARER_PREFIX)
                    ?.trim()
                    ?.takeIf { it.isNotEmpty() }

            val outcome =
                runBlocking {
                    tokenRefresher.refreshIfNeeded(
                        failedAccessToken = failedToken,
                        expectedRevision = expectedRevision,
                    )
                }

            return if (outcome is RefreshOutcome.Refreshed) {
                response.request
                    .newBuilder()
                    .header(
                        AuthInterceptor.AUTHORIZATION_HEADER,
                        "${AuthInterceptor.BEARER_PREFIX}${outcome.accessToken}",
                    )
                    .tag(
                        RequestSessionTag::class.java,
                        RequestSessionTag(revision = expectedRevision, hasRetried = true),
                    )
                    .build()
            } else {
                null
            }
        }

        private fun isCurrentPasswordIncorrectOnChangePassword(
            errorCode: String?,
            response: Response,
        ): Boolean =
            errorCode == OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT &&
                response.request.url.encodedPath.endsWith(CHANGE_PASSWORD_PATH)

        private fun detectTerminalReason(
            errorCode: String?,
            tag: RequestSessionTag?,
            response: Response,
        ): UnauthenticatedReason? =
            when {
                errorCode == OrbitErrorCodes.AUTH_SESSION_REVOKED -> UnauthenticatedReason.SESSION_REVOKED
                tag?.hasRetried == true || priorResponseCount(response) >= MAX_RESPONSE_COUNT ->
                    UnauthenticatedReason.SESSION_EXPIRED
                else -> null
            }

        private fun extractErrorCode(response: Response): String? {
            val rawBody =
                try {
                    response.peekBody(MAX_PEEK_BYTES).string()
                } catch (_: IOException) {
                    null
                }
            return OrbitErrorMapper.parseErrorCode(rawBody)
        }

        private fun priorResponseCount(response: Response): Int {
            var count = 1
            var current = response.priorResponse
            while (current != null) {
                count += 1
                current = current.priorResponse
            }
            return count
        }

        companion object {
            private const val MAX_PEEK_BYTES = 8_192L
            private const val MAX_RESPONSE_COUNT = 2
            private const val CHANGE_PASSWORD_PATH = "/api/auth/change-password"
        }
    }
