package click.orbittodo.android.core.common

import java.time.ZoneId

interface TimeProvider {
    fun nowEpochMillis(): Long

    fun defaultZoneId(): String
}

class SystemTimeProvider : TimeProvider {
    override fun nowEpochMillis(): Long = System.currentTimeMillis()

    override fun defaultZoneId(): String = ZoneId.systemDefault().id
}
