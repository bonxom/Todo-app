package click.orbittodo.android.core.database

import click.orbittodo.android.core.common.Dispatcher
import click.orbittodo.android.core.common.OrbitDispatchers
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.withContext
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class RoomSessionCacheCleaner
    @Inject
    constructor(
        private val database: OrbitDatabase,
        @Dispatcher(OrbitDispatchers.IO) private val ioDispatcher: CoroutineDispatcher,
    ) : SessionCacheCleaner {
        override suspend fun clear() {
            withContext(ioDispatcher) {
                database.clearAllTables()
            }
        }
    }
