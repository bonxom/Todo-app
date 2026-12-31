package click.orbittodo.android.core.database

import androidx.room.Database
import androidx.room.RoomDatabase

@Database(
    entities = [
        SyncMetadataEntity::class,
        WorkspaceTaskEntity::class,
        WorkspaceCategoryEntity::class,
        WorkspaceProjectEntity::class,
        WorkspaceQueryPageEntity::class,
        WorkspaceQueryMemberEntity::class,
        WorkspaceCollectionStateEntity::class,
    ],
    version = 2,
    exportSchema = false,
)
abstract class OrbitDatabase : RoomDatabase() {
    private val workspaceDaoInstance: WorkspaceDao by lazy { RoomWorkspaceDao(this) }

    abstract fun syncMetadataDao(): SyncMetadataDao

    abstract fun workspaceTaskStorageDao(): WorkspaceTaskStorageDao

    abstract fun workspacePageStorageDao(): WorkspacePageStorageDao

    abstract fun workspaceParentStorageDao(): WorkspaceParentStorageDao

    fun workspaceDao(): WorkspaceDao = workspaceDaoInstance
}
