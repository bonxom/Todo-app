package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.StateFlow

data class Snapshot<T>(
    val value: T? = null,
    val syncedAt: Long? = null,
    val stale: Boolean = false,
    val loading: Boolean = false,
    val error: OrbitError? = null,
    val hasMore: Boolean = false,
    val pendingIds: Set<String> = emptySet(),
)

interface WorkspaceRepository {
    val online: StateFlow<Boolean>

    fun observeTasks(query: TaskQuery): Flow<Snapshot<List<Task>>>

    fun observeTask(id: String): Flow<Snapshot<Task>>

    fun observeCategories(): Flow<Snapshot<List<Category>>>

    fun observeProjects(): Flow<Snapshot<List<Project>>>

    suspend fun refresh(query: TaskQuery): AppResult<Unit>

    suspend fun loadMore(query: TaskQuery): AppResult<Unit>

    suspend fun refreshTask(id: String): AppResult<Unit>

    suspend fun refreshParents(): AppResult<Unit>

    suspend fun refreshCategory(id: String): AppResult<Unit>

    suspend fun refreshProject(id: String): AppResult<Unit>

    suspend fun mutate(change: TaskChange): AppResult<Unit>

    suspend fun mutateParent(change: ParentChange): AppResult<Unit>
}
