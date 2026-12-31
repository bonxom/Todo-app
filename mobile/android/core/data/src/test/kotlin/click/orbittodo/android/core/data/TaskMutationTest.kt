package click.orbittodo.android.core.data

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.model.OrbitErrorCodes
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import click.orbittodo.android.core.model.TaskStatus
import click.orbittodo.android.core.model.allowedActions
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.atomic.AtomicInteger

class TaskMutationTest : MutationWorkspaceFixture() {
    @Test
    fun interleavedEditsRollBackFailedAWhilePreservingSucceededB() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Alpha", dueDate = DEC_10_DUE)
            val taskB = sampleTask(id = "task-b", title = "Beta", dueDate = DEC_12_DUE)
            val store = serverTaskStore(taskA, taskB)
            installTaskReads(store)

            val startedA = CompletableDeferred<Unit>()
            val releaseA = CompletableDeferred<Task>()
            val startedB = CompletableDeferred<Unit>()
            val releaseB = CompletableDeferred<Task>()
            remote.applyTask = { change ->
                when ((change as TaskChange.Edit).id) {
                    "task-a" -> {
                        startedA.complete(Unit)
                        releaseA.await()
                    }
                    "task-b" -> {
                        startedB.complete(Unit)
                        releaseB.await().also { store[it.id] = it }
                    }
                    else -> error("Unexpected task id: ${change.id}")
                }
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.taskIds() == setOf("task-a", "task-b") }
                calendarObserver.await { it.taskIds() == setOf("task-a", "task-b") }

                val editA = async { repository.mutate(editTitle(taskA, "Alpha Edited")) }
                val editB = async { repository.mutate(editTitle(taskB, "Beta Edited")) }
                withTimeout(TIMEOUT_MS) {
                    startedA.await()
                    startedB.await()
                }

                awaitTitlesAndPending(listObserver, "Alpha Edited", "Beta Edited", setOf("task-a", "task-b"))
                awaitTitlesAndPending(calendarObserver, "Alpha Edited", "Beta Edited", setOf("task-a", "task-b"))

                releaseB.complete(taskB.copy(title = "Beta Edited"))
                assertTrue(editB.awaitWithinTimeout() is AppResult.Success)
                awaitTitlesAndPending(listObserver, "Alpha Edited", "Beta Edited", setOf("task-a"))

                releaseA.completeExceptionally(httpException(500, """{"message":"Server error"}"""))
                assertTrue(editA.awaitWithinTimeout() is AppResult.Failure)

                awaitTitlesAndPending(listObserver, "Alpha", "Beta Edited", emptySet())
                awaitTitlesAndPending(calendarObserver, "Alpha", "Beta Edited", emptySet())
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
            }
        }

    @Test
    fun inFlightDoubleSubmitRejectsSecondMutationForSameTask() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Initial", dueDate = DEC_10_DUE)
            val store = serverTaskStore(taskA)
            installTaskReads(store)

            val calls = AtomicInteger(0)
            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Task>()
            remote.applyTask = {
                calls.incrementAndGet()
                started.complete(Unit)
                val confirmed = release.await()
                store[confirmed.id] = confirmed
                confirmed
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                listObserver.await { it.titleOf("task-a") == "Initial" }

                val first =
                    async {
                        repository.mutate(
                            TaskChange.Edit("task-a", taskA, taskA.toDraft().copy(title = "First Edit")),
                        )
                    }
                withTimeout(TIMEOUT_MS) { started.await() }
                listObserver.await { it.titleOf("task-a") == "First Edit" && "task-a" in it.pendingIds }

                val second =
                    repository.mutate(
                        TaskChange.Edit("task-a", taskA, taskA.toDraft().copy(title = "Second Edit")),
                    )
                assertTrue(second is AppResult.Failure)
                assertEquals(1, calls.get())
                listObserver.await { it.titleOf("task-a") == "First Edit" && "task-a" in it.pendingIds }

                release.complete(taskA.copy(title = "First Edit"))
                assertTrue(first.awaitWithinTimeout() is AppResult.Success)
                listObserver.await { it.titleOf("task-a") == "First Edit" && "task-a" !in it.pendingIds }
            } finally {
                listObserver.cancel()
            }
        }

    @Test
    fun pendingCreateAppearsOptimisticallyAndReconcilesToServerId() =
        runBoundedTest {
            val existing = sampleTask(id = "task-1", title = "Existing", dueDate = DEC_10_DUE)
            val store = serverTaskStore(existing)
            installTaskReads(store)

            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Task>()
            remote.applyTask = {
                started.complete(Unit)
                val created = release.await()
                store[created.id] = created
                created
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.taskIds() == setOf("task-1") }
                calendarObserver.await { it.taskIds() == setOf("task-1") }

                val create =
                    async {
                        repository.mutate(
                            TaskChange.Create(TaskDraft(title = "Created Task", dueDate = DEC_15_DUE)),
                        )
                    }
                withTimeout(TIMEOUT_MS) { started.await() }

                val pendingList =
                    listObserver.await { snap ->
                        val created = snap.value?.singleOrNull { it.title == "Created Task" }
                        created != null && created.id != "task-1" && created.id in snap.pendingIds
                    }
                val pendingId = requireNotNull(pendingList.value).single { it.title == "Created Task" }.id
                assertFalse("task-1" in pendingList.pendingIds)
                calendarObserver.await { snap ->
                    snap.value?.any { it.id == pendingId && it.title == "Created Task" } == true &&
                        pendingId in snap.pendingIds
                }

                release.complete(sampleTask(id = "task-server-2", title = "Created Task", dueDate = DEC_15_DUE))
                assertTrue(create.awaitWithinTimeout() is AppResult.Success)

                listObserver.await { snap ->
                    snap.taskIds() == setOf("task-1", "task-server-2") && snap.pendingIds.isEmpty()
                }
                calendarObserver.await { snap ->
                    snap.taskIds() == setOf("task-1", "task-server-2") && snap.pendingIds.isEmpty()
                }
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
            }
        }

    @Test
    fun failedCreateRollsBackPendingItemFromBothObservers() =
        runBoundedTest {
            val existing = sampleTask(id = "task-1", title = "Existing", dueDate = DEC_10_DUE)
            val store = serverTaskStore(existing)
            installTaskReads(store)

            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Task>()
            remote.applyTask = {
                started.complete(Unit)
                release.await()
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.taskIds() == setOf("task-1") }
                calendarObserver.await { it.taskIds() == setOf("task-1") }

                val create =
                    async {
                        repository.mutate(
                            TaskChange.Create(TaskDraft(title = "Rejected Create", dueDate = DEC_15_DUE)),
                        )
                    }
                withTimeout(TIMEOUT_MS) { started.await() }

                listObserver.await { snap ->
                    snap.value?.any { it.title == "Rejected Create" } == true && snap.pendingIds.isNotEmpty()
                }
                calendarObserver.await { snap ->
                    snap.value?.any { it.title == "Rejected Create" } == true && snap.pendingIds.isNotEmpty()
                }

                release.completeExceptionally(
                    httpException(422, """{"code":"${OrbitErrorCodes.INVALID_PAYLOAD}","message":"Invalid"}"""),
                )
                assertTrue(create.awaitWithinTimeout() is AppResult.Failure)

                listObserver.await { snap ->
                    snap.taskIds() == setOf("task-1") && snap.pendingIds.isEmpty()
                }
                calendarObserver.await { snap ->
                    snap.taskIds() == setOf("task-1") && snap.pendingIds.isEmpty()
                }
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
            }
        }

    @Test
    fun statusTransitionUpdatesObserversAndConflictReloadsServerState() =
        runBoundedTest {
            assertEquals(setOf(TaskAction.Start), allowedActions(TaskStatus.Pending))
            assertEquals(setOf(TaskAction.Restore), allowedActions(TaskStatus.GivenUp))

            val pendingTask =
                sampleTask(
                    id = "task-p",
                    title = "Lifecycle Task",
                    status = TaskStatus.Pending,
                    dueDate = DEC_10_DUE,
                )
            val store = serverTaskStore(pendingTask)
            installTaskReads(store)

            val startStarted = CompletableDeferred<Unit>()
            val startRelease = CompletableDeferred<Task>()
            remote.applyTask = { change ->
                when ((change as TaskChange.Transition).action) {
                    TaskAction.Start -> {
                        startStarted.complete(Unit)
                        val confirmed = startRelease.await()
                        store[confirmed.id] = confirmed
                        confirmed
                    }
                    TaskAction.Finish -> {
                        store["task-p"] = pendingTask.copy(status = TaskStatus.GivenUp)
                        throw httpException(
                            422,
                            """{"code":"${OrbitErrorCodes.TASK_CANNOT_FINISH}","message":"Already given up"}""",
                        )
                    }
                    else -> error("Unexpected action")
                }
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            val detailObserver = ActiveObserver(this, repository.observeTask("task-p"))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.statusOf("task-p") == TaskStatus.Pending }
                detailObserver.await { it.value?.status == TaskStatus.Pending }

                val startJob = async { repository.mutate(TaskChange.Transition("task-p", TaskAction.Start)) }
                withTimeout(TIMEOUT_MS) { startStarted.await() }
                listObserver.await { it.statusOf("task-p") == TaskStatus.InProgress && "task-p" in it.pendingIds }
                calendarObserver.await { it.statusOf("task-p") == TaskStatus.InProgress && "task-p" in it.pendingIds }

                startRelease.complete(pendingTask.copy(status = TaskStatus.InProgress))
                assertTrue(startJob.awaitWithinTimeout() is AppResult.Success)
                detailObserver.await { it.value?.status == TaskStatus.InProgress && "task-p" !in it.pendingIds }

                val conflict = repository.mutate(TaskChange.Transition("task-p", TaskAction.Finish))
                assertTrue(conflict is AppResult.Failure)
                assertEquals(
                    OrbitErrorCodes.TASK_CANNOT_FINISH,
                    (conflict as AppResult.Failure).error.serverCode,
                )
                detailObserver.await { it.value?.status == TaskStatus.GivenUp && "task-p" !in it.pendingIds }
                listObserver.await { it.statusOf("task-p") == TaskStatus.GivenUp && "task-p" !in it.pendingIds }
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
                detailObserver.cancel()
            }
        }

    @Test
    fun deleteHidesOptimisticallyRollsBackOnFailureAndRemovesOnSuccess() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Delete Me", dueDate = DEC_10_DUE)
            val taskB = sampleTask(id = "task-b", title = "Keep Me", dueDate = DEC_12_DUE)
            val store = serverTaskStore(taskA, taskB)
            installTaskReads(store)

            val failStarted = CompletableDeferred<Unit>()
            val failRelease = CompletableDeferred<Unit>()
            val okStarted = CompletableDeferred<Unit>()
            val okRelease = CompletableDeferred<Unit>()
            val attempt = AtomicInteger(0)
            remote.applyTask = {
                if (attempt.incrementAndGet() == 1) {
                    failStarted.complete(Unit)
                    failRelease.await()
                    null
                } else {
                    okStarted.complete(Unit)
                    okRelease.await()
                    store.remove("task-a")
                    null
                }
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            val detailObserver = ActiveObserver(this, repository.observeTask("task-a"))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.taskIds() == setOf("task-a", "task-b") }
                calendarObserver.await { it.taskIds() == setOf("task-a", "task-b") }
                detailObserver.await { it.value?.id == "task-a" }

                val failedDelete = async { repository.mutate(TaskChange.Delete("task-a")) }
                withTimeout(TIMEOUT_MS) { failStarted.await() }
                listObserver.await { it.taskIds() == setOf("task-b") }
                calendarObserver.await { it.taskIds() == setOf("task-b") }

                failRelease.completeExceptionally(httpException(500, """{"message":"Delete failed"}"""))
                assertTrue(failedDelete.awaitWithinTimeout() is AppResult.Failure)
                listObserver.await { it.taskIds() == setOf("task-a", "task-b") && it.pendingIds.isEmpty() }
                calendarObserver.await { it.taskIds() == setOf("task-a", "task-b") && it.pendingIds.isEmpty() }

                val succeededDelete = async { repository.mutate(TaskChange.Delete("task-a")) }
                withTimeout(TIMEOUT_MS) { okStarted.await() }
                listObserver.await { it.taskIds() == setOf("task-b") }
                calendarObserver.await { it.taskIds() == setOf("task-b") }

                okRelease.complete(Unit)
                assertTrue(succeededDelete.awaitWithinTimeout() is AppResult.Success)
                listObserver.await { it.taskIds() == setOf("task-b") && it.pendingIds.isEmpty() }
                calendarObserver.await { it.taskIds() == setOf("task-b") && it.pendingIds.isEmpty() }
                detailObserver.await { it.value == null }
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
                detailObserver.cancel()
            }
        }

    @Test
    fun delayedMutationFromPreviousSessionDoesNotInvalidateCurrentSessionRefresh() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Owner A Task", dueDate = DEC_10_DUE)
            val taskB = sampleTask(id = "task-b", title = "Owner B Task", dueDate = DEC_10_DUE)
            val store = serverTaskStore(taskA)
            installTaskReads(store)

            val startedA = CompletableDeferred<Unit>()
            val releaseA = CompletableDeferred<Task>()
            remote.applyTask = {
                startedA.complete(Unit)
                releaseA.await()
            }

            val observer = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                observer.await { it.taskIds() == setOf("task-a") }

                val mutationA =
                    async {
                        repository.mutate(editTitle(taskA, "Owner A Edited"))
                    }
                withTimeout(TIMEOUT_MS) { startedA.await() }

                current.value = WorkspaceSession("b", 2L)

                val startedB = CompletableDeferred<Unit>()
                val releaseB = CompletableDeferred<Unit>()
                remote.tasks = { _, pageNo, pageSize ->
                    startedB.complete(Unit)
                    releaseB.await()
                    pageOf(listOf(taskB), pageNo, pageSize)
                }

                val refreshB = async { repository.refresh(LIST_QUERY) }
                withTimeout(TIMEOUT_MS) { startedB.await() }

                releaseA.complete(taskA.copy(title = "Owner A Edited"))
                assertTrue(mutationA.awaitWithinTimeout() is AppResult.Failure)

                releaseB.complete(Unit)
                assertTrue(refreshB.awaitWithinTimeout() is AppResult.Success)
                observer.await { it.taskIds() == setOf("task-b") && it.titleOf("task-b") == "Owner B Task" }
            } finally {
                observer.cancel()
            }
        }

    private fun editTitle(
        task: Task,
        title: String,
    ): TaskChange.Edit = TaskChange.Edit(task.id, task, task.toDraft().copy(title = title))

    private suspend fun awaitTitlesAndPending(
        observer: ActiveObserver<List<Task>>,
        titleA: String,
        titleB: String,
        pendingIds: Set<String>,
    ) {
        observer.await { snap ->
            snap.titleOf("task-a") == titleA &&
                snap.titleOf("task-b") == titleB &&
                snap.pendingIds == pendingIds
        }
    }
}
