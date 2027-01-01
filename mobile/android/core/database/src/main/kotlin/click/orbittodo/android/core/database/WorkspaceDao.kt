package click.orbittodo.android.core.database

import kotlinx.coroutines.flow.Flow

abstract class WorkspaceDao {
    abstract fun observePage(
        owner: String,
        key: String,
        page: Int,
    ): Flow<CachedPage?>

    abstract fun observePages(
        owner: String,
        key: String,
    ): Flow<List<CachedPage>>

    abstract suspend fun replacePage(
        owner: String,
        key: String,
        page: CachedPage,
    )

    abstract suspend fun replaceRange(
        owner: String,
        key: String,
        fromPage: Int,
        toPage: Int,
        pages: List<CachedPage>,
    )

    abstract fun observeTask(
        owner: String,
        taskId: String,
    ): Flow<WorkspaceTaskEntity?>

    abstract suspend fun upsertTask(
        owner: String,
        task: WorkspaceTaskEntity,
        invalidateWorkspace: Boolean = false,
    )

    abstract suspend fun deleteTask(
        owner: String,
        taskId: String,
    )

    abstract suspend fun invalidateTask(
        owner: String,
        taskId: String,
    )

    abstract suspend fun invalidateWorkspace(
        owner: String,
        invalidateTaskLists: Boolean = true,
        invalidateProjectSummaries: Boolean = true,
        invalidateCategories: Boolean = false,
    )

    abstract suspend fun pruneUnreferencedTasks(
        owner: String,
        keepTaskIds: List<String> = emptyList(),
    )

    abstract fun observeCategories(owner: String): Flow<List<WorkspaceCategoryEntity>>

    abstract fun observeCategoriesSnapshot(owner: String): Flow<CachedCollection<WorkspaceCategoryEntity>?>

    abstract suspend fun replaceCategories(
        owner: String,
        categories: List<WorkspaceCategoryEntity>,
        syncedAtEpochMs: Long = 0L,
    )

    abstract suspend fun deleteCategory(
        owner: String,
        categoryId: String,
    )

    abstract fun observeProjects(owner: String): Flow<List<WorkspaceProjectEntity>>

    abstract fun observeProjectsSnapshot(owner: String): Flow<CachedCollection<WorkspaceProjectEntity>?>

    abstract suspend fun replaceProjects(
        owner: String,
        projects: List<WorkspaceProjectEntity>,
        syncedAtEpochMs: Long = 0L,
    )

    abstract suspend fun upsertProject(
        owner: String,
        project: WorkspaceProjectEntity,
    )

    abstract suspend fun deleteProject(
        owner: String,
        projectId: String,
    )
}
