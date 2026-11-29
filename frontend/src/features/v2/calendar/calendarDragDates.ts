import { toISOStringLocal } from "@/shared/utils/dateTime";
import type { Task } from "@/shared/types/domain";

export interface MovedTaskDates {
  startDate?: string;
  dueDate: string;
}

const DAY_MINUTES = 24 * 60;
const LAST_DAY_MINUTE = DAY_MINUTES - 1;
const MIN_SPAN_MINUTES = 15;
const FALLBACK_SPAN_MINUTES = 30;

function isValidDate(value: Date | null): value is Date {
  return Boolean(value && Number.isFinite(value.getTime()));
}

function isSameLocalDay(left: Date, right: Date): boolean {
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function localDayDiff(from: Date, to: Date): number {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

function addLocalDaysKeepingTime(source: Date, dayDelta: number): Date {
  return new Date(
    source.getFullYear(),
    source.getMonth(),
    source.getDate() + dayDelta,
    source.getHours(),
    source.getMinutes(),
    0,
    0,
  );
}

function atLocalMinute(day: Date, minute: number): Date {
  const clamped = Math.max(0, Math.min(LAST_DAY_MINUTE, Math.round(minute)));
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    Math.floor(clamped / 60),
    clamped % 60,
    0,
    0,
  );
}

export function buildMovedTaskDates(
  task: Task,
  targetDay: Date,
  targetMinute: number | null,
): MovedTaskDates {
  const sourceDue = task.dueDate ? new Date(task.dueDate) : null;
  const sourceStart = task.startDate ? new Date(task.startDate) : null;
  const hasDue = isValidDate(sourceDue);
  const hasStart = isValidDate(sourceStart);

  const fallbackDueMinute = hasDue
    ? sourceDue.getHours() * 60 + sourceDue.getMinutes()
    : 0;

  // Due-only task without startDate: only update dueDate.
  if (!hasStart) {
    const nextDue = atLocalMinute(targetDay, targetMinute ?? fallbackDueMinute);
    return { dueDate: toISOStringLocal(nextDue) };
  }

  // Self-heal inverted dates (startDate > dueDate) if previously corrupted.
  if (hasDue && sourceStart.getTime() > sourceDue.getTime()) {
    const dueMin = targetMinute ?? fallbackDueMinute;
    const nextDue = atLocalMinute(targetDay, dueMin);
    const nextStart =
      targetMinute !== null
        ? atLocalMinute(targetDay, Math.max(0, dueMin - FALLBACK_SPAN_MINUTES))
        : atLocalMinute(targetDay, 0);
    return {
      startDate: toISOStringLocal(nextStart),
      dueDate: toISOStringLocal(nextDue),
    };
  }

  // Date-only midnight start on the same day as dueDate: keep startDate at 00:00 on targetDay.
  const isMidnightStartOnDueDay =
    hasDue &&
    isSameLocalDay(sourceStart, sourceDue) &&
    sourceStart.getHours() === 0 &&
    sourceStart.getMinutes() === 0;

  if (isMidnightStartOnDueDay || !hasDue) {
    const nextDue = atLocalMinute(targetDay, targetMinute ?? fallbackDueMinute);
    const nextStart = atLocalMinute(targetDay, 0);
    return {
      startDate: toISOStringLocal(nextStart),
      dueDate: toISOStringLocal(nextDue),
    };
  }

  // Month / Week Agenda drop (day-level shift preserving time-of-day and span).
  if (targetMinute === null) {
    const dayDelta = localDayDiff(sourceDue, targetDay);
    const nextStart = addLocalDaysKeepingTime(sourceStart, dayDelta);
    const nextDue = addLocalDaysKeepingTime(sourceDue, dayDelta);
    return {
      startDate: toISOStringLocal(nextStart),
      dueDate: toISOStringLocal(nextDue),
    };
  }

  // Week Detail drop (day + snapped minute):
  const durationMs = sourceDue.getTime() - sourceStart.getTime();
  const isSameDaySpan = isSameLocalDay(sourceStart, sourceDue);

  if (isSameDaySpan && durationMs > 0) {
    const durationMinutes = Math.max(
      MIN_SPAN_MINUTES,
      Math.round(durationMs / 60_000),
    );
    const maxStartMinute = Math.max(0, DAY_MINUTES - durationMinutes);
    const clampedStartMinute = Math.max(
      0,
      Math.min(maxStartMinute, targetMinute),
    );
    const clampedEndMinute = Math.min(
      LAST_DAY_MINUTE,
      clampedStartMinute + durationMinutes,
    );
    return {
      startDate: toISOStringLocal(atLocalMinute(targetDay, clampedStartMinute)),
      dueDate: toISOStringLocal(atLocalMinute(targetDay, clampedEndMinute)),
    };
  }

  // Multi-day span dropped at a specific time: anchor dueDate and preserve exact durationMs.
  const nextDue = atLocalMinute(targetDay, targetMinute);
  const nextStart = new Date(nextDue.getTime() - Math.max(0, durationMs));
  return {
    startDate: toISOStringLocal(nextStart),
    dueDate: toISOStringLocal(nextDue),
  };
}
