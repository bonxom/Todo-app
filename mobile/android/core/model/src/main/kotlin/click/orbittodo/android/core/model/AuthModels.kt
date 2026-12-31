package click.orbittodo.android.core.model

data class AuthTokens(
    val accessToken: String,
    val refreshToken: String,
)

enum class UnauthenticatedReason {
    NONE,
    LOGGED_OUT,
    ACCOUNT_DELETED,
    SESSION_REVOKED,
    SESSION_EXPIRED,
}

sealed interface SessionState {
    data object Checking : SessionState

    data class BootstrapError(
        val error: OrbitError,
    ) : SessionState

    data class Unauthenticated(
        val reason: UnauthenticatedReason = UnauthenticatedReason.NONE,
    ) : SessionState

    data class Authenticated(
        val user: User,
        val sessionRevision: Long,
    ) : SessionState
}
