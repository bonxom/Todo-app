package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.model.FieldChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskPatch
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map

internal sealed interface PendingTaskEntry {
    val operationId: String
    val taskId: String
    val affectedProjectIds: Set<String>
    val affectsUnknownProject: Boolean

    data class Create(
        override val operationId: String,
        val task: Task,
    ) : PendingTaskEntry {
        override val taskId: String = task.id
        override val affectedProjectIds: Set<String> = setOfNotNull(task.projectId)
        override val affectsUnknownProject: Boolean = false
    }

    data class Edit(
        override val operationId: String,
        override val taskId: String,
        val patch: TaskPatch,
        val fallbackTask: Task,
        override val affectedProjectIds: Set<String>,
    ) : PendingTaskEntry {
        override val affectsUnknownProject: Boolean = false
    }

    data class Transition(
        override val operationId: String,
        override val taskId: String,
        val targetStatus: TaskStatus,
        val fallbackTask: Task?,
        override val affectedProjectIds: Set<String>,
        override val affectsUnknownProject: Boolean,
    ) : PendingTaskEntry

    data class Delete(
        override val operationId: String,
        override val taskId: String,
        override val affectedProjectIds: Set<String>,
        override val affectsUnknownProject: Boolean,
    ) : PendingTaskEntry
}

internal class TaskOverlay {
    private val lock = Any()
    private val state = MutableStateFlow<Map<WorkspaceSession, List<PendingTaskEntry>>>(emptyMap())

    fun tasks(
        session: WorkspaceSession,
        query: TaskQuery,
        source: Flow<Snapshot<List<Task>>>,
    ): Flow<Snapshot<List<Task>>> {
        val normalized = query.normalized()
        return combine(source, entriesFor(session)) { snapshot, entries ->
            applyTasksOverlay(snapshot, normalized, entries)
        }
    }

    fun detail(
        session: WorkspaceSession,
        id: String,
        source: Flow<Snapshot<Task>>,
    ): Flow<Snapshot<Task>> =
        combine(source, entriesFor(session)) { snapshot, entries ->
            applyDetailOverlay(snapshot, id, entries)
        }

    fun projects(
        session: WorkspaceSession,
        source: Flow<Snapshot<List<Project>>>,
    ): Flow<Snapshot<List<Project>>> =
        combine(source, entriesFor(session)) { snapshot, entries ->
            applyProjectsOverlay(snapshot, entries)
        }

    fun retain(session: WorkspaceSession?) {
        synchronized(lock) {
            state.value =
                if (session == null) {
                    emptyMap()
                } else {
                    val kept = state.value[session]
                    if (kept.isNullOrEmpty()) emptyMap() else mapOf(session to kept)
                }
        }
    }

    internal fun put(
        session: WorkspaceSession,
        entry: PendingTaskEntry,
    ): Boolean =
        synchronized(lock) {
            val existing = state.value[session].orEmpty()
            if (existing.any { it.taskId == entry.taskId }) {
                false
            } else {
                val updated = state.value.toMutableMap()
                updated[session] = existing + entry
                state.value = updated
                true
            }
        }

    internal fun remove(
        session: WorkspaceSession,
        operationId: String,
    ) {
        synchronized(lock) {
            val existing = state.value[session] ?: return
            val remaining = existing.filterNot { it.operationId == operationId }
            if (remaining.size == existing.size) return
            val updated = state.value.toMutableMap()
            if (remaining.isEmpty()) {
                updated.remove(session)
            } else {
                updated[session] = remaining
            }
            state.value = updated
        }
    }

    private fun entriesFor(session: WorkspaceSession): Flow<List<PendingTaskEntry>> =
        state.map { it[session].orEmpty() }.distinctUntilChanged()

    private fun applyTasksOverlay(
        snapshot: Snapshot<List<Task>>,
        query: TaskQuery,
        entries: List<PendingTaskEntry>,
    ): Snapshot<List<Task>> {
        val baseTasks = snapshot.value
        if (baseTasks == null || entries.isEmpty()) {
            return snapshot
        }

        val entriesByTaskId = entries.associateBy(PendingTaskEntry::taskId)
        val result = mutableListOf<Task>()
        val pendingIds = snapshot.pendingIds.toMutableSet()
        val seenIds = mutableSetOf<String>()

        for (task in baseTasks) {
            seenIds += task.id
            val resolved = resolveExistingTask(task, entriesByTaskId[task.id], query)
            if (resolved != null) {
                result += resolved.task
                if (resolved.pending) {
                    pendingIds += resolved.task.id
                }
            }
        }

        appendUnseenEntries(
            entries = entries,
            seenIds = seenIds,
            query = query,
            result = result,
            pendingIds = pendingIds,
        )

        if (query.window != null) {
            result.sortWith(compareBy<Task>({ it.dueDate }, { it.id }))
        }
        return snapshot.copy(value = result, pendingIds = pendingIds)
    }

    private fun resolveExistingTask(
        task: Task,
        entry: PendingTaskEntry?,
        query: TaskQuery,
    ): ResolvedTask? =
        when (entry) {
            null -> ResolvedTask(task = task, pending = false)
            is PendingTaskEntry.Delete -> null
            is PendingTaskEntry.Create -> ResolvedTask(task = task, pending = false)
            is PendingTaskEntry.Edit -> {
                val updated = applyTaskPatch(task, entry.patch)
                if (matchesQuery(updated, query)) ResolvedTask(task = updated, pending = true) else null
            }
            is PendingTaskEntry.Transition -> {
                val updated = task.copy(status = entry.targetStatus)
                if (matchesQuery(updated, query)) ResolvedTask(task = updated, pending = true) else null
            }
        }

    private fun appendUnseenEntries(
        entries: List<PendingTaskEntry>,
        seenIds: Set<String>,
        query: TaskQuery,
        result: MutableList<Task>,
        pendingIds: MutableSet<String>,
    ) {
        for (entry in entries) {
            if (entry.taskId in seenIds) continue
            val candidate = candidateTaskForUnseen(entry)
            if (candidate != null && matchesQuery(candidate, query)) {
                result += candidate
                pendingIds += candidate.id
            }
        }
    }

    private fun candidateTaskForUnseen(entry: PendingTaskEntry): Task? =
        when (entry) {
            is PendingTaskEntry.Create -> entry.task
            is PendingTaskEntry.Edit -> entry.fallbackTask
            is PendingTaskEntry.Transition -> entry.fallbackTask?.copy(status = entry.targetStatus)
            is PendingTaskEntry.Delete -> null
        }

    private fun applyDetailOverlay(
        snapshot: Snapshot<Task>,
        id: String,
        entries: List<PendingTaskEntry>,
    ): Snapshot<Task> {
        val entry = entries.firstOrNull { it.taskId == id } ?: return snapshot
        return when (entry) {
            is PendingTaskEntry.Create ->
                snapshot.copy(value = entry.task, pendingIds = snapshot.pendingIds + id)
            is PendingTaskEntry.Edit -> {
                val updated = snapshot.value?.let { applyTaskPatch(it, entry.patch) } ?: entry.fallbackTask
                snapshot.copy(value = updated, pendingIds = snapshot.pendingIds + id)
            }
            is PendingTaskEntry.Transition -> {
                val updated =
                    snapshot.value?.copy(status = entry.targetStatus)
                        ?: entry.fallbackTask?.copy(status = entry.targetStatus)
                if (updated != null) {
                    snapshot.copy(value = updated, pendingIds = snapshot.pendingIds + id)
                } else {
                    snapshot
                }
            }
            is PendingTaskEntry.Delete -> {
                if (snapshot.value != null) {
                    snapshot.copy(pendingIds = snapshot.pendingIds + id)
                } else {
                    snapshot
                }
            }
        }
    }

    private fun applyProjectsOverlay(
        snapshot: Snapshot<List<Project>>,
        entries: List<PendingTaskEntry>,
    ): Snapshot<List<Project>> {
        val projects = snapshot.value
        if (projects == null || entries.isEmpty()) {
            return snapshot
        }
        val projectIds = projects.mapTo(mutableSetOf(), Project::id)
        val affectsAny =
            entries.any { entry ->
                entry.affectsUnknownProject || entry.affectedProjectIds.any { it in projectIds }
            }
        return if (affectsAny) snapshot.copy(stale = true) else snapshot
    }

    private fun matchesQuery(
        task: Task,
        query: TaskQuery,
    ): Boolean =
        matchesCategory(task, query.categoryId) &&
            matchesProject(task, query.projectId) &&
            matchesStatus(task, query.status) &&
            matchesWindow(task, query) &&
            matchesSearch(task, query.search)

    private fun matchesCategory(
        task: Task,
        categoryId: String?,
    ): Boolean = categoryId == null || task.categoryId == categoryId

    private fun matchesProject(
        task: Task,
        projectId: String?,
    ): Boolean =
        when (projectId) {
            null -> true
            STANDALONE_PROJECT_ID -> task.projectId == null
            else -> task.projectId == projectId
        }

    private fun matchesStatus(
        task: Task,
        status: TaskStatus?,
    ): Boolean = status == null || task.status == status

    private fun matchesWindow(
        task: Task,
        query: TaskQuery,
    ): Boolean {
        val window = query.window ?: return true
        val dueDate = task.dueDate ?: return false
        return window.contains(dueDate)
    }

    private fun matchesSearch(
        task: Task,
        search: String?,
    ): Boolean {
        if (search == null) return true
        return task.title.contains(search, ignoreCase = true) ||
            task.description?.contains(search, ignoreCase = true) == true
    }

    private data class ResolvedTask(
        val task: Task,
        val pending: Boolean,
    )
}

internal fun applyTaskPatch(
    task: Task,
    patch: TaskPatch,
): Task =
    task.copy(
        title = patch.title.applyRequired(task.title),
        description = patch.description.applyOptional(task.description),
        priority = patch.priority.applyRequired(task.priority),
        categoryId = patch.categoryId.applyOptional(task.categoryId),
        projectId = patch.projectId.applyOptional(task.projectId),
        startDate = patch.startDate.applyOptional(task.startDate),
        dueDate = patch.dueDate.applyOptional(task.dueDate),
    )

private fun <T> FieldChange<T>.applyRequired(current: T): T =
    when (this) {
        FieldChange.Unchanged -> current
        is FieldChange.Set -> value
        FieldChange.Clear -> current
    }

private fun <T> FieldChange<T>.applyOptional(current: T?): T? =
    when (this) {
        FieldChange.Unchanged -> current
        is FieldChange.Set -> value
        FieldChange.Clear -> null
    }
