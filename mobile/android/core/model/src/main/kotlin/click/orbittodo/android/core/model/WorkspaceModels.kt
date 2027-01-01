package click.orbittodo.android.core.model

import java.time.DateTimeException
import java.time.Instant
import java.time.ZoneId

enum class TaskStatus {
    Pending,
    InProgress,
    Completed,
    GivenUp,
}

enum class Priority {
    Low,
    Medium,
    High,
}

enum class ProjectStatus {
    Active,
    Completed,
}

enum class TaskAction {
    Start,
    Finish,
    GiveUp,
    Restore,
}

data class Task(
    val id: String,
    val title: String,
    val description: String? = null,
    val status: TaskStatus = TaskStatus.InProgress,
    val priority: Priority = Priority.Medium,
    val categoryId: String? = null,
    val projectId: String? = null,
    val startDate: Instant? = null,
    val dueDate: Instant? = null,
    val completedAt: Instant? = null,
    val createdAt: Instant? = null,
    val updatedAt: Instant? = null,
) {
    init {
        require(id.isNotBlank()) { "Task id must not be blank" }
    }

    fun toDraft(): TaskDraft =
        TaskDraft(
            title = title,
            description = description.orEmpty(),
            priority = priority,
            categoryId = categoryId,
            projectId = projectId,
            startDate = startDate,
            dueDate = dueDate,
            useDefaultStart = false,
        )
}

data class TaskDraft(
    val title: String,
    val description: String = "",
    val priority: Priority = Priority.Medium,
    val categoryId: String? = null,
    val projectId: String? = null,
    val startDate: Instant? = null,
    val dueDate: Instant? = null,
    val useDefaultStart: Boolean = true,
)

data class Category(
    val id: String,
    val name: String,
    val description: String? = null,
    val createdAt: Instant? = null,
    val updatedAt: Instant? = null,
) {
    init {
        require(id.isNotBlank()) { "Category id must not be blank" }
    }
}

data class CategoryDraft(
    val name: String,
    val description: String = "",
)

data class ProjectSummary(
    val totalTasks: Int = 0,
    val finishedTasks: Int = 0,
    val pendingTasks: Int = 0,
    val inProgressTasks: Int = 0,
    val completedTasks: Int = 0,
    val givenUpTasks: Int = 0,
    val scheduledTasks: Int = 0,
    val canComplete: Boolean = false,
    val completionRate: Int = 0,
)

data class Project(
    val id: String,
    val name: String,
    val description: String? = null,
    val color: String? = null,
    val status: ProjectStatus = ProjectStatus.Active,
    val summary: ProjectSummary = ProjectSummary(),
    val createdAt: Instant? = null,
    val updatedAt: Instant? = null,
) {
    init {
        require(id.isNotBlank()) { "Project id must not be blank" }
    }
}

data class ProjectDraft(
    val name: String,
    val description: String = "",
    val color: String? = null,
)

data class Page<T>(
    val data: List<T>,
    val pageNo: Int,
    val pageSize: Int,
    val totalCount: Int,
    val totalPage: Int,
)

data class TaskQuery(
    val search: String? = null,
    val status: TaskStatus? = null,
    val projectId: String? = null,
    val categoryId: String? = null,
    val window: CalendarWindow? = null,
    val zoneId: String? = null,
) {
    init {
        search?.let { query ->
            require(query.trim().length <= TASK_SEARCH_MAX_LENGTH) {
                "Task search must not exceed $TASK_SEARCH_MAX_LENGTH characters"
            }
        }
        projectId?.let { id ->
            require(id.isNotBlank()) { "Task query projectId must not be blank" }
        }
        categoryId?.let { id ->
            require(id.isNotBlank()) { "Task query categoryId must not be blank" }
            require(
                search == null &&
                    status == null &&
                    projectId == null &&
                    window == null &&
                    zoneId == null,
            ) {
                "Category task query cannot be combined with other filters"
            }
        }
        zoneId?.let(::validateZoneId)
    }

    fun normalized(): TaskQuery =
        copy(
            search = search?.trim()?.takeIf { it.isNotEmpty() },
            projectId = projectId?.trim(),
            categoryId = categoryId?.trim(),
            zoneId = zoneId?.trim(),
        )
}

private fun validateZoneId(zone: String) {
    require(zone.isNotBlank()) { "Task query zoneId must not be blank" }
    try {
        ZoneId.of(zone)
    } catch (error: DateTimeException) {
        throw IllegalArgumentException("Invalid zoneId: $zone", error)
    }
}
