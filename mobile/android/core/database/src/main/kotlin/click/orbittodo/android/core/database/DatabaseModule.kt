package click.orbittodo.android.core.database

import android.content.Context
import androidx.room.Room
import dagger.Binds
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import dagger.multibindings.IntoSet
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
abstract class DatabaseModule {
    @Binds
    @IntoSet
    abstract fun bindRoomSessionCacheCleaner(cleaner: RoomSessionCacheCleaner): SessionCacheCleaner

    companion object {
        private const val DATABASE_NAME = "orbit.db"

        @Provides
        @Singleton
        fun provideOrbitDatabase(
            @ApplicationContext context: Context,
        ): OrbitDatabase =
            Room.databaseBuilder(
                context,
                OrbitDatabase::class.java,
                DATABASE_NAME,
            )
                .addMigrations(MIGRATION_1_2)
                .build()

        @Provides
        fun provideSyncMetadataDao(database: OrbitDatabase): SyncMetadataDao = database.syncMetadataDao()

        @Provides
        fun provideWorkspaceDao(database: OrbitDatabase): WorkspaceDao = database.workspaceDao()
    }
}
