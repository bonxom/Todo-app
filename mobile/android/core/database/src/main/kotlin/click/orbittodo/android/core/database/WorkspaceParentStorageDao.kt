package click.orbittodo.android.core.database

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface WorkspaceParentStorageDao {
    @Query(
        """
        SELECT * FROM workspace_categories
        WHERE owner_id = :owner
        ORDER BY name COLLATE NOCASE ASC, id ASC
        """,
    )
    fun observeCategories(owner: String): Flow<List<WorkspaceCategoryEntity>>

    @Transaction
    @Query(
        """
        SELECT
            s.owner_id AS state_owner_id,
            s.collection_key AS state_collection_key,
            s.last_synced_at_epoch_ms AS state_last_synced_at_epoch_ms,
            s.stale AS state_stale,
            c.owner_id AS item_owner_id,
            c.id AS item_id,
            c.name AS item_name,
            c.description AS item_description,
            c.created_at AS item_created_at,
            c.updated_at AS item_updated_at
        FROM workspace_collection_state s
        LEFT JOIN workspace_categories c
            ON s.owner_id = c.owner_id
        WHERE s.owner_id = :owner
          AND s.collection_key = :collectionKey
        ORDER BY c.name COLLATE NOCASE ASC, c.id ASC
        """,
    )
    fun observeCategoriesJoinRows(
        owner: String,
        collectionKey: String,
    ): Flow<List<CategoryCollectionJoinRow>>

    @Upsert
    suspend fun upsertCategories(categories: List<WorkspaceCategoryEntity>)

    @Query(
        """
        DELETE FROM workspace_categories
        WHERE owner_id = :owner
        """,
    )
    suspend fun deleteAllCategories(owner: String)

    @Query(
        """
        DELETE FROM workspace_categories
        WHERE owner_id = :owner AND id = :categoryId
        """,
    )
    suspend fun deleteCategory(
        owner: String,
        categoryId: String,
    )

    @Query(
        """
        SELECT * FROM workspace_projects
        WHERE owner_id = :owner
        ORDER BY name COLLATE NOCASE ASC, id ASC
        """,
    )
    fun observeProjects(owner: String): Flow<List<WorkspaceProjectEntity>>

    @Transaction
    @Query(
        """
        SELECT
            s.owner_id AS state_owner_id,
            s.collection_key AS state_collection_key,
            s.last_synced_at_epoch_ms AS state_last_synced_at_epoch_ms,
            s.stale AS state_stale,
            p.owner_id AS item_owner_id,
            p.id AS item_id,
            p.name AS item_name,
            p.description AS item_description,
            p.color AS item_color,
            p.status AS item_status,
            p.summary_total_count AS item_summary_total_count,
            p.summary_finished_count AS item_summary_finished_count,
            p.summary_pending_count AS item_summary_pending_count,
            p.summary_in_progress_count AS item_summary_in_progress_count,
            p.summary_completed_count AS item_summary_completed_count,
            p.summary_given_up_count AS item_summary_given_up_count,
            p.summary_scheduled_count AS item_summary_scheduled_count,
            p.summary_can_complete AS item_summary_can_complete,
            p.summary_completion_rate AS item_summary_completion_rate,
            p.summary_stale AS item_summary_stale,
            p.created_at AS item_created_at,
            p.updated_at AS item_updated_at
        FROM workspace_collection_state s
        LEFT JOIN workspace_projects p
            ON s.owner_id = p.owner_id
        WHERE s.owner_id = :owner
          AND s.collection_key = :collectionKey
        ORDER BY p.name COLLATE NOCASE ASC, p.id ASC
        """,
    )
    fun observeProjectsJoinRows(
        owner: String,
        collectionKey: String,
    ): Flow<List<ProjectCollectionJoinRow>>

    @Upsert
    suspend fun upsertProjects(projects: List<WorkspaceProjectEntity>)

    @Query(
        """
        DELETE FROM workspace_projects
        WHERE owner_id = :owner
        """,
    )
    suspend fun deleteAllProjects(owner: String)

    @Query(
        """
        DELETE FROM workspace_projects
        WHERE owner_id = :owner AND id = :projectId
        """,
    )
    suspend fun deleteProject(
        owner: String,
        projectId: String,
    )

    @Query(
        """
        UPDATE workspace_projects
        SET summary_stale = 1
        WHERE owner_id = :owner
        """,
    )
    suspend fun markProjectSummariesStale(owner: String)

    @Upsert
    suspend fun upsertCollectionState(state: WorkspaceCollectionStateEntity)

    @Query(
        """
        UPDATE workspace_collection_state
        SET stale = 1
        WHERE owner_id = :owner AND collection_key = :collectionKey
        """,
    )
    suspend fun markCollectionStale(
        owner: String,
        collectionKey: String,
    )
}
