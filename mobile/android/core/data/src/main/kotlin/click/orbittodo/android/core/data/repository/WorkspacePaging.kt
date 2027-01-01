package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.common.AppResult
import click.orbittodo.android.core.common.TimeProvider
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.database.CachedPage
import click.orbittodo.android.core.database.WorkspaceDao
import click.orbittodo.android.core.model.Page
import click.orbittodo.android.core.model.Task
import click.orbittodo.android.core.model.TaskQuery
import click.orbittodo.android.core.network.error.OrbitErrorMapper
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.flow.first
import java.time.Instant

internal class WorkspacePaging(
    private val remote: WorkspaceRemote,
    private val dao: WorkspaceDao,
    private val sessions: WorkspaceSessions,
    private val time: TimeProvider,
    private val readState: WorkspaceReadState,
) {
    suspend fun refresh(
        session: WorkspaceSession,
        query: TaskQuery,
    ): AppResult<Unit> {
        val normalized = query.normalized()
        return if (normalized.window != null) {
            refreshCalendar(session, normalized)
        } else {
            refreshList(session, normalized)
        }
    }

    @Suppress("TooGenericExceptionCaught")
    suspend fun loadMore(
        session: WorkspaceSession,
        query: TaskQuery,
    ): AppResult<Unit> {
        val normalized = query.normalized()
        if (normalized.window != null) {
            return AppResult.Success(Unit)
        }
        val key = queryCacheKey(normalized)
        val existingPages = dao.observePages(session.owner, key).first()
        if (existingPages.isEmpty()) {
            return refreshList(session, normalized)
        }
        val lastPage = existingPages.last()
        if (lastPage.totalPage <= 0 || lastPage.pageNo >= lastPage.totalPage) {
            return AppResult.Success(Unit)
        }
        val nextPageNo = lastPage.pageNo + 1
        val token = readState.beginLoadMore(session, ReadTarget.Query(key))
        return try {
            val page = remote.tasks(session, normalized, pageNo = nextPageNo, pageSize = LIST_PAGE_SIZE)
            val syncedAt = time.nowEpochMillis()
            val cachedPage =
                CachedPage(
                    tasks = page.data.map { it.toEntity(session.owner) },
                    pageNo = nextPageNo,
                    pageSize = page.pageSize,
                    totalCount = page.totalCount,
                    totalPage = page.totalPage,
                    lastSyncedAtEpochMs = syncedAt,
                    stale = false,
                )
            commitIfValid(session, token, syncedAt) {
                dao.replacePage(session.owner, key, cachedPage)
            }
            AppResult.Success(Unit)
        } catch (error: CancellationException) {
            readState.finishCancelled(token)
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            readState.finishFailure(token, mapped)
            AppResult.Failure(mapped)
        }
    }

    @Suppress("TooGenericExceptionCaught")
    private suspend fun refreshList(
        session: WorkspaceSession,
        normalized: TaskQuery,
    ): AppResult<Unit> {
        val key = queryCacheKey(normalized)
        val token = readState.beginRefresh(session, ReadTarget.Query(key))
        return try {
            val page = remote.tasks(session, normalized, pageNo = 1, pageSize = LIST_PAGE_SIZE)
            val syncedAt = time.nowEpochMillis()
            val cachedPage =
                CachedPage(
                    tasks = page.data.map { it.toEntity(session.owner) },
                    pageNo = 1,
                    pageSize = page.pageSize,
                    totalCount = page.totalCount,
                    totalPage = page.totalPage,
                    lastSyncedAtEpochMs = syncedAt,
                    stale = false,
                )
            commitIfValid(session, token, syncedAt) {
                dao.replaceRange(
                    owner = session.owner,
                    key = key,
                    fromPage = 1,
                    toPage = Int.MAX_VALUE,
                    pages = listOf(cachedPage),
                )
            }
            AppResult.Success(Unit)
        } catch (error: CancellationException) {
            readState.finishCancelled(token)
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            readState.finishFailure(token, mapped)
            AppResult.Failure(mapped)
        }
    }

    @Suppress("TooGenericExceptionCaught")
    private suspend fun refreshCalendar(
        session: WorkspaceSession,
        normalized: TaskQuery,
    ): AppResult<Unit> {
        val key = queryCacheKey(normalized)
        val token = readState.beginRefresh(session, ReadTarget.Query(key))
        return try {
            val stagedTasks = fetchStagedCalendarTasks(session, normalized)
            val syncedAt = time.nowEpochMillis()
            val cachedPage =
                CachedPage(
                    tasks = stagedTasks.map { it.toEntity(session.owner) },
                    pageNo = 1,
                    pageSize = CALENDAR_PAGE_SIZE,
                    totalCount = stagedTasks.size,
                    totalPage = if (stagedTasks.isEmpty()) 0 else 1,
                    lastSyncedAtEpochMs = syncedAt,
                    stale = false,
                )
            commitIfValid(session, token, syncedAt) {
                dao.replaceRange(
                    owner = session.owner,
                    key = key,
                    fromPage = 1,
                    toPage = Int.MAX_VALUE,
                    pages = listOf(cachedPage),
                )
            }
            AppResult.Success(Unit)
        } catch (error: CancellationException) {
            readState.finishCancelled(token)
            throw error
        } catch (error: Throwable) {
            val mapped = OrbitErrorMapper.fromThrowable(error)
            readState.finishFailure(token, mapped)
            AppResult.Failure(mapped)
        }
    }

    private suspend fun fetchStagedCalendarTasks(
        session: WorkspaceSession,
        normalized: TaskQuery,
    ): List<Task> {
        val firstPage = remote.tasks(session, normalized, pageNo = 1, pageSize = CALENDAR_PAGE_SIZE)
        check(isValidFirstCalendarPage(firstPage)) { "Inconsistent calendar page metadata" }
        if (firstPage.totalCount == 0) {
            return emptyList()
        }

        val deduplicated = LinkedHashMap<String, Task>()
        for (task in firstPage.data) {
            deduplicated[task.id] = task
        }

        val boundedTotalPage = firstPage.totalPage
        for (pageNo in 2..boundedTotalPage) {
            val page = remote.tasks(session, normalized, pageNo = pageNo, pageSize = CALENDAR_PAGE_SIZE)
            check(isValidFollowUpCalendarPage(page, expectedPageNo = pageNo, firstPage = firstPage)) {
                "Inconsistent calendar page metadata on page $pageNo"
            }
            for (task in page.data) {
                deduplicated[task.id] = task
            }
        }

        check(deduplicated.size >= firstPage.totalCount) { "Incomplete calendar response" }
        return deduplicated.values.sortedWith(
            compareBy<Task>({ it.dueDate ?: Instant.MAX }, { it.id }),
        )
    }

    private fun isValidFirstCalendarPage(page: Page<Task>): Boolean {
        val hasValidBasics = page.pageNo == 1 && page.pageSize > 0
        val hasNonNegativeTotals = page.totalCount >= 0 && page.totalPage >= 0
        if (!hasValidBasics || !hasNonNegativeTotals) {
            return false
        }
        return when {
            page.totalCount == 0 -> page.data.isEmpty()
            page.data.isEmpty() -> false
            else -> {
                val minExpectedPages = ceilDiv(page.totalCount.toLong(), page.pageSize.toLong())
                val effectivePageSize = minOf(page.pageSize, page.data.size).toLong()
                val maxExpectedPages = ceilDiv(page.totalCount.toLong(), effectivePageSize)
                page.totalPage.toLong() in minExpectedPages..maxExpectedPages
            }
        }
    }

    private fun ceilDiv(
        numerator: Long,
        denominator: Long,
    ): Long = (numerator + denominator - 1) / denominator

    private fun isValidFollowUpCalendarPage(
        page: Page<Task>,
        expectedPageNo: Int,
        firstPage: Page<Task>,
    ): Boolean =
        page.pageNo == expectedPageNo &&
            page.pageSize > 0 &&
            page.totalPage == firstPage.totalPage &&
            page.totalCount == firstPage.totalCount

    private suspend fun commitIfValid(
        session: WorkspaceSession,
        token: ReadToken,
        syncedAt: Long,
        write: suspend () -> Unit,
    ) {
        val sessionValid =
            sessions.commitIfCurrent(session) {
                if (readState.isValid(token)) {
                    write()
                    readState.finishSuccess(token, syncedAt = syncedAt)
                }
            }
        if (!sessionValid) {
            readState.finishCancelled(token)
        }
    }
}
