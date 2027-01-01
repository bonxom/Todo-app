package click.orbittodo.android.core.model

import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.ZonedDateTime
import java.time.temporal.ChronoUnit

data class CalendarWindow(
    val start: Instant,
    val endInclusive: Instant,
) {
    init {
        require(!endInclusive.isBefore(start)) {
            "CalendarWindow endInclusive ($endInclusive) must not be before start ($start)"
        }
    }

    fun contains(instant: Instant): Boolean = !instant.isBefore(start) && !instant.isAfter(endInclusive)
}

fun calendarWindow(
    first: LocalDate,
    after: LocalDate,
    zone: ZoneId,
): CalendarWindow {
    require(after.isAfter(first)) {
        "Calendar window end date ($after) must be after start date ($first)"
    }
    return CalendarWindow(
        start = first.atStartOfDay(zone).toInstant(),
        endInclusive = after.atStartOfDay(zone).toInstant().minusMillis(1),
    )
}

sealed interface LocalDateTimeResolution {
    data class Resolved(
        val instant: Instant,
        val offset: ZoneOffset,
        val availableOffsets: List<ZoneOffset>,
    ) : LocalDateTimeResolution {
        val isOverlap: Boolean
            get() = availableOffsets.size > 1
    }

    data class NonExistent(
        val localDateTime: LocalDateTime,
        val zone: ZoneId,
    ) : LocalDateTimeResolution
}

fun resolveLocalDateTime(
    localDateTime: LocalDateTime,
    zone: ZoneId,
    preferredOffset: ZoneOffset? = null,
): LocalDateTimeResolution {
    val validOffsets = zone.rules.getValidOffsets(localDateTime)
    if (validOffsets.isEmpty()) {
        return LocalDateTimeResolution.NonExistent(
            localDateTime = localDateTime,
            zone = zone,
        )
    }
    val chosenOffset =
        if (preferredOffset != null && preferredOffset in validOffsets) {
            preferredOffset
        } else {
            validOffsets.first()
        }
    return LocalDateTimeResolution.Resolved(
        instant = localDateTime.toInstant(chosenOffset),
        offset = chosenOffset,
        availableOffsets = validOffsets,
    )
}

sealed interface ScheduleMoveResult {
    data class Updated(
        val startDate: Instant?,
        val dueDate: Instant,
    ) : ScheduleMoveResult

    data object MissingDueDate : ScheduleMoveResult

    data class NonExistentLocalTime(
        val localDateTime: LocalDateTime,
        val zone: ZoneId,
    ) : ScheduleMoveResult
}

fun moveTaskToDate(
    task: Task,
    targetDate: LocalDate,
    zone: ZoneId,
): ScheduleMoveResult {
    val sourceDueInstant = task.dueDate ?: return ScheduleMoveResult.MissingDueDate
    val sourceDue = sourceDueInstant.atZone(zone)
    val nextDueLocal = LocalDateTime.of(targetDate, sourceDue.toLocalTime())
    val dueResolution =
        resolveLocalDateTime(
            localDateTime = nextDueLocal,
            zone = zone,
            preferredOffset = sourceDue.offset,
        )
    return when (dueResolution) {
        is LocalDateTimeResolution.NonExistent -> {
            ScheduleMoveResult.NonExistentLocalTime(dueResolution.localDateTime, zone)
        }
        is LocalDateTimeResolution.Resolved -> {
            val sourceStartInstant = task.startDate
            if (sourceStartInstant == null) {
                ScheduleMoveResult.Updated(
                    startDate = null,
                    dueDate = dueResolution.instant,
                )
            } else {
                resolveMovedRange(
                    sourceStartInstant = sourceStartInstant,
                    sourceDue = sourceDue,
                    targetDate = targetDate,
                    resolvedDue = dueResolution.instant,
                    zone = zone,
                )
            }
        }
    }
}

fun taskDueLocalDate(
    task: Task,
    zone: ZoneId,
): LocalDate? = task.dueDate?.atZone(zone)?.toLocalDate()

fun groupTasksByDueDate(
    tasks: List<Task>,
    zone: ZoneId,
): Map<LocalDate, List<Task>> {
    val deduplicated = LinkedHashMap<String, Task>()
    for (task in tasks) {
        if (task.dueDate != null) {
            deduplicated[task.id] = task
        }
    }
    return deduplicated.values
        .sortedWith(compareBy<Task>({ it.dueDate }, { it.id }))
        .groupBy { task -> requireNotNull(taskDueLocalDate(task, zone)) }
        .toSortedMap()
}

private fun resolveMovedRange(
    sourceStartInstant: Instant,
    sourceDue: ZonedDateTime,
    targetDate: LocalDate,
    resolvedDue: Instant,
    zone: ZoneId,
): ScheduleMoveResult {
    if (sourceStartInstant.isAfter(sourceDue.toInstant())) {
        return ScheduleMoveResult.Updated(
            startDate = targetDate.atStartOfDay(zone).toInstant(),
            dueDate = resolvedDue,
        )
    }
    val sourceStart = sourceStartInstant.atZone(zone)
    val dayDelta = ChronoUnit.DAYS.between(sourceDue.toLocalDate(), targetDate)
    val nextStartLocal =
        LocalDateTime.of(
            sourceStart.toLocalDate().plusDays(dayDelta),
            sourceStart.toLocalTime(),
        )
    val startResolution =
        resolveLocalDateTime(
            localDateTime = nextStartLocal,
            zone = zone,
            preferredOffset = sourceStart.offset,
        )
    return when (startResolution) {
        is LocalDateTimeResolution.NonExistent -> {
            ScheduleMoveResult.NonExistentLocalTime(startResolution.localDateTime, zone)
        }
        is LocalDateTimeResolution.Resolved -> {
            val nextStart =
                if (startResolution.instant.isAfter(resolvedDue)) {
                    targetDate.atStartOfDay(zone).toInstant()
                } else {
                    startResolution.instant
                }
            ScheduleMoveResult.Updated(startDate = nextStart, dueDate = resolvedDue)
        }
    }
}
