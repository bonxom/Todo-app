package click.orbittodo.android.core.network.api

import click.orbittodo.android.core.network.auth.RequestSessionTag
import click.orbittodo.android.core.network.dto.CategoryDto
import click.orbittodo.android.core.network.dto.CategoryEnvelopeDto
import click.orbittodo.android.core.network.dto.MessageResponseDto
import click.orbittodo.android.core.network.dto.ProjectDto
import click.orbittodo.android.core.network.dto.ProjectEnvelopeDto
import kotlinx.serialization.json.JsonObject
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Tag

interface ParentWorkspaceApi {
    @GET("api/categories")
    suspend fun categories(
        @Tag tag: RequestSessionTag,
    ): List<CategoryDto>

    @GET("api/categories/{id}")
    suspend fun category(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): CategoryDto

    @POST("api/categories")
    suspend fun createCategory(
        @Tag tag: RequestSessionTag,
        @Body payload: JsonObject,
    ): CategoryEnvelopeDto

    @PUT("api/categories/{id}")
    suspend fun updateCategory(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
        @Body payload: JsonObject,
    ): CategoryEnvelopeDto

    @DELETE("api/categories/{id}")
    suspend fun deleteCategory(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): MessageResponseDto

    @GET("api/projects")
    suspend fun projects(
        @Tag tag: RequestSessionTag,
    ): List<ProjectDto>

    @GET("api/projects/{id}")
    suspend fun project(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): ProjectDto

    @POST("api/projects")
    suspend fun createProject(
        @Tag tag: RequestSessionTag,
        @Body payload: JsonObject,
    ): ProjectEnvelopeDto

    @PUT("api/projects/{id}")
    suspend fun updateProject(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
        @Body payload: JsonObject,
    ): ProjectEnvelopeDto

    @DELETE("api/projects/{id}")
    suspend fun deleteProject(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): MessageResponseDto
}
