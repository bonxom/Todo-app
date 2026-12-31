package click.orbittodo.android.core.database

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.ExperimentalCoroutinesApi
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
}
