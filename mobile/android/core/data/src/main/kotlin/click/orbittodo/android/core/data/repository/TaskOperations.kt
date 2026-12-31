package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.WorkspaceDao
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.TaskValidationError
import click.orbittodo.android.core.model.allowedActions
import click.orbittodo.android.core.model.diffTaskDraft
import click.orbittodo.android.core.model.validateTaskDraft
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import java.util.UUID

internal class TaskOperations(
    private val remote: WorkspaceRemote,
    private val dao: WorkspaceDao,
    private val sessions: WorkspaceSessions,
    private val overlay: TaskOverlay,
    private val locks: MutationLocks,
    private val invalidateReads: () -> Unit,
    private val revalidate: suspend (WorkspaceSession) -> Unit,
    private val reloadTask: suspend (String) -> AppResult<Unit>,
) {
    suspend fun execute(
        session: WorkspaceSession,
        change: TaskChange,
    ): AppResult<Unit> {
        val prepared =
            when (val prep = prepareOperation(session, change)) {
                is PrepareResult.Invalid -> return AppResult.Failure(prep.error)
                is PrepareResult.Ready -> prep.operation
            }
        if (!locks.tryAcquire(session, prepared.lockKey)) {
            return AppResult.Failure(OrbitError.Validation(OPERATION_IN_PROGRESS_MESSAGE))
        }
        return runLockedTaskOperation(session, change, prepared)
    }

    @Suppress("TooGenericExceptionCaught")
    private suspend fun runLockedTaskOperation(
        session: WorkspaceSession,
        change: TaskChange,
        operation: PreparedTaskOperation,
    ): AppResult<Unit> {
        var overlayAdded = false
        try {
            if (!overlay.put(session, operation.entry)) {
                return AppResult.Failure(OrbitError.Validation(OPERATION_IN_PROGRESS_MESSAGE))
            }
            overlayAdded = true

            val saved = remote.applyTask(session, change)
            return commitSuccess(session, change, saved)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            handleFailure(session, change, mapped)
            return AppResult.Failure(mapped)
        } finally {
            if (overlayAdded) {
                overlay.remove(session, operation.entry.operationId)
            }
            locks.release(session, operation.lockKey)
        }
    }

    private suspend fun commitSuccess(
        session: WorkspaceSession,
        change: TaskChange,
        saved: Task?,
    ): AppResult<Unit> {
        val committed =
            sessions.commitIfCurrent(session) {
                invalidateReads()
                commitTaskChange(session.owner, change, saved)
            }
        if (!committed) {
            return AppResult.Failure(OrbitError.Unauthorized(SESSION_CHANGED_MESSAGE))
        }
        runBestEffort { revalidate(session) }
        return AppResult.Success(Unit)
    }

    private suspend fun commitTaskChange(
        owner: String,
        change: TaskChange,
        saved: Task?,
    ) {
        if (change is TaskChange.Delete) {
            dao.deleteTask(owner, change.id)
        } else if (saved != null) {
            dao.upsertTask(
                owner = owner,
                task = saved.toEntity(owner),
                invalidateWorkspace = true,
            )
        } else {
            dao.invalidateWorkspace(owner)
        }
    }

    private suspend fun handleFailure(
        session: WorkspaceSession,
        change: TaskChange,
        error: OrbitError,
    ) {
        val taskId = existingTaskId(change)
        when {
            error is OrbitError.Timeout -> reconcileAmbiguousFailure(session, taskId)
            isTaskMissingError(error) -> reconcileMissingTask(session, taskId)
            isTaskConflictError(error) -> reconcileTaskConflict(session, taskId)
            isMissingAssignmentError(error) -> reconcileMissingAssignment(session)
        }
    }

    private suspend fun reconcileAmbiguousFailure(
        session: WorkspaceSession,
        taskId: String?,
    ) {
        val committed =
            sessions.commitIfCurrent(session) {
                invalidateReads()
                dao.invalidateWorkspace(session.owner)
            }
        if (committed) {
            if (taskId != null) {
                runBestEffort { reloadTask(taskId) }
            }
            runBestEffort { revalidate(session) }
        }
    }

    private suspend fun reconcileMissingTask(
        session: WorkspaceSession,
        taskId: String?,
    ) {
        val committed =
            sessions.commitIfCurrent(session) {
                invalidateReads()
                if (taskId != null) {
                    dao.invalidateTask(session.owner, taskId)
                }
            }
        if (committed) {
            runBestEffort { revalidate(session) }
        }
    }

    private suspend fun reconcileTaskConflict(
        session: WorkspaceSession,
        taskId: String?,
    ) {
        val committed = sessions.commitIfCurrent(session) { invalidateReads() }
        if (!committed) return
        if (taskId != null) {
            runBestEffort { reloadTask(taskId) }
        }
        runBestEffort { revalidate(session) }
    }

    private suspend fun reconcileMissingAssignment(session: WorkspaceSession) {
        val committed = sessions.commitIfCurrent(session) { invalidateReads() }
        if (committed) {
            runBestEffort { revalidate(session) }
        }
    }

    private suspend fun prepareOperation(
        session: WorkspaceSession,
        change: TaskChange,
    ): PrepareResult =
        when (change) {
            is TaskChange.Create -> prepareCreate(session, change.draft)
            is TaskChange.Edit -> prepareEdit(session, change)
            is TaskChange.Transition -> prepareTransition(session, change)
            is TaskChange.Delete -> prepareDelete(session, change)
        }

    private suspend fun prepareCreate(
        session: WorkspaceSession,
        draft: TaskDraft,
    ): PrepareResult {
        val project = findCachedProject(session.owner, draft.projectId)
        val errors = validateTaskDraft(draft = draft, before = null, assignedProject = project)
        if (errors.isNotEmpty()) {
            return PrepareResult.Invalid(taskValidationError(errors))
        }
        val operationId = UUID.randomUUID().toString()
        val pendingId = "$PENDING_TASK_PREFIX$operationId"
        val optimisticTask =
            Task(
                id = pendingId,
                title = draft.title.trim(),
                description = draft.description.takeIf { it.isNotEmpty() },
                status = TaskStatus.InProgress,
                priority = draft.priority,
                categoryId = draft.categoryId,
                projectId = draft.projectId,
                startDate = draft.startDate,
                dueDate = draft.dueDate,
            )
        return PrepareResult.Ready(
            PreparedTaskOperation(
                lockKey = taskLockKey(pendingId),
                entry = PendingTaskEntry.Create(operationId = operationId, task = optimisticTask),
            ),
        )
    }

    private suspend fun prepareEdit(
        session: WorkspaceSession,
        change: TaskChange.Edit,
    ): PrepareResult {
        if (change.id.isBlank()) {
            return PrepareResult.Invalid(OrbitError.Validation("Task id must not be blank."))
        }
        val project = findCachedProject(session.owner, change.after.projectId)
        val errors = validateTaskDraft(draft = change.after, before = change.before, assignedProject = project)
        if (errors.isNotEmpty()) {
            return PrepareResult.Invalid(taskValidationError(errors))
        }
        val patch = diffTaskDraft(change.before, change.after)
        if (patch.isEmpty) {
            return PrepareResult.Invalid(
                OrbitError.Validation(
                    message = "No changes to save.",
                    serverCode = OrbitErrorCodes.TASK_NO_FIELDS_TO_UPDATE,
                ),
            )
        }
        val fallbackTask = applyTaskPatch(change.before, patch)
        val entry =
            PendingTaskEntry.Edit(
                operationId = UUID.randomUUID().toString(),
                taskId = change.id,
                patch = patch,
                fallbackTask = fallbackTask,
                affectedProjectIds = setOfNotNull(change.before.projectId, change.after.projectId),
            )
        return PrepareResult.Ready(
            PreparedTaskOperation(lockKey = taskLockKey(change.id), entry = entry),
        )
    }

    private suspend fun prepareTransition(
        session: WorkspaceSession,
        change: TaskChange.Transition,
    ): PrepareResult {
        if (change.id.isBlank()) {
            return PrepareResult.Invalid(OrbitError.Validation("Task id must not be blank."))
        }
        val existing = dao.observeTask(session.owner, change.id).first()?.toDomain()
        if (existing != null && change.action !in allowedActions(existing.status)) {
            return PrepareResult.Invalid(
                OrbitError.Validation(
                    message = "Action is not allowed for the current task status.",
                    serverCode = OrbitErrorCodes.TASK_STATUS_INVALID,
                ),
            )
        }
        val entry =
            PendingTaskEntry.Transition(
                operationId = UUID.randomUUID().toString(),
                taskId = change.id,
                targetStatus = targetStatusFor(change.action),
                fallbackTask = existing,
                affectedProjectIds = setOfNotNull(existing?.projectId),
                affectsUnknownProject = existing == null,
            )
        return PrepareResult.Ready(
            PreparedTaskOperation(lockKey = taskLockKey(change.id), entry = entry),
        )
    }

    private suspend fun prepareDelete(
        session: WorkspaceSession,
        change: TaskChange.Delete,
    ): PrepareResult {
        if (change.id.isBlank()) {
            return PrepareResult.Invalid(OrbitError.Validation("Task id must not be blank."))
        }
        val existing = dao.observeTask(session.owner, change.id).first()?.toDomain()
        val entry =
            PendingTaskEntry.Delete(
                operationId = UUID.randomUUID().toString(),
                taskId = change.id,
                affectedProjectIds = setOfNotNull(existing?.projectId),
                affectsUnknownProject = existing == null,
            )
        return PrepareResult.Ready(
            PreparedTaskOperation(lockKey = taskLockKey(change.id), entry = entry),
        )
    }

    private suspend fun findCachedProject(
        owner: String,
        projectId: String?,
    ): Project? {
        val targetId = projectId?.takeIf { it.isNotBlank() } ?: return null
        return dao.observeProjects(owner).first().firstOrNull { it.id == targetId }?.toDomain()
    }

    private fun existingTaskId(change: TaskChange): String? =
        when (change) {
            is TaskChange.Create -> null
            is TaskChange.Edit -> change.id
            is TaskChange.Transition -> change.id
            is TaskChange.Delete -> change.id
        }

    private fun targetStatusFor(action: TaskAction): TaskStatus =
        when (action) {
            TaskAction.Start -> TaskStatus.InProgress
            TaskAction.Finish -> TaskStatus.Completed
            TaskAction.GiveUp -> TaskStatus.GivenUp
            TaskAction.Restore -> TaskStatus.InProgress
        }

    private fun isTaskConflictError(error: OrbitError): Boolean =
        error.serverCode in TASK_CONFLICT_CODES ||
            (error is OrbitError.Server && error.httpStatus == HTTP_CONFLICT)

    private fun isTaskMissingError(error: OrbitError): Boolean = error.serverCode in TASK_MISSING_CODES

    private fun isMissingAssignmentError(error: OrbitError): Boolean = error.serverCode in ASSIGNMENT_MISSING_CODES

    private fun taskValidationError(errors: Set<TaskValidationError>): OrbitError.Validation {
        val first = errors.first()
        val message =
            when (first) {
                TaskValidationError.TitleBlank -> "Task title must not be blank."
                TaskValidationError.TitleTooLong -> "Task title exceeds maximum length."
                TaskValidationError.DescriptionTooLong -> "Task description exceeds maximum length."
                TaskValidationError.InvertedDateRange -> "Start date must not be after due date."
                TaskValidationError.InvalidCategoryId -> "Selected category is invalid."
                TaskValidationError.InvalidProjectId -> "Selected project is invalid."
                TaskValidationError.CompletedProjectAssignment ->
                    "Tasks cannot be assigned to a completed project."
            }
        return OrbitError.Validation(message = message)
    }

    private fun taskLockKey(id: String): String = "task:$id"

    private sealed interface PrepareResult {
        data class Ready(
            val operation: PreparedTaskOperation,
        ) : PrepareResult

        data class Invalid(
            val error: OrbitError,
        ) : PrepareResult
    }

    private data class PreparedTaskOperation(
        val lockKey: String,
        val entry: PendingTaskEntry,
    )

    private companion object {
        const val PENDING_TASK_PREFIX = "pending-"
        val TASK_CONFLICT_CODES =
            setOf(
                OrbitErrorCodes.TASK_STATUS_INVALID,
                OrbitErrorCodes.TASK_CANNOT_START,
                OrbitErrorCodes.TASK_CANNOT_GIVE_UP,
                OrbitErrorCodes.TASK_CANNOT_FINISH,
            )
        val TASK_MISSING_CODES =
            setOf(
                OrbitErrorCodes.TASK_NOT_FOUND,
                OrbitErrorCodes.TASK_ACCESS_DENIED,
            )
        val ASSIGNMENT_MISSING_CODES =
            setOf(
                OrbitErrorCodes.CATEGORY_NOT_FOUND,
                OrbitErrorCodes.PROJECT_NOT_FOUND,
            )
    }
}
