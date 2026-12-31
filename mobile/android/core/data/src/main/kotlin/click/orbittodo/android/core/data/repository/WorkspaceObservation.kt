package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.database.CachedCollection
import click.orbittodo.android.core.database.CachedPage
import click.orbittodo.android.core.database.WorkspaceCategoryEntity
import click.orbittodo.android.core.database.WorkspaceDao
import click.orbittodo.android.core.database.WorkspaceProjectEntity
import click.orbittodo.android.core.database.WorkspaceTaskEntity
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf

internal data class ActiveObservers(
    val queries: Set<TaskQuery>,
    val taskIds: Set<String>,
    val observeCategories: Boolean,
    val observeProjects: Boolean,
)

@OptIn(ExperimentalCoroutinesApi::class)
internal class WorkspaceObservation(
    private val dao: WorkspaceDao,
    private val sessions: WorkspaceSessions,
    private val readState: WorkspaceReadState,
    private val overlay: TaskOverlay,
) {
    private val lock = Any()
    private val activeQueries = LinkedHashMap<TaskQuery, Int>()
    private val activeTaskIds = LinkedHashMap<String, Int>()
    private var activeCategoriesCount = 0
    private var activeProjectsCount = 0

    fun snapshot(): ActiveObservers =
        synchronized(lock) {
            ActiveObservers(
                queries = activeQueries.keys.toSet(),
                taskIds = activeTaskIds.keys.toSet(),
                observeCategories = activeCategoriesCount > 0,
                observeProjects = activeProjectsCount > 0,
            )
        }

    fun observeTasks(query: TaskQuery): Flow<Snapshot<List<Task>>> {
        val normalized = query.normalized()
        val key = queryCacheKey(normalized)
        val isCalendar = normalized.window != null
        return trackedFlow(
            onRegister = { registerQuery(normalized) },
            onUnregister = { unregisterQuery(normalized) },
        ) {
            sessions.current.flatMapLatest { session ->
                if (session == null) {
                    flowOf(Snapshot())
                } else {
                    val base =
                        combine(
                            dao.observePages(session.owner, key),
                            readState.observe(session, ReadTarget.Query(key)),
                        ) { pages, status ->
                            buildTasksSnapshot(pages, status, isCalendar)
                        }
                    overlay.tasks(session, normalized, base)
                }
            }
        }
    }

    fun observeTask(id: String): Flow<Snapshot<Task>> =
        trackedFlow(
            onRegister = { registerTask(id) },
            onUnregister = { unregisterTask(id) },
        ) {
            sessions.current.flatMapLatest { session ->
                if (session == null) {
                    flowOf(Snapshot())
                } else {
                    val base =
                        combine(
                            dao.observeTask(session.owner, id),
                            readState.observe(session, ReadTarget.TaskDetail(id)),
                        ) { entity, status ->
                            buildTaskDetailSnapshot(entity, status)
                        }
                    overlay.detail(session, id, base)
                }
            }
        }

    fun observeCategories(): Flow<Snapshot<List<Category>>> =
        trackedFlow(
            onRegister = {
                synchronized(lock) {
                    activeCategoriesCount += 1
                }
            },
            onUnregister = {
                synchronized(lock) {
                    activeCategoriesCount = (activeCategoriesCount - 1).coerceAtLeast(0)
                }
            },
        ) {
            sessions.current.flatMapLatest { session ->
                if (session == null) {
                    flowOf(Snapshot())
                } else {
                    combine(
                        dao.observeCategoriesSnapshot(session.owner),
                        readState.observe(session, ReadTarget.Categories),
                    ) { cached, status ->
                        buildCategoriesSnapshot(cached, status)
                    }
                }
            }
        }

    fun observeProjects(): Flow<Snapshot<List<Project>>> =
        trackedFlow(
            onRegister = {
                synchronized(lock) {
                    activeProjectsCount += 1
                }
            },
            onUnregister = {
                synchronized(lock) {
                    activeProjectsCount = (activeProjectsCount - 1).coerceAtLeast(0)
                }
            },
        ) {
            sessions.current.flatMapLatest { session ->
                if (session == null) {
                    flowOf(Snapshot())
                } else {
                    val base =
                        combine(
                            dao.observeProjectsSnapshot(session.owner),
                            readState.observe(session, ReadTarget.Projects),
                        ) { cached, status ->
                            buildProjectsSnapshot(cached, status)
                        }
                    overlay.projects(session, base)
                }
            }
        }

    private fun <T> trackedFlow(
        onRegister: () -> Unit,
        onUnregister: () -> Unit,
        upstream: () -> Flow<Snapshot<T>>,
    ): Flow<Snapshot<T>> =
        flow {
            onRegister()
            try {
                emitAll(upstream().distinctUntilChanged())
            } finally {
                onUnregister()
            }
        }

    private fun registerQuery(query: TaskQuery) {
        synchronized(lock) {
            activeQueries[query] = (activeQueries[query] ?: 0) + 1
        }
    }

    private fun unregisterQuery(query: TaskQuery) {
        synchronized(lock) {
            val next = (activeQueries[query] ?: 0) - 1
            if (next <= 0) {
                activeQueries.remove(query)
            } else {
                activeQueries[query] = next
            }
        }
    }

    private fun registerTask(id: String) {
        synchronized(lock) {
            activeTaskIds[id] = (activeTaskIds[id] ?: 0) + 1
        }
    }

    private fun unregisterTask(id: String) {
        synchronized(lock) {
            val next = (activeTaskIds[id] ?: 0) - 1
            if (next <= 0) {
                activeTaskIds.remove(id)
            } else {
                activeTaskIds[id] = next
            }
        }
    }

    private fun buildTasksSnapshot(
        pages: List<CachedPage>,
        status: ReadStatus,
        isCalendar: Boolean,
    ): Snapshot<List<Task>> {
        if (pages.isEmpty()) {
            return Snapshot(
                value = null,
                syncedAt = null,
                stale = false,
                loading = status.loading,
                error = status.error,
                hasMore = false,
            )
        }
        val seen = HashSet<String>()
        val tasks = ArrayList<Task>()
        for (page in pages) {
            for (entity in page.tasks) {
                if (seen.add(entity.id)) {
                    tasks.add(entity.toDomain())
                }
            }
        }
        val lastPage = pages.last()
        val hasMore = !isCalendar && lastPage.totalPage > 0 && lastPage.pageNo < lastPage.totalPage
        return Snapshot(
            value = tasks,
            syncedAt = pages.maxOf { it.lastSyncedAtEpochMs },
            stale = pages.any { it.stale },
            loading = status.loading,
            error = status.error,
            hasMore = hasMore,
        )
    }

    private fun buildTaskDetailSnapshot(
        entity: WorkspaceTaskEntity?,
        status: ReadStatus,
    ): Snapshot<Task> {
        if (entity == null) {
            return Snapshot(
                value = null,
                syncedAt = null,
                stale = false,
                loading = status.loading,
                error = status.error,
            )
        }
        return Snapshot(
            value = entity.toDomain(),
            syncedAt = status.syncedAt ?: entity.updatedAt,
            stale = status.stale,
            loading = status.loading,
            error = status.error,
        )
    }

    private fun buildCategoriesSnapshot(
        cached: CachedCollection<WorkspaceCategoryEntity>?,
        status: ReadStatus,
    ): Snapshot<List<Category>> {
        if (cached == null) {
            return Snapshot(
                value = null,
                syncedAt = null,
                stale = false,
                loading = status.loading,
                error = status.error,
            )
        }
        return Snapshot(
            value = cached.items.map { it.toDomain() },
            syncedAt = cached.lastSyncedAtEpochMs,
            stale = cached.stale,
            loading = status.loading,
            error = status.error,
        )
    }

    private fun buildProjectsSnapshot(
        cached: CachedCollection<WorkspaceProjectEntity>?,
        status: ReadStatus,
    ): Snapshot<List<Project>> {
        if (cached == null) {
            return Snapshot(
                value = null,
                syncedAt = null,
                stale = false,
                loading = status.loading,
                error = status.error,
            )
        }
        return Snapshot(
            value = cached.items.map { it.toDomain() },
            syncedAt = cached.lastSyncedAtEpochMs,
            stale = cached.stale || cached.items.any { it.summaryStale },
            loading = status.loading,
            error = status.error,
        )
    }
}
