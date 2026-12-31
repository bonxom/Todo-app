package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.CachedCollection
import click.orbittodo.android.core.database.WorkspaceDao
import click.orbittodo.android.core.database.WorkspaceProjectEntity
import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.CategoryValidationError
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectValidationError
import click.orbittodo.android.core.model.canCompleteProject
import click.orbittodo.android.core.model.canReopenProject
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.model.validateCategoryDraft
import click.orbittodo.android.core.model.validateProjectDraft
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first

internal class ParentMutations(
    private val remote: WorkspaceRemote,
    private val dao: WorkspaceDao,
    private val sessions: WorkspaceSessions,
    private val locks: MutationLocks,
    private val invalidateReads: () -> Unit,
    private val revalidate: suspend (WorkspaceSession) -> Unit,
) {
    suspend fun execute(
        session: WorkspaceSession,
        change: ParentChange,
    ): AppResult<Unit> {
        val syntaxError = validateInput(change)
        if (syntaxError != null) {
            return AppResult.Failure(syntaxError)
        }
        val lockKey = parentLockKey(change)
        if (!locks.tryAcquire(session, lockKey)) {
            return AppResult.Failure(OrbitError.Validation(OPERATION_IN_PROGRESS_MESSAGE))
        }
        return runLockedParentMutation(session, change, lockKey)
    }

    @Suppress("TooGenericExceptionCaught")
    private suspend fun runLockedParentMutation(
        session: WorkspaceSession,
        change: ParentChange,
        lockKey: String,
    ): AppResult<Unit> =
        try {
            val context =
                when (val checked = validateAgainstCache(session.owner, change)) {
                    is CacheCheckResult.Invalid -> return AppResult.Failure(checked.error)
                    is CacheCheckResult.Valid -> checked.existingProject
                }
            remote.applyParent(session, change)
            commitSuccess(session, change, context)
        } catch (error: CancellationException) {
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            handleFailure(session, change, mapped)
            AppResult.Failure(mapped)
        } finally {
            locks.release(session, lockKey)
        }

    private suspend fun commitSuccess(
        session: WorkspaceSession,
        change: ParentChange,
        existingProject: Project?,
    ): AppResult<Unit> {
        val committed =
            sessions.commitIfCurrent(session) {
                invalidateReads()
                commitParentChange(session.owner, change, existingProject)
            }
        if (!committed) {
            return AppResult.Failure(OrbitError.Unauthorized(SESSION_CHANGED_MESSAGE))
        }
        runBestEffort { revalidate(session) }
        return AppResult.Success(Unit)
    }

    private suspend fun commitParentChange(
        owner: String,
        change: ParentChange,
        existingProject: Project?,
    ) {
        when (change) {
            is ParentChange.DeleteCategory -> dao.deleteCategory(owner, change.id)
            is ParentChange.DeleteProject -> dao.deleteProject(owner, change.id)
            is ParentChange.CreateCategory,
            is ParentChange.EditCategory,
            ->
                dao.invalidateWorkspace(
                    owner = owner,
                    invalidateTaskLists = false,
                    invalidateProjectSummaries = false,
                    invalidateCategories = true,
                )
            is ParentChange.CreateProject,
            is ParentChange.EditProject,
            ->
                dao.invalidateWorkspace(
                    owner = owner,
                    invalidateTaskLists = false,
                    invalidateProjectSummaries = true,
                    invalidateCategories = false,
                )
            is ParentChange.SetProjectStatus -> {
                if (existingProject != null) {
                    dao.upsertProject(owner, existingProject.copy(status = change.status).toEntity(owner))
                }
                dao.invalidateWorkspace(
                    owner = owner,
                    invalidateTaskLists = false,
                    invalidateProjectSummaries = true,
                    invalidateCategories = false,
                )
            }
        }
    }

    private suspend fun handleFailure(
        session: WorkspaceSession,
        change: ParentChange,
        error: OrbitError,
    ) {
        when {
            error is OrbitError.Timeout -> reconcileAmbiguousFailure(session)
            shouldRefreshOnError(error) -> reconcileParentConflict(session, change, error)
        }
    }

    private suspend fun reconcileAmbiguousFailure(session: WorkspaceSession) {
        val committed =
            sessions.commitIfCurrent(session) {
                invalidateReads()
                dao.invalidateWorkspace(
                    owner = session.owner,
                    invalidateTaskLists = true,
                    invalidateProjectSummaries = true,
                    invalidateCategories = true,
                )
            }
        if (committed) {
            runBestEffort { revalidate(session) }
        }
    }

    private suspend fun reconcileParentConflict(
        session: WorkspaceSession,
        change: ParentChange,
        error: OrbitError,
    ) {
        val committed =
            sessions.commitIfCurrent(session) {
                invalidateReads()
                if (error.serverCode == OrbitErrorCodes.CATEGORY_NOT_FOUND && change is ParentChange.DeleteCategory) {
                    dao.deleteCategory(session.owner, change.id)
                } else if (
                    error.serverCode == OrbitErrorCodes.PROJECT_NOT_FOUND &&
                    change is ParentChange.DeleteProject
                ) {
                    dao.deleteProject(session.owner, change.id)
                }
            }
        if (committed) {
            runBestEffort { revalidate(session) }
        }
    }

    private fun validateInput(change: ParentChange): OrbitError? =
        when (change) {
            is ParentChange.CreateCategory -> validateCategoryDraftError(change.draft)
            is ParentChange.EditCategory ->
                validateId(change.id, "Category") ?: validateCategoryDraftError(change.draft)
            is ParentChange.DeleteCategory -> validateId(change.id, "Category")
            is ParentChange.CreateProject -> validateProjectDraftError(change.draft)
            is ParentChange.EditProject ->
                validateId(change.id, "Project") ?: validateProjectDraftError(change.draft)
            is ParentChange.SetProjectStatus -> validateId(change.id, "Project")
            is ParentChange.DeleteProject -> validateId(change.id, "Project")
        }

    private suspend fun validateAgainstCache(
        owner: String,
        change: ParentChange,
    ): CacheCheckResult =
        when (change) {
            is ParentChange.EditCategory -> checkCategoryEditable(owner, change.id)
            is ParentChange.DeleteCategory -> checkCategoryEditable(owner, change.id)
            is ParentChange.SetProjectStatus -> checkProjectStatusChange(owner, change)
            else -> CacheCheckResult.Valid(existingProject = null)
        }

    private suspend fun checkCategoryEditable(
        owner: String,
        categoryId: String,
    ): CacheCheckResult {
        val existing = dao.observeCategories(owner).first().firstOrNull { it.id == categoryId }?.toDomain()
        if (existing != null && isProtectedCategory(existing)) {
            return CacheCheckResult.Invalid(
                OrbitError.Validation("The default category cannot be edited or deleted."),
            )
        }
        return CacheCheckResult.Valid(existingProject = null)
    }

    private suspend fun checkProjectStatusChange(
        owner: String,
        change: ParentChange.SetProjectStatus,
    ): CacheCheckResult {
        val snapshot = dao.observeProjectsSnapshot(owner).first()
        val entity = snapshot?.items?.firstOrNull { it.id == change.id }
        val project = entity?.toDomain()
        if (snapshot != null && entity != null && isFreshProjectSummary(snapshot, entity)) {
            val validationError = validateProjectTransition(entity.toDomain(), change.status)
            if (validationError != null) {
                return CacheCheckResult.Invalid(validationError)
            }
        }
        return CacheCheckResult.Valid(existingProject = project)
    }

    private fun isFreshProjectSummary(
        snapshot: CachedCollection<WorkspaceProjectEntity>,
        entity: WorkspaceProjectEntity,
    ): Boolean = !snapshot.stale && !entity.summaryStale

    private fun validateProjectTransition(
        project: Project,
        target: ProjectStatus,
    ): OrbitError.Validation? =
        when {
            target == ProjectStatus.Completed && !canCompleteProject(project) ->
                OrbitError.Validation(
                    message = "Project cannot be completed yet.",
                    serverCode = OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED,
                )
            target == ProjectStatus.Active && !canReopenProject(project) ->
                OrbitError.Validation(
                    message = "Project is already active.",
                    serverCode = OrbitErrorCodes.PROJECT_STATUS_INVALID,
                )
            else -> null
        }

    private fun validateId(
        id: String,
        label: String,
    ): OrbitError.Validation? = if (id.isBlank()) OrbitError.Validation("$label id must not be blank.") else null

    private fun validateCategoryDraftError(draft: CategoryDraft): OrbitError.Validation? {
        val first = validateCategoryDraft(draft).firstOrNull() ?: return null
        val message =
            when (first) {
                CategoryValidationError.NameBlank -> "Category name must not be blank."
                CategoryValidationError.NameTooLong -> "Category name exceeds maximum length."
                CategoryValidationError.DescriptionTooLong -> "Category description exceeds maximum length."
            }
        return OrbitError.Validation(message = message)
    }

    private fun validateProjectDraftError(draft: ProjectDraft): OrbitError.Validation? {
        val first = validateProjectDraft(draft).firstOrNull() ?: return null
        val message =
            when (first) {
                ProjectValidationError.NameBlank -> "Project name must not be blank."
                ProjectValidationError.NameTooLong -> "Project name exceeds maximum length."
                ProjectValidationError.DescriptionTooLong -> "Project description exceeds maximum length."
                ProjectValidationError.InvalidColor -> "Project color must be a #RRGGBB hex value."
            }
        return OrbitError.Validation(message = message)
    }

    private fun shouldRefreshOnError(error: OrbitError): Boolean = error.serverCode in PARENT_REFRESH_CODES

    private fun parentLockKey(change: ParentChange): String =
        when (change) {
            is ParentChange.CreateCategory -> "category:create"
            is ParentChange.EditCategory -> "category:${change.id}"
            is ParentChange.DeleteCategory -> "category:${change.id}"
            is ParentChange.CreateProject -> "project:create"
            is ParentChange.EditProject -> "project:${change.id}"
            is ParentChange.SetProjectStatus -> "project:${change.id}"
            is ParentChange.DeleteProject -> "project:${change.id}"
        }

    private sealed interface CacheCheckResult {
        data class Valid(
            val existingProject: Project?,
        ) : CacheCheckResult

        data class Invalid(
            val error: OrbitError,
        ) : CacheCheckResult
    }

    private companion object {
        val PARENT_REFRESH_CODES =
            setOf(
                OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED,
                OrbitErrorCodes.PROJECT_ALREADY_COMPLETED,
                OrbitErrorCodes.PROJECT_STATUS_INVALID,
                OrbitErrorCodes.PROJECT_NOT_FOUND,
                OrbitErrorCodes.CATEGORY_NOT_FOUND,
            )
    }
}
