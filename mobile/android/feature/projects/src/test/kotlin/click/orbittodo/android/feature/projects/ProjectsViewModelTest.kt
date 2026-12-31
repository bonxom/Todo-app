package click.orbittodo.android.feature.projects

import androidx.lifecycle.SavedStateHandle
import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.testing.FakeWorkspaceRepository
import click.orbittodo.android.core.testing.MainDispatcherRule
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ProjectsViewModelTest {
    @get:Rule
    val mainDispatcherRule = MainDispatcherRule()

    @Test
    fun listShowsServerSummaryColorAndActiveOnlyAssignments() =
        runTest {
            val active = project("p1", "Launch", color = "#336699")
            val completed = project("p2", "Archive", status = ProjectStatus.Completed)
            val repo = FakeWorkspaceRepository(projects = listOf(active, completed))

            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.initialLoading)
            assertEquals(listOf("p1", "p2"), state.projects.map(Project::id))
            assertEquals("#336699", state.projects.first().color)
            assertEquals(listOf("p1"), state.assignableProjects.map(Project::id))
            assertTrue(state.canCreateTask)
            assertEquals(1, repo.refreshParentsCount)
        }

    @Test
    fun emptySummaryIsNotCompletable() =
        runTest {
            val empty =
                project(
                    "p1",
                    "Empty",
                    summary = ProjectSummary(totalTasks = 0, canComplete = false, completionRate = 0),
                )
            val repo = FakeWorkspaceRepository(projects = listOf(empty))
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            assertFalse(viewModel.canComplete("p1"))
            assertEquals(0, viewModel.uiState.value.projects.single().summary.completionRate)
        }

    @Test
    fun staleEligibilityRejectedByServerRefreshesSummary() =
        runTest {
            val stale =
                project(
                    "p1",
                    "Launch",
                    summary = ProjectSummary(totalTasks = 1, finishedTasks = 1, completedTasks = 1, canComplete = true),
                )
            val repo = FakeWorkspaceRepository(projects = listOf(stale))
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            assertTrue(viewModel.canComplete("p1"))
            val rejected =
                OrbitError.Validation(
                    message = "Cannot complete",
                    serverCode = OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED,
                )
            repo.onMutateParent = {
                repo.setProjects(
                    listOf(
                        stale.copy(
                            summary =
                                ProjectSummary(
                                    totalTasks = 2,
                                    finishedTasks = 1,
                                    inProgressTasks = 1,
                                    completedTasks = 1,
                                    canComplete = false,
                                    completionRate = 50,
                                ),
                        ),
                    ),
                )
                AppResult.Failure(rejected)
            }

            viewModel.onComplete("p1")
            advanceUntilIdle()

            val refreshed = viewModel.uiState.value.projects.single()
            assertEquals(50, refreshed.summary.completionRate)
            assertFalse(refreshed.summary.canComplete)
            assertEquals(rejected, viewModel.uiState.value.bannerError)
            assertTrue(repo.refreshedProjectIds.contains("p1"))
        }

    @Test
    fun fiftyPercentProjectQualifiesWhenServerSaysCanComplete() =
        runTest {
            val summary =
                ProjectSummary(
                    totalTasks = 2,
                    finishedTasks = 2,
                    completedTasks = 1,
                    givenUpTasks = 1,
                    canComplete = true,
                    completionRate = 50,
                )
            val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Mixed", summary = summary)))
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            val listed = viewModel.uiState.value.projects.single()
            assertTrue(listed.summary.canComplete)
            assertEquals(50, listed.summary.completionRate)
            assertTrue(viewModel.canComplete("p1"))

            viewModel.onComplete("p1")
            advanceUntilIdle()

            val mutation = repo.parentMutations.single() as ParentChange.SetProjectStatus
            assertEquals("p1", mutation.id)
            assertEquals(ProjectStatus.Completed, mutation.status)
            assertEquals(ProjectStatus.Completed, viewModel.uiState.value.projects.single().status)
        }

    @Test
    fun activeRequiresEligibilityAndCompletedOffersReopen() =
        runTest {
            val ineligible = project("p1", "Draft", summary = ProjectSummary(totalTasks = 1, canComplete = false))
            val completed = project("p2", "Done", status = ProjectStatus.Completed)
            val repo = FakeWorkspaceRepository(projects = listOf(ineligible, completed))
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            assertFalse(viewModel.canComplete("p1"))
            assertFalse(viewModel.canComplete("p2"))
            assertFalse(viewModel.canReopen("p1"))
            assertTrue(viewModel.canReopen("p2"))

            viewModel.onReopen("p2")
            advanceUntilIdle()

            val mutation = repo.parentMutations.single() as ParentChange.SetProjectStatus
            assertEquals("p2", mutation.id)
            assertEquals(ProjectStatus.Active, mutation.status)
            assertEquals(ProjectStatus.Active, viewModel.uiState.value.projects.last().status)
        }

    @Test
    fun completedProjectContextCannotCreateLinkedTask() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    projects = listOf(project("p1", "Done", status = ProjectStatus.Completed)),
                )
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onProjectSelected("p1")
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.detail.canCreateTask)
        }

    @Test
    fun createEditorTrimsNameAndSubmitsColorAndDescription() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.openCreateEditor()
            viewModel.onEditorNameChange("  Launch  ")
            viewModel.onEditorDescriptionChange("Q1 work")
            viewModel.onEditorColorChange("#AbCdEf")
            viewModel.onEditorSubmit()
            advanceUntilIdle()

            val change = repo.parentMutations.single() as ParentChange.CreateProject
            assertEquals("Launch", change.draft.name)
            assertEquals("Q1 work", change.draft.description)
            assertEquals("#AbCdEf", change.draft.color)
            assertFalse(viewModel.uiState.value.editor.isOpen)
            assertEquals(listOf("Launch"), viewModel.uiState.value.projects.map(Project::name))
        }

    @Test
    fun invalidColorStaysInlineAndPreservesEditableDraft() =
        runTest {
            val repo = FakeWorkspaceRepository()
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.openCreateEditor()
            viewModel.onEditorNameChange("Launch")
            viewModel.onEditorColorChange("blue")
            viewModel.onEditorSubmit()
            advanceUntilIdle()

            val editor = viewModel.uiState.value.editor
            assertTrue(editor.isOpen)
            assertFalse(editor.isSubmitting)
            assertNotNull(editor.colorErrorRes)
            assertEquals("blue", editor.color)
            assertEquals("Launch", editor.name)
            assertTrue(repo.parentMutations.isEmpty())
        }

    @Test
    fun duplicateNameShowsInlineErrorAndKeepsDraft() =
        runTest {
            val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Launch")))
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.openCreateEditor()
            viewModel.onEditorNameChange("launch")
            viewModel.onEditorSubmit()
            advanceUntilIdle()

            val editor = viewModel.uiState.value.editor
            assertTrue(editor.isOpen)
            assertFalse(editor.isSubmitting)
            assertNotNull(editor.nameErrorText)
            assertEquals("launch", editor.name)
        }

    @Test
    fun nonDuplicateSaveFailureShowsEditorErrorRetainsDraftAndAllowsRetry() =
        runTest {
            var attempts = 0
            val repo =
                FakeWorkspaceRepository(projects = listOf(project("p1", "Launch"))).apply {
                    onMutateParent = { change ->
                        attempts += 1
                        if (attempts == 1) {
                            AppResult.Failure(OrbitError.Network("Offline"))
                        } else {
                            val draft = (change as ParentChange.EditProject).draft
                            setProjects(
                                listOf(
                                    project(
                                        "p1",
                                        draft.name,
                                        description = draft.description,
                                        color = draft.color,
                                    ),
                                ),
                            )
                            AppResult.Success(Unit)
                        }
                    }
                }
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.openEditEditor("p1")
            viewModel.onEditorNameChange("Launch v2")
            viewModel.onEditorDescriptionChange("Draft description")
            viewModel.onEditorSubmit()
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertTrue(failed.editor.isOpen)
            assertFalse(failed.editor.isSubmitting)
            assertEquals("Launch v2", failed.editor.name)
            assertEquals("Draft description", failed.editor.description)
            assertNull(failed.editor.nameErrorRes)
            assertEquals(listOf("Launch"), failed.projects.map(Project::name))

            viewModel.onEditorSubmit()
            advanceUntilIdle()

            val retried = viewModel.uiState.value
            assertFalse(retried.editor.isOpen)
            assertEquals("Launch v2", retried.projects.single().name)
            assertEquals(2, repo.parentMutations.size)
        }

    @Test
    fun pendingDeleteBlocksOpeningEditUntilResolved() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(projects = listOf(project("p1", "Launch"))).apply {
                    onMutateParent = { gate.await() }
                }
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onRequestDelete("p1")
            viewModel.onConfirmDelete()
            advanceUntilIdle()
            assertTrue(viewModel.uiState.value.pendingProjectIds.contains("p1"))

            viewModel.openEditEditor("p1")
            assertFalse(viewModel.uiState.value.editor.isOpen)

            gate.complete(AppResult.Failure(OrbitError.Network("Offline")))
            advanceUntilIdle()
            assertFalse(viewModel.uiState.value.pendingProjectIds.contains("p1"))

            viewModel.openEditEditor("p1")
            assertTrue(viewModel.uiState.value.editor.isOpen)
            assertEquals("p1", viewModel.uiState.value.editor.projectId)
        }

    @Test
    fun editSeedsFieldsAndClearingDescriptionSendsEmptyString() =
        runTest {
            val existing = project("p1", "Launch", description = "Old", color = "#112233")
            val repo = FakeWorkspaceRepository(projects = listOf(existing))
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.openEditEditor("p1")
            val seeded = viewModel.uiState.value.editor
            assertEquals("p1", seeded.projectId)
            assertEquals("Launch", seeded.name)
            assertEquals("Old", seeded.description)
            assertEquals("#112233", seeded.color)

            viewModel.onEditorDescriptionChange("")
            viewModel.onEditorColorChange("#445566")
            viewModel.onEditorSubmit()
            advanceUntilIdle()

            val edit = repo.parentMutations.single() as ParentChange.EditProject
            assertEquals("p1", edit.id)
            assertEquals("Launch", edit.draft.name)
            assertEquals("", edit.draft.description)
            assertEquals("#445566", edit.draft.color)
        }

    @Test
    fun deleteRequiresConfirmationThenRemovesProject() =
        runTest {
            val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Launch")))
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onRequestDelete("p1")
            assertTrue(viewModel.uiState.value.showDeleteDialog)
            assertTrue(repo.parentMutations.isEmpty())

            viewModel.onDismissDeleteDialog()
            assertFalse(viewModel.uiState.value.showDeleteDialog)
            assertTrue(repo.parentMutations.isEmpty())

            viewModel.onRequestDelete("p1")
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            val delete = repo.parentMutations.single() as ParentChange.DeleteProject
            assertEquals("p1", delete.id)
            assertFalse(viewModel.uiState.value.showDeleteDialog)
            assertTrue(viewModel.uiState.value.projects.isEmpty())
        }

    @Test
    fun deletingProjectUnlinksTasksWithoutDeletingThem() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(task("t1", projectId = "p1"), task("t2", projectId = null)),
                    projects = listOf(project("p1", "Launch")),
                )
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onRequestDelete("p1")
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            assertEquals(listOf("t1", "t2"), repo.tasksState.value.map(Task::id))
            assertNull(repo.tasksState.value.first { it.id == "t1" }.projectId)
            assertNull(repo.tasksState.value.first { it.id == "t2" }.projectId)
        }

    @Test
    fun selectingProjectQueriesOnlyThatProjectAndShowsServerSummarySeparately() =
        runTest {
            val summary =
                ProjectSummary(
                    totalTasks = 10,
                    finishedTasks = 6,
                    completedTasks = 5,
                    completionRate = 50,
                    canComplete = true,
                )
            val repo =
                FakeWorkspaceRepository(
                    tasks =
                        listOf(
                            task("t1", projectId = "p1"),
                            task("t2", projectId = "p2"),
                            task("t3", projectId = "p1"),
                        ),
                    projects = listOf(project("p1", "Launch", summary = summary), project("p2", "Other")),
                )
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            repo.refreshedQueries.clear()

            viewModel.onProjectSelected("p1")
            advanceUntilIdle()

            val detail = viewModel.uiState.value.detail
            assertEquals("p1", detail.projectId)
            assertEquals(TaskQuery(projectId = "p1"), detail.taskQuery)
            assertEquals(listOf("t1", "t3"), detail.tasks.map(Task::id))
            assertEquals(summary, detail.project?.summary)
            assertEquals(TaskQuery(projectId = "p1"), repo.refreshedQueries.single())
        }

    @Test
    fun deletingSelectedProjectResetsDetailFilterAndExitsDetail() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(task("t1", projectId = "p1"), task("t2", projectId = "p2")),
                    projects = listOf(project("p1", "Launch"), project("p2", "Other")),
                )
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onProjectSelected("p1")
            advanceUntilIdle()

            viewModel.onRequestDelete("p1")
            viewModel.onConfirmDelete()
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertNull(state.detail.projectId)
            assertNull(state.detail.project)
            assertEquals(TaskQuery(), state.detail.taskQuery)
            assertTrue(state.detail.tasks.isEmpty())
            assertEquals(listOf("p2"), state.projects.map(Project::id))
        }

    @Test
    fun leavingDetailResetsQueryAndKeepsListSelectionClear() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(task("t1", projectId = "p1")),
                    projects = listOf(project("p1", "Launch")),
                )
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()
            viewModel.onProjectSelected("p1")
            advanceUntilIdle()
            assertNotNull(viewModel.uiState.value.detail.project)

            viewModel.onBackFromDetail()

            val state = viewModel.uiState.value
            assertNull(state.detail.projectId)
            assertNull(state.detail.project)
            assertEquals(TaskQuery(), state.detail.taskQuery)
            assertTrue(state.detail.tasks.isEmpty())
        }

    @Test
    fun initialRefreshFailureShowsRetryAndRetryRecovers() =
        runTest {
            val repo =
                FakeWorkspaceRepository(projects = listOf(project("p1", "Launch"))).apply {
                    setSnapshotMeta { it.copy(loaded = false, loading = true, syncedAt = null) }
                }
            repo.refreshParentsError = OrbitError.Network("Offline")
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            val failed = viewModel.uiState.value
            assertFalse(failed.initialLoading)
            assertEquals(OrbitError.Network("Offline"), failed.error)
            assertTrue(failed.projects.isEmpty())

            repo.refreshParentsError = null
            repo.setSnapshotMeta { it.copy(loaded = true, loading = false, syncedAt = 42L) }
            viewModel.onRetry()
            advanceUntilIdle()

            val recovered = viewModel.uiState.value
            assertNull(recovered.error)
            assertEquals(listOf("p1"), recovered.projects.map(Project::id))
            assertEquals(2, repo.refreshParentsCount)
        }

    @Test
    fun offlineIsReadOnlyAndExplainsDisabledWrites() =
        runTest {
            val repo =
                FakeWorkspaceRepository(
                    tasks = listOf(task("t1", projectId = "p1")),
                    projects = listOf(project("p1", "Launch")),
                )
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            repo.setOnline(false)
            advanceUntilIdle()

            val state = viewModel.uiState.value
            assertFalse(state.canWrite)
            assertFalse(state.canCreateTask)
            viewModel.onComplete("p1")
            viewModel.openCreateEditor()
            viewModel.onEditorNameChange("Offline")
            viewModel.onEditorSubmit()
            advanceUntilIdle()
            assertTrue(repo.parentMutations.isEmpty())
            assertFalse(viewModel.uiState.value.editor.isSubmitting)
        }

    @Test
    fun doubleSubmissionOfCompletionIsGuardedAndPendingStateClears() =
        runTest {
            val gate = CompletableDeferred<AppResult<Unit>>()
            val repo =
                FakeWorkspaceRepository(projects = listOf(project("p1", "Launch"))).apply {
                    onMutateParent = { gate.await() }
                }
            val viewModel = ProjectsViewModel(repo, SavedStateHandle())
            advanceUntilIdle()

            viewModel.onComplete("p1")
            viewModel.onComplete("p1")
            advanceUntilIdle()

            assertEquals(1, repo.parentMutations.size)
            assertTrue(viewModel.uiState.value.pendingProjectIds.contains("p1"))

            gate.complete(AppResult.Success(Unit))
            advanceUntilIdle()

            assertFalse(viewModel.uiState.value.pendingProjectIds.contains("p1"))
        }

    @Test
    fun savedStateRestoresSelectedProjectAndEditorDraft() =
        runTest {
            val savedState = SavedStateHandle()
            val repo = FakeWorkspaceRepository(projects = listOf(project("p1", "Launch")))
            val original = ProjectsViewModel(repo, savedState)
            advanceUntilIdle()

            original.onProjectSelected("p1")
            advanceUntilIdle()
            original.openEditEditor("p1")
            original.onEditorNameChange("Launch v2")
            original.onEditorColorChange("#abcdef")

            val restored = ProjectsViewModel(repo, savedState)
            advanceUntilIdle()

            val state = restored.uiState.value
            assertEquals("p1", state.detail.projectId)
            assertTrue(state.editor.isOpen)
            assertEquals("p1", state.editor.projectId)
            assertEquals("Launch v2", state.editor.name)
            assertEquals("#abcdef", state.editor.color)
        }

    private fun project(
        id: String,
        name: String,
        description: String? = null,
        color: String? = "#112233",
        status: ProjectStatus = ProjectStatus.Active,
        summary: ProjectSummary = ProjectSummary(),
    ): Project =
        Project(
            id = id,
            name = name,
            description = description,
            color = color,
            status = status,
            summary = summary,
        )

    private fun task(
        id: String,
        title: String = id,
        projectId: String? = null,
        status: TaskStatus = TaskStatus.InProgress,
    ): Task =
        Task(
            id = id,
            title = title,
            projectId = projectId,
            status = status,
        )
}
