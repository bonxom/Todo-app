package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.database.WorkspaceCategoryEntity
import click.orbittodo.android.core.database.WorkspaceProjectEntity
import click.orbittodo.android.core.database.WorkspaceTaskEntity
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskStatus
import java.time.Instant

internal fun Task.toEntity(owner: String): WorkspaceTaskEntity =
    WorkspaceTaskEntity(
        ownerId = owner,
        id = id,
        title = title,
        description = description,
        status = status.name,
        priority = priority.name,
        categoryId = categoryId,
        projectId = projectId,
        startDate = startDate?.toEpochMilli(),
        dueDate = dueDate?.toEpochMilli(),
        completedAt = completedAt?.toEpochMilli(),
        createdAt = createdAt?.toEpochMilli(),
        updatedAt = updatedAt?.toEpochMilli(),
    )

internal fun WorkspaceTaskEntity.toDomain(): Task =
    Task(
        id = id,
        title = title,
        description = description,
        status = status.toTaskStatus(),
        priority = priority.toPriority(),
        categoryId = categoryId,
        projectId = projectId,
        startDate = startDate?.let(Instant::ofEpochMilli),
        dueDate = dueDate?.let(Instant::ofEpochMilli),
        completedAt = completedAt?.let(Instant::ofEpochMilli),
        createdAt = createdAt?.let(Instant::ofEpochMilli),
        updatedAt = updatedAt?.let(Instant::ofEpochMilli),
    )

internal fun Category.toEntity(owner: String): WorkspaceCategoryEntity =
    WorkspaceCategoryEntity(
        ownerId = owner,
        id = id,
        name = name,
        description = description,
        createdAt = createdAt?.toEpochMilli(),
        updatedAt = updatedAt?.toEpochMilli(),
    )

internal fun WorkspaceCategoryEntity.toDomain(): Category =
    Category(
        id = id,
        name = name,
        description = description,
        createdAt = createdAt?.let(Instant::ofEpochMilli),
        updatedAt = updatedAt?.let(Instant::ofEpochMilli),
    )

internal fun Project.toEntity(owner: String): WorkspaceProjectEntity =
    WorkspaceProjectEntity(
        ownerId = owner,
        id = id,
        name = name,
        description = description,
        color = color,
        status = status.name,
        summaryTotalCount = summary.totalTasks,
        summaryFinishedCount = summary.finishedTasks,
        summaryPendingCount = summary.pendingTasks,
        summaryInProgressCount = summary.inProgressTasks,
        summaryCompletedCount = summary.completedTasks,
        summaryGivenUpCount = summary.givenUpTasks,
        summaryScheduledCount = summary.scheduledTasks,
        summaryCanComplete = summary.canComplete,
        summaryCompletionRate = summary.completionRate,
        summaryStale = false,
        createdAt = createdAt?.toEpochMilli(),
        updatedAt = updatedAt?.toEpochMilli(),
    )

internal fun WorkspaceProjectEntity.toDomain(): Project =
    Project(
        id = id,
        name = name,
        description = description,
        color = color,
        status = status.toProjectStatus(),
        summary =
            ProjectSummary(
                totalTasks = summaryTotalCount,
                finishedTasks = summaryFinishedCount,
                pendingTasks = summaryPendingCount,
                inProgressTasks = summaryInProgressCount,
                completedTasks = summaryCompletedCount,
                givenUpTasks = summaryGivenUpCount,
                scheduledTasks = summaryScheduledCount,
                canComplete = summaryCanComplete,
                completionRate = summaryCompletionRate,
            ),
        createdAt = createdAt?.let(Instant::ofEpochMilli),
        updatedAt = updatedAt?.let(Instant::ofEpochMilli),
    )

private fun String.toTaskStatus(): TaskStatus =
    when (trim().lowercase()) {
        "pending" -> TaskStatus.Pending
        "inprogress", "in-progress" -> TaskStatus.InProgress
        "completed" -> TaskStatus.Completed
        "givenup", "given-up" -> TaskStatus.GivenUp
        else -> TaskStatus.InProgress
    }

private fun String.toPriority(): Priority =
    when (trim().lowercase()) {
        "low" -> Priority.Low
        "medium" -> Priority.Medium
        "high" -> Priority.High
        else -> Priority.Medium
    }

private fun String.toProjectStatus(): ProjectStatus =
    when (trim().lowercase()) {
        "completed" -> ProjectStatus.Completed
        else -> ProjectStatus.Active
    }
