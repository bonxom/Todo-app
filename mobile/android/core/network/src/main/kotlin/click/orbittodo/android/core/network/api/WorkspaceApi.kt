package click.orbittodo.android.core.network.api

import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.network.auth.RequestSessionTag
import click.orbittodo.android.core.network.dto.TaskPageDto
import click.orbittodo.android.core.network.dto.toCreateCategoryPayload
import click.orbittodo.android.core.network.dto.toCreateProjectPayload
import click.orbittodo.android.core.network.dto.toCreateTaskPayload
import click.orbittodo.android.core.network.dto.toUpdateCategoryPayload
import click.orbittodo.android.core.network.dto.toUpdateProjectPayload
import click.orbittodo.android.core.network.dto.toUpdateProjectStatusPayload
import click.orbittodo.android.core.network.dto.toUpdateTaskPayload
import click.orbittodo.android.core.network.dto.toWireValue
import java.time.Instant

interface WorkspaceApi : TaskWorkspaceApi, ParentWorkspaceApi

suspend fun WorkspaceApi.tasks(
    tag: RequestSessionTag,
    pageNo: Int,
    pageSize: Int,
    search: String? = null,
    status: TaskStatus? = null,
    projectId: String? = null,
    startDate: Instant? = null,
    endDate: Instant? = null,
): TaskPageDto =
    tasks(
        tag = tag,
        pageNo = pageNo,
        pageSize = pageSize,
        search = search,
        status = status?.toWireValue(),
        projectId = projectId,
        startDate = startDate?.toWireValue(),
        endDate = endDate?.toWireValue(),
    )

suspend fun WorkspaceApi.fetchTasks(
    tag: RequestSessionTag,
    query: TaskQuery,
    pageNo: Int,
    pageSize: Int,
): Page<Task> {
    val normalized = query.normalized()
    val categoryId = normalized.categoryId
    return if (categoryId != null) {
        categoryTasks(
            tag = tag,
            categoryId = categoryId,
            pageNo = pageNo,
            pageSize = pageSize,
        ).toDomain()
    } else {
        tasks(
            tag = tag,
            pageNo = pageNo,
            pageSize = pageSize,
            search = normalized.search,
            status = normalized.status?.toWireValue(),
            projectId = normalized.projectId,
            startDate = normalized.window?.start?.toWireValue(),
            endDate = normalized.window?.endInclusive?.toWireValue(),
        ).toDomain()
    }
}

suspend fun WorkspaceApi.applyTask(
    tag: RequestSessionTag,
    change: TaskChange,
): Task? =
    when (change) {
        is TaskChange.Create ->
            createTask(
                tag = tag,
                payload = change.draft.toCreateTaskPayload(),
            ).toDomain()
        is TaskChange.Edit ->
            updateTask(
                tag = tag,
                id = change.id,
                payload = change.toUpdateTaskPayload(),
            ).toDomain()
        is TaskChange.Transition -> applyTaskTransition(tag = tag, id = change.id, action = change.action)
        is TaskChange.Delete -> {
            deleteTask(tag = tag, id = change.id)
            null
        }
    }

suspend fun WorkspaceApi.applyParent(
    tag: RequestSessionTag,
    change: ParentChange,
) {
    when (change) {
        is ParentChange.CreateCategory ->
            createCategory(
                tag = tag,
                payload = change.draft.toCreateCategoryPayload(),
            )
        is ParentChange.EditCategory ->
            updateCategory(
                tag = tag,
                id = change.id,
                payload = change.draft.toUpdateCategoryPayload(),
            )
        is ParentChange.DeleteCategory ->
            deleteCategory(
                tag = tag,
                id = change.id,
            )
        is ParentChange.CreateProject ->
            createProject(
                tag = tag,
                payload = change.draft.toCreateProjectPayload(),
            )
        is ParentChange.EditProject ->
            updateProject(
                tag = tag,
                id = change.id,
                payload = change.draft.toUpdateProjectPayload(),
            )
        is ParentChange.SetProjectStatus ->
            updateProject(
                tag = tag,
                id = change.id,
                payload = change.status.toUpdateProjectStatusPayload(),
            )
        is ParentChange.DeleteProject ->
            deleteProject(
                tag = tag,
                id = change.id,
            )
    }
}

private suspend fun WorkspaceApi.applyTaskTransition(
    tag: RequestSessionTag,
    id: String,
    action: TaskAction,
): Task =
    when (action) {
        TaskAction.Start -> start(tag = tag, id = id).toDomain()
        TaskAction.Finish -> finish(tag = tag, id = id).toDomain()
        TaskAction.GiveUp -> giveUp(tag = tag, id = id).toDomain()
        TaskAction.Restore ->
            updateTask(
                tag = tag,
                id = id,
                payload = TaskStatus.InProgress.toUpdateTaskPayload(),
            ).toDomain()
    }
