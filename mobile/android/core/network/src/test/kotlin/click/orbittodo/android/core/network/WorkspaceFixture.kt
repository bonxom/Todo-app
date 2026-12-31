package click.orbittodo.android.core.network

import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.network.api.PublicAuthApi
import click.orbittodo.android.core.network.api.WorkspaceApi
import click.orbittodo.android.core.network.auth.AuthInterceptor
import click.orbittodo.android.core.network.auth.RequestSessionTag
import click.orbittodo.android.core.network.auth.SessionEventSink
import click.orbittodo.android.core.network.auth.TokenRefreshAuthenticator
import click.orbittodo.android.core.network.auth.TokenRefresher
import click.orbittodo.android.core.network.di.NetworkModule
import click.orbittodo.android.core.network.dto.OrbitJson
import click.orbittodo.android.core.network.logging.SensitiveLogRedactor
import click.orbittodo.android.core.security.TokenStore
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.Assert.assertEquals
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.time.Instant
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong

internal class WorkspaceFixture {
    val server: MockWebServer = MockWebServer()
    val tokenStore: InMemoryTokenStore = InMemoryTokenStore()
    val sessionSink: RecordingSessionEventSink = RecordingSessionEventSink(initialRevision = 1L)
    val tag: RequestSessionTag = RequestSessionTag(revision = 1L)
    val api: WorkspaceApi

    init {
        server.start()

        val timeProvider = FakeTimeProvider(nowMillis = INITIAL_NOW_MILLIS)
        val converterFactory = OrbitJson.asConverterFactory(APPLICATION_JSON.toMediaType())

        val publicAuthApi =
            Retrofit.Builder()
                .baseUrl(server.url("/"))
                .client(OkHttpClient.Builder().build())
                .addConverterFactory(converterFactory)
                .build()
                .create(PublicAuthApi::class.java)

        val tokenRefresher =
            TokenRefresher(
                tokenStore = tokenStore,
                publicAuthApi = publicAuthApi,
                sessionEventSink = sessionSink,
                timeProvider = timeProvider,
            )
        val client =
            NetworkModule.provideAuthenticatedOkHttpClient(
                authInterceptor =
                    AuthInterceptor(
                        tokenStore = tokenStore,
                        tokenRefresher = tokenRefresher,
                        sessionEventSink = sessionSink,
                        timeProvider = timeProvider,
                    ),
                tokenRefreshAuthenticator =
                    TokenRefreshAuthenticator(
                        tokenRefresher = tokenRefresher,
                        sessionEventSink = sessionSink,
                    ),
                sensitiveLogRedactor = SensitiveLogRedactor(isDevBuild = false),
            )

        api =
            Retrofit.Builder()
                .baseUrl(server.url("/"))
                .client(client)
                .addConverterFactory(converterFactory)
                .build()
                .create(WorkspaceApi::class.java)
    }

    fun shutdown() {
        server.shutdown()
    }

    fun takeRequest(): RecordedRequest =
        checkNotNull(server.takeRequest(TAKE_REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
            "Expected MockWebServer to record a request within $TAKE_REQUEST_TIMEOUT_SECONDS seconds"
        }

    fun assertJsonBody(
        expected: String,
        request: RecordedRequest,
    ) {
        assertEquals(
            OrbitJson.parseToJsonElement(expected),
            OrbitJson.parseToJsonElement(request.body.readUtf8()),
        )
    }

    class InMemoryTokenStore : TokenStore {
        @Volatile
        private var tokens: AuthTokens? = null

        override suspend fun readTokens(): AuthTokens? = tokens

        override suspend fun saveTokens(tokens: AuthTokens) {
            this.tokens = tokens
        }

        override suspend fun clearTokens() {
            tokens = null
        }
    }

    class RecordingSessionEventSink(initialRevision: Long) : SessionEventSink {
        private val revision = AtomicLong(initialRevision)

        fun setRevision(newRevision: Long) {
            revision.set(newRevision)
        }

        override fun currentSessionRevision(): Long = revision.get()

        override suspend fun onTerminalAuthFailure(
            expectedRevision: Long,
            reason: UnauthenticatedReason,
        ) = Unit
    }

    private class FakeTimeProvider(private val nowMillis: Long) : TimeProvider {
        override fun nowEpochMillis(): Long = nowMillis

        override fun defaultZoneId(): String = "UTC"
    }

    companion object {
        const val APPLICATION_JSON = "application/json"
        val START: Instant = Instant.parse("2026-12-31T01:00:00Z")
        val DUE: Instant = Instant.parse("2026-12-31T02:30:00Z")
        const val TASK_JSON =
            """{"_id":"TaskId","title":"Task","status":"in-progress","priority":"Medium",""" +
                """"categoryId":null,"projectId":null}"""
        const val CATEGORY_JSON = """{"_id":"cat-1","name":"Work","description":"Office"}"""
        const val PROJECT_JSON =
            """{"_id":"proj-1","name":"Launch","description":"Release","color":"#112233",""" +
                """"status":"completed","summary":{"totalTasks":0,"finishedTasks":0,""" +
                """"pendingTasks":0,"inProgressTasks":0,"completedTasks":0,"givenUpTasks":0,""" +
                """"scheduledTasks":0,"canComplete":false,"completionRate":0}}"""
        private const val INITIAL_NOW_MILLIS = 1_700_000_000_000L
        private const val TAKE_REQUEST_TIMEOUT_SECONDS = 5L
    }
}
