import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from "react";
import { useTranslation } from "react-i18next";
import useTimelineResize from "@/features/calendar/components/useTimelineResize";
import { getLocale } from "@/shared/i18n";
import type { Task } from "@/shared/types/domain";
import {
  DEFAULT_SCROLL_MINUTE,
  TOTAL_DAY_MINUTES,
  WORK_END_MINUTE,
  WORK_START_MINUTE,
  computeSmartScrollMinute,
} from "../calendar/weekDetailScroll";
import { pickMobileVisibleDays } from "../calendar/mobileCalendarDays";
import CalendarTaskCard from "./CalendarTaskCard";

const MOBILE_TIMELINE_QUERY = "(max-width: 639px)";

function readIsMobileTimeline(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(MOBILE_TIMELINE_QUERY).matches;
}

export const SLOT_MINUTES = 30;
export const SLOT_HEIGHT = 24;
export const PIXELS_PER_MINUTE = SLOT_HEIGHT / SLOT_MINUTES; // 0.8 px/min -> 48px/hour

const SLOTS = Array.from({ length: (24 * 60) / SLOT_MINUTES }, (_, index) => {
  const minute = index * SLOT_MINUTES;
  return {
    minute,
    label: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(
      minute % 60,
    ).padStart(2, "0")}`,
  };
});

const TOTAL_HEIGHT = SLOTS.length * SLOT_HEIGHT; // 1152px
const SNAP_MINUTES = 15;
const LAST_MINUTE = 24 * 60 - SNAP_MINUTES;
const COMPACT_BLOCK_MAX_HEIGHT = 32;

const snappedMinuteAt = (
  event: DragEvent<HTMLDivElement>,
  element: HTMLDivElement,
  grabOffsetMinutes = 0,
  maxStartMinute = LAST_MINUTE,
): number => {
  const rect = element.getBoundingClientRect();
  const raw =
    (event.clientY - rect.top) / PIXELS_PER_MINUTE - grabOffsetMinutes;
  const snapped = Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
  return Math.max(0, Math.min(maxStartMinute, snapped));
};

interface TaskTiming {
  top: number;
  height: number;
  startMinute: number;
  endMinute: number;
  hasSpan: boolean;
}

interface PlacedTask extends TaskTiming {
  task: Task;
  lane: number;
  laneCount: number;
}

const minutesOfDay = (date: Date): number =>
  date.getHours() * 60 + date.getMinutes();

function taskTiming(task: Task): TaskTiming | null {
  if (!task.dueDate) return null;
  const due = new Date(task.dueDate);
  if (!Number.isFinite(due.getTime())) return null;

  const dueDay = new Date(due);
  dueDay.setHours(0, 0, 0, 0);
  const start = task.startDate ? new Date(task.startDate) : null;
  const endMinute = minutesOfDay(due);
  const explicitStart =
    start && start < due ? (start < dueDay ? 0 : minutesOfDay(start)) : null;
  // Keep date-only midnight starts as due-only points in the timeline.
  const hasSpan =
    explicitStart !== null && explicitStart > 0 && explicitStart < endMinute;
  const startMinute = hasSpan
    ? explicitStart
    : Math.max(0, endMinute - SLOT_MINUTES);
  const height = Math.max(
    SLOT_HEIGHT,
    (endMinute - startMinute) * PIXELS_PER_MINUTE,
  );
  const top = Math.min(startMinute * PIXELS_PER_MINUTE, TOTAL_HEIGHT - height);
  return { top, height, startMinute, endMinute, hasSpan };
}

// A task without a start time is a point in time: render one slot ending at the due time.
function placeDayTasks(tasks: Task[]): PlacedTask[] {
  const placed: PlacedTask[] = [];

  for (const task of tasks) {
    const timing = taskTiming(task);
    if (timing) placed.push({ task, ...timing, lane: 0, laneCount: 1 });
  }

  placed.sort(
    (left, right) => left.top - right.top || right.height - left.height,
  );

  const clusters: PlacedTask[][] = [];
  let cluster: PlacedTask[] = [];
  let clusterEnd = -Infinity;
  for (const item of placed) {
    if (cluster.length && item.top >= clusterEnd) {
      clusters.push(cluster);
      cluster = [];
      clusterEnd = -Infinity;
    }
    cluster.push(item);
    clusterEnd = Math.max(clusterEnd, item.top + item.height);
  }
  if (cluster.length) clusters.push(cluster);

  for (const group of clusters) {
    const laneEnds: number[] = [];
    for (const item of group) {
      let lane = laneEnds.findIndex((end) => end <= item.top);
      if (lane === -1) {
        lane = laneEnds.length;
        laneEnds.push(item.top + item.height);
      } else {
        laneEnds[lane] = item.top + item.height;
      }
      item.lane = lane;
    }
    for (const item of group) item.laneCount = laneEnds.length;
  }

  return placed;
}

export interface WeekDetailGridProps {
  days: Array<{ date: Date; isCurrentMonth: boolean }>;
  tasksByDay: Map<string, Task[]>;
  todayKey: string;
  dayKeyOf: (value: Date) => string;
  scrollResetNonce?: number;
  onOpenTask: (taskId: string) => void;
  onOpenDay: (date: Date) => void;
  onCreateAtSlot?: (date: Date, rawMinute: number) => void;
  onMoveTask: (taskId: string, target: Date, minute: number) => void;
  onResizeTask: (
    taskId: string,
    dates: { startDate?: string; dueDate?: string },
  ) => Promise<void>;
}

export default function WeekDetailGrid({
  days,
  tasksByDay,
  todayKey,
  dayKeyOf,
  scrollResetNonce = 0,
  onOpenTask,
  onOpenDay,
  onCreateAtSlot,
  onMoveTask,
  onResizeTask,
}: WeekDetailGridProps) {
  const { t } = useTranslation(["v2", "workspace"]);
  const [dropPreview, setDropPreview] = useState<{
    key: string;
    minute: number;
    durationMinutes: number | null;
  } | null>(null);
  const draggingMetaRef = useRef<{
    taskId: string;
    hasSpan: boolean;
    durationMinutes: number;
    grabOffsetMinutes: number;
  } | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [isMobileCompact, setIsMobileCompact] = useState(readIsMobileTimeline);
  const [mobileSpan, setMobileSpan] = useState<1 | 3>(1);
  const [mobileSelection, setMobileSelection] = useState<{
    weekKey: string;
    nonce: number;
    dayKey: string;
  } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const userHasScrolledRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const lastWeekResetRef = useRef<{ weekKey: string; nonce: number }>({
    weekKey: "",
    nonce: -1,
  });

  const resize = useTimelineResize({
    scrollRef,
    pixelsPerMinute: PIXELS_PER_MINUTE,
    interval: SNAP_MINUTES,
    onSave: onResizeTask,
    currentDate: days[0]?.date,
  });
  const resizePreview = resize.preview as {
    taskId: string;
    field: "startDate" | "dueDate";
    value: string;
  } | null;

  const locale = getLocale();
  const weekdayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "short" }),
    [locale],
  );
  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { timeStyle: "short" }),
    [locale],
  );
  const formatMinute = (date: Date, minute: number) => {
    const time = new Date(date);
    time.setHours(0, minute, 0, 0);
    return timeFormat.format(time);
  };

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return undefined;
    }
    const mq = window.matchMedia(MOBILE_TIMELINE_QUERY);
    const sync = (event: MediaQueryListEvent | MediaQueryList) =>
      setIsMobileCompact(event.matches);
    sync(mq);
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const weekKey = days[0]?.date.toISOString() ?? "";
  const isCurrentWeek = useMemo(
    () => days.some(({ date }) => dayKeyOf(date) === todayKey),
    [days, dayKeyOf, todayKey],
  );

  const defaultMobileKey = isCurrentWeek
    ? todayKey
    : days[0]
      ? dayKeyOf(days[0].date)
      : "";
  const activeMobileDayKey =
    mobileSelection &&
    mobileSelection.weekKey === weekKey &&
    mobileSelection.nonce === scrollResetNonce &&
    days.some(({ date }) => dayKeyOf(date) === mobileSelection.dayKey)
      ? mobileSelection.dayKey
      : defaultMobileKey;

  const displayedDays = useMemo(
    () =>
      isMobileCompact
        ? pickMobileVisibleDays(days, activeMobileDayKey, mobileSpan, dayKeyOf)
        : days,
    [isMobileCompact, days, activeMobileDayKey, mobileSpan, dayKeyOf],
  );
  const isTodayVisible = useMemo(
    () => displayedDays.some(({ date }) => dayKeyOf(date) === todayKey),
    [displayedDays, dayKeyOf, todayKey],
  );
  const gutterWidth = isMobileCompact ? 50 : 56;
  const gridTemplateColumns = `${gutterWidth}px repeat(${displayedDays.length}, minmax(0, 1fr))`;

  const laidOutByDay = useMemo(() => {
    const map = new Map<string, PlacedTask[]>();
    for (const { date } of days) {
      const key = dayKeyOf(date);
      map.set(key, placeDayTasks(tasksByDay.get(key) ?? []));
    }
    return map;
  }, [days, tasksByDay, dayKeyOf]);

  const { earliestTaskMinute, hasDaytimeTask } = useMemo(() => {
    let earliest: number | null = null;
    let daytime = false;
    for (const items of laidOutByDay.values()) {
      for (const item of items) {
        if (earliest === null || item.startMinute < earliest) {
          earliest = item.startMinute;
        }
        if (item.startMinute >= DEFAULT_SCROLL_MINUTE) {
          daytime = true;
        }
      }
    }
    return { earliestTaskMinute: earliest, hasDaytimeTask: daytime };
  }, [laidOutByDay]);

  // Measure sticky header height for sticky labels inside long event blocks.
  useLayoutEffect(() => {
    const container = scrollRef.current;
    const header = headerRef.current;
    if (!container || !header) return;
    const measureHeader = () => {
      container.style.setProperty(
        "--v2-timeline-header-height",
        `${header.getBoundingClientRect().height}px`,
      );
    };
    measureHeader();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measureHeader);
    observer.observe(header, { box: "border-box" });
    return () => observer.disconnect();
  }, []);

  // Smart auto-scroll: focus on working hours / early tasks / current time and never strand at 00:00.
  useLayoutEffect(() => {
    const container = scrollRef.current;
    const header = headerRef.current;
    if (!container || !header) return;

    const contextChanged =
      lastWeekResetRef.current.weekKey !== weekKey ||
      lastWeekResetRef.current.nonce !== scrollResetNonce;
    if (contextChanged) {
      userHasScrolledRef.current = false;
      lastWeekResetRef.current = { weekKey, nonce: scrollResetNonce };
    }

    if (userHasScrolledRef.current) return;

    const applySmartScroll = () => {
      const headerHeight = header.getBoundingClientRect().height;
      const visibleBodyHeight = Math.max(
        0,
        container.clientHeight - headerHeight,
      );
      const visibleMinutes =
        visibleBodyHeight > 0 ? visibleBodyHeight / PIXELS_PER_MINUTE : 0;
      const currentNow = new Date();
      const targetMinute = computeSmartScrollMinute({
        earliestTaskMinute,
        hasDaytimeTask,
        nowMinute: minutesOfDay(currentNow),
        isCurrentWeek,
        visibleMinutes,
        totalMinutes: TOTAL_DAY_MINUTES,
      });
      const targetScrollTop = Math.round(targetMinute * PIXELS_PER_MINUTE);

      isProgrammaticScrollRef.current = true;
      container.scrollTop = targetScrollTop;

      // On narrow viewports with horizontal scrolling, center Today's column (clear of sticky gutter).
      if (isCurrentWeek && container.scrollWidth > container.clientWidth) {
        const todayHeader = header.querySelector<HTMLElement>(
          '.v2-timeline-day-head[data-today="true"]',
        );
        if (todayHeader) {
          const gutterWidth = 56;
          const visibleGridWidth = Math.max(
            0,
            container.clientWidth - gutterWidth,
          );
          const targetLeft =
            todayHeader.offsetLeft -
            gutterWidth -
            (visibleGridWidth - todayHeader.offsetWidth) / 2;
          container.scrollLeft = Math.max(0, Math.round(targetLeft));
        }
      }

      return targetScrollTop;
    };

    const targetScrollTop = applySmartScroll();

    let rafId: number | undefined;
    if (typeof window.requestAnimationFrame === "function") {
      rafId = window.requestAnimationFrame(() => {
        if (
          !userHasScrolledRef.current &&
          targetScrollTop > 0 &&
          container.scrollHeight > container.clientHeight &&
          Math.abs(container.scrollTop - targetScrollTop) > 2
        ) {
          applySmartScroll();
        }
        isProgrammaticScrollRef.current = false;
      });
    } else {
      isProgrammaticScrollRef.current = false;
    }

    return () => {
      if (rafId !== undefined) window.cancelAnimationFrame(rafId);
      isProgrammaticScrollRef.current = false;
    };
  }, [
    weekKey,
    scrollResetNonce,
    earliestTaskMinute,
    hasDaytimeTask,
    isCurrentWeek,
  ]);

  const nowMinute = minutesOfDay(now);
  const nowTop = Math.round(nowMinute * PIXELS_PER_MINUTE);
  const nowLabel = formatMinute(now, nowMinute);
  const earlyOffHoursHeight = Math.round(WORK_START_MINUTE * PIXELS_PER_MINUTE);
  const lateOffHoursTop = Math.round(WORK_END_MINUTE * PIXELS_PER_MINUTE);
  const lateOffHoursHeight = TOTAL_HEIGHT - lateOffHoursTop;

  const handleEmptySlotClick = (
    event: MouseEvent<HTMLDivElement>,
    date: Date,
  ) => {
    if (!onCreateAtSlot || resize.blockClick()) return;
    if (
      event.target instanceof Element &&
      event.target.closest(".v2-timeline-event, .v2-timeline-resize-handle")
    ) {
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const rawMinute = (event.clientY - rect.top) / PIXELS_PER_MINUTE;
    onCreateAtSlot(date, rawMinute);
  };

  return (
    <div
      className="v2-week-detail-shell flex flex-1 min-h-0 flex-col"
      onDragEnd={() => {
        draggingMetaRef.current = null;
        setDropPreview(null);
      }}
    >
      {isMobileCompact && (
        <div
          data-testid="v2-week-mobile-day-strip"
          className="v2-week-mobile-strip flex items-center gap-[6px] [border-bottom:1px_solid_var(--v2-border)] [background:var(--v2-surface-solid)] px-[10px] py-[8px]"
        >
          <div className="grid flex-1 min-w-0 grid-cols-7 gap-[2px]">
            {days.map(({ date }) => {
              const key = dayKeyOf(date);
              const isToday = key === todayKey;
              const isSelected = key === activeMobileDayKey;
              const hasTasks = (tasksByDay.get(key)?.length ?? 0) > 0;
              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  onClick={() =>
                    setMobileSelection({
                      weekKey,
                      nonce: scrollResetNonce,
                      dayKey: key,
                    })
                  }
                  aria-pressed={isSelected}
                  aria-current={isToday ? "date" : undefined}
                  className={`flex min-h-[44px] flex-col items-center justify-center gap-[2px] rounded-[12px] px-[2px] py-[4px] cursor-pointer motion-safe:transition-colors ${
                    isSelected
                      ? "[background:var(--v2-accent)] text-[var(--v2-accent-ink)] shadow-[0_2px_8px_-2px_var(--v2-accent)]"
                      : isToday
                        ? "[background:color-mix(in_srgb,var(--v2-accent)_12%,transparent)] text-[var(--v2-accent)]"
                        : "text-[var(--v2-ink)] hover:[background:var(--v2-shell-fill)]"
                  }`}
                >
                  <span
                    className={`text-[9px] font-semibold uppercase tracking-[0.04em] ${
                      isSelected
                        ? "text-[var(--v2-accent-ink)]/90"
                        : "text-[var(--v2-muted)]"
                    }`}
                  >
                    {weekdayFormat.format(date)}
                  </span>
                  <span
                    className={`text-[13px] font-semibold leading-none tabular-nums ${
                      isSelected
                        ? "text-[var(--v2-accent-ink)]"
                        : isToday
                          ? "text-[var(--v2-accent)]"
                          : "text-[var(--v2-ink)]"
                    }`}
                  >
                    {date.getDate()}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`h-[4px] w-[4px] rounded-full ${
                      hasTasks
                        ? isSelected
                          ? "bg-[var(--v2-accent-ink)]"
                          : "bg-[var(--v2-accent)]"
                        : "bg-transparent"
                    }`}
                  />
                </button>
              );
            })}
          </div>
          <div
            className="inline-flex shrink-0 flex-col gap-[2px] rounded-[12px] [border:1px_solid_var(--v2-border)] [background:var(--v2-input-fill)] p-[2px]"
            role="group"
            aria-label={t("mobileTimelineSpanLabel", { ns: "v2" })}
          >
            <button
              type="button"
              onClick={() => setMobileSpan(1)}
              aria-pressed={mobileSpan === 1}
              aria-label={t("mobileDayView", { ns: "v2" })}
              className={`min-h-[20px] rounded-[8px] px-[7px] py-[2px] text-[10px] font-semibold cursor-pointer ${
                mobileSpan === 1
                  ? "[background:var(--v2-surface-solid)] text-[var(--v2-accent)] shadow-xs"
                  : "text-[var(--v2-muted)]"
              }`}
            >
              {t("mobileDayShort", { ns: "v2" })}
            </button>
            <button
              type="button"
              onClick={() => setMobileSpan(3)}
              aria-pressed={mobileSpan === 3}
              aria-label={t("mobileThreeDayView", { ns: "v2" })}
              className={`min-h-[20px] rounded-[8px] px-[7px] py-[2px] text-[10px] font-semibold cursor-pointer ${
                mobileSpan === 3
                  ? "[background:var(--v2-surface-solid)] text-[var(--v2-accent)] shadow-xs"
                  : "text-[var(--v2-muted)]"
              }`}
            >
              {t("mobileThreeDayShort", { ns: "v2" })}
            </button>
          </div>
        </div>
      )}

      <div
        className="v2-timeline-scroll flex-1 min-h-0 overflow-auto [background:var(--v2-input-fill)]"
        ref={scrollRef}
        data-testid="v2-week-detail"
        data-working-hours="08:00-18:00"
        onScroll={() => {
          if (!isProgrammaticScrollRef.current) {
            userHasScrolledRef.current = true;
          }
        }}
      >
        <div
          className={`v2-timeline ${isMobileCompact ? "min-w-0 w-full" : "min-w-[740px]"}`}
        >
          <div
            ref={headerRef}
            className="v2-timeline-head sticky top-[0] z-10 grid [border-bottom:1px_solid_var(--v2-border)] [background:var(--v2-surface-solid)]"
            style={{ gridTemplateColumns }}
          >
            <div
              className="v2-timeline-gutter-head sticky left-0 z-11 [background:var(--v2-surface-solid)] [border-right:1px_solid_var(--v2-border)]"
              aria-hidden="true"
            />
            {displayedDays.map(({ date }) => {
              const isToday = dayKeyOf(date) === todayKey;
              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  className={`v2-timeline-day-head flex items-center justify-center [background:none]
                  cursor-pointer motion-safe:transition-colors hover:[background:var(--v2-shell-fill)]
                  [&_span:first-child]:text-[10px] [&_span:first-child]:font-semibold [&_span:first-child]:[letter-spacing:0.07em]
                  [&_span:first-child]:uppercase [&_span:first-child]:text-[var(--v2-muted)]
                  [&[data-today=true]_span:first-child]:text-[var(--v2-accent)] ${
                    isMobileCompact && mobileSpan === 1
                      ? "flex-row gap-[8px] min-h-[40px] px-[8px] py-[4px]"
                      : "flex-col gap-[3px] min-h-[54px] p-[6px_4px]"
                  }`}
                  data-today={isToday}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => onOpenDay(date)}
                >
                  <span>{weekdayFormat.format(date)}</span>
                  <span
                    className={`v2-timeline-day-num inline-flex h-[26px] w-[26px] items-center justify-center rounded-full [font-family:var(--v2-font-heading)] text-[14px] font-semibold tabular-nums ${
                      isToday
                        ? "[background:var(--v2-accent)] text-[var(--v2-accent-ink)] shadow-[0_2px_8px_-2px_var(--v2-accent)]"
                        : "text-[var(--v2-ink)]"
                    }`}
                  >
                    {date.getDate()}
                  </span>
                </button>
              );
            })}
          </div>

          <div
            className="v2-timeline-body relative grid"
            style={{ height: TOTAL_HEIGHT, gridTemplateColumns }}
          >
            {/* Off-hours shading bands (00:00-08:00 and 18:00-24:00) spanning all visible day columns */}
            <div
              className="v2-timeline-off-hours pointer-events-none absolute right-0 z-1"
              data-band="early"
              style={{
                left: gutterWidth,
                top: 0,
                height: earlyOffHoursHeight,
              }}
              aria-hidden="true"
            />
            <div
              className="v2-timeline-off-hours pointer-events-none absolute right-0 z-1"
              data-band="late"
              style={{
                left: gutterWidth,
                top: lateOffHoursTop,
                height: lateOffHoursHeight,
              }}
              aria-hidden="true"
            />

            <div
              className="v2-timeline-gutter sticky left-0 z-5 relative [background:var(--v2-surface-solid)] [border-right:1px_solid_var(--v2-border)]"
              aria-hidden="true"
            >
              {SLOTS.map((slot) => {
                const isHour = slot.minute % 60 === 0;
                const nearNowBadge =
                  isTodayVisible && Math.abs(slot.minute - nowMinute) <= 18;
                return (
                  <div
                    key={slot.minute}
                    className="v2-timeline-slot relative [border-top:1px_solid_transparent]
                    [&[data-hour=true]]:[border-top-color:var(--v2-border)] [&_span]:absolute [&_span]:top-[-7px]
                    [&_span]:right-[6px] [&_span]:p-[0_3px] [&_span]:[background:var(--v2-surface-solid)]
                    [&_span]:text-[var(--v2-muted)] [&_span]:text-[10px] [&_span]:font-medium [&_span]:[font-variant-numeric:tabular-nums]"
                    style={{ height: SLOT_HEIGHT }}
                    data-hour={isHour}
                  >
                    {slot.minute > 0 && isHour && !nearNowBadge && (
                      <span>{slot.label}</span>
                    )}
                  </div>
                );
              })}
              {isTodayVisible && (
                <span
                  className="v2-timeline-now-badge pointer-events-none absolute right-[4px] z-6 -translate-y-1/2 rounded-[var(--v2-radius-pill)] [background:var(--v2-accent)] px-[5px] py-[1px] text-[9px] font-semibold leading-tight text-[var(--v2-accent-ink)] tabular-nums shadow-[0_1px_4px_rgb(0_0_0_/_18%)]"
                  style={{ top: nowTop }}
                  aria-label={t("currentTimeLabel", {
                    ns: "v2",
                    time: nowLabel,
                  })}
                >
                  {nowLabel}
                </span>
              )}
            </div>

            {displayedDays.map(({ date }) => {
              const key = dayKeyOf(date);
              const isToday = key === todayKey;
              const laidOut = laidOutByDay.get(key) ?? [];

              return (
                <div
                  key={date.toISOString()}
                  className="v2-timeline-day v2-timeline-day-grid relative [border-left:1px_solid_var(--v2-border)] cursor-cell"
                  data-today={isToday}
                  style={{ height: TOTAL_HEIGHT }}
                  onClick={(event) => handleEmptySlotClick(event, date)}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    const meta = draggingMetaRef.current;
                    const isTimedSpan = Boolean(meta?.hasSpan);
                    const duration = isTimedSpan ? meta!.durationMinutes : null;
                    const maxStart =
                      duration !== null
                        ? Math.max(0, 24 * 60 - duration)
                        : LAST_MINUTE;
                    const minute = snappedMinuteAt(
                      event,
                      event.currentTarget,
                      isTimedSpan ? meta!.grabOffsetMinutes : 0,
                      maxStart,
                    );
                    setDropPreview({
                      key,
                      minute,
                      durationMinutes: duration,
                    });
                  }}
                  onDragLeave={(event) => {
                    const next = event.relatedTarget;
                    if (!(
                      next instanceof Node && event.currentTarget.contains(next)
                    )) {
                      setDropPreview(null);
                    }
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const taskId = event.dataTransfer.getData("text/plain");
                    const meta =
                      draggingMetaRef.current?.taskId === taskId
                        ? draggingMetaRef.current
                        : null;
                    const isTimedSpan = Boolean(meta?.hasSpan);
                    const maxStart = isTimedSpan
                      ? Math.max(0, 24 * 60 - meta!.durationMinutes)
                      : LAST_MINUTE;
                    const minute = snappedMinuteAt(
                      event,
                      event.currentTarget,
                      isTimedSpan ? meta!.grabOffsetMinutes : 0,
                      maxStart,
                    );
                    draggingMetaRef.current = null;
                    setDropPreview(null);
                    if (taskId) onMoveTask(taskId, date, minute);
                  }}
                >
                  {isToday && (
                    <div
                      className="v2-timeline-now-line pointer-events-none absolute right-0 left-0 z-4"
                      style={{ top: nowTop }}
                      aria-hidden="true"
                    />
                  )}
                  {dropPreview?.key === key && (
                    <>
                      {dropPreview.durationMinutes !== null && (
                        <div
                          className="v2-timeline-drop-ghost pointer-events-none absolute right-[3px] left-[3px] z-4 rounded-[7px] px-[6px] py-[2px]"
                          style={{
                            top: dropPreview.minute * PIXELS_PER_MINUTE,
                            height: Math.max(
                              SLOT_HEIGHT,
                              dropPreview.durationMinutes * PIXELS_PER_MINUTE,
                            ),
                          }}
                          aria-hidden="true"
                        >
                          <span className="text-[10px] font-semibold text-[var(--v2-accent)] tabular-nums">
                            {`${formatMinute(date, dropPreview.minute)} – ${formatMinute(
                              date,
                              Math.min(
                                24 * 60 - 1,
                                dropPreview.minute +
                                  dropPreview.durationMinutes,
                              ),
                            )}`}
                          </span>
                        </div>
                      )}
                      <span
                        className="v2-timeline-drop absolute right-[0] left-[0] z-5 h-[2px] [background:var(--v2-accent)] [box-shadow:0_0_0_1px_rgb(255_255_255_/_45%)] pointer-events-none"
                        style={{ top: dropPreview.minute * PIXELS_PER_MINUTE }}
                        aria-hidden="true"
                      />
                    </>
                  )}
                  {laidOut.map((item) => {
                    const { task, lane, laneCount } = item;
                    const active = resizePreview?.taskId === task._id;
                    const timing = active
                      ? (taskTiming({
                          ...task,
                          [resizePreview.field]: resizePreview.value,
                        }) ?? item)
                      : item;
                    const end = formatMinute(date, timing.endMinute);
                    const time = timing.hasSpan
                      ? `${formatMinute(date, timing.startMinute)} – ${end}`
                      : end;
                    const isCompactBlock =
                      timing.height <= COMPACT_BLOCK_MAX_HEIGHT;

                    return (
                      <div
                        key={task._id}
                        className="v2-timeline-event absolute z-2 rounded-[7px] hover:z-6 focus-within:z-6 [&[data-resizing=true]]:z-7"
                        data-resizing={active}
                        style={{
                          top: timing.top,
                          height: timing.height,
                          left: `calc(${(lane * 100) / laneCount}% + 3px)`,
                          width: `calc(${100 / laneCount}% - 6px)`,
                        }}
                      >
                        <CalendarTaskCard
                          task={task}
                          variant="timeline"
                          time={time}
                          compactTimeline={isCompactBlock}
                          titleLines={Math.max(
                            1,
                            Math.floor((timing.height - 18) / 14),
                          )}
                          canDrag={!active && !resize.saving}
                          onDragStartCard={(event) => {
                            const rect =
                              event.currentTarget.getBoundingClientRect();
                            const rawOffset =
                              rect.height > 0 && event.clientY > 0
                                ? Math.max(
                                    0,
                                    Math.min(
                                      rect.height,
                                      event.clientY - rect.top,
                                    ),
                                  ) / PIXELS_PER_MINUTE
                                : 0;
                            const durationMinutes = Math.max(
                              SNAP_MINUTES,
                              item.endMinute - item.startMinute,
                            );
                            draggingMetaRef.current = {
                              taskId: task._id,
                              hasSpan: item.hasSpan,
                              durationMinutes,
                              grabOffsetMinutes: item.hasSpan ? rawOffset : 0,
                            };
                          }}
                          onClick={() => {
                            if (!resize.blockClick()) onOpenTask(task._id);
                          }}
                        />
                        {(["start", "end"] as const).map((edge) => {
                          const minute =
                            edge === "start"
                              ? timing.startMinute
                              : timing.endMinute;
                          const origin =
                            edge === "start"
                              ? item.startMinute
                              : item.endMinute;
                          const label = t(
                            edge === "start"
                              ? "calendarResizeStart"
                              : "calendarResizeEnd",
                            {
                              ns: "workspace",
                              title: task.title,
                            },
                          );
                          return (
                            <div
                              key={edge}
                              role="slider"
                              tabIndex={resize.saving ? -1 : 0}
                              aria-disabled={resize.saving}
                              aria-orientation="vertical"
                              aria-valuemin={0}
                              aria-valuemax={1439}
                              aria-valuenow={minute}
                              aria-valuetext={formatMinute(date, minute)}
                              aria-label={label}
                              title={label}
                              data-edge={edge}
                              data-cursor="native"
                              className="v2-timeline-resize-handle ui-focus-ring"
                              {...resize.bind(task, edge, origin)}
                            />
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="v2-timeline-footer flex flex-wrap items-center justify-between gap-x-[12px] gap-y-[4px] [border-top:1px_solid_var(--v2-border)] px-[14px] py-[7px] text-[11px] text-[var(--v2-muted)]">
        <p className="v2-timeline-hint m-0 [@media(max-width:639px)]:hidden">
          {t("weekDetailHint")} {t("dragHint")}
        </p>
        <span className="inline-flex items-center gap-[6px] whitespace-nowrap tabular-nums">
          <span
            className="h-[8px] w-[8px] rounded-[2px] border border-[var(--v2-border)] [background:var(--v2-input-fill)]"
            aria-hidden="true"
          />
          {t("workingHoursBadge", { ns: "v2" })}
        </span>
      </div>

      {(resize.saving || resize.error) && (
        <p
          role={resize.error ? "alert" : "status"}
          className={`px-[14px] pb-[8px] text-xs ${resize.error ? "text-[var(--color-danger)]" : "text-[var(--v2-muted)]"}`}
        >
          {t(resize.error ? "calendarResizeFailed" : "calendarResizeSaving", {
            ns: "workspace",
          })}
        </p>
      )}
    </div>
  );
}
