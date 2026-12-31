package click.orbittodo.android.core.network.error

import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.network.dto.ErrorResponseDto
import click.orbittodo.android.core.network.dto.OrbitJson
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException

object OrbitErrorMapper {
    private const val HTTP_BAD_REQUEST = 400
    private const val HTTP_UNAUTHORIZED = 401
    private const val HTTP_FORBIDDEN = 403
    private const val HTTP_UNPROCESSABLE_ENTITY = 422
    private const val HTTP_TOO_MANY_REQUESTS = 429
    private const val HTTP_SERVER_ERROR_START = 500
    private const val RETRY_AFTER_HEADER = "Retry-After"

    fun fromHttp(
        statusCode: Int,
        rawBody: String?,
        retryAfterHeader: String? = null,
    ): OrbitError {
        val parsed = parseErrorBody(rawBody)
        val code = parsed?.code?.takeIf { it.isNotBlank() }
        val message = parsed?.message?.takeIf { it.isNotBlank() } ?: defaultMessageForStatus(statusCode)
        val fieldErrors = extractFieldErrors(parsed)

        return when {
            code == OrbitErrorCodes.AUTH_SESSION_REVOKED ->
                OrbitError.SessionRevoked(message = message)
            statusCode == HTTP_UNAUTHORIZED ->
                OrbitError.Unauthorized(message = message, serverCode = code)
            statusCode == HTTP_FORBIDDEN ->
                OrbitError.Forbidden(message = message, serverCode = code)
            statusCode == HTTP_TOO_MANY_REQUESTS ->
                OrbitError.QuotaExceeded(
                    message = message,
                    retryAfterSeconds = parseRetryAfterSeconds(retryAfterHeader),
                    serverCode = code,
                )
            isValidationError(statusCode, code, fieldErrors) ->
                OrbitError.Validation(
                    message = message,
                    fieldErrors = fieldErrors,
                    serverCode = code,
                )
            statusCode >= HTTP_SERVER_ERROR_START ->
                OrbitError.Server(httpStatus = statusCode, message = message, serverCode = code)
            else ->
                OrbitError.Server(httpStatus = statusCode, message = message, serverCode = code)
        }
    }

    fun fromThrowable(error: Throwable): OrbitError =
        when (error) {
            is CancellationException -> throw error
            is HttpException ->
                fromHttp(
                    statusCode = error.code(),
                    rawBody = readErrorBody(error),
                    retryAfterHeader = error.response()?.headers()?.get(RETRY_AFTER_HEADER),
                )
            is SocketTimeoutException ->
                OrbitError.Timeout(message = error.message ?: "Request timed out")
            is IOException ->
                OrbitError.Network(message = error.message ?: "Network error")
            else ->
                OrbitError.Unknown(message = error.message ?: "Unexpected error")
        }

    internal fun parseErrorCode(rawBody: String?): String? = parseErrorBody(rawBody)?.code?.takeIf { it.isNotBlank() }

    private fun parseErrorBody(rawBody: String?): ErrorResponseDto? {
        if (rawBody.isNullOrBlank()) {
            return null
        }
        return try {
            OrbitJson.decodeFromString<ErrorResponseDto>(rawBody)
        } catch (_: SerializationException) {
            null
        } catch (_: IllegalArgumentException) {
            null
        }
    }

    private fun extractFieldErrors(parsed: ErrorResponseDto?): Map<String, String> =
        parsed?.details
            .orEmpty()
            .mapNotNull { detail ->
                val field = detail.fieldName?.takeIf { it.isNotBlank() }
                val fieldMessage = detail.message?.takeIf { it.isNotBlank() }
                if (field != null && fieldMessage != null) {
                    field to fieldMessage
                } else {
                    null
                }
            }
            .toMap()

    private fun isValidationError(
        statusCode: Int,
        code: String?,
        fieldErrors: Map<String, String>,
    ): Boolean =
        fieldErrors.isNotEmpty() ||
            code == OrbitErrorCodes.INVALID_PAYLOAD ||
            statusCode == HTTP_BAD_REQUEST ||
            statusCode == HTTP_UNPROCESSABLE_ENTITY

    private fun parseRetryAfterSeconds(retryAfterHeader: String?): Long? =
        retryAfterHeader
            ?.trim()
            ?.toLongOrNull()
            ?.coerceAtLeast(0L)

    private fun readErrorBody(error: HttpException): String? =
        try {
            error.response()?.errorBody()?.string()
        } catch (_: IOException) {
            null
        }

    private fun defaultMessageForStatus(statusCode: Int): String = "HTTP error $statusCode"
}
