package click.orbittodo.android.core.database

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WorkspaceMigrationTest {
    private lateinit var context: Context
    private lateinit var database: OrbitDatabase

    @Before
    fun setUp() {
        context = ApplicationProvider.getApplicationContext()
        context.deleteDatabase(DATABASE_NAME)
        createVersionOneFixture()
    }

    @After
    fun tearDown() {
        if (::database.isInitialized) {
            database.close()
        }
        context.deleteDatabase(DATABASE_NAME)
    }

    @Test
    fun `opens a real v1 database via the production builder and retains metadata`() =
        runTest {
            database = DatabaseModule.provideOrbitDatabase(context)

            assertEquals(
                42L,
                database.syncMetadataDao().getByKey("v1-fixture")?.lastSyncedAtEpochMs,
            )

            val workspaceDao = database.workspaceDao()
            val cached =
                CachedPage(
                    tasks =
                        listOf(
                            WorkspaceTaskEntity(
                                ownerId = "owner-a",
                                id = "task-1",
                                title = "Migrated workspace",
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
                            ),
                        ),
                    pageNo = 1,
                    pageSize = 20,
                    totalCount = 1,
                    totalPage = 1,
                    lastSyncedAtEpochMs = 3L,
                    stale = false,
                )

            assertNull(workspaceDao.observePage("owner-a", "query-key", page = 1).first())
            workspaceDao.replacePage("owner-a", "query-key", cached)

            assertEquals(
                cached,
                workspaceDao.observePage("owner-a", "query-key", page = 1).first(),
            )
        }

    @Test
    fun `reopening the migrated database keeps v2 workspace rows and metadata`() =
        runTest {
            database = DatabaseModule.provideOrbitDatabase(context)
            val page =
                CachedPage(
                    tasks = emptyList(),
                    pageNo = 1,
                    pageSize = 20,
                    totalCount = 0,
                    totalPage = 0,
                    lastSyncedAtEpochMs = 50L,
                    stale = false,
                )
            database.workspaceDao().replacePage("owner-a", "empty-query", page)
            database.close()

            database = DatabaseModule.provideOrbitDatabase(context)

            assertEquals(
                42L,
                database.syncMetadataDao().getByKey("v1-fixture")?.lastSyncedAtEpochMs,
            )
            assertEquals(
                page,
                database.workspaceDao().observePage("owner-a", "empty-query", page = 1).first(),
            )
        }

    private fun createVersionOneFixture() {
        val databaseFile = context.getDatabasePath(DATABASE_NAME)
        databaseFile.parentFile?.mkdirs()
        val sqlite = SQLiteDatabase.openOrCreateDatabase(databaseFile, null)
        try {
            sqlite.execSQL(
                """
                CREATE TABLE IF NOT EXISTS sync_metadata (
                    resource_key TEXT NOT NULL,
                    last_synced_at_epoch_ms INTEGER NOT NULL,
                    PRIMARY KEY(resource_key)
                )
                """.trimIndent(),
            )
            sqlite.execSQL("INSERT INTO sync_metadata VALUES ('v1-fixture', 42)")
            sqlite.version = 1
        } finally {
            sqlite.close()
        }
    }

    private companion object {
        const val DATABASE_NAME = "orbit.db"
    }
}
