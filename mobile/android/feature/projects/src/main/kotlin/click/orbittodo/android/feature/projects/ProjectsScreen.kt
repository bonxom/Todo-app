package click.orbittodo.android.feature.projects

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitFullScreenLoading
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow

@Composable
internal fun ProjectsScreenRoute(
    onBack: () -> Unit,
    onTask: (String) -> Unit,
    onCreateTask: (String) -> Unit,
    viewModel: ProjectsViewModel = hiltViewModel(),
) {
    ProjectsScreen(
        viewModel = viewModel,
        onBack = onBack,
        onTask = onTask,
        onCreateTask = onCreateTask,
    )
}

@Composable
internal fun ProjectsScreen(
    viewModel: ProjectsViewModel,
    onBack: () -> Unit,
    onTask: (String) -> Unit,
    onCreateTask: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    var pendingDiscardEditor by remember { mutableStateOf(false) }

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        viewModel.onResume()
    }

    fun requestCloseEditor() {
        if (state.editor.hasChanges) {
            pendingDiscardEditor = true
        } else {
            viewModel.onEditorDismiss()
        }
    }

    fun requestBack() {
        when {
            state.editor.isOpen -> requestCloseEditor()
            state.detail.projectId != null -> viewModel.onBackFromDetail()
            else -> onBack()
        }
    }

    BackHandler(enabled = true) {
        requestBack()
    }

    Box(modifier = modifier.fillMaxSize()) {
        when {
            state.editor.isOpen -> {
                ProjectEditor(
                    state = state.editor,
                    canWrite = state.canWrite && state.online && !state.stale,
                    onNameChange = viewModel::onEditorNameChange,
                    onDescriptionChange = viewModel::onEditorDescriptionChange,
                    onColorChange = viewModel::onEditorColorChange,
                    onSave = viewModel::onEditorSubmit,
                    onCancel = ::requestCloseEditor,
                )
            }
            state.detail.projectId != null -> {
                ProjectDetail(
                    state = state,
                    onBack = viewModel::onBackFromDetail,
                    onTask = onTask,
                    onCreateTask = onCreateTask,
                    onRefresh = viewModel::onRetry,
                    onLoadMore = viewModel::onLoadMore,
                    onEdit = viewModel::openEditEditor,
                    onDelete = viewModel::onRequestDelete,
                    onComplete = viewModel::onComplete,
                    onReopen = viewModel::onReopen,
                    canComplete = viewModel::canComplete,
                    canReopen = viewModel::canReopen,
                )
            }
            else -> {
                ProjectList(
                    state = state,
                    onBack = onBack,
                    onRetry = viewModel::onRetry,
                    onCreate = viewModel::openCreateEditor,
                    onOpen = viewModel::onProjectSelected,
                    onEdit = viewModel::openEditEditor,
                    onDelete = viewModel::onRequestDelete,
                    onComplete = viewModel::onComplete,
                    onReopen = viewModel::onReopen,
                    canComplete = viewModel::canComplete,
                    canReopen = viewModel::canReopen,
                )
            }
        }
    }

    if (state.showDeleteDialog && state.deleteTargetId != null) {
        AlertDialog(
            onDismissRequest = viewModel::onDismissDeleteDialog,
            modifier = Modifier.testTag("project-delete-dialog"),
            title = { Text(text = stringResource(R.string.projects_delete_dialog_title)) },
            text = { Text(text = stringResource(R.string.projects_delete_dialog_message)) },
            confirmButton = {
                TextButton(
                    onClick = viewModel::onConfirmDelete,
                    modifier = Modifier.testTag("project-delete-confirm"),
                ) {
                    Text(
                        text = stringResource(R.string.projects_delete_confirm),
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = viewModel::onDismissDeleteDialog) {
                    Text(text = stringResource(R.string.projects_cancel))
                }
            },
        )
    }

    if (pendingDiscardEditor) {
        AlertDialog(
            onDismissRequest = { pendingDiscardEditor = false },
            modifier = Modifier.testTag("project-discard-dialog"),
            title = { Text(text = stringResource(R.string.projects_discard_title)) },
            text = { Text(text = stringResource(R.string.projects_discard_message)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        pendingDiscardEditor = false
                        viewModel.onEditorDismiss()
                    },
                    modifier = Modifier.testTag("project-discard-confirm"),
                ) {
                    Text(
                        text = stringResource(R.string.projects_discard_confirm),
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingDiscardEditor = false }) {
                    Text(text = stringResource(R.string.projects_cancel))
                }
            },
        )
    }
}

@Composable
private fun ProjectList(
    state: ProjectsUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onCreate: () -> Unit,
    onOpen: (String) -> Unit,
    onEdit: (String) -> Unit,
    onDelete: (String) -> Unit,
    onComplete: (String) -> Unit,
    onReopen: (String) -> Unit,
    canComplete: (String) -> Boolean,
    canReopen: (String) -> Boolean,
) {
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag("project-list"),
    ) {
        ProjectTopBar(
            title = stringResource(R.string.projects_title),
            backDescription = stringResource(R.string.projects_back),
            backTag = "project-back",
            onBack = onBack,
        )
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            NoticeRow(state)
            if (state.bannerError != null) {
                OrbitStatusBanner(
                    message = state.bannerError.toLocalizedMessage(),
                    tone = OrbitBannerTone.ERROR,
                    modifier =
                        Modifier
                            .testTag("project-banner-error")
                            .semantics { liveRegion = LiveRegionMode.Assertive },
                )
            }
            when {
                state.initialLoading -> {
                    OrbitFullScreenLoading(message = stringResource(R.string.projects_loading))
                }
                state.error != null && state.projects.isEmpty() -> {
                    ProjectErrorState(
                        message = state.error.toLocalizedMessage(),
                        onRetry = onRetry,
                    )
                }
                else -> {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        OrbitPrimaryButton(
                            text = stringResource(R.string.projects_create),
                            onClick = onCreate,
                            enabled = state.canWrite && state.online && !state.stale,
                            modifier =
                                Modifier
                                    .weight(1f)
                                    .testTag("project-create"),
                        )
                        if (state.stale) {
                            OrbitSecondaryButton(
                                text = stringResource(R.string.projects_retry),
                                onClick = onRetry,
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                    if (state.projects.isEmpty()) {
                        EmptyProjects()
                    } else {
                        LazyColumn(
                            modifier =
                                Modifier
                                    .fillMaxWidth()
                                    .weight(1f),
                            contentPadding = PaddingValues(bottom = 24.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            items(state.projects, key = Project::id) { project ->
                                ProjectCard(
                                    project = project,
                                    pending = project.id in state.pendingProjectIds,
                                    canComplete = canComplete(project.id),
                                    canReopen = canReopen(project.id),
                                    canEdit =
                                        state.canWrite &&
                                            state.online &&
                                            !state.stale &&
                                            state.pendingProjectIds.isEmpty() &&
                                            project.id !in state.pendingProjectIds,
                                    onOpen = { onOpen(project.id) },
                                    onEdit = { onEdit(project.id) },
                                    onDelete = { onDelete(project.id) },
                                    onComplete = { onComplete(project.id) },
                                    onReopen = { onReopen(project.id) },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ProjectErrorState(
    message: String,
    onRetry: () -> Unit,
) {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("project-error")
                .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Text(
            text = stringResource(R.string.projects_error_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(modifier = Modifier.height(12.dp))
        OrbitPrimaryButton(
            text = stringResource(R.string.projects_retry),
            onClick = onRetry,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("project-retry"),
        )
    }
}

@Composable
private fun NoticeRow(state: ProjectsUiState) {
    if (!state.online || state.stale) {
        WorkspaceNotice(
            online = state.online,
            stale = state.stale,
            syncedAt = state.syncedAt,
            modifier =
                if (!state.online) {
                    Modifier.testTag("project-offline")
                } else {
                    Modifier.testTag("project-stale")
                },
        )
    }
}

@Composable
private fun EmptyProjects() {
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = stringResource(R.string.projects_empty_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = stringResource(R.string.projects_empty_body),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ProjectCard(
    project: Project,
    pending: Boolean,
    canComplete: Boolean,
    canReopen: Boolean,
    canEdit: Boolean,
    onOpen: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onComplete: () -> Unit,
    onReopen: () -> Unit,
) {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("project-row-${project.id}")
                .clickable(onClick = onOpen),
    ) {
        ProjectHeader(project = project, pending = pending)
        Spacer(modifier = Modifier.height(12.dp))
        ProgressSummary(project = project)
        Spacer(modifier = Modifier.height(12.dp))
        ProjectActions(
            project = project,
            canComplete = canComplete,
            canReopen = canReopen,
            canEdit = canEdit,
            onEdit = onEdit,
            onDelete = onDelete,
            onComplete = onComplete,
            onReopen = onReopen,
        )
    }
}

@Composable
private fun ProjectHeader(
    project: Project,
    pending: Boolean,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ProjectColorDot(project.color, project.name)
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = project.name,
                style = MaterialTheme.typography.titleMedium,
                color = MaterialTheme.colorScheme.onSurface,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            Text(
                text =
                    stringResource(
                        if (project.status == ProjectStatus.Active) {
                            R.string.projects_status_active
                        } else {
                            R.string.projects_status_completed
                        },
                    ),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (pending) {
            Text(
                text = stringResource(R.string.projects_loading),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
    if (!project.description.isNullOrBlank()) {
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = project.description.orEmpty(),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun ProjectColorDot(
    color: String?,
    name: String,
) {
    val parsed = parseProjectColor(color)
    val label = stringResource(R.string.projects_color_swatch, color ?: name)
    Box(
        modifier =
            Modifier
                .size(18.dp)
                .background(color = parsed ?: MaterialTheme.colorScheme.outlineVariant, shape = CircleShape)
                .semantics { contentDescription = label },
    ) {}
}

@Composable
private fun ProgressSummary(project: Project) {
    val summary = project.summary
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            text = stringResource(R.string.projects_completion_rate, summary.completionRate),
            style = MaterialTheme.typography.headlineSmall,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.testTag("project-completion-rate"),
        )
        Text(
            text =
                stringResource(
                    R.string.projects_summary_counts,
                    summary.completedTasks,
                    summary.inProgressTasks,
                    summary.pendingTasks,
                    summary.givenUpTasks,
                    summary.totalTasks,
                ),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun ProjectStatusAction(
    project: Project,
    canComplete: Boolean,
    canReopen: Boolean,
    onComplete: () -> Unit,
    onReopen: () -> Unit,
) {
    if (project.status == ProjectStatus.Completed) {
        OutlinedButton(
            onClick = onReopen,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .testTag("project-reopen"),
            enabled = canReopen,
        ) {
            Text(text = stringResource(R.string.projects_reopen))
        }
    } else {
        OrbitPrimaryButton(
            text = stringResource(R.string.projects_complete),
            onClick = onComplete,
            enabled = canComplete,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("project-complete"),
        )
    }
}

@Composable
private fun ProjectActions(
    project: Project,
    canComplete: Boolean,
    canReopen: Boolean,
    canEdit: Boolean,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onComplete: () -> Unit,
    onReopen: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        ProjectStatusAction(
            project = project,
            canComplete = canComplete,
            canReopen = canReopen,
            onComplete = onComplete,
            onReopen = onReopen,
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            OrbitSecondaryButton(
                text = stringResource(R.string.projects_edit),
                onClick = onEdit,
                enabled = canEdit,
                modifier =
                    Modifier
                        .weight(1f)
                        .testTag("project-edit"),
            )
            OutlinedButton(
                onClick = onDelete,
                modifier =
                    Modifier
                        .weight(1f)
                        .heightIn(min = 48.dp)
                        .testTag("project-delete"),
                enabled = canEdit,
                colors =
                    ButtonDefaults.outlinedButtonColors(
                        contentColor = MaterialTheme.colorScheme.error,
                    ),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.5f)),
            ) {
                Text(text = stringResource(R.string.projects_delete))
            }
        }
    }
}

@Composable
private fun ProjectDetail(
    state: ProjectsUiState,
    onBack: () -> Unit,
    onTask: (String) -> Unit,
    onCreateTask: (String) -> Unit,
    onRefresh: () -> Unit,
    onLoadMore: () -> Unit,
    onEdit: (String) -> Unit,
    onDelete: (String) -> Unit,
    onComplete: (String) -> Unit,
    onReopen: (String) -> Unit,
    canComplete: (String) -> Boolean,
    canReopen: (String) -> Boolean,
) {
    val detail = state.detail
    val project = state.currentDetailProject
    LazyColumn(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag("project-detail"),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        item(key = "top") {
            ProjectTopBar(
                title = project?.name ?: stringResource(R.string.projects_title),
                backDescription = stringResource(R.string.projects_detail_back),
                backTag = "project-detail-back",
                onBack = onBack,
                onEdit = project?.let { p -> { onEdit(p.id) } },
                onDelete = project?.let { p -> { onDelete(p.id) } },
                actionsEnabled =
                    state.canWrite &&
                        state.online &&
                        !state.stale &&
                        state.pendingProjectIds.isEmpty() &&
                        project != null &&
                        project.id !in state.pendingProjectIds,
            )
        }
        item(key = "notice") {
            NoticeRow(state)
        }
        if (state.bannerError != null) {
            item(key = "banner") {
                OrbitStatusBanner(
                    message = state.bannerError.toLocalizedMessage(),
                    tone = OrbitBannerTone.ERROR,
                    modifier =
                        Modifier
                            .testTag("project-banner-error")
                            .semantics { liveRegion = LiveRegionMode.Assertive },
                )
            }
        }
        if (project == null && !state.initialLoading) {
            item(key = "missing") {
                ProjectErrorState(
                    message = stringResource(R.string.projects_not_found),
                    onRetry = onRefresh,
                )
            }
        } else if (state.initialLoading) {
            item(key = "loading") {
                Text(
                    text = stringResource(R.string.projects_loading),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else if (project != null) {
            item(key = "summary") {
                OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                    ProjectHeader(project = project, pending = project.id in state.pendingProjectIds)
                    Spacer(modifier = Modifier.height(10.dp))
                    ProgressSummary(project = project)
                    Spacer(modifier = Modifier.height(10.dp))
                    ProjectStatusAction(
                        project = project,
                        canComplete = canComplete(project.id),
                        canReopen = canReopen(project.id),
                        onComplete = { onComplete(project.id) },
                        onReopen = { onReopen(project.id) },
                    )
                }
            }
            item(key = "linked-header") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = stringResource(R.string.projects_linked_tasks),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                        modifier = Modifier.weight(1f),
                    )
                    if (detail.canCreateTask) {
                        OrbitPrimaryButton(
                            text = stringResource(R.string.projects_create_task),
                            onClick = { onCreateTask(project.id) },
                            enabled = state.canWrite && state.online && !state.stale,
                            modifier = Modifier.testTag("project-detail-create-task"),
                        )
                    }
                }
            }
            if (detail.error != null && detail.tasks.isNotEmpty()) {
                item(key = "linked-banner") {
                    OrbitStatusBanner(
                        message = detail.error.toLocalizedMessage(),
                        tone = OrbitBannerTone.ERROR,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                }
            }
            when {
                detail.loading -> {
                    item(key = "linked-loading") {
                        Text(
                            text = stringResource(R.string.projects_loading),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                detail.error != null && detail.tasks.isEmpty() -> {
                    item(key = "linked-error") {
                        ProjectErrorState(
                            message = detail.error.toLocalizedMessage(),
                            onRetry = onRefresh,
                        )
                    }
                }
                detail.tasks.isEmpty() -> {
                    item(key = "empty") {
                        Text(
                            text = stringResource(R.string.projects_linked_empty),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                else -> {
                    items(detail.tasks, key = Task::id) { task ->
                        WorkspaceTaskRow(
                            task = task,
                            onClick = { onTask(task.id) },
                            modifier = Modifier.fillMaxWidth(),
                            pending = task.id in state.pendingTaskIds,
                        )
                    }
                }
            }
            if (detail.hasMore) {
                item(key = "more") {
                    OrbitSecondaryButton(
                        text = stringResource(R.string.projects_load_more),
                        onClick = onLoadMore,
                        enabled = state.canWrite && state.online && !detail.loadingMore,
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .testTag("project-load-more"),
                    )
                }
            }
        }
    }
}

@Composable
private fun ProjectTopBar(
    title: String,
    backDescription: String,
    backTag: String,
    onBack: () -> Unit,
    onEdit: (() -> Unit)? = null,
    onDelete: (() -> Unit)? = null,
    actionsEnabled: Boolean = false,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = 48.dp)
                .padding(vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        IconButton(
            onClick = onBack,
            modifier = Modifier.testTag(backTag),
        ) {
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                contentDescription = backDescription,
            )
        }
        Text(
            text = title,
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (onEdit != null) {
            IconButton(
                onClick = onEdit,
                enabled = actionsEnabled,
                modifier = Modifier.testTag("project-edit"),
            ) {
                Icon(
                    imageVector = Icons.Outlined.Edit,
                    contentDescription = stringResource(R.string.projects_edit),
                )
            }
        }
        if (onDelete != null) {
            IconButton(
                onClick = onDelete,
                enabled = actionsEnabled,
                modifier = Modifier.testTag("project-delete"),
            ) {
                Icon(
                    imageVector = Icons.Outlined.Delete,
                    contentDescription = stringResource(R.string.projects_delete),
                )
            }
        }
    }
}

private fun parseProjectColor(color: String?): Color? {
    if (color == null) return null
    val trimmed = color.trim()
    if (!Regex("^#[0-9A-Fa-f]{6}$").matches(trimmed)) return null
    return Color(android.graphics.Color.parseColor(trimmed))
}
