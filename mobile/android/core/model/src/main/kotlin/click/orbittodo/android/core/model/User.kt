package click.orbittodo.android.core.model

enum class UserRole {
    USER,
    ADMIN,
}

data class User(
    val id: String,
    val email: String,
    val name: String,
    val dob: String? = null,
    val nationality: String? = null,
    val role: UserRole,
    val avatarUrl: String = "",
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    val isAdmin: Boolean
        get() = role == UserRole.ADMIN

    val canSelfDelete: Boolean
        get() = role == UserRole.USER
}
