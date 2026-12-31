package click.orbittodo.android.core.datastore

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.preferencesDataStoreFile
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class DataStoreModule {
    @Binds
    @Singleton
    abstract fun bindUserPreferencesStore(impl: DataStoreUserPreferencesStore): UserPreferencesStore

    companion object {
        private const val USER_PREFS_STORE_NAME = "orbit_user_preferences"

        @Provides
        @Singleton
        @UserPrefsDataStore
        fun provideUserPrefsDataStore(
            @ApplicationContext context: Context,
        ): DataStore<Preferences> =
            PreferenceDataStoreFactory.create(
                produceFile = { context.preferencesDataStoreFile(USER_PREFS_STORE_NAME) },
            )
    }
}
