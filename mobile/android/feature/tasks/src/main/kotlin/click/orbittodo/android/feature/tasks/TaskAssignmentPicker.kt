package click.orbittodo.android.feature.tasks

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import click.orbittodo.android.core.designsystem.component.OrbitBottomSheet
import click.orbittodo.android.core.designsystem.component.OrbitColorDot
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitSelectField
import click.orbittodo.android.core.designsystem.component.OrbitStatusPill
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.isProtectedCategory
import click.orbittodo.android.core.ui.workspace.localizedName
import click.orbittodo.android.core.ui.workspace.parseProjectColor
import click.orbittodo.android.core.ui.R as UiR

private val MinOptionTouchTarget = 48.dp
private val OptionIconSize = 18.dp
private val ProjectOptionDotSize = 10.dp
private const val OPTION_LABEL_MAX_LINES = 2

@Composable
internal fun TaskAssignmentFields(
    categories: List<Category>,
    projects: List<Project>,
    selectedCategoryId: String?,
    selectedProjectId: String?,
    enabled: Boolean,
    categoryErrorText: String?,
    projectErrorText: String?,
    onCategorySelected: (String?) -> Unit,
    onProjectSelected: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var categorySheetOpen by rememberSaveable { mutableStateOf(false) }
    var projectSheetOpen by rememberSaveable { mutableStateOf(false) }

    val selectedCategory = categories.firstOrNull { it.id == selectedCategoryId }
    val selectedProject = projects.firstOrNull { it.id == selectedProjectId }
    val canOpenCategories = enabled && (categories.isNotEmpty() || selectedCategoryId != null)
    val canOpenProjects = enabled && (projects.isNotEmpty() || selectedProjectId != null)

    val categoryDisplayValue =
        selectedCategory?.localizedName()
            ?: when {
                selectedCategoryId != null -> stringResource(R.string.task_editor_detail_unknown_category)
                categories.isEmpty() -> stringResource(R.string.task_editor_category_empty)
                else -> stringResource(R.string.task_editor_category_none)
            }
    val projectDisplayValue =
        selectedProject?.name
            ?: when {
                selectedProjectId != null -> stringResource(R.string.task_editor_detail_unknown_project)
                projects.isEmpty() -> stringResource(R.string.task_editor_project_empty)
                else -> stringResource(R.string.task_editor_project_none)
            }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        OrbitSelectField(
            label = stringResource(R.string.task_editor_category_label),
            value = categoryDisplayValue,
            onClick = { categorySheetOpen = true },
            enabled = canOpenCategories,
            leadingIcon = OrbitIcons.Tag,
            errorText = categoryErrorText,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("task-editor-category-field"),
        )
        OrbitSelectField(
            label = stringResource(R.string.task_editor_project_label),
            value = projectDisplayValue,
            onClick = { projectSheetOpen = true },
            enabled = canOpenProjects,
            leadingIcon = OrbitIcons.Folder,
            errorText = projectErrorText,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .testTag("task-editor-project-field"),
        )
        if (selectedProject?.status == ProjectStatus.Completed) {
            OrbitStatusPill(
                text = stringResource(UiR.string.workspace_status_completed),
                color = OrbitTheme.semanticColors.completed,
                icon = OrbitIcons.CircleCheck,
            )
        }
    }

    if (categorySheetOpen) {
        CategoryPickerSheet(
            categories = categories,
            selectedCategoryId = selectedCategoryId,
            onSelect = { id ->
                categorySheetOpen = false
                onCategorySelected(id)
            },
            onDismiss = { categorySheetOpen = false },
        )
    }

    if (projectSheetOpen) {
        ProjectPickerSheet(
            projects = projects,
            selectedProjectId = selectedProjectId,
            onSelect = { id ->
                projectSheetOpen = false
                onProjectSelected(id)
            },
            onDismiss = { projectSheetOpen = false },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CategoryPickerSheet(
    categories: List<Category>,
    selectedCategoryId: String?,
    onSelect: (String?) -> Unit,
    onDismiss: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    OrbitBottomSheet(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.task_editor_select_category_title),
    ) {
        LazyColumn(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .selectableGroup(),
        ) {
            item(key = "category-none") {
                AssignmentOptionRow(
                    label = stringResource(R.string.task_editor_category_none),
                    selected = selectedCategoryId == null,
                    leadingIcon = OrbitIcons.Tag,
                    onClick = { onSelect(null) },
                    modifier = Modifier.testTag("task-editor-category-none"),
                )
                if (categories.isNotEmpty()) {
                    OrbitHairlineDivider()
                }
            }
            itemsIndexed(
                items = categories,
                key = { _, category -> category.id },
            ) { index, category ->
                val isProtected = isProtectedCategory(category)
                AssignmentOptionRow(
                    label = category.localizedName(),
                    selected = selectedCategoryId == category.id,
                    leadingIcon = OrbitIcons.Tag,
                    badgeLabel =
                        if (isProtected) {
                            stringResource(UiR.string.workspace_category_protected)
                        } else {
                            null
                        },
                    badgeColor = v2Colors.muted,
                    onClick = { onSelect(category.id) },
                    modifier = Modifier.testTag("task-editor-category-${category.id}"),
                )
                if (index < categories.lastIndex) {
                    OrbitHairlineDivider()
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ProjectPickerSheet(
    projects: List<Project>,
    selectedProjectId: String?,
    onSelect: (String?) -> Unit,
    onDismiss: () -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    val completedColor = OrbitTheme.semanticColors.completed
    OrbitBottomSheet(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.task_editor_select_project_title),
    ) {
        LazyColumn(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .selectableGroup(),
        ) {
            item(key = "project-none") {
                AssignmentOptionRow(
                    label = stringResource(R.string.task_editor_project_none),
                    selected = selectedProjectId == null,
                    leadingIcon = OrbitIcons.Folder,
                    onClick = { onSelect(null) },
                    modifier = Modifier.testTag("task-editor-project-none"),
                )
                if (projects.isNotEmpty()) {
                    OrbitHairlineDivider()
                }
            }
            itemsIndexed(
                items = projects,
                key = { _, project -> project.id },
            ) { index, project ->
                val isCompleted = project.status == ProjectStatus.Completed
                AssignmentOptionRow(
                    label = project.name,
                    selected = selectedProjectId == project.id,
                    leadingDotColor = parseProjectColor(project.color) ?: v2Colors.accent,
                    badgeLabel =
                        if (isCompleted) {
                            stringResource(UiR.string.workspace_status_completed)
                        } else {
                            null
                        },
                    badgeColor = completedColor,
                    onClick = { onSelect(project.id) },
                    modifier = Modifier.testTag("task-editor-project-${project.id}"),
                )
                if (index < projects.lastIndex) {
                    OrbitHairlineDivider()
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AssignmentOptionRow(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    leadingIcon: ImageVector? = null,
    leadingDotColor: Color? = null,
    badgeLabel: String? = null,
    badgeColor: Color = OrbitTheme.v2Colors.muted,
) {
    val v2Colors = OrbitTheme.v2Colors
    Row(
        modifier =
            modifier
                .fillMaxWidth()
                .heightIn(min = MinOptionTouchTarget)
                .selectable(
                    selected = selected,
                    role = Role.RadioButton,
                    onClick = onClick,
                )
                .padding(vertical = OrbitSpacing.sm),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
    ) {
        when {
            leadingDotColor != null -> {
                OrbitColorDot(
                    color = leadingDotColor,
                    size = ProjectOptionDotSize,
                )
            }
            leadingIcon != null -> {
                Icon(
                    imageVector = leadingIcon,
                    contentDescription = null,
                    tint = if (selected) v2Colors.accent else v2Colors.muted,
                    modifier = Modifier.size(OptionIconSize),
                )
            }
        }
        FlowRow(
            modifier = Modifier.weight(1f),
            horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
            verticalArrangement = Arrangement.spacedBy(OrbitSpacing.xs),
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.bodyMedium,
                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                color = if (selected) v2Colors.accent else v2Colors.ink,
                maxLines = OPTION_LABEL_MAX_LINES,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.align(Alignment.CenterVertically),
            )
            if (!badgeLabel.isNullOrBlank()) {
                OrbitStatusPill(
                    text = badgeLabel,
                    color = badgeColor,
                    modifier = Modifier.align(Alignment.CenterVertically),
                )
            }
        }
        if (selected) {
            Icon(
                imageVector = OrbitIcons.Check,
                contentDescription = null,
                tint = v2Colors.accent,
                modifier = Modifier.size(OptionIconSize),
            )
        }
    }
}
