package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.WorkspaceDao
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch

internal class WorkspaceReads(
    private val remote: WorkspaceRemote,
    private val dao: WorkspaceDao,
    private val sessions: WorkspaceSessions,
    private val time: TimeProvider,
    private val readState: WorkspaceReadState,
    private val paging: WorkspacePaging,
    private val observations: WorkspaceObservation,
) {
    suspend fun refresh(
        session: WorkspaceSession,
        query: TaskQuery,
    ): AppResult<Unit> = paging.refresh(session, query)

    suspend fun loadMore(
        session: WorkspaceSession,
        query: TaskQuery,
    ): AppResult<Unit> = paging.loadMore(session, query)

    @Suppress("TooGenericExceptionCaught")
    suspend fun refreshTask(
        session: WorkspaceSession,
        id: String,
    ): AppResult<Unit> {
        val token = readState.beginRefresh(session, ReadTarget.TaskDetail(id))
        return try {
            val task = remote.task(session, id)
            val syncedAt = time.nowEpochMillis()
            commitIfValid(session, token, syncedAt) {
                dao.upsertTask(
                    owner = session.owner,
                    task = task.toEntity(session.owner),
                    invalidateWorkspace = false,
                )
            }
            AppResult.Success(Unit)
        } catch (error: CancellationException) {
            readState.finishCancelled(token)
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            if (isMissingOrForbiddenTaskError(mapped)) {
                sessions.commitIfCurrent(session) {
                    if (readState.isValid(token)) {
                        dao.invalidateTask(session.owner, id)
                    }
                }
            }
            readState.finishFailure(token, mapped)
            AppResult.Failure(mapped)
        }
    }

    @Suppress("TooGenericExceptionCaught")
    suspend fun refreshCategories(session: WorkspaceSession): AppResult<Unit> {
        val token = readState.beginRefresh(session, ReadTarget.Categories)
        return try {
            val categories = remote.categories(session)
            val syncedAt = time.nowEpochMillis()
            commitIfValid(session, token, syncedAt) {
                dao.replaceCategories(
                    owner = session.owner,
                    categories = categories.map { it.toEntity(session.owner) },
                    syncedAtEpochMs = syncedAt,
                )
            }
            AppResult.Success(Unit)
        } catch (error: CancellationException) {
            readState.finishCancelled(token)
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            readState.finishFailure(token, mapped)
            AppResult.Failure(mapped)
        }
    }

    @Suppress("TooGenericExceptionCaught")
    suspend fun refreshProjects(session: WorkspaceSession): AppResult<Unit> {
        val token = readState.beginRefresh(session, ReadTarget.Projects)
        return try {
            val projects = remote.projects(session)
            val syncedAt = time.nowEpochMillis()
            commitIfValid(session, token, syncedAt) {
                dao.replaceProjects(
                    owner = session.owner,
                    projects = projects.map { it.toEntity(session.owner) },
                    syncedAtEpochMs = syncedAt,
                )
            }
            AppResult.Success(Unit)
        } catch (error: CancellationException) {
            readState.finishCancelled(token)
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            readState.finishFailure(token, mapped)
            AppResult.Failure(mapped)
        }
    }

    suspend fun refreshParents(session: WorkspaceSession): AppResult<Unit> =
        coroutineScope {
            val categoriesResult = async { refreshCategories(session) }
            val projectsResult = async { refreshProjects(session) }
            val first = categoriesResult.await()
            val second = projectsResult.await()
            when {
                first is AppResult.Failure -> first
                second is AppResult.Failure -> second
                else -> AppResult.Success(Unit)
            }
        }

    suspend fun revalidateActive(session: WorkspaceSession) {
        if (sessions.current.value != session) {
            return
        }
        val active = observations.snapshot()
        coroutineScope {
            for (query in active.queries) {
                launch { refresh(session, query) }
            }
            for (taskId in active.taskIds) {
                launch { refreshTask(session, taskId) }
            }
            if (active.observeCategories) {
                launch { refreshCategories(session) }
            }
            if (active.observeProjects) {
                launch { refreshProjects(session) }
            }
        }
    }

    private suspend fun commitIfValid(
        session: WorkspaceSession,
        token: ReadToken,
        syncedAt: Long,
        write: suspend () -> Unit,
    ) {
        val sessionValid =
            sessions.commitIfCurrent(session) {
                if (readState.isValid(token)) {
                    write()
                    readState.finishSuccess(token, syncedAt = syncedAt)
                }
            }
        if (!sessionValid) {
            readState.finishCancelled(token)
        }
    }

    private fun isMissingOrForbiddenTaskError(error: OrbitError): Boolean =
        when (error) {
            is OrbitError.Forbidden -> true
            is OrbitError.Server ->
                error.httpStatus == HTTP_NOT_FOUND ||
                    error.serverCode == OrbitErrorCodes.TASK_NOT_FOUND ||
                    error.serverCode == OrbitErrorCodes.TASK_ACCESS_DENIED
            else ->
                error.serverCode == OrbitErrorCodes.TASK_NOT_FOUND ||
                    error.serverCode == OrbitErrorCodes.TASK_ACCESS_DENIED
        }

    private companion object {
        const val HTTP_NOT_FOUND = 404
    }
}
