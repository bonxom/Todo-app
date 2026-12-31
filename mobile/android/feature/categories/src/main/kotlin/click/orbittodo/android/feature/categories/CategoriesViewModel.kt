package click.orbittodo.android.feature.categories

import androidx.annotation.StringRes
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.Snapshot
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.CategoryValidationError
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.model.validateCategoryDraft
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import javax.inject.Inject

internal data class CategoryDetailState(
    val categoryId: String,
    val category: Category? = null,
    val tasks: List<Task> = emptyList(),
    val pendingTaskIds: Set<String> = emptySet(),
    val hasMore: Boolean = false,
    val loadingMore: Boolean = false,
    val loadMoreError: OrbitError? = null,
    val stale: Boolean = false,
    val syncedAt: Long? = null,
    val error: OrbitError? = null,
    val isProtected: Boolean = false,
    val canEdit: Boolean = false,
    val canDelete: Boolean = false,
    val showDeleteDialog: Boolean = false,
    val isDeleting: Boolean = false,
    val deleteError: OrbitError? = null,
)

internal data class CategoryEditorState(
    val categoryId: String? = null,
    val name: String = "",
    val description: String = "",
    val baselineName: String = "",
    val baselineDescription: String = "",
    val isSaving: Boolean = false,
    val saved: Boolean = false,
    val closed: Boolean = false,
    val showDiscardDialog: Boolean = false,
    @StringRes val nameErrorRes: Int? = null,
    @StringRes val descriptionErrorRes: Int? = null,
    val bannerError: OrbitError? = null,
    val isOnline: Boolean = true,
) {
    val isDirty: Boolean
        get() = !saved && !closed && (name != baselineName || description != baselineDescription)
}

internal data class CategoriesUiState(
    val initialLoading: Boolean = false,
    val categories: List<Category> = emptyList(),
    val syncedAt: Long? = null,
    val stale: Boolean = false,
    val refreshing: Boolean = false,
    val error: OrbitError? = null,
    val isOnline: Boolean = true,
    val detail: CategoryDetailState? = null,
    val editor: CategoryEditorState? = null,
)

@HiltViewModel
internal class CategoriesViewModel
    @Inject
    constructor(
        private val repository: WorkspaceRepository,
        private val savedStateHandle: SavedStateHandle,
    ) : ViewModel() {
        private val _uiState = MutableStateFlow(CategoriesUiState())
        val uiState: StateFlow<CategoriesUiState> = _uiState.asStateFlow()

        private var categoriesSnapshot = Snapshot<List<Category>>()
        private var detailSnapshot = Snapshot<List<Task>>()
        private var selectedCategoryId: String? = null
        private var detailJob: Job? = null
        private var loadMoreJob: Job? = null
        private var loadMoreCategoryId: String? = null
        private var editorState: CategoryEditorState? = null
        private var online = repository.online.value
        private var refreshing = false
        private var refreshError: OrbitError? = null
        private var loadMoreError: OrbitError? = null
        private var loadingMore = false
        private var deleteDialogFor: String? = null
        private var deletingCategoryId: String? = null
        private var deleteError: OrbitError? = null
        private val pendingKeys = mutableSetOf<String>()
        private var resumeObserved = false
        private var restored = false

        init {
            restoreState()
            collectOnline()
            collectCategories()
            observeSelectedTasks()
            refreshAll()
        }

        fun onRefresh() {
            refreshAll()
        }

        fun onResume() {
            if (!resumeObserved) {
                resumeObserved = true
                return
            }
            refreshAll()
        }

        fun onCategorySelected(categoryId: String) {
            savedStateHandle[KEY_SELECTED] = categoryId
            selectedCategoryId = categoryId
            deleteDialogFor = null
            deleteError = null
            cancelLoadMore()
            detailSnapshot = Snapshot()
            observeSelectedTasks()
            publish()
            viewModelScope.launch {
                repository.refreshCategory(categoryId)
                repository.refresh(TaskQuery(categoryId = categoryId))
            }
        }

        fun onRetryLinked() {
            val categoryId = selectedCategoryId ?: return
            val query = TaskQuery(categoryId = categoryId)
            viewModelScope.launch {
                val taskResult = repository.refresh(query)
                val error = (taskResult as? AppResult.Failure)?.error
                if (error?.serverCode == OrbitErrorCodes.CATEGORY_NOT_FOUND) {
                    reconcileCategoryNotFound(categoryId)
                } else if (selectedCategoryId == categoryId) {
                    if (taskResult is AppResult.Success) {
                        detailSnapshot = detailSnapshot.copy(error = null)
                    }
                    publish()
                }
            }
        }

        fun onLoadMore() {
            val detail = _uiState.value.detail ?: return
            val categoryId = detail.categoryId
            if (!detail.hasMore || loadingMore) return
            if (!pendingKeys.add("more:$categoryId")) return
            loadingMore = true
            loadMoreError = null
            loadMoreCategoryId = categoryId
            publish()
            loadMoreJob =
                viewModelScope.launch {
                    val result = repository.loadMore(TaskQuery(categoryId = categoryId))
                    if (loadMoreCategoryId != categoryId) return@launch
                    pendingKeys.remove("more:$categoryId")
                    loadMoreJob = null
                    loadMoreCategoryId = null
                    loadingMore = false
                    loadMoreError = (result as? AppResult.Failure)?.error
                    publish()
                }
        }

        fun onBackRequested(): Boolean {
            val editor = editorState
            if (editor != null) {
                return requestCloseEditor(editor)
            }
            if (selectedCategoryId != null) {
                clearDetail()
                return true
            }
            return false
        }

        fun onCreateCategory() {
            if (!canWrite()) return
            editorState =
                CategoryEditorState(
                    isOnline = canWrite(),
                )
            publish()
        }

        fun onEditCategory() {
            if (!canWrite()) return
            val category = _uiState.value.detail?.category ?: return
            if (isProtectedCategory(category)) return
            val description = category.description.orEmpty()
            editorState =
                CategoryEditorState(
                    categoryId = category.id,
                    name = category.name,
                    description = description,
                    baselineName = category.name,
                    baselineDescription = description,
                    isOnline = canWrite(),
                )
            publish()
        }

        fun onNameChange(name: String) {
            val editor = editorState ?: return
            editorState = editor.copy(name = name, nameErrorRes = null)
            publish()
        }

        fun onDescriptionChange(description: String) {
            val editor = editorState ?: return
            editorState = editor.copy(description = description, descriptionErrorRes = null)
            publish()
        }

        fun onSave() {
            val editor = editorState ?: return
            if (!editor.isOnline || editor.isSaving) return
            val draft = CategoryDraft(name = editor.name.trim(), description = editor.description)
            if (applyValidation(editor, draft)) return
            if (editor.categoryId != null && !hasEditChanges(editor, draft)) return
            val key = "save:${editor.categoryId ?: "new"}"
            if (!pendingKeys.add(key)) return
            editorState =
                editor.copy(
                    isSaving = true,
                    saved = false,
                    nameErrorRes = null,
                    descriptionErrorRes = null,
                    bannerError = null,
                )
            publish()
            viewModelScope.launch {
                val change =
                    if (editor.categoryId == null) {
                        ParentChange.CreateCategory(draft)
                    } else {
                        ParentChange.EditCategory(editor.categoryId, draft)
                    }
                val result = repository.mutateParent(change)
                pendingKeys.remove(key)
                if (result is AppResult.Success) {
                    handleSaveSuccess(editor, draft)
                } else {
                    handleSaveFailure((result as AppResult.Failure).error)
                }
            }
        }

        fun onEditorFinished() {
            val editor = editorState ?: return
            if (!editor.saved && !editor.closed) return
            editorState = null
            publish()
        }

        fun onRequestDelete() {
            val detail = _uiState.value.detail ?: return
            if (!detail.canDelete || detail.isDeleting) return
            deleteDialogFor = detail.categoryId
            deleteError = null
            publish()
        }

        fun onDismissDeleteDialog() {
            deleteDialogFor = null
            publish()
        }

        fun onConfirmDelete() {
            val detail = _uiState.value.detail ?: return
            if (!detail.showDeleteDialog || !detail.canDelete || detail.isDeleting) return
            val categoryId = detail.categoryId
            if (!pendingKeys.add("delete:$categoryId")) return
            deleteDialogFor = null
            deletingCategoryId = categoryId
            deleteError = null
            publish()
            viewModelScope.launch {
                val result = repository.mutateParent(ParentChange.DeleteCategory(categoryId))
                pendingKeys.remove("delete:$categoryId")
                deletingCategoryId = null
                if (result is AppResult.Success) {
                    clearDetail()
                    repository.refreshParents()
                } else {
                    val error = (result as AppResult.Failure).error
                    if (error.serverCode == OrbitErrorCodes.CATEGORY_NOT_FOUND) {
                        deleteError = null
                        reconcileCategoryNotFound(categoryId)
                    } else {
                        deleteError = error
                        publish()
                    }
                }
            }
        }

        fun onDismissDiscard() {
            val editor = editorState ?: return
            editorState = editor.copy(showDiscardDialog = false)
            publish()
        }

        fun onConfirmDiscard() {
            val editor = editorState ?: return
            editorState =
                editor.copy(
                    name = editor.baselineName,
                    description = editor.baselineDescription,
                    closed = true,
                    showDiscardDialog = false,
                )
            publish()
        }

        private fun requestCloseEditor(editor: CategoryEditorState): Boolean {
            if (editor.saved || editor.closed) {
                editorState = editor.copy(closed = true)
                publish()
                return true
            }
            if (editor.isDirty) {
                editorState = editor.copy(showDiscardDialog = true)
                publish()
                return true
            }
            editorState = editor.copy(closed = true, showDiscardDialog = false)
            publish()
            return true
        }

        private fun applyValidation(
            editor: CategoryEditorState,
            draft: CategoryDraft,
        ): Boolean {
            val errors = validateCategoryDraft(draft)
            val nameError =
                when {
                    CategoryValidationError.NameBlank in errors -> R.string.category_name_required
                    CategoryValidationError.NameTooLong in errors -> R.string.category_name_too_long
                    isDuplicateName(draft.name, editor.categoryId) -> R.string.category_name_exists
                    else -> null
                }
            val descriptionError =
                if (CategoryValidationError.DescriptionTooLong in errors) {
                    R.string.category_description_too_long
                } else {
                    null
                }
            if (nameError == null && descriptionError == null) return false
            editorState =
                editor.copy(
                    nameErrorRes = nameError,
                    descriptionErrorRes = descriptionError,
                    saved = false,
                )
            publish()
            return true
        }

        private fun isDuplicateName(
            name: String,
            excludeId: String?,
        ): Boolean =
            name.isNotEmpty() &&
                _uiState.value.categories.any { category ->
                    category.id != excludeId && category.name.equals(name, ignoreCase = true)
                }

        private fun hasEditChanges(
            editor: CategoryEditorState,
            draft: CategoryDraft,
        ): Boolean = draft.name != editor.baselineName || draft.description != editor.baselineDescription

        private fun handleSaveSuccess(
            editor: CategoryEditorState,
            draft: CategoryDraft,
        ) {
            val current = editorState ?: return
            if (current.categoryId != editor.categoryId) return
            editorState =
                current.copy(
                    isSaving = false,
                    saved = true,
                    name = draft.name,
                    description = draft.description,
                    baselineName = draft.name,
                    baselineDescription = draft.description,
                    nameErrorRes = null,
                    descriptionErrorRes = null,
                    bannerError = null,
                )
            publish()
            viewModelScope.launch {
                repository.refreshParents()
                selectedCategoryId?.let { id -> repository.refresh(TaskQuery(categoryId = id)) }
            }
        }

        private fun handleSaveFailure(error: OrbitError) {
            val editor = editorState ?: return
            if (error.serverCode == OrbitErrorCodes.CATEGORY_NAME_EXISTED) {
                editorState =
                    editor.copy(
                        isSaving = false,
                        saved = false,
                        nameErrorRes = R.string.category_name_exists,
                        bannerError = null,
                    )
            } else {
                editorState =
                    editor.copy(
                        isSaving = false,
                        saved = false,
                        bannerError = error,
                    )
            }
            publish()
        }

        private fun restoreState() {
            if (restored) return
            restored = true
            selectedCategoryId = savedStateHandle[KEY_SELECTED]
            if (savedStateHandle.get<Boolean>(KEY_EDITOR_OPEN) == true) {
                val name = savedStateHandle.get<String>(KEY_EDITOR_NAME).orEmpty()
                val description = savedStateHandle.get<String>(KEY_EDITOR_DESCRIPTION).orEmpty()
                editorState =
                    CategoryEditorState(
                        categoryId = savedStateHandle[KEY_EDITOR_ID],
                        name = name,
                        description = description,
                        baselineName = savedStateHandle.get<String>(KEY_EDITOR_BASELINE_NAME) ?: name,
                        baselineDescription =
                            savedStateHandle.get<String>(KEY_EDITOR_BASELINE_DESCRIPTION) ?: description,
                    )
            }
        }

        private fun collectOnline() {
            viewModelScope.launch {
                repository.online.collect { isOnline ->
                    val wasOffline = !online
                    online = isOnline
                    publish()
                    if (wasOffline && isOnline) {
                        refreshAll()
                    }
                }
            }
        }

        private fun collectCategories() {
            viewModelScope.launch {
                repository.observeCategories().collect { snapshot ->
                    categoriesSnapshot = snapshot
                    publish()
                }
            }
        }

        private fun observeSelectedTasks() {
            detailJob?.cancel()
            detailJob = null
            val categoryId = selectedCategoryId
            if (categoryId == null) {
                detailSnapshot = Snapshot()
                publish()
                return
            }
            savedStateHandle[KEY_SELECTED] = categoryId
            detailJob =
                viewModelScope.launch {
                    repository.observeTasks(TaskQuery(categoryId = categoryId)).collect { snapshot ->
                        detailSnapshot = snapshot
                        publish()
                    }
                }
        }

        private fun cancelLoadMore() {
            loadMoreJob?.cancel()
            loadMoreJob = null
            loadMoreCategoryId?.let { categoryId -> pendingKeys.remove("more:$categoryId") }
            loadMoreCategoryId = null
            loadingMore = false
            loadMoreError = null
        }

        private fun clearDetail() {
            detailJob?.cancel()
            detailJob = null
            selectedCategoryId = null
            deleteDialogFor = null
            deletingCategoryId = null
            deleteError = null
            cancelLoadMore()
            detailSnapshot = Snapshot()
            savedStateHandle[KEY_SELECTED] = null
            publish()
        }

        private fun reconcileCategoryNotFound(categoryId: String) {
            refreshError = null
            refreshing = true
            publish()
            viewModelScope.launch {
                repository.refreshParents()
                val stillExists =
                    repository
                        .observeCategories()
                        .first()
                        .value
                        ?.any { it.id == categoryId } == true
                if (selectedCategoryId == categoryId && !stillExists) {
                    clearDetail()
                }
                refreshing = false
                publish()
            }
        }

        private fun refreshAll() {
            refreshError = null
            refreshing = true
            publish()
            viewModelScope.launch {
                val result = repository.refreshParents()
                refreshError = (result as? AppResult.Failure)?.error
                if (result is AppResult.Success) {
                    categoriesSnapshot = categoriesSnapshot.copy(error = null)
                }
                val categoryId = selectedCategoryId
                if (categoryId != null) {
                    val categoryResult = repository.refreshCategory(categoryId)
                    val taskResult = repository.refresh(TaskQuery(categoryId = categoryId))
                    if (categoryResult is AppResult.Success && taskResult is AppResult.Success) {
                        detailSnapshot = detailSnapshot.copy(error = null)
                    }
                    if ((categoryResult as? AppResult.Failure)?.error?.serverCode ==
                        OrbitErrorCodes.CATEGORY_NOT_FOUND
                    ) {
                        reconcileCategoryNotFound(categoryId)
                    }
                }
                refreshing = false
                publish()
            }
        }

        private fun publish() {
            val wasOnline = online
            val persistedEditor = editorState
            persistEditor(persistedEditor)
            val canWrite = wasOnline && !categoriesSnapshot.stale
            val editor = persistedEditor?.copy(isOnline = canWrite)
            if (editor !== persistedEditor) {
                editorState = editor
            }
            _uiState.value =
                CategoriesUiState(
                    initialLoading =
                        categoriesSnapshot.value == null &&
                            categoriesSnapshot.error == null &&
                            (categoriesSnapshot.loading || refreshing),
                    categories = categoriesSnapshot.value.orEmpty(),
                    syncedAt = categoriesSnapshot.syncedAt,
                    stale = categoriesSnapshot.stale,
                    refreshing = refreshing,
                    error = categoriesSnapshot.error ?: refreshError,
                    isOnline = wasOnline,
                    detail = buildDetail(canWrite),
                    editor = editor,
                )
        }

        private fun persistEditor(editor: CategoryEditorState?) {
            savedStateHandle[KEY_EDITOR_OPEN] = editor != null
            savedStateHandle[KEY_EDITOR_ID] = editor?.categoryId
            savedStateHandle[KEY_EDITOR_NAME] = editor?.name
            savedStateHandle[KEY_EDITOR_DESCRIPTION] = editor?.description
            savedStateHandle[KEY_EDITOR_BASELINE_NAME] = editor?.baselineName
            savedStateHandle[KEY_EDITOR_BASELINE_DESCRIPTION] = editor?.baselineDescription
        }

        private fun buildDetail(canWrite: Boolean): CategoryDetailState? {
            val categoryId = selectedCategoryId ?: return null
            val category = categoriesSnapshot.value?.firstOrNull { it.id == categoryId }
            val protected = category?.let(::isProtectedCategory) ?: false
            val writable = canWrite && category != null && !protected
            return CategoryDetailState(
                categoryId = categoryId,
                category = category,
                tasks = detailSnapshot.value.orEmpty(),
                pendingTaskIds = detailSnapshot.pendingIds,
                hasMore = detailSnapshot.hasMore,
                loadingMore = loadingMore,
                loadMoreError = loadMoreError,
                stale = categoriesSnapshot.stale || detailSnapshot.stale,
                syncedAt = detailSnapshot.syncedAt ?: categoriesSnapshot.syncedAt,
                error = detailSnapshot.error,
                isProtected = protected,
                canEdit = writable,
                canDelete = writable,
                showDeleteDialog = deleteDialogFor == categoryId && writable,
                isDeleting = deletingCategoryId == categoryId,
                deleteError = deleteError,
            )
        }

        private fun canWrite(): Boolean = online && !categoriesSnapshot.stale

        private companion object {
            const val KEY_SELECTED = "categoryId"
            const val KEY_EDITOR_OPEN = "categories.editor.open"
            const val KEY_EDITOR_ID = "categories.editor.id"
            const val KEY_EDITOR_NAME = "categories.editor.name"
            const val KEY_EDITOR_DESCRIPTION = "categories.editor.description"
            const val KEY_EDITOR_BASELINE_NAME = "categories.editor.baseline.name"
            const val KEY_EDITOR_BASELINE_DESCRIPTION = "categories.editor.baseline.description"
        }
    }
