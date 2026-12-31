package click.orbittodo.android.core.database

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class RoomSessionCacheCleanerTest {
    private lateinit var database: OrbitDatabase

    @Before
    fun setUp() {
        database =
            Room.inMemoryDatabaseBuilder(
                ApplicationProvider.getApplicationContext(),
                OrbitDatabase::class.java,
            )
                .allowMainThreadQueries()
                .build()
    }

    @After
    fun tearDown() {
        database.close()
    }

    @Test
    fun `clear removes all rows from sync metadata table`() =
        runTest {
            val dao = database.syncMetadataDao()
            val cleaner =
                RoomSessionCacheCleaner(
                    database = database,
                    ioDispatcher = UnconfinedTestDispatcher(testScheduler),
                )

            dao.upsert(
                SyncMetadataEntity(
                    resourceKey = "tasks",
                    lastSyncedAtEpochMs = 1_700_000_000_000L,
                ),
            )
            assertNotNull(dao.getByKey("tasks"))
            assertEquals(1, dao.count())

            cleaner.clear()

            assertEquals(0, dao.count())
            assertNull(dao.getByKey("tasks"))
        }

    @Test
    fun `clear removes workspace cache including rows without page membership`() =
        runTest {
            val workspaceDao = database.workspaceDao()
            val owner = "owner-a"
            val task =
                WorkspaceTaskEntity(
                    ownerId = owner,
                    id = "task-1",
                    title = "Cached task",
                    description = null,
                    status = "InProgress",
                    priority = "Medium",
                    categoryId = null,
                    projectId = null,
                    startDate = null,
                    dueDate = null,
                    completedAt = null,
                    createdAt = 1L,
                    updatedAt = 2L,
                )
            workspaceDao.replacePage(
                owner,
                "query-key",
                CachedPage(
                    tasks = listOf(task),
                    pageNo = 1,
                    pageSize = 20,
                    totalCount = 1,
                    totalPage = 1,
                    lastSyncedAtEpochMs = 100L,
                    stale = false,
                ),
            )
            workspaceDao.upsertTask(owner, task.copy(id = "detail-only", title = "Open detail"))
            workspaceDao.replaceCategories(
                owner,
                listOf(
                    WorkspaceCategoryEntity(
                        ownerId = owner,
                        id = "category-1",
                        name = "Work",
                        description = null,
                        createdAt = 1L,
                        updatedAt = 2L,
                    ),
                ),
            )
            workspaceDao.replaceProjects(
                owner,
                listOf(
                    WorkspaceProjectEntity(
                        ownerId = owner,
                        id = "project-1",
                        name = "Launch",
                        description = null,
                        color = "#112233",
                        status = "active",
                        summaryTotalCount = 1,
                        summaryCompletedCount = 0,
                        summaryCanComplete = true,
                        summaryCompletionRate = 0,
                        createdAt = 1L,
                        updatedAt = 2L,
                    ),
                ),
            )
            assertEquals(1, workspaceDao.observePage(owner, "query-key", page = 1).first()!!.tasks.size)

            val cleaner =
                RoomSessionCacheCleaner(
                    database = database,
                    ioDispatcher = UnconfinedTestDispatcher(testScheduler),
                )
            cleaner.clear()

            assertEquals(0, database.syncMetadataDao().count())
            assertNull(workspaceDao.observePage(owner, "query-key", page = 1).first())
            assertNull(workspaceDao.observeTask(owner, "task-1").first())
            assertNull(workspaceDao.observeTask(owner, "detail-only").first())
            assertEquals(emptyList<WorkspaceCategoryEntity>(), workspaceDao.observeCategories(owner).first())
            assertEquals(emptyList<WorkspaceProjectEntity>(), workspaceDao.observeProjects(owner).first())
        }
}
