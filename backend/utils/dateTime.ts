import { Temporal } from "@js-temporal/polyfill";

export interface DateUpdateResult {
  shouldUpdate: boolean;
  value?: Date | null;
  error?: string;
}

export function dayRange(day: Temporal.PlainDate, timeZone: string) {
  return {
    $gte: new Date(day.toZonedDateTime(timeZone).epochMilliseconds),
    $lt: new Date(
      day.add({ days: 1 }).toZonedDateTime(timeZone).epochMilliseconds,
    ),
  };
}

export function todayRange(timeZone = "UTC") {
  const day = Temporal.Instant.fromEpochMilliseconds(Date.now())
    .toZonedDateTimeISO(timeZone)
    .toPlainDate();
  return dayRange(day, timeZone);
}

export const getStartOfToday = (): Date => todayRange().$gte;

// Legacy date-only and wall-clock strings have no offset. Interpret them
// consistently in UTC. Browser editors send the selected local offset.
export function normalizeTaskDateInput(value: unknown): DateUpdateResult {
  if (value === undefined) return { shouldUpdate: false };
  if (value === null || value === "")
    return { shouldUpdate: true, value: null };
  const invalid = { shouldUpdate: false, error: "Invalid date value" };
  if (value instanceof Date)
    return Number.isFinite(value.getTime())
      ? { shouldUpdate: true, value }
      : invalid;
  if (typeof value !== "string") return invalid;
  const input = value.replaceAll("/", "-").replace(" ", "T");
  if (
    !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})?)?$/.test(
      input,
    )
  )
    return invalid;
  try {
    const instant = /(?:Z|[+-]\d{2}:\d{2})$/.test(input)
      ? Temporal.Instant.from(input)
      : Temporal.PlainDateTime.from(input).toZonedDateTime("UTC").toInstant();
    return { shouldUpdate: true, value: new Date(instant.epochMilliseconds) };
  } catch {
    return invalid;
  }
}
