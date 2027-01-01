package click.orbittodo.android.core.data

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

class ProjectLifecycleParentMutationTest : MutationWorkspaceFixture() {
    @Test
    fun projectCompletionSeparatesEligibilityFromRateAndSupportsReopen() =
        runBoundedTest {
            val mixedSummary =
                ProjectSummary(
                    totalTasks = 2,
                    finishedTasks = 2,
                    completedTasks = 1,
                    givenUpTasks = 1,
                    canComplete = true,
                    completionRate = 50,
                )
            val projects = ConcurrentHashMap<String, Project>()
            projects["proj-1"] = sampleProject(id = "proj-1", name = "Mixed", summary = mixedSummary)
            remote.projects = { projects.values.sortedBy { it.id } }

            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            remote.applyParent = { change ->
                val statusChange = change as ParentChange.SetProjectStatus
                if (statusChange.status == ProjectStatus.Completed) {
                    started.complete(Unit)
                    release.await()
                }
                val currentProject = requireNotNull(projects[statusChange.id])
                projects[statusChange.id] = currentProject.copy(status = statusChange.status)
            }

            val projectsObserver = ActiveObserver(this, repository.observeProjects())
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                val loaded =
                    requireNotNull(
                        withTimeout(TIMEOUT_MS) {
                            repository.observeProjects().first { it.value?.size == 1 }
                        }.value,
                    ).single()
                assertTrue(loaded.summary.canComplete)
                assertEquals(50, loaded.summary.completionRate)

                val complete =
                    async {
                        repository.mutateParent(ParentChange.SetProjectStatus("proj-1", ProjectStatus.Completed))
                    }
                withTimeout(TIMEOUT_MS) { started.await() }
                projectsObserver.await { it.project("proj-1")?.status == ProjectStatus.Active }

                release.complete(Unit)
                assertTrue(complete.awaitWithinTimeout() is AppResult.Success)
                projectsObserver.await { it.project("proj-1")?.status == ProjectStatus.Completed }

                assertTrue(
                    repository.mutateParent(ParentChange.SetProjectStatus("proj-1", ProjectStatus.Active))
                        is AppResult.Success,
                )
                projectsObserver.await { it.project("proj-1")?.status == ProjectStatus.Active }
            } finally {
                projectsObserver.cancel()
            }
        }

    @Test
    fun rejectedStaleProjectCompletionRefreshesEligibilitySummary() =
        runBoundedTest {
            val staleSummary =
                ProjectSummary(
                    totalTasks = 1,
                    finishedTasks = 1,
                    completedTasks = 1,
                    canComplete = true,
                    completionRate = 100,
                )
            val updatedSummary =
                ProjectSummary(
                    totalTasks = 2,
                    finishedTasks = 1,
                    inProgressTasks = 1,
                    completedTasks = 1,
                    canComplete = false,
                    completionRate = 50,
                )
            var currentProject = sampleProject(id = "proj-1", name = "Launch", summary = staleSummary)
            remote.projects = { listOf(currentProject) }
            remote.applyParent = {
                currentProject = currentProject.copy(summary = updatedSummary)
                throw httpException(
                    422,
                    """{"code":"${OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED}","message":"Incomplete tasks"}""",
                )
            }

            val projectsObserver = ActiveObserver(this, repository.observeProjects())
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                projectsObserver.await { it.project("proj-1")?.summary?.canComplete == true }

                val result =
                    repository.mutateParent(ParentChange.SetProjectStatus("proj-1", ProjectStatus.Completed))
                assertTrue(result is AppResult.Failure)
                assertEquals(
                    OrbitErrorCodes.PROJECT_CANNOT_BE_COMPLETED,
                    (result as AppResult.Failure).error.serverCode,
                )

                val refreshedSnapshot =
                    projectsObserver.await { snap ->
                        val p = snap.project("proj-1")
                        p != null && p.status == ProjectStatus.Active && !p.summary.canComplete
                    }
                val refreshed = requireNotNull(refreshedSnapshot.project("proj-1"))
                assertEquals(50, refreshed.summary.completionRate)
                assertFalse(refreshed.summary.canComplete)
            } finally {
                projectsObserver.cancel()
            }
        }

    @Test
    fun completedProjectRejectsNewAssignmentsButPreservesExistingLink() =
        runBoundedTest {
            val completedProject =
                sampleProject(
                    id = "proj-done",
                    name = "Archived",
                    status = ProjectStatus.Completed,
                )
            val linkedTask = sampleTask(id = "task-linked", title = "Linked", projectId = "proj-done")
            val freeTask = sampleTask(id = "task-free", title = "Free", projectId = null)
            val tasks = serverTaskStore(linkedTask, freeTask)
            remote.projects = { listOf(completedProject) }
            installTaskReads(tasks)

            val taskCalls = AtomicInteger(0)
            remote.applyTask = { change ->
                taskCalls.incrementAndGet()
                val edit = change as TaskChange.Edit
                val updated = edit.before.copy(title = edit.after.title, projectId = edit.after.projectId)
                tasks[updated.id] = updated
                updated
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                listObserver.await { it.value?.size == 2 }

                assertTrue(
                    repository.mutate(
                        TaskChange.Create(TaskDraft(title = "New", projectId = "proj-done")),
                    ) is AppResult.Failure,
                )
                assertTrue(
                    repository.mutate(
                        TaskChange.Edit("task-free", freeTask, freeTask.toDraft().copy(projectId = "proj-done")),
                    ) is AppResult.Failure,
                )
                assertEquals(0, taskCalls.get())

                val preservedEdit =
                    repository.mutate(
                        TaskChange.Edit(
                            "task-linked",
                            linkedTask,
                            linkedTask.toDraft().copy(title = "Linked Updated"),
                        ),
                    )
                assertTrue(preservedEdit is AppResult.Success)
                assertEquals(1, taskCalls.get())
                listObserver.await { snap ->
                    snap.value?.find { it.id == "task-linked" }
                        ?.let { it.title == "Linked Updated" && it.projectId == "proj-done" } == true
                }
            } finally {
                listObserver.cancel()
            }
        }

    @Test
    fun concurrentTaskEditAndProjectDeleteConvergeWithoutLosingTask() =
        runBoundedTest {
            val projects = ConcurrentHashMap<String, Project>()
            projects["proj-1"] = sampleProject(id = "proj-1", name = "Launch")
            val task = sampleTask(id = "task-1", title = "Alpha", projectId = "proj-1")
            val tasks = serverTaskStore(task)

            remote.projects = { projects.values.sortedBy { it.id } }
            installTaskReads(tasks)

            val editStarted = CompletableDeferred<Unit>()
            val editRelease = CompletableDeferred<Unit>()
            remote.applyTask = { change ->
                val edit = change as TaskChange.Edit
                editStarted.complete(Unit)
                editRelease.await()
                val currentTask = requireNotNull(tasks[edit.id])
                val updated = currentTask.copy(title = edit.after.title)
                tasks[updated.id] = updated
                updated
            }
            remote.applyParent = {
                projects.remove("proj-1")
                tasks["task-1"] = requireNotNull(tasks["task-1"]).copy(projectId = null)
            }

            val projectsObserver = ActiveObserver(this, repository.observeProjects())
            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val detailObserver = ActiveObserver(this, repository.observeTask("task-1"))
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                projectsObserver.await { it.value?.map(Project::id) == listOf("proj-1") }
                listObserver.await { it.value?.singleOrNull()?.projectId == "proj-1" }

                val editJob =
                    async {
                        repository.mutate(
                            TaskChange.Edit("task-1", task, task.toDraft().copy(title = "Alpha v2")),
                        )
                    }
                withTimeout(TIMEOUT_MS) { editStarted.await() }

                val deleteJob = async { repository.mutateParent(ParentChange.DeleteProject("proj-1")) }
                yield()
                editRelease.complete(Unit)

                assertTrue(editJob.awaitWithinTimeout() is AppResult.Success)
                assertTrue(deleteJob.awaitWithinTimeout() is AppResult.Success)

                projectsObserver.await { it.value == emptyList<Project>() }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.title == "Alpha v2" && it.projectId == null } == true &&
                        snap.pendingIds.isEmpty()
                }
                val detail = detailObserver.await { it.value?.title == "Alpha v2" && it.value?.projectId == null }
                assertNull(detail.value?.projectId)
            } finally {
                projectsObserver.cancel()
                listObserver.cancel()
                detailObserver.cancel()
            }
        }

    @Test
    fun olderParentReadCannotOverwriteConfirmedParentMutation() =
        runBoundedTest {
            val original = Category(id = "cat-1", name = "Old Name")
            val updated = Category(id = "cat-1", name = "New Name")
            val categories = ConcurrentHashMap<String, Category>()
            categories[original.id] = original

            val readCalls = AtomicInteger(0)
            val slowReadStarted = CompletableDeferred<Unit>()
            val releaseSlowRead = CompletableDeferred<Unit>()
            remote.categories = {
                if (readCalls.incrementAndGet() == 2) {
                    slowReadStarted.complete(Unit)
                    releaseSlowRead.await()
                    listOf(original)
                } else {
                    categories.values.sortedBy { it.id }
                }
            }
            remote.applyParent = {
                categories[updated.id] = updated
            }

            val categoriesObserver = ActiveObserver(this, repository.observeCategories())
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                categoriesObserver.await { it.categoryName("cat-1") == "Old Name" }

                val slowRefresh = async { repository.refreshParents() }
                withTimeout(TIMEOUT_MS) { slowReadStarted.await() }

                assertTrue(
                    repository.mutateParent(
                        ParentChange.EditCategory("cat-1", CategoryDraft(name = "New Name")),
                    ) is AppResult.Success,
                )
                categoriesObserver.await { it.categoryName("cat-1") == "New Name" }

                releaseSlowRead.complete(Unit)
                slowRefresh.awaitWithinTimeout()

                val latest =
                    withTimeout(TIMEOUT_MS) {
                        repository.observeCategories().first { it.value != null }
                    }
                assertEquals("New Name", latest.categoryName("cat-1"))
            } finally {
                categoriesObserver.cancel()
            }
        }

    @Test
    fun offlineRefusesParentMutationsWithoutCallingRemote() =
        runBoundedTest {
            val work = Category(id = "cat-work", name = "Work")
            val project =
                sampleProject(
                    id = "proj-1",
                    name = "Launch",
                    summary = ProjectSummary(totalTasks = 1, finishedTasks = 1, completedTasks = 1, canComplete = true),
                )
            remote.categories = { listOf(work) }
            remote.projects = { listOf(project) }

            val applyCalls = AtomicInteger(0)
            remote.applyParent = { applyCalls.incrementAndGet() }

            val categoriesObserver = ActiveObserver(this, repository.observeCategories())
            val projectsObserver = ActiveObserver(this, repository.observeProjects())
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                categoriesObserver.await { it.value == listOf(work) }
                projectsObserver.await { it.value == listOf(project) }

                online.value = false
                withTimeout(TIMEOUT_MS) { repository.online.first { !it } }

                assertTrue(
                    repository.mutateParent(ParentChange.CreateCategory(CategoryDraft(name = "New")))
                        is AppResult.Failure,
                )
                assertTrue(
                    repository.mutateParent(ParentChange.EditCategory("cat-work", CategoryDraft(name = "Edited")))
                        is AppResult.Failure,
                )
                assertTrue(repository.mutateParent(ParentChange.DeleteCategory("cat-work")) is AppResult.Failure)
                assertTrue(
                    repository.mutateParent(ParentChange.CreateProject(ProjectDraft(name = "New", color = "#112233")))
                        is AppResult.Failure,
                )
                assertTrue(
                    repository.mutateParent(ParentChange.SetProjectStatus("proj-1", ProjectStatus.Completed))
                        is AppResult.Failure,
                )
                assertTrue(repository.mutateParent(ParentChange.DeleteProject("proj-1")) is AppResult.Failure)

                assertEquals(0, applyCalls.get())
                categoriesObserver.await { it.value == listOf(work) }
                projectsObserver.await { it.value == listOf(project) }
            } finally {
                categoriesObserver.cancel()
                projectsObserver.cancel()
            }
        }
}
