package click.orbittodo.android.feature.tasks

import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import click.orbittodo.android.core.model.TaskValidationError
import click.orbittodo.android.core.model.canAssignProject
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.model.validateTaskDraft
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import javax.inject.Inject

internal data class TaskEditorUiState(
    val taskId: String? = null,
    val title: String = "",
    val description: String = "",
    val priority: Priority = Priority.Medium,
    val categoryId: String? = null,
    val projectId: String? = null,
    val startDate: Instant? = null,
    val dueDate: Instant? = null,
    val useDefaultStart: Boolean = true,
    val categories: List<Category> = emptyList(),
    val projects: List<Project> = emptyList(),
    val isDirty: Boolean = false,
    val isLoading: Boolean = false,
    val isOnline: Boolean = true,
    val isSaving: Boolean = false,
    val saved: Boolean = false,
    val validationErrors: Set<TaskValidationError> = emptySet(),
    val error: OrbitError? = null,
    val conflict: Boolean = false,
    val closed: Boolean = false,
    val showDiscardDialog: Boolean = false,
    val missing: Boolean = false,
    val stale: Boolean = false,
    val syncedAt: Long? = null,
)

@HiltViewModel
internal class TaskEditorViewModel
    @Inject
    constructor(
        private val repository: WorkspaceRepository,
        private val savedStateHandle: SavedStateHandle,
    ) : ViewModel() {
        private val taskId: String? = savedStateHandle.get<String>(KEY_ID)
        private val routeDay: String? = savedStateHandle.get<String>(KEY_DAY)
        private val routeCategoryId: String? = savedStateHandle.get<String>(KEY_CATEGORY_ID)
        private val routeProjectId: String? = savedStateHandle.get<String>(KEY_PROJECT_ID)
        private val zone: ZoneId = ZoneId.systemDefault()
        private val restoredDraft: TaskDraft? = readDraft()

        private var originalTask: Task? = null
        private var baseline: TaskDraft = TaskDraft(title = "")
        private var rawCategories: List<Category> = emptyList()
        private var rawProjects: List<Project> = emptyList()
        private var categoriesLoaded = false
        private var projectsLoaded = false
        private var prefillApplied = false
        private var taskLoaded = false
        private var refreshError: OrbitError? = null

        private val _uiState =
            MutableStateFlow(
                TaskEditorUiState(
                    taskId = taskId,
                    isLoading = taskId != null,
                    useDefaultStart = taskId == null,
                ).let { initial ->
                    restoredDraft?.let { applyDraft(initial, it) } ?: initial
                },
            )
        val uiState: StateFlow<TaskEditorUiState> = _uiState.asStateFlow()

        init {
            observeOnline()
            observeParents()
            if (taskId != null) {
                observeTask(taskId)
            }
            viewModelScope.launch { repository.refreshParents() }
        }

        fun refresh() {
            viewModelScope.launch {
                repository.refreshParents()
                if (taskId != null) {
                    refreshTask()
                }
            }
        }

        fun onTitleChange(value: String) = updateDraft { it.copy(title = value) }

        fun onDescriptionChange(value: String) = updateDraft { it.copy(description = value) }

        fun onPriorityChange(value: Priority) = updateDraft { it.copy(priority = value) }

        fun onCategorySelected(categoryId: String?) {
            val resolved =
                if (categoryId == null && taskId != null) {
                    rawCategories.firstOrNull(::isProtectedCategory)?.id
                } else {
                    categoryId
                }
            updateDraft { it.copy(categoryId = resolved) }
        }

        fun onProjectSelected(projectId: String?) = updateDraft { it.copy(projectId = projectId) }

        fun onStartDateChange(value: Instant?) =
            updateDraft { draft ->
                if (value == null) {
                    draft.copy(startDate = null, useDefaultStart = false)
                } else {
                    draft.copy(startDate = value)
                }
            }

        fun onDueDateChange(value: Instant?) = updateDraft { it.copy(dueDate = value) }

        fun save() {
            val current = _uiState.value
            if (current.isSaving || current.saved) {
                return
            }
            if (!current.isOnline || current.missing) {
                return
            }
            val draft = current.toDraft().normalizedForSave()
            if (taskId != null && draft == baseline) {
                _uiState.update { state ->
                    applyDraft(state, baseline).copy(isDirty = false)
                }
                return
            }
            val before = originalTask
            val assignedProject = draft.projectId?.let { id -> rawProjects.firstOrNull { it.id == id } }
            val errors =
                validateTaskDraft(
                    draft = draft,
                    before = if (taskId != null) before else null,
                    assignedProject = assignedProject,
                )
            if (errors.isNotEmpty()) {
                _uiState.update { it.copy(validationErrors = errors, saved = false) }
                return
            }
            refreshError = null
            _uiState.update {
                it.copy(
                    isSaving = true,
                    saved = false,
                    validationErrors = emptySet(),
                    error = null,
                    conflict = false,
                )
            }
            viewModelScope.launch {
                val result =
                    if (taskId == null) {
                        repository.mutate(TaskChange.Create(draft))
                    } else {
                        submitEdit(before, draft)
                    }
                handleSaveResult(result, draft)
            }
        }

        fun onBackRequested() {
            _uiState.update { state ->
                if (state.isDirty) state.copy(showDiscardDialog = true) else state.copy(closed = true)
            }
        }

        fun dismissDiscard() {
            _uiState.update { it.copy(showDiscardDialog = false) }
        }

        fun confirmDiscard() {
            clearPersistedDraft()
            _uiState.update { state ->
                val reset = applyDraft(state.copy(showDiscardDialog = false, closed = true), baseline)
                reset.copy(isDirty = false)
            }
        }

        private suspend fun submitEdit(
            before: Task?,
            draft: TaskDraft,
        ): AppResult<Unit> {
            val id = taskId ?: return AppResult.Failure(OrbitError.Unknown("Missing task id"))
            val original =
                before ?: return AppResult.Failure(
                    OrbitError.Validation("Task is not loaded", serverCode = OrbitErrorCodes.TASK_NOT_FOUND),
                )
            return repository.mutate(TaskChange.Edit(id = id, before = original, after = draft))
        }

        private suspend fun handleSaveResult(
            result: AppResult<Unit>,
            draft: TaskDraft,
        ) {
            when (result) {
                is AppResult.Success -> {
                    refreshError = null
                    baseline = draft
                    _uiState.update { state ->
                        applyDraft(
                            state.copy(
                                isSaving = false,
                                saved = true,
                                isDirty = false,
                                validationErrors = emptySet(),
                                error = null,
                                conflict = false,
                            ),
                            draft,
                        )
                    }
                }
                is AppResult.Failure -> {
                    refreshError = null
                    val conflict = result.error.isTaskConflict()
                    _uiState.update {
                        it.copy(
                            isSaving = false,
                            saved = false,
                            error = result.error,
                            conflict = conflict,
                            isDirty = draft != baseline,
                        )
                    }
                    if (conflict && taskId != null) {
                        refreshTask()
                    }
                }
            }
        }

        private fun observeOnline() {
            viewModelScope.launch {
                repository.online.collect { isOnline ->
                    _uiState.update { it.copy(isOnline = isOnline) }
                }
            }
        }

        private fun observeParents() {
            viewModelScope.launch {
                repository.observeCategories().collect { snapshot ->
                    val value = snapshot.value
                    if (value != null) {
                        rawCategories = value
                        categoriesLoaded = true
                    }
                    applySnapshotMeta(snapshot.stale, snapshot.syncedAt)
                    syncParents()
                }
            }
            viewModelScope.launch {
                repository.observeProjects().collect { snapshot ->
                    val value = snapshot.value
                    if (value != null) {
                        rawProjects = value
                        projectsLoaded = true
                    }
                    applySnapshotMeta(snapshot.stale, snapshot.syncedAt)
                    syncParents()
                }
            }
        }

        private fun applySnapshotMeta(
            stale: Boolean,
            syncedAt: Long?,
        ) {
            _uiState.update { state ->
                state.copy(stale = stale, syncedAt = syncedAt ?: state.syncedAt)
            }
        }

        private fun syncParents() {
            val eligible = rawProjects.filter { canAssignProject(it, originalTask?.projectId) }
            _uiState.update { it.copy(categories = rawCategories, projects = eligible) }
            if (taskId != null || prefillApplied) {
                return
            }
            if (categoriesLoaded && projectsLoaded) {
                applyCreatePrefill()
            }
        }

        private fun applyCreatePrefill() {
            prefillApplied = true
            val prefCategory = routeCategoryId?.takeIf { id -> rawCategories.any { it.id == id } }
            val prefProject =
                routeProjectId?.takeIf { id ->
                    rawProjects.any { it.id == id && it.status == ProjectStatus.Active }
                }
            val prefDue = routeDay?.let(::parseDayStart)
            val base =
                TaskDraft(
                    title = "",
                    description = "",
                    priority = Priority.Medium,
                    categoryId = prefCategory,
                    projectId = prefProject,
                    startDate = null,
                    dueDate = prefDue,
                    useDefaultStart = true,
                )
            val untouched = baseline
            baseline = base
            _uiState.update { state ->
                val merged = state.toDraft().mergeUntouchedFrom(untouched, base)
                val next = applyDraft(state, merged)
                next.copy(isDirty = merged != base)
            }
        }

        private fun TaskDraft.mergeUntouchedFrom(
            untouched: TaskDraft,
            prefill: TaskDraft,
        ): TaskDraft =
            TaskDraft(
                title = if (title == untouched.title) prefill.title else title,
                description = if (description == untouched.description) prefill.description else description,
                priority = if (priority == untouched.priority) prefill.priority else priority,
                categoryId = if (categoryId == untouched.categoryId) prefill.categoryId else categoryId,
                projectId = if (projectId == untouched.projectId) prefill.projectId else projectId,
                startDate = if (startDate == untouched.startDate) prefill.startDate else startDate,
                dueDate = if (dueDate == untouched.dueDate) prefill.dueDate else dueDate,
                useDefaultStart =
                    if (useDefaultStart == untouched.useDefaultStart) {
                        prefill.useDefaultStart
                    } else {
                        useDefaultStart
                    },
            )

        private suspend fun refreshTask() {
            val id = taskId ?: return
            val result = repository.refreshTask(id)
            if (result is AppResult.Failure && result.error.isTaskMissing()) {
                refreshError = null
                _uiState.update {
                    it.copy(missing = true, isLoading = false, error = result.error)
                }
            } else if (result is AppResult.Failure) {
                val previousRefreshError = refreshError
                refreshError = result.error
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        error =
                            if (state.error == null || state.error == previousRefreshError) {
                                result.error
                            } else {
                                state.error
                            },
                    )
                }
            } else {
                val transient = refreshError
                refreshError = null
                _uiState.update { state ->
                    state.copy(
                        isLoading = false,
                        error = if (transient != null && state.error == transient) null else state.error,
                    )
                }
            }
        }

        private fun OrbitError.isTaskMissing(): Boolean =
            this is OrbitError.Forbidden ||
                (this is OrbitError.Server && httpStatus == HTTP_NOT_FOUND) ||
                serverCode == OrbitErrorCodes.TASK_NOT_FOUND ||
                serverCode == OrbitErrorCodes.TASK_ACCESS_DENIED

        private fun observeTask(id: String) {
            viewModelScope.launch {
                repository.observeTask(id).collect { snapshot ->
                    val task = snapshot.value
                    if (task != null) {
                        onTaskObserved(task, snapshot.stale, snapshot.syncedAt)
                    } else if (taskLoaded) {
                        _uiState.update {
                            it.copy(
                                missing = true,
                                isLoading = false,
                                stale = snapshot.stale,
                                syncedAt = snapshot.syncedAt ?: it.syncedAt,
                            )
                        }
                    } else if (snapshot.stale || snapshot.syncedAt != null) {
                        applySnapshotMeta(snapshot.stale, snapshot.syncedAt)
                    }
                }
            }
        }

        private fun onTaskObserved(
            task: Task,
            stale: Boolean,
            syncedAt: Long?,
        ) {
            val stateBefore = _uiState.value
            val saved = stateBefore.saved
            val firstLoad = !taskLoaded
            val dirtyEdit = !firstLoad && stateBefore.isDirty
            if (!saved && !dirtyEdit) {
                originalTask = task
                baseline = task.toDraft().copy(useDefaultStart = false)
            }
            taskLoaded = true
            _uiState.update { state ->
                val next =
                    when {
                        firstLoad && restoredDraft == null -> applyDraft(state, baseline)
                        firstLoad -> applyDraft(state, restoredDraft ?: baseline)
                        else -> state
                    }
                next.copy(
                    isLoading = false,
                    missing = false,
                    stale = stale,
                    syncedAt = syncedAt ?: next.syncedAt,
                    isDirty = if (state.saved) false else next.toDraft() != baseline,
                )
            }
            if (firstLoad) {
                syncParents()
            }
        }

        private fun updateDraft(transform: (TaskDraft) -> TaskDraft) {
            refreshError = null
            val changed = transform(_uiState.value.toDraft())
            persistDraft(changed)
            _uiState.update { state ->
                val next =
                    applyDraft(
                        state.copy(saved = false, validationErrors = emptySet(), error = null, conflict = false),
                        changed,
                    )
                next.copy(isDirty = changed != baseline)
            }
        }

        // "Not set" means explicit null: the backend defaults an omitted start to today, after any past due date.
        private fun TaskDraft.normalizedForSave(): TaskDraft = copy(title = title.trim(), useDefaultStart = false)

        private fun TaskEditorUiState.toDraft(): TaskDraft =
            TaskDraft(
                title = title,
                description = description,
                priority = priority,
                categoryId = categoryId,
                projectId = projectId,
                startDate = startDate,
                dueDate = dueDate,
                useDefaultStart = useDefaultStart,
            )

        private fun applyDraft(
            state: TaskEditorUiState,
            draft: TaskDraft,
        ): TaskEditorUiState =
            state.copy(
                title = draft.title,
                description = draft.description,
                priority = draft.priority,
                categoryId = draft.categoryId,
                projectId = draft.projectId,
                startDate = draft.startDate,
                dueDate = draft.dueDate,
                useDefaultStart = draft.useDefaultStart,
            )

        private fun persistDraft(draft: TaskDraft) {
            savedStateHandle[KEY_DRAFT_PRESENT] = true
            savedStateHandle[KEY_DRAFT_TITLE] = draft.title
            savedStateHandle[KEY_DRAFT_DESCRIPTION] = draft.description
            savedStateHandle[KEY_DRAFT_PRIORITY] = draft.priority.name
            savedStateHandle[KEY_DRAFT_CATEGORY] = draft.categoryId ?: NO_VALUE
            savedStateHandle[KEY_DRAFT_PROJECT] = draft.projectId ?: NO_VALUE
            savedStateHandle[KEY_DRAFT_START] = draft.startDate?.toEpochMilli() ?: NO_DATE
            savedStateHandle[KEY_DRAFT_DUE] = draft.dueDate?.toEpochMilli() ?: NO_DATE
            savedStateHandle[KEY_DRAFT_USE_DEFAULT_START] = draft.useDefaultStart
        }

        private fun readDraft(): TaskDraft? {
            if (savedStateHandle.get<Boolean>(KEY_DRAFT_PRESENT) != true) return null
            val priority =
                runCatching {
                    Priority.valueOf(savedStateHandle.get<String>(KEY_DRAFT_PRIORITY).orEmpty())
                }.getOrDefault(Priority.Medium)
            return TaskDraft(
                title = savedStateHandle.get<String>(KEY_DRAFT_TITLE).orEmpty(),
                description = savedStateHandle.get<String>(KEY_DRAFT_DESCRIPTION).orEmpty(),
                priority = priority,
                categoryId = savedStateHandle.get<String>(KEY_DRAFT_CATEGORY)?.takeUnless { it == NO_VALUE },
                projectId = savedStateHandle.get<String>(KEY_DRAFT_PROJECT)?.takeUnless { it == NO_VALUE },
                startDate = readDate(KEY_DRAFT_START),
                dueDate = readDate(KEY_DRAFT_DUE),
                useDefaultStart =
                    savedStateHandle.get<Boolean>(KEY_DRAFT_USE_DEFAULT_START) ?: (taskId == null),
            )
        }

        private fun readDate(key: String): Instant? {
            val millis = savedStateHandle.get<Long>(key) ?: NO_DATE
            return if (millis == NO_DATE) null else Instant.ofEpochMilli(millis)
        }

        private fun clearPersistedDraft() {
            savedStateHandle[KEY_DRAFT_PRESENT] = false
        }

        private fun parseDayStart(day: String): Instant? =
            try {
                LocalDate.parse(day).atStartOfDay(zone).toInstant()
            } catch (_: DateTimeException) {
                null
            }

        private companion object {
            const val KEY_ID = "id"
            const val KEY_DAY = "day"
            const val KEY_CATEGORY_ID = "categoryId"
            const val KEY_PROJECT_ID = "projectId"
            const val KEY_DRAFT_PRESENT = "task_editor_draft_present"
            const val KEY_DRAFT_TITLE = "task_editor_draft_title"
            const val KEY_DRAFT_DESCRIPTION = "task_editor_draft_description"
            const val KEY_DRAFT_PRIORITY = "task_editor_draft_priority"
            const val KEY_DRAFT_CATEGORY = "task_editor_draft_category"
            const val KEY_DRAFT_PROJECT = "task_editor_draft_project"
            const val KEY_DRAFT_START = "task_editor_draft_start"
            const val KEY_DRAFT_DUE = "task_editor_draft_due"
            const val KEY_DRAFT_USE_DEFAULT_START = "task_editor_draft_use_default_start"
            const val NO_VALUE = "__none__"
            const val NO_DATE = Long.MIN_VALUE
            const val HTTP_NOT_FOUND = 404
        }
    }

internal fun OrbitError.isTaskConflict(): Boolean =
    serverCode in TASK_CONFLICT_CODES ||
        (this is OrbitError.Server && httpStatus == HTTP_CONFLICT)

private const val HTTP_CONFLICT = 409
private val TASK_CONFLICT_CODES =
    setOf(
        OrbitErrorCodes.TASK_STATUS_INVALID,
        OrbitErrorCodes.TASK_CANNOT_START,
        OrbitErrorCodes.TASK_CANNOT_GIVE_UP,
        OrbitErrorCodes.TASK_CANNOT_FINISH,
        "TASK_VERSION_CONFLICT",
    )
