package click.orbittodo.android.core.network.api

import click.orbittodo.android.core.network.auth.RequestSessionTag
import click.orbittodo.android.core.network.dto.MessageResponseDto
import click.orbittodo.android.core.network.dto.TaskDto
import click.orbittodo.android.core.network.dto.TaskEnvelopeDto
import click.orbittodo.android.core.network.dto.TaskPageDto
import kotlinx.serialization.json.JsonObject
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.Tag

interface TaskWorkspaceApi {
    @GET("api/tasks")
    suspend fun tasks(
        @Tag tag: RequestSessionTag,
        @Query("pageNo") pageNo: Int,
        @Query("pageSize") pageSize: Int,
        @Query("search") search: String? = null,
        @Query("status") status: String? = null,
        @Query("projectId") projectId: String? = null,
        @Query("startDate") startDate: String? = null,
        @Query("endDate") endDate: String? = null,
    ): TaskPageDto

    @GET("api/tasks/category/{categoryId}")
    suspend fun categoryTasks(
        @Tag tag: RequestSessionTag,
        @Path("categoryId") categoryId: String,
        @Query("pageNo") pageNo: Int,
        @Query("pageSize") pageSize: Int,
    ): TaskPageDto

    @GET("api/tasks/{id}")
    suspend fun task(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): TaskDto

    @POST("api/tasks")
    suspend fun createTask(
        @Tag tag: RequestSessionTag,
        @Body payload: JsonObject,
    ): TaskEnvelopeDto

    @PUT("api/tasks/{id}")
    suspend fun updateTask(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
        @Body payload: JsonObject,
    ): TaskEnvelopeDto

    @PUT("api/tasks/{id}/start")
    suspend fun start(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): TaskEnvelopeDto

    @PUT("api/tasks/{id}/finish")
    suspend fun finish(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): TaskEnvelopeDto

    @PUT("api/tasks/{id}/give-up")
    suspend fun giveUp(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): TaskEnvelopeDto

    @DELETE("api/tasks/{id}")
    suspend fun deleteTask(
        @Tag tag: RequestSessionTag,
        @Path("id") id: String,
    ): MessageResponseDto
}
