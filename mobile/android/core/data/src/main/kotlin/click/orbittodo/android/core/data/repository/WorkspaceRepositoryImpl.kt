package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.common.ApplicationScope
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.WorkspaceDao
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class WorkspaceRepositoryImpl
    @Inject
    constructor(
        remote: WorkspaceRemote,
        dao: WorkspaceDao,
        private val sessions: WorkspaceSessions,
        private val connectivity: WorkspaceConnectivity,
        @ApplicationScope private val scope: CoroutineScope,
        time: TimeProvider,
    ) : WorkspaceRepository {
        private val overlay = TaskOverlay()
        private val readState = WorkspaceReadState()
        private val observations = WorkspaceObservation(dao, sessions, readState, overlay)
        private val paging = WorkspacePaging(remote, dao, sessions, time, readState)
        private val reads = WorkspaceReads(remote, dao, sessions, time, readState, paging, observations)
        private val mutations =
            WorkspaceMutations(
                remote,
                dao,
                sessions,
                connectivity,
                overlay,
                { readState.invalidateAll() },
                { session -> reads.revalidateActive(session) },
                { id -> refreshTask(id) },
            )

        private val reconnectLock = Any()
        private var reconnectJob: Job? = null

        override val online: StateFlow<Boolean> = connectivity.online

        init {
            startSessionWatcher()
            startConnectivityWatcher()
        }

        override fun observeTasks(query: TaskQuery): Flow<Snapshot<List<Task>>> = observations.observeTasks(query)

        override fun observeTask(id: String): Flow<Snapshot<Task>> = observations.observeTask(id)

        override fun observeCategories(): Flow<Snapshot<List<Category>>> = observations.observeCategories()

        override fun observeProjects(): Flow<Snapshot<List<Project>>> = observations.observeProjects()

        override suspend fun refresh(query: TaskQuery): AppResult<Unit> {
            val session = sessions.current.value ?: return unauthenticatedFailure()
            return reads.refresh(session, query)
        }

        override suspend fun loadMore(query: TaskQuery): AppResult<Unit> {
            val session = sessions.current.value ?: return unauthenticatedFailure()
            return reads.loadMore(session, query)
        }

        override suspend fun refreshTask(id: String): AppResult<Unit> {
            val session = sessions.current.value ?: return unauthenticatedFailure()
            return reads.refreshTask(session, id)
        }

        override suspend fun refreshParents(): AppResult<Unit> {
            val session = sessions.current.value ?: return unauthenticatedFailure()
            return reads.refreshParents(session)
        }

        override suspend fun refreshCategory(id: String): AppResult<Unit> {
            val session = sessions.current.value ?: return unauthenticatedFailure()
            return reads.refreshCategories(session)
        }

        override suspend fun refreshProject(id: String): AppResult<Unit> {
            val session = sessions.current.value ?: return unauthenticatedFailure()
            return reads.refreshProjects(session)
        }

        override suspend fun mutate(change: TaskChange): AppResult<Unit> = mutations.mutate(change)

        override suspend fun mutateParent(change: ParentChange): AppResult<Unit> = mutations.mutateParent(change)

        private fun startSessionWatcher() {
            var lastSession = sessions.current.value
            scope.launch {
                sessions.current.collect { session ->
                    if (session != lastSession) {
                        lastSession = session
                        overlay.retain(session)
                        readState.retain(session)
                        cancelReconnectRevalidation()
                    }
                }
            }
        }

        private fun startConnectivityWatcher() {
            var wasOnline = connectivity.online.value
            scope.launch {
                connectivity.online.collect { isOnline ->
                    if (!wasOnline && isOnline) {
                        val session = sessions.current.value
                        if (session != null) {
                            scheduleReconnectRevalidation(session)
                        }
                    }
                    wasOnline = isOnline
                }
            }
        }

        private fun scheduleReconnectRevalidation(session: WorkspaceSession) {
            synchronized(reconnectLock) {
                reconnectJob?.cancel()
                reconnectJob =
                    scope.launch {
                        reads.revalidateActive(session)
                    }
            }
        }

        private fun cancelReconnectRevalidation() {
            synchronized(reconnectLock) {
                reconnectJob?.cancel()
                reconnectJob = null
            }
        }

        private fun unauthenticatedFailure(): AppResult.Failure =
            AppResult.Failure(OrbitError.Unauthorized(UNAUTHENTICATED_MESSAGE))

        private companion object {
            const val UNAUTHENTICATED_MESSAGE = "Not authenticated"
        }
    }
