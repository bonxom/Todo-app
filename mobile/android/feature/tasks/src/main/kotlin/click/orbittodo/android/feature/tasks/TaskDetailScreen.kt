package click.orbittodo.android.feature.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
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
import click.orbittodo.android.core.designsystem.component.OrbitAlertDialog
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitColorDot
import click.orbittodo.android.core.designsystem.component.OrbitDangerButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitPriorityIndicator
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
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
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.labelRes
import click.orbittodo.android.core.ui.workspace.localizedCategoryName
import click.orbittodo.android.core.ui.workspace.parseProjectColor
import click.orbittodo.android.core.ui.workspace.priorityColor
import click.orbittodo.android.core.ui.workspace.statusColor
import click.orbittodo.android.core.ui.workspace.statusIcon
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

private val MetadataIconSize = 16.dp
private val MetadataIconTopOffset = 2.dp
private val MissingIconSize = 32.dp
private val ProjectDotSize = 8.dp
private val CompactActionButtonPadding =
    PaddingValues(
        horizontal = OrbitSpacing.md,
        vertical = OrbitSpacing.sm,
    )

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
    val projectColor: String? = null,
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
                    projectColor = projectColor(task.projectId),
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

        private fun projectColor(projectId: String?): String? {
            val id = projectId ?: return null
            return projects.firstOrNull { it.id == id }?.color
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
                        projectColor = projectColor(task.projectId),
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
        containerColor = Color.Transparent,
        contentColor = OrbitTheme.v2Colors.ink,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            OrbitCompactHeader(
                title = stringResource(R.string.task_editor_detail_title),
                onBack = onBack,
                backContentDescription = stringResource(R.string.task_editor_back),
                modifier = Modifier.padding(horizontal = OrbitSpacing.xs),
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
                DetailBody(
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
    OrbitAlertDialog(
        onDismissRequest = onDismissDelete,
        title = stringResource(R.string.task_editor_delete_title),
        message = stringResource(R.string.task_editor_delete_message),
        confirmLabel = stringResource(R.string.task_editor_delete_confirm),
        onConfirm = onConfirmDelete,
        dismissLabel = stringResource(R.string.task_editor_delete_cancel),
        onDismiss = onDismissDelete,
        destructive = true,
        confirmModifier = Modifier.testTag("task-delete-confirm"),
        dismissModifier = Modifier.testTag("task-delete-cancel"),
    )
}

@Composable
private fun MissingState(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors
    Column(
        modifier =
            modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(OrbitSpacing.lg),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
            ) {
                Icon(
                    imageVector = OrbitIcons.AlertTriangle,
                    contentDescription = null,
                    tint = OrbitTheme.semanticColors.givenUp,
                    modifier = Modifier.size(MissingIconSize),
                )
                Text(
                    text = stringResource(R.string.task_editor_detail_missing),
                    style = MaterialTheme.typography.bodyLarge,
                    color = v2Colors.ink,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.testTag("task-detail-missing"),
                )
                OrbitSecondaryButton(
                    text = stringResource(R.string.task_editor_back),
                    onClick = onBack,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DetailBody(
    state: TaskDetailUiState,
    onEdit: () -> Unit,
    onAction: (TaskAction) -> Unit,
    onRequestDelete: () -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val task = state.task ?: return
    val v2Colors = OrbitTheme.v2Colors
    val resolvedCategoryValue =
        state.categoryName?.let { localizedCategoryName(it) }
            ?: task.categoryId?.let { stringResource(R.string.task_editor_detail_unknown_category) }
            ?: stringResource(R.string.task_editor_category_none)
    val resolvedProjectValue =
        state.projectName
            ?: task.projectId?.let { stringResource(R.string.task_editor_detail_unknown_project) }
            ?: stringResource(R.string.task_editor_project_none)
    val resolvedProjectDot =
        if (task.projectId != null && state.projectName != null) {
            parseProjectColor(state.projectColor) ?: v2Colors.accent
        } else {
            null
        }

    Column(
        modifier =
            modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(
                    start = OrbitSpacing.lg,
                    top = OrbitSpacing.xs,
                    end = OrbitSpacing.lg,
                    bottom = OrbitSpacing.lg,
                ),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
    ) {
        if (!state.isOnline || state.stale) {
            WorkspaceNotice(
                online = state.isOnline,
                stale = state.stale,
                syncedAt = state.syncedAt,
                modifier = Modifier.testTag("task-detail-offline"),
            )
        }
        state.error?.let { error ->
            Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm)) {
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
        OrbitGlassPanel(
            modifier = Modifier.fillMaxWidth(),
            padding = OrbitSpacing.md,
        ) {
            Text(
                text = task.title,
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                color = v2Colors.ink,
                modifier = Modifier.testTag("task-detail-title"),
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.xs))
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            ) {
                OrbitStatusPill(
                    text = stringResource(task.status.labelRes()),
                    color = task.status.statusColor(),
                    icon = task.status.statusIcon(),
                    modifier = Modifier.align(Alignment.CenterVertically),
                )
                OrbitPriorityIndicator(
                    text = stringResource(task.priority.labelRes()),
                    color = task.priority.priorityColor(),
                    modifier = Modifier.align(Alignment.CenterVertically),
                )
            }
            val description = task.description
            if (!description.isNullOrBlank()) {
                Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                Text(
                    text = description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = v2Colors.ink,
                    modifier = Modifier.testTag("task-detail-description"),
                )
            }
            Spacer(modifier = Modifier.height(OrbitSpacing.sm))
            OrbitHairlineDivider()
            Spacer(modifier = Modifier.height(OrbitSpacing.sm))
            Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs)) {
                DetailMetadataRow(
                    icon = OrbitIcons.Tag,
                    label = stringResource(R.string.task_editor_detail_category),
                    value = resolvedCategoryValue,
                    modifier = Modifier.testTag("task-detail-category"),
                )
                DetailMetadataRow(
                    icon = OrbitIcons.Folder,
                    label = stringResource(R.string.task_editor_detail_project),
                    value = resolvedProjectValue,
                    leadingDotColor = resolvedProjectDot,
                    modifier = Modifier.testTag("task-detail-project"),
                )
                DetailMetadataRow(
                    icon = OrbitIcons.Clock,
                    label = stringResource(R.string.task_editor_detail_start),
                    value = formatDateTime(task.startDate) ?: stringResource(R.string.task_editor_date_not_set),
                    modifier = Modifier.testTag("task-detail-start"),
                )
                DetailMetadataRow(
                    icon = OrbitIcons.Calendar,
                    label = stringResource(R.string.task_editor_detail_due),
                    value = formatDateTime(task.dueDate) ?: stringResource(R.string.task_editor_date_not_set),
                    modifier = Modifier.testTag("task-detail-due"),
                )
            }
            Spacer(modifier = Modifier.height(OrbitSpacing.sm))
            OrbitHairlineDivider()
            Spacer(modifier = Modifier.height(OrbitSpacing.sm))
            DetailActionHierarchy(
                task = task,
                isOnline = state.isOnline,
                isBusy = state.isBusy,
                onAction = onAction,
                onEdit = onEdit,
                onRequestDelete = onRequestDelete,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DetailMetadataRow(
    icon: ImageVector,
    label: String,
    value: String,
    modifier: Modifier = Modifier,
    leadingDotColor: Color? = null,
) {
    val v2Colors = OrbitTheme.v2Colors
    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = v2Colors.muted,
            modifier =
                Modifier
                    .padding(top = MetadataIconTopOffset)
                    .size(MetadataIconSize),
        )
        FlowRow(
            modifier = Modifier.weight(1f),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                color = v2Colors.muted,
                modifier = Modifier.align(Alignment.CenterVertically),
            )
            Row(
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.align(Alignment.CenterVertically),
            ) {
                if (leadingDotColor != null) {
                    OrbitColorDot(
                        color = leadingDotColor,
                        size = ProjectDotSize,
                    )
                }
                Text(
                    text = value,
                    style = MaterialTheme.typography.bodyMedium,
                    color = v2Colors.ink,
                )
            }
        }
    }
}

@Composable
private fun DetailActionHierarchy(
    task: Task,
    isOnline: Boolean,
    isBusy: Boolean,
    onAction: (TaskAction) -> Unit,
    onEdit: () -> Unit,
    onRequestDelete: () -> Unit,
) {
    val actions = allowedActions(task.status)
    val enabled = isOnline && !isBusy

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        when {
            TaskAction.Start in actions -> {
                OrbitPrimaryButton(
                    text = stringResource(R.string.task_editor_action_start),
                    onClick = { onAction(TaskAction.Start) },
                    enabled = enabled,
                    leadingIcon = OrbitIcons.Play,
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .testTag("task-start"),
                )
            }
            TaskAction.Finish in actions -> {
                OrbitPrimaryButton(
                    text = stringResource(R.string.task_editor_action_finish),
                    onClick = { onAction(TaskAction.Finish) },
                    enabled = enabled,
                    leadingIcon = OrbitIcons.Check,
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .testTag("task-finish"),
                )
            }
            TaskAction.Restore in actions -> {
                OrbitPrimaryButton(
                    text = stringResource(R.string.task_editor_action_restore),
                    onClick = { onAction(TaskAction.Restore) },
                    enabled = enabled,
                    leadingIcon = OrbitIcons.Refresh,
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .testTag("task-restore"),
                )
            }
        }

        if (TaskAction.GiveUp in actions) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            ) {
                OrbitSecondaryButton(
                    text = stringResource(R.string.task_editor_action_give_up),
                    onClick = { onAction(TaskAction.GiveUp) },
                    enabled = enabled,
                    leadingIcon = OrbitIcons.CircleX,
                    contentPadding = CompactActionButtonPadding,
                    modifier =
                        Modifier
                            .weight(1f)
                            .testTag("task-give-up"),
                )
                OrbitSecondaryButton(
                    text = stringResource(R.string.task_editor_edit_action),
                    onClick = onEdit,
                    enabled = enabled,
                    leadingIcon = OrbitIcons.Pencil,
                    contentPadding = CompactActionButtonPadding,
                    modifier =
                        Modifier
                            .weight(1f)
                            .testTag("task-detail-edit"),
                )
            }
        } else {
            OrbitSecondaryButton(
                text = stringResource(R.string.task_editor_edit_action),
                onClick = onEdit,
                enabled = enabled,
                leadingIcon = OrbitIcons.Pencil,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .testTag("task-detail-edit"),
            )
        }

        OrbitHairlineDivider()

        OrbitDangerButton(
            text = stringResource(R.string.task_editor_delete_action),
            onClick = onRequestDelete,
            enabled = enabled,
            leadingIcon = OrbitIcons.Trash,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("task-detail-delete"),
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
