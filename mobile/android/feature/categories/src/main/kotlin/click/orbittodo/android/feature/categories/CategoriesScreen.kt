package click.orbittodo.android.feature.categories

import androidx.activity.compose.BackHandler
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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitAlertDialog
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitDangerButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitEmptyState
import click.orbittodo.android.core.ui.state.OrbitInlineErrorBanner
import click.orbittodo.android.core.ui.state.OrbitListSkeleton
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import java.text.DateFormat
import java.util.Date
import java.util.Locale

private val MinTouchTarget = 48.dp
private val RowIconSize = 20.dp
private val ChevronIconSize = 18.dp
private val ErrorIconSize = 36.dp
private val NoPanelPadding = 0.dp
private const val ROW_TEXT_MAX_LINES = 2

@Composable
internal fun CategoriesScreen(
    onBack: () -> Unit,
    onTask: (String) -> Unit,
    onCreateTask: (String) -> Unit,
    modifier: Modifier = Modifier,
    viewModel: CategoriesViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    val editor = state.editor
    val detail = state.detail

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        viewModel.onResume()
    }

    LaunchedEffect(editor?.saved, editor?.closed) {
        if (editor?.saved == true || editor?.closed == true) {
            viewModel.onEditorFinished()
        }
    }

    BackHandler(enabled = true) {
        if (!viewModel.onBackRequested()) {
            onBack()
        }
    }

    Box(modifier = modifier.fillMaxSize()) {
        when {
            editor != null -> {
                CategoryEditor(
                    state = editor,
                    onNameChange = viewModel::onNameChange,
                    onDescriptionChange = viewModel::onDescriptionChange,
                    onSave = viewModel::onSave,
                    onCancel = { viewModel.onBackRequested() },
                )
            }
            detail != null -> {
                CategoryDetail(
                    state = state,
                    detail = detail,
                    onBack = { viewModel.onBackRequested() },
                    onTask = onTask,
                    onCreateTask = onCreateTask,
                    onLoadMore = viewModel::onLoadMore,
                    onRetryLinked = viewModel::onRetryLinked,
                    onEdit = viewModel::onEditCategory,
                    onDelete = viewModel::onRequestDelete,
                )
            }
            else -> {
                CategoryList(
                    state = state,
                    onBack = onBack,
                    onRetry = viewModel::onRefresh,
                    onCreate = viewModel::onCreateCategory,
                    onOpen = viewModel::onCategorySelected,
                )
            }
        }
    }

    if (detail?.showDeleteDialog == true) {
        OrbitAlertDialog(
            onDismissRequest = viewModel::onDismissDeleteDialog,
            title = stringResource(R.string.category_delete_dialog_title),
            message = stringResource(R.string.category_delete_dialog_message),
            confirmLabel = stringResource(R.string.category_delete_confirm),
            onConfirm = viewModel::onConfirmDelete,
            modifier = Modifier.testTag("category-delete-dialog"),
            dismissLabel = stringResource(R.string.category_cancel),
            onDismiss = viewModel::onDismissDeleteDialog,
            destructive = true,
            confirmEnabled = detail.canDelete && !detail.isDeleting,
            confirmLoading = detail.isDeleting,
            confirmModifier = Modifier.testTag("category-delete-confirm"),
            dismissModifier = Modifier.testTag("category-delete-cancel"),
        )
    }

    if (editor?.showDiscardDialog == true) {
        OrbitAlertDialog(
            onDismissRequest = viewModel::onDismissDiscard,
            title = stringResource(R.string.category_discard_title),
            message = stringResource(R.string.category_discard_message),
            confirmLabel = stringResource(R.string.category_discard_confirm),
            onConfirm = viewModel::onConfirmDiscard,
            modifier = Modifier.testTag("category-discard-dialog"),
            dismissLabel = stringResource(R.string.category_cancel),
            onDismiss = viewModel::onDismissDiscard,
            destructive = true,
            confirmModifier = Modifier.testTag("category-discard-confirm"),
            dismissModifier = Modifier.testTag("category-discard-cancel"),
        )
    }
}

@Composable
private fun CategoryList(
    state: CategoriesUiState,
    onBack: () -> Unit,
    onRetry: () -> Unit,
    onCreate: () -> Unit,
    onOpen: (String) -> Unit,
) {
    val canCreate = state.isOnline && !state.stale && !state.initialLoading
    val createDescription = stringResource(R.string.category_create)
    val loadingLabel = stringResource(R.string.category_loading)

    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag("categories-list"),
    ) {
        OrbitCompactHeader(
            title = stringResource(R.string.category_title),
            onBack = onBack,
            backContentDescription = stringResource(R.string.category_back),
            backModifier = Modifier.testTag("category-back"),
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.sm,
                    vertical = OrbitSpacing.xs,
                ),
            actions = {
                OrbitPrimaryButton(
                    text = stringResource(R.string.category_create_short),
                    onClick = onCreate,
                    enabled = canCreate,
                    leadingIcon = OrbitIcons.Plus,
                    contentPadding =
                        PaddingValues(
                            horizontal = OrbitSpacing.md,
                            vertical = OrbitSpacing.sm,
                        ),
                    modifier =
                        Modifier
                            .testTag("category-create")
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
                    top = OrbitSpacing.sm,
                    end = OrbitSpacing.lg,
                    bottom = OrbitSpacing.xl,
                ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            if (!state.isOnline || state.stale) {
                item(key = "notice") {
                    CategoryNotice(state = state)
                }
            }
            if (state.isOnline && state.error != null && state.categories.isNotEmpty()) {
                item(key = "inline-error") {
                    OrbitInlineErrorBanner(
                        message = state.error.toLocalizedMessage(),
                        retryLabel = stringResource(R.string.category_retry),
                        onRetry = onRetry,
                    )
                }
            }
            when {
                state.initialLoading -> {
                    item(key = "loading") {
                        OrbitListSkeleton(
                            modifier =
                                Modifier
                                    .testTag("category-loading")
                                    .semantics { stateDescription = loadingLabel },
                        )
                    }
                }
                state.error != null && state.categories.isEmpty() -> {
                    item(key = "error") {
                        CategoryErrorState(
                            message = state.error.toLocalizedMessage(),
                            onRetry = onRetry,
                        )
                    }
                }
                state.categories.isEmpty() -> {
                    item(key = "empty") {
                        OrbitEmptyState(
                            title = stringResource(R.string.category_empty_title),
                            message = stringResource(R.string.category_empty_body),
                            icon = OrbitIcons.Tag,
                            actionLabel = stringResource(R.string.category_create),
                            onAction = onCreate,
                            actionEnabled = state.isOnline && !state.stale,
                            modifier = Modifier.testTag("category-empty"),
                        )
                    }
                }
                else -> {
                    item(key = "categories-group") {
                        CategoryGroupedList(
                            categories = state.categories,
                            onOpen = onOpen,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CategoryGroupedList(
    categories: List<Category>,
    onOpen: (String) -> Unit,
) {
    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = NoPanelPadding,
    ) {
        categories.forEachIndexed { index, category ->
            CategoryRow(
                category = category,
                onClick = { onOpen(category.id) },
            )
            if (index < categories.lastIndex) {
                OrbitHairlineDivider(
                    modifier = Modifier.padding(horizontal = OrbitSpacing.lg),
                )
            }
        }
    }
}

@Composable
private fun CategoryNotice(state: CategoriesUiState) {
    val locale = LocalConfiguration.current.locales[0]
    when {
        !state.isOnline -> {
            val syncedAt = state.syncedAt
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            ) {
                OrbitStatusBanner(
                    message = stringResource(R.string.category_offline_message),
                    tone = OrbitBannerTone.WARNING,
                    modifier = Modifier.testTag("category-offline"),
                )
                if (syncedAt != null) {
                    Text(
                        text =
                            stringResource(
                                R.string.category_synced_at,
                                formatSyncTime(syncedAt, locale),
                            ),
                        style = MaterialTheme.typography.labelMedium,
                        color = OrbitTheme.v2Colors.muted,
                        modifier = Modifier.testTag("category-synced-at"),
                    )
                }
            }
        }
        state.stale -> {
            WorkspaceNotice(
                online = true,
                stale = true,
                syncedAt = state.syncedAt,
                modifier = Modifier.testTag("category-stale"),
            )
        }
    }
}

@Composable
private fun CategoryErrorState(
    message: String,
    onRetry: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    OrbitGlassPanel(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("category-error"),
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
                text = stringResource(R.string.category_error_title),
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
                text = stringResource(R.string.category_retry),
                onClick = onRetry,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .testTag("category-retry"),
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CategoryRow(
    category: Category,
    onClick: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val protected = isProtectedCategory(category)
    val rowTag = if (protected) "category-default" else "category-row-${category.id}"
    val displayName =
        if (protected) {
            stringResource(R.string.category_default_name)
        } else {
            category.name
        }
    val description = category.description?.trim().orEmpty()

    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag(rowTag)
                .clickable(
                    role = Role.Button,
                    onClick = onClick,
                )
                .heightIn(min = MinTouchTarget)
                .padding(
                    horizontal = OrbitSpacing.lg,
                    vertical = OrbitSpacing.md,
                ),
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(
            imageVector = OrbitIcons.Tag,
            contentDescription = null,
            tint = if (protected) v2Colors.accent else v2Colors.muted,
            modifier = Modifier.size(RowIconSize),
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            FlowRow(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            ) {
                Text(
                    text = displayName,
                    style = MaterialTheme.typography.titleMedium,
                    color = v2Colors.ink,
                    maxLines = ROW_TEXT_MAX_LINES,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.align(Alignment.CenterVertically),
                )
                if (protected) {
                    OrbitStatusPill(
                        text = stringResource(R.string.category_default_badge),
                        color = v2Colors.accent,
                        icon = OrbitIcons.Shield,
                        modifier =
                            Modifier
                                .align(Alignment.CenterVertically)
                                .testTag("category-protected"),
                    )
                }
            }
            if (description.isNotEmpty()) {
                Text(
                    text = description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = v2Colors.muted,
                    maxLines = ROW_TEXT_MAX_LINES,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
        Icon(
            imageVector = OrbitIcons.ChevronRight,
            contentDescription = null,
            tint = v2Colors.muted,
            modifier = Modifier.size(ChevronIconSize),
        )
    }
}

@Composable
private fun CategoryDetail(
    state: CategoriesUiState,
    detail: CategoryDetailState,
    onBack: () -> Unit,
    onTask: (String) -> Unit,
    onCreateTask: (String) -> Unit,
    onLoadMore: () -> Unit,
    onRetryLinked: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    val category = detail.category
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag("category-detail"),
    ) {
        OrbitCompactHeader(
            title = stringResource(R.string.category_title),
            onBack = onBack,
            backContentDescription = stringResource(R.string.category_detail_back),
            backModifier = Modifier.testTag("category-detail-back"),
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.sm,
                    vertical = OrbitSpacing.xs,
                ),
        )
        LazyColumn(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .testTag("category-task-list"),
            contentPadding =
                PaddingValues(
                    start = OrbitSpacing.lg,
                    top = OrbitSpacing.sm,
                    end = OrbitSpacing.lg,
                    bottom = OrbitSpacing.xl,
                ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
        ) {
            if (!state.isOnline || state.stale) {
                item(key = "notice") {
                    CategoryNotice(state = state)
                }
            }
            if (category == null) {
                item(key = "not-found") {
                    OrbitGlassPanel(modifier = Modifier.fillMaxWidth()) {
                        Text(
                            text = stringResource(R.string.category_not_found),
                            style = MaterialTheme.typography.bodyMedium,
                            color = OrbitTheme.v2Colors.muted,
                        )
                    }
                }
            } else {
                item(key = "header") {
                    DetailHeaderCard(
                        detail = detail,
                        category = category,
                        canCreateTask = state.isOnline && !state.stale,
                        onCreateTask = { onCreateTask(category.id) },
                        onEdit = onEdit,
                        onDelete = onDelete,
                    )
                }
                if (detail.deleteError != null) {
                    item(key = "delete-error") {
                        OrbitStatusBanner(
                            message = detail.deleteError.toLocalizedMessage(),
                            tone = OrbitBannerTone.ERROR,
                            modifier = Modifier.testTag("category-delete-error"),
                        )
                    }
                }
                detailTaskList(
                    detail = detail,
                    isOnline = state.isOnline,
                    onTask = onTask,
                    onLoadMore = onLoadMore,
                    onRetryLinked = onRetryLinked,
                )
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DetailHeaderCard(
    detail: CategoryDetailState,
    category: Category,
    canCreateTask: Boolean,
    onCreateTask: () -> Unit,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val displayName =
        if (detail.isProtected) {
            stringResource(R.string.category_default_name)
        } else {
            category.name
        }
    val description = category.description?.trim().orEmpty()

    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = OrbitSpacing.md,
    ) {
        FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            Icon(
                imageVector = OrbitIcons.Tag,
                contentDescription = null,
                tint = v2Colors.accent,
                modifier =
                    Modifier
                        .align(Alignment.CenterVertically)
                        .size(RowIconSize),
            )
            Text(
                text = displayName,
                style = MaterialTheme.typography.titleLarge,
                color = v2Colors.ink,
                modifier =
                    Modifier
                        .align(Alignment.CenterVertically)
                        .testTag("category-detail-name"),
            )
            if (detail.isProtected) {
                OrbitStatusPill(
                    text = stringResource(R.string.category_default_badge),
                    color = v2Colors.accent,
                    icon = OrbitIcons.Shield,
                    modifier = Modifier.align(Alignment.CenterVertically),
                )
            }
        }
        if (description.isNotEmpty()) {
            Spacer(modifier = Modifier.height(OrbitSpacing.xs))
            Text(
                text = description,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
            )
        }
        if (detail.isProtected) {
            Spacer(modifier = Modifier.height(OrbitSpacing.sm))
            OrbitStatusBanner(
                message = stringResource(R.string.category_protected_note),
                tone = OrbitBannerTone.INFO,
                modifier = Modifier.testTag("category-protected"),
            )
        }
        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        OrbitHairlineDivider()
        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        if (!detail.isProtected) {
            DetailActions(
                detail = detail,
                onEdit = onEdit,
                onDelete = onDelete,
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        }
        OrbitPrimaryButton(
            text = stringResource(R.string.category_create_task),
            onClick = onCreateTask,
            enabled = canCreateTask,
            leadingIcon = OrbitIcons.Plus,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("category-create-task"),
        )
    }
}

@Composable
private fun DetailActions(
    detail: CategoryDetailState,
    onEdit: () -> Unit,
    onDelete: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        OrbitSecondaryButton(
            text = stringResource(R.string.category_edit),
            onClick = onEdit,
            enabled = detail.canEdit && !detail.isDeleting,
            leadingIcon = OrbitIcons.Pencil,
            modifier =
                Modifier
                    .weight(1f)
                    .testTag("category-edit"),
        )
        OrbitDangerButton(
            text = stringResource(R.string.category_delete),
            onClick = onDelete,
            enabled = detail.canDelete && !detail.isDeleting,
            isLoading = detail.isDeleting,
            leadingIcon = OrbitIcons.Trash,
            modifier =
                Modifier
                    .weight(1f)
                    .testTag("category-delete"),
        )
    }
}

private fun LazyListScope.detailTaskList(
    detail: CategoryDetailState,
    isOnline: Boolean,
    onTask: (String) -> Unit,
    onLoadMore: () -> Unit,
    onRetryLinked: () -> Unit,
) {
    if (isOnline && detail.error != null) {
        item(key = "linked-error") {
            LinkedTasksErrorBanner(onRetryLinked = onRetryLinked)
        }
    }
    if (detail.tasks.isEmpty() && (!isOnline || detail.error == null)) {
        item(key = "linked-empty") {
            OrbitEmptyState(
                title = stringResource(R.string.category_linked_tasks),
                message = stringResource(R.string.category_linked_empty),
                icon = OrbitIcons.Tasks,
                modifier = Modifier.testTag("category-linked-empty"),
            )
        }
    } else if (detail.tasks.isNotEmpty()) {
        item(key = "linked-tasks-panel") {
            LinkedTasksPanel(
                detail = detail,
                isOnline = isOnline,
                onTask = onTask,
            )
        }
    }
    if (detail.hasMore || detail.loadMoreError != null) {
        item(key = "load-more") {
            LinkedTasksLoadMore(
                detail = detail,
                onLoadMore = onLoadMore,
            )
        }
    }
}

@Composable
private fun LinkedTasksErrorBanner(onRetryLinked: () -> Unit) {
    OrbitStatusBanner(
        message = stringResource(R.string.category_linked_error),
        tone = OrbitBannerTone.ERROR,
        modifier = Modifier.testTag("category-linked-error"),
        action = {
            OrbitSecondaryButton(
                text = stringResource(R.string.category_retry),
                onClick = onRetryLinked,
                modifier = Modifier.testTag("category-linked-retry"),
            )
        },
    )
}

@Composable
private fun LinkedTasksPanel(
    detail: CategoryDetailState,
    isOnline: Boolean,
    onTask: (String) -> Unit,
) {
    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = NoPanelPadding,
    ) {
        Text(
            text = stringResource(R.string.category_linked_tasks),
            style = MaterialTheme.typography.titleMedium,
            color = OrbitTheme.v2Colors.ink,
            modifier =
                Modifier
                    .padding(
                        horizontal = OrbitSpacing.lg,
                        vertical = OrbitSpacing.sm,
                    )
                    .semantics { heading() },
        )
        OrbitHairlineDivider()
        detail.tasks.forEachIndexed { index, task ->
            WorkspaceTaskRow(
                task = task,
                onClick = { onTask(task.id) },
                pending = task.id in detail.pendingTaskIds,
                online = isOnline,
            )
            if (index < detail.tasks.lastIndex) {
                OrbitHairlineDivider(
                    modifier = Modifier.padding(horizontal = OrbitSpacing.lg),
                )
            }
        }
    }
}

@Composable
private fun LinkedTasksLoadMore(
    detail: CategoryDetailState,
    onLoadMore: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        if (detail.loadMoreError != null) {
            OrbitStatusBanner(
                message = stringResource(R.string.category_linked_error),
                tone = OrbitBannerTone.ERROR,
            )
        }
        OrbitSecondaryButton(
            text =
                stringResource(
                    when {
                        detail.loadingMore -> R.string.category_loading_more
                        detail.loadMoreError != null -> R.string.category_retry
                        else -> R.string.category_load_more
                    },
                ),
            onClick = onLoadMore,
            enabled = !detail.loadingMore,
            isLoading = detail.loadingMore,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("category-load-more"),
        )
    }
}

private fun formatSyncTime(
    epochMillis: Long,
    locale: Locale,
): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT, locale)
        .format(Date(epochMillis))
