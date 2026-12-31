package click.orbittodo.android.core.ui

import android.content.Context
import android.content.res.Configuration
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.Locale

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class OrbitErrorMessageTest {
    private val baseContext: Context
        get() = ApplicationProvider.getApplicationContext()

    private fun localizedContext(languageTag: String): Context {
        val locale = Locale.forLanguageTag(languageTag)
        val config = Configuration(baseContext.resources.configuration)
        config.setLocale(locale)
        return baseContext.createConfigurationContext(config)
    }

    private fun sampleErrors(): List<OrbitError> =
        listOf(
            OrbitError.SessionRevoked("revoked"),
            OrbitError.Unauthorized("bad creds", serverCode = OrbitErrorCodes.AUTH_INVALID_CREDENTIALS),
            OrbitError.Unauthorized("wrong current", serverCode = OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT),
            OrbitError.Unauthorized("token expired", serverCode = OrbitErrorCodes.AUTH_TOKEN_EXPIRED),
            OrbitError.Unauthorized("generic unauthorized"),
            OrbitError.Forbidden("forbidden", serverCode = OrbitErrorCodes.AUTH_FORBIDDEN),
            OrbitError.Forbidden("generic forbidden"),
            OrbitError.Validation("email exists", serverCode = OrbitErrorCodes.USER_EMAIL_EXISTED),
            OrbitError.Validation("same password", serverCode = OrbitErrorCodes.USER_NEW_PASSWORD_SAME_AS_CURRENT),
            OrbitError.Validation("no fields", serverCode = OrbitErrorCodes.USER_NO_FIELDS_TO_UPDATE),
            OrbitError.Validation("Custom validation message"),
            OrbitError.QuotaExceeded("rate limit", retryAfterSeconds = 30),
            OrbitError.QuotaExceeded("rate limit no retry"),
            OrbitError.Network("offline"),
            OrbitError.Timeout("timeout"),
            OrbitError.Server(httpStatus = 500, message = "server boom"),
            OrbitError.Unknown("unknown boom"),
        )

    @Test
    fun allErrorsResolveToNonBlankMessagesInEnglishAndVietnamese() {
        val enContext = localizedContext("en")
        val viContext = localizedContext("vi")

        sampleErrors().forEach { error ->
            val enMessage = error.toLocalizedMessage(enContext)
            val viMessage = error.toLocalizedMessage(viContext)
            assertTrue("English message blank for $error", enMessage.isNotBlank())
            assertTrue("Vietnamese message blank for $error", viMessage.isNotBlank())
        }
    }

    @Test
    fun localizedMessagesDifferBetweenEnglishAndVietnamese() {
        val enContext = localizedContext("en")
        val viContext = localizedContext("vi")

        val codesToCheck =
            listOf(
                OrbitError.SessionRevoked("revoked"),
                OrbitError.Unauthorized("bad", serverCode = OrbitErrorCodes.AUTH_INVALID_CREDENTIALS),
                OrbitError.Unauthorized("wrong", serverCode = OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT),
                OrbitError.Validation("exists", serverCode = OrbitErrorCodes.USER_EMAIL_EXISTED),
                OrbitError.Validation("same", serverCode = OrbitErrorCodes.USER_NEW_PASSWORD_SAME_AS_CURRENT),
                OrbitError.Validation("none", serverCode = OrbitErrorCodes.USER_NO_FIELDS_TO_UPDATE),
                OrbitError.Forbidden("forbidden", serverCode = OrbitErrorCodes.AUTH_FORBIDDEN),
                OrbitError.Network("offline"),
                OrbitError.Timeout("timeout"),
                OrbitError.QuotaExceeded("quota", retryAfterSeconds = 12),
                OrbitError.Server(httpStatus = 503, message = ""),
                OrbitError.Unknown(""),
            )

        codesToCheck.forEach { error ->
            assertNotEquals(
                "Expected distinct EN/VI copy for $error",
                error.toLocalizedMessage(enContext),
                error.toLocalizedMessage(viContext),
            )
        }
    }

    @Test
    fun quotaExceededWithRetryAfterIncludesSeconds() {
        val enContext = localizedContext("en")
        val viContext = localizedContext("vi")
        val error = OrbitError.QuotaExceeded("too many", retryAfterSeconds = 42)

        assertTrue(error.toLocalizedMessage(enContext).contains("42"))
        assertTrue(error.toLocalizedMessage(viContext).contains("42"))
    }

    @Test
    fun validationWithoutServerCodeUsesProvidedMessageWhenPresent() {
        val enContext = localizedContext("en")
        val error = OrbitError.Validation("Password must contain 6 characters")
        assertEquals("Password must contain 6 characters", error.toLocalizedMessage(enContext))
    }
}
