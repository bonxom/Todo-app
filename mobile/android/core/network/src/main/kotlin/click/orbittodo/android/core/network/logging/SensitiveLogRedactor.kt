package click.orbittodo.android.core.network.logging

import okhttp3.Headers
import okhttp3.Interceptor
import okhttp3.Request
import okhttp3.Response
import okhttp3.logging.HttpLoggingInterceptor
import okio.Buffer
import java.io.IOException

class SensitiveLogRedactor(
    private val isDevBuild: Boolean,
    private val logger: (String) -> Unit = { message ->
        HttpLoggingInterceptor.Logger.DEFAULT.log(message)
    },
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (!isDevBuild) {
            return chain.proceed(request)
        }

        val path = request.url.encodedPath
        val sensitive = isSensitivePath(path)

        logRequest(request = request, path = path, sensitive = sensitive)
        val response = chain.proceed(request)
        logResponse(request = request, response = response, path = path, sensitive = sensitive)
        return response
    }

    private fun logRequest(
        request: Request,
        path: String,
        sensitive: Boolean,
    ) {
        logger("--> ${request.method} $path")
        logHeaders(request.headers)
        if (!sensitive) {
            readRequestBodyPreview(request)?.let { body ->
                if (body.isNotBlank()) {
                    logger(body)
                }
            }
        }
    }

    private fun logResponse(
        request: Request,
        response: Response,
        path: String,
        sensitive: Boolean,
    ) {
        logger("<-- ${response.code} ${request.method} $path")
        logHeaders(response.headers)
        if (!sensitive) {
            val preview =
                try {
                    response.peekBody(MAX_LOG_BODY_BYTES).string()
                } catch (_: IOException) {
                    null
                }
            if (!preview.isNullOrBlank()) {
                logger(preview)
            }
        }
    }

    private fun logHeaders(headers: Headers) {
        for (index in 0 until headers.size) {
            val name = headers.name(index)
            val value =
                if (isRedactedHeader(name)) {
                    REDACTED_PLACEHOLDER
                } else {
                    headers.value(index)
                }
            logger("$name: $value")
        }
    }

    private fun readRequestBodyPreview(request: Request): String? {
        val body = request.body ?: return null
        if (body.isOneShot() || body.isDuplex()) {
            return null
        }
        return try {
            val buffer = Buffer()
            body.writeTo(buffer)
            val bytesToRead = minOf(buffer.size, MAX_LOG_BODY_BYTES)
            buffer.readUtf8(bytesToRead)
        } catch (_: IOException) {
            null
        }
    }

    private fun isRedactedHeader(headerName: String): Boolean =
        REDACTED_HEADERS.any { it.equals(headerName, ignoreCase = true) }

    companion object {
        private const val REDACTED_PLACEHOLDER = "<REDACTED>"
        private const val MAX_LOG_BODY_BYTES = 4_096L
        private val SENSITIVE_PATH_REGEX =
            Regex("^/api/(admin|auth|tasks|categories|projects)(/|$)", RegexOption.IGNORE_CASE)
        private val REDACTED_HEADERS = setOf("Authorization", "Cookie", "Set-Cookie")

        fun isSensitivePath(encodedPath: String): Boolean = SENSITIVE_PATH_REGEX.containsMatchIn(encodedPath)
    }
}
