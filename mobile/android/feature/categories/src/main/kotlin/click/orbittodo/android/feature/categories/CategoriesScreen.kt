package click.orbittodo.android.feature.categories

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitDangerButton
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitFullScreenLoading
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import java.text.DateFormat
import java.util.Date

private val CategoryCardShape = RoundedCornerShape(20.dp)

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
        AlertDialog(
            onDismissRequest = viewModel::onDismissDeleteDialog,
            modifier = Modifier.testTag("category-delete-dialog"),
            title = { Text(text = stringResource(R.string.category_delete_dialog_title)) },
            text = { Text(text = stringResource(R.string.category_delete_dialog_message)) },
            confirmButton = {
                TextButton(
                    onClick = viewModel::onConfirmDelete,
                    modifier = Modifier.testTag("category-delete-confirm"),
                ) {
                    Text(
                        text = stringResource(R.string.category_delete_confirm),
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::onDismissDeleteDialog,
                    modifier = Modifier.testTag("category-delete-cancel"),
                ) {
                    Text(text = stringResource(R.string.category_cancel))
                }
            },
        )
    }

    if (editor?.showDiscardDialog == true) {
        AlertDialog(
            onDismissRequest = viewModel::onDismissDiscard,
            modifier = Modifier.testTag("category-discard-dialog"),
            title = { Text(text = stringResource(R.string.category_discard_title)) },
            text = { Text(text = stringResource(R.string.category_discard_message)) },
            confirmButton = {
                TextButton(
                    onClick = viewModel::onConfirmDiscard,
                    modifier = Modifier.testTag("category-discard-confirm"),
                ) {
                    Text(
                        text = stringResource(R.string.category_discard_confirm),
                        color = MaterialTheme.colorScheme.error,
                    )
                }
            },
            dismissButton = {
                TextButton(
                    onClick = viewModel::onDismissDiscard,
                    modifier = Modifier.testTag("category-discard-cancel"),
                ) {
                    Text(text = stringResource(R.string.category_cancel))
                }
            },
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
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .testTag("categories-list"),
    ) {
        CategoryTopBar(
            title = stringResource(R.string.category_title),
            backDescription = stringResource(R.string.category_back),
            backTag = "category-back",
            onBack = onBack,
        )
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            CategoryNotice(state = state)
            if (state.isOnline && state.error != null && state.categories.isNotEmpty()) {
                OrbitStatusBanner(
                    message = state.error.toLocalizedMessage(),
                    tone = OrbitBannerTone.ERROR,
                )
            }
            when {
                state.initialLoading -> {
                    OrbitFullScreenLoading(message = stringResource(R.string.category_loading))
                }
                state.error != null && state.categories.isEmpty() -> {
                    CategoryErrorState(
                        message = state.error.toLocalizedMessage(),
                        onRetry = onRetry,
                    )
                }
                else -> {
                    OrbitPrimaryButton(
                        text = stringResource(R.string.category_create),
                        onClick = onCreate,
                        enabled = state.isOnline && !state.stale,
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .testTag("category-create"),
                    )
                    if (state.categories.isEmpty()) {
                        EmptyCategories()
                    } else {
                        LazyColumn(
                            modifier =
                                Modifier
                                    .fillMaxWidth()
                                    .weight(1f),
                            contentPadding = PaddingValues(bottom = 24.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            items(state.categories, key = Category::id) { category ->
                                CategoryRow(
                                    category = category,
                                    onClick = { onOpen(category.id) },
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
private fun CategoryTopBar(
    title: String,
    backDescription: String,
    backTag: String,
    onBack: () -> Unit,
    trailing: (@Composable () -> Unit)? = null,
) {
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 8.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(
            onClick = onBack,
            modifier = Modifier.testTag(backTag),
        ) {
            Icon(
                imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                contentDescription = backDescription,
                tint = MaterialTheme.colorScheme.onSurface,
            )
        }
        Text(
            text = title,
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        if (trailing != null) {
            trailing()
        }
    }
}

@Composable
private fun CategoryNotice(state: CategoriesUiState) {
    when {
        !state.isOnline -> {
            val syncedAt = state.syncedAt
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(6.dp),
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
                                formatSyncTime(syncedAt),
                            ),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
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
private fun EmptyCategories() {
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = stringResource(R.string.category_empty_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.testTag("category-empty"),
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = stringResource(R.string.category_empty_body),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun CategoryErrorState(
    message: String,
    onRetry: () -> Unit,
) {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("category-error"),
    ) {
        Text(
            text = stringResource(R.string.category_error_title),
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
            text = stringResource(R.string.category_retry),
            onClick = onRetry,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("category-retry"),
        )
    }
}

@Composable
private fun CategoryRow(
    category: Category,
    onClick: () -> Unit,
) {
    val protected = isProtectedCategory(category)
    val rowTag = if (protected) "category-default" else "category-row-${category.id}"
    Surface(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag(rowTag)
                .clickable(onClick = onClick),
        shape = CategoryCardShape,
        color = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.onSurface,
        border = BorderStroke(width = 1.dp, color = MaterialTheme.colorScheme.outlineVariant),
    ) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text =
                        if (protected) {
                            stringResource(R.string.category_default_name)
                        } else {
                            category.name
                        },
                    style = MaterialTheme.typography.titleMedium,
                    color = MaterialTheme.colorScheme.onSurface,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                if (protected) {
                    Text(
                        text = stringResource(R.string.category_default_badge),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.primary,
                    )
                }
            }
            if (!category.description.isNullOrBlank()) {
                Text(
                    text = category.description.orEmpty(),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }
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
        CategoryTopBar(
            title = stringResource(R.string.category_title),
            backDescription = stringResource(R.string.category_detail_back),
            backTag = "category-detail-back",
            onBack = onBack,
        )
        LazyColumn(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .weight(1f)
                    .testTag("category-task-list"),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (!state.isOnline || state.stale) {
                item(key = "notice") {
                    CategoryNotice(state = state)
                }
            }
            if (category == null) {
                item(key = "not-found") {
                    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                        Text(
                            text = stringResource(R.string.category_not_found),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            } else {
                item(key = "header") {
                    DetailHeaderCard(detail = detail, category = category)
                }
                if (!detail.isProtected) {
                    item(key = "actions") {
                        DetailActions(
                            detail = detail,
                            onEdit = onEdit,
                            onDelete = onDelete,
                        )
                    }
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
                item(key = "create-task") {
                    OrbitPrimaryButton(
                        text = stringResource(R.string.category_create_task),
                        onClick = { onCreateTask(category.id) },
                        enabled = state.isOnline && !state.stale,
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .testTag("category-create-task"),
                    )
                }
                item(key = "linked-title") {
                    Text(
                        text = stringResource(R.string.category_linked_tasks),
                        style = MaterialTheme.typography.titleMedium,
                        color = MaterialTheme.colorScheme.onSurface,
                    )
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

@Composable
private fun DetailHeaderCard(
    detail: CategoryDetailState,
    category: Category,
) {
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Text(
            text =
                if (detail.isProtected) {
                    stringResource(R.string.category_default_name)
                } else {
                    category.name
                },
            style = MaterialTheme.typography.titleLarge,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.testTag("category-detail-name"),
        )
        if (!category.description.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = category.description.orEmpty(),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (detail.isProtected) {
            Spacer(modifier = Modifier.height(10.dp))
            OrbitStatusBanner(
                message = stringResource(R.string.category_protected_note),
                tone = OrbitBannerTone.INFO,
                modifier = Modifier.testTag("category-protected"),
            )
        }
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
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        OrbitSecondaryButton(
            text = stringResource(R.string.category_edit),
            onClick = onEdit,
            enabled = detail.canEdit && !detail.isDeleting,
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
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Text(
                    text = stringResource(R.string.category_linked_error),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.testTag("category-linked-error"),
                )
                OrbitSecondaryButton(
                    text = stringResource(R.string.category_retry),
                    onClick = onRetryLinked,
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .testTag("category-linked-retry"),
                )
            }
        }
    }
    if (detail.tasks.isEmpty() && (!isOnline || detail.error == null)) {
        item(key = "linked-empty") {
            Text(
                text = stringResource(R.string.category_linked_empty),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.testTag("category-linked-empty"),
            )
        }
    }
    items(detail.tasks, key = { task -> task.id }) { task ->
        WorkspaceTaskRow(
            task = task,
            onClick = { onTask(task.id) },
            pending = task.id in detail.pendingTaskIds,
        )
    }
    if (detail.hasMore || detail.loadMoreError != null) {
        item(key = "load-more") {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (detail.loadMoreError != null) {
                    Text(
                        text = stringResource(R.string.category_linked_error),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.error,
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
                    modifier =
                        Modifier
                            .fillMaxWidth()
                            .testTag("category-load-more"),
                )
            }
        }
    }
}

private fun formatSyncTime(epochMillis: Long): String =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT)
        .format(Date(epochMillis))
