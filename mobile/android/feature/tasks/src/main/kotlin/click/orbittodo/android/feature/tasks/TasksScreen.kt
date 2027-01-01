package click.orbittodo.android.feature.tasks

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.drawscope.ContentDrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitEmptyState
import click.orbittodo.android.core.ui.state.OrbitListSkeleton
import click.orbittodo.android.core.ui.state.OrbitNoMatchesState
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow

private val HairlineWidth = 1.dp
private val ZeroPadding = 0.dp
private val ErrorIconSize = 32.dp
private const val HALF = 0.5f
private const val ZERO_PX = 0f

private enum class PanelSlotPosition {
    Top,
    Middle,
    Bottom,
}

@Composable
internal fun TasksScreenRoute(
    onTask: (String) -> Unit,
    onCreate: (String?) -> Unit,
    onManageCategories: () -> Unit,
    onManageProjects: () -> Unit,
    viewModel: TasksViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()

    LifecycleEventEffect(Lifecycle.Event.ON_RESUME) {
        viewModel.onResume()
    }

    TasksContent(
        state = state,
        onSearchDraftChange = viewModel::onSearchDraftChange,
        onSearchSubmit = viewModel::onSearchSubmit,
        onStatusSelected = viewModel::onStatusSelected,
        onProjectSelected = viewModel::onProjectSelected,
        onClearFilters = viewModel::onClearFilters,
        onRefresh = viewModel::onRefresh,
        onLoadMore = viewModel::onLoadMore,
        onTaskSelected = { taskId ->
            viewModel.onTaskSelected(taskId)
            onTask(taskId)
        },
        onCreateTask = {
            onCreate(state.query.projectId?.takeUnless { it == STANDALONE_PROJECT_ID })
        },
        onManageCategories = onManageCategories,
        onManageProjects = onManageProjects,
        onTaskQuickAction = viewModel::onTaskQuickAction,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TasksContent(
    state: TasksUiState,
    onSearchDraftChange: (String) -> Unit,
    onSearchSubmit: () -> Unit,
    onStatusSelected: (TaskStatus?) -> Unit,
    onProjectSelected: (String?) -> Unit,
    onClearFilters: () -> Unit,
    onRefresh: () -> Unit,
    onLoadMore: () -> Unit,
    onTaskSelected: (String) -> Unit,
    onCreateTask: () -> Unit,
    onManageCategories: () -> Unit,
    onManageProjects: () -> Unit,
    modifier: Modifier = Modifier,
    onTaskQuickAction: (String, TaskAction) -> Unit = { _, _ -> },
) {
    val listState = rememberLazyListState()
    val queryKey = state.query.normalized().toString()
    var lastQueryKey by rememberSaveable { mutableStateOf(queryKey) }
    val showInitialLoading = state.initialLoading && state.tasks.isEmpty()
    val showInitialError =
        state.tasks.isEmpty() &&
            state.error != null &&
            !state.initialLoading
    val hasActiveFilters = state.query.normalized() != TaskQuery()
    val hasListRows = !showInitialLoading && !showInitialError && state.tasks.isNotEmpty()
    val hasFooter = state.loadMoreError != null || state.hasMore
    val projectsById = remember(state.projects) { state.projects.associateBy(Project::id) }
    val categoriesById = remember(state.categories) { state.categories.associateBy(Category::id) }

    LaunchedEffect(queryKey) {
        if (lastQueryKey != queryKey) {
            lastQueryKey = queryKey
            listState.scrollToItem(0)
        }
    }

    PullToRefreshBox(
        isRefreshing = state.refreshing,
        onRefresh = onRefresh,
        modifier =
            modifier
                .fillMaxSize()
                .padding(horizontal = OrbitSpacing.lg),
    ) {
        LazyColumn(
            state = listState,
            modifier =
                Modifier
                    .fillMaxSize()
                    .testTag("tasks-results"),
            contentPadding =
                PaddingValues(
                    top = OrbitSpacing.xs,
                    bottom = OrbitSpacing.lg,
                ),
        ) {
            item(key = "header") {
                TasksCompactHeader(
                    hasActiveFilters = hasActiveFilters,
                    onClearFilters = onClearFilters,
                    onManageCategories = onManageCategories,
                    onManageProjects = onManageProjects,
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.sm))
            }

            item(key = "projects-rail") {
                TasksProjectsRail(
                    projects = state.projects,
                    selectedProject = state.query.projectId,
                    onProjectSelected = onProjectSelected,
                )
                Spacer(modifier = Modifier.height(OrbitSpacing.sm))
            }

            if (!state.online || state.stale) {
                item(key = "notice") {
                    WorkspaceNotice(
                        online = state.online,
                        stale = state.stale,
                        syncedAt = state.syncedAt,
                        modifier = Modifier.testTag("task-stale"),
                    )
                    Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                }
            }

            item(key = "toolbar") {
                if (hasListRows) {
                    GroupedTasksPanelSlot(position = PanelSlotPosition.Top) {
                        TasksToolbarSection(
                            searchDraft = state.searchDraft,
                            selectedStatus = state.query.status,
                            online = state.online,
                            onSearchDraftChange = onSearchDraftChange,
                            onSearchSubmit = onSearchSubmit,
                            onStatusSelected = onStatusSelected,
                            onCreateTask = onCreateTask,
                        )
                        OrbitHairlineDivider()
                    }
                } else {
                    OrbitGlassPanel(
                        modifier = Modifier.fillMaxWidth(),
                        padding = ZeroPadding,
                    ) {
                        TasksToolbarSection(
                            searchDraft = state.searchDraft,
                            selectedStatus = state.query.status,
                            online = state.online,
                            onSearchDraftChange = onSearchDraftChange,
                            onSearchSubmit = onSearchSubmit,
                            onStatusSelected = onStatusSelected,
                            onCreateTask = onCreateTask,
                        )
                    }
                    Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                }
            }

            when {
                showInitialLoading -> {
                    item(key = "loading") {
                        OrbitListSkeleton(modifier = Modifier.testTag("task-loading"))
                    }
                }

                showInitialError -> {
                    item(key = "error") {
                        TasksInitialError(
                            message = state.error?.toLocalizedMessage().orEmpty(),
                            onRetry = onRefresh,
                        )
                    }
                }

                else -> {
                    if (state.error != null) {
                        item(key = "refresh-error") {
                            if (hasListRows) {
                                GroupedTasksPanelSlot(position = PanelSlotPosition.Middle) {
                                    Box(modifier = Modifier.padding(OrbitSpacing.md)) {
                                        TasksRefreshError(
                                            message = state.error.toLocalizedMessage(),
                                            onRetry = onRefresh,
                                        )
                                    }
                                    OrbitHairlineDivider()
                                }
                            } else {
                                TasksRefreshError(
                                    message = state.error.toLocalizedMessage(),
                                    onRetry = onRefresh,
                                )
                                Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                            }
                        }
                    }

                    if (state.tasks.isEmpty()) {
                        item(key = "empty-state") {
                            if (hasActiveFilters) {
                                OrbitNoMatchesState(
                                    title = stringResource(R.string.tasks_list_no_matches_title),
                                    message = stringResource(R.string.tasks_list_no_matches_body),
                                    actionLabel = stringResource(R.string.tasks_list_reset_filters),
                                    onAction = onClearFilters,
                                    modifier = Modifier.testTag("task-no-matches"),
                                )
                            } else {
                                OrbitEmptyState(
                                    title = stringResource(R.string.tasks_list_empty_title),
                                    message = stringResource(R.string.tasks_list_empty_body),
                                    actionLabel = stringResource(R.string.tasks_list_new_task),
                                    onAction = onCreateTask,
                                    actionEnabled = state.online,
                                    modifier = Modifier.testTag("task-empty"),
                                )
                            }
                        }
                    } else {
                        itemsIndexed(
                            items = state.tasks,
                            key = { _, task -> task.id },
                        ) { index, task ->
                            val isLastItem = index == state.tasks.lastIndex && !hasFooter
                            val position =
                                if (isLastItem) {
                                    PanelSlotPosition.Bottom
                                } else {
                                    PanelSlotPosition.Middle
                                }
                            val project = task.projectId?.let(projectsById::get)
                            val category = task.categoryId?.let(categoriesById::get)
                            val rowModifier =
                                if (state.selectedTaskId == task.id) {
                                    Modifier.semantics { selected = true }
                                } else {
                                    Modifier
                                }
                            GroupedTasksPanelSlot(position = position) {
                                WorkspaceTaskRow(
                                    task = task,
                                    onClick = { onTaskSelected(task.id) },
                                    modifier = rowModifier,
                                    pending = task.id in state.pendingIds,
                                    projectName = project?.name,
                                    projectColor = project?.color,
                                    categoryName = category?.name,
                                    online = state.online,
                                    onPrimaryAction = { action -> onTaskQuickAction(task.id, action) },
                                )
                                if (!isLastItem) {
                                    OrbitHairlineDivider()
                                }
                            }
                        }

                        if (state.loadMoreError != null) {
                            item(key = "load-more-error") {
                                GroupedTasksPanelSlot(position = PanelSlotPosition.Bottom) {
                                    Box(modifier = Modifier.padding(OrbitSpacing.md)) {
                                        TasksLoadMoreError(
                                            message = state.loadMoreError.toLocalizedMessage(),
                                            onRetry = onLoadMore,
                                        )
                                    }
                                }
                            }
                        } else if (state.hasMore) {
                            item(key = "load-more") {
                                GroupedTasksPanelSlot(position = PanelSlotPosition.Bottom) {
                                    Box(
                                        modifier =
                                            Modifier
                                                .fillMaxWidth()
                                                .padding(OrbitSpacing.md),
                                    ) {
                                        OrbitSecondaryButton(
                                            text =
                                                if (state.loadingMore) {
                                                    stringResource(R.string.tasks_list_loading_more)
                                                } else {
                                                    stringResource(R.string.tasks_list_load_more)
                                                },
                                            onClick = onLoadMore,
                                            enabled = !state.loadingMore,
                                            isLoading = state.loadingMore,
                                            modifier =
                                                Modifier
                                                    .fillMaxWidth()
                                                    .testTag("task-load-more"),
                                        )
                                    }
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
private fun GroupedTasksPanelSlot(
    position: PanelSlotPosition,
    content: @Composable ColumnScope.() -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val fillColor = if (solidSurface) v2Colors.surfaceSolid else v2Colors.glassFill
    val borderColor = if (solidSurface) v2Colors.border else v2Colors.glassBorder
    val highlightColor = v2Colors.glassBorder
    val shape =
        when (position) {
            PanelSlotPosition.Top ->
                RoundedCornerShape(
                    topStart = OrbitRadius.card,
                    topEnd = OrbitRadius.card,
                )
            PanelSlotPosition.Middle -> RectangleShape
            PanelSlotPosition.Bottom ->
                RoundedCornerShape(
                    bottomStart = OrbitRadius.card,
                    bottomEnd = OrbitRadius.card,
                )
        }

    Column(
        modifier =
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(fillColor)
                .groupedSlotBorder(
                    position = position,
                    borderColor = borderColor,
                    highlightColor = highlightColor,
                    showTopHighlight = position == PanelSlotPosition.Top && !solidSurface,
                ),
        content = content,
    )
}

private fun Modifier.groupedSlotBorder(
    position: PanelSlotPosition,
    borderColor: Color,
    highlightColor: Color,
    showTopHighlight: Boolean,
): Modifier =
    drawWithCache {
        val strokeWidthPx = HairlineWidth.toPx()
        val radiusPx = OrbitRadius.card.toPx()
        val highlightBrush =
            if (showTopHighlight) {
                Brush.horizontalGradient(
                    colors = listOf(Color.Transparent, highlightColor, Color.Transparent),
                )
            } else {
                null
            }

        onDrawWithContent {
            drawContent()
            if (size.width <= ZERO_PX || size.height <= ZERO_PX) return@onDrawWithContent
            drawGroupedSlotStroke(
                position = position,
                borderColor = borderColor,
                highlightBrush = highlightBrush,
                strokeWidthPx = strokeWidthPx,
                radiusPx = radiusPx,
            )
        }
    }

private fun ContentDrawScope.drawGroupedSlotStroke(
    position: PanelSlotPosition,
    borderColor: Color,
    highlightBrush: Brush?,
    strokeWidthPx: Float,
    radiusPx: Float,
) {
    val halfStroke = strokeWidthPx * HALF
    when (position) {
        PanelSlotPosition.Top -> {
            drawRoundRect(
                color = borderColor,
                topLeft = Offset(x = halfStroke, y = halfStroke),
                size = Size(width = size.width - strokeWidthPx, height = size.height + radiusPx),
                cornerRadius = CornerRadius(x = radiusPx, y = radiusPx),
                style = Stroke(width = strokeWidthPx),
            )
            if (highlightBrush != null) {
                drawLine(
                    brush = highlightBrush,
                    start = Offset(x = ZERO_PX, y = halfStroke),
                    end = Offset(x = size.width, y = halfStroke),
                    strokeWidth = strokeWidthPx,
                )
            }
        }

        PanelSlotPosition.Middle -> {
            drawLine(
                color = borderColor,
                start = Offset(x = halfStroke, y = ZERO_PX),
                end = Offset(x = halfStroke, y = size.height),
                strokeWidth = strokeWidthPx,
            )
            drawLine(
                color = borderColor,
                start = Offset(x = size.width - halfStroke, y = ZERO_PX),
                end = Offset(x = size.width - halfStroke, y = size.height),
                strokeWidth = strokeWidthPx,
            )
        }

        PanelSlotPosition.Bottom -> {
            drawRoundRect(
                color = borderColor,
                topLeft = Offset(x = halfStroke, y = -radiusPx),
                size = Size(width = size.width - strokeWidthPx, height = size.height + radiusPx - halfStroke),
                cornerRadius = CornerRadius(x = radiusPx, y = radiusPx),
                style = Stroke(width = strokeWidthPx),
            )
        }
    }
}

@Composable
private fun TasksInitialError(
    message: String,
    onRetry: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    OrbitGlassPanel(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("task-error"),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
        ) {
            Icon(
                imageVector = OrbitIcons.CloudOff,
                contentDescription = null,
                tint = OrbitTheme.semanticColors.danger,
                modifier = Modifier.size(ErrorIconSize),
            )
            Text(
                text = stringResource(R.string.tasks_list_error_title),
                style = MaterialTheme.typography.titleMedium,
                color = v2Colors.ink,
                textAlign = TextAlign.Center,
            )
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = v2Colors.muted,
                textAlign = TextAlign.Center,
            )
            Spacer(modifier = Modifier.height(OrbitSpacing.xs))
            OrbitPrimaryButton(
                text = stringResource(R.string.tasks_list_retry),
                onClick = onRetry,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .testTag("task-retry"),
            )
        }
    }
}

@Composable
private fun TasksRefreshError(
    message: String,
    onRetry: () -> Unit,
) {
    OrbitStatusBanner(
        message = message,
        tone = OrbitBannerTone.ERROR,
        modifier = Modifier.testTag("task-error"),
        action = {
            OrbitSecondaryButton(
                text = stringResource(R.string.tasks_list_retry),
                onClick = onRetry,
                modifier = Modifier.testTag("task-retry"),
            )
        },
    )
}

@Composable
private fun TasksLoadMoreError(
    message: String,
    onRetry: () -> Unit,
) {
    OrbitStatusBanner(
        message = message,
        tone = OrbitBannerTone.ERROR,
        modifier = Modifier.testTag("task-load-more-error"),
        action = {
            OrbitSecondaryButton(
                text = stringResource(R.string.tasks_list_retry),
                onClick = onRetry,
                modifier = Modifier.testTag("task-load-more-retry"),
            )
        },
    )
}
