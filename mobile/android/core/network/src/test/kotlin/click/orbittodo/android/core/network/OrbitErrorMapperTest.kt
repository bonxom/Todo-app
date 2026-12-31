package click.orbittodo.android.core.network

import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import kotlinx.coroutines.CancellationException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException

class OrbitErrorMapperTest {
    @Test
    fun `maps 400 INVALID_PAYLOAD with field details to OrbitError Validation`() {
        val rawBody =
            """
            {
              "code": "INVALID_PAYLOAD",
              "message": "Validation failed",
              "details": [
                {"fieldName": "email", "message": "Valid email is required"},
                {"fieldName": "password", "message": "Password must be at least 6 characters"}
              ]
            }
            """.trimIndent()

        val error = OrbitErrorMapper.fromHttp(statusCode = 400, rawBody = rawBody)

        assertTrue(error is OrbitError.Validation)
        error as OrbitError.Validation
        assertEquals("Validation failed", error.message)
        assertEquals(OrbitErrorCodes.INVALID_PAYLOAD, error.serverCode)
        assertEquals(
            mapOf(
                "email" to "Valid email is required",
                "password" to "Password must be at least 6 characters",
            ),
            error.fieldErrors,
        )
    }

    @Test
    fun `maps 429 with Retry-After header to OrbitError QuotaExceeded`() {
        val error =
            OrbitErrorMapper.fromHttp(
                statusCode = 429,
                rawBody = """{"code":"RATE_LIMIT","message":"Too many requests"}""",
                retryAfterHeader = "45",
            )

        assertTrue(error is OrbitError.QuotaExceeded)
        error as OrbitError.QuotaExceeded
        assertEquals(45L, error.retryAfterSeconds)
        assertEquals("Too many requests", error.message)
        assertEquals("RATE_LIMIT", error.serverCode)
    }

    @Test
    fun `maps AUTH_SESSION_REVOKED to OrbitError SessionRevoked`() {
        val error =
            OrbitErrorMapper.fromHttp(
                statusCode = 401,
                rawBody = """{"code":"AUTH_SESSION_REVOKED","message":"Session revoked"}""",
            )

        assertEquals(OrbitError.SessionRevoked("Session revoked"), error)
    }

    @Test
    fun `preserves serverCode on 409 conflict as OrbitError Server`() {
        val error =
            OrbitErrorMapper.fromHttp(
                statusCode = 409,
                rawBody = """{"code":"USER_0002","message":"Email already exists"}""",
            )

        assertEquals(
            OrbitError.Server(
                httpStatus = 409,
                message = "Email already exists",
                serverCode = OrbitErrorCodes.USER_EMAIL_EXISTED,
            ),
            error,
        )
    }

    @Test
    fun `maps 403 to OrbitError Forbidden`() {
        val error =
            OrbitErrorMapper.fromHttp(
                statusCode = 403,
                rawBody = """{"code":"AUTH_0009","message":"Forbidden"}""",
            )

        assertEquals(
            OrbitError.Forbidden(message = "Forbidden", serverCode = OrbitErrorCodes.AUTH_FORBIDDEN),
            error,
        )
    }

    @Test
    fun `maps workspace validation duplicate not found and transition errors by backend codes`() {
        val validation =
            OrbitErrorMapper.fromHttp(
                statusCode = 422,
                rawBody = """{"code":"INVALID_PAYLOAD","message":"Validation failed"}""",
            )
        assertTrue(validation is OrbitError.Validation)
        assertEquals(OrbitErrorCodes.INVALID_PAYLOAD, validation.serverCode)

        val duplicate =
            OrbitErrorMapper.fromHttp(
                statusCode = 409,
                rawBody = """{"code":"CATEGORY_0002","message":"Category name already exists"}""",
            )
        assertTrue(duplicate is OrbitError.Server)
        duplicate as OrbitError.Server
        assertEquals(409, duplicate.httpStatus)
        assertEquals("CATEGORY_0002", duplicate.serverCode)
        assertEquals("Category name already exists", duplicate.message)

        val missing =
            OrbitErrorMapper.fromHttp(
                statusCode = 404,
                rawBody = """{"code":"TASK_0001","message":"Task not found"}""",
            )
        assertTrue(missing is OrbitError.Server)
        missing as OrbitError.Server
        assertEquals(404, missing.httpStatus)
        assertEquals("TASK_0001", missing.serverCode)

        val transition =
            OrbitErrorMapper.fromHttp(
                statusCode = 422,
                rawBody = """{"code":"TASK_0008","message":"Only pending tasks can be started"}""",
            )
        assertTrue(transition is OrbitError.Validation)
        transition as OrbitError.Validation
        assertEquals("TASK_0008", transition.serverCode)
        assertEquals("Only pending tasks can be started", transition.message)
    }

    @Test
    fun `non json error payload is not exposed as message`() {
        val error =
            OrbitErrorMapper.fromHttp(
                statusCode = 500,
                rawBody = "<html><body>raw payload secret</body></html>",
            )

        assertTrue(error is OrbitError.Server)
        error as OrbitError.Server
        assertEquals(500, error.httpStatus)
        assertEquals("HTTP error 500", error.message)
        assertTrue(!error.message.contains("raw payload secret"))
    }

    @Test
    fun `maps SocketTimeoutException and IOException correctly and rethrows CancellationException`() {
        val timeout = OrbitErrorMapper.fromThrowable(SocketTimeoutException("Read timed out"))
        assertTrue(timeout is OrbitError.Timeout)

        val network = OrbitErrorMapper.fromThrowable(IOException("Unable to resolve host"))
        assertTrue(network is OrbitError.Network)

        try {
            OrbitErrorMapper.fromThrowable(CancellationException("Job cancelled"))
            fail("CancellationException must be rethrown")
        } catch (_: CancellationException) {
            // Expected.
        }
    }
}
