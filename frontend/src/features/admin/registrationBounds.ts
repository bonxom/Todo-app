export const DAY_MS = 86_400_000;

export type RegistrationBounds = {
  createdFrom: string;
  createdBefore: string;
};

export function registrationBounds(asOf: string): RegistrationBounds {
  const instant = new Date(asOf);
  if (Number.isNaN(instant.getTime())) {
    return { createdFrom: "", createdBefore: "" };
  }
  const dayStart = Date.UTC(
    instant.getUTCFullYear(),
    instant.getUTCMonth(),
    instant.getUTCDate(),
  );
  const createdFrom = new Date(dayStart - 6 * DAY_MS).toISOString();
  const nextMidnight = dayStart + DAY_MS;
  const inclusiveEnd = Math.min(nextMidnight, instant.getTime() + 1);
  return {
    createdFrom,
    createdBefore: new Date(inclusiveEnd).toISOString(),
  };
}
