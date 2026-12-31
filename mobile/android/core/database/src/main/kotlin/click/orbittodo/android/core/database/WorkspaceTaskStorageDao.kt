package click.orbittodo.android.core.database

import androidx.room.Dao
import androidx.room.Query
import androidx.room.Upsert
import kotlinx.coroutines.flow.Flow

@Dao
interface WorkspaceTaskStorageDao {
    @Query(
        """
        SELECT * FROM workspace_tasks
        WHERE owner_id = :owner AND id = :taskId
        """,
    )
    fun observeTask(
        owner: String,
        taskId: String,
    ): Flow<WorkspaceTaskEntity?>

    @Upsert
    suspend fun upsertTasks(tasks: List<WorkspaceTaskEntity>)

    @Query(
        """
        DELETE FROM workspace_tasks
        WHERE owner_id = :owner AND id = :taskId
        """,
    )
    suspend fun deleteTask(
        owner: String,
        taskId: String,
    )

    @Query(
        """
        DELETE FROM workspace_query_members
        WHERE owner_id = :owner AND task_id = :taskId
        """,
    )
    suspend fun deleteTaskMemberships(
        owner: String,
        taskId: String,
    )

    @Query(
        """
        DELETE FROM workspace_tasks
        WHERE owner_id = :owner
          AND NOT EXISTS (
              SELECT 1
              FROM workspace_query_members m
              WHERE m.owner_id = workspace_tasks.owner_id
                AND m.task_id = workspace_tasks.id
          )
        """,
    )
    suspend fun deleteUnreferencedTasks(owner: String)

    @Query(
        """
        DELETE FROM workspace_tasks
        WHERE owner_id = :owner
          AND id NOT IN (:keepTaskIds)
          AND NOT EXISTS (
              SELECT 1
              FROM workspace_query_members m
              WHERE m.owner_id = workspace_tasks.owner_id
                AND m.task_id = workspace_tasks.id
          )
        """,
    )
    suspend fun deleteUnreferencedTasksExcluding(
        owner: String,
        keepTaskIds: List<String>,
    )

    @Query(
        """
        DELETE FROM workspace_tasks
        WHERE owner_id = :owner
          AND id IN (:candidateTaskIds)
          AND NOT EXISTS (
              SELECT 1
              FROM workspace_query_members m
              WHERE m.owner_id = workspace_tasks.owner_id
                AND m.task_id = workspace_tasks.id
          )
        """,
    )
    suspend fun deleteUnreferencedTasksIn(
        owner: String,
        candidateTaskIds: List<String>,
    )

    @Query(
        """
        UPDATE workspace_tasks
        SET category_id = NULL
        WHERE owner_id = :owner AND category_id = :categoryId
        """,
    )
    suspend fun clearTaskCategoryLink(
        owner: String,
        categoryId: String,
    )

    @Query(
        """
        UPDATE workspace_tasks
        SET project_id = NULL
        WHERE owner_id = :owner AND project_id = :projectId
        """,
    )
    suspend fun clearTaskProjectLink(
        owner: String,
        projectId: String,
    )
}
