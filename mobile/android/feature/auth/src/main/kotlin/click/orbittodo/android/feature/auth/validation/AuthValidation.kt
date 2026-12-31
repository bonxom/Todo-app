package click.orbittodo.android.feature.auth.validation

import click.orbittodo.android.core.ui.R as UiR

internal object AuthValidation {
    const val MIN_PASSWORD_LENGTH = 6

    private val EMAIL_REGEX = Regex("^[A-Za-z0-9+_.-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$")

    fun validateEmail(rawEmail: String): Int? {
        val trimmed = rawEmail.trim()
        return when {
            trimmed.isEmpty() -> UiR.string.validation_email_required
            !EMAIL_REGEX.matches(trimmed) -> UiR.string.validation_email_invalid
            else -> null
        }
    }
}
