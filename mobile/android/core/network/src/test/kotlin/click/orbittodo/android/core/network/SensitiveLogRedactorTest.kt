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
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/tasks"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/tasks/123"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/tasks/category/cat-1"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/categories"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/categories/123"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/projects"))
        assertTrue(SensitiveLogRedactor.isSensitivePath("/api/projects/123"))

        assertFalse(SensitiveLogRedactor.isSensitivePath("/api/auth-helper"))
        assertFalse(SensitiveLogRedactor.isSensitivePath("/api/admin-panel"))
        assertFalse(SensitiveLogRedactor.isSensitivePath("/api/tasks-helper"))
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
                .url(server.url("/health"))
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

    @Test
    fun `workspace paths redact query values and request and response bodies in dev builds`() {
        val logs = mutableListOf<String>()
        val client =
            OkHttpClient.Builder()
                .addInterceptor(SensitiveLogRedactor(isDevBuild = true, logger = logs::add))
                .build()

        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody(
                    """{"data":[{"_id":"task-1","title":"Private task","description":"Private body"}],""" +
                        """"pageInfo":{"pageNo":1,"pageSize":20,"totalCount":1,"totalPage":1}}""",
                ),
        )
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody("""{"message":"ok","category":{"_id":"cat-1","name":"Private category"}}"""),
        )

        val tasksRequest =
            Request.Builder()
                .url(server.url("/api/tasks?search=private-search-term&projectId=private-project"))
                .header("Authorization", "Bearer workspace-secret-token")
                .get()
                .build()
        client.newCall(tasksRequest).execute().close()

        val categoryRequest =
            Request.Builder()
                .url(server.url("/api/categories"))
                .header("Authorization", "Bearer workspace-secret-token")
                .post(
                    """{"name":"Private category","description":"private-create-body"}"""
                        .toRequestBody("application/json".toMediaType()),
                )
                .build()
        client.newCall(categoryRequest).execute().close()

        val combined = logs.joinToString("\n")
        assertTrue(combined.contains("GET /api/tasks"))
        assertTrue(combined.contains("POST /api/categories"))
        assertTrue(combined.contains("Authorization: <REDACTED>"))
        assertFalse(combined.contains("workspace-secret-token"))
        assertFalse(combined.contains("private-search-term"))
        assertFalse(combined.contains("private-project"))
        assertFalse(combined.contains("Private task"))
        assertFalse(combined.contains("Private body"))
        assertFalse(combined.contains("private-create-body"))
        assertFalse(combined.contains("Private category"))
    }
}
