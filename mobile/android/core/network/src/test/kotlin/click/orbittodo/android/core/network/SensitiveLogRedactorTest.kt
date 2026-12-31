package click.orbittodo.android.core.network

import click.orbittodo.android.core.network.logging.SensitiveLogRedactor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class SensitiveLogRedactorTest {
    private lateinit var server: MockWebServer

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun `isSensitivePath matches auth and admin prefixes case-insensitively`() {
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/auth/login"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/auth"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/AUTH/refresh"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/admin/users"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/admin"))

        assertFalse(SensitiveLogRedactor.isSensitivePath("/api/tasks"))
        assertFalse(SensitiveLogRedactor.isSensitivePath("/api/auth-helper"))
        assertFalse(SensitiveLogRedactor.isSensitivePath("/api/admin-panel"))
        assertFalse(SensitiveLogRedactor.isSensitivePath("/health"))
    }

    @Test
    fun `redacts Authorization header and omits request and response bodies on auth and admin paths`() {
        val logs = mutableListOf<String>()
        val client =
            OkHttpClient.Builder()
                .addInterceptor(SensitiveLogRedactor(isDevBuild = true, logger = logs::add))
                .build()

        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"accessToken":"secret-jwt-response"}"""),
        )
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"adminSecret":"top-secret-admin-data"}"""),
        )

        val authRequest =
            Request.Builder()
                .url(server.url("/api/auth/login"))
                .header("Authorization", "Bearer secret-bearer-token")
                .post("""{"password":"super-secret-password"}""".toRequestBody("application/json".toMediaType()))
                .build()
        client.newCall(authRequest).execute().close()

        val adminRequest =
            Request.Builder()
                .url(server.url("/api/admin/users"))
                .header("Authorization", "Bearer admin-bearer-token")
                .get()
                .build()
        client.newCall(adminRequest).execute().close()

        val combined = logs.joinToString("\n")
        assertTrue(combined.contains("Authorization: <REDACTED>"))
        assertTrue(combined.contains("/api/auth/login"))
        assertTrue(combined.contains("/api/admin/users"))
        assertFalse(combined.contains("secret-bearer-token"))
        assertFalse(combined.contains("admin-bearer-token"))
        assertFalse(combined.contains("super-secret-password"))
        assertFalse(combined.contains("secret-jwt-response"))
        assertFalse(combined.contains("top-secret-admin-data"))
    }

    @Test
    fun `redacts Authorization on non-sensitive paths while allowing body logging in dev builds`() {
        val logs = mutableListOf<String>()
        val client =
            OkHttpClient.Builder()
                .addInterceptor(SensitiveLogRedactor(isDevBuild = true, logger = logs::add))
                .build()

        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"tasks":["task-1"]}"""),
        )

        val request =
            Request.Builder()
                .url(server.url("/api/tasks"))
                .header("Authorization", "Bearer never-log-this")
                .get()
                .build()
        client.newCall(request).execute().close()

        val combined = logs.joinToString("\n")
        assertTrue(combined.contains("Authorization: <REDACTED>"))
        assertFalse(combined.contains("never-log-this"))
        assertTrue(combined.contains("task-1"))
    }

    @Test
    fun `emits zero logs when isDevBuild is false`() {
        val logs = mutableListOf<String>()
        val client =
            OkHttpClient.Builder()
                .addInterceptor(SensitiveLogRedactor(isDevBuild = false, logger = logs::add))
                .build()

        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))

        val request =
            Request.Builder()
                .url(server.url("/api/tasks"))
                .header("Authorization", "Bearer prod-token")
                .get()
                .build()
        client.newCall(request).execute().close()

        assertTrue(logs.isEmpty())
    }
}
