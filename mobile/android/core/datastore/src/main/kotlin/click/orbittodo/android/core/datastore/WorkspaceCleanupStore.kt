package click.orbittodo.android.core.datastore

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import javax.inject.Inject
import javax.inject.Qualifier
import javax.inject.Singleton

@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class WorkspaceCleanupDataStore

interface WorkspaceCleanupStore {
    val cleanupRequired: Flow<Boolean>

    suspend fun markCleanupRequired()

    suspend fun clearCleanupRequired()
}

@Singleton
class DataStoreWorkspaceCleanupStore
    @Inject
    constructor(
        @WorkspaceCleanupDataStore private val dataStore: DataStore<Preferences>,
    ) : WorkspaceCleanupStore {
        override val cleanupRequired: Flow<Boolean> =
            dataStore.data.map { prefs ->
                prefs[CLEANUP_REQUIRED_KEY] ?: false
            }

        override suspend fun markCleanupRequired() {
            dataStore.edit { prefs ->
                prefs[CLEANUP_REQUIRED_KEY] = true
            }
        }

        override suspend fun clearCleanupRequired() {
            dataStore.edit { prefs ->
                prefs[CLEANUP_REQUIRED_KEY] = false
            }
        }

        companion object {
            internal val CLEANUP_REQUIRED_KEY = booleanPreferencesKey("cleanup_required")
        }
    }
