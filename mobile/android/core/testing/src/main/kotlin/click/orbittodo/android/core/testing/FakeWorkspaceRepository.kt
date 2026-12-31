package click.orbittodo.android.core.testing

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.Snapshot
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.model.CalendarWindow
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.allowedActions
import click.orbittodo.android.core.model.canCompleteProject
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.model.validateCategoryDraft
import click.orbittodo.android.core.model.validateProjectDraft
import click.orbittodo.android.core.model.validateTaskDraft
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import java.time.Instant
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicLong

data class FakeSnapshotMeta(
    val syncedAt: Long? = DEFAULT_SYNCED_AT,
    val stale: Boolean = false,
    val loading: Boolean = false,
    val error: OrbitError? = null,
    val hasMore: Boolean = false,
    val pendingIds: Set<String> = emptySet(),
    val loaded: Boolean = true,
) {
    private companion object {
        const val DEFAULT_SYNCED_AT = 1_700_000_000_000L
    }
}

class FakeWorkspaceRepository(
    tasks: List<Task> = emptyList(),
    categories: List<Category> = emptyList(),
    projects: List<Project> = emptyList(),
) : WorkspaceRepository {
    private val nextTaskId = AtomicInteger(0)
    private val nextCategoryId = AtomicInteger(0)
    private val nextProjectId = AtomicInteger(0)
    private val syncClock = AtomicLong(INITIAL_SYNCED_AT)

    val onlineState: MutableStateFlow<Boolean> = MutableStateFlow(true)
    override val online: StateFlow<Boolean> = onlineState.asStateFlow()

    val tasksState: MutableStateFlow<List<Task>> = MutableStateFlow(tasks)
    val categoriesState: MutableStateFlow<List<Category>> = MutableStateFlow(categories)
    val projectsState: MutableStateFlow<List<Project>> = MutableStateFlow(projects)
    val snapshotMetaState: MutableStateFlow<FakeSnapshotMeta> = MutableStateFlow(FakeSnapshotMeta())

    private val queryErrors = MutableStateFlow<Map<TaskQuery, OrbitError>>(emptyMap())
    private val queryHasMore = MutableStateFlow<Map<TaskQuery, Boolean>>(emptyMap())
    private val taskErrors = MutableStateFlow<Map<String, OrbitError>>(emptyMap())
    private val categoriesError = MutableStateFlow<OrbitError?>(null)
    private val projectsError = MutableStateFlow<OrbitError?>(null)

    val refreshedQueries: MutableList<TaskQuery> = CopyOnWriteArrayList()
    val loadedMoreQueries: MutableList<TaskQuery> = CopyOnWriteArrayList()
    val refreshedTaskIds: MutableList<String> = CopyOnWriteArrayList()
    var refreshParentsCount: Int = 0
        private set
    val refreshedCategoryIds: MutableList<String> = CopyOnWriteArrayList()
    val refreshedProjectIds: MutableList<String> = CopyOnWriteArrayList()
    val taskMutations: MutableList<TaskChange> = CopyOnWriteArrayList()
    val parentMutations: MutableList<ParentChange> = CopyOnWriteArrayList()

    var refreshError: OrbitError? = null
    var loadMoreError: OrbitError? = null
    var refreshTaskError: OrbitError? = null
    var refreshParentsError: OrbitError? = null
    var refreshCategoryError: OrbitError? = null
    var refreshProjectError: OrbitError? = null
    var mutateError: OrbitError? = null
    var mutateParentError: OrbitError? = null

    var onRefresh: (suspend (TaskQuery) -> AppResult<Unit>)? = null
    var onLoadMore: (suspend (TaskQuery) -> AppResult<Unit>)? = null
    var onRefreshTask: (suspend (String) -> AppResult<Unit>)? = null
    var onRefreshParents: (suspend () -> AppResult<Unit>)? = null
    var onRefreshCategory: (suspend (String) -> AppResult<Unit>)? = null
    var onRefreshProject: (suspend (String) -> AppResult<Unit>)? = null
    var onMutate: (suspend (TaskChange) -> AppResult<Unit>)? = null
    var onMutateParent: (suspend (ParentChange) -> AppResult<Unit>)? = null

    fun setOnline(isOnline: Boolean) {
        onlineState.value = isOnline
    }

    fun setTasks(tasks: List<Task>) {
        tasksState.value = tasks
    }

    fun setCategories(categories: List<Category>) {
        categoriesState.value = categories
    }

    fun setProjects(projects: List<Project>) {
        projectsState.value = projects
    }

    fun setQueryHasMore(
        query: TaskQuery,
        hasMore: Boolean,
    ) {
        val normalized = query.normalized()
        queryHasMore.update { it + (normalized to hasMore) }
    }

    fun setQueryError(
        query: TaskQuery,
        error: OrbitError?,
    ) {
        val normalized = query.normalized()
        queryErrors.update { current ->
            if (error == null) current - normalized else current + (normalized to error)
        }
    }

    fun setSnapshotMeta(transform: (FakeSnapshotMeta) -> FakeSnapshotMeta) {
        snapshotMetaState.update(transform)
    }

    override fun observeTasks(query: TaskQuery): Flow<Snapshot<List<Task>>> {
        val normalized = query.normalized()
        return combine(
            tasksState,
            snapshotMetaState,
            queryErrors,
            queryHasMore,
        ) { tasks, meta, errors, hasMoreMap ->
            val filtered = filterTasks(tasks, normalized)
            Snapshot(
                value = if (meta.loaded) filtered else null,
                syncedAt = if (meta.loaded) meta.syncedAt else null,
                stale = meta.stale,
                loading = meta.loading,
                error = errors[normalized] ?: meta.error,
                hasMore = hasMoreMap[normalized] ?: meta.hasMore,
                pendingIds = meta.pendingIds,
            )
        }
    }

    override fun observeTask(id: String): Flow<Snapshot<Task>> =
        combine(
            tasksState,
            snapshotMetaState,
            taskErrors,
        ) { tasks, meta, errors ->
            val task = tasks.firstOrNull { it.id == id }
            Snapshot(
                value = if (meta.loaded) task else null,
                syncedAt = if (meta.loaded && task != null) meta.syncedAt else null,
                stale = meta.stale,
                loading = meta.loading,
                error = errors[id] ?: meta.error,
                pendingIds = if (id in meta.pendingIds) setOf(id) else emptySet(),
            )
        }

    override fun observeCategories(): Flow<Snapshot<List<Category>>> =
        combine(
            categoriesState,
            snapshotMetaState,
            categoriesError,
        ) { categories, meta, error ->
            Snapshot(
                value = if (meta.loaded) categories else null,
                syncedAt = if (meta.loaded) meta.syncedAt else null,
                stale = meta.stale,
                loading = meta.loading,
                error = error ?: meta.error,
            )
        }

    override fun observeProjects(): Flow<Snapshot<List<Project>>> =
        combine(
            projectsState,
            snapshotMetaState,
            projectsError,
        ) { projects, meta, error ->
            Snapshot(
                value = if (meta.loaded) projects else null,
                syncedAt = if (meta.loaded) meta.syncedAt else null,
                stale = meta.stale,
                loading = meta.loading,
                error = error ?: meta.error,
            )
        }

    override suspend fun refresh(query: TaskQuery): AppResult<Unit> {
        val normalized = query.normalized()
        refreshedQueries += normalized
        onRefresh?.let { return it(normalized) }
        val error = refreshError ?: offlineErrorOrNull()
        if (error != null) {
            setQueryError(normalized, error)
            return AppResult.Failure(error)
        }
        setQueryError(normalized, null)
        markSynced()
        return AppResult.Success(Unit)
    }

    override suspend fun loadMore(query: TaskQuery): AppResult<Unit> {
        val normalized = query.normalized()
        loadedMoreQueries += normalized
        onLoadMore?.let { return it(normalized) }
        val error = loadMoreError ?: offlineErrorOrNull()
        if (error != null) {
            setQueryError(normalized, error)
            return AppResult.Failure(error)
        }
        setQueryError(normalized, null)
        markSynced()
        return AppResult.Success(Unit)
    }

    override suspend fun refreshTask(id: String): AppResult<Unit> {
        refreshedTaskIds += id
        onRefreshTask?.let { return it(id) }
        val error = refreshTaskError ?: offlineErrorOrNull()
        if (error != null) {
            taskErrors.update { it + (id to error) }
            return AppResult.Failure(error)
        }
        taskErrors.update { it - id }
        markSynced()
        return AppResult.Success(Unit)
    }

    override suspend fun refreshParents(): AppResult<Unit> {
        refreshParentsCount += 1
        onRefreshParents?.let { return it() }
        val error = refreshParentsError ?: offlineErrorOrNull()
        if (error != null) {
            categoriesError.value = error
            projectsError.value = error
            return AppResult.Failure(error)
        }
        categoriesError.value = null
        projectsError.value = null
        markSynced()
        return AppResult.Success(Unit)
    }

    override suspend fun refreshCategory(id: String): AppResult<Unit> {
        refreshedCategoryIds += id
        onRefreshCategory?.let { return it(id) }
        val error = refreshCategoryError ?: offlineErrorOrNull()
        if (error != null) {
            categoriesError.value = error
            return AppResult.Failure(error)
        }
        categoriesError.value = null
        markSynced()
        return AppResult.Success(Unit)
    }

    override suspend fun refreshProject(id: String): AppResult<Unit> {
        refreshedProjectIds += id
        onRefreshProject?.let { return it(id) }
        val error = refreshProjectError ?: offlineErrorOrNull()
        if (error != null) {
            projectsError.value = error
            return AppResult.Failure(error)
        }
        projectsError.value = null
        markSynced()
        return AppResult.Success(Unit)
    }

    override suspend fun mutate(change: TaskChange): AppResult<Unit> {
        taskMutations += change
        onMutate?.let { return it(change) }
        val error = mutateError ?: offlineErrorOrNull()
        if (error != null) {
            return AppResult.Failure(error)
        }
        return when (change) {
            is TaskChange.Create -> applyCreateTask(change.draft)
            is TaskChange.Edit -> applyEditTask(change)
            is TaskChange.Transition -> applyTaskTransition(change)
            is TaskChange.Delete -> applyDeleteTask(change.id)
        }
    }

    override suspend fun mutateParent(change: ParentChange): AppResult<Unit> {
        parentMutations += change
        onMutateParent?.let { return it(change) }
        val error = mutateParentError ?: offlineErrorOrNull()
        if (error != null) {
            return AppResult.Failure(error)
        }
        return when (change) {
            is ParentChange.CreateCategory -> applyCreateCategory(change.draft)
            is ParentChange.EditCategory -> applyEditCategory(change.id, change.draft)
            is ParentChange.DeleteCategory -> applyDeleteCategory(change.id)
            is ParentChange.CreateProject -> applyCreateProject(change.draft)
            is ParentChange.EditProject -> applyEditProject(change.id, change.draft)
            is ParentChange.SetProjectStatus -> applySetProjectStatus(change.id, change.status)
            is ParentChange.DeleteProject -> applyDeleteProject(change.id)
        }
    }

    private fun applyCreateTask(draft: TaskDraft): AppResult<Unit> {
        val assignedProject = draft.projectId?.let { id -> projectsState.value.find { it.id == id } }
        val errors = validateTaskDraft(draft = draft, assignedProject = assignedProject)
        if (errors.isNotEmpty()) {
            return AppResult.Failure(
                OrbitError.Validation("Invalid task draft", serverCode = OrbitErrorCodes.INVALID_PAYLOAD),
            )
        }
        val defaultCategoryId = categoriesState.value.firstOrNull(::isProtectedCategory)?.id
        val created =
            Task(
                id = "fake-task-${nextTaskId.incrementAndGet()}",
                title = draft.title.trim(),
                description = draft.description.ifEmpty { null },
                status = TaskStatus.InProgress,
                priority = draft.priority,
                categoryId = draft.categoryId ?: defaultCategoryId,
                projectId = draft.projectId,
                startDate = draft.startDate,
                dueDate = draft.dueDate,
            )
        tasksState.update { it + created }
        return AppResult.Success(Unit)
    }

    private fun applyEditTask(change: TaskChange.Edit): AppResult<Unit> {
        val existing =
            tasksState.value.firstOrNull { it.id == change.id }
                ?: return AppResult.Failure(
                    OrbitError.Server(HTTP_NOT_FOUND, "Task not found", OrbitErrorCodes.TASK_NOT_FOUND),
                )
        val assignedProject = change.after.projectId?.let { id -> projectsState.value.find { it.id == id } }
        val errors =
            validateTaskDraft(
                draft = change.after,
                before = change.before,
                assignedProject = assignedProject,
            )
        if (errors.isNotEmpty()) {
            return AppResult.Failure(
                OrbitError.Validation("Invalid task draft", serverCode = OrbitErrorCodes.INVALID_PAYLOAD),
            )
        }
        val updated =
            existing.copy(
                title = change.after.title.trim(),
                description = change.after.description.ifEmpty { null },
                priority = change.after.priority,
                categoryId = change.after.categoryId,
                projectId = change.after.projectId,
                startDate = change.after.startDate,
                dueDate = change.after.dueDate,
            )
        tasksState.update { list -> list.map { if (it.id == change.id) updated else it } }
        return AppResult.Success(Unit)
    }

    private fun applyTaskTransition(change: TaskChange.Transition): AppResult<Unit> {
        val existing =
            tasksState.value.firstOrNull { it.id == change.id }
                ?: return AppResult.Failure(
                    OrbitError.Server(HTTP_NOT_FOUND, "Task not found", OrbitErrorCodes.TASK_NOT_FOUND),
                )
        if (change.action !in allowedActions(existing.status)) {
            return AppResult.Failure(
                OrbitError.Validation(
                    message = "Task transition not allowed",
                    serverCode = transitionErrorCode(change.action),
                ),
            )
        }
        val nextStatus = nextStatusFor(change.action)
        val completedAt =
            if (nextStatus == TaskStatus.Completed) {
                Instant.ofEpochMilli(syncClock.incrementAndGet())
            } else {
                null
            }
        val updated = existing.copy(status = nextStatus, completedAt = completedAt)
        tasksState.update { list -> list.map { if (it.id == change.id) updated else it } }
        return AppResult.Success(Unit)
    }

    private fun applyDeleteTask(id: String): AppResult<Unit> {
        tasksState.update { list -> list.filterNot { it.id == id } }
        return AppResult.Success(Unit)
    }

    private fun applyCreateCategory(draft: CategoryDraft): AppResult<Unit> {
        if (validateCategoryDraft(draft).isNotEmpty()) {
            return AppResult.Failure(
                OrbitError.Validation("Invalid category", serverCode = OrbitErrorCodes.INVALID_PAYLOAD),
            )
        }
        val trimmedName = draft.name.trim()
        if (categoriesState.value.any { it.name.equals(trimmedName, ignoreCase = true) }) {
            return AppResult.Failure(
                OrbitError.Validation(
                    message = "Category name already exists",
                    serverCode = OrbitErrorCodes.CATEGORY_NAME_EXISTED,
                ),
            )
        }
        val created =
            Category(
                id = "fake-category-${nextCategoryId.incrementAndGet()}",
                name = trimmedName,
                description = draft.description.ifEmpty { null },
            )
        categoriesState.update { it + created }
        return AppResult.Success(Unit)
    }

    private fun applyEditCategory(
        id: String,
        draft: CategoryDraft,
    ): AppResult<Unit> {
        val existing =
            categoriesState.value.firstOrNull { it.id == id }
                ?: return AppResult.Failure(
                    OrbitError.Server(HTTP_NOT_FOUND, "Category not found", OrbitErrorCodes.CATEGORY_NOT_FOUND),
                )
        val validationError = validateCategoryEdit(existing, draft)
        if (validationError != null) {
            return AppResult.Failure(validationError)
        }
        val updated =
            existing.copy(
                name = draft.name.trim(),
                description = draft.description.ifEmpty { null },
            )
        categoriesState.update { list -> list.map { if (it.id == id) updated else it } }
        return AppResult.Success(Unit)
    }

    private fun validateCategoryEdit(
        existing: Category,
        draft: CategoryDraft,
    ): OrbitError? {
        val trimmedName = draft.name.trim()
        return when {
            isProtectedCategory(existing) ->
                OrbitError.Validation("Default category cannot be modified")
            validateCategoryDraft(draft).isNotEmpty() ->
                OrbitError.Validation("Invalid category", serverCode = OrbitErrorCodes.INVALID_PAYLOAD)
            categoriesState.value.any { it.id != existing.id && it.name.equals(trimmedName, ignoreCase = true) } ->
                OrbitError.Validation(
                    message = "Category name already exists",
                    serverCode = OrbitErrorCodes.CATEGORY_NAME_EXISTED,
                )
            else -> null
        }
    }

    private fun applyDeleteCategory(id: String): AppResult<Unit> {
        val existing =
            categoriesState.value.firstOrNull { it.id == id }
                ?: return AppResult.Failure(
                    OrbitError.Server(HTTP_NOT_FOUND, "Category not found", OrbitErrorCodes.CATEGORY_NOT_FOUND),
                )
        if (isProtectedCategory(existing)) {
            return AppResult.Failure(OrbitError.Validation("Default category cannot be deleted"))
        }
        categoriesState.update { list -> list.filterNot { it.id == id } }
        val defaultCategoryId = categoriesState.value.firstOrNull(::isProtectedCategory)?.id
        tasksState.update { list ->
            list.map { task ->
                if (task.categoryId == id) task.copy(categoryId = defaultCategoryId) else task
            }
        }
        return AppResult.Success(Unit)
    }

    private fun applyCreateProject(draft: ProjectDraft): AppResult<Unit> {
        if (validateProjectDraft(draft).isNotEmpty()) {
            return AppResult.Failure(
                OrbitError.Validation("Invalid project", serverCode = OrbitErrorCodes.INVALID_PAYLOAD),
            )
        }
        val trimmedName = draft.name.trim()
        if (projectsState.value.any { it.name.equals(trimmedName, ignoreCase = true) }) {
            return AppResult.Failure(
                OrbitError.Validation(
                    message = "Project name already exists",
                    serverCode = OrbitErrorCodes.PROJECT_NAME_EXISTED,
                ),
            )
        }
        val created =
            Project(
                id = "fake-project-${nextProjectId.incrementAndGet()}",
                name = trimmedName,
                description = draft.description.ifEmpty { null },
                color = draft.color,
                status = ProjectStatus.Active,
            )
        projectsState.update { it + created }
        return AppResult.Success(Unit)
    }

    private fun applyEditProject(
        id: String,
        draft: ProjectDraft,
    ): AppResult<Unit> {
        val existing =
            projectsState.value.firstOrNull { it.id == id }
                ?: return AppResult.Failure(
                    OrbitError.Server(HTTP_NOT_FOUND, "Project not found", OrbitErrorCodes.PROJECT_NOT_FOUND),
                )
        val validationError = validateProjectEdit(existing, draft)
        if (validationError != null) {
            return AppResult.Failure(validationError)
        }
        val updated =
            existing.copy(
                name = draft.name.trim(),
                description = draft.description.ifEmpty { null },
                color = draft.color,
            )
        projectsState.update { list -> list.map { if (it.id == id) updated else it } }
        return AppResult.Success(Unit)
    }

    private fun validateProjectEdit(
        existing: Project,
        draft: ProjectDraft,
    ): OrbitError? {
        val trimmedName = draft.name.trim()
        return when {
            validateProjectDraft(draft).isNotEmpty() ->
                OrbitError.Validation("Invalid project", serverCode = OrbitErrorCodes.INVALID_PAYLOAD)
            projectsState.value.any { it.id != existing.id && it.name.equals(trimmedName, ignoreCase = true) } ->
                OrbitError.Validation(
                    message = "Project name already exists",
                    serverCode = OrbitErrorCodes.PROJECT_NAME_EXISTED,
                )
            else -> null
        }
    }

    private fun applySetProjectStatus(
        id: String,
        status: ProjectStatus,
    ): AppResult<Unit> {
        val existing =
            projectsState.value.firstOrNull { it.id == id }
                ?: return AppResult.Failure(
                    OrbitError.Server(HTTP_NOT_FOUND, "Project not found", OrbitErrorCodes.PROJECT_NOT_FOUND),
                )
        if (status == ProjectStatus.Completed && !canCompleteProject(existing)) {
            return AppResult.Failure(
                OrbitError.Validation(
                    message = "Project cannot be completed",
                    serverCode = OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED,
                ),
            )
        }
        val updated = existing.copy(status = status)
        projectsState.update { list -> list.map { if (it.id == id) updated else it } }
        return AppResult.Success(Unit)
    }

    private fun applyDeleteProject(id: String): AppResult<Unit> {
        if (projectsState.value.none { it.id == id }) {
            return AppResult.Failure(
                OrbitError.Server(HTTP_NOT_FOUND, "Project not found", OrbitErrorCodes.PROJECT_NOT_FOUND),
            )
        }
        projectsState.update { list -> list.filterNot { it.id == id } }
        tasksState.update { list ->
            list.map { task ->
                if (task.projectId == id) task.copy(projectId = null) else task
            }
        }
        return AppResult.Success(Unit)
    }

    private fun filterTasks(
        tasks: List<Task>,
        query: TaskQuery,
    ): List<Task> {
        val matching = tasks.filter { task -> task.matches(query) }
        return if (query.window != null) {
            matching
                .associateBy(Task::id)
                .values
                .sortedWith(compareBy<Task>({ it.dueDate }, { it.id }))
        } else {
            matching
        }
    }

    private fun Task.matches(query: TaskQuery): Boolean =
        matchesCategory(query.categoryId) &&
            matchesProject(query.projectId) &&
            matchesStatus(query.status) &&
            matchesSearch(query.search) &&
            matchesWindow(query.window)

    private fun Task.matchesCategory(categoryId: String?): Boolean = categoryId == null || this.categoryId == categoryId

    private fun Task.matchesProject(projectId: String?): Boolean =
        when (projectId) {
            null -> true
            STANDALONE_PROJECT_ID -> this.projectId == null
            else -> this.projectId == projectId
        }

    private fun Task.matchesStatus(status: TaskStatus?): Boolean = status == null || this.status == status

    private fun Task.matchesSearch(search: String?): Boolean =
        search == null ||
            title.contains(search, ignoreCase = true) ||
            description.orEmpty().contains(search, ignoreCase = true)

    private fun Task.matchesWindow(window: CalendarWindow?): Boolean {
        if (window == null) return true
        val due = dueDate ?: return false
        return window.contains(due)
    }

    private fun nextStatusFor(action: TaskAction): TaskStatus =
        when (action) {
            TaskAction.Start -> TaskStatus.InProgress
            TaskAction.Finish -> TaskStatus.Completed
            TaskAction.GiveUp -> TaskStatus.GivenUp
            TaskAction.Restore -> TaskStatus.InProgress
        }

    private fun transitionErrorCode(action: TaskAction): String =
        when (action) {
            TaskAction.Start -> OrbitErrorCodes.TASK_CANNOT_START
            TaskAction.Finish -> OrbitErrorCodes.TASK_CANNOT_FINISH
            TaskAction.GiveUp -> OrbitErrorCodes.TASK_CANNOT_GIVE_UP
            TaskAction.Restore -> OrbitErrorCodes.TASK_STATUS_INVALID
        }

    private fun offlineErrorOrNull(): OrbitError? = if (onlineState.value) null else OrbitError.Network("Offline")

    private fun markSynced() {
        val syncedAt = syncClock.incrementAndGet()
        snapshotMetaState.update { it.copy(loaded = true, stale = false, syncedAt = syncedAt) }
    }

    private companion object {
        const val INITIAL_SYNCED_AT = 1_700_000_000_000L
        const val HTTP_NOT_FOUND = 404
    }
}
