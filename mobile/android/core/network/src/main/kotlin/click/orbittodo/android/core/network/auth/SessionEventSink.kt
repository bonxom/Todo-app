package click.orbittodo.android.core.network.auth

import click.orbittodo.android.core.model.UnauthenticatedReason

interface SessionEventSink {
    fun currentSessionRevision(): Long

    suspend fun onTerminalAuthFailure(
        expectedRevision: Long,
        reason: UnauthenticatedReason,
    )
}
