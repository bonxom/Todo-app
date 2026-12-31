package click.orbittodo.android.core.ui.error

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.ui.R

@Composable
fun OrbitError.toLocalizedMessage(): String = toLocalizedMessage(LocalContext.current)

fun OrbitError.toLocalizedMessage(context: Context): String {
    val mappedFromCode = serverCode?.let { code -> messageForServerCode(context, code) }
    return mappedFromCode ?: messageForErrorType(context, this)
}

private fun messageForErrorType(
    context: Context,
    error: OrbitError,
): String =
    when (error) {
        is OrbitError.SessionRevoked -> context.getString(R.string.error_auth_session_revoked)
        is OrbitError.Unauthorized -> context.getString(R.string.error_auth_unauthorized)
        is OrbitError.Forbidden -> context.getString(R.string.error_auth_forbidden)
        is OrbitError.Validation -> error.message.ifBlank { context.getString(R.string.error_validation_generic) }
        is OrbitError.QuotaExceeded -> formatQuotaExceeded(context, error.retryAfterSeconds)
        is OrbitError.Network -> context.getString(R.string.error_network_offline)
        is OrbitError.Timeout -> context.getString(R.string.error_network_timeout)
        is OrbitError.Server -> context.getString(R.string.error_server_generic)
        is OrbitError.Unknown -> context.getString(R.string.error_unknown)
    }

private fun formatQuotaExceeded(
    context: Context,
    retryAfterSeconds: Long?,
): String =
    if (retryAfterSeconds != null && retryAfterSeconds > 0L) {
        context.getString(R.string.error_quota_exceeded_retry_after, retryAfterSeconds)
    } else {
        context.getString(R.string.error_quota_exceeded)
    }

private fun messageForServerCode(
    context: Context,
    code: String,
): String? =
    when (code) {
        OrbitErrorCodes.AUTH_SESSION_REVOKED -> context.getString(R.string.error_auth_session_revoked)
        OrbitErrorCodes.AUTH_TOKEN_EXPIRED -> context.getString(R.string.error_auth_token_expired)
        OrbitErrorCodes.AUTH_INVALID_CREDENTIALS -> context.getString(R.string.error_auth_invalid_credentials)
        OrbitErrorCodes.AUTH_FORBIDDEN -> context.getString(R.string.error_auth_forbidden)
        OrbitErrorCodes.USER_EMAIL_EXISTED -> context.getString(R.string.error_user_email_existed)
        OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT ->
            context.getString(R.string.error_user_current_password_incorrect)
        OrbitErrorCodes.USER_NEW_PASSWORD_SAME_AS_CURRENT ->
            context.getString(R.string.error_user_new_password_same)
        OrbitErrorCodes.USER_NO_FIELDS_TO_UPDATE -> context.getString(R.string.error_user_no_fields_to_update)
        else -> null
    }
