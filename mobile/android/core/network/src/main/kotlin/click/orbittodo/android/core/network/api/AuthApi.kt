package click.orbittodo.android.core.network.api

import click.orbittodo.android.core.network.dto.AuthSessionResponseDto
import click.orbittodo.android.core.network.dto.ChangePasswordRequestDto
import click.orbittodo.android.core.network.dto.LoginRequestDto
import click.orbittodo.android.core.network.dto.LogoutRequestDto
import click.orbittodo.android.core.network.dto.MessageResponseDto
import click.orbittodo.android.core.network.dto.RefreshResponseDto
import click.orbittodo.android.core.network.dto.RefreshTokenRequestDto
import click.orbittodo.android.core.network.dto.RegisterRequestDto
import click.orbittodo.android.core.network.dto.UpdateInfoRequestDto
import click.orbittodo.android.core.network.dto.UpdateInfoResponseDto
import click.orbittodo.android.core.network.dto.UserDto
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.PUT

interface PublicAuthApi {
    @POST("api/auth/login")
    suspend fun login(
        @Body body: LoginRequestDto,
    ): AuthSessionResponseDto

    @POST("api/auth/register")
    suspend fun register(
        @Body body: RegisterRequestDto,
    ): AuthSessionResponseDto

    @POST("api/auth/refresh")
    suspend fun refresh(
        @Body body: RefreshTokenRequestDto,
    ): RefreshResponseDto

    @POST("api/auth/logout")
    suspend fun logout(
        @Body body: LogoutRequestDto,
    ): MessageResponseDto
}

interface AuthenticatedAuthApi {
    @GET("api/auth/me")
    suspend fun getMe(): UserDto

    @PUT("api/auth/update-info")
    suspend fun updateInfo(
        @Body body: UpdateInfoRequestDto,
    ): UpdateInfoResponseDto

    @PUT("api/auth/change-password")
    suspend fun changePassword(
        @Body body: ChangePasswordRequestDto,
    ): MessageResponseDto

    @DELETE("api/auth/self-delete")
    suspend fun selfDelete(): MessageResponseDto
}
