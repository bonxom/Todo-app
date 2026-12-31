package click.orbittodo.android.core.database

import androidx.room.Database
import androidx.room.RoomDatabase

@Database(
    entities = [SyncMetadataEntity::class],
    version = 1,
    exportSchema = false,
)
abstract class OrbitDatabase : RoomDatabase() {
    abstract fun syncMetadataDao(): SyncMetadataDao
}
