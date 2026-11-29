export function pickMobileVisibleDays<T extends { date: Date }>(
  weekDays: T[],
  activeDayKey: string,
  span: 1 | 3,
  dayKeyOf: (date: Date) => string,
): T[] {
  if (weekDays.length <= span) return weekDays;
  const foundIndex = weekDays.findIndex(
    (item) => dayKeyOf(item.date) === activeDayKey,
  );
  const activeIndex = foundIndex === -1 ? 0 : foundIndex;

  if (span === 1) {
    return [weekDays[activeIndex]];
  }

  const maxStart = weekDays.length - 3;
  const startIndex = Math.max(0, Math.min(maxStart, activeIndex - 1));
  return weekDays.slice(startIndex, startIndex + 3);
}
