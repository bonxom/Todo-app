package click.orbittodo.android.feature.tasks

import androidx.lifecycle.SavedStateHandle
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.FieldChange
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.TaskValidationError
import click.orbittodo.android.core.model.diffTaskDraft
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import click.orbittodo.android.feature.tasks.navigation.TaskDetailRoute
import click.orbittodo.android.feature.tasks.navigation.TaskEditorRoute
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId

@OptIn(ExperimentalCoroutinesApi::class)
class TaskEditorViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    private val zone: ZoneId get() = ZoneId.systemDefault()

    @Test
    fun createPrefillsSelectedCategoryActiveProjectAndCalendarDay() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                    projects =
                        listOf(
                            project("p-active", ProjectStatus.Active),
                            project("p-done", ProjectStatus.Completed),
                        ),
                )
            val day = "2026-12-31"

            val prefilled =
                TaskEditorViewModel(
                    repo,
                    SavedStateHandle(
                        mapOf(
                            "day" to day,
                            "categoryId" to "c1",
                            "projectId" to "p-active",
                        ),
                    ),
                )
            advanceUntilIdle()

            val state = prefilled.uiState.value
            assertNull(state.taskId)
            assertEquals("", state.title)
            assertEquals(Priority.Medium, state.priority)
            assertEquals("c1", state.categoryId)
            assertEquals("p-active", state.projectId)
            assertNull(state.startDate)
            assertEquals(LocalDate.parse(day).atStartOfDay(zone).toInstant(), state.dueDate)
            assertFalse(state.isDirty)
            assertFalse(state.isLoading)
            assertTrue(state.isOnline)

            val completedProject =
                TaskEditorViewModel(
                    repo,
                    SavedStateHandle(mapOf("projectId" to "p-done")),
                )
            advanceUntilIdle()
            assertNull(completedProject.uiState.value.projectId)
            assertNull(completedProject.uiState.value.categoryId)
            assertNull(completedProject.uiState.value.dueDate)

            prefilled.onTitleChange("Calendar task")
            prefilled.save()
            advanceUntilIdle()

            val draft = (repo.taskMutations.single() as TaskChange.Create).draft
            assertFalse(draft.useDefaultStart)
            assertNull(draft.startDate)
            assertEquals(state.dueDate, draft.dueDate)
        }

    @Test
    fun editLoadsExistingTaskIncludingLegacyInvertedRangeAndCompletedProject() =
        runTest {
            val original =
                task(
                    id = "t1",
                    title = "Legacy task",
                    description = "Legacy description",
                    priority = Priority.High,
                    categoryId = "custom",
                    projectId = "p-done",
                    startDate = Instant.parse("2026-12-31T10:00:00Z"),
                    dueDate = Instant.parse("2026-12-30T10:00:00Z"),
                )
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(original),
                    categories = listOf(defaultCategory(), category("custom", "Custom")),
                    projects = listOf(project("p-done", ProjectStatus.Completed)),
                )

            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()

            val loaded = viewModel.uiState.value
            assertEquals("t1", loaded.taskId)
            assertEquals(original.title, loaded.title)
            assertEquals(original.description, loaded.description)
            assertEquals(Priority.High, loaded.priority)
            assertEquals("custom", loaded.categoryId)
            assertEquals("p-done", loaded.projectId)
            assertEquals(original.startDate, loaded.startDate)
            assertEquals(original.dueDate, loaded.dueDate)
            assertFalse(loaded.isDirty)
            assertTrue(loaded.validationErrors.isEmpty())

            viewModel.onTitleChange("Corrected title")
            viewModel.save()
            advanceUntilIdle()

            val edit = repo.taskMutations.single() as TaskChange.Edit
            assertEquals("t1", edit.id)
            assertEquals(original, edit.before)
            assertEquals("Corrected title", edit.after.title.trim())
            assertEquals(original.startDate, edit.after.startDate)
            assertEquals(original.dueDate, edit.after.dueDate)
            assertEquals("p-done", edit.after.projectId)
            val patch = diffTaskDraft(edit.before, edit.after)
            assertEquals(FieldChange.Set("Corrected title"), patch.title)
            assertTrue(patch.startDate == FieldChange.Unchanged)
            assertTrue(patch.dueDate == FieldChange.Unchanged)
            assertTrue(patch.projectId == FieldChange.Unchanged)

            val saved = viewModel.uiState.value
            assertTrue(saved.saved)
            assertTrue(saved.validationErrors.isEmpty())
            assertFalse(saved.isDirty)
        }

    @Test
    fun editSendsOnlyChangedFieldsWithExplicitClearsAndCategoryReset() =
        runTest {
            val original =
                task(
                    description = "Old description",
                    priority = Priority.Medium,
                    categoryId = "custom",
                    projectId = "p1",
                    startDate = Instant.parse("2026-12-29T09:00:00Z"),
                    dueDate = Instant.parse("2026-12-30T09:00:00Z"),
                )
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(original),
                    categories = listOf(defaultCategory(), category("custom", "Custom")),
                    projects = listOf(project("p1", ProjectStatus.Active)),
                )

            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()

            viewModel.onTitleChange("  Updated title  ")
            viewModel.onDescriptionChange("")
            viewModel.onCategorySelected(null)
            viewModel.onProjectSelected(null)
            viewModel.onStartDateChange(null)
            viewModel.onDueDateChange(null)
            viewModel.save()
            advanceUntilIdle()

            val edit = repo.taskMutations.single() as TaskChange.Edit
            assertEquals(original, edit.before)
            assertEquals("Updated title", edit.after.title.trim())
            assertEquals("", edit.after.description)
            assertEquals(defaultCategory().id, edit.after.categoryId)
            assertNull(edit.after.projectId)
            assertNull(edit.after.startDate)
            assertNull(edit.after.dueDate)
            assertEquals(Priority.Medium, edit.after.priority)

            val patch = diffTaskDraft(edit.before, edit.after)
            assertEquals(FieldChange.Set("Updated title"), patch.title)
            assertEquals(FieldChange.Clear, patch.description)
            assertEquals(FieldChange.Set(defaultCategory().id), patch.categoryId)
            assertEquals(FieldChange.Clear, patch.projectId)
            assertEquals(FieldChange.Clear, patch.startDate)
            assertEquals(FieldChange.Clear, patch.dueDate)
            assertEquals(FieldChange.Unchanged, patch.priority)

            val saved = viewModel.uiState.value
            assertTrue(saved.saved)
            assertTrue(saved.validationErrors.isEmpty())
            assertFalse(saved.isDirty)
        }

    @Test
    fun createValidationRejectsInvalidDraftAndPreservesItWithoutMutating() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onTitleChange("   ")
            viewModel.save()
            advanceUntilIdle()
            assertTrue(TaskValidationError.TitleBlank in viewModel.uiState.value.validationErrors)
            assertEquals("   ", viewModel.uiState.value.title)
            assertTrue(repo.taskMutations.isEmpty())

            viewModel.onTitleChange("x".repeat(201))
            viewModel.save()
            advanceUntilIdle()
            assertTrue(TaskValidationError.TitleTooLong in viewModel.uiState.value.validationErrors)
            assertTrue(repo.taskMutations.isEmpty())

            viewModel.onTitleChange("Valid title")
            viewModel.onDescriptionChange("d".repeat(1001))
            viewModel.save()
            advanceUntilIdle()
            assertTrue(TaskValidationError.DescriptionTooLong in viewModel.uiState.value.validationErrors)
            assertTrue(repo.taskMutations.isEmpty())

            val due = Instant.parse("2026-12-30T10:00:00Z")
            viewModel.onDescriptionChange("ok")
            viewModel.onStartDateChange(Instant.parse("2026-12-31T10:00:00Z"))
            viewModel.onDueDateChange(due)
            viewModel.save()
            advanceUntilIdle()
            assertTrue(TaskValidationError.InvertedDateRange in viewModel.uiState.value.validationErrors)
            assertTrue(repo.taskMutations.isEmpty())
            assertEquals("Valid title", viewModel.uiState.value.title)
            assertEquals(due, viewModel.uiState.value.dueDate)

            viewModel.onStartDateChange(null)
            viewModel.save()
            advanceUntilIdle()

            val create = repo.taskMutations.single() as TaskChange.Create
            assertNull(create.draft.startDate)
            assertEquals(due, create.draft.dueDate)
            assertEquals("Valid title", create.draft.title.trim())
            assertTrue(viewModel.uiState.value.saved)
            assertTrue(viewModel.uiState.value.validationErrors.isEmpty())
        }

    @Test
    fun createAllowsUnscheduledTaskWithDefaultMediumPriority() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onTitleChange("  Unscheduled task  ")
            viewModel.save()
            advanceUntilIdle()

            val create = repo.taskMutations.single() as TaskChange.Create
            assertEquals("Unscheduled task", create.draft.title.trim())
            assertEquals(Priority.Medium, create.draft.priority)
            assertNull(create.draft.categoryId)
            assertNull(create.draft.projectId)
            assertFalse(create.draft.useDefaultStart)
            assertNull(create.draft.startDate)
            assertNull(create.draft.dueDate)
            assertTrue(viewModel.uiState.value.saved)
        }

    @Test
    fun saveNoOpWhenNothingChangedOrDraftReverted() =
        runTest {
            val original = task(title = "Original")
            val repo = FakeWorkspaceRepository(tasks = listOf(original))
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            assertFalse(viewModel.uiState.value.isDirty)

            viewModel.save()
            advanceUntilIdle()
            assertTrue(repo.taskMutations.isEmpty())
            assertFalse(viewModel.uiState.value.saved)

            viewModel.onTitleChange("Changed")
            assertTrue(viewModel.uiState.value.isDirty)
            viewModel.onTitleChange("Original")
            viewModel.save()
            advanceUntilIdle()

            assertTrue(repo.taskMutations.isEmpty())
            assertFalse(viewModel.uiState.value.saved)
            assertFalse(viewModel.uiState.value.isDirty)
        }

    @Test
    fun duplicateSubmitsAreBlockedWhileMutationIsInFlight() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(tasks = listOf(task(title = "Original"))).apply {
                    onMutate = { gate.await() }
                }
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            viewModel.onTitleChange("Updated")

            viewModel.save()
            viewModel.save()
            advanceUntilIdle()

            assertTrue(viewModel.uiState.value.isSaving)
            assertEquals(1, repo.taskMutations.size)

            gate.complete(AppResult.Success(Unit))
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.isSaving)
            assertTrue(state.saved)
            assertEquals(1, repo.taskMutations.size)
        }

    @Test
    fun saveFailurePreservesDraftAndAllowsRetry() =
        runTest {
            val repo = FakeWorkspaceRepository()
            var attempts = 0
            repo.onMutate = {
                attempts += 1
                if (attempts == 1) {
                    AppResult.Failure(OrbitError.Network("Offline"))
                } else {
                    AppResult.Success(Unit)
                }
            }
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onTitleChange("Draft title")
            viewModel.onDescriptionChange("Draft description")

            viewModel.save()
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertEquals(OrbitError.Network("Offline"), failed.error)
            assertFalse(failed.saved)
            assertFalse(failed.isSaving)
            assertTrue(failed.isDirty)
            assertEquals("Draft title", failed.title)
            assertEquals("Draft description", failed.description)

            viewModel.save()
            advanceUntilIdle()

            val retried = viewModel.uiState.value
            assertTrue(retried.saved)
            assertTrue(retried.isDirty.not())
            assertEquals(2, attempts)
        }

    @Test
    fun offlineBlocksSaveAndKeepsDraftUntilConnected() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            repo.setOnline(false)
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.isOnline)
            viewModel.onTitleChange("Offline draft")
            viewModel.save()
            advanceUntilIdle()

            assertTrue(repo.taskMutations.isEmpty())
            assertFalse(viewModel.uiState.value.saved)
            assertEquals("Offline draft", viewModel.uiState.value.title)
            assertTrue(viewModel.uiState.value.isDirty)

            repo.setOnline(true)
            advanceUntilIdle()
            viewModel.save()
            advanceUntilIdle()

            assertEquals(1, repo.taskMutations.size)
            assertTrue(viewModel.uiState.value.saved)
        }

    @Test
    fun staleEditConflictReloadsTaskAndExplainsConflictWhilePreservingDraft() =
        runTest {
            val original = task(title = "Original")
            val error =
                OrbitError.Validation(
                    message = "Task changed on the server",
                    serverCode = OrbitErrorCodes.TASK_STATUS_INVALID,
                )
            val repo =
                FakeWorkspaceRepository(tasks = listOf(original)).apply {
                    onMutate = { AppResult.Failure(error) }
                    onRefreshTask = {
                        setTasks(
                            listOf(
                                original.copy(
                                    title = "Server title",
                                    status = TaskStatus.Completed,
                                ),
                            ),
                        )
                        AppResult.Success(Unit)
                    }
                }
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            viewModel.onTitleChange("My edit")

            viewModel.save()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals(listOf("t1"), repo.refreshedTaskIds)
            assertTrue(state.conflict)
            assertEquals(error, state.error)
            assertFalse(state.saved)
            assertFalse(state.isSaving)
            assertEquals("My edit", state.title)
            assertTrue(state.isDirty)
        }

    @Test
    fun dirtyBackRequiresConfirmationWhilePristineBackClosesDirectly() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val pristine = TaskEditorViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            pristine.onBackRequested()
            assertTrue(pristine.uiState.value.closed)
            assertFalse(pristine.uiState.value.showDiscardDialog)

            val original = task(title = "Original")
            repo.setTasks(listOf(original))
            val dirty = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            dirty.onTitleChange("Changed")
            dirty.onBackRequested()

            val prompted = dirty.uiState.value
            assertTrue(prompted.showDiscardDialog)
            assertFalse(prompted.closed)
            assertEquals("Changed", prompted.title)

            dirty.dismissDiscard()
            val dismissed = dirty.uiState.value
            assertFalse(dismissed.showDiscardDialog)
            assertFalse(dismissed.closed)
            assertEquals("Changed", dismissed.title)
            assertTrue(dismissed.isDirty)

            dirty.onBackRequested()
            dirty.confirmDiscard()
            val discarded = dirty.uiState.value
            assertTrue(discarded.closed)
            assertFalse(discarded.showDiscardDialog)
            assertFalse(discarded.isDirty)
            assertEquals(original.title, discarded.title)
        }

    @Test
    fun successfulSaveClearsDirtySoBackDoesNotPrompt() =
        runTest {
            val repo = FakeWorkspaceRepository(tasks = listOf(task(title = "Original")))
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            viewModel.onTitleChange("Updated")
            viewModel.save()
            advanceUntilIdle()

            viewModel.onBackRequested()

            assertTrue(viewModel.uiState.value.closed)
            assertFalse(viewModel.uiState.value.showDiscardDialog)
        }

    @Test
    fun createDraftAndPrefillSurviveViewModelRecreation() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                    projects = listOf(project("p1", ProjectStatus.Active)),
                )
            val savedState =
                SavedStateHandle(
                    mapOf(
                        "day" to "2026-12-31",
                        "categoryId" to "c1",
                        "projectId" to "p1",
                    ),
                )
            val original = TaskEditorViewModel(repo, savedState)
            advanceUntilIdle()
            val start = Instant.parse("2026-12-31T01:00:00Z")
            original.onTitleChange("Draft title")
            original.onDescriptionChange("Draft description")
            original.onPriorityChange(Priority.High)
            original.onStartDateChange(start)

            val restored = TaskEditorViewModel(repo, savedState)
            advanceUntilIdle()

            val state = restored.uiState.value
            assertEquals("Draft title", state.title)
            assertEquals("Draft description", state.description)
            assertEquals(Priority.High, state.priority)
            assertEquals("c1", state.categoryId)
            assertEquals("p1", state.projectId)
            assertEquals(start, state.startDate)
            assertEquals(LocalDate.parse("2026-12-31").atStartOfDay(zone).toInstant(), state.dueDate)
            assertTrue(state.isDirty)
        }

    @Test
    fun editDraftSurvivesViewModelRecreation() =
        runTest {
            val repo = FakeWorkspaceRepository(tasks = listOf(task(title = "Original")))
            val savedState = SavedStateHandle(mapOf("id" to "t1"))
            val original = TaskEditorViewModel(repo, savedState)
            advanceUntilIdle()
            original.onTitleChange("Edited draft")
            original.onDescriptionChange("Edited description")
            original.onPriorityChange(Priority.Low)

            val restored = TaskEditorViewModel(repo, savedState)
            advanceUntilIdle()

            val state = restored.uiState.value
            assertEquals("t1", state.taskId)
            assertEquals("Edited draft", state.title)
            assertEquals("Edited description", state.description)
            assertEquals(Priority.Low, state.priority)
            assertTrue(state.isDirty)
        }

    @Test
    fun delayedParentPrefillDoesNotWipeTypedTitleAndDetails() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    categories = listOf(defaultCategory(), category("c1", "Work")),
                    projects = listOf(project("p1", ProjectStatus.Active)),
                ).apply {
                    setSnapshotMeta { it.copy(loaded = false) }
                }
            val viewModel =
                TaskEditorViewModel(
                    repo,
                    SavedStateHandle(
                        mapOf(
                            "categoryId" to "c1",
                            "projectId" to "p1",
                        ),
                    ),
                )
            advanceUntilIdle()

            viewModel.onTitleChange("Typed title")
            viewModel.onDescriptionChange("Typed details")

            repo.setSnapshotMeta { it.copy(loaded = true) }
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals("Typed title", state.title)
            assertEquals("Typed details", state.description)
            assertTrue(state.isDirty)
        }

    @Test
    fun newerTaskSnapshotDoesNotSilentlyRebaseDirtyEdit() =
        runTest {
            val original = task(title = "Original")
            val repo = FakeWorkspaceRepository(tasks = listOf(original))
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()
            viewModel.onTitleChange("My edit")

            repo.setTasks(listOf(original.copy(title = "Server title")))
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertEquals("My edit", state.title)
            if (!state.conflict) {
                viewModel.save()
                advanceUntilIdle()
                val edit = repo.taskMutations.single() as TaskChange.Edit
                assertEquals(original, edit.before)
            }
        }

    @Test
    fun transientRefreshFailureThenSuccessClearsEditorError() =
        runTest {
            val repo = FakeWorkspaceRepository(tasks = listOf(task(title = "Original")))
            var attempts = 0
            repo.onRefreshTask = {
                attempts += 1
                if (attempts == 1) {
                    AppResult.Failure(OrbitError.Network("Offline"))
                } else {
                    AppResult.Success(Unit)
                }
            }
            val viewModel = TaskEditorViewModel(repo, SavedStateHandle(mapOf("id" to "t1")))
            advanceUntilIdle()

            viewModel.refresh()
            advanceUntilIdle()
            assertEquals(OrbitError.Network("Offline"), viewModel.uiState.value.error)

            viewModel.refresh()
            advanceUntilIdle()
            assertNull(viewModel.uiState.value.error)
            assertEquals(2, attempts)
        }

    @Test
    fun typedRoutesExposeExpectedFields() {
        val create = TaskEditorRoute()
        assertNull(create.id)
        assertNull(create.day)
        assertNull(create.categoryId)
        assertNull(create.projectId)

        val editor = TaskEditorRoute(id = "t1", day = "2026-12-31", categoryId = "c1", projectId = "p1")
        assertEquals("t1", editor.id)
        assertEquals("2026-12-31", editor.day)
        assertEquals("c1", editor.categoryId)
        assertEquals("p1", editor.projectId)

        assertEquals("t1", TaskDetailRoute("t1").id)
    }

    private fun task(
        id: String = "t1",
        title: String = "Task",
        description: String? = null,
        status: TaskStatus = TaskStatus.InProgress,
        priority: Priority = Priority.Medium,
        categoryId: String? = null,
        projectId: String? = null,
        startDate: Instant? = null,
        dueDate: Instant? = null,
    ): Task =
        Task(
            id = id,
            title = title,
            description = description,
            status = status,
            priority = priority,
            categoryId = categoryId,
            projectId = projectId,
            startDate = startDate,
            dueDate = dueDate,
        )

    private fun category(
        id: String,
        name: String,
    ): Category = Category(id = id, name = name)

    private fun defaultCategory(): Category = category("default", "Uncategorized")

    private fun project(
        id: String,
        status: ProjectStatus,
    ): Project = Project(id = id, name = id, status = status)
}
