package click.orbittodo.android.feature.tasks

import android.text.format.DateFormat
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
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
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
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
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.LocalDateTimeResolution
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.TaskValidationError
import click.orbittodo.android.core.model.resolveLocalDateTime
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitFullScreenLoading
import click.orbittodo.android.core.ui.workspace.WorkspaceNotice
import click.orbittodo.android.core.ui.workspace.labelRes
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

@Composable
internal fun TaskEditorScreen(
    onBack: () -> Unit,
    onDone: () -> Unit,
    modifier: Modifier = Modifier,
    viewModel: TaskEditorViewModel = hiltViewModel(),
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
    LaunchedEffect(state.closed) {
        if (state.closed) onBack()
    }
    LaunchedEffect(state.saved) {
        if (state.saved) onDone()
    }
    BackHandler(onBack = viewModel::onBackRequested)
    TaskEditorContent(
        state = state,
        onTitleChange = viewModel::onTitleChange,
        onDescriptionChange = viewModel::onDescriptionChange,
        onPriorityChange = viewModel::onPriorityChange,
        onCategorySelected = viewModel::onCategorySelected,
        onProjectSelected = viewModel::onProjectSelected,
        onStartDateChange = viewModel::onStartDateChange,
        onDueDateChange = viewModel::onDueDateChange,
        onSave = viewModel::save,
        onBack = viewModel::onBackRequested,
        onDismissDiscard = viewModel::dismissDiscard,
        onConfirmDiscard = viewModel::confirmDiscard,
        onRetry = viewModel::refresh,
        modifier = modifier,
    )
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
internal fun TaskEditorContent(
    state: TaskEditorUiState,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onPriorityChange: (Priority) -> Unit,
    onCategorySelected: (String?) -> Unit,
    onProjectSelected: (String?) -> Unit,
    onStartDateChange: (Instant?) -> Unit,
    onDueDateChange: (Instant?) -> Unit,
    onSave: () -> Unit,
    onBack: () -> Unit,
    onDismissDiscard: () -> Unit,
    onConfirmDiscard: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    if (state.showDiscardDialog) {
        DiscardDialog(onDismiss = onDismissDiscard, onConfirm = onConfirmDiscard)
    }
    val canSave =
        state.isOnline &&
            !state.isSaving &&
            !state.missing &&
            !state.saved &&
            (state.taskId == null || state.isDirty)
    Scaffold(
        modifier = modifier,
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text =
                            stringResource(
                                if (state.taskId == null) {
                                    R.string.task_editor_title_create
                                } else {
                                    R.string.task_editor_title_edit
                                },
                            ),
                    )
                },
                navigationIcon = {
                    IconButton(
                        onClick = onBack,
                        modifier = Modifier.testTag("task-editor-back"),
                    ) {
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
            state.isLoading -> {
                OrbitFullScreenLoading(
                    message = stringResource(R.string.task_editor_loading),
                    modifier = Modifier.padding(padding),
                )
            }
            state.missing -> {
                MissingEditorState(
                    onBack = onBack,
                    modifier = Modifier.padding(padding),
                )
            }
            else -> {
                EditorForm(
                    state = state,
                    canSave = canSave,
                    onTitleChange = onTitleChange,
                    onDescriptionChange = onDescriptionChange,
                    onPriorityChange = onPriorityChange,
                    onCategorySelected = onCategorySelected,
                    onProjectSelected = onProjectSelected,
                    onStartDateChange = onStartDateChange,
                    onDueDateChange = onDueDateChange,
                    onSave = onSave,
                    onRetry = onRetry,
                    modifier = Modifier.padding(padding),
                )
            }
        }
    }
}

@Composable
private fun DiscardDialog(
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(text = stringResource(R.string.task_editor_discard_title)) },
        text = { Text(text = stringResource(R.string.task_editor_discard_message)) },
        confirmButton = {
            TextButton(
                onClick = onConfirm,
                modifier = Modifier.testTag("task-editor-discard-confirm"),
            ) {
                Text(
                    text = stringResource(R.string.task_editor_discard_confirm),
                    color = OrbitTheme.semanticColors.danger,
                )
            }
        },
        dismissButton = {
            TextButton(
                onClick = onDismiss,
                modifier = Modifier.testTag("task-editor-discard-cancel"),
            ) {
                Text(text = stringResource(R.string.task_editor_discard_cancel))
            }
        },
    )
}

@Composable
private fun MissingEditorState(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier =
            modifier
                .fillMaxSize()
                .padding(20.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
            Text(
                text = stringResource(R.string.task_editor_missing),
                style = MaterialTheme.typography.bodyLarge,
                modifier = Modifier.testTag("task-editor-missing"),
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

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun EditorForm(
    state: TaskEditorUiState,
    canSave: Boolean,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onPriorityChange: (Priority) -> Unit,
    onCategorySelected: (String?) -> Unit,
    onProjectSelected: (String?) -> Unit,
    onStartDateChange: (Instant?) -> Unit,
    onDueDateChange: (Instant?) -> Unit,
    onSave: () -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val titleTooLong = TaskValidationError.TitleTooLong in state.validationErrors
    val rangeError = TaskValidationError.InvertedDateRange in state.validationErrors
    val categoryError =
        TaskValidationError.InvalidCategoryId in state.validationErrors
    val projectError =
        TaskValidationError.InvalidProjectId in state.validationErrors ||
            TaskValidationError.CompletedProjectAssignment in state.validationErrors

    LazyColumn(
        modifier =
            modifier
                .fillMaxSize()
                .background(MaterialTheme.colorScheme.background)
                .imePadding(),
        contentPadding = PaddingValues(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (!state.isOnline || state.stale) {
            item {
                WorkspaceNotice(online = state.isOnline, stale = state.stale, syncedAt = state.syncedAt)
            }
        }
        state.error?.let { error ->
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (state.conflict) {
                        OrbitStatusBanner(
                            message = stringResource(R.string.task_editor_conflict),
                            tone = OrbitBannerTone.ERROR,
                            modifier = Modifier.testTag("task-editor-conflict"),
                        )
                    }
                    OrbitStatusBanner(
                        message = error.toLocalizedMessage(),
                        tone = OrbitBannerTone.ERROR,
                        modifier = Modifier.testTag("task-editor-error"),
                    )
                    OrbitSecondaryButton(
                        text = stringResource(R.string.task_editor_retry),
                        onClick = onRetry,
                        modifier = Modifier.testTag("task-editor-retry"),
                    )
                }
            }
        }
        item {
            SectionLabel(stringResource(R.string.task_editor_section_details))
        }
        item {
            OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
                OrbitTextField(
                    value = state.title,
                    onValueChange = onTitleChange,
                    label = stringResource(R.string.task_editor_title_label),
                    placeholder = stringResource(R.string.task_editor_title_placeholder),
                    errorText =
                        when {
                            TaskValidationError.TitleBlank in state.validationErrors ->
                                stringResource(R.string.task_editor_error_title_blank)
                            titleTooLong ->
                                stringResource(R.string.task_editor_error_title_too_long)
                            else -> null
                        },
                    enabled = state.isOnline && !state.isSaving,
                    keyboardOptions =
                        KeyboardOptions(
                            capitalization = KeyboardCapitalization.Sentences,
                            imeAction = ImeAction.Next,
                        ),
                    modifier = Modifier.testTag("task-editor-title"),
                )
                Spacer(modifier = Modifier.height(12.dp))
                OrbitTextField(
                    value = state.description,
                    onValueChange = onDescriptionChange,
                    label = stringResource(R.string.task_editor_description_label),
                    placeholder = stringResource(R.string.task_editor_description_placeholder),
                    errorText =
                        if (TaskValidationError.DescriptionTooLong in state.validationErrors) {
                            stringResource(R.string.task_editor_error_description_too_long)
                        } else {
                            null
                        },
                    enabled = state.isOnline && !state.isSaving,
                    singleLine = false,
                    modifier = Modifier.testTag("task-editor-description"),
                )
                Spacer(modifier = Modifier.height(12.dp))
                Text(
                    text = stringResource(R.string.task_editor_priority_label),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Spacer(modifier = Modifier.height(6.dp))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Priority.entries.forEach { priority ->
                        FilterChip(
                            selected = state.priority == priority,
                            onClick = { onPriorityChange(priority) },
                            enabled = state.isOnline && !state.isSaving,
                            label = { Text(text = stringResource(priority.labelRes())) },
                            modifier = Modifier.testTag("task-editor-priority-${priority.name.lowercase()}"),
                        )
                    }
                }
            }
        }
        item { SectionLabel(stringResource(R.string.task_editor_section_assign)) }
        item {
            AssignmentCard(
                state = state,
                categoryError = categoryError,
                projectError = projectError,
                onCategorySelected = onCategorySelected,
                onProjectSelected = onProjectSelected,
            )
        }
        item { SectionLabel(stringResource(R.string.task_editor_section_schedule)) }
        item {
            ScheduleCard(
                state = state,
                rangeError = rangeError,
                onStartDateChange = onStartDateChange,
                onDueDateChange = onDueDateChange,
            )
        }
        item {
            OrbitPrimaryButton(
                text =
                    stringResource(
                        if (state.isSaving) R.string.task_editor_saving else R.string.task_editor_save,
                    ),
                onClick = onSave,
                enabled = canSave,
                isLoading = state.isSaving,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .testTag("task-editor-save"),
            )
        }
        item { Spacer(modifier = Modifier.height(12.dp)) }
    }
}

@Composable
private fun SectionLabel(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.titleMedium,
        fontWeight = FontWeight.SemiBold,
        color = MaterialTheme.colorScheme.onBackground,
    )
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AssignmentCard(
    state: TaskEditorUiState,
    categoryError: Boolean,
    projectError: Boolean,
    onCategorySelected: (String?) -> Unit,
    onProjectSelected: (String?) -> Unit,
) {
    val enabled = state.isOnline && !state.isSaving
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = stringResource(R.string.task_editor_category_label),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(modifier = Modifier.height(6.dp))
        CategoryChips(state.categories, state.categoryId, enabled, onCategorySelected)
        if (categoryError) {
            Text(
                text = stringResource(R.string.task_editor_error_invalid_category),
                style = MaterialTheme.typography.bodySmall,
                color = OrbitTheme.semanticColors.danger,
            )
        }
        Spacer(modifier = Modifier.height(14.dp))
        Text(
            text = stringResource(R.string.task_editor_project_label),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(modifier = Modifier.height(6.dp))
        ProjectChips(state.projects, state.projectId, enabled, onProjectSelected)
        if (projectError) {
            Text(
                text = stringResource(R.string.task_editor_error_invalid_project),
                style = MaterialTheme.typography.bodySmall,
                color = OrbitTheme.semanticColors.danger,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CategoryChips(
    categories: List<Category>,
    selectedId: String?,
    enabled: Boolean,
    onSelected: (String?) -> Unit,
) {
    if (categories.isEmpty()) {
        Text(
            text = stringResource(R.string.task_editor_category_empty),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(
            selected = selectedId == null,
            onClick = { onSelected(null) },
            enabled = enabled,
            label = { Text(text = stringResource(R.string.task_editor_category_none)) },
            modifier = Modifier.testTag("task-editor-category-none"),
        )
        categories.forEach { category ->
            FilterChip(
                selected = selectedId == category.id,
                onClick = { onSelected(category.id) },
                enabled = enabled,
                label = { Text(text = category.name) },
                modifier = Modifier.testTag("task-editor-category-${category.id}"),
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ProjectChips(
    projects: List<Project>,
    selectedId: String?,
    enabled: Boolean,
    onSelected: (String?) -> Unit,
) {
    if (projects.isEmpty()) {
        Text(
            text = stringResource(R.string.task_editor_project_empty),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        return
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(
            selected = selectedId == null,
            onClick = { onSelected(null) },
            enabled = enabled,
            label = { Text(text = stringResource(R.string.task_editor_project_none)) },
            modifier = Modifier.testTag("task-editor-project-none"),
        )
        projects.forEach { project ->
            FilterChip(
                selected = selectedId == project.id,
                onClick = { onSelected(project.id) },
                enabled = enabled,
                label = { Text(text = project.name) },
                modifier = Modifier.testTag("task-editor-project-${project.id}"),
            )
        }
    }
}

@Composable
private fun ScheduleCard(
    state: TaskEditorUiState,
    rangeError: Boolean,
    onStartDateChange: (Instant?) -> Unit,
    onDueDateChange: (Instant?) -> Unit,
) {
    val enabled = state.isOnline && !state.isSaving
    OrbitSurfaceCard(modifier = Modifier.fillMaxWidth()) {
        DateTimeField(
            label = stringResource(R.string.task_editor_start_label),
            instant = state.startDate,
            enabled = enabled,
            onPick = onStartDateChange,
            onChange = onStartDateChange,
            tagPrefix = "task-editor-start",
        )
        Spacer(modifier = Modifier.height(12.dp))
        DateTimeField(
            label = stringResource(R.string.task_editor_due_label),
            instant = state.dueDate,
            enabled = enabled,
            onPick = onDueDateChange,
            onChange = onDueDateChange,
            tagPrefix = "task-editor-due",
        )
        if (rangeError) {
            Spacer(modifier = Modifier.height(8.dp))
            Text(
                text = stringResource(R.string.task_editor_error_inverted_range),
                style = MaterialTheme.typography.bodySmall,
                color = OrbitTheme.semanticColors.danger,
                modifier = Modifier.testTag("task-editor-range-error"),
            )
        }
    }
}

@Composable
private fun DateTimeField(
    label: String,
    instant: Instant?,
    enabled: Boolean,
    onPick: (Instant?) -> Unit,
    onChange: (Instant?) -> Unit,
    tagPrefix: String,
) {
    val zone = remember { ZoneId.systemDefault() }
    var pickerOpen by rememberSaveable { mutableStateOf(false) }
    val display = instant?.let { formatInstantWithOffset(it, zone) }

    Column(modifier = Modifier.fillMaxWidth()) {
        Text(
            text = label,
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Spacer(modifier = Modifier.height(4.dp))
        Text(
            text = display ?: stringResource(R.string.task_editor_date_not_set),
            style = MaterialTheme.typography.bodyLarge,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.testTag("$tagPrefix-value"),
        )
        Spacer(modifier = Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OrbitSecondaryButton(
                text = stringResource(R.string.task_editor_pick_date_time),
                onClick = { pickerOpen = true },
                enabled = enabled,
                modifier = Modifier.testTag("$tagPrefix-pick"),
            )
            if (instant != null) {
                OrbitSecondaryButton(
                    text = stringResource(R.string.task_editor_clear_date),
                    onClick = { onChange(null) },
                    enabled = enabled,
                    modifier = Modifier.testTag("$tagPrefix-clear"),
                )
            }
        }
    }
    if (pickerOpen) {
        DateTimePickerDialog(
            initial = instant,
            onDismiss = { pickerOpen = false },
            onSelected = { selected ->
                pickerOpen = false
                onPick(selected)
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DateTimePickerDialog(
    initial: Instant?,
    onDismiss: () -> Unit,
    onSelected: (Instant?) -> Unit,
) {
    val zone = remember { ZoneId.systemDefault() }
    val context = LocalContext.current
    val initialLocal = initial?.atZone(zone)?.toLocalDateTime()
    val initialDate = initialLocal?.toLocalDate() ?: LocalDate.now(zone)
    var selectedEpochDay by rememberSaveable { mutableStateOf(initialDate.toEpochDay()) }
    val selectedDate = LocalDate.ofEpochDay(selectedEpochDay)
    var phaseName by rememberSaveable { mutableStateOf(PickerPhase.DATE.name) }
    val phase = if (phaseName == PickerPhase.TIME.name) PickerPhase.TIME else PickerPhase.DATE
    var correctionMessage by rememberSaveable { mutableStateOf(false) }
    val existing = initial
    val timeState =
        rememberTimePickerState(
            initialHour = initialLocal?.hour ?: DEFAULT_HOUR,
            initialMinute = initialLocal?.minute ?: 0,
            is24Hour = DateFormat.is24HourFormat(context),
        )

    if (phase == PickerPhase.DATE) {
        val datePickerState =
            rememberDatePickerState(
                initialSelectedDateMillis = selectedDate.toEpochDay() * MILLIS_PER_DAY,
            )
        LaunchedEffect(datePickerState.selectedDateMillis) {
            datePickerState.selectedDateMillis?.let { millis ->
                selectedEpochDay = millis / MILLIS_PER_DAY
            }
        }
        DatePickerDialog(
            onDismissRequest = onDismiss,
            confirmButton = {
                TextButton(
                    onClick = {
                        datePickerState.selectedDateMillis?.let { millis ->
                            selectedEpochDay = millis / MILLIS_PER_DAY
                        }
                        phaseName = PickerPhase.TIME.name
                    },
                ) {
                    Text(text = stringResource(R.string.task_editor_confirm))
                }
            },
            dismissButton = {
                TextButton(onClick = onDismiss) {
                    Text(text = stringResource(R.string.task_editor_cancel))
                }
            },
        ) {
            DatePicker(
                state = datePickerState,
                title = {
                    Text(
                        text = stringResource(R.string.task_editor_pick_date_title),
                        modifier = Modifier.padding(start = 24.dp, end = 12.dp, top = 16.dp),
                    )
                },
            )
        }
    } else {
        val localDateTime =
            LocalDateTime.of(selectedDate, LocalTime.of(timeState.hour, timeState.minute))
        val resolved =
            resolveLocalDateTime(
                localDateTime,
                zone,
                existing?.atZone(zone)?.offset,
            )
        val resolvedTime = resolved as? LocalDateTimeResolution.Resolved
        AlertDialog(
            onDismissRequest = onDismiss,
            title = { Text(text = stringResource(R.string.task_editor_pick_time_title)) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    TimePicker(state = timeState)
                    if (correctionMessage || resolvedTime == null) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = stringResource(R.string.task_editor_dst_nonexistent),
                            style = MaterialTheme.typography.bodySmall,
                            color = OrbitTheme.semanticColors.danger,
                            modifier = Modifier.testTag("task-editor-dst-error"),
                        )
                    } else {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text =
                                formatInstantWithOffset(
                                    resolvedTime.instant,
                                    zone,
                                    resolvedTime.offset,
                                ),
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.testTag("task-editor-picked-offset"),
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val resolvedNow =
                            resolveLocalDateTime(
                                localDateTime,
                                zone,
                                existing?.atZone(zone)?.offset,
                            )
                        if (resolvedNow is LocalDateTimeResolution.Resolved) {
                            onSelected(resolvedNow.instant)
                        } else {
                            correctionMessage = true
                        }
                    },
                ) {
                    Text(text = stringResource(R.string.task_editor_confirm))
                }
            },
            dismissButton = {
                TextButton(onClick = { phaseName = PickerPhase.DATE.name }) {
                    Text(text = stringResource(R.string.task_editor_back))
                }
            },
        )
    }
}

private enum class PickerPhase { DATE, TIME }

@Composable
private fun formatInstantWithOffset(
    instant: Instant,
    zone: ZoneId,
    offsetOverride: ZoneOffset? = null,
): String {
    val locale = LocalConfiguration.current.locales[0]
    val offset = offsetOverride ?: instant.atZone(zone).offset
    val formatter = DateTimeFormatter.ofLocalizedDateTime(FormatStyle.MEDIUM, FormatStyle.SHORT).withLocale(locale)
    val local = instant.atZone(zone)
    val base = formatter.format(local)
    val offsetText = formatOffset(offset)
    return stringResource(R.string.task_editor_time_with_offset, base, offsetText)
}

internal fun formatOffset(offset: ZoneOffset): String {
    val totalMinutes = offset.totalSeconds / SECONDS_PER_MINUTE
    val sign = if (totalMinutes < 0) "-" else "+"
    val absMinutes = kotlin.math.abs(totalMinutes)
    val hours = absMinutes / MINUTES_PER_HOUR
    val minutes = absMinutes % MINUTES_PER_HOUR
    return String.format(Locale.ROOT, "%s%02d:%02d", sign, hours, minutes)
}

private const val MILLIS_PER_DAY = 86_400_000L
private const val DEFAULT_HOUR = 9
private const val SECONDS_PER_MINUTE = 60
private const val MINUTES_PER_HOUR = 60
