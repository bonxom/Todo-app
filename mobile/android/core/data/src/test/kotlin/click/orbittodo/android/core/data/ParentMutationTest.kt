package click.orbittodo.android.core.data

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.CategoryDraft
import click.orbittodo.android.core.model.DEFAULT_CATEGORY_NAME
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectDraft
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger

class ParentMutationTest : MutationWorkspaceFixture() {
    @Test
    fun protectedDefaultCategoryRejectsEditAndDeleteWithoutCallingRemote() =
        runBoundedTest {
            val defaultCategory = Category(id = "cat-default", name = DEFAULT_CATEGORY_NAME)
            val workCategory = Category(id = "cat-work", name = "Work")
            val applyCalls = AtomicInteger(0)
            remote.categories = { listOf(defaultCategory, workCategory) }
            remote.applyParent = { applyCalls.incrementAndGet() }

            val categoriesObserver = ActiveObserver(this, repository.observeCategories())
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                categoriesObserver.await { it.value?.size == 2 }

                val edit =
                    repository.mutateParent(
                        ParentChange.EditCategory("cat-default", CategoryDraft(name = "Renamed")),
                    )
                val delete = repository.mutateParent(ParentChange.DeleteCategory("cat-default"))

                assertTrue(edit is AppResult.Failure)
                assertTrue(delete is AppResult.Failure)
                assertEquals(0, applyCalls.get())
                categoriesObserver.await { snap ->
                    snap.value?.any { it.id == "cat-default" && it.name == DEFAULT_CATEGORY_NAME } == true
                }
            } finally {
                categoriesObserver.cancel()
            }
        }

    @Test
    fun parentWritesAwaitServerConfirmationAndLockDuplicateSubmissions() =
        runBoundedTest {
            val categories = ConcurrentHashMap<String, Category>()
            categories["cat-work"] = Category(id = "cat-work", name = "Work")
            remote.categories = { categories.values.sortedBy { it.id } }

            val calls = AtomicInteger(0)
            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            remote.applyParent = {
                calls.incrementAndGet()
                started.complete(Unit)
                release.await()
                categories["cat-work"] = Category(id = "cat-work", name = "Office")
            }

            val categoriesObserver = ActiveObserver(this, repository.observeCategories())
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                categoriesObserver.await { it.categoryName("cat-work") == "Work" }

                val first =
                    async {
                        repository.mutateParent(
                            ParentChange.EditCategory("cat-work", CategoryDraft(name = "Office")),
                        )
                    }
                withTimeout(TIMEOUT_MS) { started.await() }
                categoriesObserver.await { it.categoryName("cat-work") == "Work" }

                val duplicate =
                    repository.mutateParent(
                        ParentChange.EditCategory("cat-work", CategoryDraft(name = "Second Attempt")),
                    )
                assertTrue(duplicate is AppResult.Failure)
                assertEquals(1, calls.get())
                categoriesObserver.await { it.categoryName("cat-work") == "Work" }

                release.complete(Unit)
                assertTrue(first.awaitWithinTimeout() is AppResult.Success)
                categoriesObserver.await { it.categoryName("cat-work") == "Office" }
            } finally {
                categoriesObserver.cancel()
            }
        }

    @Test
    fun validationAndDuplicateParentErrorsPreserveConfirmedState() =
        runBoundedTest {
            val work = Category(id = "cat-work", name = "Work")
            val launch = sampleProject(id = "proj-1", name = "Launch")
            remote.categories = { listOf(work) }
            remote.projects = { listOf(launch) }

            val calls = AtomicInteger(0)
            remote.applyParent = { change ->
                calls.incrementAndGet()
                when (change) {
                    is ParentChange.CreateCategory ->
                        throw httpException(
                            409,
                            """{"code":"${OrbitErrorCodes.CATEGORY_NAME_EXISTED}","message":"Duplicate"}""",
                        )
                    is ParentChange.CreateProject ->
                        throw httpException(
                            409,
                            """{"code":"${OrbitErrorCodes.PROJECT_NAME_EXISTED}","message":"Duplicate"}""",
                        )
                    else -> error("Unexpected change")
                }
            }

            val categoriesObserver = ActiveObserver(this, repository.observeCategories())
            val projectsObserver = ActiveObserver(this, repository.observeProjects())
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                categoriesObserver.await { it.value == listOf(work) }
                projectsObserver.await { it.value == listOf(launch) }

                assertTrue(
                    repository.mutateParent(ParentChange.CreateCategory(CategoryDraft(name = "   ")))
                        is AppResult.Failure,
                )
                assertTrue(
                    repository.mutateParent(
                        ParentChange.CreateProject(ProjectDraft(name = "Bad Color", color = "blue")),
                    ) is AppResult.Failure,
                )
                assertEquals(0, calls.get())

                val dupCategory =
                    repository.mutateParent(ParentChange.CreateCategory(CategoryDraft(name = "Work")))
                val dupProject =
                    repository.mutateParent(
                        ParentChange.CreateProject(ProjectDraft(name = "Launch", color = "#112233")),
                    )

                assertTrue(dupCategory is AppResult.Failure)
                assertEquals(
                    OrbitErrorCodes.CATEGORY_NAME_EXISTED,
                    (dupCategory as AppResult.Failure).error.serverCode,
                )
                assertTrue(dupProject is AppResult.Failure)
                assertEquals(
                    OrbitErrorCodes.PROJECT_NAME_EXISTED,
                    (dupProject as AppResult.Failure).error.serverCode,
                )
                categoriesObserver.await { it.value == listOf(work) }
                projectsObserver.await { it.value == listOf(launch) }
            } finally {
                categoriesObserver.cancel()
                projectsObserver.cancel()
            }
        }

    @Test
    fun deleteCategoryReassignsTasksToDefaultWithoutDeletingThem() =
        runBoundedTest {
            val defaultCategory = Category(id = "cat-default", name = DEFAULT_CATEGORY_NAME)
            val workCategory = Category(id = "cat-work", name = "Work")
            val categories =
                ConcurrentHashMap(
                    mapOf(defaultCategory.id to defaultCategory, workCategory.id to workCategory),
                )
            val tasks = serverTaskStore(sampleTask(id = "task-1", title = "Office Task", categoryId = "cat-work"))

            remote.categories = { categories.values.sortedBy { it.id } }
            installTaskReads(tasks)

            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            remote.applyParent = {
                started.complete(Unit)
                release.await()
                categories.remove("cat-work")
                tasks["task-1"] = requireNotNull(tasks["task-1"]).copy(categoryId = "cat-default")
            }

            val categoryScope = TaskQuery(categoryId = "cat-work")
            val categoriesObserver = ActiveObserver(this, repository.observeCategories())
            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val categoryTasksObserver = ActiveObserver(this, repository.observeTasks(categoryScope))
            val detailObserver = ActiveObserver(this, repository.observeTask("task-1"))
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(categoryScope) is AppResult.Success)
                categoriesObserver.await { it.value?.size == 2 }
                categoryTasksObserver.await { it.value?.map(Task::id) == listOf("task-1") }

                val delete = async { repository.mutateParent(ParentChange.DeleteCategory("cat-work")) }
                withTimeout(TIMEOUT_MS) { started.await() }
                categoriesObserver.await { it.value?.any { c -> c.id == "cat-work" } == true }

                release.complete(Unit)
                assertTrue(delete.awaitWithinTimeout() is AppResult.Success)

                categoriesObserver.await { it.value?.map(Category::id) == listOf("cat-default") }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-1" && it.categoryId == "cat-default" } == true
                }
                detailObserver.await { it.value?.id == "task-1" && it.value?.categoryId == "cat-default" }
                categoryTasksObserver.await { it.value.orEmpty().isEmpty() }
            } finally {
                categoriesObserver.cancel()
                listObserver.cancel()
                categoryTasksObserver.cancel()
                detailObserver.cancel()
            }
        }

    @Test
    fun deleteCategoryWithMissingDefaultDoesNotSeedDefaultLocally() =
        runBoundedTest {
            val categories = ConcurrentHashMap<String, Category>()
            categories["cat-solo"] = Category(id = "cat-solo", name = "Solo")
            val tasks = serverTaskStore(sampleTask(id = "task-1", title = "Solo Task", categoryId = "cat-solo"))

            remote.categories = { categories.values.sortedBy { it.id } }
            installTaskReads(tasks)
            remote.applyParent = {
                categories.remove("cat-solo")
                tasks["task-1"] = requireNotNull(tasks["task-1"]).copy(categoryId = null)
            }

            val categoriesObserver = ActiveObserver(this, repository.observeCategories())
            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val detailObserver = ActiveObserver(this, repository.observeTask("task-1"))
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                categoriesObserver.await { it.value?.map(Category::id) == listOf("cat-solo") }

                assertTrue(repository.mutateParent(ParentChange.DeleteCategory("cat-solo")) is AppResult.Success)

                categoriesObserver.await { it.value == emptyList<Category>() }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-1" && it.categoryId == null } == true
                }
                detailObserver.await { it.value?.id == "task-1" && it.value?.categoryId == null }
            } finally {
                categoriesObserver.cancel()
                listObserver.cancel()
                detailObserver.cancel()
            }
        }

    @Test
    fun deleteProjectUnlinksTasksWithoutDeletingThem() =
        runBoundedTest {
            val projects = ConcurrentHashMap<String, Project>()
            projects["proj-1"] = sampleProject(id = "proj-1", name = "Launch")
            val tasks = serverTaskStore(sampleTask(id = "task-1", title = "Linked Task", projectId = "proj-1"))

            remote.projects = { projects.values.sortedBy { it.id } }
            installTaskReads(tasks)

            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Unit>()
            remote.applyParent = {
                started.complete(Unit)
                release.await()
                projects.remove("proj-1")
                tasks["task-1"] = requireNotNull(tasks["task-1"]).copy(projectId = null)
            }

            val projectScope = TaskQuery(projectId = "proj-1")
            val projectsObserver = ActiveObserver(this, repository.observeProjects())
            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val projectTasksObserver = ActiveObserver(this, repository.observeTasks(projectScope))
            val detailObserver = ActiveObserver(this, repository.observeTask("task-1"))
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(projectScope) is AppResult.Success)
                projectsObserver.await { it.value?.map(Project::id) == listOf("proj-1") }
                projectTasksObserver.await { it.value?.map(Task::id) == listOf("task-1") }

                val delete = async { repository.mutateParent(ParentChange.DeleteProject("proj-1")) }
                withTimeout(TIMEOUT_MS) { started.await() }
                projectsObserver.await { it.value?.map(Project::id) == listOf("proj-1") }

                release.complete(Unit)
                assertTrue(delete.awaitWithinTimeout() is AppResult.Success)

                projectsObserver.await { it.value == emptyList<Project>() }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-1" && it.projectId == null } == true
                }
                detailObserver.await { it.value?.id == "task-1" && it.value?.projectId == null }
                projectTasksObserver.await { it.value.orEmpty().isEmpty() }
            } finally {
                projectsObserver.cancel()
                listObserver.cancel()
                projectTasksObserver.cancel()
                detailObserver.cancel()
            }
        }

    @Test
    fun confirmedProjectDeleteWithFailedRefreshRemovesProjectAndMarksCacheStale() =
        runBoundedTest {
            val project = sampleProject(id = "proj-1", name = "Launch")
            val tasks = serverTaskStore(sampleTask(id = "task-1", title = "Linked Task", projectId = "proj-1"))
            var failReads = false
            remote.projects = {
                if (failReads) {
                    throw IOException("Refresh failed")
                }
                listOf(project)
            }
            installFailingOrTaskReads(tasks) { failReads }
            remote.applyParent = { Unit }

            val projectsObserver = ActiveObserver(this, repository.observeProjects())
            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            try {
                assertTrue(repository.refreshParents() is AppResult.Success)
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                projectsObserver.await { it.value?.map(Project::id) == listOf("proj-1") && !it.stale }
                listObserver.await { it.value?.singleOrNull()?.projectId == "proj-1" && !it.stale }

                failReads = true
                assertTrue(repository.mutateParent(ParentChange.DeleteProject("proj-1")) is AppResult.Success)

                projectsObserver.await { it.value == emptyList<Project>() && it.stale }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-1" && it.projectId == null } == true &&
                        snap.stale
                }
            } finally {
                projectsObserver.cancel()
                listObserver.cancel()
            }
        }
}
