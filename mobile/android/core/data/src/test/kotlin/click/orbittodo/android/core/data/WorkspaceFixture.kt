package click.orbittodo.android.core.data

import androidx.room.Room
import androidx.test.core.app.ApplicationProvider
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.data.repository.WorkspaceConnectivity
import click.orbittodo.android.core.data.repository.WorkspaceRemote
import click.orbittodo.android.core.data.repository.WorkspaceRepository
import click.orbittodo.android.core.data.repository.WorkspaceRepositoryImpl
import click.orbittodo.android.core.data.repository.WorkspaceSessions
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.OrbitDatabase
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.ParentChange
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskQuery
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import org.junit.After
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.concurrent.atomic.AtomicLong

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
abstract class WorkspaceFixture {
    private val scopeJob = SupervisorJob()
    private val scope: CoroutineScope = CoroutineScope(scopeJob + Dispatchers.Default)
    private val commitMutex = Mutex()
    private val clock = AtomicLong(INITIAL_NOW_MILLIS)

    protected val remote: FakeWorkspaceRemote = FakeWorkspaceRemote()
    protected val online: MutableStateFlow<Boolean> = MutableStateFlow(true)
    protected val current: MutableStateFlow<WorkspaceSession?> = MutableStateFlow(WorkspaceSession("a", 1L))

    private val databaseDelegate =
        lazy {
            Room.inMemoryDatabaseBuilder(
                ApplicationProvider.getApplicationContext(),
                OrbitDatabase::class.java,
            )
                .allowMainThreadQueries()
                .build()
        }
    private val database: OrbitDatabase by databaseDelegate

    private val sessions: WorkspaceSessions =
        object : WorkspaceSessions {
            override val current: StateFlow<WorkspaceSession?> = this@WorkspaceFixture.current

            override suspend fun commitIfCurrent(
                session: WorkspaceSession,
                write: suspend () -> Unit,
            ): Boolean =
                commitMutex.withLock {
                    if (this@WorkspaceFixture.current.value != session) {
                        return@withLock false
                    }
                    write()
                    true
                }
        }

    private val connectivity: WorkspaceConnectivity =
        object : WorkspaceConnectivity {
            override val online: StateFlow<Boolean> = this@WorkspaceFixture.online
        }

    private val time: TimeProvider =
        object : TimeProvider {
            override fun nowEpochMillis(): Long = clock.incrementAndGet()

            override fun defaultZoneId(): String = "UTC"
        }

    protected val repository: WorkspaceRepository by lazy {
        WorkspaceRepositoryImpl(
            remote,
            database.workspaceDao(),
            sessions,
            connectivity,
            scope,
            time,
        )
    }

    @After
    fun tearDownWorkspaceFixture() {
        scope.cancel()
        runBlocking {
            withTimeoutOrNull(TEARDOWN_TIMEOUT_MS) {
                scopeJob.join()
            }
        }
        if (databaseDelegate.isInitialized()) {
            database.close()
        }
    }

    private companion object {
        const val INITIAL_NOW_MILLIS = 1_700_000_000_000L
        const val TEARDOWN_TIMEOUT_MS = 2_000L
    }
}

class FakeWorkspaceRemote : WorkspaceRemote {
    @Volatile
    var tasks: suspend (TaskQuery, Int, Int) -> Page<Task> = { _, pageNo, pageSize ->
        Page(
            data = emptyList(),
            pageNo = pageNo,
            pageSize = pageSize,
            totalCount = 0,
            totalPage = 0,
        )
    }

    @Volatile
    var task: suspend (String) -> Task = { id ->
        error("FakeWorkspaceRemote.task not stubbed for $id")
    }

    @Volatile
    var categories: suspend () -> List<Category> = { emptyList() }

    @Volatile
    var projects: suspend () -> List<Project> = { emptyList() }

    @Volatile
    var applyTask: suspend (TaskChange) -> Task? = { change ->
        error("FakeWorkspaceRemote.applyTask not stubbed for $change")
    }

    @Volatile
    var applyParent: suspend (ParentChange) -> Unit = { change ->
        error("FakeWorkspaceRemote.applyParent not stubbed for $change")
    }

    override suspend fun tasks(
        session: WorkspaceSession,
        query: TaskQuery,
        pageNo: Int,
        pageSize: Int,
    ): Page<Task> = this.tasks.invoke(query, pageNo, pageSize)

    override suspend fun task(
        session: WorkspaceSession,
        id: String,
    ): Task = this.task.invoke(id)

    override suspend fun categories(session: WorkspaceSession): List<Category> = this.categories.invoke()

    override suspend fun projects(session: WorkspaceSession): List<Project> = this.projects.invoke()

    override suspend fun applyTask(
        session: WorkspaceSession,
        change: TaskChange,
    ): Task? = this.applyTask.invoke(change)

    override suspend fun applyParent(
        session: WorkspaceSession,
        change: ParentChange,
    ) {
        this.applyParent.invoke(change)
    }
}
