package click.orbittodo.android.core.model

object OrbitErrorCodes {
    const val AUTH_SESSION_REVOKED = "AUTH_SESSION_REVOKED"
    const val AUTH_TOKEN_EXPIRED = "AUTH_0003"
    const val AUTH_FORBIDDEN = "AUTH_0009"
    const val AUTH_INVALID_CREDENTIALS = "AUTH_0010"
    const val USER_EMAIL_EXISTED = "USER_0002"
    const val USER_CURRENT_PASSWORD_INCORRECT = "USER_0003"
    const val USER_NEW_PASSWORD_SAME_AS_CURRENT = "USER_0004"
    const val USER_NO_FIELDS_TO_UPDATE = "USER_0005"
    const val INVALID_PAYLOAD = "INVALID_PAYLOAD"
}

sealed interface OrbitError {
    val message: String
    val serverCode: String?

    data class Validation(
        override val message: String,
        val fieldErrors: Map<String, String> = emptyMap(),
        override val serverCode: String? = null,
    ) : OrbitError

    data class Unauthorized(
        override val message: String,
        override val serverCode: String? = null,
    ) : OrbitError

    data class SessionRevoked(
        override val message: String,
    ) : OrbitError {
        override val serverCode: String = OrbitErrorCodes.AUTH_SESSION_REVOKED
    }

    data class Forbidden(
        override val message: String,
        override val serverCode: String? = null,
    ) : OrbitError

    data class QuotaExceeded(
        override val message: String,
        val retryAfterSeconds: Long? = null,
        override val serverCode: String? = null,
    ) : OrbitError

    data class Network(
        override val message: String,
    ) : OrbitError {
        override val serverCode: String? = null
    }

    data class Timeout(
        override val message: String,
    ) : OrbitError {
        override val serverCode: String? = null
    }

    data class Server(
        val httpStatus: Int,
        override val message: String,
        override val serverCode: String? = null,
    ) : OrbitError

    data class Unknown(
        override val message: String,
    ) : OrbitError {
        override val serverCode: String? = null
    }
}
