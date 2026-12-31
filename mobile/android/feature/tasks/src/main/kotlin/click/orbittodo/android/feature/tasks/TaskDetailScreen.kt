package click.orbittodo.android.feature.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.repository.Snapshot
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitDangerButton
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.allowedActions
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitFullScreenError
import click.orbittodo.android.core.ui.state.OrbitFullScreenLoading
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.labelRes
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import javax.inject.Inject

internal data class TaskDetailUiState(
    val task: Task? = null,
    val categoryName: String? = null,
    val projectName: String? = null,
    val loading: Boolean = false,
    val missing: Boolean = false,
    val isOnline: Boolean = true,
    val stale: Boolean = false,
    val syncedAt: Long? = null,
    val isBusy: Boolean = false,
    val deleted: Boolean = false,
    val showDeleteDialog: Boolean = false,
    val error: OrbitError? = null,
    val conflict: Boolean = false,
)

@HiltViewModel
internal class TaskDetailViewModel
    @Inject
    constructor(
        private val repository: WorkspaceRepository,
        savedStateHandle: SavedStateHandle,
    ) : ViewModel() {
        private val taskId: String = savedStateHandle.get<String>("id").orEmpty()
        private var lastTask: Task? = null
        private var categories: List<Category> = emptyList()
        private var projects: List<Project> = emptyList()
        private var refreshingTask = false
        private var missingSeen = false
        private var refreshError: OrbitError? = null

        private val _uiState =
            MutableStateFlow(
                TaskDetailUiState(
                    loading = true,
                    isOnline = repository.online.value,
                ),
            )
        val uiState: StateFlow<TaskDetailUiState> = _uiState.asStateFlow()

        init {
            observeOnline()
            observeParents()
            observeTask()
            viewModelScope.launch { repository.refreshParents() }
            viewModelScope.launch { refreshTask() }
        }

        fun refresh() {
            viewModelScope.launch {
                repository.refreshParents()
                refreshTask()
            }
        }

        fun onAction(action: TaskAction) {
            val current = _uiState.value
            val task = current.task ?: return
            if (current.isBusy || !current.isOnline || current.missing) return
            if (action !in allowedActions(task.status)) return
            refreshError = null
            _uiState.update { it.copy(isBusy = true, error = null, conflict = false) }
            viewModelScope.launch {
                when (val result = repository.mutate(TaskChange.Transition(task.id, action))) {
                    is AppResult.Success -> Unit
                    is AppResult.Failure -> handleFailure(result.error)
                }
                _uiState.update { it.copy(isBusy = false) }
            }
        }

        fun onRequestDelete() {
            val current = _uiState.value
            if (!current.isOnline || current.task == null || current.isBusy) return
            _uiState.update { it.copy(showDeleteDialog = true) }
        }

        fun onDismissDelete() {
            _uiState.update { it.copy(showDeleteDialog = false) }
        }

        fun onConfirmDelete() {
            val current = _uiState.value
            val task = current.task ?: return
            if (!current.isOnline || current.isBusy) return
            refreshError = null
            _uiState.update { it.copy(isBusy = true, showDeleteDialog = false, error = null, conflict = false) }
            viewModelScope.launch {
                when (val result = repository.mutate(TaskChange.Delete(task.id))) {
                    is AppResult.Success -> {
                        _uiState.update {
                            it.copy(isBusy = false, deleted = true, task = null)
                        }
                    }
                    is AppResult.Failure -> {
                        handleFailure(result.error)
                        _uiState.update { it.copy(isBusy = false) }
                    }
                }
            }
        }

        private suspend fun handleFailure(error: OrbitError) {
            refreshError = null
            _uiState.update { it.copy(error = error, conflict = error.isTaskConflict()) }
            if (error.isTaskConflict()) {
                refreshTask()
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
                    categories = snapshot.value.orEmpty()
                    applyParentNames()
                }
            }
            viewModelScope.launch {
                repository.observeProjects().collect { snapshot ->
                    projects = snapshot.value.orEmpty()
                    applyParentNames()
                }
            }
        }

        private fun applyParentNames() {
            val task = lastTask ?: return
            _uiState.update {
                it.copy(
                    categoryName = categoryLabel(task.categoryId),
                    projectName = projectLabel(task.projectId),
                )
            }
        }

        private fun categoryLabel(categoryId: String?): String? {
            val id = categoryId ?: return null
            return categories.firstOrNull { it.id == id }?.name
        }

        private fun projectLabel(projectId: String?): String? {
            val id = projectId ?: return null
            return projects.firstOrNull { it.id == id }?.name
        }

        private fun observeTask() {
            if (taskId.isBlank()) {
                _uiState.update { it.copy(loading = false, missing = true) }
                return
            }
            viewModelScope.launch {
                repository.observeTask(taskId).collect { snapshot ->
                    applySnapshot(snapshot)
                }
            }
        }

        private fun applySnapshot(snapshot: Snapshot<Task>) {
            val task = snapshot.value
            if (task != null) {
                missingSeen = false
                lastTask = task
                _uiState.update { state ->
                    state.copy(
                        task = task,
                        loading = false,
                        missing = false,
                        stale = snapshot.stale,
                        syncedAt = snapshot.syncedAt,
                        categoryName = categoryLabel(task.categoryId),
                        projectName = projectLabel(task.projectId),
                    )
                }
                return
            }
            if (snapshot.error != null) {
                _uiState.update { state ->
                    state.copy(
                        loading = false,
                        stale = snapshot.stale,
                        syncedAt = snapshot.syncedAt,
                        error = if (state.error == null) snapshot.error else state.error,
                    )
                }
                return
            }
            if (missingSeen || snapshot.stale || snapshot.syncedAt != null) {
                _uiState.update {
                    it.copy(loading = false, missing = true, task = null)
                }
            } else {
                _uiState.update {
                    it.copy(loading = snapshot.loading && it.task == null, stale = snapshot.stale)
                }
            }
        }

        private suspend fun refreshTask() {
            if (taskId.isBlank() || refreshingTask) return
            refreshingTask = true
            try {
                val result = repository.refreshTask(taskId)
                if (result is AppResult.Failure) {
                    val error = result.error
                    if (error.isTaskNotFound()) {
                        missingSeen = true
                        refreshError = null
                        _uiState.update {
                            it.copy(missing = true, loading = false, task = null)
                        }
                    } else {
                        val previousRefreshError = refreshError
                        refreshError = error
                        _uiState.update { state ->
                            state.copy(
                                loading = false,
                                error =
                                    if (state.error == null || state.error == previousRefreshError) {
                                        error
                                    } else {
                                        state.error
                                    },
                            )
                        }
                    }
                } else {
                    val transient = refreshError
                    refreshError = null
                    _uiState.update { state ->
                        state.copy(
                            error = if (transient != null && state.error == transient) null else state.error,
                        )
                    }
                }
            } finally {
                refreshingTask = false
            }
        }

        private fun OrbitError.isTaskNotFound(): Boolean =
            this is OrbitError.Forbidden ||
                (this is OrbitError.Server && httpStatus == HTTP_NOT_FOUND) ||
                serverCode == OrbitErrorCodes.TASK_NOT_FOUND ||
                serverCode == OrbitErrorCodes.TASK_ACCESS_DENIED

        private companion object {
            const val HTTP_NOT_FOUND = 404
        }
    }

@Composable
internal fun TaskDetailScreen(
    onBack: () -> Unit,
    onEdit: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: TaskDetailViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val resumedOnce = remember { mutableStateOf(false) }
    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        if (resumedOnce.value) {
            viewModel.refresh()
        } else {
            resumedOnce.value = true
        }
    }
    LaunchedEffect(state.deleted) {
        if (state.deleted) onBack()
    }
    TaskDetailContent(
        state = state,
        onBack = onBack,
        onEdit = onEdit,
        onAction = viewModel::onAction,
        onRequestDelete = viewModel::onRequestDelete,
        onDismissDelete = viewModel::onDismissDelete,
        onConfirmDelete = viewModel::onConfirmDelete,
        onRefresh = viewModel::refresh,
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TaskDetailContent(
    state: TaskDetailUiState,
    onBack: () -> Unit,
    onEdit: () -> Unit,
    onAction: (TaskAction) -> Unit,
    onRequestDelete: () -> Unit,
    onDismissDelete: () -> Unit,
    onConfirmDelete: () -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (state.showDeleteDialog) {
        DeleteTaskDialog(onDismissDelete = onDismissDelete, onConfirmDelete = onConfirmDelete)
    }
    Scaffold(
        modifier = modifier,
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            TopAppBar(
                title = { Text(text = stringResource(R.string.task_editor_detail_title)) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                            contentDescription = stringResource(R.string.task_editor_back),
                        )
                    }
                },
                windowInsets = WindowInsets(0, 0, 0, 0),
                colors =
                    TopAppBarDefaults.topAppBarColors(
                        containerColor = MaterialTheme.colorScheme.background,
                    ),
            )
        },
    ) { padding ->
        when {
            state.loading && state.task == null -> {
                OrbitFullScreenLoading(
                    message = stringResource(R.string.task_editor_detail_loading),
                    modifier = Modifier.padding(padding),
                )
            }
            state.missing && state.task == null -> {
                MissingState(
                    onBack = onBack,
                    modifier = Modifier.padding(padding),
                )
            }
            state.task == null && state.error != null -> {
                OrbitFullScreenError(
                    title = stringResource(R.string.task_editor_detail_error),
                    message = state.error.toLocalizedMessage(),
                    retryLabel = stringResource(R.string.task_editor_retry),
                    onRetry = onRefresh,
                    modifier = Modifier.padding(padding),
                )
            }
            state.task != null -> {
                DetailList(
                    state = state,
                    onEdit = onEdit,
                    onAction = onAction,
                    onRequestDelete = onRequestDelete,
                    onRefresh = onRefresh,
                    modifier = Modifier.padding(padding),
                )
            }
        }
    }
}

@Composable
private fun DeleteTaskDialog(
    onDismissDelete: () -> Unit,
    onConfirmDelete: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismissDelete,
        title = { Text(text = stringResource(R.string.task_editor_delete_title)) },
        text = { Text(text = stringResource(R.string.task_editor_delete_message)) },
        confirmButton = {
            TextButton(
                onClick = onConfirmDelete,
                modifier = Modifier.testTag("task-delete-confirm"),
            ) {
                Text(
                    text = stringResource(R.string.task_editor_delete_confirm),
                    color = OrbitTheme.semanticColors.danger,
                )
            }
        },
        dismissButton = {
            TextButton(
                onClick = onDismissDelete,
                modifier = Modifier.testTag("task-delete-cancel"),
            ) {
                Text(text = stringResource(R.string.task_editor_delete_cancel))
            }
        },
    )
}

@Composable
private fun MissingState(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier =
            modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(20.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = stringResource(R.string.task_editor_detail_missing),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.testTag("task-detail-missing"),
            )
            Spacer(modifier = Modifier.height(12.dp))
            OrbitSecondaryButton(
                text = stringResource(R.string.task_editor_back),
                onClick = onBack,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun DetailList(
    state: TaskDetailUiState,
    onEdit: () -> Unit,
    onAction: (TaskAction) -> Unit,
    onRequestDelete: () -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val task = state.task ?: return
    LazyColumn(
        modifier =
            modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        if (!state.isOnline || state.stale) {
            item {
                WorkspaceNotice(
                    online = state.isOnline,
                    stale = state.stale,
                    syncedAt = state.syncedAt,
                    modifier = Modifier.testTag("task-detail-offline"),
                )
            }
        }
        state.error?.let { error ->
            item {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    OrbitStatusBanner(
                        message = error.toLocalizedMessage(),
                        tone = OrbitBannerTone.ERROR,
                        modifier = Modifier.testTag("task-detail-error"),
                    )
                    OrbitSecondaryButton(
                        text = stringResource(R.string.task_editor_retry),
                        onClick = onRefresh,
                        modifier = Modifier.testTag("task-detail-retry"),
                    )
                }
            }
        }
        item {
            OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                Text(
                    text = task.title,
                    style = MaterialTheme.typography.titleLarge,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface,
                    modifier = Modifier.testTag("task-detail-title"),
                )
                Spacer(modifier = Modifier.height(6.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = stringResource(task.status.labelRes()),
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
                    Text(
                        text = stringResource(task.priority.labelRes()),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                val description = task.description
                if (!description.isNullOrBlank()) {
                    Spacer(modifier = Modifier.height(6.dp))
                    Text(
                        text = description,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.testTag("task-detail-description"),
                    )
                }
                Spacer(modifier = Modifier.height(6.dp))
                DetailRow(
                    label = stringResource(R.string.task_editor_detail_category),
                    value =
                        state.categoryName
                            ?: task.categoryId?.let { stringResource(R.string.task_editor_detail_unknown_category) }
                            ?: stringResource(R.string.task_editor_category_none),
                    modifier = Modifier.testTag("task-detail-category"),
                )
                DetailRow(
                    label = stringResource(R.string.task_editor_detail_project),
                    value =
                        state.projectName
                            ?: task.projectId?.let { stringResource(R.string.task_editor_detail_unknown_project) }
                            ?: stringResource(R.string.task_editor_project_none),
                    modifier = Modifier.testTag("task-detail-project"),
                )
                DetailRow(
                    label = stringResource(R.string.task_editor_detail_start),
                    value = formatDateTime(task.startDate) ?: stringResource(R.string.task_editor_date_not_set),
                    modifier = Modifier.testTag("task-detail-start"),
                )
                DetailRow(
                    label = stringResource(R.string.task_editor_detail_due),
                    value = formatDateTime(task.dueDate) ?: stringResource(R.string.task_editor_date_not_set),
                    modifier = Modifier.testTag("task-detail-due"),
                )
            }
        }
        item {
            ActionCard(
                task = task,
                isOnline = state.isOnline,
                isBusy = state.isBusy,
                onAction = onAction,
                onEdit = onEdit,
                onRequestDelete = onRequestDelete,
            )
        }
        item { Spacer(modifier = Modifier.height(8.dp)) }
    }
}

@Composable
private fun DetailRow(
    label: String,
    value: String,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .padding(vertical = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
    }
}

@Composable
private fun ActionCard(
    task: Task,
    isOnline: Boolean,
    isBusy: Boolean,
    onAction: (TaskAction) -> Unit,
    onEdit: () -> Unit,
    onRequestDelete: () -> Unit,
) {
    val actions = allowedActions(task.status)
    val enabled = isOnline && !isBusy
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (TaskAction.Start in actions) {
                ActionButton(
                    text = stringResource(R.string.task_editor_action_start),
                    enabled = enabled,
                    onClick = { onAction(TaskAction.Start) },
                    tag = "task-start",
                    primary = true,
                )
            }
            if (TaskAction.Finish in actions) {
                ActionButton(
                    text = stringResource(R.string.task_editor_action_finish),
                    enabled = enabled,
                    onClick = { onAction(TaskAction.Finish) },
                    tag = "task-finish",
                    primary = true,
                )
            }
            if (TaskAction.GiveUp in actions) {
                ActionButton(
                    text = stringResource(R.string.task_editor_action_give_up),
                    enabled = enabled,
                    onClick = { onAction(TaskAction.GiveUp) },
                    tag = "task-give-up",
                    primary = false,
                )
            }
            if (TaskAction.Restore in actions) {
                ActionButton(
                    text = stringResource(R.string.task_editor_action_restore),
                    enabled = enabled,
                    onClick = { onAction(TaskAction.Restore) },
                    tag = "task-restore",
                    primary = true,
                )
            }
        }
        Spacer(modifier = Modifier.height(10.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OrbitPrimaryButton(
                text = stringResource(R.string.task_editor_edit_action),
                onClick = onEdit,
                enabled = enabled,
                modifier =
                    Modifier
                        .weight(1f)
                        .testTag("task-detail-edit"),
            )
            OrbitDangerButton(
                text = stringResource(R.string.task_editor_delete_action),
                onClick = onRequestDelete,
                enabled = enabled,
                modifier =
                    Modifier
                        .weight(1f)
                        .testTag("task-detail-delete"),
            )
        }
    }
}

@Composable
private fun androidx.compose.foundation.layout.RowScope.ActionButton(
    text: String,
    enabled: Boolean,
    onClick: () -> Unit,
    tag: String,
    primary: Boolean,
) {
    if (primary) {
        OrbitPrimaryButton(
            text = text,
            onClick = onClick,
            enabled = enabled,
            modifier =
                Modifier
                    .weight(1f)
                    .testTag(tag),
        )
    } else {
        OrbitSecondaryButton(
            text = text,
            onClick = onClick,
            enabled = enabled,
            modifier =
                Modifier
                    .weight(1f)
                    .testTag(tag),
        )
    }
}

@Composable
private fun formatDateTime(instant: Instant?): String? {
    if (instant == null) return null
    val formatter =
        DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT)
            .withZone(ZoneId.systemDefault())
    return formatter.format(instant)
}
