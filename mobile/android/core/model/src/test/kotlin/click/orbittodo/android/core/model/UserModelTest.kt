package click.orbittodo.android.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UserModelTest {
    @Test
    fun `regular user is not admin and can self delete`() {
        val user =
            User(
                id = "u-1",
                email = "alice@example.com",
                name = "Alice",
                role = UserRole.USER,
            )

        assertFalse(user.isAdmin)
        assertTrue(user.canSelfDelete)
        assertEquals("", user.avatarUrl)
        assertNull(user.dob)
        assertNull(user.nationality)
        assertNull(user.createdAt)
        assertNull(user.updatedAt)
    }

    @Test
    fun `admin user is admin and cannot self delete`() {
        val admin =
            User(
                id = "a-1",
                email = "admin@example.com",
                name = "Admin",
                dob = "1990-01-01",
                nationality = "VN",
                role = UserRole.ADMIN,
                avatarUrl = "https://cdn.example.com/a.png",
                createdAt = "2026-01-01T00:00:00Z",
                updatedAt = "2026-01-02T00:00:00Z",
            )

        assertTrue(admin.isAdmin)
        assertFalse(admin.canSelfDelete)
        assertEquals("https://cdn.example.com/a.png", admin.avatarUrl)
    }

    @Test
    fun `session revoked error exposes canonical server code`() {
        val error = OrbitError.SessionRevoked(message = "Session was revoked")

        assertEquals(OrbitErrorCodes.AUTH_SESSION_REVOKED, error.serverCode)
        assertEquals("AUTH_SESSION_REVOKED", error.serverCode)
        assertEquals("Session was revoked", error.message)
    }

    @Test
    fun `network timeout and unknown errors default serverCode to null`() {
        assertNull(OrbitError.Network("Offline").serverCode)
        assertNull(OrbitError.Timeout("Timed out").serverCode)
        assertNull(OrbitError.Unknown("Unexpected").serverCode)
    }

    @Test
    fun `validation and quota errors hold structured metadata`() {
        val validation =
            OrbitError.Validation(
                message = "Invalid input",
                fieldErrors = mapOf("email" to "Email already exists"),
                serverCode = OrbitErrorCodes.USER_EMAIL_EXISTED,
            )
        val quota =
            OrbitError.QuotaExceeded(
                message = "Too many requests",
                retryAfterSeconds = 60L,
                serverCode = "RATE_LIMITED",
            )
        val server =
            OrbitError.Server(
                httpStatus = 503,
                message = "Service unavailable",
            )

        assertEquals("Email already exists", validation.fieldErrors["email"])
        assertEquals(OrbitErrorCodes.USER_EMAIL_EXISTED, validation.serverCode)
        assertEquals(60L, quota.retryAfterSeconds)
        assertEquals(503, server.httpStatus)
        assertNull(server.serverCode)
    }

    @Test
    fun `error code constants match backend contract`() {
        assertEquals("AUTH_SESSION_REVOKED", OrbitErrorCodes.AUTH_SESSION_REVOKED)
        assertEquals("AUTH_0003", OrbitErrorCodes.AUTH_TOKEN_EXPIRED)
        assertEquals("AUTH_0009", OrbitErrorCodes.AUTH_FORBIDDEN)
        assertEquals("AUTH_0010", OrbitErrorCodes.AUTH_INVALID_CREDENTIALS)
        assertEquals("USER_0002", OrbitErrorCodes.USER_EMAIL_EXISTED)
        assertEquals("USER_0003", OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT)
        assertEquals("USER_0004", OrbitErrorCodes.USER_NEW_PASSWORD_SAME_AS_CURRENT)
        assertEquals("USER_0005", OrbitErrorCodes.USER_NO_FIELDS_TO_UPDATE)
        assertEquals("INVALID_PAYLOAD", OrbitErrorCodes.INVALID_PAYLOAD)
    }

    @Test
    fun `session state and user preferences expose expected defaults`() {
        val unauthenticated = SessionState.Unauthenticated()
        val preferences = UserPreferences()
        val tokens = AuthTokens(accessToken = "acc", refreshToken = "ref")

        assertEquals(UnauthenticatedReason.NONE, unauthenticated.reason)
        assertEquals(ThemeMode.SYSTEM, preferences.themeMode)
        assertEquals(AppLanguage.SYSTEM, preferences.language)
        assertEquals("acc", tokens.accessToken)
        assertEquals("ref", tokens.refreshToken)
    }
}
