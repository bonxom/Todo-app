package click.orbittodo.android.core.datastore

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

class WorkspaceCleanupStoreTest {
    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun `defaults to no cleanup required`() =
        runTest {
            val store =
                DataStoreWorkspaceCleanupStore(
                    createDataStore(backgroundScope, "cleanup_default.preferences_pb"),
                )

            assertFalse(store.cleanupRequired.first())
        }

    @Test
    fun `marks and clears cleanup requirement`() =
        runTest {
            val store =
                DataStoreWorkspaceCleanupStore(
                    createDataStore(backgroundScope, "cleanup_toggle.preferences_pb"),
                )

            store.markCleanupRequired()
            assertTrue(store.cleanupRequired.first())

            store.clearCleanupRequired()
            assertFalse(store.cleanupRequired.first())
        }

    @Test
    fun `persists cleanup requirement across store recreation`() =
        runTest {
            val file = File(tempFolder.newFolder(), "cleanup_persisted.preferences_pb")
            val firstScope = CoroutineScope(SupervisorJob() + StandardTestDispatcher(testScheduler))
            val firstStore =
                DataStoreWorkspaceCleanupStore(
                    PreferenceDataStoreFactory.create(
                        scope = firstScope,
                        produceFile = { file },
                    ),
                )

            firstStore.markCleanupRequired()
            assertTrue(firstStore.cleanupRequired.first())
            firstScope.coroutineContext[Job]!!.cancelAndJoin()

            val reopenedStore =
                DataStoreWorkspaceCleanupStore(
                    PreferenceDataStoreFactory.create(
                        scope = backgroundScope,
                        produceFile = { file },
                    ),
                )
            assertTrue(reopenedStore.cleanupRequired.first())

            reopenedStore.clearCleanupRequired()
            assertFalse(reopenedStore.cleanupRequired.first())
        }

    private fun createDataStore(
        scope: CoroutineScope,
        fileName: String,
    ): DataStore<Preferences> =
        PreferenceDataStoreFactory.create(
            scope = scope,
            produceFile = { File(tempFolder.newFolder(), fileName) },
        )
}
