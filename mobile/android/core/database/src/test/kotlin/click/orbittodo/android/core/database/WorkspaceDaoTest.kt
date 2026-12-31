package click.orbittodo.android.core.database

import androidx.room.Room
import androidx.room.withTransaction
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WorkspaceDaoTest {
    private lateinit var database: OrbitDatabase
    private lateinit var dao: WorkspaceDao

    @Before
    fun setUp() {
        database =
            Room.inMemoryDatabaseBuilder(
                ApplicationProvider.getApplicationContext(),
                OrbitDatabase::class.java,
            )
                .allowMainThreadQueries()
                .build()
        dao = database.workspaceDao()
    }

    @After
    fun tearDown() {
        database.close()
    }

    @Test
    fun `observePage distinguishes absent and cached empty pages`() =
        runTest {
            assertNull(dao.observePage(OWNER_A, QUERY_KEY, page = 1).first())

            val empty =
                CachedPage(
                    tasks = emptyList(),
                    pageNo = 1,
                    pageSize = 20,
                    totalCount = 0,
                    totalPage = 0,
                    lastSyncedAtEpochMs = 1_700_000_000_000L,
                    stale = false,
                )

            dao.replacePage(OWNER_A, QUERY_KEY, empty)

            assertEquals(empty, dao.observePage(OWNER_A, QUERY_KEY, page = 1).first())
            assertNull(dao.observePage(OWNER_A, QUERY_KEY, page = 2).first())
            assertNull(dao.observePage(OWNER_B, QUERY_KEY, page = 1).first())
        }

    @Test
    fun `replacePage preserves order and isolates owners with identical task ids`() =
        runTest {
            val first = task(OWNER_A, "task-1", "First")
            val second = task(OWNER_A, "task-2", "Second")
            val otherOwnerSameId = task(OWNER_B, "task-1", "Other owner")

            dao.replacePage(
                OWNER_A,
                QUERY_KEY,
                page(
                    pageNo = 1,
                    tasks = listOf(second, first),
                    totalCount = 2,
                    totalPage = 1,
                    syncedAt = 100L,
                ),
            )
            dao.replacePage(
                OWNER_B,
                QUERY_KEY,
                page(
                    pageNo = 1,
                    tasks = listOf(otherOwnerSameId),
                    totalCount = 1,
                    totalPage = 1,
                    syncedAt = 200L,
                ),
            )

            val ownerPage = dao.observePage(OWNER_A, QUERY_KEY, page = 1).first()
            val otherOwnerPage = dao.observePage(OWNER_B, QUERY_KEY, page = 1).first()

            assertNotNull(ownerPage)
            assertEquals(listOf("task-2", "task-1"), ownerPage!!.tasks.map { it.id })
            assertEquals(listOf("Second", "First"), ownerPage.tasks.map { it.title })
            assertEquals(100L, ownerPage.lastSyncedAtEpochMs)
            assertEquals(listOf("Other owner"), otherOwnerPage!!.tasks.map { it.title })
            assertEquals(OWNER_B, otherOwnerPage.tasks.single().ownerId)
        }

    @Test
    fun `querying the same page twice returns the same cached snapshot without duplicates`() =
        runTest {
            val cached =
                page(
                    pageNo = 1,
                    tasks = listOf(task(OWNER_A, "task-1", "One"), task(OWNER_A, "task-2", "Two")),
                    totalCount = 2,
                    totalPage = 1,
                    syncedAt = 100L,
                )

            dao.replacePage(OWNER_A, QUERY_KEY, cached)
            dao.replacePage(OWNER_A, QUERY_KEY, cached)

            val firstRead = dao.observePage(OWNER_A, QUERY_KEY, page = 1).first()
            val secondRead = dao.observePage(OWNER_A, QUERY_KEY, page = 1).first()

            assertEquals(cached, firstRead)
            assertEquals(firstRead, secondRead)
            assertEquals(listOf("task-1", "task-2"), secondRead!!.tasks.map { it.id })
        }

    @Test
    fun `replacePage replaces membership without deleting unrelated cached rows`() =
        runTest {
            val kept = task(OWNER_A, "kept", "Kept detail")
            val removed = task(OWNER_A, "removed", "Removed from page")
            val added = task(OWNER_A, "added", "Added to page")
            dao.upsertTask(OWNER_A, kept)
            dao.replacePage(
                OWNER_A,
                QUERY_KEY,
                page(1, listOf(removed), totalCount = 1, totalPage = 1, syncedAt = 100L),
            )

            dao.replacePage(
                OWNER_A,
                QUERY_KEY,
                page(1, listOf(added), totalCount = 1, totalPage = 1, syncedAt = 200L),
            )

            val observed = dao.observePage(OWNER_A, QUERY_KEY, page = 1).first()!!
            assertEquals(listOf("added"), observed.tasks.map { it.id })
            assertEquals(200L, observed.lastSyncedAtEpochMs)
            assertEquals("Kept detail", dao.observeTask(OWNER_A, kept.id).first()?.title)
        }

    @Test
    fun `replaceRange replaces only the requested pages atomically`() =
        runTest {
            dao.replacePage(OWNER_A, QUERY_KEY, page(1, listOf(task(OWNER_A, "p1-old", "Old 1")), 3, 3, 100L))
            dao.replacePage(OWNER_A, QUERY_KEY, page(2, listOf(task(OWNER_A, "p2-old", "Old 2")), 3, 3, 100L))
            dao.replacePage(OWNER_A, QUERY_KEY, page(3, listOf(task(OWNER_A, "p3", "Page 3")), 3, 3, 100L))

            val replacement =
                listOf(
                    page(1, listOf(task(OWNER_A, "p1-new", "New 1")), 3, 3, 200L),
                    page(2, listOf(task(OWNER_A, "p2-new", "New 2")), 3, 3, 200L),
                )

            dao.replaceRange(OWNER_A, QUERY_KEY, fromPage = 1, toPage = 2, pages = replacement)

            val pageOne = dao.observePage(OWNER_A, QUERY_KEY, page = 1).first()!!
            val pageTwo = dao.observePage(OWNER_A, QUERY_KEY, page = 2).first()!!
            val pageThree = dao.observePage(OWNER_A, QUERY_KEY, page = 3).first()!!

            assertEquals(listOf("p1-new"), pageOne.tasks.map { it.id })
            assertEquals(listOf("p2-new"), pageTwo.tasks.map { it.id })
            assertEquals(200L, pageTwo.lastSyncedAtEpochMs)
            assertEquals(listOf("p3"), pageThree.tasks.map { it.id })
            assertNull(dao.observeTask(OWNER_A, "p1-old").first())
            assertNull(dao.observeTask(OWNER_A, "p2-old").first())
        }

    @Test
    fun `cancelled range replacement rolls back all page and task changes`() =
        runTest {
            val original = page(1, listOf(task(OWNER_A, "original", "Original")), 1, 1, 100L)
            dao.replacePage(OWNER_A, QUERY_KEY, original)

            var cancelled = false
            try {
                database.withTransaction {
                    dao.replaceRange(
                        OWNER_A,
                        QUERY_KEY,
                        fromPage = 1,
                        toPage = 1,
                        pages = listOf(page(1, listOf(task(OWNER_A, "replacement", "Replacement")), 1, 1, 200L)),
                    )
                    throw CancellationException("cancelled before commit")
                }
            } catch (_: CancellationException) {
                cancelled = true
            }

            assertTrue(cancelled)
            assertEquals(original, dao.observePage(OWNER_A, QUERY_KEY, page = 1).first())
            assertNull(dao.observeTask(OWNER_A, "replacement").first())
        }

    @Test
    fun `detail upsert and invalidation mark referencing pages stale`() =
        runTest {
            val referenced = task(OWNER_A, "task-1", "Referenced")
            val detail = task(OWNER_A, "task-detail", "Open detail")
            dao.replacePage(
                OWNER_A,
                QUERY_KEY,
                page(1, listOf(referenced), totalCount = 1, totalPage = 1, syncedAt = 100L),
            )
            dao.upsertTask(OWNER_A, detail)
            dao.upsertTask(OWNER_B, task(OWNER_B, "task-1", "Other owner"))

            assertEquals("Open detail", dao.observeTask(OWNER_A, detail.id).first()?.title)

            dao.invalidateTask(OWNER_A, referenced.id)

            assertNull(dao.observeTask(OWNER_A, referenced.id).first())
            assertTrue(dao.observePage(OWNER_A, QUERY_KEY, page = 1).first()!!.stale)
            assertEquals("Other owner", dao.observeTask(OWNER_B, referenced.id).first()?.title)
        }

    @Test
    fun `newer detail is not rolled back by stale page from another query`() =
        runTest {
            val newerUpdatedAt = 1_735_689_600_000L
            val olderUpdatedAt = 1_735_689_400_000L
            val detail = task(OWNER_A, "task-1", "Fresh detail", updatedAt = newerUpdatedAt)

            dao.upsertTask(OWNER_A, detail)
            dao.replacePage(
                OWNER_A,
                OTHER_QUERY_KEY,
                page(
                    pageNo = 1,
                    tasks = listOf(task(OWNER_A, "task-1", "Stale page", updatedAt = olderUpdatedAt)),
                    totalCount = 1,
                    totalPage = 1,
                    syncedAt = 1_735_689_650_000L,
                ),
            )

            val stored = dao.observeTask(OWNER_A, detail.id).first()
            assertEquals("Fresh detail", stored?.title)
            assertEquals(newerUpdatedAt, stored?.updatedAt)
            assertEquals(
                "Fresh detail",
                dao.observePage(OWNER_A, OTHER_QUERY_KEY, page = 1).first()!!.tasks.single().title,
            )
        }

    @Test
    fun `older detail does not overwrite newer page task`() =
        runTest {
            val newerUpdatedAt = 1_735_689_800_000L
            val olderUpdatedAt = 1_735_689_600_000L
            val freshPageTask = task(OWNER_A, "task-1", "Fresh page", updatedAt = newerUpdatedAt)

            dao.replacePage(
                OWNER_A,
                QUERY_KEY,
                page(
                    pageNo = 1,
                    tasks = listOf(freshPageTask),
                    totalCount = 1,
                    totalPage = 1,
                    syncedAt = 1_735_689_850_000L,
                ),
            )
            dao.upsertTask(OWNER_A, task(OWNER_A, "task-1", "Stale detail", updatedAt = olderUpdatedAt))

            val stored = dao.observeTask(OWNER_A, "task-1").first()
            assertEquals("Fresh page", stored?.title)
            assertEquals(newerUpdatedAt, stored?.updatedAt)
            assertEquals(
                "Fresh page",
                dao.observePage(OWNER_A, QUERY_KEY, page = 1).first()!!.tasks.single().title,
            )
        }

    @Test
    fun `prune keeps referenced rows, open detail and other owners`() =
        runTest {
            val referenced = task(OWNER_A, "referenced", "Referenced")
            val openDetail = task(OWNER_A, "open-detail", "Open detail")
            val unreferenced = task(OWNER_A, "unreferenced", "Unreferenced")
            val otherOwner = task(OWNER_B, "unreferenced", "Other owner")

            dao.replacePage(
                OWNER_A,
                QUERY_KEY,
                page(1, listOf(referenced), totalCount = 1, totalPage = 1, syncedAt = 100L),
            )
            dao.upsertTask(OWNER_A, openDetail)
            dao.upsertTask(OWNER_A, unreferenced)
            dao.upsertTask(OWNER_B, otherOwner)

            dao.pruneUnreferencedTasks(OWNER_A, keepTaskIds = listOf(openDetail.id))

            assertNotNull(dao.observeTask(OWNER_A, referenced.id).first())
            assertNotNull(dao.observeTask(OWNER_A, openDetail.id).first())
            assertNull(dao.observeTask(OWNER_A, unreferenced.id).first())
            assertNotNull(dao.observeTask(OWNER_B, otherOwner.id).first())
        }

    @Test
    fun `refreshing a twenty first query evicts the least recently refreshed owner query`() =
        runTest {
            for (index in 1..20) {
                dao.replacePage(
                    OWNER_A,
                    "query-$index",
                    page(
                        1,
                        listOf(task(OWNER_A, "task-$index", "Task $index")),
                        totalCount = 1,
                        totalPage = 1,
                        syncedAt = 1_000L + index,
                    ),
                )
            }
            dao.replacePage(
                OWNER_B,
                "other-owner-query",
                page(1, listOf(task(OWNER_B, "other-task", "Other")), 1, 1, 10L),
            )

            dao.replacePage(
                OWNER_A,
                "query-21",
                page(1, listOf(task(OWNER_A, "task-21", "Task 21")), 1, 1, 2_000L),
            )

            assertNull(dao.observePage(OWNER_A, "query-1", page = 1).first())
            for (index in 2..21) {
                assertNotNull(dao.observePage(OWNER_A, "query-$index", page = 1).first())
            }
            assertNotNull(dao.observePage(OWNER_B, "other-owner-query", page = 1).first())
        }

    @Test
    fun `parent collections replace by owner and retain embedded project summaries`() =
        runTest {
            val categoryA = category(OWNER_A, "category-1", "Work")
            val categoryB = category(OWNER_A, "category-2", "Home")
            val categoryOther = category(OWNER_B, "category-1", "Other owner")
            val project =
                project(
                    ownerId = OWNER_A,
                    id = "project-1",
                    name = "Launch",
                    color = "#112233",
                    status = "active",
                    summaryTotalCount = 4,
                    summaryCompletedCount = 3,
                    summaryCanComplete = true,
                    summaryCompletionRate = 75,
                )
            val otherProject = project(OWNER_B, "project-1", "Other project", "#445566", "completed")

            dao.replaceCategories(OWNER_A, listOf(categoryA, categoryB))
            dao.replaceCategories(OWNER_B, listOf(categoryOther))
            dao.replaceProjects(OWNER_A, listOf(project))
            dao.replaceProjects(OWNER_B, listOf(otherProject))

            assertEquals(
                setOf("category-1", "category-2"),
                dao.observeCategories(OWNER_A).first().map { it.id }.toSet(),
            )
            assertEquals(
                listOf(categoryOther),
                dao.observeCategories(OWNER_B).first(),
            )
            assertEquals(listOf(project), dao.observeProjects(OWNER_A).first())
            assertEquals(listOf(otherProject), dao.observeProjects(OWNER_B).first())

            val updatedCategoryA = category(OWNER_A, "category-3", "Errands")
            val updatedProject = project(OWNER_A, "project-2", "Personal", "#AABBCC", "active")
            dao.replaceCategories(OWNER_A, listOf(updatedCategoryA))
            dao.replaceProjects(OWNER_A, listOf(updatedProject))

            assertEquals(listOf(updatedCategoryA), dao.observeCategories(OWNER_A).first())
            assertEquals(listOf(updatedProject), dao.observeProjects(OWNER_A).first())
            assertEquals(listOf(categoryOther), dao.observeCategories(OWNER_B).first())
            assertEquals(listOf(otherProject), dao.observeProjects(OWNER_B).first())
        }

    private fun task(
        ownerId: String,
        id: String,
        title: String,
        updatedAt: Long = 2L,
    ) = WorkspaceTaskEntity(
        ownerId = ownerId,
        id = id,
        title = title,
        description = "Description of $title",
        status = "InProgress",
        priority = "Medium",
        categoryId = null,
        projectId = null,
        startDate = null,
        dueDate = null,
        completedAt = null,
        createdAt = 1L,
        updatedAt = updatedAt,
    )

    private fun page(
        pageNo: Int,
        tasks: List<WorkspaceTaskEntity>,
        totalCount: Int,
        totalPage: Int,
        syncedAt: Long,
    ) = CachedPage(
        tasks = tasks,
        pageNo = pageNo,
        pageSize = 20,
        totalCount = totalCount,
        totalPage = totalPage,
        lastSyncedAtEpochMs = syncedAt,
        stale = false,
    )

    private fun category(
        ownerId: String,
        id: String,
        name: String,
    ) = WorkspaceCategoryEntity(
        ownerId = ownerId,
        id = id,
        name = name,
        description = "Description of $name",
        createdAt = 1L,
        updatedAt = 2L,
    )

    private fun project(
        ownerId: String,
        id: String,
        name: String,
        color: String,
        status: String,
        summaryTotalCount: Int = 0,
        summaryCompletedCount: Int = 0,
        summaryCanComplete: Boolean = false,
        summaryCompletionRate: Int = 0,
    ) = WorkspaceProjectEntity(
        ownerId = ownerId,
        id = id,
        name = name,
        description = "Description of $name",
        color = color,
        status = status,
        summaryTotalCount = summaryTotalCount,
        summaryCompletedCount = summaryCompletedCount,
        summaryCanComplete = summaryCanComplete,
        summaryCompletionRate = summaryCompletionRate,
        createdAt = 1L,
        updatedAt = 2L,
    )

    private companion object {
        const val OWNER_A = "owner-a"
        const val OWNER_B = "owner-b"
        const val QUERY_KEY = "query-key"
        const val OTHER_QUERY_KEY = "other-query-key"
    }
}
