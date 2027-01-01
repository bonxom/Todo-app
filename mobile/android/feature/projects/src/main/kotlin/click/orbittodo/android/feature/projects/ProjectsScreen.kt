package click.orbittodo.android.feature.projects

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitAlertDialog
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitProgressBar
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitEmptyState
import click.orbittodo.android.core.ui.state.OrbitInlineErrorBanner
import click.orbittodo.android.core.ui.state.OrbitListSkeleton
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import click.orbittodo.android.core.ui.workspace.parseProjectColor
import click.orbittodo.android.core.ui.R as UiR

private const val PERCENT_DIVISOR = 100f
private const val DESCRIPTION_MAX_LINES = 3

private val ZeroPadding = 0.dp
private val ProjectDotSize = 14.dp
private val ChevronIconSize = 18.dp
private val SectionIconSize = 18.dp
private val ErrorIconSize = 36.dp
private val HairlineWidth = 1.dp

private val CompactActionPadding =
    PaddingValues(
        horizontal = OrbitSpacing.md,
        vertical = OrbitSpacing.sm,
    )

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
                    online = state.online,
                    stale = state.stale,
                    syncedAt = state.syncedAt,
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
        OrbitAlertDialog(
            onDismissRequest = viewModel::onDismissDeleteDialog,
            title = stringResource(R.string.projects_delete_dialog_title),
            message = stringResource(R.string.projects_delete_dialog_message),
            confirmLabel = stringResource(R.string.projects_delete_confirm),
            onConfirm = viewModel::onConfirmDelete,
            dismissLabel = stringResource(R.string.projects_cancel),
            onDismiss = viewModel::onDismissDeleteDialog,
            destructive = true,
            modifier = Modifier.testTag("project-delete-dialog"),
            confirmModifier = Modifier.testTag("project-delete-confirm"),
            dismissModifier = Modifier.testTag("project-delete-cancel"),
        )
    }

    if (pendingDiscardEditor) {
        OrbitAlertDialog(
            onDismissRequest = { pendingDiscardEditor = false },
            title = stringResource(R.string.projects_discard_title),
            message = stringResource(R.string.projects_discard_message),
            confirmLabel = stringResource(R.string.projects_discard_confirm),
            onConfirm = {
                pendingDiscardEditor = false
                viewModel.onEditorDismiss()
            },
            dismissLabel = stringResource(R.string.projects_cancel),
            onDismiss = { pendingDiscardEditor = false },
            destructive = true,
            modifier = Modifier.testTag("project-discard-dialog"),
            confirmModifier = Modifier.testTag("project-discard-confirm"),
            dismissModifier = Modifier.testTag("project-discard-cancel"),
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
    val canCreate = state.canWrite && state.online && !state.stale
    val createDescription = stringResource(R.string.projects_create)

    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag("project-list"),
    ) {
        OrbitCompactHeader(
            title = stringResource(R.string.projects_title),
            onBack = onBack,
            backContentDescription = stringResource(R.string.projects_back),
            backModifier = Modifier.testTag("project-back"),
            modifier =
                Modifier.padding(
                    start = OrbitSpacing.xs,
                    end = OrbitSpacing.lg,
                    top = OrbitSpacing.xs,
                    bottom = OrbitSpacing.xs,
                ),
            actions = {
                OrbitPrimaryButton(
                    text = stringResource(R.string.projects_create_compact),
                    onClick = onCreate,
                    enabled = canCreate,
                    leadingIcon = OrbitIcons.Plus,
                    contentPadding = CompactActionPadding,
                    modifier =
                        Modifier
                            .testTag("project-create")
                            .semantics { contentDescription = createDescription },
                )
            },
        )
        LazyColumn(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .weight(1f),
            contentPadding =
                PaddingValues(
                    start = OrbitSpacing.lg,
                    top = OrbitSpacing.xs,
                    end = OrbitSpacing.lg,
                    bottom = OrbitSpacing.xl,
                ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            if (!state.online || state.stale) {
                item(key = "notice") {
                    NoticeSection(state = state, onRetry = onRetry)
                }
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
            when {
                state.initialLoading -> {
                    item(key = "loading") {
                        OrbitListSkeleton(
                            modifier = Modifier.testTag("project-loading"),
                        )
                    }
                }
                state.error != null && state.projects.isEmpty() -> {
                    item(key = "error") {
                        ProjectErrorState(
                            message = state.error.toLocalizedMessage(),
                            onRetry = onRetry,
                        )
                    }
                }
                state.projects.isEmpty() -> {
                    item(key = "empty") {
                        OrbitEmptyState(
                            title = stringResource(R.string.projects_empty_title),
                            message = stringResource(R.string.projects_empty_body),
                            icon = OrbitIcons.Folder,
                            actionLabel = stringResource(R.string.projects_create),
                            onAction = onCreate,
                            actionEnabled = canCreate,
                            modifier = Modifier.testTag("project-empty"),
                        )
                    }
                }
                else -> {
                    item(key = "projects-group") {
                        OrbitGlassPanel(
                            modifier = Modifier.fillMaxWidth(),
                            padding = ZeroPadding,
                        ) {
                            state.projects.forEachIndexed { index, project ->
                                val isPending = project.id in state.pendingProjectIds
                                val rowCanEdit =
                                    canCreate &&
                                        state.pendingProjectIds.isEmpty() &&
                                        !isPending
                                ProjectRow(
                                    project = project,
                                    pending = isPending,
                                    canComplete = canComplete(project.id) && canCreate,
                                    canReopen = canReopen(project.id) && canCreate,
                                    canEdit = rowCanEdit,
                                    onOpen = { onOpen(project.id) },
                                    onEdit = { onEdit(project.id) },
                                    onDelete = { onDelete(project.id) },
                                    onComplete = { onComplete(project.id) },
                                    onReopen = { onReopen(project.id) },
                                )
                                if (index < state.projects.lastIndex) {
                                    OrbitHairlineDivider()
                                }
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
    val v2Colors = OrbitTheme.v2Colors
    OrbitGlassPanel(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("project-error")
                .semantics { liveRegion = LiveRegionMode.Polite },
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Icon(
                imageVector = OrbitIcons.CloudOff,
                contentDescription = null,
                tint = OrbitTheme.semanticColors.danger,
                modifier = Modifier.size(ErrorIconSize),
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.md))
            Text(
                text = stringResource(R.string.projects_error_title),
                style = MaterialTheme.typography.titleMedium,
                color = v2Colors.ink,
                textAlign = TextAlign.Center,
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.xs))
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
                textAlign = TextAlign.Center,
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.lg))
            OrbitPrimaryButton(
                text = stringResource(R.string.projects_retry),
                onClick = onRetry,
                leadingIcon = OrbitIcons.Refresh,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .testTag("project-retry"),
            )
        }
    }
}

@Composable
private fun NoticeSection(
    state: ProjectsUiState,
    onRetry: () -> Unit,
) {
    if (!state.online || state.stale) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        ) {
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
            if (state.stale && state.online) {
                OrbitSecondaryButton(
                    text = stringResource(R.string.projects_retry),
                    onClick = onRetry,
                    leadingIcon = OrbitIcons.Refresh,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
    }
}

@Composable
private fun ProjectRow(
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
    Column(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("project-row-${project.id}")
                .clickable(
                    role = Role.Button,
                    onClick = onOpen,
                )
                .padding(OrbitSpacing.lg),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
    ) {
        ProjectHeaderBlock(
            project = project,
            pending = pending,
            showChevron = true,
        )
        ProjectProgressSummary(
            project = project,
            showFullBreakdown = false,
        )
        ProjectRowActions(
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProjectHeaderBlock(
    project: Project,
    pending: Boolean,
    showChevron: Boolean,
) {
    val v2Colors = OrbitTheme.v2Colors
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            ProjectColorDot(color = project.color, name = project.name)
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            ) {
                Text(
                    text = project.name,
                    style = MaterialTheme.typography.titleMedium,
                    color = v2Colors.ink,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
                    verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
                ) {
                    ProjectStatusBadge(status = project.status)
                    if (pending) {
                        OrbitStatusPill(
                            text = stringResource(UiR.string.workspace_pending_sync),
                            color = v2Colors.muted,
                            icon = OrbitIcons.Clock,
                        )
                    }
                }
            }
            if (showChevron) {
                Icon(
                    imageVector = OrbitIcons.ChevronRight,
                    contentDescription = null,
                    tint = v2Colors.muted,
                    modifier = Modifier.size(ChevronIconSize),
                )
            }
        }
        if (!project.description.isNullOrBlank()) {
            Text(
                text = project.description.orEmpty(),
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
                maxLines = DESCRIPTION_MAX_LINES,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun ProjectStatusBadge(status: ProjectStatus) {
    val isActive = status == ProjectStatus.Active
    OrbitStatusPill(
        text =
            stringResource(
                if (isActive) {
                    R.string.projects_status_active
                } else {
                    R.string.projects_status_completed
                },
            ),
        color =
            if (isActive) {
                OrbitTheme.v2Colors.accent
            } else {
                OrbitTheme.semanticColors.completed
            },
        icon = if (isActive) OrbitIcons.Play else OrbitIcons.CircleCheck,
    )
}

@Composable
private fun ProjectColorDot(
    color: String?,
    name: String,
) {
    val v2Colors = OrbitTheme.v2Colors
    val parsed = parseProjectColor(color)
    val label = stringResource(R.string.projects_color_swatch, color ?: name)
    Box(
        modifier =
            Modifier
                .size(ProjectDotSize)
                .clip(CircleShape)
                .background(color = parsed ?: v2Colors.border)
                .border(width = HairlineWidth, color = v2Colors.border, shape = CircleShape)
                .semantics { contentDescription = label },
    )
}

@Composable
private fun ProjectProgressSummary(
    project: Project,
    showFullBreakdown: Boolean,
) {
    val v2Colors = OrbitTheme.v2Colors
    val summary = project.summary
    val progressFraction = summary.completionRate / PERCENT_DIVISOR
    val progressDescription =
        stringResource(
            R.string.projects_progress_description,
            project.name,
            summary.completionRate,
            summary.completedTasks,
            summary.totalTasks,
        )

    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text =
                    stringResource(
                        UiR.string.workspace_project_progress,
                        summary.completedTasks,
                        summary.totalTasks,
                    ),
                style = MaterialTheme.typography.bodySmall,
                color = v2Colors.muted,
                modifier = Modifier.weight(1f),
            )
            Text(
                text = stringResource(R.string.projects_completion_rate, summary.completionRate),
                style = MaterialTheme.typography.labelLarge,
                color = v2Colors.ink,
                modifier = Modifier.testTag("project-completion-rate"),
            )
        }
        OrbitProgressBar(
            progress = progressFraction,
            contentDescription = progressDescription,
        )
        if (showFullBreakdown) {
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
                color = v2Colors.muted,
            )
        }
    }
}

@Composable
private fun ProjectStatusActionButton(
    project: Project,
    canComplete: Boolean,
    canReopen: Boolean,
    onComplete: () -> Unit,
    onReopen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (project.status == ProjectStatus.Completed) {
        OrbitSecondaryButton(
            text = stringResource(R.string.projects_reopen),
            onClick = onReopen,
            enabled = canReopen,
            leadingIcon = OrbitIcons.Refresh,
            modifier = modifier.testTag("project-reopen"),
        )
    } else {
        OrbitPrimaryButton(
            text = stringResource(R.string.projects_complete),
            onClick = onComplete,
            enabled = canComplete,
            leadingIcon = OrbitIcons.Check,
            modifier = modifier.testTag("project-complete"),
        )
    }
}

@Composable
private fun ProjectRowActions(
    project: Project,
    canComplete: Boolean,
    canReopen: Boolean,
    canEdit: Boolean,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
    onComplete: () -> Unit,
    onReopen: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ProjectStatusActionButton(
            project = project,
            canComplete = canComplete,
            canReopen = canReopen,
            onComplete = onComplete,
            onReopen = onReopen,
            modifier = Modifier.weight(1f),
        )
        OrbitIconButton(
            icon = OrbitIcons.Pencil,
            contentDescription = stringResource(R.string.projects_edit),
            onClick = onEdit,
            enabled = canEdit,
            modifier = Modifier.testTag("project-edit"),
        )
        OrbitIconButton(
            icon = OrbitIcons.Trash,
            contentDescription = stringResource(R.string.projects_delete),
            onClick = onDelete,
            enabled = canEdit,
            tint = OrbitTheme.semanticColors.danger,
            modifier = Modifier.testTag("project-delete"),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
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
    val v2Colors = OrbitTheme.v2Colors
    val detail = state.detail
    val project = state.currentDetailProject
    val canMutate = state.canWrite && state.online && !state.stale
    val actionsEnabled =
        canMutate &&
            state.pendingProjectIds.isEmpty() &&
            project != null &&
            project.id !in state.pendingProjectIds

    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag("project-detail"),
    ) {
        OrbitCompactHeader(
            title = project?.name ?: stringResource(R.string.projects_title),
            onBack = onBack,
            backContentDescription = stringResource(R.string.projects_detail_back),
            backModifier = Modifier.testTag("project-detail-back"),
            modifier =
                Modifier.padding(
                    start = OrbitSpacing.xs,
                    end = OrbitSpacing.sm,
                    top = OrbitSpacing.xs,
                    bottom = OrbitSpacing.xs,
                ),
            actions = {
                if (project != null) {
                    OrbitIconButton(
                        icon = OrbitIcons.Pencil,
                        contentDescription = stringResource(R.string.projects_edit),
                        onClick = { onEdit(project.id) },
                        enabled = actionsEnabled,
                        modifier = Modifier.testTag("project-edit"),
                    )
                    OrbitIconButton(
                        icon = OrbitIcons.Trash,
                        contentDescription = stringResource(R.string.projects_delete),
                        onClick = { onDelete(project.id) },
                        enabled = actionsEnabled,
                        tint = OrbitTheme.semanticColors.danger,
                        modifier = Modifier.testTag("project-delete"),
                    )
                }
            },
        )
        LazyColumn(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .weight(1f),
            contentPadding =
                PaddingValues(
                    start = OrbitSpacing.lg,
                    top = OrbitSpacing.sm,
                    end = OrbitSpacing.lg,
                    bottom = OrbitSpacing.xl,
                ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            if (!state.online || state.stale) {
                item(key = "notice") {
                    NoticeSection(state = state, onRetry = onRefresh)
                }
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
                    OrbitListSkeleton(
                        modifier = Modifier.testTag("project-loading"),
                    )
                }
            } else if (project != null) {
                item(key = "summary") {
                    OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
                        Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md)) {
                            ProjectHeaderBlock(
                                project = project,
                                pending = project.id in state.pendingProjectIds,
                                showChevron = false,
                            )
                            OrbitHairlineDivider()
                            ProjectProgressSummary(
                                project = project,
                                showFullBreakdown = true,
                            )
                            OrbitHairlineDivider()
                            ProjectStatusActionButton(
                                project = project,
                                canComplete = canComplete(project.id) && canMutate,
                                canReopen = canReopen(project.id) && canMutate,
                                onComplete = { onComplete(project.id) },
                                onReopen = { onReopen(project.id) },
                                modifier = Modifier.fillMaxWidth(),
                            )
                        }
                    }
                }
                item(key = "linked-header") {
                    FlowRow(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.align(Alignment.CenterVertically),
                        ) {
                            Icon(
                                imageVector = OrbitIcons.Tasks,
                                contentDescription = null,
                                tint = v2Colors.accent,
                                modifier = Modifier.size(SectionIconSize),
                            )
                            Text(
                                text = stringResource(R.string.projects_linked_tasks),
                                style = MaterialTheme.typography.titleMedium,
                                color = v2Colors.ink,
                            )
                        }
                        if (detail.canCreateTask) {
                            OrbitPrimaryButton(
                                text = stringResource(R.string.projects_create_task),
                                onClick = { onCreateTask(project.id) },
                                enabled = canMutate,
                                leadingIcon = OrbitIcons.Plus,
                                contentPadding = CompactActionPadding,
                                modifier = Modifier.testTag("project-detail-create-task"),
                            )
                        }
                    }
                }
                if (detail.error != null && detail.tasks.isNotEmpty()) {
                    item(key = "linked-banner") {
                        OrbitInlineErrorBanner(
                            message = detail.error.toLocalizedMessage(),
                            retryLabel = stringResource(R.string.projects_retry),
                            onRetry = onRefresh,
                            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                        )
                    }
                }
                when {
                    detail.loading -> {
                        item(key = "linked-loading") {
                            OrbitListSkeleton()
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
                            OrbitEmptyState(
                                title = stringResource(R.string.projects_linked_tasks),
                                message = stringResource(R.string.projects_linked_empty),
                                icon = OrbitIcons.Tasks,
                            )
                        }
                    }
                    else -> {
                        item(key = "linked-tasks-group") {
                            OrbitGlassPanel(
                                modifier = Modifier.fillMaxWidth(),
                                padding = ZeroPadding,
                            ) {
                                detail.tasks.forEachIndexed { index, task ->
                                    WorkspaceTaskRow(
                                        task = task,
                                        onClick = { onTask(task.id) },
                                        modifier = Modifier.fillMaxWidth(),
                                        pending = task.id in state.pendingTaskIds,
                                        online = state.online,
                                    )
                                    if (index < detail.tasks.lastIndex) {
                                        OrbitHairlineDivider()
                                    }
                                }
                            }
                        }
                    }
                }
                if (detail.hasMore) {
                    item(key = "more") {
                        OrbitSecondaryButton(
                            text = stringResource(R.string.projects_load_more),
                            onClick = onLoadMore,
                            enabled = state.canWrite && state.online && !detail.loadingMore,
                            isLoading = detail.loadingMore,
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
}
