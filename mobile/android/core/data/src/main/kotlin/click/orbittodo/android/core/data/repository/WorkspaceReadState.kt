package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.model.OrbitError
import click.orbittodo.android.core.model.TaskQuery
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicLong

internal const val LIST_PAGE_SIZE = 20
internal const val CALENDAR_PAGE_SIZE = 100

private const val BYTE_MASK = 0xFF
private const val HIGH_NIBBLE_SHIFT = 4
private const val LOW_NIBBLE_MASK = 0x0F
private const val HEX_CHARS = "0123456789abcdef"

internal fun queryPageSize(query: TaskQuery): Int =
    if (query.window != null) {
        CALENDAR_PAGE_SIZE
    } else {
        LIST_PAGE_SIZE
    }

internal fun queryCacheKey(query: TaskQuery): String {
    val normalized = query.normalized()
    val pageSize = queryPageSize(normalized)
    val encoded =
        buildString {
            appendField(if (normalized.window != null) "calendar" else "list")
            appendField(pageSize.toString())
            appendField(normalized.search)
            appendField(normalized.status?.name)
            appendField(normalized.projectId)
            appendField(normalized.categoryId)
            appendField(normalized.window?.start?.toEpochMilli()?.toString())
            appendField(normalized.window?.endInclusive?.toEpochMilli()?.toString())
            appendField(normalized.zoneId)
        }
    return sha256Hex(encoded)
}

private fun StringBuilder.appendField(value: String?) {
    if (value == null) {
        append("-;")
    } else {
        append(value.length)
        append(':')
        append(value)
        append(';')
    }
}

private fun sha256Hex(input: String): String {
    val digest = MessageDigest.getInstance("SHA-256").digest(input.toByteArray(Charsets.UTF_8))
    val chars = CharArray(digest.size * 2)
    for (index in digest.indices) {
        val value = digest[index].toInt() and BYTE_MASK
        chars[index * 2] = HEX_CHARS[value ushr HIGH_NIBBLE_SHIFT]
        chars[index * 2 + 1] = HEX_CHARS[value and LOW_NIBBLE_MASK]
    }
    return String(chars)
}

internal sealed interface ReadTarget {
    data class Query(
        val key: String,
    ) : ReadTarget

    data class TaskDetail(
        val id: String,
    ) : ReadTarget

    data object Categories : ReadTarget

    data object Projects : ReadTarget
}

internal data class ReadKey(
    val session: WorkspaceSession,
    val target: ReadTarget,
)

internal data class ReadStatus(
    val loading: Boolean = false,
    val error: OrbitError? = null,
    val syncedAt: Long? = null,
    val stale: Boolean = false,
) {
    companion object {
        val IDLE = ReadStatus()
    }
}

internal data class ReadToken(
    val key: ReadKey,
    val generation: Long,
    val refreshGeneration: Long,
    val refreshCommitVersion: Long,
    val invalidationEpoch: Long,
    val isLoadMore: Boolean,
)

internal class WorkspaceReadState {
    private val lock = Any()
    private val nextGeneration = AtomicLong(0L)
    private var invalidationEpoch = 0L
    private val metaByKey = LinkedHashMap<ReadKey, TargetMeta>()
    private val statuses = MutableStateFlow<Map<ReadKey, ReadStatus>>(emptyMap())

    fun observe(
        session: WorkspaceSession,
        target: ReadTarget,
    ): Flow<ReadStatus> {
        val key = ReadKey(session, target)
        return statuses
            .map { map -> map[key] ?: ReadStatus.IDLE }
            .distinctUntilChanged()
    }

    fun beginRefresh(
        session: WorkspaceSession,
        target: ReadTarget,
    ): ReadToken =
        synchronized(lock) {
            val key = ReadKey(session, target)
            val generation = nextGeneration.incrementAndGet()
            val previous = metaByKey[key] ?: TargetMeta()
            val updated =
                previous.copy(
                    latestGeneration = generation,
                    latestRefreshGeneration = generation,
                    loadingGeneration = generation,
                    error = null,
                )
            metaByKey[key] = updated
            publishLocked()
            ReadToken(
                key = key,
                generation = generation,
                refreshGeneration = generation,
                refreshCommitVersion = previous.refreshCommitVersion,
                invalidationEpoch = invalidationEpoch,
                isLoadMore = false,
            )
        }

    fun beginLoadMore(
        session: WorkspaceSession,
        target: ReadTarget,
    ): ReadToken =
        synchronized(lock) {
            val key = ReadKey(session, target)
            val generation = nextGeneration.incrementAndGet()
            val previous = metaByKey[key] ?: TargetMeta()
            val updated =
                previous.copy(
                    latestGeneration = generation,
                    loadingGeneration = generation,
                    error = null,
                )
            metaByKey[key] = updated
            publishLocked()
            ReadToken(
                key = key,
                generation = generation,
                refreshGeneration = previous.latestRefreshGeneration,
                refreshCommitVersion = previous.refreshCommitVersion,
                invalidationEpoch = invalidationEpoch,
                isLoadMore = true,
            )
        }

    fun isValid(token: ReadToken): Boolean =
        synchronized(lock) {
            isValidLocked(token)
        }

    fun finishSuccess(
        token: ReadToken,
        syncedAt: Long? = null,
    ) {
        synchronized(lock) {
            if (!isValidLocked(token)) return
            val current = metaByKey[token.key] ?: return
            val nextLoading =
                if (current.loadingGeneration == token.generation) {
                    null
                } else {
                    current.loadingGeneration
                }
            val nextCommitVersion =
                if (token.isLoadMore) {
                    current.refreshCommitVersion
                } else {
                    current.refreshCommitVersion + 1L
                }
            metaByKey[token.key] =
                current.copy(
                    loadingGeneration = nextLoading,
                    error = null,
                    syncedAt = syncedAt ?: current.syncedAt,
                    stale = false,
                    refreshCommitVersion = nextCommitVersion,
                )
            publishLocked()
        }
    }

    fun finishFailure(
        token: ReadToken,
        error: OrbitError,
    ) {
        synchronized(lock) {
            if (!isValidLocked(token)) return
            val current = metaByKey[token.key] ?: return
            val nextLoading =
                if (current.loadingGeneration == token.generation) {
                    null
                } else {
                    current.loadingGeneration
                }
            metaByKey[token.key] =
                current.copy(
                    loadingGeneration = nextLoading,
                    error = error,
                )
            publishLocked()
        }
    }

    fun finishCancelled(token: ReadToken) {
        synchronized(lock) {
            val current = metaByKey[token.key] ?: return
            if (current.loadingGeneration == token.generation) {
                metaByKey[token.key] = current.copy(loadingGeneration = null)
                publishLocked()
            }
        }
    }

    fun invalidateAll() {
        synchronized(lock) {
            invalidationEpoch += 1L
            val iterator = metaByKey.entries.iterator()
            while (iterator.hasNext()) {
                val entry = iterator.next()
                val meta = entry.value
                val markStale = entry.key.target is ReadTarget.TaskDetail && meta.syncedAt != null
                entry.setValue(
                    meta.copy(
                        loadingGeneration = null,
                        stale = meta.stale || markStale,
                    ),
                )
            }
            publishLocked()
        }
    }

    fun retain(session: WorkspaceSession?) {
        synchronized(lock) {
            val removed =
                if (session == null) {
                    val hadEntries = metaByKey.isNotEmpty()
                    metaByKey.clear()
                    hadEntries
                } else {
                    metaByKey.keys.removeAll { key -> key.session != session }
                }
            if (removed) {
                publishLocked()
            }
        }
    }

    private fun isValidLocked(token: ReadToken): Boolean {
        if (token.invalidationEpoch != invalidationEpoch) {
            return false
        }
        val current = metaByKey[token.key] ?: return false
        return if (token.isLoadMore) {
            current.latestRefreshGeneration == token.refreshGeneration &&
                current.refreshCommitVersion == token.refreshCommitVersion &&
                current.latestGeneration == token.generation
        } else {
            current.latestRefreshGeneration == token.refreshGeneration
        }
    }

    private fun publishLocked() {
        if (metaByKey.isEmpty()) {
            statuses.value = emptyMap()
            return
        }
        val snapshot = HashMap<ReadKey, ReadStatus>(metaByKey.size)
        for ((key, meta) in metaByKey) {
            snapshot[key] =
                ReadStatus(
                    loading = meta.loadingGeneration != null,
                    error = meta.error,
                    syncedAt = meta.syncedAt,
                    stale = meta.stale,
                )
        }
        statuses.value = snapshot
    }

    private data class TargetMeta(
        val latestGeneration: Long = 0L,
        val latestRefreshGeneration: Long = 0L,
        val refreshCommitVersion: Long = 0L,
        val loadingGeneration: Long? = null,
        val error: OrbitError? = null,
        val syncedAt: Long? = null,
        val stale: Boolean = false,
    )
}
