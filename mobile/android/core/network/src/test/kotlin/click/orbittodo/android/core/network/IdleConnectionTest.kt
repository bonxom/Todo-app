package click.orbittodo.android.core.network

import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.TaskStatus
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
import click.orbittodo.android.core.network.dto.toUpdateTaskPayload
import click.orbittodo.android.core.network.logging.SensitiveLogRedactor
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.runBlocking
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.Callable
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicLong

class IdleConnectionTest {
    private lateinit var server: MockWebServer
    private lateinit var client: OkHttpClient
    private lateinit var api: WorkspaceApi
    private lateinit var tokenStore: InMemoryTokenStore
    private lateinit var sessionSink: RecordingSessionEventSink
    private lateinit var timeProvider: FakeTimeProvider
    private lateinit var scheduler: ScheduledExecutorService

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        tokenStore = InMemoryTokenStore()
        sessionSink = RecordingSessionEventSink(initialRevision = 1L)
        timeProvider = FakeTimeProvider(nowMillis = 1_700_000_000_000L)
        scheduler = Executors.newSingleThreadScheduledExecutor()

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

        client =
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
                sensitiveLogRedactor = SensitiveLogRedactor(isDevBuild = true),
            )
        api =
            Retrofit.Builder()
                .baseUrl(server.url("/"))
                .client(client)
                .addConverterFactory(converterFactory)
                .build()
                .create(WorkspaceApi::class.java)
    }

    @After
    fun tearDown() {
        scheduler.shutdownNow()
        client.connectionPool.evictAll()
        server.shutdown()
    }

    @Test
    fun `authenticated GET after idle longer than node keepalive uses a fresh socket`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "token", refreshToken = "refresh"))
            repeat(2) {
                server.enqueue(
                    MockResponse()
                        .setResponseCode(200)
                        .setBody(TASK_JSON),
                )
            }

            api.task(tag = RequestSessionTag(revision = 1L), id = "task-1")
            runAfterIdle {
                assertEquals(
                    "Idle socket must not remain pooled after the Node keepalive window",
                    0,
                    client.connectionPool.idleConnectionCount(),
                )
                runBlocking { api.task(tag = RequestSessionTag(revision = 1L), id = "task-1") }
            }

            assertNoReplayAndFreshSocket()
        }

    @Test
    fun `authenticated write after idle longer than node keepalive uses a fresh socket`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "token", refreshToken = "refresh"))
            repeat(2) {
                server.enqueue(
                    MockResponse()
                        .setResponseCode(200)
                        .setBody("""{"message":"ok","task":${TASK_JSON}}"""),
                )
            }

            api.updateTask(
                tag = RequestSessionTag(revision = 1L),
                id = "task-1",
                payload = TaskStatus.InProgress.toUpdateTaskPayload(),
            )
            runAfterIdle {
                assertEquals(
                    "Idle socket must not remain pooled after the Node keepalive window",
                    0,
                    client.connectionPool.idleConnectionCount(),
                )
                runBlocking {
                    api.updateTask(
                        tag = RequestSessionTag(revision = 1L),
                        id = "task-1",
                        payload = TaskStatus.InProgress.toUpdateTaskPayload(),
                    )
                }
            }

            assertNoReplayAndFreshSocket()
        }

    private fun assertNoReplayAndFreshSocket() {
        val first = server.takeRequest(TAKE_REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        val second = server.takeRequest(TAKE_REQUEST_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        assertNotNull("Expected first request", first)
        assertNotNull("Expected second request", second)
        assertFalse("Requests must not be replayed by connection retry", client.retryOnConnectionFailure)
        assertEquals("First request should start on a fresh socket", 0, first!!.sequenceNumber)
        assertEquals(
            "Second request must open a new socket after idle longer than the Node keepalive window",
            0,
            second!!.sequenceNumber,
        )
        assertEquals("Bearer token", second.getHeader("Authorization"))
        assertEquals("No request may be replayed after a failure", 2, server.requestCount)
    }

    private fun <T> runAfterIdle(block: () -> T): T {
        val future = scheduler.schedule(Callable { block() }, IDLE_WAIT_MILLIS, TimeUnit.MILLISECONDS)
        return try {
            future.get(WAIT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        } catch (e: TimeoutException) {
            future.cancel(true)
            throw AssertionError("Timed out waiting for post-idle request", e)
        } catch (e: ExecutionException) {
            throw e.cause ?: e
        }
    }

    private class InMemoryTokenStore : TokenStore {
        @Volatile
        private var tokens: AuthTokens? = null

        override suspend fun readTokens(): AuthTokens? = tokens

        override suspend fun saveTokens(tokens: AuthTokens) {
            this.tokens = tokens
        }

        override suspend fun clearTokens() {
            this.tokens = null
        }
    }

    private class RecordingSessionEventSink(initialRevision: Long) : SessionEventSink {
        private val revision = AtomicLong(initialRevision)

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
        private const val APPLICATION_JSON = "application/json"
        private const val IDLE_WAIT_MILLIS = 5_500L
        private const val WAIT_TIMEOUT_SECONDS = 15L
        private const val TAKE_REQUEST_TIMEOUT_SECONDS = 5L
        private const val TASK_JSON =
            """{"_id":"task-1","title":"Task","description":null,"status":"in-progress",""" +
                """"priority":"Medium","categoryId":null,"projectId":null,"startDate":null,""" +
                """"dueDate":null,"completedAt":null,"createdAt":"2026-12-30T01:00:00.000Z",""" +
                """"updatedAt":"2026-12-30T01:00:00.000Z"}"""
    }
}
