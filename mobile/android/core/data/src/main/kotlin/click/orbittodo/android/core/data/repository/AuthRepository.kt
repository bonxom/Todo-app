package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.User

interface AuthRepository {
    suspend fun login(
        email: String,
        password: String,
    ): AppResult<User>

    suspend fun register(
        name: String,
        email: String,
        password: String,
        dob: String,
        nationality: String?,
    ): AppResult<User>

    suspend fun refreshProfile(): AppResult<User>

    suspend fun updateInfo(
        email: String? = null,
        name: String? = null,
        dob: String? = null,
        nationality: String? = null,
        avatarUrl: String? = null,
    ): AppResult<User>

    suspend fun changePassword(
        currentPassword: String,
        newPassword: String,
    ): AppResult<Unit>

    suspend fun logout(): AppResult<Unit>

    suspend fun selfDelete(): AppResult<Unit>
}
