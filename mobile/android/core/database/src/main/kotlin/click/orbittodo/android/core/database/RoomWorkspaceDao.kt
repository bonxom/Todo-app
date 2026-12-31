package click.orbittodo.android.core.database

import androidx.room.withTransaction
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

internal class RoomWorkspaceDao(
    private val database: OrbitDatabase,
) : WorkspaceDao() {
    private val taskDao: WorkspaceTaskStorageDao
        get() = database.workspaceTaskStorageDao()

    private val pageDao: WorkspacePageStorageDao
        get() = database.workspacePageStorageDao()

    private val parentDao: WorkspaceParentStorageDao
        get() = database.workspaceParentStorageDao()

    override fun observePage(
        owner: String,
        key: String,
        page: Int,
    ): Flow<CachedPage?> =
        pageDao.observePageJoinRows(owner, key, page).map { rows ->
            rows.toCachedPages().firstOrNull()
        }

    override fun observePages(
        owner: String,
        key: String,
    ): Flow<List<CachedPage>> =
        pageDao.observePagesJoinRows(owner, key).map { rows ->
            rows.toCachedPages()
        }

    override suspend fun replacePage(
        owner: String,
        key: String,
        page: CachedPage,
    ) {
        replaceRange(
            owner = owner,
            key = key,
            fromPage = page.pageNo,
            toPage = page.pageNo,
            pages = listOf(page),
        )
    }

    override suspend fun replaceRange(
        owner: String,
        key: String,
        fromPage: Int,
        toPage: Int,
        pages: List<CachedPage>,
    ) {
        database.withTransaction {
            val previousTaskIds =
                if (fromPage <= toPage) {
                    pageDao.getTaskIdsInRange(owner, key, fromPage, toPage)
                } else {
                    emptyList()
                }
            if (fromPage <= toPage) {
                pageDao.deleteQueryMembersInRange(owner, key, fromPage, toPage)
                pageDao.deleteQueryPagesInRange(owner, key, fromPage, toPage)
            }
            insertCachedPages(owner, key, pages)
            evictExcessQueries(owner)
            pruneCandidateTasks(owner, previousTaskIds)
        }
    }

    override fun observeTask(
        owner: String,
        taskId: String,
    ): Flow<WorkspaceTaskEntity?> = taskDao.observeTask(owner, taskId)

    override suspend fun upsertTask(
        owner: String,
        task: WorkspaceTaskEntity,
        invalidateWorkspace: Boolean,
    ) {
        database.withTransaction {
            upsertTasksWithTimestampGuard(owner, listOf(task.copy(ownerId = owner)))
            if (invalidateWorkspace) {
                invalidateWorkspaceInternal(
                    owner = owner,
                    invalidateTaskLists = true,
                    invalidateProjectSummaries = true,
                    invalidateCategories = false,
                )
            }
        }
    }

    override suspend fun deleteTask(
        owner: String,
        taskId: String,
    ) {
        database.withTransaction {
            taskDao.deleteTaskMemberships(owner, taskId)
            taskDao.deleteTask(owner, taskId)
            invalidateWorkspaceInternal(
                owner = owner,
                invalidateTaskLists = true,
                invalidateProjectSummaries = true,
                invalidateCategories = false,
            )
        }
    }

    override suspend fun invalidateTask(
        owner: String,
        taskId: String,
    ) {
        database.withTransaction {
            pageDao.markPagesStaleForTask(owner, taskId)
            taskDao.deleteTaskMemberships(owner, taskId)
            taskDao.deleteTask(owner, taskId)
        }
    }

    override suspend fun invalidateWorkspace(
        owner: String,
        invalidateTaskLists: Boolean,
        invalidateProjectSummaries: Boolean,
        invalidateCategories: Boolean,
    ) {
        database.withTransaction {
            invalidateWorkspaceInternal(
                owner = owner,
                invalidateTaskLists = invalidateTaskLists,
                invalidateProjectSummaries = invalidateProjectSummaries,
                invalidateCategories = invalidateCategories,
            )
        }
    }

    override suspend fun pruneUnreferencedTasks(
        owner: String,
        keepTaskIds: List<String>,
    ) {
        database.withTransaction {
            if (keepTaskIds.isEmpty()) {
                taskDao.deleteUnreferencedTasks(owner)
            } else {
                taskDao.deleteUnreferencedTasksExcluding(owner, keepTaskIds)
            }
        }
    }

    override fun observeCategories(owner: String): Flow<List<WorkspaceCategoryEntity>> =
        parentDao.observeCategories(owner)

    override fun observeCategoriesSnapshot(owner: String): Flow<CachedCollection<WorkspaceCategoryEntity>?> =
        parentDao.observeCategoriesJoinRows(owner, WorkspaceCollectionKeys.CATEGORIES).map { rows ->
            val state = rows.firstOrNull()?.state ?: return@map null
            CachedCollection(
                items = rows.mapNotNull { it.item },
                lastSyncedAtEpochMs = state.lastSyncedAtEpochMs,
                stale = state.stale,
            )
        }

    override suspend fun replaceCategories(
        owner: String,
        categories: List<WorkspaceCategoryEntity>,
        syncedAtEpochMs: Long,
    ) {
        database.withTransaction {
            parentDao.deleteAllCategories(owner)
            if (categories.isNotEmpty()) {
                parentDao.upsertCategories(categories.map { it.copy(ownerId = owner) })
            }
            parentDao.upsertCollectionState(
                WorkspaceCollectionStateEntity(
                    ownerId = owner,
                    collectionKey = WorkspaceCollectionKeys.CATEGORIES,
                    lastSyncedAtEpochMs = syncedAtEpochMs,
                    stale = false,
                ),
            )
        }
    }

    override suspend fun deleteCategory(
        owner: String,
        categoryId: String,
    ) {
        database.withTransaction {
            parentDao.deleteCategory(owner, categoryId)
            taskDao.clearTaskCategoryLink(owner, categoryId)
            invalidateWorkspaceInternal(
                owner = owner,
                invalidateTaskLists = true,
                invalidateProjectSummaries = false,
                invalidateCategories = true,
            )
        }
    }

    override fun observeProjects(owner: String): Flow<List<WorkspaceProjectEntity>> = parentDao.observeProjects(owner)

    override fun observeProjectsSnapshot(owner: String): Flow<CachedCollection<WorkspaceProjectEntity>?> =
        parentDao.observeProjectsJoinRows(owner, WorkspaceCollectionKeys.PROJECTS).map { rows ->
            val state = rows.firstOrNull()?.state ?: return@map null
            CachedCollection(
                items = rows.mapNotNull { it.item },
                lastSyncedAtEpochMs = state.lastSyncedAtEpochMs,
                stale = state.stale,
            )
        }

    override suspend fun replaceProjects(
        owner: String,
        projects: List<WorkspaceProjectEntity>,
        syncedAtEpochMs: Long,
    ) {
        database.withTransaction {
            parentDao.deleteAllProjects(owner)
            if (projects.isNotEmpty()) {
                parentDao.upsertProjects(projects.map { it.copy(ownerId = owner) })
            }
            parentDao.upsertCollectionState(
                WorkspaceCollectionStateEntity(
                    ownerId = owner,
                    collectionKey = WorkspaceCollectionKeys.PROJECTS,
                    lastSyncedAtEpochMs = syncedAtEpochMs,
                    stale = false,
                ),
            )
        }
    }

    override suspend fun upsertProject(
        owner: String,
        project: WorkspaceProjectEntity,
    ) {
        database.withTransaction {
            parentDao.upsertProjects(listOf(project.copy(ownerId = owner)))
        }
    }

    override suspend fun deleteProject(
        owner: String,
        projectId: String,
    ) {
        database.withTransaction {
            parentDao.deleteProject(owner, projectId)
            taskDao.clearTaskProjectLink(owner, projectId)
            invalidateWorkspaceInternal(
                owner = owner,
                invalidateTaskLists = true,
                invalidateProjectSummaries = true,
                invalidateCategories = false,
            )
        }
    }

    private suspend fun insertCachedPages(
        owner: String,
        key: String,
        pages: List<CachedPage>,
    ) {
        if (pages.isEmpty()) return

        val taskEntities = mutableListOf<WorkspaceTaskEntity>()
        val pageEntities = mutableListOf<WorkspaceQueryPageEntity>()
        val memberEntities = mutableListOf<WorkspaceQueryMemberEntity>()

        for (page in pages) {
            pageEntities.add(
                WorkspaceQueryPageEntity(
                    ownerId = owner,
                    queryKey = key,
                    pageNo = page.pageNo,
                    pageSize = page.pageSize,
                    totalCount = page.totalCount,
                    totalPage = page.totalPage,
                    lastSyncedAtEpochMs = page.lastSyncedAtEpochMs,
                    stale = page.stale,
                ),
            )
            page.tasks.forEachIndexed { position, task ->
                taskEntities.add(task.copy(ownerId = owner))
                memberEntities.add(
                    WorkspaceQueryMemberEntity(
                        ownerId = owner,
                        queryKey = key,
                        pageNo = page.pageNo,
                        position = position,
                        taskId = task.id,
                    ),
                )
            }
        }

        if (taskEntities.isNotEmpty()) {
            upsertTasksWithTimestampGuard(owner, taskEntities)
        }
        pageDao.upsertQueryPages(pageEntities)
        if (memberEntities.isNotEmpty()) {
            pageDao.insertQueryMembers(memberEntities)
        }
    }

    private suspend fun upsertTasksWithTimestampGuard(
        owner: String,
        tasks: List<WorkspaceTaskEntity>,
    ) {
        if (tasks.isEmpty()) return

        val storedUpdatedAtById = mutableMapOf<String, Long?>()
        val incomingIds = tasks.map { it.id }.distinct()
        for (chunk in incomingIds.chunked(SQLITE_IN_CHUNK_SIZE)) {
            for (stored in taskDao.getTaskUpdatedAtByIds(owner, chunk)) {
                storedUpdatedAtById[stored.id] = stored.updatedAt
            }
        }

        val acceptedTasks = ArrayList<WorkspaceTaskEntity>(tasks.size)
        for (task in tasks) {
            val hasStoredTask = storedUpdatedAtById.containsKey(task.id)
            if (hasStoredTask && !shouldReplaceTask(owner, task, storedUpdatedAtById[task.id])) {
                continue
            }
            acceptedTasks.add(task)
            storedUpdatedAtById[task.id] = task.updatedAt
        }
        if (acceptedTasks.isNotEmpty()) {
            taskDao.upsertTasks(acceptedTasks)
        }
    }

    private fun shouldReplaceTask(
        owner: String,
        incoming: WorkspaceTaskEntity,
        storedUpdatedAt: Long?,
    ): Boolean {
        require(incoming.ownerId == owner) { "Task owner must match upsert owner" }
        val incomingUpdatedAt = incoming.updatedAt
        return when {
            storedUpdatedAt == null -> true
            incomingUpdatedAt == null -> false
            else -> incomingUpdatedAt >= storedUpdatedAt
        }
    }

    private suspend fun evictExcessQueries(owner: String) {
        val evictedKeys = pageDao.getQueryKeysByRecency(owner).drop(MAX_CACHED_QUERIES_PER_OWNER)
        if (evictedKeys.isEmpty()) return

        val candidateTaskIds = mutableListOf<String>()
        for (chunk in evictedKeys.chunked(SQLITE_IN_CHUNK_SIZE)) {
            candidateTaskIds.addAll(pageDao.getTaskIdsForQueries(owner, chunk))
            pageDao.deleteQueryMembersForQueries(owner, chunk)
            pageDao.deleteQueryPagesForQueries(owner, chunk)
        }
        pruneCandidateTasks(owner, candidateTaskIds.distinct())
    }

    private suspend fun pruneCandidateTasks(
        owner: String,
        candidateTaskIds: List<String>,
    ) {
        if (candidateTaskIds.isEmpty()) return
        for (chunk in candidateTaskIds.chunked(SQLITE_IN_CHUNK_SIZE)) {
            taskDao.deleteUnreferencedTasksIn(owner, chunk)
        }
    }

    private suspend fun invalidateWorkspaceInternal(
        owner: String,
        invalidateTaskLists: Boolean,
        invalidateProjectSummaries: Boolean,
        invalidateCategories: Boolean,
    ) {
        if (invalidateTaskLists) {
            pageDao.markAllTaskPagesStale(owner)
        }
        if (invalidateProjectSummaries) {
            parentDao.markProjectSummariesStale(owner)
            parentDao.markCollectionStale(owner, WorkspaceCollectionKeys.PROJECTS)
        }
        if (invalidateCategories) {
            parentDao.markCollectionStale(owner, WorkspaceCollectionKeys.CATEGORIES)
        }
    }

    private fun List<QueryPageTaskJoinRow>.toCachedPages(): List<CachedPage> {
        if (isEmpty()) return emptyList()
        val grouped = LinkedHashMap<Int, Pair<WorkspaceQueryPageEntity, MutableList<WorkspaceTaskEntity>>>()
        for (row in this) {
            val entry = grouped.getOrPut(row.page.pageNo) { row.page to mutableListOf() }
            if (row.task != null) {
                entry.second.add(row.task)
            }
        }
        return grouped.values.map { (header, tasks) ->
            CachedPage(
                tasks = tasks,
                pageNo = header.pageNo,
                pageSize = header.pageSize,
                totalCount = header.totalCount,
                totalPage = header.totalPage,
                lastSyncedAtEpochMs = header.lastSyncedAtEpochMs,
                stale = header.stale,
            )
        }
    }

    private companion object {
        const val MAX_CACHED_QUERIES_PER_OWNER = 20
        const val SQLITE_IN_CHUNK_SIZE = 500
    }
}
