package click.orbittodo.android.core.database

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.PrimaryKey

@Entity(tableName = "sync_metadata")
data class SyncMetadataEntity(
    @PrimaryKey
    @ColumnInfo(name = "resource_key")
    val resourceKey: String,
    @ColumnInfo(name = "last_synced_at_epoch_ms")
    val lastSyncedAtEpochMs: Long,
)
