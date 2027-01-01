package click.orbittodo.android.core.data.repository

import click.orbittodo.android.core.data.session.SessionCoordinatorImpl
import click.orbittodo.android.core.data.session.WorkspaceSession
import click.orbittodo.android.core.model.SessionState
import kotlinx.coroutines.ExperimentalForInheritanceCoroutinesApi
import kotlinx.coroutines.flow.FlowCollector
import kotlinx.coroutines.flow.StateFlow
import javax.inject.Inject
import javax.inject.Singleton

interface WorkspaceSessions {
    val current: StateFlow<WorkspaceSession?>

    suspend fun commitIfCurrent(
        session: WorkspaceSession,
        write: suspend () -> Unit,
    ): Boolean
}

@Singleton
class SessionCoordinatorWorkspaceSessions
    @Inject
    constructor(
        private val sessionCoordinator: SessionCoordinatorImpl,
    ) : WorkspaceSessions {
        override val current: StateFlow<WorkspaceSession?> =
            SessionCoordinatorStateFlow(sessionCoordinator.sessionState)

        override suspend fun commitIfCurrent(
            session: WorkspaceSession,
            write: suspend () -> Unit,
        ): Boolean = sessionCoordinator.commitIfCurrent(session, write)
    }

@OptIn(ExperimentalForInheritanceCoroutinesApi::class)
private class SessionCoordinatorStateFlow(
    private val source: StateFlow<SessionState>,
) : StateFlow<WorkspaceSession?> {
    override val value: WorkspaceSession?
        get() = WorkspaceSession.fromSessionState(source.value)

    override val replayCache: List<WorkspaceSession?>
        get() = listOf(value)

    override suspend fun collect(collector: FlowCollector<WorkspaceSession?>): Nothing {
        var hasEmitted = false
        var lastEmitted: WorkspaceSession? = null
        source.collect { state ->
            val mapped = WorkspaceSession.fromSessionState(state)
            if (!hasEmitted || mapped != lastEmitted) {
                hasEmitted = true
                lastEmitted = mapped
                collector.emit(mapped)
            }
        }
    }
}
