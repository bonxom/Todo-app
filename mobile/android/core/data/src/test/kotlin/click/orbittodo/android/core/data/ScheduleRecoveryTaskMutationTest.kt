package click.orbittodo.android.core.data

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskAction
import click.orbittodo.android.core.model.TaskChange
import click.orbittodo.android.core.model.TaskDraft
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException
import java.net.SocketTimeoutException
import java.util.concurrent.atomic.AtomicInteger

class ScheduleRecoveryTaskMutationTest : MutationWorkspaceFixture() {
    @Test
    fun clearDueDateRemovesFromCalendarWhileKeepingTaskInList() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Scheduled", dueDate = DEC_10_DUE)
            val store = serverTaskStore(taskA)
            installTaskReads(store)

            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Task>()
            remote.applyTask = {
                started.complete(Unit)
                val updated = release.await()
                store[updated.id] = updated
                updated
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.taskIds() == setOf("task-a") }
                calendarObserver.await { it.taskIds() == setOf("task-a") }

                val clear =
                    async {
                        repository.mutate(
                            TaskChange.Edit("task-a", taskA, taskA.toDraft().copy(dueDate = null)),
                        )
                    }
                withTimeout(TIMEOUT_MS) { started.await() }
                calendarObserver.await { it.value.orEmpty().isEmpty() }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-a" && it.dueDate == null } == true &&
                        "task-a" in snap.pendingIds
                }

                release.complete(taskA.copy(dueDate = null))
                assertTrue(clear.awaitWithinTimeout() is AppResult.Success)
                calendarObserver.await { it.value.orEmpty().isEmpty() && it.pendingIds.isEmpty() }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-a" && it.dueDate == null } == true &&
                        snap.pendingIds.isEmpty()
                }
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
            }
        }

    @Test
    fun crossMonthMoveUpdatesBothCalendarWindowsAndList() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Year End", dueDate = DEC_31_DUE)
            val store = serverTaskStore(taskA)
            installTaskReads(store)

            val started = CompletableDeferred<Unit>()
            val release = CompletableDeferred<Task>()
            remote.applyTask = {
                started.complete(Unit)
                val moved = release.await()
                store[moved.id] = moved
                moved
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val decObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            val janObserver = ActiveObserver(this, repository.observeTasks(JAN_CALENDAR_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(JAN_CALENDAR_QUERY) is AppResult.Success)
                decObserver.await { it.taskIds() == setOf("task-a") }
                janObserver.await { it.value == emptyList<Task>() }

                val move =
                    async {
                        repository.mutate(
                            TaskChange.Edit("task-a", taskA, taskA.toDraft().copy(dueDate = JAN_01_DUE)),
                        )
                    }
                withTimeout(TIMEOUT_MS) { started.await() }

                decObserver.await { it.value.orEmpty().isEmpty() }
                janObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-a" && it.dueDate == JAN_01_DUE } == true &&
                        "task-a" in snap.pendingIds
                }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-a" && it.dueDate == JAN_01_DUE } == true &&
                        "task-a" in snap.pendingIds
                }

                release.complete(taskA.copy(dueDate = JAN_01_DUE))
                assertTrue(move.awaitWithinTimeout() is AppResult.Success)
                decObserver.await { it.value.orEmpty().isEmpty() && it.pendingIds.isEmpty() }
                janObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-a" && it.dueDate == JAN_01_DUE } == true &&
                        snap.pendingIds.isEmpty()
                }
                listObserver.await { snap ->
                    snap.value?.singleOrNull()?.let { it.id == "task-a" && it.dueDate == JAN_01_DUE } == true &&
                        snap.pendingIds.isEmpty()
                }
            } finally {
                listObserver.cancel()
                decObserver.cancel()
                janObserver.cancel()
            }
        }

    @Test
    fun latePreMutationRefreshCannotOverwriteConfirmedMutation() =
        runBoundedTest {
            val original = sampleTask(id = "task-a", title = "Original", dueDate = DEC_10_DUE)
            val store = serverTaskStore(original)
            val readCount = AtomicInteger(0)
            val slowRefreshStarted = CompletableDeferred<Unit>()
            val releaseSlowRefresh = CompletableDeferred<Unit>()
            remote.tasks = { query, pageNo, pageSize ->
                if (readCount.incrementAndGet() == 2) {
                    slowRefreshStarted.complete(Unit)
                    releaseSlowRefresh.await()
                    pageOf(listOf(original), pageNo, pageSize)
                } else {
                    pageFor(store, query, pageNo, pageSize)
                }
            }
            remote.task = { id -> store[id] ?: error("Missing $id") }
            remote.applyTask = {
                val updated = original.copy(title = "Confirmed Title")
                store[updated.id] = updated
                updated
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                listObserver.await { it.titleOf("task-a") == "Original" }

                val slowRefresh = async { repository.refresh(LIST_QUERY) }
                withTimeout(TIMEOUT_MS) { slowRefreshStarted.await() }

                val editResult =
                    repository.mutate(
                        TaskChange.Edit("task-a", original, original.toDraft().copy(title = "Confirmed Title")),
                    )
                assertTrue(editResult is AppResult.Success)
                listObserver.await { it.titleOf("task-a") == "Confirmed Title" && it.pendingIds.isEmpty() }

                releaseSlowRefresh.complete(Unit)
                slowRefresh.awaitWithinTimeout()

                val afterLateRefresh =
                    withTimeout(TIMEOUT_MS) {
                        repository.observeTask("task-a").first { it.value != null }
                    }
                assertEquals("Confirmed Title", afterLateRefresh.value?.title)
                listObserver.await { it.titleOf("task-a") == "Confirmed Title" }
            } finally {
                listObserver.cancel()
            }
        }

    @Test
    fun timeoutAfterPostIsUnknownOutcomeAndReconcilesWithoutAutoReplay() =
        runBoundedTest {
            val existing = sampleTask(id = "task-1", title = "Existing", dueDate = DEC_10_DUE)
            val serverCreated =
                sampleTask(
                    id = "task-server-timeout",
                    title = "Timed Out Create",
                    dueDate = DEC_15_DUE,
                )
            val store = serverTaskStore(existing)
            val applyCalls = AtomicInteger(0)
            var allowRefresh = true
            remote.tasks = { query, pageNo, pageSize ->
                if (!allowRefresh) {
                    throw IOException("Network unavailable for reconciliation")
                }
                pageFor(store, query, pageNo, pageSize)
            }
            remote.task = { id -> store[id] ?: error("Missing $id") }
            remote.applyTask = {
                applyCalls.incrementAndGet()
                store[serverCreated.id] = serverCreated
                throw SocketTimeoutException("Read timed out after POST")
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                listObserver.await { it.taskIds() == setOf("task-1") }

                allowRefresh = false
                val result =
                    repository.mutate(
                        TaskChange.Create(TaskDraft(title = "Timed Out Create", dueDate = DEC_15_DUE)),
                    )
                assertTrue(result is AppResult.Failure)
                assertTrue((result as AppResult.Failure).error is OrbitError.Timeout)
                assertEquals(1, applyCalls.get())

                allowRefresh = true
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                listObserver.await { snap ->
                    snap.taskIds() == setOf("task-1", "task-server-timeout") &&
                        snap.value?.size == 2 &&
                        snap.pendingIds.isEmpty() &&
                        !snap.stale
                }
                assertEquals(1, applyCalls.get())
            } finally {
                listObserver.cancel()
            }
        }

    @Test
    fun confirmedMutationWithFailedPostWriteRefreshReturnsSuccessAndStaysStale() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Before", dueDate = DEC_10_DUE)
            val store = serverTaskStore(taskA)
            var failReads = false
            installFailingOrTaskReads(store) { failReads }
            remote.applyTask = {
                val saved = taskA.copy(title = "Saved")
                store[saved.id] = saved
                saved
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.titleOf("task-a") == "Before" && !it.stale }
                calendarObserver.await { it.titleOf("task-a") == "Before" && !it.stale }

                failReads = true
                val result =
                    repository.mutate(
                        TaskChange.Edit("task-a", taskA, taskA.toDraft().copy(title = "Saved")),
                    )
                assertTrue(result is AppResult.Success)

                listObserver.await { snap ->
                    snap.titleOf("task-a") == "Saved" && snap.stale && snap.pendingIds.isEmpty()
                }
                calendarObserver.await { snap ->
                    snap.titleOf("task-a") == "Saved" && snap.stale && snap.pendingIds.isEmpty()
                }
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
            }
        }

    @Test
    fun offlineRefusesTaskMutationsWithoutCallingRemoteOrAlteringCache() =
        runBoundedTest {
            val taskA = sampleTask(id = "task-a", title = "Cached", dueDate = DEC_10_DUE)
            val store = serverTaskStore(taskA)
            installTaskReads(store)

            val applyCalls = AtomicInteger(0)
            remote.applyTask = {
                applyCalls.incrementAndGet()
                taskA
            }

            val listObserver = ActiveObserver(this, repository.observeTasks(LIST_QUERY))
            val calendarObserver = ActiveObserver(this, repository.observeTasks(DEC_CALENDAR_QUERY))
            try {
                assertTrue(repository.refresh(LIST_QUERY) is AppResult.Success)
                assertTrue(repository.refresh(DEC_CALENDAR_QUERY) is AppResult.Success)
                listObserver.await { it.titleOf("task-a") == "Cached" }
                calendarObserver.await { it.titleOf("task-a") == "Cached" }

                online.value = false
                withTimeout(TIMEOUT_MS) { repository.online.first { !it } }

                assertTrue(
                    repository.mutate(TaskChange.Create(TaskDraft(title = "Offline"))) is AppResult.Failure,
                )
                assertTrue(
                    repository.mutate(
                        TaskChange.Edit("task-a", taskA, taskA.toDraft().copy(title = "Edited Offline")),
                    ) is AppResult.Failure,
                )
                assertTrue(
                    repository.mutate(TaskChange.Transition("task-a", TaskAction.Finish)) is AppResult.Failure,
                )
                assertTrue(repository.mutate(TaskChange.Delete("task-a")) is AppResult.Failure)

                assertEquals(0, applyCalls.get())
                listObserver.await { snap ->
                    snap.taskIds() == setOf("task-a") &&
                        snap.titleOf("task-a") == "Cached" &&
                        snap.pendingIds.isEmpty()
                }
                calendarObserver.await { snap ->
                    snap.taskIds() == setOf("task-a") &&
                        snap.titleOf("task-a") == "Cached" &&
                        snap.pendingIds.isEmpty()
                }
            } finally {
                listObserver.cancel()
                calendarObserver.cancel()
            }
        }
}
