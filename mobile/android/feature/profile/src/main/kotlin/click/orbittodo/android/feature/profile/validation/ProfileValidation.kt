package click.orbittodo.android.feature.profile.validation

import click.orbittodo.android.feature.profile.R
import java.net.URI
import click.orbittodo.android.core.ui.R as UiR

internal object ProfileValidation {
    const val MIN_PASSWORD_LENGTH = 6

    private const val ISO_DATE_LENGTH = 10
    private val EMAIL_REGEX = Regex("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$")
    private val ISO_DATE_PREFIX_REGEX = Regex("^\\d{4}-\\d{2}-\\d{2}.*")

    fun validateEmail(rawEmail: String): Int? {
        val trimmed = rawEmail.trim()
        return when {
            trimmed.isEmpty() -> UiR.string.validation_email_required
            !EMAIL_REGEX.matches(trimmed) -> UiR.string.validation_email_invalid
            else -> null
        }
    }

    fun validateAvatarUrl(rawUrl: String): Int? {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return null
        val hasHttpScheme =
            trimmed.startsWith("http://", ignoreCase = true) ||
                trimmed.startsWith("https://", ignoreCase = true)
        if (!hasHttpScheme) return R.string.validation_avatar_url_invalid
        val uri = runCatching { URI(trimmed) }.getOrNull()
        val scheme = uri?.scheme?.lowercase()
        val isValid = (scheme == "http" || scheme == "https") && !uri.host.isNullOrBlank()
        return if (isValid) null else R.string.validation_avatar_url_invalid
    }

    fun normalizeIsoDate(rawDob: String?): String {
        val trimmed = rawDob.orEmpty().trim()
        if (trimmed.isEmpty()) return ""
        return if (trimmed.length >= ISO_DATE_LENGTH && ISO_DATE_PREFIX_REGEX.matches(trimmed)) {
            trimmed.take(ISO_DATE_LENGTH)
        } else {
            trimmed
        }
    }
}
