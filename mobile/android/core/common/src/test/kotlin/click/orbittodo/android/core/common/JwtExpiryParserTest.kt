package click.orbittodo.android.core.common

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

class JwtExpiryParserTest {
    @Test
    fun `parseExpiryEpochMillis extracts exp seconds as epoch millis`() {
        val token = jwtWithPayload("""{"sub":"user-1","exp":1700000020,"iat":1699999000}""")

        assertEquals(1_700_000_020_000L, JwtExpiryParser.parseExpiryEpochMillis(token))
    }

    @Test
    fun `parseExpiryEpochMillis handles whitespace around exp claim and unpadded base64url`() {
        val token = jwtWithPayload("""{ "sub": "u", "exp" : 1700000500 }""")

        assertEquals(1_700_000_500_000L, JwtExpiryParser.parseExpiryEpochMillis(token))
    }

    @Test
    fun `returns true when exp is within 30 second leeway`() {
        // payload: {"exp": 1700000020} -> base64url
        val token = "eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3MDAwMDAwMjB9.sig"
        assertTrue(
            JwtExpiryParser.isExpiringWithin(
                token = token,
                nowEpochMillis = 1_700_000_000_000L,
                leewayMillis = 30_000L,
            ),
        )
    }

    @Test
    fun `returns true when exp equals exact leeway boundary or is already expired`() {
        val token = jwtWithPayload("""{"exp":1700000030}""")

        assertTrue(
            JwtExpiryParser.isExpiringWithin(
                token = token,
                nowEpochMillis = 1_700_000_000_000L,
                leewayMillis = 30_000L,
            ),
        )
        assertTrue(
            JwtExpiryParser.isExpiringWithin(
                token = token,
                nowEpochMillis = 1_700_000_100_000L,
                leewayMillis = 30_000L,
            ),
        )
    }

    @Test
    fun `returns false when exp is more than leeway in the future`() {
        val token = "eyJhbGciOiJIUzI1NiJ9.eyJleHAiOjE3MDAwMDAxMjB9.sig"
        assertFalse(
            JwtExpiryParser.isExpiringWithin(
                token = token,
                nowEpochMillis = 1_700_000_000_000L,
                leewayMillis = 30_000L,
            ),
        )
    }

    @Test
    fun `returns null and false for malformed or missing exp tokens without throwing`() {
        val malformedTokens =
            listOf(
                "",
                "not-a-jwt",
                "only.two",
                "a.b.c.d",
                "header.!!!invalid-base64!!!.sig",
                jwtWithPayload("""{"sub":"user-1"}"""),
                jwtWithPayload("""{"exp":"not-a-number"}"""),
                jwtWithPayload("""{"not_exp":1700000020}"""),
            )

        malformedTokens.forEach { token ->
            assertNull("Expected null for token: $token", JwtExpiryParser.parseExpiryEpochMillis(token))
            assertFalse(
                "Expected false for token: $token",
                JwtExpiryParser.isExpiringWithin(token, 1_700_000_000_000L),
            )
        }
    }

    private fun jwtWithPayload(payloadJson: String): String {
        val encoder = Base64.getUrlEncoder().withoutPadding()
        val header = encoder.encodeToString("""{"alg":"HS256","typ":"JWT"}""".toByteArray(Charsets.UTF_8))
        val payload = encoder.encodeToString(payloadJson.toByteArray(Charsets.UTF_8))
        return "$header.$payload.signature"
    }
}
