import { Temporal } from "@js-temporal/polyfill";
import type { AgentTimeContext } from "../types/IAgentTimeContext.js";
import { normalizeTimeZone } from "../../../shared/utils/timeZone.js";

export { normalizeTimeZone } from "../../../shared/utils/timeZone.js";

function rangeFromMidnights(
  startZoned: Temporal.ZonedDateTime,
  nextStartZoned: Temporal.ZonedDateTime,
): { startDate: string; endDate: string } {
  return {
    startDate: new Date(Number(startZoned.epochMilliseconds)).toISOString(),
    endDate: new Date(
      Number(nextStartZoned.epochMilliseconds) - 1,
    ).toISOString(),
  };
}

/**
 * Build a deterministic time context snapshot from a backend instant and
 * optional client timezone. Used once per turn claim.
 */
export function createAgentTimeContext(
  now: Date,
  timeZone?: string,
): AgentTimeContext {
  const source: "client" | "fallback" = timeZone ? "client" : "fallback";
  const zone = timeZone ? normalizeTimeZone(timeZone) : "UTC";

  const instant = Temporal.Instant.from(now.toISOString());
  const zoned = instant.toZonedDateTimeISO(zone);

  // Today
  const todayStart = zoned.startOfDay();
  const tomorrowStart = todayStart.add({ days: 1 }).startOfDay();

  // Yesterday
  const yesterdayStart = todayStart.subtract({ days: 1 }).startOfDay();

  // Tomorrow end
  const dayAfterTomorrowStart = tomorrowStart.add({ days: 1 }).startOfDay();

  // This week (Monday to Sunday)
  const dayOfWeek = todayStart.dayOfWeek; // 1=Monday, 7=Sunday
  const thisWeekStart = todayStart
    .subtract({ days: dayOfWeek - 1 })
    .startOfDay();
  const nextWeekStart = thisWeekStart.add({ weeks: 1 }).startOfDay();
  const weekAfterNextStart = nextWeekStart.add({ weeks: 1 }).startOfDay();

  // localDateTime: ISO local datetime with numeric UTC offset
  // e.g., "2026-11-12T01:30:00+07:00"
  const localDateTime = zoned.toString({
    timeZoneName: "never",
    calendarName: "never",
  });

  return {
    now: now.toISOString(),
    timeZone: zone,
    source,
    localDate: zoned.toPlainDate().toString(),
    localDateTime,
    weekStartsOn: "monday",
    ranges: {
      yesterday: rangeFromMidnights(yesterdayStart, todayStart),
      today: rangeFromMidnights(todayStart, tomorrowStart),
      tomorrow: rangeFromMidnights(tomorrowStart, dayAfterTomorrowStart),
      thisWeek: rangeFromMidnights(thisWeekStart, nextWeekStart),
      nextWeek: rangeFromMidnights(nextWeekStart, weekAfterNextStart),
    },
  };
}
