package click.orbittodo.android.core.network.dto

import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskStatus
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.OffsetDateTime

private const val DEFAULT_PAGE_SIZE = 20

@Serializable
data class PageInfoDto(
    val pageNo: Int = 1,
    val pageSize: Int = DEFAULT_PAGE_SIZE,
    val totalCount: Int = 0,
    val totalPage: Int = 0,
)

@Serializable
data class TaskDto(
    @SerialName("_id")
    val id: String,
    val title: String,
    val description: String? = null,
    val status: String? = null,
    val priority: String? = null,
    val categoryId: JsonElement? = null,
    val projectId: JsonElement? = null,
    val startDate: String? = null,
    val dueDate: String? = null,
    val completedAt: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    fun toDomain(): Task =
        Task(
            id = id,
            title = title,
            description = description,
            status = status.toTaskStatus(),
            priority = priority.toPriority(),
            categoryId = categoryId.extractObjectId(),
            projectId = projectId.extractObjectId(),
            startDate = startDate.toInstantOrNull(),
            dueDate = dueDate.toInstantOrNull(),
            completedAt = completedAt.toInstantOrNull(),
            createdAt = createdAt.toInstantOrNull(),
            updatedAt = updatedAt.toInstantOrNull(),
        )
}

@Serializable
data class TaskPageDto(
    val data: List<TaskDto> = emptyList(),
    val pageInfo: PageInfoDto = PageInfoDto(),
) {
    fun toDomain(): Page<Task> =
        Page(
            data = data.map { it.toDomain() },
            pageNo = pageInfo.pageNo,
            pageSize = pageInfo.pageSize,
            totalCount = pageInfo.totalCount,
            totalPage = pageInfo.totalPage,
        )
}

@Serializable
data class TaskEnvelopeDto(
    val message: String? = null,
    val task: TaskDto,
) {
    fun toDomain(): Task = task.toDomain()
}

@Serializable
data class CategoryDto(
    @SerialName("_id")
    val id: String,
    val name: String,
    val description: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    fun toDomain(): Category =
        Category(
            id = id,
            name = name,
            description = description,
            createdAt = createdAt.toInstantOrNull(),
            updatedAt = updatedAt.toInstantOrNull(),
        )
}

@Serializable
data class CategoryEnvelopeDto(
    val message: String? = null,
    val category: CategoryDto,
) {
    fun toDomain(): Category = category.toDomain()
}

@Serializable
data class ProjectSummaryDto(
    val totalTasks: Int = 0,
    val finishedTasks: Int = 0,
    val pendingTasks: Int = 0,
    val inProgressTasks: Int = 0,
    val completedTasks: Int = 0,
    val givenUpTasks: Int = 0,
    val scheduledTasks: Int = 0,
    val canComplete: Boolean = false,
    val completionRate: Int = 0,
) {
    fun toDomain(): ProjectSummary =
        ProjectSummary(
            totalTasks = totalTasks,
            finishedTasks = finishedTasks,
            pendingTasks = pendingTasks,
            inProgressTasks = inProgressTasks,
            completedTasks = completedTasks,
            givenUpTasks = givenUpTasks,
            scheduledTasks = scheduledTasks,
            canComplete = canComplete,
            completionRate = completionRate,
        )
}

@Serializable
data class ProjectDto(
    @SerialName("_id")
    val id: String,
    val name: String,
    val description: String? = null,
    val color: String? = null,
    val status: String? = null,
    val summary: ProjectSummaryDto? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    fun toDomain(): Project =
        Project(
            id = id,
            name = name,
            description = description,
            color = color,
            status = status.toProjectStatus(),
            summary = summary?.toDomain() ?: ProjectSummary(),
            createdAt = createdAt.toInstantOrNull(),
            updatedAt = updatedAt.toInstantOrNull(),
        )
}

@Serializable
data class ProjectEnvelopeDto(
    val message: String? = null,
    val project: ProjectDto,
) {
    fun toDomain(): Project = project.toDomain()
}

@JvmName("categoriesToDomain")
fun List<CategoryDto>.toDomain(): List<Category> = map { it.toDomain() }

@JvmName("projectsToDomain")
fun List<ProjectDto>.toDomain(): List<Project> = map { it.toDomain() }

private fun JsonElement?.extractObjectId(): String? =
    when (this) {
        null, JsonNull -> null
        is JsonPrimitive -> takeIf { it.isString }?.content?.trim()?.takeIf { it.isNotEmpty() }
        is JsonObject ->
            (this["_id"] as? JsonPrimitive)
                ?.takeIf { it.isString }
                ?.content
                ?.trim()
                ?.takeIf { it.isNotEmpty() }
        else -> null
    }

private fun String?.toInstantOrNull(): Instant? {
    val trimmed = this?.trim()?.takeIf { it.isNotEmpty() } ?: return null
    return OffsetDateTime.parse(trimmed).toInstant()
}

private fun String?.toTaskStatus(): TaskStatus =
    when (this?.trim()?.lowercase()) {
        "pending" -> TaskStatus.Pending
        "in-progress" -> TaskStatus.InProgress
        "completed" -> TaskStatus.Completed
        "given-up" -> TaskStatus.GivenUp
        else -> TaskStatus.InProgress
    }

private fun String?.toPriority(): Priority =
    when (this?.trim()?.lowercase()) {
        "low" -> Priority.Low
        "medium" -> Priority.Medium
        "high" -> Priority.High
        else -> Priority.Medium
    }

private fun String?.toProjectStatus(): ProjectStatus =
    when (this?.trim()?.lowercase()) {
        "completed" -> ProjectStatus.Completed
        else -> ProjectStatus.Active
    }
