export const WORK_START_MINUTE = 8 * 60;
export const WORK_END_MINUTE = 18 * 60;
export const DEFAULT_SCROLL_MINUTE = 7 * 60 + 30;
export const EARLY_MORNING_THRESHOLD_MINUTE = 5 * 60;
export const TOTAL_DAY_MINUTES = 24 * 60;

export interface SmartScrollParams {
  earliestTaskMinute: number | null;
  hasDaytimeTask: boolean;
  nowMinute: number;
  isCurrentWeek: boolean;
  visibleMinutes: number;
  totalMinutes?: number;
}

export function computeSmartScrollMinute({
  earliestTaskMinute,
  hasDaytimeTask,
  nowMinute,
  isCurrentWeek,
  visibleMinutes,
  totalMinutes = TOTAL_DAY_MINUTES,
}: SmartScrollParams): number {
  let target = DEFAULT_SCROLL_MINUTE;

  if (
    earliestTaskMinute !== null &&
    earliestTaskMinute < DEFAULT_SCROLL_MINUTE
  ) {
    if (
      earliestTaskMinute >= EARLY_MORNING_THRESHOLD_MINUTE ||
      !hasDaytimeTask
    ) {
      target = Math.max(0, earliestTaskMinute - 30);
    }
  } else if (isCurrentWeek && nowMinute >= 6 * 60 && visibleMinutes > 0) {
    if (nowMinute > target + visibleMinutes - 90) {
      target = Math.max(target, nowMinute - Math.floor(visibleMinutes * 0.6));
    }
  }

  if (visibleMinutes > 0) {
    const maxScroll = Math.max(0, totalMinutes - visibleMinutes);
    target = Math.min(target, maxScroll);
  }

  return Math.max(0, Math.round(target));
}

export function buildQuickSlotRange(
  date: Date,
  rawMinute: number,
): { startDate: Date; dueDate: Date } {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, rawMinute));
  const startMinute = Math.min(23 * 60 + 30, Math.floor(clamped / 30) * 30);
  const endMinute = Math.min(23 * 60 + 59, startMinute + 60);

  const startDate = new Date(date);
  startDate.setHours(Math.floor(startMinute / 60), startMinute % 60, 0, 0);

  const dueDate = new Date(date);
  dueDate.setHours(Math.floor(endMinute / 60), endMinute % 60, 0, 0);

  return { startDate, dueDate };
}
