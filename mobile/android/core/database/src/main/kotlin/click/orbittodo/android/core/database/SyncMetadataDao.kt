package click.orbittodo.android.core.database

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

@Dao
interface SyncMetadataDao {
    @Query("SELECT * FROM sync_metadata WHERE resource_key = :resourceKey")
    suspend fun getByKey(resourceKey: String): SyncMetadataEntity?

    @Query("SELECT COUNT(*) FROM sync_metadata")
    suspend fun count(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(entity: SyncMetadataEntity)
}
