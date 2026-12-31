package click.orbittodo.android.core.network

import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.UnauthenticatedReason
import click.orbittodo.android.core.model.UserRole
import click.orbittodo.android.core.network.api.AuthenticatedAuthApi
import click.orbittodo.android.core.network.api.PublicAuthApi
import click.orbittodo.android.core.network.auth.AuthInterceptor
import click.orbittodo.android.core.network.auth.RequestSessionTag
import click.orbittodo.android.core.network.auth.SessionEventSink
import click.orbittodo.android.core.network.auth.TokenRefreshAuthenticator
import click.orbittodo.android.core.network.auth.TokenRefresher
import click.orbittodo.android.core.network.dto.ChangePasswordRequestDto
import click.orbittodo.android.core.network.dto.LogoutRequestDto
import click.orbittodo.android.core.network.dto.OrbitJson
import click.orbittodo.android.core.network.dto.RegisterRequestDto
import click.orbittodo.android.core.network.dto.UpdateInfoRequestDto
import click.orbittodo.android.core.network.dto.UserDto
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import click.orbittodo.android.core.security.TokenStore
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.encodeToString
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import retrofit2.HttpException
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

class AuthNetworkIntegrationTest {
    private lateinit var server: MockWebServer
    private lateinit var tokenStore: InMemoryTokenStore
    private lateinit var sessionSink: RecordingSessionEventSink
    private lateinit var timeProvider: FakeTimeProvider
    private lateinit var publicAuthApi: PublicAuthApi
    private lateinit var authenticatedAuthApi: AuthenticatedAuthApi

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()

        tokenStore = InMemoryTokenStore()
        sessionSink = RecordingSessionEventSink(initialRevision = 1L)
        timeProvider = FakeTimeProvider(nowMillis = 1_700_000_000_000L)

        val baseUrl = server.url("/").toString()
        val converterFactory = OrbitJson.asConverterFactory("application/json".toMediaType())

        val publicClient = OkHttpClient.Builder().build()
        publicAuthApi =
            Retrofit.Builder()
                .baseUrl(baseUrl)
                .client(publicClient)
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

        val authenticatedClient =
            OkHttpClient.Builder()
                .addInterceptor(
                    AuthInterceptor(
                        tokenStore = tokenStore,
                        tokenRefresher = tokenRefresher,
                        sessionEventSink = sessionSink,
                        timeProvider = timeProvider,
                    ),
                )
                .authenticator(
                    TokenRefreshAuthenticator(
                        tokenRefresher = tokenRefresher,
                        sessionEventSink = sessionSink,
                    ),
                )
                .build()

        authenticatedAuthApi =
            Retrofit.Builder()
                .baseUrl(baseUrl)
                .client(authenticatedClient)
                .addConverterFactory(converterFactory)
                .build()
                .create(AuthenticatedAuthApi::class.java)
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun `concurrent 401 responses trigger single-flight refresh once and all 5 requests succeed`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "oldA", refreshToken = "oldR"))
            val refreshHits = AtomicInteger(0)

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                Thread.sleep(60L)
                                MockResponse()
                                    .setResponseCode(200)
                                    .setBody(
                                        """{"message":"Refreshed","accessToken":"newA",""" +
                                            """"refreshToken":"newR","token":"newA"}""",
                                    )
                            }
                            "/api/auth/me" -> {
                                if (request.getHeader("Authorization") == "Bearer newA") {
                                    MockResponse()
                                        .setResponseCode(200)
                                        .setBody(SAMPLE_USER_JSON)
                                } else {
                                    MockResponse()
                                        .setResponseCode(401)
                                        .setBody(
                                            """{"code":"AUTH_0003","message":"Access token has expired"}""",
                                        )
                                }
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            val results =
                (1..5)
                    .map {
                        async(Dispatchers.IO) {
                            authenticatedAuthApi.getMe().toDomain()
                        }
                    }
                    .awaitAll()

            assertEquals(5, results.size)
            assertTrue(results.all { it.id == "user-123" && it.role == UserRole.USER })
            assertEquals(1, refreshHits.get())
            assertEquals(AuthTokens(accessToken = "newA", refreshToken = "newR"), tokenStore.readTokens())
            assertTrue(sessionSink.terminalFailures.isEmpty())
        }

    @Test
    fun `AUTH_SESSION_REVOKED triggers zero refresh calls and notifies terminal revocation`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "token-1", refreshToken = "refresh-1"))
            val refreshHits = AtomicInteger(0)

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse().setResponseCode(200)
                            }
                            "/api/auth/me" -> {
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody(
                                        """{"code":"AUTH_SESSION_REVOKED",""" +
                                            """"message":"Your session is no longer valid"}""",
                                    )
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            try {
                authenticatedAuthApi.getMe()
                fail("Expected HttpException for 401 AUTH_SESSION_REVOKED")
            } catch (e: HttpException) {
                val mapped = OrbitErrorMapper.fromThrowable(e)
                assertTrue(mapped is OrbitError.SessionRevoked)
                assertEquals(OrbitErrorCodes.AUTH_SESSION_REVOKED, mapped.serverCode)
            }

            assertEquals(0, refreshHits.get())
            assertEquals(
                listOf(TerminalFailureRecord(expectedRevision = 1L, reason = UnauthenticatedReason.SESSION_REVOKED)),
                sessionSink.terminalFailures,
            )
        }

    @Test
    fun `401 USER_0003 on change-password skips refresh and preserves active session`() =
        runBlocking {
            val initialTokens = AuthTokens(accessToken = "activeA", refreshToken = "activeR")
            tokenStore.saveTokens(initialTokens)
            val refreshHits = AtomicInteger(0)

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse().setResponseCode(200)
                            }
                            "/api/auth/change-password" -> {
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody(
                                        """{"code":"USER_0003","message":"Current password is incorrect"}""",
                                    )
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            try {
                authenticatedAuthApi.changePassword(
                    ChangePasswordRequestDto(
                        currentPassword = "wrong-password",
                        newPassword = "new-password-123",
                    ),
                )
                fail("Expected HttpException for 401 USER_0003")
            } catch (e: HttpException) {
                val mapped = OrbitErrorMapper.fromThrowable(e)
                assertTrue(mapped is OrbitError.Unauthorized)
                assertEquals(OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT, mapped.serverCode)
                assertEquals("Current password is incorrect", mapped.message)
            }

            assertEquals(0, refreshHits.get())
            assertTrue(sessionSink.terminalFailures.isEmpty())
            assertEquals(initialTokens, tokenStore.readTokens())
        }

    @Test
    fun `stale sessionRevision passes original revision on revocation and skips refresh on 401`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "session1A", refreshToken = "session1R"))
            val refreshHits = AtomicInteger(0)

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse().setResponseCode(200)
                            }
                            "/api/auth/me" -> {
                                // Simulate a newer session establishing while this request was in flight.
                                sessionSink.setRevision(2L)
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody(
                                        """{"code":"AUTH_SESSION_REVOKED","message":"Session revoked"}""",
                                    )
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            try {
                authenticatedAuthApi.getMe()
                fail("Expected HttpException")
            } catch (_: HttpException) {
                // Expected.
            }

            assertEquals(0, refreshHits.get())
            assertEquals(
                listOf(TerminalFailureRecord(expectedRevision = 1L, reason = UnauthenticatedReason.SESSION_REVOKED)),
                sessionSink.terminalFailures,
            )

            // Also verify stale sessionRevision during normal 401 expiry aborts without refresh or teardown.
            sessionSink.terminalFailures.clear()
            sessionSink.setRevision(2L)
            tokenStore.saveTokens(AuthTokens(accessToken = "session2A", refreshToken = "session2R"))

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse().setResponseCode(200)
                            }
                            "/api/auth/me" -> {
                                sessionSink.setRevision(3L)
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody("""{"code":"AUTH_0003","message":"Expired"}""")
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            try {
                authenticatedAuthApi.getMe()
                fail("Expected HttpException")
            } catch (_: HttpException) {
                // Expected.
            }

            assertEquals(0, refreshHits.get())
            assertTrue(sessionSink.terminalFailures.isEmpty())
            assertEquals(AuthTokens("session2A", "session2R"), tokenStore.readTokens())
        }

    @Test
    fun `strict DTO serialization omits null defaults and UserDto supports _id and unknown keys`() {
        val updateJson = OrbitJson.encodeToString(UpdateInfoRequestDto(name = "New Name"))
        assertEquals("""{"name":"New Name"}""", updateJson)

        val registerJson =
            OrbitJson.encodeToString(
                RegisterRequestDto(
                    email = "alice@orbit.click",
                    password = "password123",
                    name = "Alice",
                    dob = "2000-01-15",
                ),
            )
        assertEquals(
            """{"email":"alice@orbit.click","password":"password123","name":"Alice","dob":"2000-01-15"}""",
            registerJson,
        )

        val logoutJson = OrbitJson.encodeToString(LogoutRequestDto())
        assertEquals("""{}""", logoutJson)

        val decodedUser =
            OrbitJson.decodeFromString<UserDto>(
                """{"_id":"mongo-id-1","email":"admin@orbit.click","name":"Admin","role":"ADMIN","extraField":true}""",
            ).toDomain()
        assertEquals("mongo-id-1", decodedUser.id)
        assertEquals(UserRole.ADMIN, decodedUser.role)
        assertEquals("", decodedUser.avatarUrl)
    }

    @Test
    fun `proactive 30s expiry refresh rotates token before hitting protected endpoint`() =
        runBlocking {
            // {"exp": 1700000010} -> 10 seconds after FakeTimeProvider (1700000000s), inside 30s leeway.
            val expiringSoonJwt = "eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3MDAwMDAwMTB9.sig"
            tokenStore.saveTokens(AuthTokens(accessToken = expiringSoonJwt, refreshToken = "refresh-old"))

            val refreshHits = AtomicInteger(0)
            val meHits = AtomicInteger(0)
            val seenMeAuthHeaders = CopyOnWriteArrayList<String?>()

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse()
                                    .setResponseCode(200)
                                    .setBody(
                                        """{"message":"OK","accessToken":"freshA",""" +
                                            """"refreshToken":"freshR","token":"freshA"}""",
                                    )
                            }
                            "/api/auth/me" -> {
                                meHits.incrementAndGet()
                                seenMeAuthHeaders.add(request.getHeader("Authorization"))
                                MockResponse()
                                    .setResponseCode(200)
                                    .setBody(SAMPLE_USER_JSON)
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            val user = authenticatedAuthApi.getMe().toDomain()

            assertEquals("user-123", user.id)
            assertEquals(1, refreshHits.get())
            assertEquals(1, meHits.get())
            assertEquals(listOf("Bearer freshA"), seenMeAuthHeaders)
            assertEquals(AuthTokens(accessToken = "freshA", refreshToken = "freshR"), tokenStore.readTokens())
        }

    @Test
    fun `refresh returning 500 preserves stored tokens and does not emit terminal auth failure`() =
        runBlocking {
            val initialTokens = AuthTokens(accessToken = "oldA", refreshToken = "oldR")
            tokenStore.saveTokens(initialTokens)
            val refreshHits = AtomicInteger(0)

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse()
                                    .setResponseCode(500)
                                    .setBody("""{"code":"INTERNAL_ERROR","message":"Temporary error"}""")
                            }
                            "/api/auth/me" -> {
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody("""{"code":"AUTH_0003","message":"Expired"}""")
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            try {
                authenticatedAuthApi.getMe()
                fail("Expected HttpException when refresh returns 500")
            } catch (_: HttpException) {
                // Expected.
            }

            assertEquals(1, refreshHits.get())
            assertTrue(sessionSink.terminalFailures.isEmpty())
            assertEquals(initialTokens, tokenStore.readTokens())
        }

    @Test
    fun `refresh returning 401 AUTH_SESSION_REVOKED emits SESSION_REVOKED terminal failure`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "oldA", refreshToken = "revokedR"))
            val refreshHits = AtomicInteger(0)

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody("""{"code":"AUTH_SESSION_REVOKED","message":"Revoked"}""")
                            }
                            "/api/auth/me" -> {
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody("""{"code":"AUTH_0003","message":"Expired"}""")
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            try {
                authenticatedAuthApi.getMe()
                fail("Expected HttpException when refresh is revoked")
            } catch (_: HttpException) {
                // Expected.
            }

            assertEquals(1, refreshHits.get())
            assertEquals(
                listOf(TerminalFailureRecord(expectedRevision = 1L, reason = UnauthenticatedReason.SESSION_REVOKED)),
                sessionSink.terminalFailures,
            )
        }

    @Test
    fun `repeated 401 after single retry stops without looping and emits SESSION_EXPIRED`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "oldA", refreshToken = "oldR"))
            val refreshHits = AtomicInteger(0)
            val meHits = AtomicInteger(0)

            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse =
                        when (request.path) {
                            "/api/auth/refresh" -> {
                                refreshHits.incrementAndGet()
                                MockResponse()
                                    .setResponseCode(200)
                                    .setBody(
                                        """{"message":"OK","accessToken":"newA",""" +
                                            """"refreshToken":"newR","token":"newA"}""",
                                    )
                            }
                            "/api/auth/me" -> {
                                meHits.incrementAndGet()
                                MockResponse()
                                    .setResponseCode(401)
                                    .setBody("""{"code":"AUTH_0003","message":"Still unauthorized"}""")
                            }
                            else -> MockResponse().setResponseCode(404)
                        }
                }

            try {
                authenticatedAuthApi.getMe()
                fail("Expected HttpException after retry still returns 401")
            } catch (_: HttpException) {
                // Expected.
            }

            assertEquals(1, refreshHits.get())
            assertEquals(2, meHits.get())
            assertEquals(
                listOf(TerminalFailureRecord(expectedRevision = 1L, reason = UnauthenticatedReason.SESSION_EXPIRED)),
                sessionSink.terminalFailures,
            )
        }

    @Test
    fun `stale pre-tagged request is rejected before using a newer session`() =
        runBlocking {
            tokenStore.saveTokens(AuthTokens(accessToken = "session2A", refreshToken = "session2R"))
            sessionSink.setRevision(2L)
            val hits = AtomicInteger(0)
            server.dispatcher =
                object : Dispatcher() {
                    override fun dispatch(request: RecordedRequest): MockResponse {
                        hits.incrementAndGet()
                        return MockResponse().setResponseCode(200).setBody("""{"message":"ok"}""")
                    }
                }
            val client =
                OkHttpClient.Builder()
                    .addInterceptor(
                        AuthInterceptor(
                            tokenStore = tokenStore,
                            tokenRefresher =
                                TokenRefresher(
                                    tokenStore = tokenStore,
                                    publicAuthApi = publicAuthApi,
                                    sessionEventSink = sessionSink,
                                    timeProvider = timeProvider,
                                ),
                            sessionEventSink = sessionSink,
                            timeProvider = timeProvider,
                        ),
                    )
                    .build()

            val staleRequest =
                Request.Builder()
                    .url(server.url("/api/tasks"))
                    .tag(RequestSessionTag::class.java, RequestSessionTag(revision = 1L))
                    .post("""{"title":"must not send"}""".toRequestBody("application/json".toMediaType()))
                    .build()

            try {
                client.newCall(staleRequest).execute().close()
                fail("Expected stale pre-tagged request to be rejected")
            } catch (_: Exception) {
                // Expected: stale revision must not resolve or send with the newer token.
            }

            assertEquals(0, hits.get())
            assertEquals(AuthTokens(accessToken = "session2A", refreshToken = "session2R"), tokenStore.readTokens())
        }

    private data class TerminalFailureRecord(
        val expectedRevision: Long,
        val reason: UnauthenticatedReason,
    )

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
        val terminalFailures = CopyOnWriteArrayList<TerminalFailureRecord>()

        fun setRevision(newRevision: Long) {
            revision.set(newRevision)
        }

        override fun currentSessionRevision(): Long = revision.get()

        override suspend fun onTerminalAuthFailure(
            expectedRevision: Long,
            reason: UnauthenticatedReason,
        ) {
            terminalFailures.add(TerminalFailureRecord(expectedRevision, reason))
        }
    }

    private class FakeTimeProvider(private val nowMillis: Long) : TimeProvider {
        override fun nowEpochMillis(): Long = nowMillis

        override fun defaultZoneId(): String = "UTC"
    }

    companion object {
        private const val SAMPLE_USER_JSON =
            """{"_id":"user-123","email":"user@orbit.click","name":"Orbit User","role":"USER","avatarUrl":""}"""
    }
}
