package click.orbittodo.android.core.model

import java.time.Instant

const val TASK_TITLE_MAX_LENGTH = 200
const val TASK_DESCRIPTION_MAX_LENGTH = 1000
const val TASK_SEARCH_MAX_LENGTH = 200
const val PARENT_NAME_MAX_LENGTH = 100
const val PARENT_DESCRIPTION_MAX_LENGTH = 500
const val DEFAULT_CATEGORY_NAME = "Uncategorized"
const val STANDALONE_PROJECT_ID = "standalone"

private val PROJECT_COLOR_REGEX = Regex("^#[0-9A-Fa-f]{6}$")

enum class TaskValidationError {
    TitleBlank,
    TitleTooLong,
    DescriptionTooLong,
    InvertedDateRange,
    InvalidCategoryId,
    InvalidProjectId,
    CompletedProjectAssignment,
}

enum class CategoryValidationError {
    NameBlank,
    NameTooLong,
    DescriptionTooLong,
}

enum class ProjectValidationError {
    NameBlank,
    NameTooLong,
    DescriptionTooLong,
    InvalidColor,
}

sealed interface FieldChange<out T> {
    data object Unchanged : FieldChange<Nothing>

    data class Set<T>(
        val value: T,
    ) : FieldChange<T>

    data object Clear : FieldChange<Nothing>
}

data class TaskPatch(
    val title: FieldChange<String> = FieldChange.Unchanged,
    val description: FieldChange<String> = FieldChange.Unchanged,
    val priority: FieldChange<Priority> = FieldChange.Unchanged,
    val categoryId: FieldChange<String> = FieldChange.Unchanged,
    val projectId: FieldChange<String> = FieldChange.Unchanged,
    val startDate: FieldChange<Instant> = FieldChange.Unchanged,
    val dueDate: FieldChange<Instant> = FieldChange.Unchanged,
) {
    val isEmpty: Boolean
        get() =
            title == FieldChange.Unchanged &&
                description == FieldChange.Unchanged &&
                priority == FieldChange.Unchanged &&
                categoryId == FieldChange.Unchanged &&
                projectId == FieldChange.Unchanged &&
                startDate == FieldChange.Unchanged &&
                dueDate == FieldChange.Unchanged
}

fun allowedActions(status: TaskStatus): Set<TaskAction> =
    when (status) {
        TaskStatus.Pending -> setOf(TaskAction.Start)
        TaskStatus.InProgress -> setOf(TaskAction.Finish, TaskAction.GiveUp)
        TaskStatus.Completed -> setOf(TaskAction.Restore)
        TaskStatus.GivenUp -> setOf(TaskAction.Restore)
    }

fun canAssignProject(
    project: Project,
    currentProjectId: String?,
): Boolean = project.status == ProjectStatus.Active || project.id == currentProjectId

fun validateTaskDraft(
    draft: TaskDraft,
    before: Task? = null,
    assignedProject: Project? = null,
): Set<TaskValidationError> {
    val errors = mutableSetOf<TaskValidationError>()
    validateTaskText(draft, errors)
    validateTaskSchedule(draft, before, errors)
    validateTaskAssignments(draft, before, assignedProject, errors)
    return errors
}

fun isProtectedCategory(category: Category): Boolean = category.name == DEFAULT_CATEGORY_NAME

fun validateCategoryDraft(draft: CategoryDraft): Set<CategoryValidationError> {
    val errors = mutableSetOf<CategoryValidationError>()
    val trimmedName = draft.name.trim()
    if (trimmedName.isEmpty()) {
        errors += CategoryValidationError.NameBlank
    } else if (trimmedName.length > PARENT_NAME_MAX_LENGTH) {
        errors += CategoryValidationError.NameTooLong
    }
    if (draft.description.length > PARENT_DESCRIPTION_MAX_LENGTH) {
        errors += CategoryValidationError.DescriptionTooLong
    }
    return errors
}

fun validateProjectDraft(draft: ProjectDraft): Set<ProjectValidationError> {
    val errors = mutableSetOf<ProjectValidationError>()
    val trimmedName = draft.name.trim()
    if (trimmedName.isEmpty()) {
        errors += ProjectValidationError.NameBlank
    } else if (trimmedName.length > PARENT_NAME_MAX_LENGTH) {
        errors += ProjectValidationError.NameTooLong
    }
    if (draft.description.length > PARENT_DESCRIPTION_MAX_LENGTH) {
        errors += ProjectValidationError.DescriptionTooLong
    }
    val color = draft.color
    if (color != null && !PROJECT_COLOR_REGEX.matches(color)) {
        errors += ProjectValidationError.InvalidColor
    }
    return errors
}

fun canCompleteProject(project: Project): Boolean =
    project.status == ProjectStatus.Active && project.summary.canComplete

fun canReopenProject(project: Project): Boolean = project.status == ProjectStatus.Completed

fun diffTaskDraft(
    before: Task,
    after: TaskDraft,
): TaskPatch {
    val beforeTitle = before.title.trim()
    val afterTitle = after.title.trim()
    val titleChange =
        if (afterTitle == beforeTitle) {
            FieldChange.Unchanged
        } else {
            FieldChange.Set(afterTitle)
        }
    val priorityChange =
        if (after.priority == before.priority) {
            FieldChange.Unchanged
        } else {
            FieldChange.Set(after.priority)
        }

    return TaskPatch(
        title = titleChange,
        description = diffDescription(before.description, after.description),
        priority = priorityChange,
        categoryId = diffOptional(before.categoryId, after.categoryId),
        projectId = diffOptional(before.projectId, after.projectId),
        startDate = diffOptional(before.startDate, after.startDate),
        dueDate = diffOptional(before.dueDate, after.dueDate),
    )
}

private fun validateTaskText(
    draft: TaskDraft,
    errors: MutableSet<TaskValidationError>,
) {
    val trimmedTitle = draft.title.trim()
    if (trimmedTitle.isEmpty()) {
        errors += TaskValidationError.TitleBlank
    } else if (trimmedTitle.length > TASK_TITLE_MAX_LENGTH) {
        errors += TaskValidationError.TitleTooLong
    }
    if (draft.description.length > TASK_DESCRIPTION_MAX_LENGTH) {
        errors += TaskValidationError.DescriptionTooLong
    }
}

private fun validateTaskSchedule(
    draft: TaskDraft,
    before: Task?,
    errors: MutableSet<TaskValidationError>,
) {
    val start = draft.startDate
    val due = draft.dueDate
    if (start != null && due != null && start.isAfter(due)) {
        val isUnchangedLegacyInverted =
            before != null &&
                before.startDate == start &&
                before.dueDate == due
        if (!isUnchangedLegacyInverted) {
            errors += TaskValidationError.InvertedDateRange
        }
    }
}

private fun validateTaskAssignments(
    draft: TaskDraft,
    before: Task?,
    assignedProject: Project?,
    errors: MutableSet<TaskValidationError>,
) {
    if (draft.categoryId != null && draft.categoryId.isBlank()) {
        errors += TaskValidationError.InvalidCategoryId
    }
    if (draft.projectId != null && draft.projectId.isBlank()) {
        errors += TaskValidationError.InvalidProjectId
        return
    }
    if (assignedProject != null) {
        if (draft.projectId != assignedProject.id) {
            errors += TaskValidationError.InvalidProjectId
        } else if (!canAssignProject(assignedProject, currentProjectId = before?.projectId)) {
            errors += TaskValidationError.CompletedProjectAssignment
        }
    }
}

private fun diffDescription(
    before: String?,
    after: String,
): FieldChange<String> {
    val normalizedBefore = before.orEmpty()
    return when {
        after == normalizedBefore -> FieldChange.Unchanged
        after.isEmpty() -> FieldChange.Clear
        else -> FieldChange.Set(after)
    }
}

private fun <T> diffOptional(
    before: T?,
    after: T?,
): FieldChange<T> =
    when {
        after == before -> FieldChange.Unchanged
        after == null -> FieldChange.Clear
        else -> FieldChange.Set(after)
    }
