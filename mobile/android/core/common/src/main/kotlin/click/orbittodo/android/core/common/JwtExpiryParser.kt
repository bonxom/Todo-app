package click.orbittodo.android.core.common

import java.util.Base64

object JwtExpiryParser {
    private const val JWT_SEGMENT_COUNT = 3
    private const val PAYLOAD_SEGMENT_INDEX = 1
    private const val MILLIS_PER_SECOND = 1_000L
    private const val DEFAULT_LEEWAY_MILLIS = 30_000L
    private val EXP_CLAIM_REGEX = Regex("""(?:^|[{,\s])"exp"\s*:\s*(-?\d+)(?:\.\d+)?(?=[,\s}])""")

    fun parseExpiryEpochMillis(token: String): Long? {
        val segments = token.split('.')
        val payloadSegment =
            segments.takeIf { it.size == JWT_SEGMENT_COUNT }
                ?.get(PAYLOAD_SEGMENT_INDEX)
                ?.takeIf { it.isNotBlank() }
                ?: return null

        val payloadJson = decodeBase64Url(payloadSegment) ?: return null
        val expSeconds =
            EXP_CLAIM_REGEX.find(payloadJson)
                ?.groupValues
                ?.getOrNull(1)
                ?.toLongOrNull()
                ?: return null

        return multiplySecondsToMillis(expSeconds)
    }

    fun isExpiringWithin(
        token: String,
        nowEpochMillis: Long,
        leewayMillis: Long = DEFAULT_LEEWAY_MILLIS,
    ): Boolean {
        val expiryEpochMillis = parseExpiryEpochMillis(token) ?: return false
        return expiryEpochMillis - nowEpochMillis <= leewayMillis
    }

    private fun decodeBase64Url(encoded: String): String? =
        try {
            String(Base64.getUrlDecoder().decode(encoded), Charsets.UTF_8)
        } catch (_: IllegalArgumentException) {
            null
        }

    private fun multiplySecondsToMillis(seconds: Long): Long? =
        try {
            Math.multiplyExact(seconds, MILLIS_PER_SECOND)
        } catch (_: ArithmeticException) {
            null
        }
}
