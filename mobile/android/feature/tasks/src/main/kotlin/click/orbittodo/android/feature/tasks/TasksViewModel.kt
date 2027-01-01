package click.orbittodo.android.feature.tasks

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.Snapshot
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.allowedActions
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

internal data class TasksUiState(
    val searchDraft: String = "",
    val query: TaskQuery = TaskQuery(),
    val tasks: List<Task> = emptyList(),
    val projects: List<Project> = emptyList(),
    val categories: List<Category> = emptyList(),
    val selectedTaskId: String? = null,
    val initialLoading: Boolean = false,
    val refreshing: Boolean = false,
    val stale: Boolean = false,
    val syncedAt: Long? = null,
    val error: OrbitError? = null,
    val hasMore: Boolean = false,
    val loadingMore: Boolean = false,
    val loadMoreError: OrbitError? = null,
    val online: Boolean = true,
    val pendingIds: Set<String> = emptySet(),
)

@HiltViewModel
internal class TasksViewModel
    @Inject
    constructor(
        private val repository: WorkspaceRepository,
        private val savedStateHandle: SavedStateHandle,
    ) : ViewModel() {
        private val initialQuery = restoreQuery()
        private var query: TaskQuery = initialQuery
        private var searchDraft: String =
            savedStateHandle.get<String>(KEY_SEARCH_DRAFT) ?: initialQuery.search.orEmpty()
        private var selectedTaskId: String? = savedStateHandle.get<String>(KEY_SELECTED_TASK)
        private var tasksSnapshot: Snapshot<List<Task>> = Snapshot()
        private var projectsSnapshot: Snapshot<List<Project>> = Snapshot()
        private var categoriesSnapshot: Snapshot<List<Category>> = Snapshot()
        private var tasksObserved: Boolean = false
        private var online: Boolean = repository.online.value
        private var refreshing: Boolean = false
        private var refreshError: OrbitError? = null
        private var refreshGeneration: Long = 0L
        private var loadingMore: Boolean = false
        private var loadMoreError: OrbitError? = null
        private var loadMoreGeneration: Long = 0L
        private var observeJob: Job? = null
        private var refreshJob: Job? = null
        private var loadMoreJob: Job? = null
        private var resumeObserved: Boolean = false
        private var parentsFresh: Boolean = false
        private val activeQuickActionIds: MutableSet<String> = mutableSetOf()

        private val _uiState =
            MutableStateFlow(
                TasksUiState(
                    searchDraft = searchDraft,
                    query = query,
                    selectedTaskId = selectedTaskId,
                    initialLoading = true,
                    online = online,
                ),
            )
        val uiState: StateFlow<TasksUiState> = _uiState.asStateFlow()

        init {
            observeOnline()
            observeProjects()
            observeCategories()
            observeTasksForQuery(query)
            refreshParents()
            refreshPageOne()
        }

        fun onSearchDraftChange(value: String) {
            searchDraft = value
            persistState()
            publish()
        }

        fun onSearchSubmit() {
            val trimmed = searchDraft.trim()
            val updated = query.copy(search = trimmed.takeIf { it.isNotEmpty() }).normalized()
            searchDraft = updated.search.orEmpty()
            applyQuery(updated)
        }

        fun onStatusSelected(status: TaskStatus?) {
            val updated = query.copy(status = status).normalized()
            searchDraft = updated.search.orEmpty()
            applyQuery(updated)
        }

        fun onProjectSelected(projectId: String?) {
            val updated = query.copy(projectId = projectId).normalized()
            searchDraft = updated.search.orEmpty()
            applyQuery(updated)
        }

        fun onClearFilters() {
            searchDraft = ""
            applyQuery(TaskQuery())
        }

        fun onRefresh() {
            refreshParents()
            refreshPageOne()
        }

        fun onResume() {
            if (!resumeObserved) {
                resumeObserved = true
                return
            }
            refreshParents()
            refreshPageOne()
        }

        fun onLoadMore() {
            val state = _uiState.value
            if (!state.hasMore || loadingMore || state.initialLoading) return
            val queryAtStart = query
            loadingMore = true
            loadMoreError = null
            val generation = ++loadMoreGeneration
            publish()
            loadMoreJob =
                viewModelScope.launch {
                    val result = repository.loadMore(queryAtStart)
                    if (generation != loadMoreGeneration || queryAtStart != query) return@launch
                    loadingMore = false
                    loadMoreError = (result as? AppResult.Failure)?.error
                    publish()
                }
        }

        fun onTaskSelected(taskId: String) {
            selectedTaskId = taskId
            persistState()
            publish()
        }

        fun onTaskQuickAction(
            taskId: String,
            action: TaskAction,
        ) {
            val state = _uiState.value
            val task = state.tasks.firstOrNull { it.id == taskId }
            val isAllowed =
                state.online &&
                    task != null &&
                    taskId !in state.pendingIds &&
                    taskId !in activeQuickActionIds &&
                    action in allowedActions(task.status)
            if (!isAllowed) return
            activeQuickActionIds += taskId
            refreshError = null
            publish()
            viewModelScope.launch {
                val result =
                    try {
                        repository.mutate(TaskChange.Transition(id = taskId, action = action))
                    } finally {
                        activeQuickActionIds -= taskId
                    }
                if (result is AppResult.Failure) {
                    refreshError = result.error
                }
                publish()
            }
        }

        private fun applyQuery(updated: TaskQuery) {
            val normalized = updated.normalized()
            if (normalized == query) {
                persistState()
                publish()
                return
            }
            query = normalized
            refreshGeneration += 1
            refreshJob?.cancel()
            refreshing = false
            refreshError = null
            loadMoreGeneration += 1
            loadMoreJob?.cancel()
            loadingMore = false
            loadMoreError = null
            tasksSnapshot = Snapshot()
            observeTasksForQuery(normalized)
            persistState()
            publish()
            refreshPageOne()
        }

        private fun refreshParents() {
            viewModelScope.launch {
                val result = repository.refreshParents()
                if (result is AppResult.Success) {
                    parentsFresh = true
                    reconcileProjectFilter()
                }
            }
        }

        private fun refreshPageOne() {
            if (refreshing) return
            val queryAtStart = query
            val generation = ++refreshGeneration
            refreshing = true
            publish()
            refreshJob =
                viewModelScope.launch {
                    val result = repository.refresh(queryAtStart)
                    if (generation != refreshGeneration || queryAtStart != query) return@launch
                    refreshError = (result as? AppResult.Failure)?.error
                    refreshing = false
                    publish()
                }
        }

        private fun observeOnline() {
            viewModelScope.launch {
                repository.online.collect { isOnline ->
                    val wasOnline = online
                    online = isOnline
                    publish()
                    if (!wasOnline && isOnline) {
                        refreshParents()
                        refreshPageOne()
                    }
                }
            }
        }

        private fun observeProjects() {
            viewModelScope.launch {
                repository.observeProjects().collect { snapshot ->
                    projectsSnapshot = snapshot
                    reconcileProjectFilter()
                    publish()
                }
            }
        }

        private fun observeCategories() {
            viewModelScope.launch {
                repository.observeCategories().collect { snapshot ->
                    categoriesSnapshot = snapshot
                    publish()
                }
            }
        }

        private fun reconcileProjectFilter() {
            val snapshot = projectsSnapshot
            if (!parentsFresh || snapshot.stale || snapshot.loading) return
            val projects = snapshot.value ?: return
            val currentProject = query.projectId ?: return
            if (currentProject == STANDALONE_PROJECT_ID || projects.any { it.id == currentProject }) return
            val cleared = query.copy(projectId = null)
            searchDraft = cleared.search.orEmpty()
            applyQuery(cleared)
        }

        private fun observeTasksForQuery(queryToObserve: TaskQuery) {
            observeJob?.cancel()
            tasksObserved = false
            observeJob =
                viewModelScope.launch {
                    repository.observeTasks(queryToObserve).collect { snapshot ->
                        if (queryToObserve != query) return@collect
                        tasksObserved = true
                        tasksSnapshot = snapshot
                        publish()
                    }
                }
        }

        private fun publish() {
            val snapshot = tasksSnapshot
            val snapshotTasks = snapshot.value
            val error = snapshot.error ?: refreshError
            val initialLoading =
                snapshotTasks == null &&
                    error == null &&
                    (snapshot.loading || refreshing || !tasksObserved)
            val uniqueTasks = snapshotTasks?.distinctBy(Task::id).orEmpty()
            _uiState.value =
                TasksUiState(
                    searchDraft = searchDraft,
                    query = query,
                    tasks = uniqueTasks,
                    projects = projectsSnapshot.value.orEmpty(),
                    categories = categoriesSnapshot.value.orEmpty(),
                    selectedTaskId = selectedTaskId,
                    initialLoading = initialLoading,
                    refreshing = refreshing && !initialLoading,
                    stale = snapshot.stale,
                    syncedAt = snapshot.syncedAt,
                    error = error,
                    hasMore = snapshot.hasMore,
                    loadingMore = loadingMore,
                    loadMoreError = loadMoreError,
                    online = online,
                    pendingIds = snapshot.pendingIds + activeQuickActionIds,
                )
        }

        private fun persistState() {
            savedStateHandle[KEY_SEARCH_DRAFT] = searchDraft
            savedStateHandle[KEY_QUERY_SEARCH] = query.search
            savedStateHandle[KEY_QUERY_STATUS] = query.status?.name
            savedStateHandle[KEY_QUERY_PROJECT] = query.projectId
            savedStateHandle[KEY_SELECTED_TASK] = selectedTaskId
        }

        private fun restoreQuery(): TaskQuery {
            val search = savedStateHandle.get<String>(KEY_QUERY_SEARCH)?.trim()?.takeIf(String::isNotEmpty)
            val statusName = savedStateHandle.get<String>(KEY_QUERY_STATUS)
            val status = statusName?.let { name -> TaskStatus.entries.firstOrNull { it.name == name } }
            val projectId = savedStateHandle.get<String>(KEY_QUERY_PROJECT)?.trim()?.takeIf(String::isNotEmpty)
            return TaskQuery(search = search, status = status, projectId = projectId).normalized()
        }

        private companion object {
            const val KEY_SEARCH_DRAFT = "tasks_search_draft"
            const val KEY_QUERY_SEARCH = "tasks_query_search"
            const val KEY_QUERY_STATUS = "tasks_query_status"
            const val KEY_QUERY_PROJECT = "tasks_query_project"
            const val KEY_SELECTED_TASK = "tasks_selected_task"
        }
    }
