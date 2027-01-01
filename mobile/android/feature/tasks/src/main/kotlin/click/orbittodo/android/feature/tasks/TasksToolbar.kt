package click.orbittodo.android.feature.tasks

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.LocalOrbitSolidSurface
import click.orbittodo.android.core.designsystem.component.OrbitColorDot
import click.orbittodo.android.core.designsystem.component.OrbitGhostButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitProgressBar
import click.orbittodo.android.core.designsystem.component.OrbitSearchField
import click.orbittodo.android.core.designsystem.component.OrbitSelectField
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
import click.orbittodo.android.core.ui.workspace.labelRes
import click.orbittodo.android.core.ui.workspace.parseProjectColor
import click.orbittodo.android.core.ui.workspace.statusColor
import click.orbittodo.android.core.ui.workspace.statusIcon
import java.text.DateFormat
import java.util.Date
import click.orbittodo.android.core.ui.R as UiR

private val MinTouchTarget = 48.dp
private val HairlineWidth = 1.dp
private val SelectedBorderWidth = 1.5.dp
private val SectionIconSize = 16.dp
private val MenuIconSize = 18.dp
private val ProjectDotSize = 8.dp
private val ProjectCardWidth = 208.dp
private val ProjectCardLargeWidth = 270.dp

private const val MAX_PROGRESS_PERCENT = 100
private const val MAX_PROGRESS_FLOAT = 100f
private const val STACK_CONTROLS_FONT_SCALE = 1.3f

@Composable
internal fun TasksCompactHeader(
    hasActiveFilters: Boolean,
    onClearFilters: () -> Unit,
    onManageCategories: () -> Unit,
    onManageProjects: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val locale = LocalConfiguration.current.locales[0]
    val dateSubtitle =
        remember(locale) {
            DateFormat.getDateInstance(DateFormat.MEDIUM, locale).format(Date())
        }
    val manageDescription = stringResource(R.string.tasks_list_manage)
    val v2Colors = OrbitTheme.v2Colors

    OrbitCompactHeader(
        title = stringResource(R.string.tasks_list_title),
        subtitle = dateSubtitle,
        modifier = modifier,
        actions = {
            if (hasActiveFilters) {
                OrbitGhostButton(
                    text = stringResource(R.string.tasks_list_clear_filters),
                    onClick = onClearFilters,
                    contentPadding =
                        PaddingValues(
                            horizontal = OrbitSpacing.sm,
                            vertical = OrbitSpacing.sm,
                        ),
                    modifier = Modifier.testTag("task-clear-filters"),
                )
            }
            Box {
                OrbitIconButton(
                    icon = OrbitIcons.Ellipsis,
                    contentDescription = manageDescription,
                    onClick = { menuOpen = true },
                    modifier = Modifier.testTag("task-manage"),
                )
                DropdownMenu(
                    expanded = menuOpen,
                    onDismissRequest = { menuOpen = false },
                    shape = RoundedCornerShape(OrbitRadius.control),
                    containerColor = v2Colors.surfaceSolid,
                    border = BorderStroke(width = HairlineWidth, color = v2Colors.border),
                ) {
                    DropdownMenuItem(
                        text = {
                            Text(
                                text = stringResource(R.string.tasks_list_manage_categories),
                                style = MaterialTheme.typography.bodyMedium,
                                color = v2Colors.ink,
                            )
                        },
                        leadingIcon = {
                            Icon(
                                imageVector = OrbitIcons.Tag,
                                contentDescription = null,
                                tint = v2Colors.muted,
                                modifier = Modifier.size(MenuIconSize),
                            )
                        },
                        modifier =
                            Modifier
                                .heightIn(min = MinTouchTarget)
                                .testTag("task-manage-categories"),
                        onClick = {
                            menuOpen = false
                            onManageCategories()
                        },
                    )
                    DropdownMenuItem(
                        text = {
                            Text(
                                text = stringResource(R.string.tasks_list_manage_projects),
                                style = MaterialTheme.typography.bodyMedium,
                                color = v2Colors.ink,
                            )
                        },
                        leadingIcon = {
                            Icon(
                                imageVector = OrbitIcons.Folder,
                                contentDescription = null,
                                tint = v2Colors.muted,
                                modifier = Modifier.size(MenuIconSize),
                            )
                        },
                        modifier =
                            Modifier
                                .heightIn(min = MinTouchTarget)
                                .testTag("task-manage-projects"),
                        onClick = {
                            menuOpen = false
                            onManageProjects()
                        },
                    )
                }
            }
        },
    )
}

@Composable
internal fun TasksProjectsRail(
    projects: List<Project>,
    selectedProject: String?,
    onProjectSelected: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    val v2Colors = OrbitTheme.v2Colors

    OrbitGlassPanel(
        modifier = modifier.fillMaxWidth(),
        padding = OrbitSpacing.sm,
    ) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = OrbitSpacing.xs),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            Icon(
                imageVector = OrbitIcons.Folder,
                contentDescription = null,
                tint = v2Colors.accent,
                modifier = Modifier.size(SectionIconSize),
            )
            Text(
                text = stringResource(R.string.tasks_list_projects_title),
                style = MaterialTheme.typography.labelLarge,
                color = v2Colors.ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Spacer(modifier = Modifier.height(OrbitSpacing.xs))
        LazyRow(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .selectableGroup(),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            item(key = "project-all") {
                ProjectScopeChip(
                    label = stringResource(R.string.tasks_list_all_projects),
                    selected = selectedProject == null,
                    tag = "task-project-all",
                    onClick = { onProjectSelected(null) },
                )
            }
            item(key = "project-standalone") {
                ProjectScopeChip(
                    label = stringResource(R.string.tasks_list_project_standalone),
                    selected = selectedProject == STANDALONE_PROJECT_ID,
                    tag = "task-project-standalone",
                    onClick = { onProjectSelected(STANDALONE_PROJECT_ID) },
                )
            }
            items(
                items = projects,
                key = Project::id,
            ) { project ->
                ProjectProgressCard(
                    project = project,
                    selected = selectedProject == project.id,
                    onClick = { onProjectSelected(project.id) },
                )
            }
        }
    }
}

@Composable
internal fun TasksToolbarSection(
    searchDraft: String,
    selectedStatus: TaskStatus?,
    online: Boolean,
    onSearchDraftChange: (String) -> Unit,
    onSearchSubmit: () -> Unit,
    onStatusSelected: (TaskStatus?) -> Unit,
    onCreateTask: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val stackControls = LocalDensity.current.fontScale >= STACK_CONTROLS_FONT_SCALE

    Column(
        modifier =
            modifier
                .fillMaxWidth()
                .padding(OrbitSpacing.md),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        OrbitSearchField(
            value = searchDraft,
            onValueChange = onSearchDraftChange,
            onSearch = onSearchSubmit,
            placeholder = stringResource(R.string.tasks_list_search_placeholder),
            clearContentDescription = stringResource(R.string.tasks_list_clear_search),
            onClear = {
                onSearchDraftChange("")
                onSearchSubmit()
            },
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("task-search"),
        )
        if (stackControls) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            ) {
                TasksStatusSelector(
                    selectedStatus = selectedStatus,
                    onStatusSelected = onStatusSelected,
                    modifier = Modifier.fillMaxWidth(),
                )
                TasksCreateButton(
                    online = online,
                    onCreateTask = onCreateTask,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TasksStatusSelector(
                    selectedStatus = selectedStatus,
                    onStatusSelected = onStatusSelected,
                    modifier = Modifier.weight(1f),
                )
                TasksCreateButton(
                    online = online,
                    onCreateTask = onCreateTask,
                )
            }
        }
    }
}

@Composable
private fun ProjectScopeChip(
    label: String,
    selected: Boolean,
    tag: String,
    onClick: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val shape = RoundedCornerShape(OrbitRadius.control)
    val containerColor =
        when {
            solidSurface -> v2Colors.surfaceSolid
            selected -> v2Colors.inputFill
            else -> v2Colors.shellFill
        }

    Surface(
        modifier =
            Modifier
                .heightIn(min = MinTouchTarget)
                .clip(shape)
                .testTag(tag)
                .selectable(
                    selected = selected,
                    role = Role.Tab,
                    onClick = onClick,
                ),
        shape = shape,
        color = containerColor,
        contentColor = if (selected) v2Colors.ink else v2Colors.muted,
        border =
            BorderStroke(
                width = if (selected) SelectedBorderWidth else HairlineWidth,
                color = if (selected) v2Colors.accent else v2Colors.border,
            ),
    ) {
        Box(
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.md,
                    vertical = OrbitSpacing.sm,
                ),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun ProjectProgressCard(
    project: Project,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val solidSurface = LocalOrbitSolidSurface.current
    val cardWidth =
        if (LocalDensity.current.fontScale >= STACK_CONTROLS_FONT_SCALE) {
            ProjectCardLargeWidth
        } else {
            ProjectCardWidth
        }
    val shape = RoundedCornerShape(OrbitRadius.control)
    val dotColor = parseProjectColor(project.color) ?: v2Colors.accent
    val completionRate = project.summary.completionRate.coerceIn(0, MAX_PROGRESS_PERCENT)
    val progressFraction = completionRate / MAX_PROGRESS_FLOAT
    val progressDescription =
        stringResource(
            R.string.tasks_list_project_progress_description,
            project.name,
            completionRate,
        )
    val statusLabel =
        stringResource(
            if (project.status == ProjectStatus.Completed) {
                R.string.tasks_list_project_completed
            } else {
                R.string.tasks_list_project_active
            },
        )
    val containerColor =
        when {
            solidSurface -> v2Colors.surfaceSolid
            selected -> v2Colors.inputFill
            else -> v2Colors.shellFill
        }

    Surface(
        modifier =
            Modifier
                .width(cardWidth)
                .heightIn(min = MinTouchTarget)
                .clip(shape)
                .testTag("task-project-${project.id}")
                .selectable(
                    selected = selected,
                    role = Role.Tab,
                    onClick = onClick,
                ),
        shape = shape,
        color = containerColor,
        contentColor = v2Colors.ink,
        border =
            BorderStroke(
                width = if (selected) SelectedBorderWidth else HairlineWidth,
                color = if (selected) v2Colors.accent else v2Colors.border,
            ),
    ) {
        Column(
            modifier =
                Modifier.padding(
                    horizontal = OrbitSpacing.md,
                    vertical = OrbitSpacing.sm,
                ),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
            ) {
                OrbitColorDot(
                    color = dotColor,
                    size = ProjectDotSize,
                )
                Text(
                    text = project.name,
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    color = v2Colors.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    text = statusLabel,
                    style = MaterialTheme.typography.labelSmall,
                    color =
                        if (project.status == ProjectStatus.Completed) {
                            v2Colors.muted
                        } else {
                            v2Colors.accent
                        },
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Text(
                text =
                    stringResource(
                        UiR.string.workspace_project_progress,
                        project.summary.completedTasks,
                        project.summary.totalTasks,
                    ),
                style = MaterialTheme.typography.labelSmall,
                color = v2Colors.muted,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            OrbitProgressBar(
                progress = progressFraction,
                contentDescription = progressDescription,
            )
        }
    }
}

@Composable
private fun TasksStatusSelector(
    selectedStatus: TaskStatus?,
    onStatusSelected: (TaskStatus?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val v2Colors = OrbitTheme.v2Colors
    val selectedLabel =
        selectedStatus?.let { stringResource(it.labelRes()) }
            ?: stringResource(R.string.tasks_list_all_statuses)
    val filterDescription = stringResource(R.string.tasks_list_status_filter_a11y, selectedLabel)
    val options = statusMenuOptions()

    Box(modifier = modifier) {
        OrbitSelectField(
            label = "",
            value = selectedLabel,
            onClick = { menuOpen = true },
            modifier =
                Modifier
                    .fillMaxWidth()
                    .semantics { contentDescription = filterDescription },
        )
        DropdownMenu(
            expanded = menuOpen,
            onDismissRequest = { menuOpen = false },
            shape = RoundedCornerShape(OrbitRadius.control),
            containerColor = v2Colors.surfaceSolid,
            border = BorderStroke(width = HairlineWidth, color = v2Colors.border),
        ) {
            options.forEach { option ->
                val isSelected = selectedStatus == option.status
                DropdownMenuItem(
                    text = {
                        Text(
                            text = option.label,
                            style = MaterialTheme.typography.bodyMedium,
                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                            color = if (isSelected) v2Colors.accent else v2Colors.ink,
                        )
                    },
                    leadingIcon = {
                        Icon(
                            imageVector = option.icon,
                            contentDescription = null,
                            tint = option.tint,
                            modifier = Modifier.size(MenuIconSize),
                        )
                    },
                    trailingIcon =
                        if (isSelected) {
                            {
                                Icon(
                                    imageVector = OrbitIcons.Check,
                                    contentDescription = null,
                                    tint = v2Colors.accent,
                                    modifier = Modifier.size(MenuIconSize),
                                )
                            }
                        } else {
                            null
                        },
                    modifier =
                        Modifier
                            .heightIn(min = MinTouchTarget)
                            .testTag(option.tag)
                            .semantics { selected = isSelected },
                    onClick = {
                        menuOpen = false
                        onStatusSelected(option.status)
                    },
                )
            }
        }
    }
}

@Composable
private fun TasksCreateButton(
    online: Boolean,
    onCreateTask: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val createDescription =
        stringResource(
            if (online) {
                R.string.tasks_list_create_task
            } else {
                R.string.tasks_list_create_task_offline
            },
        )
    OrbitPrimaryButton(
        text = stringResource(R.string.tasks_list_new_task),
        onClick = onCreateTask,
        enabled = online,
        leadingIcon = OrbitIcons.Plus,
        contentPadding =
            PaddingValues(
                horizontal = OrbitSpacing.md,
                vertical = OrbitSpacing.sm,
            ),
        modifier =
            modifier
                .semantics { contentDescription = createDescription }
                .testTag("task-create"),
    )
}

private data class StatusMenuOption(
    val status: TaskStatus?,
    val label: String,
    val tag: String,
    val icon: ImageVector,
    val tint: Color,
)

@Composable
private fun statusMenuOptions(): List<StatusMenuOption> {
    val v2Colors = OrbitTheme.v2Colors
    return listOf(
        StatusMenuOption(
            status = null,
            label = stringResource(R.string.tasks_list_all_statuses),
            tag = "task-step-status-all",
            icon = OrbitIcons.Sliders,
            tint = v2Colors.accent,
        ),
        StatusMenuOption(
            status = TaskStatus.Pending,
            label = stringResource(TaskStatus.Pending.labelRes()),
            tag = "task-status-pending",
            icon = TaskStatus.Pending.statusIcon(),
            tint = TaskStatus.Pending.statusColor(),
        ),
        StatusMenuOption(
            status = TaskStatus.InProgress,
            label = stringResource(TaskStatus.InProgress.labelRes()),
            tag = "task-status-in-progress",
            icon = TaskStatus.InProgress.statusIcon(),
            tint = TaskStatus.InProgress.statusColor(),
        ),
        StatusMenuOption(
            status = TaskStatus.Completed,
            label = stringResource(TaskStatus.Completed.labelRes()),
            tag = "task-status-completed",
            icon = TaskStatus.Completed.statusIcon(),
            tint = TaskStatus.Completed.statusColor(),
        ),
        StatusMenuOption(
            status = TaskStatus.GivenUp,
            label = stringResource(TaskStatus.GivenUp.labelRes()),
            tag = "task-status-given-up",
            icon = TaskStatus.GivenUp.statusIcon(),
            tint = TaskStatus.GivenUp.statusColor(),
        ),
    )
}
