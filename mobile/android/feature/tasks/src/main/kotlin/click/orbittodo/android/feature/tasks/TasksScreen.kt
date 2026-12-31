package click.orbittodo.android.feature.tasks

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
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Category
import androidx.compose.material.icons.outlined.Folder
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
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
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSurfaceCard
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.WorkspaceTaskRow
import click.orbittodo.android.core.ui.workspace.labelRes

private val ControlShape = RoundedCornerShape(14.dp)
private val MenuShape = RoundedCornerShape(14.dp)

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
    val createDescription = stringResource(R.string.tasks_list_create_task)

    LaunchedEffect(queryKey) {
        if (lastQueryKey != queryKey) {
            lastQueryKey = queryKey
            listState.scrollToItem(0)
        }
    }

    Box(
        modifier =
            modifier
                .fillMaxSize()
                .padding(horizontal = 16.dp, vertical = 8.dp),
    ) {
        PullToRefreshBox(
            isRefreshing = state.refreshing,
            onRefresh = onRefresh,
            modifier = Modifier.fillMaxSize(),
        ) {
            LazyColumn(
                state = listState,
                modifier =
                    Modifier
                        .fillMaxSize()
                        .testTag("tasks-results"),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 112.dp),
            ) {
                item(key = "header") {
                    TasksHeader(
                        state = state,
                        onSearchDraftChange = onSearchDraftChange,
                        onSearchSubmit = onSearchSubmit,
                        onClearFilters = onClearFilters,
                        onManageCategories = onManageCategories,
                        onManageProjects = onManageProjects,
                    )
                }

                item(key = "filters") {
                    TasksFilters(
                        selectedStatus = state.query.status,
                        selectedProject = state.query.projectId,
                        projects = state.projects,
                        onStatusSelected = onStatusSelected,
                        onProjectSelected = onProjectSelected,
                    )
                }

                val showNotice = !state.online || state.stale
                if (showNotice) {
                    item(key = "notice") {
                        WorkspaceNotice(
                            online = state.online,
                            stale = state.stale,
                            syncedAt = state.syncedAt,
                            modifier = Modifier.testTag("task-stale"),
                        )
                    }
                }

                when {
                    showInitialLoading -> {
                        item(key = "loading") {
                            TasksLoading()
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
                                TasksRefreshError(
                                    message = state.error.toLocalizedMessage(),
                                    onRetry = onRefresh,
                                )
                            }
                        }

                        if (state.tasks.isEmpty()) {
                            item(key = "empty-state") {
                                if (hasActiveFilters) {
                                    TasksNoMatches(onClearFilters = onClearFilters)
                                } else {
                                    TasksEmpty()
                                }
                            }
                        } else {
                            items(
                                items = state.tasks,
                                key = { task -> task.id },
                            ) { task ->
                                val rowModifier =
                                    if (state.selectedTaskId == task.id) {
                                        Modifier.semantics { selected = true }
                                    } else {
                                        Modifier
                                    }
                                WorkspaceTaskRow(
                                    task = task,
                                    onClick = { onTaskSelected(task.id) },
                                    modifier = rowModifier,
                                    pending = task.id in state.pendingIds,
                                )
                            }

                            if (state.loadMoreError != null) {
                                item(key = "load-more-error") {
                                    TasksLoadMoreError(
                                        message = state.loadMoreError.toLocalizedMessage(),
                                        onRetry = onLoadMore,
                                    )
                                }
                            } else if (state.hasMore) {
                                item(key = "load-more") {
                                    OrbitSecondaryButton(
                                        text =
                                            if (state.loadingMore) {
                                                stringResource(R.string.tasks_list_loading_more)
                                            } else {
                                                stringResource(R.string.tasks_list_load_more)
                                            },
                                        onClick = onLoadMore,
                                        enabled = !state.loadingMore,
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

        FloatingActionButton(
            onClick = onCreateTask,
            modifier =
                Modifier
                    .align(Alignment.BottomEnd)
                    .padding(16.dp)
                    .semantics {
                        contentDescription = createDescription
                    }
                    .testTag("task-create"),
            containerColor = MaterialTheme.colorScheme.primary,
            contentColor = MaterialTheme.colorScheme.onPrimary,
        ) {
            Icon(
                imageVector = Icons.Outlined.Add,
                contentDescription = null,
            )
        }
    }
}

@Composable
private fun TasksHeader(
    state: TasksUiState,
    onSearchDraftChange: (String) -> Unit,
    onSearchSubmit: () -> Unit,
    onClearFilters: () -> Unit,
    onManageCategories: () -> Unit,
    onManageProjects: () -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val manageDescription = stringResource(R.string.tasks_list_manage)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text(
                text = stringResource(R.string.tasks_list_title),
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.onBackground,
                modifier = Modifier.weight(1f),
            )
            if (state.query.normalized() != TaskQuery()) {
                TextButton(
                    onClick = onClearFilters,
                    modifier = Modifier.testTag("task-clear-filters"),
                ) {
                    Text(text = stringResource(R.string.tasks_list_clear_filters))
                }
            }
            Box {
                IconButton(
                    onClick = { menuOpen = true },
                    modifier =
                        Modifier
                            .semantics { contentDescription = manageDescription }
                            .testTag("task-manage"),
                ) {
                    Icon(
                        imageVector = Icons.Outlined.MoreVert,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.onSurface,
                    )
                }
                DropdownMenu(
                    expanded = menuOpen,
                    onDismissRequest = { menuOpen = false },
                    shape = MenuShape,
                ) {
                    DropdownMenuItem(
                        text = { Text(text = stringResource(R.string.tasks_list_manage_categories)) },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Outlined.Category,
                                contentDescription = null,
                            )
                        },
                        modifier = Modifier.testTag("task-manage-categories"),
                        onClick = {
                            menuOpen = false
                            onManageCategories()
                        },
                    )
                    DropdownMenuItem(
                        text = { Text(text = stringResource(R.string.tasks_list_manage_projects)) },
                        leadingIcon = {
                            Icon(
                                imageVector = Icons.Outlined.Folder,
                                contentDescription = null,
                            )
                        },
                        modifier = Modifier.testTag("task-manage-projects"),
                        onClick = {
                            menuOpen = false
                            onManageProjects()
                        },
                    )
                }
            }
        }

        OutlinedTextField(
            value = state.searchDraft,
            onValueChange = onSearchDraftChange,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("task-search"),
            placeholder = { Text(text = stringResource(R.string.tasks_list_search_placeholder)) },
            leadingIcon = {
                Icon(
                    imageVector = Icons.Outlined.Search,
                    contentDescription = null,
                )
            },
            singleLine = true,
            shape = ControlShape,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { onSearchSubmit() }),
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TasksFilters(
    selectedStatus: TaskStatus?,
    selectedProject: String?,
    projects: List<Project>,
    onStatusSelected: (TaskStatus?) -> Unit,
    onProjectSelected: (String?) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            StatusChip(
                label = stringResource(R.string.tasks_list_filter_all),
                selected = selectedStatus == null,
                tag = "task-step-status-all",
                onClick = { onStatusSelected(null) },
            )
            FilterChip(
                selected = selectedStatus == TaskStatus.Pending,
                onClick = { onStatusSelected(TaskStatus.Pending) },
                label = { Text(text = stringResource(TaskStatus.Pending.labelRes())) },
                modifier = Modifier.testTag("task-status-pending"),
            )
            FilterChip(
                selected = selectedStatus == TaskStatus.InProgress,
                onClick = { onStatusSelected(TaskStatus.InProgress) },
                label = { Text(text = stringResource(TaskStatus.InProgress.labelRes())) },
                modifier = Modifier.testTag("task-status-in-progress"),
            )
            FilterChip(
                selected = selectedStatus == TaskStatus.Completed,
                onClick = { onStatusSelected(TaskStatus.Completed) },
                label = { Text(text = stringResource(TaskStatus.Completed.labelRes())) },
                modifier = Modifier.testTag("task-status-completed"),
            )
            FilterChip(
                selected = selectedStatus == TaskStatus.GivenUp,
                onClick = { onStatusSelected(TaskStatus.GivenUp) },
                label = { Text(text = stringResource(TaskStatus.GivenUp.labelRes())) },
                modifier = Modifier.testTag("task-status-given-up"),
            )
        }
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            StatusChip(
                label = stringResource(R.string.tasks_list_filter_all),
                selected = selectedProject == null,
                tag = "task-project-all",
                onClick = { onProjectSelected(null) },
            )
            FilterChip(
                selected = selectedProject == STANDALONE_PROJECT_ID,
                onClick = { onProjectSelected(STANDALONE_PROJECT_ID) },
                label = { Text(text = stringResource(R.string.tasks_list_project_standalone)) },
                modifier = Modifier.testTag("task-project-standalone"),
            )
            projectChips(
                projects = projects,
                selectedProject = selectedProject,
                onProjectSelected = onProjectSelected,
            )
        }
    }
}

@Composable
private fun projectChips(
    projects: List<Project>,
    selectedProject: String?,
    onProjectSelected: (String?) -> Unit,
) {
    val visibleProjects =
        projects.filter { project ->
            project.id == selectedProject || project.status == ProjectStatus.Active
        }
    visibleProjects.forEach { project ->
        FilterChip(
            selected = selectedProject == project.id,
            onClick = { onProjectSelected(project.id) },
            label = {
                Text(
                    text = project.name,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            },
            modifier = Modifier.testTag("task-project-${project.id}"),
        )
    }
}

@Composable
private fun StatusChip(
    label: String,
    selected: Boolean,
    tag: String,
    onClick: () -> Unit,
) {
    FilterChip(
        selected = selected,
        onClick = onClick,
        label = { Text(text = label) },
        modifier = Modifier.testTag(tag),
    )
}

@Composable
private fun TasksLoading() {
    Box(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = 180.dp)
                .testTag("task-loading"),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            CircularProgressIndicator(
                color = MaterialTheme.colorScheme.primary,
                strokeWidth = 3.dp,
            )
            Text(
                text = stringResource(R.string.tasks_list_loading),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun TasksInitialError(
    message: String,
    onRetry: () -> Unit,
) {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("task-error"),
    ) {
        Text(
            text = stringResource(R.string.tasks_list_error_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = message,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(modifier = Modifier.height(8.dp))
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

@Composable
private fun TasksRefreshError(
    message: String,
    onRetry: () -> Unit,
) {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("task-error"),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
            OrbitSecondaryButton(
                text = stringResource(R.string.tasks_list_retry),
                onClick = onRetry,
                modifier = Modifier.testTag("task-retry"),
            )
        }
    }
}

@Composable
private fun TasksEmpty() {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("task-empty"),
    ) {
        Icon(
            imageVector = Icons.Outlined.Tune,
            contentDescription = null,
            tint = OrbitTheme.semanticColors.inProgress,
            modifier = Modifier.size(24.dp),
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = stringResource(R.string.tasks_list_empty_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = stringResource(R.string.tasks_list_empty_body),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun TasksNoMatches(onClearFilters: () -> Unit) {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("task-no-matches"),
    ) {
        Text(
            text = stringResource(R.string.tasks_list_no_matches_title),
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurface,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = stringResource(R.string.tasks_list_no_matches_body),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(modifier = Modifier.height(12.dp))
        OrbitSecondaryButton(
            text = stringResource(R.string.tasks_list_reset_filters),
            onClick = onClearFilters,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun TasksLoadMoreError(
    message: String,
    onRetry: () -> Unit,
) {
    OrbitSurfaceCard(
        modifier =
            Modifier
                .fillMaxWidth()
                .testTag("task-load-more-error"),
    ) {
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                text = message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OrbitSecondaryButton(
                text = stringResource(R.string.tasks_list_retry),
                onClick = onRetry,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .testTag("task-load-more-retry"),
            )
        }
    }
}
