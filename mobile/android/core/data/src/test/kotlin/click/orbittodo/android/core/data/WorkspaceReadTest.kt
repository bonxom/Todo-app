package click.orbittodo.android.core.data

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.STANDALONE_PROJECT_ID
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class WorkspaceReadTest : WorkspaceFixture() {
    @Test
    fun coldObserveEmitsAbsentSnapshotWithoutNetworkAndDistinguishesCachedEmpty() =
        runBlocking {
            val calls = AtomicInteger(0)
            remote.tasks = { _, pageNo, pageSize ->
                calls.incrementAndGet()
                Page(
                    data = emptyList(),
                    pageNo = pageNo,
                    pageSize = pageSize,
                    totalCount = 0,
                    totalPage = 0,
                )
            }
            val query = TaskQuery()

            val initial = withTimeout(TIMEOUT_MS) { repository.observeTasks(query).first() }

            assertNull(initial.value)
            assertNull(initial.syncedAt)
            assertFalse(initial.loading)
            assertFalse(initial.hasMore)
            assertEquals(0, calls.get())

            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            assertEquals(1, calls.get())

            val cachedEmpty =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.value != null && !snapshot.loading
                    }
                }
            assertEquals(emptyList<Task>(), cachedEmpty.value)
            assertNotNull(cachedEmpty.syncedAt)
            assertFalse(cachedEmpty.stale)
            assertFalse(cachedEmpty.hasMore)
            assertNull(cachedEmpty.error)
        }

    @Test
    fun queryIsolationSeparatesFiltersAndNormalizesTrimmedSearch() =
        runBlocking {
            assertNotEquals(TaskQuery(projectId = STANDALONE_PROJECT_ID), TaskQuery())
            assertNotEquals(TaskQuery(search = "one"), TaskQuery(search = "two"))

            val allQuery = TaskQuery()
            val standaloneQuery = TaskQuery(projectId = STANDALONE_PROJECT_ID)
            val searchOneQuery = TaskQuery(search = "one")
            val searchTwoQuery = TaskQuery(search = "two")
            val categoryQuery = TaskQuery(categoryId = "cat-1")
            val pendingQuery = TaskQuery(status = TaskStatus.Pending)
            val untouchedQuery = TaskQuery(status = TaskStatus.Completed)

            remote.tasks = { query, pageNo, pageSize ->
                val normalized = query.normalized()
                val items =
                    when (normalized) {
                        allQuery -> listOf(sampleTask("all-1", "All"))
                        standaloneQuery -> listOf(sampleTask("standalone-1", "Standalone"))
                        searchOneQuery -> listOf(sampleTask("search-1", "One"))
                        searchTwoQuery -> listOf(sampleTask("search-2", "Two"))
                        categoryQuery -> listOf(sampleTask("cat-task-1", "Category", categoryId = "cat-1"))
                        pendingQuery -> listOf(sampleTask("pending-1", "Pending", status = TaskStatus.Pending))
                        else -> emptyList()
                    }
                pageOf(items = items, pageNo = pageNo, pageSize = pageSize)
            }

            listOf(
                allQuery,
                standaloneQuery,
                searchOneQuery,
                searchTwoQuery,
                categoryQuery,
                pendingQuery,
            ).forEach { query ->
                assertEquals(AppResult.Success(Unit), repository.refresh(query))
            }

            assertTaskIds(allQuery, listOf("all-1"))
            assertTaskIds(standaloneQuery, listOf("standalone-1"))
            assertTaskIds(searchOneQuery, listOf("search-1"))
            assertTaskIds(TaskQuery(search = "  one  "), listOf("search-1"))
            assertTaskIds(searchTwoQuery, listOf("search-2"))
            assertTaskIds(categoryQuery, listOf("cat-task-1"))
            assertTaskIds(pendingQuery, listOf("pending-1"))

            val untouched = withTimeout(TIMEOUT_MS) { repository.observeTasks(untouchedQuery).first() }
            assertNull(untouched.value)
        }

    @Test
    fun offlineReadsServeCachedSnapshotAndRefreshFailurePreservesCacheUntilRetry() =
        runBlocking {
            val query = TaskQuery()
            remote.tasks = { _, pageNo, pageSize ->
                pageOf(listOf(sampleTask("t-1", "Cached")), pageNo = pageNo, pageSize = pageSize)
            }
            assertTrue(repository.online.value)
            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            assertTaskIds(query, listOf("t-1"))

            online.value = false
            assertFalse(repository.online.value)
            val offlineCalls = AtomicInteger(0)
            remote.tasks = { _, _, _ ->
                offlineCalls.incrementAndGet()
                throw IOException("offline")
            }

            val cachedOffline =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot -> snapshot.value != null }
                }
            assertEquals(listOf("t-1"), cachedOffline.value?.map { it.id })
            assertNotNull(cachedOffline.syncedAt)
            assertEquals(0, offlineCalls.get())

            val failed = repository.refresh(query)
            assertTrue(failed is AppResult.Failure)

            val preserved =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.error != null && !snapshot.loading
                    }
                }
            assertEquals(listOf("t-1"), preserved.value?.map { it.id })
            assertNotNull(preserved.syncedAt)

            online.value = true
            assertTrue(repository.online.value)
            remote.tasks = { _, pageNo, pageSize ->
                pageOf(listOf(sampleTask("t-2", "Recovered")), pageNo = pageNo, pageSize = pageSize)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(query))

            val recovered =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.value?.map { it.id } == listOf("t-2") && !snapshot.loading
                    }
                }
            assertNull(recovered.error)
            assertFalse(recovered.stale)
        }

    @Test
    fun loadMoreAppendsPageTwoDeduplicatesIdsPreservesPageOneOnFailureAndResetsOnRefresh() =
        runBlocking {
            val query = TaskQuery()
            val pageOneTasks = (1..20).map { index -> sampleTask("t-$index", "Task $index") }
            val pageTwoTasks =
                listOf(
                    sampleTask("t-20", "Task 20"),
                    sampleTask("t-21", "Task 21"),
                    sampleTask("t-22", "Task 22"),
                )
            val failPageTwo = AtomicBoolean(true)
            val seenPageSizes = CopyOnWriteArrayList<Int>()

            remote.tasks = { _, pageNo, pageSize ->
                seenPageSizes += pageSize
                when (pageNo) {
                    1 -> Page(pageOneTasks, pageNo = 1, pageSize = pageSize, totalCount = 22, totalPage = 2)
                    2 -> {
                        if (failPageTwo.get()) throw IOException("page 2 failed")
                        Page(pageTwoTasks, pageNo = 2, pageSize = pageSize, totalCount = 22, totalPage = 2)
                    }
                    else -> error("Unexpected page $pageNo")
                }
            }

            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            val pageOne =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { it.value?.size == 20 && !it.loading }
                }
            assertTrue(pageOne.hasMore)
            assertEquals(listOf(20), seenPageSizes.toList())

            assertTrue(repository.loadMore(query) is AppResult.Failure)
            val afterFailure =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { it.error != null && !it.loading }
                }
            assertEquals(pageOneTasks.map { it.id }, afterFailure.value?.map { it.id })
            assertTrue(afterFailure.hasMore)

            failPageTwo.set(false)
            assertEquals(AppResult.Success(Unit), repository.loadMore(query))
            val combined =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { it.value?.size == 22 && !it.loading }
                }
            assertEquals((1..22).map { "t-$it" }, combined.value?.map { it.id })
            assertFalse(combined.hasMore)
            assertNull(combined.error)

            remote.tasks = { _, pageNo, pageSize ->
                assertEquals(1, pageNo)
                pageOf(listOf(sampleTask("fresh-1", "Fresh")), pageNo = 1, pageSize = pageSize)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            val reset =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { it.value?.map(Task::id) == listOf("fresh-1") && !it.loading }
                }
            assertFalse(reset.hasMore)
        }

    @Test
    fun staleLateResponseDoesNotOverwriteNewerRefreshAndCancellationPreservesCache() =
        runBlocking {
            val query = TaskQuery()
            val firstStarted = CompletableDeferred<Unit>()
            val releaseFirst = CompletableDeferred<Unit>()
            val cancelStarted = CompletableDeferred<Unit>()
            val holdCancel = CompletableDeferred<Unit>()
            val callCount = AtomicInteger(0)

            remote.tasks = { _, pageNo, pageSize ->
                when (callCount.incrementAndGet()) {
                    1 -> {
                        firstStarted.complete(Unit)
                        releaseFirst.await()
                        pageOf(listOf(sampleTask("stale-1", "Stale")), pageNo = pageNo, pageSize = pageSize)
                    }
                    2 -> pageOf(listOf(sampleTask("fresh-2", "Fresh")), pageNo = pageNo, pageSize = pageSize)
                    3 -> {
                        cancelStarted.complete(Unit)
                        holdCancel.await()
                        pageOf(listOf(sampleTask("cancelled-3", "Cancelled")), pageNo = pageNo, pageSize = pageSize)
                    }
                    else -> pageOf(listOf(sampleTask("after-cancel-4", "After")), pageNo = pageNo, pageSize = pageSize)
                }
            }

            val staleJob = launch { repository.refresh(query) }
            withTimeout(TIMEOUT_MS) { firstStarted.await() }

            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            assertTaskIds(query, listOf("fresh-2"))

            releaseFirst.complete(Unit)
            staleJob.join()
            assertTaskIds(query, listOf("fresh-2"))

            val cancelledJob = launch { repository.refresh(query) }
            withTimeout(TIMEOUT_MS) { cancelStarted.await() }
            cancelledJob.cancelAndJoin()
            assertTaskIds(query, listOf("fresh-2"))

            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            assertTaskIds(query, listOf("after-cancel-4"))
        }

    @Test
    fun sessionChangeIsolatesOwnersAndFencesLateResponseAcrossRevisions() =
        runBlocking {
            assertEquals(WorkspaceSession("a", 1L), current.value)
            val sharedQuery = TaskQuery()
            remote.tasks = { _, pageNo, pageSize ->
                pageOf(listOf(sampleTask("a-1", "Owner A")), pageNo = pageNo, pageSize = pageSize)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(sharedQuery))
            assertTaskIds(sharedQuery, listOf("a-1"))

            val lateOwnerAStarted = CompletableDeferred<Unit>()
            val releaseLateOwnerA = CompletableDeferred<Unit>()
            remote.tasks = { _, pageNo, pageSize ->
                lateOwnerAStarted.complete(Unit)
                releaseLateOwnerA.await()
                pageOf(listOf(sampleTask("a-late", "Late A")), pageNo = pageNo, pageSize = pageSize)
            }

            val lateOwnerAJob = launch { repository.refresh(sharedQuery) }
            withTimeout(TIMEOUT_MS) { lateOwnerAStarted.await() }

            current.value = WorkspaceSession("b", 2L)
            releaseLateOwnerA.complete(Unit)
            lateOwnerAJob.join()

            val ownerBInitial =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(sharedQuery).first { snapshot ->
                        snapshot.value == null && !snapshot.loading
                    }
                }
            assertNull(ownerBInitial.value)

            remote.tasks = { _, pageNo, pageSize ->
                pageOf(listOf(sampleTask("b-1", "Owner B")), pageNo = pageNo, pageSize = pageSize)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(sharedQuery))
            assertTaskIds(sharedQuery, listOf("b-1"))

            val revisionQuery = TaskQuery(search = "rev-fence")
            val sameOwnerStarted = CompletableDeferred<Unit>()
            val releaseSameOwner = CompletableDeferred<Unit>()
            current.value = WorkspaceSession("a", 3L)
            remote.tasks = { _, pageNo, pageSize ->
                sameOwnerStarted.complete(Unit)
                releaseSameOwner.await()
                pageOf(listOf(sampleTask("a-rev3-late", "Rev 3")), pageNo = pageNo, pageSize = pageSize)
            }

            val sameOwnerJob = launch { repository.refresh(revisionQuery) }
            withTimeout(TIMEOUT_MS) { sameOwnerStarted.await() }

            current.value = null
            current.value = WorkspaceSession("a", 4L)
            releaseSameOwner.complete(Unit)
            sameOwnerJob.join()

            val sameOwnerAfterRelogin =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(revisionQuery).first { snapshot -> !snapshot.loading }
                }
            assertNull(sameOwnerAfterRelogin.value)
        }

    @Test
    fun reconnectAutomaticallyRevalidatesActiveObservers() =
        runBlocking {
            val query = TaskQuery()
            remote.tasks = { _, pageNo, pageSize ->
                pageOf(listOf(sampleTask("t-1", "Initial")), pageNo = pageNo, pageSize = pageSize)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            assertTaskIds(query, listOf("t-1"))

            online.value = false
            val reconnectCalls = AtomicInteger(0)
            remote.tasks = { _, pageNo, pageSize ->
                reconnectCalls.incrementAndGet()
                pageOf(listOf(sampleTask("t-1", "Reconnected")), pageNo = pageNo, pageSize = pageSize)
            }

            val observerReady = CompletableDeferred<Unit>()
            val revalidated =
                withTimeout(TIMEOUT_MS) {
                    val collector =
                        async {
                            repository.observeTasks(query).first { snapshot ->
                                if (snapshot.value?.map(Task::title) == listOf("Initial")) {
                                    observerReady.complete(Unit)
                                }
                                snapshot.value?.map(Task::title) == listOf("Reconnected") &&
                                    !snapshot.loading &&
                                    !snapshot.stale
                            }
                        }
                    observerReady.await()
                    assertEquals(0, reconnectCalls.get())
                    online.value = true
                    collector.await()
                }

            assertEquals(1, reconnectCalls.get())
            assertNull(revalidated.error)
        }

    @Test
    fun taskDetailAndParentCollectionsAreColdAndReloadExplicitly() =
        runBlocking {
            assertNull(withTimeout(TIMEOUT_MS) { repository.observeTask("t-1").first() }.value)
            assertNull(withTimeout(TIMEOUT_MS) { repository.observeCategories().first() }.value)
            assertNull(withTimeout(TIMEOUT_MS) { repository.observeProjects().first() }.value)

            remote.task = { id -> sampleTask(id, "Detail $id") }
            remote.categories = { listOf(Category(id = "cat-1", name = "Work")) }
            remote.projects = { listOf(sampleProject("proj-1", "Launch")) }

            assertEquals(AppResult.Success(Unit), repository.refreshTask("t-1"))
            assertEquals(AppResult.Success(Unit), repository.refreshParents())

            val taskSnap = withTimeout(TIMEOUT_MS) { repository.observeTask("t-1").first { it.value != null } }
            val catSnap = withTimeout(TIMEOUT_MS) { repository.observeCategories().first { it.value != null } }
            val projSnap = withTimeout(TIMEOUT_MS) { repository.observeProjects().first { it.value != null } }
            assertEquals("Detail t-1", taskSnap.value?.title)
            assertEquals(listOf("Work"), catSnap.value?.map(Category::name))
            assertEquals(listOf("Launch"), projSnap.value?.map(Project::name))

            remote.categories = { listOf(Category(id = "cat-1", name = "Renamed Work")) }
            remote.projects = { listOf(sampleProject("proj-1", "Renamed Launch")) }
            assertEquals(AppResult.Success(Unit), repository.refreshCategory("cat-1"))
            assertEquals(AppResult.Success(Unit), repository.refreshProject("proj-1"))

            val updatedCat =
                withTimeout(TIMEOUT_MS) {
                    repository.observeCategories().first { snapshot ->
                        snapshot.value?.singleOrNull { it.id == "cat-1" }?.name == "Renamed Work"
                    }
                }
            val updatedProj =
                withTimeout(TIMEOUT_MS) {
                    repository.observeProjects().first { snapshot ->
                        snapshot.value?.singleOrNull { it.id == "proj-1" }?.name == "Renamed Launch"
                    }
                }
            assertNotNull(updatedCat.syncedAt)
            assertNotNull(updatedProj.syncedAt)
        }

    private suspend fun assertTaskIds(
        query: TaskQuery,
        expectedIds: List<String>,
    ) {
        val snapshot =
            withTimeout(TIMEOUT_MS) {
                repository.observeTasks(query).first { currentSnapshot ->
                    currentSnapshot.value?.map { it.id } == expectedIds && !currentSnapshot.loading
                }
            }
        assertEquals(expectedIds, snapshot.value?.map { it.id })
        assertNotNull(snapshot.syncedAt)
    }

    private fun sampleTask(
        id: String,
        title: String,
        status: TaskStatus = TaskStatus.InProgress,
        categoryId: String? = null,
    ): Task =
        Task(
            id = id,
            title = title,
            status = status,
            priority = Priority.Medium,
            categoryId = categoryId,
        )

    private fun sampleProject(
        id: String,
        name: String,
    ): Project =
        Project(
            id = id,
            name = name,
            color = "#112233",
            status = ProjectStatus.Active,
            summary = ProjectSummary(totalTasks = 2, completedTasks = 1, completionRate = 50),
        )

    private fun pageOf(
        items: List<Task>,
        pageNo: Int = 1,
        pageSize: Int = 20,
    ): Page<Task> =
        Page(
            data = items,
            pageNo = pageNo,
            pageSize = pageSize,
            totalCount = items.size,
            totalPage = if (items.isEmpty()) 0 else 1,
        )

    private companion object {
        const val TIMEOUT_MS = 5_000L
    }
}
