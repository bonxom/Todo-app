package click.orbittodo.android.core.model

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset

class CalendarWindowTest {
    private val newYork: ZoneId = ZoneId.of("America/New_York")
    private val hoChiMinh: ZoneId = ZoneId.of("Asia/Ho_Chi_Minh")

    @Test
    fun `calendar window pins spring and autumn DST day lengths in America New York`() {
        val day = LocalDate.of(2026, 3, 8)
        val range = calendarWindow(day, day.plusDays(1), newYork)
        assertEquals(23L * 3_600_000, range.endInclusive.toEpochMilli() - range.start.toEpochMilli() + 1)
        assertEquals(Instant.parse("2026-03-08T05:00:00Z"), range.start)
        assertEquals(Instant.parse("2026-03-09T03:59:59.999Z"), range.endInclusive)

        val autumn = calendarWindow(LocalDate.of(2026, 11, 1), LocalDate.of(2026, 11, 2), newYork)
        assertEquals(25L * 3_600_000, autumn.endInclusive.toEpochMilli() - autumn.start.toEpochMilli() + 1)
        assertEquals(Instant.parse("2026-11-01T04:00:00Z"), autumn.start)
        assertEquals(Instant.parse("2026-11-02T04:59:59.999Z"), autumn.endInclusive)
    }

    @Test
    fun `calendar window handles Asia Ho Chi Minh midnight boundary without overlap or gap`() {
        val dec31 = calendarWindow(LocalDate.of(2026, 12, 31), LocalDate.of(2027, 1, 1), hoChiMinh)
        val jan1 = calendarWindow(LocalDate.of(2027, 1, 1), LocalDate.of(2027, 1, 2), hoChiMinh)

        assertEquals(Instant.parse("2026-12-30T17:00:00Z"), dec31.start)
        assertEquals(Instant.parse("2026-12-31T16:59:59.999Z"), dec31.endInclusive)
        assertEquals(Instant.parse("2026-12-31T17:00:00Z"), jan1.start)
        assertEquals(dec31.endInclusive.plusMillis(1), jan1.start)

        assertTrue(dec31.contains(dec31.start))
        assertTrue(dec31.contains(dec31.endInclusive))
        assertFalse(dec31.contains(dec31.start.minusMillis(1)))
        assertFalse(dec31.contains(jan1.start))
        assertTrue(jan1.contains(jan1.start))
    }

    @Test
    fun `calendar window handles leap February and non leap February`() {
        val leapFeb = calendarWindow(LocalDate.of(2024, 2, 1), LocalDate.of(2024, 3, 1), hoChiMinh)
        val leapDay = calendarWindow(LocalDate.of(2024, 2, 29), LocalDate.of(2024, 3, 1), hoChiMinh)
        val regularFeb = calendarWindow(LocalDate.of(2026, 2, 1), LocalDate.of(2026, 3, 1), hoChiMinh)

        assertEquals(29L * 86_400_000, leapFeb.endInclusive.toEpochMilli() - leapFeb.start.toEpochMilli() + 1)
        assertEquals(86_400_000L, leapDay.endInclusive.toEpochMilli() - leapDay.start.toEpochMilli() + 1)
        assertEquals(Instant.parse("2024-02-28T17:00:00Z"), leapDay.start)
        assertEquals(Instant.parse("2024-02-29T16:59:59.999Z"), leapDay.endInclusive)
        assertEquals(28L * 86_400_000, regularFeb.endInclusive.toEpochMilli() - regularFeb.start.toEpochMilli() + 1)
    }

    @Test
    fun `calendar window handles New Year boundary across week and month`() {
        val hcmWeek = calendarWindow(LocalDate.of(2026, 12, 28), LocalDate.of(2027, 1, 4), hoChiMinh)
        assertEquals(Instant.parse("2026-12-27T17:00:00Z"), hcmWeek.start)
        assertEquals(Instant.parse("2027-01-03T16:59:59.999Z"), hcmWeek.endInclusive)

        val nyMonth = calendarWindow(LocalDate.of(2026, 12, 1), LocalDate.of(2027, 1, 1), newYork)
        assertEquals(Instant.parse("2026-12-01T05:00:00Z"), nyMonth.start)
        assertEquals(Instant.parse("2027-01-01T04:59:59.999Z"), nyMonth.endInclusive)
    }

    @Test
    fun `calendar window rejects equal or reversed date bounds`() {
        val day = LocalDate.of(2026, 5, 10)
        assertThrows(IllegalArgumentException::class.java) {
            calendarWindow(day, day, hoChiMinh)
        }
        assertThrows(IllegalArgumentException::class.java) {
            calendarWindow(day.plusDays(1), day, hoChiMinh)
        }
        assertThrows(IllegalArgumentException::class.java) {
            CalendarWindow(
                start = Instant.parse("2026-05-11T00:00:00Z"),
                endInclusive = Instant.parse("2026-05-10T23:59:59.999Z"),
            )
        }
    }

    @Test
    fun `resolve local date time rejects nonexistent spring DST gap`() {
        val missingLocal = LocalDateTime.of(2026, 3, 8, 2, 30)
        assertEquals(
            LocalDateTimeResolution.NonExistent(missingLocal, newYork),
            resolveLocalDateTime(missingLocal, newYork),
        )

        val beforeGap = resolveLocalDateTime(LocalDateTime.of(2026, 3, 8, 1, 59), newYork)
        val afterGap = resolveLocalDateTime(LocalDateTime.of(2026, 3, 8, 3, 0), newYork)
        assertEquals(
            LocalDateTimeResolution.Resolved(
                instant = Instant.parse("2026-03-08T06:59:00Z"),
                offset = ZoneOffset.ofHours(-5),
                availableOffsets = listOf(ZoneOffset.ofHours(-5)),
            ),
            beforeGap,
        )
        assertFalse((beforeGap as LocalDateTimeResolution.Resolved).isOverlap)
        assertEquals(
            LocalDateTimeResolution.Resolved(
                instant = Instant.parse("2026-03-08T07:00:00Z"),
                offset = ZoneOffset.ofHours(-4),
                availableOffsets = listOf(ZoneOffset.ofHours(-4)),
            ),
            afterGap,
        )
        assertFalse((afterGap as LocalDateTimeResolution.Resolved).isOverlap)
    }

    @Test
    fun `resolve local date time handles autumn DST overlap and compares resolved instants`() {
        val ambiguous = LocalDateTime.of(2026, 11, 1, 1, 30)
        val edt = ZoneOffset.ofHours(-4)
        val est = ZoneOffset.ofHours(-5)

        val defaultResolution = resolveLocalDateTime(ambiguous, newYork) as LocalDateTimeResolution.Resolved
        assertTrue(defaultResolution.isOverlap)
        assertEquals(edt, defaultResolution.offset)
        assertEquals(listOf(edt, est), defaultResolution.availableOffsets)
        assertEquals(Instant.parse("2026-11-01T05:30:00Z"), defaultResolution.instant)

        val preservedEst =
            resolveLocalDateTime(ambiguous, newYork, preferredOffset = est) as LocalDateTimeResolution.Resolved
        assertEquals(est, preservedEst.offset)
        assertEquals(Instant.parse("2026-11-01T06:30:00Z"), preservedEst.instant)

        val fallbackFromInvalidOffset =
            resolveLocalDateTime(
                ambiguous,
                newYork,
                preferredOffset = ZoneOffset.ofHours(7),
            ) as LocalDateTimeResolution.Resolved
        assertEquals(edt, fallbackFromInvalidOffset.offset)
        assertEquals(Instant.parse("2026-11-01T05:30:00Z"), fallbackFromInvalidOffset.instant)

        val earlierStart =
            resolveLocalDateTime(
                LocalDateTime.of(2026, 11, 1, 1, 30),
                newYork,
                preferredOffset = edt,
            ) as LocalDateTimeResolution.Resolved
        val laterDueWithEarlierClock =
            resolveLocalDateTime(
                LocalDateTime.of(2026, 11, 1, 1, 15),
                newYork,
                preferredOffset = est,
            ) as LocalDateTimeResolution.Resolved
        assertTrue(earlierStart.instant.isBefore(laterDueWithEarlierClock.instant))
        assertEquals(
            emptySet<TaskValidationError>(),
            validateTaskDraft(
                TaskDraft(
                    title = "Cross-overlap span",
                    startDate = earlierStart.instant,
                    dueDate = laterDueWithEarlierClock.instant,
                ),
            ),
        )
    }

    @Test
    fun `move task to date keeps due only tasks due only and shifts local wall time across DST`() {
        val dueOnly =
            Task(
                id = "task-due-only",
                title = "Pay invoice",
                startDate = null,
                dueDate = Instant.parse("2026-03-07T19:30:00Z"),
            )

        val moved = moveTaskToDate(dueOnly, LocalDate.of(2026, 3, 8), newYork)
        assertEquals(
            ScheduleMoveResult.Updated(
                startDate = null,
                dueDate = Instant.parse("2026-03-08T18:30:00Z"),
            ),
            moved,
        )

        val unscheduled = Task(id = "task-none", title = "Backlog")
        assertEquals(
            ScheduleMoveResult.MissingDueDate,
            moveTaskToDate(unscheduled, LocalDate.of(2026, 3, 8), newYork),
        )
    }

    @Test
    fun `move task to date preserves midnight start on same day across New Year and DST`() {
        val hcmMidnight =
            Task(
                id = "task-hcm-midnight",
                title = "Year end checklist",
                startDate = Instant.parse("2026-12-30T17:00:00Z"),
                dueDate = Instant.parse("2026-12-31T10:00:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.Updated(
                startDate = Instant.parse("2026-12-31T17:00:00Z"),
                dueDate = Instant.parse("2027-01-01T10:00:00Z"),
            ),
            moveTaskToDate(hcmMidnight, LocalDate.of(2027, 1, 1), hoChiMinh),
        )

        val nyMidnight =
            Task(
                id = "task-ny-midnight",
                title = "DST morning",
                startDate = Instant.parse("2026-03-07T05:00:00Z"),
                dueDate = Instant.parse("2026-03-07T20:00:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.Updated(
                startDate = Instant.parse("2026-03-08T05:00:00Z"),
                dueDate = Instant.parse("2026-03-08T19:00:00Z"),
            ),
            moveTaskToDate(nyMidnight, LocalDate.of(2026, 3, 8), newYork),
        )
    }

    @Test
    fun `move task to date shifts calendar day span across DST and leap February`() {
        val dstSpan =
            Task(
                id = "task-dst-span",
                title = "Two day sprint",
                startDate = Instant.parse("2026-03-06T14:00:00Z"),
                dueDate = Instant.parse("2026-03-07T22:00:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.Updated(
                startDate = Instant.parse("2026-03-08T13:00:00Z"),
                dueDate = Instant.parse("2026-03-09T21:00:00Z"),
            ),
            moveTaskToDate(dstSpan, LocalDate.of(2026, 3, 9), newYork),
        )

        val leapSpan =
            Task(
                id = "task-leap-span",
                title = "Leap review",
                startDate = Instant.parse("2024-02-28T03:00:00Z"),
                dueDate = Instant.parse("2024-02-29T11:00:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.Updated(
                startDate = Instant.parse("2024-02-29T03:00:00Z"),
                dueDate = Instant.parse("2024-03-01T11:00:00Z"),
            ),
            moveTaskToDate(leapSpan, LocalDate.of(2024, 3, 1), hoChiMinh),
        )
    }

    @Test
    fun `move task to date rejects DST gap and preserves valid overlap offset`() {
        val dueAtGapHour =
            Task(
                id = "task-gap-due",
                title = "Nightly sync",
                dueDate = Instant.parse("2026-03-07T07:30:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.NonExistentLocalTime(LocalDateTime.of(2026, 3, 8, 2, 30), newYork),
            moveTaskToDate(dueAtGapHour, LocalDate.of(2026, 3, 8), newYork),
        )

        val startAtGapHour =
            Task(
                id = "task-gap-start",
                title = "Early window",
                startDate = Instant.parse("2026-03-07T07:30:00Z"),
                dueDate = Instant.parse("2026-03-07T15:00:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.NonExistentLocalTime(LocalDateTime.of(2026, 3, 8, 2, 30), newYork),
            moveTaskToDate(startAtGapHour, LocalDate.of(2026, 3, 8), newYork),
        )

        val fromEdt =
            Task(
                id = "task-edt",
                title = "Before fallback",
                dueDate = Instant.parse("2026-10-31T05:30:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.Updated(
                startDate = null,
                dueDate = Instant.parse("2026-11-01T05:30:00Z"),
            ),
            moveTaskToDate(fromEdt, LocalDate.of(2026, 11, 1), newYork),
        )

        val fromEst =
            Task(
                id = "task-est",
                title = "After fallback",
                dueDate = Instant.parse("2026-11-02T06:30:00Z"),
            )
        assertEquals(
            ScheduleMoveResult.Updated(
                startDate = null,
                dueDate = Instant.parse("2026-11-01T06:30:00Z"),
            ),
            moveTaskToDate(fromEst, LocalDate.of(2026, 11, 1), newYork),
        )
    }

    @Test
    fun `move task to date heals legacy reversed dates onto target day`() {
        val reversed =
            Task(
                id = "task-reversed",
                title = "Legacy inverted",
                startDate = Instant.parse("2026-05-12T15:00:00Z"),
                dueDate = Instant.parse("2026-05-10T10:00:00Z"),
            )

        val moved = moveTaskToDate(reversed, LocalDate.of(2026, 5, 15), hoChiMinh) as ScheduleMoveResult.Updated
        assertEquals(Instant.parse("2026-05-14T17:00:00Z"), moved.startDate)
        assertEquals(Instant.parse("2026-05-15T10:00:00Z"), moved.dueDate)
        assertFalse(moved.startDate!!.isAfter(moved.dueDate))
    }

    @Test
    fun `calendar grouping uses due date in active zone deduplicates and sorts by instant then id`() {
        val boundaryInstant = Instant.parse("2026-12-31T17:00:00Z")
        val boundaryTask =
            Task(
                id = "task-b",
                title = "Boundary task",
                startDate = Instant.parse("2026-12-29T00:00:00Z"),
                dueDate = boundaryInstant,
            )
        val tieTaskA =
            Task(
                id = "task-a",
                title = "Same due earlier id",
                dueDate = boundaryInstant,
            )
        val middleTask =
            Task(
                id = "task-c",
                title = "Morning in HCM and evening in NY",
                dueDate = Instant.parse("2027-01-01T02:00:00Z"),
            )
        val laterTask =
            Task(
                id = "task-d",
                title = "Jan 1 in both zones",
                dueDate = Instant.parse("2027-01-01T06:00:00Z"),
            )
        val startOnly =
            Task(
                id = "task-unscheduled",
                title = "Start only",
                startDate = Instant.parse("2027-01-01T01:00:00Z"),
                dueDate = null,
            )

        assertNull(taskDueLocalDate(startOnly, hoChiMinh))
        assertEquals(LocalDate.of(2027, 1, 1), taskDueLocalDate(boundaryTask, hoChiMinh))
        assertEquals(LocalDate.of(2026, 12, 31), taskDueLocalDate(boundaryTask, newYork))

        val input = listOf(laterTask, boundaryTask, tieTaskA, boundaryTask, startOnly, middleTask)
        val groupedHcm = groupTasksByDueDate(tasks = input, zone = hoChiMinh)
        assertEquals(setOf(LocalDate.of(2027, 1, 1)), groupedHcm.keys)
        assertEquals(
            listOf("task-a", "task-b", "task-c", "task-d"),
            groupedHcm[LocalDate.of(2027, 1, 1)]?.map { it.id },
        )

        val groupedNy = groupTasksByDueDate(tasks = input, zone = newYork)
        assertEquals(
            setOf(LocalDate.of(2026, 12, 31), LocalDate.of(2027, 1, 1)),
            groupedNy.keys,
        )
        assertEquals(
            listOf("task-a", "task-b", "task-c"),
            groupedNy[LocalDate.of(2026, 12, 31)]?.map { it.id },
        )
        assertEquals(
            listOf("task-d"),
            groupedNy[LocalDate.of(2027, 1, 1)]?.map { it.id },
        )
    }
}
