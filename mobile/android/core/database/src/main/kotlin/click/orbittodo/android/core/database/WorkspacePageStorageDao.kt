package click.orbittodo.android.core.database

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Transaction
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface WorkspacePageStorageDao {
    @Transaction
    @Query(
        """
        SELECT
            p.owner_id AS page_owner_id,
            p.query_key AS page_query_key,
            p.page_no AS page_page_no,
            p.page_size AS page_page_size,
            p.total_count AS page_total_count,
            p.total_page AS page_total_page,
            p.last_synced_at_epoch_ms AS page_last_synced_at_epoch_ms,
            p.stale AS page_stale,
            t.owner_id AS task_owner_id,
            t.id AS task_id,
            t.title AS task_title,
            t.description AS task_description,
            t.status AS task_status,
            t.priority AS task_priority,
            t.category_id AS task_category_id,
            t.project_id AS task_project_id,
            t.start_date AS task_start_date,
            t.due_date AS task_due_date,
            t.completed_at AS task_completed_at,
            t.created_at AS task_created_at,
            t.updated_at AS task_updated_at
        FROM workspace_query_pages p
        LEFT JOIN workspace_query_members m
            ON p.owner_id = m.owner_id
            AND p.query_key = m.query_key
            AND p.page_no = m.page_no
        LEFT JOIN workspace_tasks t
            ON m.owner_id = t.owner_id
            AND m.task_id = t.id
        WHERE p.owner_id = :owner
          AND p.query_key = :key
          AND p.page_no = :page
        ORDER BY m.position ASC
        """,
    )
    fun observePageJoinRows(
        owner: String,
        key: String,
        page: Int,
    ): Flow<List<QueryPageTaskJoinRow>>

    @Transaction
    @Query(
        """
        SELECT
            p.owner_id AS page_owner_id,
            p.query_key AS page_query_key,
            p.page_no AS page_page_no,
            p.page_size AS page_page_size,
            p.total_count AS page_total_count,
            p.total_page AS page_total_page,
            p.last_synced_at_epoch_ms AS page_last_synced_at_epoch_ms,
            p.stale AS page_stale,
            t.owner_id AS task_owner_id,
            t.id AS task_id,
            t.title AS task_title,
            t.description AS task_description,
            t.status AS task_status,
            t.priority AS task_priority,
            t.category_id AS task_category_id,
            t.project_id AS task_project_id,
            t.start_date AS task_start_date,
            t.due_date AS task_due_date,
            t.completed_at AS task_completed_at,
            t.created_at AS task_created_at,
            t.updated_at AS task_updated_at
        FROM workspace_query_pages p
        LEFT JOIN workspace_query_members m
            ON p.owner_id = m.owner_id
            AND p.query_key = m.query_key
            AND p.page_no = m.page_no
        LEFT JOIN workspace_tasks t
            ON m.owner_id = t.owner_id
            AND m.task_id = t.id
        WHERE p.owner_id = :owner
          AND p.query_key = :key
        ORDER BY p.page_no ASC, m.position ASC
        """,
    )
    fun observePagesJoinRows(
        owner: String,
        key: String,
    ): Flow<List<QueryPageTaskJoinRow>>

    @Upsert
    suspend fun upsertQueryPages(pages: List<WorkspaceQueryPageEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertQueryMembers(members: List<WorkspaceQueryMemberEntity>)

    @Query(
        """
        SELECT DISTINCT task_id
        FROM workspace_query_members
        WHERE owner_id = :owner
          AND query_key = :key
          AND page_no BETWEEN :fromPage AND :toPage
        """,
    )
    suspend fun getTaskIdsInRange(
        owner: String,
        key: String,
        fromPage: Int,
        toPage: Int,
    ): List<String>

    @Query(
        """
        DELETE FROM workspace_query_members
        WHERE owner_id = :owner
          AND query_key = :key
          AND page_no BETWEEN :fromPage AND :toPage
        """,
    )
    suspend fun deleteQueryMembersInRange(
        owner: String,
        key: String,
        fromPage: Int,
        toPage: Int,
    )

    @Query(
        """
        DELETE FROM workspace_query_pages
        WHERE owner_id = :owner
          AND query_key = :key
          AND page_no BETWEEN :fromPage AND :toPage
        """,
    )
    suspend fun deleteQueryPagesInRange(
        owner: String,
        key: String,
        fromPage: Int,
        toPage: Int,
    )

    @Query(
        """
        UPDATE workspace_query_pages
        SET stale = 1
        WHERE owner_id = :owner
          AND EXISTS (
              SELECT 1
              FROM workspace_query_members m
              WHERE m.owner_id = workspace_query_pages.owner_id
                AND m.query_key = workspace_query_pages.query_key
                AND m.page_no = workspace_query_pages.page_no
                AND m.task_id = :taskId
          )
        """,
    )
    suspend fun markPagesStaleForTask(
        owner: String,
        taskId: String,
    )

    @Query(
        """
        UPDATE workspace_query_pages
        SET stale = 1
        WHERE owner_id = :owner
        """,
    )
    suspend fun markAllTaskPagesStale(owner: String)

    @Query(
        """
        SELECT query_key
        FROM workspace_query_pages
        WHERE owner_id = :owner
        GROUP BY query_key
        ORDER BY MAX(last_synced_at_epoch_ms) DESC, query_key DESC
        """,
    )
    suspend fun getQueryKeysByRecency(owner: String): List<String>

    @Query(
        """
        SELECT DISTINCT task_id
        FROM workspace_query_members
        WHERE owner_id = :owner AND query_key IN (:keys)
        """,
    )
    suspend fun getTaskIdsForQueries(
        owner: String,
        keys: List<String>,
    ): List<String>

    @Query(
        """
        DELETE FROM workspace_query_members
        WHERE owner_id = :owner AND query_key IN (:keys)
        """,
    )
    suspend fun deleteQueryMembersForQueries(
        owner: String,
        keys: List<String>,
    )

    @Query(
        """
        DELETE FROM workspace_query_pages
        WHERE owner_id = :owner AND query_key IN (:keys)
        """,
    )
    suspend fun deleteQueryPagesForQueries(
        owner: String,
        keys: List<String>,
    )
}
