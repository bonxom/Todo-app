package click.orbittodo.android.core.database

interface SessionCacheCleaner {
    suspend fun clear()
}
