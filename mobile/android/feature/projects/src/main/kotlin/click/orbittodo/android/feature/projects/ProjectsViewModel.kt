package click.orbittodo.android.feature.projects

import androidx.annotation.StringRes
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.Snapshot
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectValidationError
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.canCompleteProject
import click.orbittodo.android.core.model.canReopenProject
import click.orbittodo.android.core.model.validateProjectDraft
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

internal data class ProjectEditorState(
    val isOpen: Boolean = false,
    val projectId: String? = null,
    val name: String = "",
    val description: String = "",
    val color: String = "",
    val isSubmitting: Boolean = false,
    @StringRes val nameErrorRes: Int? = null,
    val nameErrorText: String? = null,
    @StringRes val colorErrorRes: Int? = null,
    @StringRes val descriptionErrorRes: Int? = null,
    val submitError: OrbitError? = null,
    val baselineName: String = "",
    val baselineDescription: String = "",
    val baselineColor: String = "",
) {
    val hasChanges: Boolean
        get() =
            name != baselineName ||
                description != baselineDescription ||
                color != baselineColor
}

internal data class ProjectDetailState(
    val projectId: String? = null,
    val project: Project? = null,
    val taskQuery: TaskQuery = TaskQuery(),
    val tasks: List<Task> = emptyList(),
    val stale: Boolean = false,
    val syncedAt: Long? = null,
    val hasMore: Boolean = false,
    val canCreateTask: Boolean = false,
    val loading: Boolean = false,
    val loadingMore: Boolean = false,
    val error: OrbitError? = null,
)

internal data class ProjectsUiState(
    val initialLoading: Boolean = false,
    val projects: List<Project> = emptyList(),
    val assignableProjects: List<Project> = emptyList(),
    val stale: Boolean = false,
    val syncedAt: Long? = null,
    val error: OrbitError? = null,
    val bannerError: OrbitError? = null,
    val online: Boolean = true,
    val pendingProjectIds: Set<String> = emptySet(),
    val detail: ProjectDetailState = ProjectDetailState(),
    val editor: ProjectEditorState = ProjectEditorState(),
    val showDeleteDialog: Boolean = false,
    val deleteTargetId: String? = null,
    val canWrite: Boolean = true,
    val canCreateTask: Boolean = true,
    val pendingTaskIds: Set<String> = emptySet(),
) {
    val currentDetailProject: Project?
        get() = detail.projectId?.let { id -> projects.firstOrNull { it.id == id } }
}

@HiltViewModel
internal class ProjectsViewModel
    @Inject
    constructor(
        private val repository: WorkspaceRepository,
        private val savedStateHandle: SavedStateHandle,
    ) : ViewModel() {
        private val _uiState = MutableStateFlow(ProjectsUiState())
        val uiState: StateFlow<ProjectsUiState> = _uiState.asStateFlow()

        private val pendingProjectIds = mutableSetOf<String>()
        private val pendingMutations = mutableSetOf<String>()
        private var detailJob: Job? = null
        private var projectsSnapshot = Snapshot<List<Project>>()
        private var detailSnapshot = Snapshot<List<Task>>()
        private var online = true
        private var restored = false
        private var resumeObserved = false

        init {
            restoreSavedState()
            collectBase()
            observeDetail()
            refresh()
        }

        fun onRetry() {
            refresh()
        }

        fun onBackFromDetail() {
            clearDetail()
        }

        fun onProjectSelected(projectId: String) {
            savedStateHandle[KEY_DETAIL_PROJECT] = projectId
            _uiState.update {
                it.copy(detail = it.detail.copy(projectId = projectId, taskQuery = projectQuery(projectId)))
            }
            observeDetail()
            viewModelScope.launch {
                repository.refresh(projectQuery(projectId))
            }
        }

        fun openCreateEditor() {
            if (!canMutate() || hasPendingDelete()) return
            _uiState.update { it.copy(bannerError = null) }
            updateEditor(ProjectEditorState(isOpen = true))
        }

        fun openEditEditor(projectId: String) {
            if (!canMutate() || hasPendingDelete() || projectId in pendingProjectIds) return
            val project = _uiState.value.projects.firstOrNull { it.id == projectId } ?: return
            val name = project.name
            val description = project.description.orEmpty()
            val color = project.color.orEmpty()
            _uiState.update { it.copy(bannerError = null) }
            updateEditor(
                ProjectEditorState(
                    isOpen = true,
                    projectId = project.id,
                    name = name,
                    description = description,
                    color = color,
                    baselineName = name,
                    baselineDescription = description,
                    baselineColor = color,
                ),
            )
        }

        fun onEditorNameChange(name: String) {
            updateEditor {
                it.copy(name = name, nameErrorRes = null, nameErrorText = null, submitError = null)
            }
        }

        fun onEditorDescriptionChange(description: String) {
            updateEditor {
                it.copy(description = description, descriptionErrorRes = null, submitError = null)
            }
        }

        fun onEditorColorChange(color: String) {
            updateEditor { it.copy(color = color, colorErrorRes = null, submitError = null) }
        }

        fun onEditorDismiss() {
            updateEditor(ProjectEditorState())
        }

        fun onEditorSubmit() {
            val editor = _uiState.value.editor
            if (!canMutate() || !editor.isOpen || editor.isSubmitting) return
            val draft =
                ProjectDraft(
                    name = editor.name.trim(),
                    description = editor.description,
                    color = editor.color.trim().ifEmpty { null },
                )
            val errors = validateProjectDraft(draft)
            if (errors.isNotEmpty()) {
                applyEditorErrors(errors)
                return
            }
            val mutationKey = if (editor.projectId == null) "create" else editor.projectId
            if (!pendingMutations.add("project:$mutationKey")) return
            _uiState.update {
                it.copy(
                    editor =
                        it.editor.copy(
                            isSubmitting = true,
                            nameErrorRes = null,
                            nameErrorText = null,
                            colorErrorRes = null,
                            descriptionErrorRes = null,
                            submitError = null,
                        ),
                )
            }
            viewModelScope.launch {
                val change =
                    if (editor.projectId == null) {
                        ParentChange.CreateProject(draft)
                    } else {
                        ParentChange.EditProject(editor.projectId, draft)
                    }
                val result = repository.mutateParent(change)
                pendingMutations.remove("project:$mutationKey")
                if (result is AppResult.Success) {
                    onEditorDismiss()
                } else {
                    handleEditorFailure(change, result)
                }
            }
        }

        fun canComplete(projectId: String): Boolean {
            val project = _uiState.value.projects.firstOrNull { it.id == projectId } ?: return false
            return canMutate() &&
                projectId !in pendingProjectIds &&
                canCompleteProject(project)
        }

        fun canReopen(projectId: String): Boolean {
            val project = _uiState.value.projects.firstOrNull { it.id == projectId } ?: return false
            return canMutate() &&
                projectId !in pendingProjectIds &&
                canReopenProject(project)
        }

        fun onComplete(projectId: String) {
            if (!canMutate() || projectId in pendingProjectIds) return
            submitStatus(projectId, ProjectStatus.Completed)
        }

        fun onReopen(projectId: String) {
            if (!canMutate() || projectId in pendingProjectIds) return
            submitStatus(projectId, ProjectStatus.Active)
        }

        fun onRequestDelete(projectId: String) {
            if (!canMutate() || hasPendingDelete() || projectId in pendingProjectIds) return
            savedStateHandle[KEY_DELETE_TARGET] = projectId
            _uiState.update { it.copy(showDeleteDialog = true, deleteTargetId = projectId) }
        }

        fun onDismissDeleteDialog() {
            savedStateHandle[KEY_DELETE_TARGET] = null
            _uiState.update { it.copy(showDeleteDialog = false, deleteTargetId = null) }
        }

        fun onConfirmDelete() {
            val projectId = _uiState.value.deleteTargetId ?: return
            if (!canMutate() || !pendingMutations.add("delete:$projectId")) return
            pendingProjectIds.add(projectId)
            savedStateHandle[KEY_DELETE_TARGET] = null
            _uiState.update {
                it.copy(
                    showDeleteDialog = false,
                    deleteTargetId = null,
                    pendingProjectIds = it.pendingProjectIds + projectId,
                    editor = if (it.editor.projectId == projectId) ProjectEditorState() else it.editor,
                )
            }
            viewModelScope.launch {
                val result = repository.mutateParent(ParentChange.DeleteProject(projectId))
                pendingMutations.remove("delete:$projectId")
                pendingProjectIds.remove(projectId)
                if (result is AppResult.Success) {
                    clearDetail()
                    _uiState.update { it.copy(bannerError = null) }
                } else {
                    val error = (result as AppResult.Failure).error
                    if (error.serverCode == OrbitErrorCodes.PROJECT_NOT_FOUND) {
                        repository.refreshParents()
                    }
                    _uiState.update { it.copy(bannerError = error) }
                }
                publish()
            }
        }

        fun onLoadMore() {
            val detail = _uiState.value.detail
            val projectId = detail.projectId ?: return
            if (!detail.hasMore || pendingMutations.contains("more:$projectId")) return
            pendingMutations.add("more:$projectId")
            publish()
            viewModelScope.launch {
                val result = repository.loadMore(projectQuery(projectId))
                pendingMutations.remove("more:$projectId")
                if (result is AppResult.Success) {
                    _uiState.update { it.copy(bannerError = null) }
                }
                publish()
            }
        }

        fun onResume() {
            if (!resumeObserved) {
                resumeObserved = true
                return
            }
            refresh()
            _uiState.value.detail.projectId?.let { id ->
                viewModelScope.launch { repository.refresh(projectQuery(id)) }
            }
        }

        private fun restoreSavedState() {
            if (restored) return
            restored = true
            val detailProjectId = savedStateHandle.get<String>(KEY_DETAIL_PROJECT)
            val editor =
                ProjectEditorState(
                    isOpen = savedStateHandle.get<Boolean>(KEY_EDITOR_OPEN) == true,
                    projectId = savedStateHandle.get<String>(KEY_EDITOR_ID),
                    name = savedStateHandle.get<String>(KEY_EDITOR_NAME).orEmpty(),
                    description = savedStateHandle.get<String>(KEY_EDITOR_DESCRIPTION).orEmpty(),
                    color = savedStateHandle.get<String>(KEY_EDITOR_COLOR).orEmpty(),
                    baselineName = savedStateHandle.get<String>(KEY_EDITOR_BASELINE_NAME).orEmpty(),
                    baselineDescription =
                        savedStateHandle.get<String>(KEY_EDITOR_BASELINE_DESCRIPTION).orEmpty(),
                    baselineColor = savedStateHandle.get<String>(KEY_EDITOR_BASELINE_COLOR).orEmpty(),
                )
            _uiState.update {
                it.copy(
                    detail =
                        it.detail.copy(
                            projectId = detailProjectId,
                            taskQuery = detailProjectId?.let(::projectQuery) ?: TaskQuery(),
                        ),
                    editor = editor,
                )
            }
        }

        private fun collectBase() {
            viewModelScope.launch {
                repository.online.collect { isOnline ->
                    val wasOffline = !online
                    online = isOnline
                    publish()
                    if (wasOffline && isOnline) {
                        resumeObserved = true
                        refresh()
                        _uiState.value.detail.projectId?.let { id ->
                            viewModelScope.launch { repository.refresh(projectQuery(id)) }
                        }
                    }
                }
            }
            viewModelScope.launch {
                repository.observeProjects().collect { snapshot ->
                    projectsSnapshot = snapshot
                    publish()
                }
            }
        }

        private fun observeDetail() {
            detailJob?.cancel()
            val projectId = _uiState.value.detail.projectId
            if (projectId == null) {
                detailSnapshot = Snapshot()
                publish()
                return
            }
            savedStateHandle[KEY_DETAIL_PROJECT] = projectId
            detailSnapshot = Snapshot()
            publish()
            detailJob =
                viewModelScope.launch {
                    repository.observeTasks(projectQuery(projectId)).collect { snapshot ->
                        detailSnapshot = snapshot
                        publish()
                    }
                }
        }

        private fun clearDetail() {
            detailJob?.cancel()
            detailJob = null
            detailSnapshot = Snapshot()
            savedStateHandle[KEY_DETAIL_PROJECT] = null
            _uiState.update {
                it.copy(detail = ProjectDetailState(canCreateTask = it.canCreateTask))
            }
            publish()
        }

        private fun refresh() {
            viewModelScope.launch {
                if (repository.refreshParents() is AppResult.Success) {
                    _uiState.update { it.copy(bannerError = null) }
                }
                _uiState.value.detail.projectId?.let { id ->
                    repository.refresh(projectQuery(id))
                }
            }
        }

        private fun submitStatus(
            projectId: String,
            status: ProjectStatus,
        ) {
            val key = "status:$projectId"
            if (!pendingMutations.add(key)) return
            pendingProjectIds.add(projectId)
            _uiState.update { it.copy(bannerError = null) }
            publish()
            viewModelScope.launch {
                val result =
                    repository.mutateParent(
                        ParentChange.SetProjectStatus(projectId, status),
                    )
                pendingMutations.remove(key)
                pendingProjectIds.remove(projectId)
                if (result is AppResult.Success) {
                    _uiState.update { it.copy(bannerError = null) }
                } else {
                    val error = (result as AppResult.Failure).error
                    val needsRefresh =
                        error.serverCode == OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED ||
                            error.serverCode == OrbitErrorCodes.PROJECT_ALREADY_COMPLETED ||
                            error.serverCode == OrbitErrorCodes.PROJECT_NOT_FOUND
                    if (needsRefresh) {
                        repository.refreshProject(projectId)
                        repository.refreshParents()
                    }
                    _uiState.update { it.copy(bannerError = error) }
                }
                publish()
            }
        }

        private fun handleEditorFailure(
            change: ParentChange,
            result: AppResult<Unit>,
        ) {
            val error = (result as AppResult.Failure).error
            when (error.serverCode) {
                OrbitErrorCodes.PROJECT_NAME_EXISTED -> {
                    _uiState.update {
                        it.copy(
                            editor =
                                it.editor.copy(
                                    isSubmitting = false,
                                    nameErrorRes = R.string.projects_name_duplicate,
                                    nameErrorText = error.message.ifBlank { "Project name already exists" },
                                ),
                        )
                    }
                }
                else -> {
                    _uiState.update {
                        it.copy(
                            editor = it.editor.copy(isSubmitting = false, submitError = error),
                            bannerError = null,
                        )
                    }
                    if (change is ParentChange.CreateProject || change is ParentChange.EditProject) {
                        viewModelScope.launch { repository.refreshParents() }
                    }
                }
            }
        }

        private fun updateEditor(transform: (ProjectEditorState) -> ProjectEditorState) {
            updateEditor(transform(_uiState.value.editor))
        }

        private fun updateEditor(editor: ProjectEditorState) {
            _uiState.update { it.copy(editor = editor) }
            savedStateHandle[KEY_EDITOR_OPEN] = editor.isOpen
            savedStateHandle[KEY_EDITOR_ID] = editor.projectId
            savedStateHandle[KEY_EDITOR_NAME] = editor.name
            savedStateHandle[KEY_EDITOR_DESCRIPTION] = editor.description
            savedStateHandle[KEY_EDITOR_COLOR] = editor.color
            savedStateHandle[KEY_EDITOR_BASELINE_NAME] = editor.baselineName
            savedStateHandle[KEY_EDITOR_BASELINE_DESCRIPTION] = editor.baselineDescription
            savedStateHandle[KEY_EDITOR_BASELINE_COLOR] = editor.baselineColor
        }

        private fun applyEditorErrors(errors: Set<ProjectValidationError>) {
            _uiState.update { current ->
                current.copy(
                    editor =
                        current.editor.copy(
                            nameErrorRes =
                                when {
                                    ProjectValidationError.NameBlank in errors -> R.string.projects_name_required
                                    ProjectValidationError.NameTooLong in errors -> R.string.projects_name_too_long
                                    else -> null
                                },
                            colorErrorRes =
                                if (ProjectValidationError.InvalidColor in errors) {
                                    R.string.projects_color_invalid
                                } else {
                                    null
                                },
                            descriptionErrorRes =
                                if (ProjectValidationError.DescriptionTooLong in errors) {
                                    R.string.projects_description_too_long
                                } else {
                                    null
                                },
                        ),
                )
            }
        }

        private fun publish() {
            val projects = projectsSnapshot.value.orEmpty()
            val detailId = _uiState.value.detail.projectId
            val stale = projectsSnapshot.stale || detailSnapshot.stale
            val canWrite = online && !stale
            val detail = buildDetailState(detailId, projects, canWrite)
            val shouldCreateTask = if (detailId == null) canWrite else detail.canCreateTask
            _uiState.value =
                _uiState.value.copy(
                    initialLoading = isInitialLoading(),
                    projects = projects,
                    assignableProjects = projects.filter { it.status == ProjectStatus.Active },
                    stale = stale,
                    syncedAt = projectsSnapshot.syncedAt ?: detailSnapshot.syncedAt,
                    error = projectsSnapshot.error,
                    online = online,
                    pendingProjectIds = pendingProjectIds.toSet(),
                    detail = detail,
                    pendingTaskIds = detailSnapshot.pendingIds,
                    canWrite = canWrite,
                    canCreateTask = shouldCreateTask,
                )
        }

        private fun isInitialLoading(): Boolean =
            projectsSnapshot.loading &&
                projectsSnapshot.value == null &&
                projectsSnapshot.error == null

        private fun buildDetailState(
            detailId: String?,
            projects: List<Project>,
            canWrite: Boolean,
        ): ProjectDetailState {
            if (detailId == null) return ProjectDetailState(canCreateTask = canWrite)
            val currentProject = projects.firstOrNull { it.id == detailId }
            val snapshot = detailSnapshot
            return ProjectDetailState(
                projectId = detailId,
                project = currentProject,
                taskQuery = projectQuery(detailId),
                tasks = snapshot.value.orEmpty(),
                stale = snapshot.stale,
                syncedAt = snapshot.syncedAt,
                hasMore = snapshot.hasMore,
                canCreateTask =
                    canWrite &&
                        currentProject != null &&
                        currentProject.status == ProjectStatus.Active,
                loading =
                    snapshot.loading &&
                        snapshot.value == null &&
                        snapshot.error == null,
                loadingMore = "more:$detailId" in pendingMutations,
                error = snapshot.error,
            )
        }

        private fun hasPendingDelete(): Boolean = pendingProjectIds.isNotEmpty()

        private fun canMutate(): Boolean = _uiState.value.canWrite && _uiState.value.online && !_uiState.value.stale

        private fun projectQuery(projectId: String): TaskQuery = TaskQuery(projectId = projectId)

        private companion object {
            const val KEY_DETAIL_PROJECT = "projects.detail"
            const val KEY_EDITOR_OPEN = "projects.editor.open"
            const val KEY_EDITOR_ID = "projects.editor.id"
            const val KEY_EDITOR_NAME = "projects.editor.name"
            const val KEY_EDITOR_DESCRIPTION = "projects.editor.description"
            const val KEY_EDITOR_COLOR = "projects.editor.color"
            const val KEY_EDITOR_BASELINE_NAME = "projects.editor.baseline.name"
            const val KEY_EDITOR_BASELINE_DESCRIPTION = "projects.editor.baseline.description"
            const val KEY_EDITOR_BASELINE_COLOR = "projects.editor.baseline.color"
            const val KEY_DELETE_TARGET = "projects.delete.target"
        }
    }
