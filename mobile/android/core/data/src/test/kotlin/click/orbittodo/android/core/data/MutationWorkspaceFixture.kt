package click.orbittodo.android.core.data

import click.orbittodo.android.core.data.repository.Snapshot
import click.orbittodo.android.core.model.Category
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.Priority
import click.orbittodo.android.core.model.Project
import click.orbittodo.android.core.model.ProjectStatus
import click.orbittodo.android.core.model.ProjectSummary
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.calendarWindow
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import retrofit2.HttpException
import retrofit2.Response
import java.io.IOException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.ConcurrentHashMap

abstract class MutationWorkspaceFixture : WorkspaceFixture() {
    protected fun runBoundedTest(block: suspend CoroutineScope.() -> Unit) {
        runBlocking {
            withTimeout(TEST_TIMEOUT_MS, block)
        }
    }

    protected suspend fun <T> Deferred<T>.awaitWithinTimeout(): T = withTimeout(TIMEOUT_MS) { await() }

    protected fun serverTaskStore(vararg tasks: Task): ConcurrentHashMap<String, Task> =
        ConcurrentHashMap<String, Task>().apply {
            tasks.forEach { put(it.id, it) }
        }

    protected fun installTaskReads(store: ConcurrentHashMap<String, Task>) {
        remote.tasks = { query, pageNo, pageSize -> pageFor(store, query, pageNo, pageSize) }
        remote.task = { id ->
            store[id] ?: throw httpException(404, """{"code":"${OrbitErrorCodes.TASK_NOT_FOUND}"}""")
        }
    }

    protected fun installFailingOrTaskReads(
        store: ConcurrentHashMap<String, Task>,
        shouldFail: () -> Boolean,
    ) {
        remote.tasks = { query, pageNo, pageSize ->
            if (shouldFail()) {
                throw IOException("Task refresh failed")
            }
            pageFor(store, query, pageNo, pageSize)
        }
        remote.task = { id ->
            if (shouldFail()) {
                throw IOException("Detail refresh failed")
            }
            store[id] ?: error("Missing $id")
        }
    }

    protected fun pageFor(
        store: Map<String, Task>,
        query: TaskQuery,
        pageNo: Int,
        pageSize: Int,
    ): Page<Task> {
        val window = query.window
        val matching =
            store.values
                .filter { task ->
                    (window == null || task.dueDate?.let(window::contains) == true) &&
                        (query.status == null || task.status == query.status) &&
                        (query.categoryId == null || task.categoryId == query.categoryId) &&
                        (query.projectId == null || task.projectId == query.projectId)
                }
                .sortedBy { it.id }
        return pageOf(matching, pageNo, pageSize)
    }

    protected fun pageOf(
        items: List<Task>,
        pageNo: Int,
        pageSize: Int,
    ): Page<Task> =
        Page(
            data = items,
            pageNo = pageNo,
            pageSize = pageSize,
            totalCount = items.size,
            totalPage = if (items.isEmpty()) 0 else 1,
        )

    protected fun sampleTask(
        id: String,
        title: String,
        status: TaskStatus = TaskStatus.InProgress,
        categoryId: String? = null,
        projectId: String? = null,
        dueDate: Instant? = null,
    ): Task =
        Task(
            id = id,
            title = title,
            description = "Description of $title",
            status = status,
            priority = Priority.Medium,
            categoryId = categoryId,
            projectId = projectId,
            dueDate = dueDate,
        )

    protected fun sampleProject(
        id: String,
        name: String,
        status: ProjectStatus = ProjectStatus.Active,
        summary: ProjectSummary = ProjectSummary(),
    ): Project =
        Project(
            id = id,
            name = name,
            color = "#112233",
            status = status,
            summary = summary,
        )

    protected fun httpException(
        statusCode: Int,
        body: String,
    ): HttpException =
        HttpException(
            Response.error<Unit>(
                statusCode,
                body.toResponseBody("application/json".toMediaType()),
            ),
        )

    protected fun Snapshot<List<Task>>.taskIds(): Set<String> = value?.map(Task::id)?.toSet().orEmpty()

    protected fun Snapshot<List<Task>>.titleOf(id: String): String? = value?.find { it.id == id }?.title

    protected fun Snapshot<List<Task>>.statusOf(id: String): TaskStatus? = value?.find { it.id == id }?.status

    protected fun Snapshot<List<Category>>.categoryName(id: String): String? = value?.find { it.id == id }?.name

    protected fun Snapshot<List<Project>>.project(id: String): Project? = value?.find { it.id == id }

    protected class ActiveObserver<T>(
        scope: CoroutineScope,
        flow: Flow<Snapshot<T>>,
    ) {
        private val latest = MutableStateFlow<Snapshot<T>?>(null)
        private val job: Job = scope.launch { flow.collect { latest.value = it } }

        suspend fun await(predicate: (Snapshot<T>) -> Boolean): Snapshot<T> =
            withTimeout(TIMEOUT_MS) {
                latest.filterNotNull().first(predicate)
            }

        fun cancel() {
            job.cancel()
        }
    }

    internal companion object {
        const val TIMEOUT_MS = 5_000L
        const val TEST_TIMEOUT_MS = 20_000L
        const val ZONE_UTC = "UTC"
        val LIST_QUERY = TaskQuery()
        val DEC_CALENDAR_QUERY =
            TaskQuery(
                window = calendarWindow(LocalDate.of(2026, 12, 1), LocalDate.of(2027, 1, 1), ZoneId.of(ZONE_UTC)),
                zoneId = ZONE_UTC,
            )
        val JAN_CALENDAR_QUERY =
            TaskQuery(
                window = calendarWindow(LocalDate.of(2027, 1, 1), LocalDate.of(2027, 2, 1), ZoneId.of(ZONE_UTC)),
                zoneId = ZONE_UTC,
            )
        val DEC_10_DUE: Instant = Instant.parse("2026-12-10T10:00:00Z")
        val DEC_12_DUE: Instant = Instant.parse("2026-12-12T10:00:00Z")
        val DEC_15_DUE: Instant = Instant.parse("2026-12-15T10:00:00Z")
        val DEC_31_DUE: Instant = Instant.parse("2026-12-31T10:00:00Z")
        val JAN_01_DUE: Instant = Instant.parse("2027-01-01T10:00:00Z")
    }
}
