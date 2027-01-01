package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.network.api.WorkspaceApi
import click.orbittodo.android.core.network.api.applyParent
import click.orbittodo.android.core.network.api.applyTask
import click.orbittodo.android.core.network.api.fetchTasks
import click.orbittodo.android.core.network.auth.RequestSessionTag
import click.orbittodo.android.core.network.dto.toDomain
import javax.inject.Inject
import javax.inject.Singleton

interface WorkspaceRemote {
    suspend fun tasks(
        session: WorkspaceSession,
        query: TaskQuery,
        pageNo: Int,
        pageSize: Int,
    ): Page<Task>

    suspend fun task(
        session: WorkspaceSession,
        id: String,
    ): Task

    suspend fun categories(session: WorkspaceSession): List<Category>

    suspend fun projects(session: WorkspaceSession): List<Project>

    suspend fun applyTask(
        session: WorkspaceSession,
        change: TaskChange,
    ): Task?

    suspend fun applyParent(
        session: WorkspaceSession,
        change: ParentChange,
    )
}

@Singleton
class RetrofitWorkspaceRemote
    @Inject
    constructor(
        private val api: WorkspaceApi,
    ) : WorkspaceRemote {
        override suspend fun tasks(
            session: WorkspaceSession,
            query: TaskQuery,
            pageNo: Int,
            pageSize: Int,
        ): Page<Task> =
            api.fetchTasks(
                tag = session.toRequestSessionTag(),
                query = query,
                pageNo = pageNo,
                pageSize = pageSize,
            )

        override suspend fun task(
            session: WorkspaceSession,
            id: String,
        ): Task =
            api.task(
                tag = session.toRequestSessionTag(),
                id = id,
            ).toDomain()

        override suspend fun categories(session: WorkspaceSession): List<Category> =
            api.categories(tag = session.toRequestSessionTag()).toDomain()

        override suspend fun projects(session: WorkspaceSession): List<Project> =
            api.projects(tag = session.toRequestSessionTag()).toDomain()

        override suspend fun applyTask(
            session: WorkspaceSession,
            change: TaskChange,
        ): Task? =
            api.applyTask(
                tag = session.toRequestSessionTag(),
                change = change,
            )

        override suspend fun applyParent(
            session: WorkspaceSession,
            change: ParentChange,
        ) {
            api.applyParent(
                tag = session.toRequestSessionTag(),
                change = change,
            )
        }

        private fun WorkspaceSession.toRequestSessionTag(): RequestSessionTag = RequestSessionTag(revision = revision)
    }
