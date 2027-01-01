package click.orbittodo.android.core.ui.error

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.ui.R

private object WorkspaceErrorCodes {
    const val TASK_ALREADY_COMPLETED = "TASK_0004"
    const val TASK_CATEGORY_NOT_FOUND = "TASK_0005"
    const val TASK_PROJECT_NOT_FOUND = "TASK_0006"
    const val TASK_PROJECT_COMPLETED = "TASK_0007"
    const val TASK_VERSION_CONFLICT = "TASK_VERSION_CONFLICT"
    const val CATEGORY_ACCESS_DENIED = "CATEGORY_0003"
    const val CATEGORY_UNCATEGORIZED_IMMUTABLE = "CATEGORY_0004"
    const val CATEGORY_DEFAULT_UNAVAILABLE = "CATEGORY_0006"
    const val CATEGORY_CONFLICT = "CATEGORY_0007"
    const val PROJECT_ACCESS_DENIED = "PROJECT_0003"
    const val PROJECT_CONFLICT = "PROJECT_0008"
}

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

private val ServerCodeMessages: Map<String, Int> =
    mapOf(
        OrbitErrorCodes.AUTH_SESSION_REVOKED to R.string.error_auth_session_revoked,
        OrbitErrorCodes.AUTH_TOKEN_EXPIRED to R.string.error_auth_token_expired,
        OrbitErrorCodes.AUTH_INVALID_CREDENTIALS to R.string.error_auth_invalid_credentials,
        OrbitErrorCodes.AUTH_FORBIDDEN to R.string.error_auth_forbidden,
        OrbitErrorCodes.USER_EMAIL_EXISTED to R.string.error_user_email_existed,
        OrbitErrorCodes.USER_CURRENT_PASSWORD_INCORRECT to R.string.error_user_current_password_incorrect,
        OrbitErrorCodes.USER_NEW_PASSWORD_SAME_AS_CURRENT to R.string.error_user_new_password_same,
        OrbitErrorCodes.USER_NO_FIELDS_TO_UPDATE to R.string.error_user_no_fields_to_update,
        OrbitErrorCodes.INVALID_PAYLOAD to R.string.error_invalid_payload,
        OrbitErrorCodes.TASK_NOT_FOUND to R.string.error_task_not_found,
        OrbitErrorCodes.TASK_ACCESS_DENIED to R.string.error_task_access_denied,
        OrbitErrorCodes.TASK_STATUS_INVALID to R.string.error_task_status_invalid,
        WorkspaceErrorCodes.TASK_ALREADY_COMPLETED to R.string.error_task_already_completed,
        WorkspaceErrorCodes.TASK_CATEGORY_NOT_FOUND to R.string.error_task_category_not_found,
        WorkspaceErrorCodes.TASK_PROJECT_NOT_FOUND to R.string.error_task_project_not_found,
        WorkspaceErrorCodes.TASK_PROJECT_COMPLETED to R.string.error_task_project_completed,
        OrbitErrorCodes.TASK_CANNOT_START to R.string.error_task_cannot_start,
        OrbitErrorCodes.TASK_CANNOT_GIVE_UP to R.string.error_task_cannot_give_up,
        OrbitErrorCodes.TASK_CANNOT_FINISH to R.string.error_task_cannot_finish,
        OrbitErrorCodes.TASK_NO_FIELDS_TO_UPDATE to R.string.error_task_no_fields_to_update,
        WorkspaceErrorCodes.TASK_VERSION_CONFLICT to R.string.error_task_conflict,
        OrbitErrorCodes.CATEGORY_NOT_FOUND to R.string.error_category_not_found,
        OrbitErrorCodes.CATEGORY_NAME_EXISTED to R.string.error_category_name_existed,
        WorkspaceErrorCodes.CATEGORY_ACCESS_DENIED to R.string.error_category_access_denied,
        WorkspaceErrorCodes.CATEGORY_UNCATEGORIZED_IMMUTABLE to R.string.error_category_uncategorized_immutable,
        OrbitErrorCodes.CATEGORY_NO_FIELDS_TO_UPDATE to R.string.error_category_no_fields_to_update,
        WorkspaceErrorCodes.CATEGORY_DEFAULT_UNAVAILABLE to R.string.error_category_default_unavailable,
        WorkspaceErrorCodes.CATEGORY_CONFLICT to R.string.error_category_conflict,
        OrbitErrorCodes.PROJECT_NOT_FOUND to R.string.error_project_not_found,
        OrbitErrorCodes.PROJECT_NAME_EXISTED to R.string.error_project_name_existed,
        WorkspaceErrorCodes.PROJECT_ACCESS_DENIED to R.string.error_project_access_denied,
        OrbitErrorCodes.PROJECT_ALREADY_COMPLETED to R.string.error_project_already_completed,
        OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED to R.string.error_project_cannot_be_completed,
        OrbitErrorCodes.PROJECT_STATUS_INVALID to R.string.error_project_status_invalid,
        OrbitErrorCodes.PROJECT_NO_FIELDS_TO_UPDATE to R.string.error_project_no_fields_to_update,
        WorkspaceErrorCodes.PROJECT_CONFLICT to R.string.error_project_conflict,
    )

private fun messageForServerCode(
    context: Context,
    code: String,
): String? = ServerCodeMessages[code]?.let(context::getString)
