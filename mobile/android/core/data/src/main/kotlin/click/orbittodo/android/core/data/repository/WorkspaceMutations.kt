package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.WorkspaceDao
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.TaskChange
import kotlinx.coroutines.CancellationException

internal class WorkspaceMutations(
    remote: WorkspaceRemote,
    dao: WorkspaceDao,
    private val sessions: WorkspaceSessions,
    private val connectivity: WorkspaceConnectivity,
    overlay: TaskOverlay,
    invalidateReads: () -> Unit,
    revalidate: suspend (WorkspaceSession) -> Unit,
    reloadTask: suspend (String) -> AppResult<Unit>,
) {
    private val locks = MutationLocks()
    private val taskOperations =
        TaskOperations(
            remote = remote,
            dao = dao,
            sessions = sessions,
            overlay = overlay,
            locks = locks,
            invalidateReads = invalidateReads,
            revalidate = revalidate,
            reloadTask = reloadTask,
        )
    private val parentMutations =
        ParentMutations(
            remote = remote,
            dao = dao,
            sessions = sessions,
            locks = locks,
            invalidateReads = invalidateReads,
            revalidate = revalidate,
        )

    suspend fun mutate(change: TaskChange): AppResult<Unit> =
        withGuardedSession { session ->
            taskOperations.execute(session, change)
        }

    suspend fun mutateParent(change: ParentChange): AppResult<Unit> =
        withGuardedSession { session ->
            parentMutations.execute(session, change)
        }

    private suspend fun withGuardedSession(block: suspend (WorkspaceSession) -> AppResult<Unit>): AppResult<Unit> {
        val session =
            sessions.current.value
                ?: return AppResult.Failure(OrbitError.Unauthorized(NOT_SIGNED_IN_MESSAGE))
        if (!connectivity.online.value) {
            return AppResult.Failure(OrbitError.Network(OFFLINE_MUTATION_MESSAGE))
        }
        return block(session)
    }
}

internal class MutationLocks {
    private val lock = Any()
    private val active = mutableSetOf<LockKey>()

    fun tryAcquire(
        session: WorkspaceSession,
        key: String,
    ): Boolean =
        synchronized(lock) {
            active.add(LockKey(session = session, key = key))
        }

    fun release(
        session: WorkspaceSession,
        key: String,
    ) {
        synchronized(lock) {
            active.remove(LockKey(session = session, key = key))
        }
    }

    private data class LockKey(
        val session: WorkspaceSession,
        val key: String,
    )
}

@Suppress("TooGenericExceptionCaught", "SwallowedException")
internal suspend fun runBestEffort(block: suspend () -> Unit) {
    try {
        block()
    } catch (error: CancellationException) {
        throw error
    } catch (_: Throwable) {
        // Best-effort refresh; keep confirmed result or original mutation error.
    }
}

internal const val HTTP_CONFLICT = 409
internal const val NOT_SIGNED_IN_MESSAGE = "Sign in to modify workspace data."
internal const val OFFLINE_MUTATION_MESSAGE = "Changes require an active connection."
internal const val SESSION_CHANGED_MESSAGE = "Session changed before changes could be saved."
internal const val OPERATION_IN_PROGRESS_MESSAGE = "A change for this item is already in progress."
