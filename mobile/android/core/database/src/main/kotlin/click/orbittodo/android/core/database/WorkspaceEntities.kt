package click.orbittodo.android.core.database

import androidx.room.ColumnInfo
import androidx.room.Embedded
import androidx.room.Entity
import androidx.room.Index

object WorkspaceCollectionKeys {
    const val CATEGORIES: String = "categories"
    const val PROJECTS: String = "projects"
}

@Entity(
    tableName = "workspace_tasks",
    primaryKeys = ["owner_id", "id"],
    indices = [
        Index(
            name = "index_workspace_tasks_owner_id_category_id",
            value = ["owner_id", "category_id"],
        ),
        Index(
            name = "index_workspace_tasks_owner_id_project_id",
            value = ["owner_id", "project_id"],
        ),
    ],
)
data class WorkspaceTaskEntity(
    @ColumnInfo(name = "owner_id")
    val ownerId: String,
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "title")
    val title: String,
    @ColumnInfo(name = "description")
    val description: String?,
    @ColumnInfo(name = "status")
    val status: String,
    @ColumnInfo(name = "priority")
    val priority: String,
    @ColumnInfo(name = "category_id")
    val categoryId: String?,
    @ColumnInfo(name = "project_id")
    val projectId: String?,
    @ColumnInfo(name = "start_date")
    val startDate: Long?,
    @ColumnInfo(name = "due_date")
    val dueDate: Long?,
    @ColumnInfo(name = "completed_at")
    val completedAt: Long?,
    @ColumnInfo(name = "created_at")
    val createdAt: Long?,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long?,
)

@Entity(
    tableName = "workspace_categories",
    primaryKeys = ["owner_id", "id"],
)
data class WorkspaceCategoryEntity(
    @ColumnInfo(name = "owner_id")
    val ownerId: String,
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "name")
    val name: String,
    @ColumnInfo(name = "description")
    val description: String?,
    @ColumnInfo(name = "created_at")
    val createdAt: Long?,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long?,
)

@Entity(
    tableName = "workspace_projects",
    primaryKeys = ["owner_id", "id"],
)
data class WorkspaceProjectEntity(
    @ColumnInfo(name = "owner_id")
    val ownerId: String,
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "name")
    val name: String,
    @ColumnInfo(name = "description")
    val description: String?,
    @ColumnInfo(name = "color")
    val color: String?,
    @ColumnInfo(name = "status")
    val status: String,
    @ColumnInfo(name = "summary_total_count")
    val summaryTotalCount: Int = 0,
    @ColumnInfo(name = "summary_finished_count")
    val summaryFinishedCount: Int = 0,
    @ColumnInfo(name = "summary_pending_count")
    val summaryPendingCount: Int = 0,
    @ColumnInfo(name = "summary_in_progress_count")
    val summaryInProgressCount: Int = 0,
    @ColumnInfo(name = "summary_completed_count")
    val summaryCompletedCount: Int = 0,
    @ColumnInfo(name = "summary_given_up_count")
    val summaryGivenUpCount: Int = 0,
    @ColumnInfo(name = "summary_scheduled_count")
    val summaryScheduledCount: Int = 0,
    @ColumnInfo(name = "summary_can_complete")
    val summaryCanComplete: Boolean = false,
    @ColumnInfo(name = "summary_completion_rate")
    val summaryCompletionRate: Int = 0,
    @ColumnInfo(name = "summary_stale")
    val summaryStale: Boolean = false,
    @ColumnInfo(name = "created_at")
    val createdAt: Long? = null,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long? = null,
)

@Entity(
    tableName = "workspace_query_pages",
    primaryKeys = ["owner_id", "query_key", "page_no"],
    indices = [
        Index(
            name = "index_workspace_query_pages_owner_id_last_synced_at_epoch_ms",
            value = ["owner_id", "last_synced_at_epoch_ms"],
        ),
    ],
)
data class WorkspaceQueryPageEntity(
    @ColumnInfo(name = "owner_id")
    val ownerId: String,
    @ColumnInfo(name = "query_key")
    val queryKey: String,
    @ColumnInfo(name = "page_no")
    val pageNo: Int,
    @ColumnInfo(name = "page_size")
    val pageSize: Int,
    @ColumnInfo(name = "total_count")
    val totalCount: Int,
    @ColumnInfo(name = "total_page")
    val totalPage: Int,
    @ColumnInfo(name = "last_synced_at_epoch_ms")
    val lastSyncedAtEpochMs: Long,
    @ColumnInfo(name = "stale")
    val stale: Boolean,
)

@Entity(
    tableName = "workspace_query_members",
    primaryKeys = ["owner_id", "query_key", "page_no", "position"],
    indices = [
        Index(
            name = "index_workspace_query_members_owner_id_task_id",
            value = ["owner_id", "task_id"],
        ),
    ],
)
data class WorkspaceQueryMemberEntity(
    @ColumnInfo(name = "owner_id")
    val ownerId: String,
    @ColumnInfo(name = "query_key")
    val queryKey: String,
    @ColumnInfo(name = "page_no")
    val pageNo: Int,
    @ColumnInfo(name = "position")
    val position: Int,
    @ColumnInfo(name = "task_id")
    val taskId: String,
)

@Entity(
    tableName = "workspace_collection_state",
    primaryKeys = ["owner_id", "collection_key"],
)
data class WorkspaceCollectionStateEntity(
    @ColumnInfo(name = "owner_id")
    val ownerId: String,
    @ColumnInfo(name = "collection_key")
    val collectionKey: String,
    @ColumnInfo(name = "last_synced_at_epoch_ms")
    val lastSyncedAtEpochMs: Long,
    @ColumnInfo(name = "stale")
    val stale: Boolean,
)

data class CachedPage(
    val tasks: List<WorkspaceTaskEntity>,
    val pageNo: Int,
    val pageSize: Int,
    val totalCount: Int,
    val totalPage: Int,
    val lastSyncedAtEpochMs: Long,
    val stale: Boolean,
)

data class CachedCollection<T>(
    val items: List<T>,
    val lastSyncedAtEpochMs: Long,
    val stale: Boolean,
)

data class QueryPageTaskJoinRow(
    @Embedded(prefix = "page_")
    val page: WorkspaceQueryPageEntity,
    @Embedded(prefix = "task_")
    val task: WorkspaceTaskEntity?,
)

data class CategoryCollectionJoinRow(
    @Embedded(prefix = "state_")
    val state: WorkspaceCollectionStateEntity,
    @Embedded(prefix = "item_")
    val item: WorkspaceCategoryEntity?,
)

data class ProjectCollectionJoinRow(
    @Embedded(prefix = "state_")
    val state: WorkspaceCollectionStateEntity,
    @Embedded(prefix = "item_")
    val item: WorkspaceProjectEntity?,
)
