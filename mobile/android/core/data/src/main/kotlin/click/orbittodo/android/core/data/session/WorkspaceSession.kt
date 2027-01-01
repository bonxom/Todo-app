package click.orbittodo.android.core.data.session

import click.orbittodo.android.core.model.SessionState

data class WorkspaceSession(
    val owner: String,
    val revision: Long,
) {
    companion object {
        fun fromSessionState(state: SessionState): WorkspaceSession? =
            when (state) {
                is SessionState.Authenticated ->
                    WorkspaceSession(
                        owner = state.user.id,
                        revision = state.sessionRevision,
                    )
                else -> null
            }
    }
}
