package click.orbittodo.android.core.network.auth

import click.orbittodo.android.core.common.JwtExpiryParser
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.runBlocking
import okhttp3.Interceptor
import okhttp3.Response
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthInterceptor
    @Inject
    constructor(
        private val tokenStore: TokenStore,
        private val tokenRefresher: TokenRefresher,
        private val sessionEventSink: SessionEventSink,
        private val timeProvider: TimeProvider,
    ) : Interceptor {
        override fun intercept(chain: Interceptor.Chain): Response {
            val originalRequest = chain.request()
            val revision = sessionEventSink.currentSessionRevision()
            val accessToken = resolveAccessToken(revision)

            val requestBuilder =
                originalRequest
                    .newBuilder()
                    .tag(RequestSessionTag::class.java, RequestSessionTag(revision = revision))

            if (!accessToken.isNullOrBlank()) {
                requestBuilder.header(AUTHORIZATION_HEADER, "$BEARER_PREFIX$accessToken")
            }

            return chain.proceed(requestBuilder.build())
        }

        private fun resolveAccessToken(revision: Long): String? =
            runBlocking {
                val stored = tokenStore.readTokens() ?: return@runBlocking null
                if (JwtExpiryParser.isExpiringWithin(stored.accessToken, timeProvider.nowEpochMillis())) {
                    when (
                        val outcome =
                            tokenRefresher.refreshIfNeeded(
                                failedAccessToken = null,
                                expectedRevision = revision,
                            )
                    ) {
                        is RefreshOutcome.Refreshed -> outcome.accessToken
                        else -> stored.accessToken
                    }
                } else {
                    stored.accessToken
                }
            }

        companion object {
            internal const val AUTHORIZATION_HEADER = "Authorization"
            internal const val BEARER_PREFIX = "Bearer "
        }
    }
