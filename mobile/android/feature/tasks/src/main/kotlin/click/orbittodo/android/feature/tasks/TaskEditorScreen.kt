package click.orbittodo.android.feature.tasks

import android.text.format.DateFormat
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TimePicker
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import click.orbittodo.android.core.designsystem.component.OrbitAlertDialog
import click.orbittodo.android.core.designsystem.component.OrbitBannerTone
import click.orbittodo.android.core.designsystem.component.OrbitGhostButton
import click.orbittodo.android.core.designsystem.component.OrbitGlassPanel
import click.orbittodo.android.core.designsystem.component.OrbitHairlineDivider
import click.orbittodo.android.core.designsystem.component.OrbitIconButton
import click.orbittodo.android.core.designsystem.component.OrbitIcons
import click.orbittodo.android.core.designsystem.component.OrbitPrimaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSecondaryButton
import click.orbittodo.android.core.designsystem.component.OrbitSegmentedControl
import click.orbittodo.android.core.designsystem.component.OrbitStatusBanner
import click.orbittodo.android.core.designsystem.component.OrbitStickyFormActions
import click.orbittodo.android.core.designsystem.component.OrbitTextField
import click.orbittodo.android.core.designsystem.theme.OrbitRadius
import click.orbittodo.android.core.designsystem.theme.OrbitSpacing
import click.orbittodo.android.core.designsystem.theme.OrbitTheme
import click.orbittodo.android.core.model.LocalDateTimeResolution
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.TaskValidationError
import click.orbittodo.android.core.model.resolveLocalDateTime
import click.orbittodo.android.core.ui.error.toLocalizedMessage
import click.orbittodo.android.core.ui.state.OrbitFullScreenLoading
import click.orbittodo.android.core.ui.workspace.OrbitCompactHeader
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

private val MinRowTouchTarget = 48.dp
private val ScheduleIconSize = 18.dp
private val MissingEditorIconSize = 32.dp
private val LabelValueGap = 2.dp
private const val DESCRIPTION_MIN_LINES = 2
private const val DESCRIPTION_MAX_LINES = 4
private const val MILLIS_PER_DAY = 86_400_000L
private const val DEFAULT_HOUR = 9
private const val SECONDS_PER_MINUTE = 60
private const val MINUTES_PER_HOUR = 60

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
    val showStickyActions = !state.isLoading && !state.missing
    val primaryActionLabel =
        stringResource(
            when {
                state.isSaving -> R.string.task_editor_saving
                state.taskId == null -> R.string.task_editor_create
                else -> R.string.task_editor_save
            },
        )

    Scaffold(
        modifier = modifier,
        containerColor = Color.Transparent,
        contentColor = OrbitTheme.v2Colors.ink,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            OrbitCompactHeader(
                title =
                    stringResource(
                        if (state.taskId == null) {
                            R.string.task_editor_title_create
                        } else {
                            R.string.task_editor_title_edit
                        },
                    ),
                onBack = onBack,
                backContentDescription = stringResource(R.string.task_editor_back),
                backModifier = Modifier.testTag("task-editor-back"),
                modifier = Modifier.padding(horizontal = OrbitSpacing.xs),
            )
        },
        bottomBar = {
            if (showStickyActions) {
                OrbitStickyFormActions(
                    primaryLabel = primaryActionLabel,
                    onPrimaryClick = onSave,
                    primaryEnabled = canSave,
                    primaryLoading = state.isSaving,
                    primaryModifier = Modifier.testTag("task-editor-save"),
                    secondaryLabel = stringResource(R.string.task_editor_cancel),
                    onSecondaryClick = onBack,
                    secondaryEnabled = !state.isSaving,
                    secondaryModifier = Modifier.testTag("task-editor-cancel"),
                )
            }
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
                    onTitleChange = onTitleChange,
                    onDescriptionChange = onDescriptionChange,
                    onPriorityChange = onPriorityChange,
                    onCategorySelected = onCategorySelected,
                    onProjectSelected = onProjectSelected,
                    onStartDateChange = onStartDateChange,
                    onDueDateChange = onDueDateChange,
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
    OrbitAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.task_editor_discard_title),
        message = stringResource(R.string.task_editor_discard_message),
        confirmLabel = stringResource(R.string.task_editor_discard_confirm),
        onConfirm = onConfirm,
        dismissLabel = stringResource(R.string.task_editor_discard_cancel),
        onDismiss = onDismiss,
        destructive = true,
        confirmModifier = Modifier.testTag("task-editor-discard-confirm"),
        dismissModifier = Modifier.testTag("task-editor-discard-cancel"),
    )
}

@Composable
private fun MissingEditorState(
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
                    modifier = Modifier.size(MissingEditorIconSize),
                )
                Text(
                    text = stringResource(R.string.task_editor_missing),
                    style = MaterialTheme.typography.bodyLarge,
                    color = v2Colors.ink,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.testTag("task-editor-missing"),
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

@Composable
private fun EditorForm(
    state: TaskEditorUiState,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
    onPriorityChange: (Priority) -> Unit,
    onCategorySelected: (String?) -> Unit,
    onProjectSelected: (String?) -> Unit,
    onStartDateChange: (Instant?) -> Unit,
    onDueDateChange: (Instant?) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val enabled = state.isOnline && !state.isSaving
    val rangeError = TaskValidationError.InvertedDateRange in state.validationErrors
    val categoryErrorText =
        if (TaskValidationError.InvalidCategoryId in state.validationErrors) {
            stringResource(R.string.task_editor_error_invalid_category)
        } else {
            null
        }
    val projectErrorText =
        when {
            TaskValidationError.CompletedProjectAssignment in state.validationErrors ->
                stringResource(R.string.task_editor_error_completed_project)
            TaskValidationError.InvalidProjectId in state.validationErrors ->
                stringResource(R.string.task_editor_error_invalid_project)
            else -> null
        }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding =
            PaddingValues(
                horizontal = OrbitSpacing.lg,
                vertical = OrbitSpacing.sm,
            ),
        verticalArrangement = Arrangement.spacedBy(OrbitSpacing.md),
    ) {
        if (!state.isOnline || state.stale) {
            item(key = "notice") {
                WorkspaceNotice(
                    online = state.isOnline,
                    stale = state.stale,
                    syncedAt = state.syncedAt,
                )
            }
        }
        state.error?.let { error ->
            item(key = "error") {
                Column(verticalArrangement = Arrangement.spacedBy(OrbitSpacing.sm)) {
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
        item(key = "details") {
            DetailsPanel(
                state = state,
                enabled = enabled,
                onTitleChange = onTitleChange,
                onDescriptionChange = onDescriptionChange,
            )
        }
        item(key = "organization") {
            OrganizationPanel(
                state = state,
                enabled = enabled,
                categoryErrorText = categoryErrorText,
                projectErrorText = projectErrorText,
                onPriorityChange = onPriorityChange,
                onCategorySelected = onCategorySelected,
                onProjectSelected = onProjectSelected,
            )
        }
        item(key = "schedule") {
            SchedulePanel(
                state = state,
                enabled = enabled,
                rangeError = rangeError,
                onStartDateChange = onStartDateChange,
                onDueDateChange = onDueDateChange,
            )
        }
    }
}

@Composable
private fun DetailsPanel(
    state: TaskEditorUiState,
    enabled: Boolean,
    onTitleChange: (String) -> Unit,
    onDescriptionChange: (String) -> Unit,
) {
    val titleError =
        when {
            TaskValidationError.TitleBlank in state.validationErrors ->
                stringResource(R.string.task_editor_error_title_blank)
            TaskValidationError.TitleTooLong in state.validationErrors ->
                stringResource(R.string.task_editor_error_title_too_long)
            else -> null
        }
    val descriptionError =
        if (TaskValidationError.DescriptionTooLong in state.validationErrors) {
            stringResource(R.string.task_editor_error_description_too_long)
        } else {
            null
        }

    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = OrbitSpacing.md,
    ) {
        OrbitTextField(
            value = state.title,
            onValueChange = onTitleChange,
            label = stringResource(R.string.task_editor_title_label),
            placeholder = stringResource(R.string.task_editor_title_placeholder),
            errorText = titleError,
            enabled = enabled,
            keyboardOptions =
                KeyboardOptions(
                    capitalization = KeyboardCapitalization.Sentences,
                    imeAction = ImeAction.Next,
                ),
            modifier = Modifier.testTag("task-editor-title"),
        )
        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
        OrbitTextField(
            value = state.description,
            onValueChange = onDescriptionChange,
            label = stringResource(R.string.task_editor_description_label),
            placeholder = stringResource(R.string.task_editor_description_placeholder),
            errorText = descriptionError,
            enabled = enabled,
            singleLine = false,
            minLines = DESCRIPTION_MIN_LINES,
            maxLines = DESCRIPTION_MAX_LINES,
            modifier = Modifier.testTag("task-editor-description"),
        )
    }
}

@Composable
private fun OrganizationPanel(
    state: TaskEditorUiState,
    enabled: Boolean,
    categoryErrorText: String?,
    projectErrorText: String?,
    onPriorityChange: (Priority) -> Unit,
    onCategorySelected: (String?) -> Unit,
    onProjectSelected: (String?) -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = OrbitSpacing.md,
    ) {
        Text(
            text = stringResource(R.string.task_editor_priority_label),
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Medium,
            color = v2Colors.muted,
        )
        Spacer(modifier = Modifier.height(OrbitSpacing.xs))
        OrbitSegmentedControl(
            options = Priority.entries,
            selected = state.priority,
            onSelected = onPriorityChange,
            label = { priority -> stringResource(priority.labelRes()) },
            enabled = enabled,
            optionModifier = { priority ->
                Modifier.testTag("task-editor-priority-${priority.name.lowercase()}")
            },
        )
        Spacer(modifier = Modifier.height(OrbitSpacing.md))
        OrbitHairlineDivider()
        Spacer(modifier = Modifier.height(OrbitSpacing.md))
        TaskAssignmentFields(
            categories = state.categories,
            projects = state.projects,
            selectedCategoryId = state.categoryId,
            selectedProjectId = state.projectId,
            enabled = enabled,
            categoryErrorText = categoryErrorText,
            projectErrorText = projectErrorText,
            onCategorySelected = onCategorySelected,
            onProjectSelected = onProjectSelected,
        )
    }
}

@Composable
private fun SchedulePanel(
    state: TaskEditorUiState,
    enabled: Boolean,
    rangeError: Boolean,
    onStartDateChange: (Instant?) -> Unit,
    onDueDateChange: (Instant?) -> Unit,
) {
    val v2Colors = OrbitTheme.v2Colors
    OrbitGlassPanel(
        modifier = Modifier.fillMaxWidth(),
        padding = OrbitSpacing.md,
    ) {
        Text(
            text = stringResource(R.string.task_editor_section_schedule),
            style = MaterialTheme.typography.labelLarge,
            fontWeight = FontWeight.Medium,
            color = v2Colors.muted,
        )
        Spacer(modifier = Modifier.height(OrbitSpacing.xs))
        ScheduleFieldRow(
            icon = OrbitIcons.Clock,
            label = stringResource(R.string.task_editor_start_label),
            instant = state.startDate,
            enabled = enabled,
            pickContentDescription = stringResource(R.string.task_editor_pick_start),
            clearContentDescription = stringResource(R.string.task_editor_clear_start),
            onChange = onStartDateChange,
            tagPrefix = "task-editor-start",
        )
        OrbitHairlineDivider()
        ScheduleFieldRow(
            icon = OrbitIcons.Calendar,
            label = stringResource(R.string.task_editor_due_label),
            instant = state.dueDate,
            enabled = enabled,
            pickContentDescription = stringResource(R.string.task_editor_pick_due),
            clearContentDescription = stringResource(R.string.task_editor_clear_due),
            onChange = onDueDateChange,
            tagPrefix = "task-editor-due",
        )
        if (rangeError) {
            Spacer(modifier = Modifier.height(OrbitSpacing.xs))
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
private fun ScheduleFieldRow(
    icon: ImageVector,
    label: String,
    instant: Instant?,
    enabled: Boolean,
    pickContentDescription: String,
    clearContentDescription: String,
    onChange: (Instant?) -> Unit,
    tagPrefix: String,
) {
    val v2Colors = OrbitTheme.v2Colors
    val zone = remember { ZoneId.systemDefault() }
    var pickerOpen by rememberSaveable { mutableStateOf(false) }
    val display = instant?.let { formatInstantWithOffset(it, zone) }

    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .heightIn(min = MinRowTouchTarget)
                .padding(vertical = OrbitSpacing.xs),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(OrbitSpacing.sm),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = null,
            tint = v2Colors.muted,
            modifier = Modifier.size(ScheduleIconSize),
        )
        Column(
            modifier = Modifier.weight(1f),
            verticalArrangement = Arrangement.spacedBy(LabelValueGap),
        ) {
            Text(
                text = label,
                style = MaterialTheme.typography.labelSmall,
                color = v2Colors.muted,
            )
            Text(
                text = display ?: stringResource(R.string.task_editor_date_not_set),
                style = MaterialTheme.typography.bodyMedium,
                color = if (display != null) v2Colors.ink else v2Colors.muted,
                modifier = Modifier.testTag("$tagPrefix-value"),
            )
        }
        OrbitIconButton(
            icon = OrbitIcons.CalendarEdit,
            contentDescription = pickContentDescription,
            onClick = { pickerOpen = true },
            enabled = enabled,
            tint = v2Colors.accent,
            modifier = Modifier.testTag("$tagPrefix-pick"),
        )
        if (instant != null) {
            OrbitIconButton(
                icon = OrbitIcons.X,
                contentDescription = clearContentDescription,
                onClick = { onChange(null) },
                enabled = enabled,
                tint = v2Colors.muted,
                modifier = Modifier.testTag("$tagPrefix-clear"),
            )
        }
    }

    if (pickerOpen) {
        DateTimePickerDialog(
            initial = instant,
            onDismiss = { pickerOpen = false },
            onSelected = { selected ->
                pickerOpen = false
                onChange(selected)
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
    val v2Colors = OrbitTheme.v2Colors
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
            shape = RoundedCornerShape(OrbitRadius.card),
            confirmButton = {
                OrbitPrimaryButton(
                    text = stringResource(R.string.task_editor_confirm),
                    onClick = {
                        datePickerState.selectedDateMillis?.let { millis ->
                            selectedEpochDay = millis / MILLIS_PER_DAY
                        }
                        phaseName = PickerPhase.TIME.name
                    },
                )
            },
            dismissButton = {
                OrbitGhostButton(
                    text = stringResource(R.string.task_editor_cancel),
                    onClick = onDismiss,
                )
            },
        ) {
            DatePicker(
                state = datePickerState,
                title = {
                    Text(
                        text = stringResource(R.string.task_editor_pick_date_title),
                        style = MaterialTheme.typography.titleMedium,
                        color = v2Colors.ink,
                        modifier =
                            Modifier.padding(
                                start = OrbitSpacing.xl,
                                end = OrbitSpacing.md,
                                top = OrbitSpacing.lg,
                            ),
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
            shape = RoundedCornerShape(OrbitRadius.card),
            containerColor = v2Colors.surfaceSolid,
            titleContentColor = v2Colors.ink,
            textContentColor = v2Colors.ink,
            title = {
                Text(
                    text = stringResource(R.string.task_editor_pick_time_title),
                    style = MaterialTheme.typography.titleLarge,
                    color = v2Colors.ink,
                )
            },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    TimePicker(state = timeState)
                    if (correctionMessage || resolvedTime == null) {
                        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                        Text(
                            text = stringResource(R.string.task_editor_dst_nonexistent),
                            style = MaterialTheme.typography.bodySmall,
                            color = OrbitTheme.semanticColors.danger,
                            modifier = Modifier.testTag("task-editor-dst-error"),
                        )
                    } else {
                        Spacer(modifier = Modifier.height(OrbitSpacing.sm))
                        Text(
                            text =
                                formatInstantWithOffset(
                                    resolvedTime.instant,
                                    zone,
                                    resolvedTime.offset,
                                ),
                            style = MaterialTheme.typography.bodySmall,
                            color = v2Colors.muted,
                            modifier = Modifier.testTag("task-editor-picked-offset"),
                        )
                    }
                }
            },
            confirmButton = {
                OrbitPrimaryButton(
                    text = stringResource(R.string.task_editor_confirm),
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
                )
            },
            dismissButton = {
                OrbitSecondaryButton(
                    text = stringResource(R.string.task_editor_back),
                    onClick = { phaseName = PickerPhase.DATE.name },
                )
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
