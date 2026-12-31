package click.orbittodo.android.core.network.dto

import click.orbittodo.android.core.model.AuthTokens
import click.orbittodo.android.core.model.User
import click.orbittodo.android.core.model.UserRole
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

@OptIn(ExperimentalSerializationApi::class)
val OrbitJson: Json =
    Json {
        ignoreUnknownKeys = true
        encodeDefaults = false
        explicitNulls = false
        coerceInputValues = true
    }

@Serializable
data class LoginRequestDto(
    val email: String,
    val password: String,
)

@Serializable
data class RegisterRequestDto(
    val email: String,
    val password: String,
    val name: String,
    val dob: String,
    val nationality: String? = null,
)

@Serializable
data class RefreshTokenRequestDto(
    val refreshToken: String,
)

@Serializable
data class LogoutRequestDto(
    val refreshToken: String? = null,
)

@Serializable
data class UpdateInfoRequestDto(
    val email: String? = null,
    val name: String? = null,
    val dob: String? = null,
    val nationality: String? = null,
    val avatarUrl: String? = null,
)

@Serializable
data class ChangePasswordRequestDto(
    val currentPassword: String,
    val newPassword: String,
)

@Serializable
data class UserDto(
    @SerialName("_id")
    val objectId: String? = null,
    val id: String? = null,
    val email: String,
    val name: String,
    val dob: String? = null,
    val nationality: String? = null,
    val role: String = "USER",
    val avatarUrl: String = "",
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    fun toDomain(): User =
        User(
            id = id?.takeIf { it.isNotBlank() } ?: objectId?.takeIf { it.isNotBlank() } ?: "",
            email = email,
            name = name,
            dob = dob,
            nationality = nationality,
            role = if (role.equals("ADMIN", ignoreCase = true)) UserRole.ADMIN else UserRole.USER,
            avatarUrl = avatarUrl,
            createdAt = createdAt,
            updatedAt = updatedAt,
        )
}

@Serializable
data class AuthSessionResponseDto(
    val message: String? = null,
    val user: UserDto,
    val accessToken: String? = null,
    val refreshToken: String,
    val token: String? = null,
) {
    fun requireAccessToken(): String = accessToken ?: token ?: error("Missing access token")

    fun toTokens(): AuthTokens =
        AuthTokens(
            accessToken = requireAccessToken(),
            refreshToken = refreshToken,
        )
}

@Serializable
data class RefreshResponseDto(
    val message: String? = null,
    val accessToken: String? = null,
    val refreshToken: String,
    val token: String? = null,
) {
    fun requireAccessToken(): String = accessToken ?: token ?: error("Missing access token")

    fun toTokens(): AuthTokens =
        AuthTokens(
            accessToken = requireAccessToken(),
            refreshToken = refreshToken,
        )
}

@Serializable
data class UpdateInfoResponseDto(
    val message: String? = null,
    val user: UserDto,
)

@Serializable
data class MessageResponseDto(
    val message: String? = null,
)

@Serializable
data class ErrorDetailDto(
    val fieldName: String? = null,
    val message: String? = null,
)

@Serializable
data class ErrorResponseDto(
    val code: String? = null,
    val message: String? = null,
    val details: List<ErrorDetailDto>? = null,
)
