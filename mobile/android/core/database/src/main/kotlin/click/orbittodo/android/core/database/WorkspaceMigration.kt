package click.orbittodo.android.core.database

import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

val MIGRATION_1_2: Migration =
    object : Migration(1, 2) {
        override fun migrate(db: SupportSQLiteDatabase) {
            createWorkspaceTasksTable(db)
            createWorkspaceCategoriesTable(db)
            createWorkspaceProjectsTable(db)
            createWorkspaceQueryPagesTable(db)
            createWorkspaceQueryMembersTable(db)
            createWorkspaceCollectionStateTable(db)
        }
    }

private fun createWorkspaceTasksTable(db: SupportSQLiteDatabase) {
    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS `workspace_tasks` (
            `owner_id` TEXT NOT NULL,
            `id` TEXT NOT NULL,
            `title` TEXT NOT NULL,
            `description` TEXT,
            `status` TEXT NOT NULL,
            `priority` TEXT NOT NULL,
            `category_id` TEXT,
            `project_id` TEXT,
            `start_date` INTEGER,
            `due_date` INTEGER,
            `completed_at` INTEGER,
            `created_at` INTEGER,
            `updated_at` INTEGER,
            PRIMARY KEY(`owner_id`, `id`)
        )
        """.trimIndent(),
    )
    db.execSQL(
        """
        CREATE INDEX IF NOT EXISTS `index_workspace_tasks_owner_id_category_id`
        ON `workspace_tasks` (`owner_id`, `category_id`)
        """.trimIndent(),
    )
    db.execSQL(
        """
        CREATE INDEX IF NOT EXISTS `index_workspace_tasks_owner_id_project_id`
        ON `workspace_tasks` (`owner_id`, `project_id`)
        """.trimIndent(),
    )
}

private fun createWorkspaceCategoriesTable(db: SupportSQLiteDatabase) {
    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS `workspace_categories` (
            `owner_id` TEXT NOT NULL,
            `id` TEXT NOT NULL,
            `name` TEXT NOT NULL,
            `description` TEXT,
            `created_at` INTEGER,
            `updated_at` INTEGER,
            PRIMARY KEY(`owner_id`, `id`)
        )
        """.trimIndent(),
    )
}

private fun createWorkspaceProjectsTable(db: SupportSQLiteDatabase) {
    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS `workspace_projects` (
            `owner_id` TEXT NOT NULL,
            `id` TEXT NOT NULL,
            `name` TEXT NOT NULL,
            `description` TEXT,
            `color` TEXT,
            `status` TEXT NOT NULL,
            `summary_total_count` INTEGER NOT NULL,
            `summary_finished_count` INTEGER NOT NULL,
            `summary_pending_count` INTEGER NOT NULL,
            `summary_in_progress_count` INTEGER NOT NULL,
            `summary_completed_count` INTEGER NOT NULL,
            `summary_given_up_count` INTEGER NOT NULL,
            `summary_scheduled_count` INTEGER NOT NULL,
            `summary_can_complete` INTEGER NOT NULL,
            `summary_completion_rate` INTEGER NOT NULL,
            `summary_stale` INTEGER NOT NULL,
            `created_at` INTEGER,
            `updated_at` INTEGER,
            PRIMARY KEY(`owner_id`, `id`)
        )
        """.trimIndent(),
    )
}

private fun createWorkspaceQueryPagesTable(db: SupportSQLiteDatabase) {
    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS `workspace_query_pages` (
            `owner_id` TEXT NOT NULL,
            `query_key` TEXT NOT NULL,
            `page_no` INTEGER NOT NULL,
            `page_size` INTEGER NOT NULL,
            `total_count` INTEGER NOT NULL,
            `total_page` INTEGER NOT NULL,
            `last_synced_at_epoch_ms` INTEGER NOT NULL,
            `stale` INTEGER NOT NULL,
            PRIMARY KEY(`owner_id`, `query_key`, `page_no`)
        )
        """.trimIndent(),
    )
    db.execSQL(
        """
        CREATE INDEX IF NOT EXISTS `index_workspace_query_pages_owner_id_last_synced_at_epoch_ms`
        ON `workspace_query_pages` (`owner_id`, `last_synced_at_epoch_ms`)
        """.trimIndent(),
    )
}

private fun createWorkspaceQueryMembersTable(db: SupportSQLiteDatabase) {
    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS `workspace_query_members` (
            `owner_id` TEXT NOT NULL,
            `query_key` TEXT NOT NULL,
            `page_no` INTEGER NOT NULL,
            `position` INTEGER NOT NULL,
            `task_id` TEXT NOT NULL,
            PRIMARY KEY(`owner_id`, `query_key`, `page_no`, `position`)
        )
        """.trimIndent(),
    )
    db.execSQL(
        """
        CREATE INDEX IF NOT EXISTS `index_workspace_query_members_owner_id_task_id`
        ON `workspace_query_members` (`owner_id`, `task_id`)
        """.trimIndent(),
    )
}

private fun createWorkspaceCollectionStateTable(db: SupportSQLiteDatabase) {
    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS `workspace_collection_state` (
            `owner_id` TEXT NOT NULL,
            `collection_key` TEXT NOT NULL,
            `last_synced_at_epoch_ms` INTEGER NOT NULL,
            `stale` INTEGER NOT NULL,
            PRIMARY KEY(`owner_id`, `collection_key`)
        )
        """.trimIndent(),
    )
}
