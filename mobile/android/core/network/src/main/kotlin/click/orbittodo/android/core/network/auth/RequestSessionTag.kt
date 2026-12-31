package click.orbittodo.android.core.network.auth

data class RequestSessionTag(
    val revision: Long,
    val hasRetried: Boolean = false,
)
