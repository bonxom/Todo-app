package click.orbittodo.android.core.data

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.calendarWindow
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicBoolean

class CalendarPagingTest : WorkspaceFixture() {
    @Test
    fun calendarLoads101RowsAcross100ItemPagesAndCommitsOnlyAfterAllPagesComplete() =
        runBlocking {
            val query = decemberQuery()
            val allTasks =
                (1..101).map { index ->
                    scheduledTask(
                        id = "task-${index.toString().padStart(3, '0')}",
                        dueDate = BASE_INSTANT.plusSeconds(index.toLong() * 60L),
                    )
                }
            val pageTwoStarted = CompletableDeferred<Unit>()
            val releasePageTwo = CompletableDeferred<Unit>()
            val requests = CopyOnWriteArrayList<Pair<Int, Int>>()

            remote.tasks = { _, pageNo, pageSize ->
                requests += pageNo to pageSize
                when (pageNo) {
                    1 ->
                        Page(
                            data = allTasks.subList(0, 100),
                            pageNo = 1,
                            pageSize = pageSize,
                            totalCount = 101,
                            totalPage = 2,
                        )
                    2 -> {
                        pageTwoStarted.complete(Unit)
                        releasePageTwo.await()
                        Page(
                            data = allTasks.subList(100, 101),
                            pageNo = 2,
                            pageSize = pageSize,
                            totalCount = 101,
                            totalPage = 2,
                        )
                    }
                    else -> error("Unexpected calendar page $pageNo")
                }
            }

            val refreshJob = async { repository.refresh(query) }
            withTimeout(TIMEOUT_MS) { pageTwoStarted.await() }

            val duringStaging = withTimeout(TIMEOUT_MS) { repository.observeTasks(query).first() }
            assertNull(duringStaging.value)

            releasePageTwo.complete(Unit)
            assertEquals(AppResult.Success(Unit), refreshJob.await())

            val loaded =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.value?.size == 101 && !snapshot.loading
                    }
                }
            assertEquals(allTasks.map { it.id }, loaded.value?.map { it.id })
            assertEquals(listOf(1 to 100, 2 to 100), requests.toList())
            assertNotNull(loaded.syncedAt)
            assertFalse(loaded.stale)
            assertFalse(loaded.hasMore)
            assertNull(loaded.error)
        }

    @Test
    fun calendarDeduplicatesDuplicatePageIdsAndSortsByDueInstantThenId() =
        runBlocking {
            val query = decemberQuery()
            val t1 = BASE_INSTANT.plusSeconds(60L)
            val t2 = BASE_INSTANT.plusSeconds(120L)
            val t3 = BASE_INSTANT.plusSeconds(180L)

            remote.tasks = { _, pageNo, pageSize ->
                when (pageNo) {
                    1 ->
                        Page(
                            data =
                                listOf(
                                    scheduledTask("task-b", t2),
                                    scheduledTask("task-z", t1),
                                    scheduledTask("task-dup", t3),
                                ),
                            pageNo = 1,
                            pageSize = pageSize,
                            totalCount = 4,
                            totalPage = 2,
                        )
                    2 ->
                        Page(
                            data =
                                listOf(
                                    scheduledTask("task-dup", t3),
                                    scheduledTask("task-a", t1),
                                ),
                            pageNo = 2,
                            pageSize = pageSize,
                            totalCount = 4,
                            totalPage = 2,
                        )
                    else -> error("Unexpected calendar page $pageNo")
                }
            }

            assertEquals(AppResult.Success(Unit), repository.refresh(query))

            val loaded =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.value?.size == 4 && !snapshot.loading
                    }
                }
            assertEquals(
                listOf("task-a", "task-z", "task-b", "task-dup"),
                loaded.value?.map { it.id },
            )
            assertNull(loaded.error)
        }

    @Test
    fun calendarPageTwoFailurePreservesPreviouslyCachedSnapshotAndAllowsRetry() =
        runBlocking {
            val query = decemberQuery()
            val initialCached =
                listOf(
                    scheduledTask("cached-1", BASE_INSTANT.plusSeconds(60L)),
                    scheduledTask("cached-2", BASE_INSTANT.plusSeconds(120L)),
                )
            remote.tasks = { _, pageNo, pageSize ->
                Page(initialCached, pageNo = pageNo, pageSize = pageSize, totalCount = 2, totalPage = 1)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            val warmed =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.value?.map { it.id } == listOf("cached-1", "cached-2") && !snapshot.loading
                    }
                }
            assertNotNull(warmed.syncedAt)

            val freshTasks =
                (1..105).map { index ->
                    scheduledTask(
                        id = "fresh-${index.toString().padStart(3, '0')}",
                        dueDate = BASE_INSTANT.plusSeconds(index.toLong() * 60L),
                    )
                }
            val failPageTwo = AtomicBoolean(true)
            remote.tasks = { _, pageNo, pageSize ->
                when (pageNo) {
                    1 ->
                        Page(
                            data = freshTasks.subList(0, 100),
                            pageNo = 1,
                            pageSize = pageSize,
                            totalCount = 105,
                            totalPage = 2,
                        )
                    2 -> {
                        if (failPageTwo.get()) throw IOException("page 2 failed")
                        Page(
                            data = freshTasks.subList(100, 105),
                            pageNo = 2,
                            pageSize = pageSize,
                            totalCount = 105,
                            totalPage = 2,
                        )
                    }
                    else -> error("Unexpected calendar page $pageNo")
                }
            }

            assertTrue(repository.refresh(query) is AppResult.Failure)

            val preserved =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.error != null && !snapshot.loading
                    }
                }
            assertEquals(listOf("cached-1", "cached-2"), preserved.value?.map { it.id })
            assertNotNull(preserved.syncedAt)

            failPageTwo.set(false)
            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            val recovered =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.value?.size == 105 && !snapshot.loading
                    }
                }
            assertEquals(freshTasks.map { it.id }, recovered.value?.map { it.id })
            assertNull(recovered.error)
            assertFalse(recovered.stale)
        }

    @Test
    fun calendarPageTwoFailureWithoutPriorCacheNeverShowsZeroTasks() =
        runBlocking {
            val query = decemberQuery()
            val pageOne =
                (1..100).map { index ->
                    scheduledTask(
                        id = "p1-$index",
                        dueDate = BASE_INSTANT.plusSeconds(index.toLong() * 60L),
                    )
                }
            remote.tasks = { _, pageNo, pageSize ->
                when (pageNo) {
                    1 -> Page(pageOne, pageNo = 1, pageSize = pageSize, totalCount = 101, totalPage = 2)
                    2 -> throw IOException("page 2 failed")
                    else -> error("Unexpected calendar page $pageNo")
                }
            }

            assertTrue(repository.refresh(query) is AppResult.Failure)

            val failed =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.error != null && !snapshot.loading
                    }
                }
            assertNull(failed.value)
        }

    @Test
    fun calendarInconsistentTotalsAcrossPagesStopsAtFirstTotalPageAndPreservesCache() =
        runBlocking {
            val query = decemberQuery()
            val cached = listOf(scheduledTask("cached-1", BASE_INSTANT.plusSeconds(60L)))
            remote.tasks = { _, pageNo, pageSize ->
                Page(cached, pageNo = pageNo, pageSize = pageSize, totalCount = 1, totalPage = 1)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            withTimeout(TIMEOUT_MS) {
                repository.observeTasks(query).first { snapshot ->
                    snapshot.value?.map { it.id } == listOf("cached-1") && !snapshot.loading
                }
            }

            val requestedPages = CopyOnWriteArrayList<Int>()
            val pageOne =
                (1..100).map { index ->
                    scheduledTask("row-$index", BASE_INSTANT.plusSeconds(index.toLong() * 60L))
                }
            val pageTwo =
                (101..150).map { index ->
                    scheduledTask("row-$index", BASE_INSTANT.plusSeconds(index.toLong() * 60L))
                }
            remote.tasks = { _, pageNo, pageSize ->
                requestedPages += pageNo
                when (pageNo) {
                    1 -> Page(pageOne, pageNo = 1, pageSize = pageSize, totalCount = 150, totalPage = 2)
                    2 -> Page(pageTwo, pageNo = 2, pageSize = pageSize, totalCount = 250, totalPage = 3)
                    else -> error("Traversal must stay bounded to first totalPage")
                }
            }

            assertTrue(repository.refresh(query) is AppResult.Failure)
            assertEquals(listOf(1, 2), requestedPages.toList())

            val preserved =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.error != null && !snapshot.loading
                    }
                }
            assertEquals(listOf("cached-1"), preserved.value?.map { it.id })
            assertNotNull(preserved.syncedAt)
        }

    @Test
    fun calendarBadSinglePageTotalMetadataRejectsIncompleteResponseAndPreservesCache() =
        runBlocking {
            val query = decemberQuery()
            val cached = listOf(scheduledTask("cached-1", BASE_INSTANT.plusSeconds(60L)))
            remote.tasks = { _, pageNo, pageSize ->
                Page(cached, pageNo = pageNo, pageSize = pageSize, totalCount = 1, totalPage = 1)
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(query))
            withTimeout(TIMEOUT_MS) {
                repository.observeTasks(query).first { snapshot ->
                    snapshot.value?.map { it.id } == listOf("cached-1") && !snapshot.loading
                }
            }

            remote.tasks = { _, pageNo, pageSize ->
                Page(
                    data =
                        listOf(
                            scheduledTask("partial-1", BASE_INSTANT.plusSeconds(60L)),
                            scheduledTask("partial-2", BASE_INSTANT.plusSeconds(120L)),
                        ),
                    pageNo = pageNo,
                    pageSize = pageSize,
                    totalCount = 150,
                    totalPage = 1,
                )
            }

            assertTrue(repository.refresh(query) is AppResult.Failure)

            val preserved =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(query).first { snapshot ->
                        snapshot.error != null && !snapshot.loading
                    }
                }
            assertEquals(listOf("cached-1"), preserved.value?.map { it.id })
        }

    @Test
    fun calendarQueriesIsolateDifferentWindowsAndZones() =
        runBlocking {
            val hcmZone = ZoneId.of("Asia/Ho_Chi_Minh")
            val nyZone = ZoneId.of("America/New_York")
            val decHcm =
                TaskQuery(
                    window = calendarWindow(LocalDate.of(2026, 12, 1), LocalDate.of(2027, 1, 1), hcmZone),
                    zoneId = hcmZone.id,
                )
            val decNy =
                TaskQuery(
                    window = calendarWindow(LocalDate.of(2026, 12, 1), LocalDate.of(2027, 1, 1), nyZone),
                    zoneId = nyZone.id,
                )
            val janHcm =
                TaskQuery(
                    window = calendarWindow(LocalDate.of(2027, 1, 1), LocalDate.of(2027, 2, 1), hcmZone),
                    zoneId = hcmZone.id,
                )

            remote.tasks = { _, pageNo, pageSize ->
                Page(
                    data = listOf(scheduledTask("hcm-1", BASE_INSTANT.plusSeconds(60L))),
                    pageNo = pageNo,
                    pageSize = pageSize,
                    totalCount = 1,
                    totalPage = 1,
                )
            }
            assertEquals(AppResult.Success(Unit), repository.refresh(decHcm))

            val loadedHcm =
                withTimeout(TIMEOUT_MS) {
                    repository.observeTasks(decHcm).first { it.value != null && !it.loading }
                }
            assertEquals(listOf("hcm-1"), loadedHcm.value?.map { it.id })
            assertNull(withTimeout(TIMEOUT_MS) { repository.observeTasks(decNy).first() }.value)
            assertNull(withTimeout(TIMEOUT_MS) { repository.observeTasks(janHcm).first() }.value)
        }

    private fun decemberQuery(zone: ZoneId = ZoneId.of("UTC")): TaskQuery =
        TaskQuery(
            window = calendarWindow(LocalDate.of(2026, 12, 1), LocalDate.of(2027, 1, 1), zone),
            zoneId = zone.id,
        )

    private fun scheduledTask(
        id: String,
        dueDate: Instant,
    ): Task =
        Task(
            id = id,
            title = "Task $id",
            status = TaskStatus.InProgress,
            priority = Priority.Medium,
            dueDate = dueDate,
        )

    private companion object {
        const val TIMEOUT_MS = 5_000L
        val BASE_INSTANT: Instant = Instant.parse("2026-12-01T08:00:00Z")
    }
}
