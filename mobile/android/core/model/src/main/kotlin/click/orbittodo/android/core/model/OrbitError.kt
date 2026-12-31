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
    const val TASK_NOT_FOUND = "TASK_0001"
    const val TASK_ACCESS_DENIED = "TASK_0002"
    const val TASK_STATUS_INVALID = "TASK_0003"
    const val TASK_CANNOT_START = "TASK_0008"
    const val TASK_CANNOT_GIVE_UP = "TASK_0009"
    const val TASK_CANNOT_FINISH = "TASK_0010"
    const val TASK_NO_FIELDS_TO_UPDATE = "TASK_0011"
    const val CATEGORY_NOT_FOUND = "CATEGORY_0001"
    const val CATEGORY_NAME_EXISTED = "CATEGORY_0002"
    const val CATEGORY_NO_FIELDS_TO_UPDATE = "CATEGORY_0005"
    const val PROJECT_NOT_FOUND = "PROJECT_0001"
    const val PROJECT_NAME_EXISTED = "PROJECT_0002"
    const val PROJECT_ALREADY_COMPLETED = "PROJECT_0004"
    const val PROJECT_CANNOT_BE_COMPLETED = "PROJECT_0005"
    const val PROJECT_STATUS_INVALID = "PROJECT_0006"
    const val PROJECT_NO_FIELDS_TO_UPDATE = "PROJECT_0007"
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
