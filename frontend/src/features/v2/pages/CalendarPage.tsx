import { usePageBinding } from "@/features/agent/pageContext";
import { useMemo, useRef, useState, type DragEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Plus,
  X,
} from "lucide-react";
import { useCalendarTasksQuery } from "@/features/tasks/api/taskQueries";
import { useCalendarMutations } from "@/features/calendar/api/useCalendarMutations";
import {
  addDays,
  addMonths,
  buildMonthDays,
  buildWeekDays,
  endOfDay,
  getBufferedCalendarRange,
  getVisibleCalendarRange,
  startOfDay,
  taskHasDueDateInRange,
  type CalendarViewMode,
} from "@/features/calendar/api/calendarRanges";
import { getLocale } from "@/shared/i18n";
import { getApiErrorMessage } from "@/shared/services/apiError";
import { useSettingsStore } from "@/stores/useSettingsStore";
import type { Task } from "@/shared/types/domain";
import { buildMovedTaskDates } from "../calendar/calendarDragDates";
import { buildQuickSlotRange } from "../calendar/weekDetailScroll";
import TaskDetailsDialog from "../components/TaskDetailsDialog";
import TaskEditor from "../components/TaskEditor";
import WeekDetailGrid from "../components/WeekDetailGrid";
import TaskStatusActions from "../components/TaskStatusActions";
import CalendarTaskCard from "../components/CalendarTaskCard";
import CalendarTimeline from "../components/CalendarTimeline";

type CalendarPageMode = CalendarViewMode | "timeline";

const dayKey = (value: Date | string): string => {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

const dayTasks = (map: Map<string, Task[]>, date: Date): Task[] =>
  map.get(dayKey(date)) ?? [];

export default function CalendarPage() {
  const { t } = useTranslation("v2");
  const weekStartsOn = useSettingsStore(
    (state) => state.workspace.weekStartsOn,
  );
  const [today] = useState(() => startOfDay(new Date()));
  const [currentDate, setCurrentDate] = useState(today);
  const [timelineAnchor, setTimelineAnchor] = useState(today);
  const [viewMode, setViewMode] = useState<CalendarPageMode>(
    () => useSettingsStore.getState().workspace.defaultCalendarView,
  );
  const [weekLayout, setWeekLayout] = useState<"detail" | "agenda">("detail");
  const [scrollResetNonce, setScrollResetNonce] = useState(0);
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [quickSlotRange, setQuickSlotRange] = useState<{
    startDate: Date;
    dueDate: Date;
  } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const [dropCellKey, setDropCellKey] = useState<string | null>(null);
  const calendarRootRef = useRef<HTMLDivElement>(null);

  const periodViewMode: CalendarViewMode =
    viewMode === "timeline" ? "month" : viewMode;

  const bufferedRange = useMemo(
    () => getBufferedCalendarRange(currentDate, periodViewMode, weekStartsOn),
    [currentDate, periodViewMode, weekStartsOn],
  );
  const visibleRange = useMemo(
    () => getVisibleCalendarRange(currentDate, periodViewMode, weekStartsOn),
    [currentDate, periodViewMode, weekStartsOn],
  );

  const calendarMutations = useCalendarMutations();

  const tasksQuery = useCalendarTasksQuery(
    {
      startDate: bufferedRange.startIso,
      endDate: bufferedRange.endIso,
    },
    { enabled: viewMode !== "timeline" },
  );

  const renderedTasks = useMemo(() => {
    const tasks = tasksQuery.data ?? [];
    return tasks.filter((task) => taskHasDueDateInRange(task, visibleRange));
  }, [tasksQuery.data, visibleRange]);

  const tasksByDay = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const task of renderedTasks) {
      if (!task.dueDate) continue;
      const key = dayKey(task.dueDate);
      const list = map.get(key);
      if (list) list.push(task);
      else map.set(key, [task]);
    }
    for (const list of map.values()) {
      list.sort(
        (left, right) =>
          new Date(left.dueDate ?? 0).getTime() -
          new Date(right.dueDate ?? 0).getTime(),
      );
    }
    return map;
  }, [renderedTasks]);

  const weekDays = useMemo(
    () => buildWeekDays(currentDate, weekStartsOn),
    [currentDate, weekStartsOn],
  );
  const monthDays = useMemo(
    () => buildMonthDays(currentDate, weekStartsOn),
    [currentDate, weekStartsOn],
  );
  const monthRows = useMemo(() => {
    const rows: Array<typeof monthDays> = [];
    for (let index = 0; index < monthDays.length; index += 7) {
      rows.push(monthDays.slice(index, index + 7));
    }
    return rows;
  }, [monthDays]);

  const locale = getLocale();
  const fullDateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "full" }),
    [locale],
  );
  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { timeStyle: "short" }),
    [locale],
  );
  const weekdayFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: "short" }),
    [locale],
  );

  const periodLabel = useMemo(() => {
    if (viewMode === "month") {
      const formatted = new Intl.DateTimeFormat(locale, {
        month: "long",
        year: "numeric",
      }).format(currentDate);
      return formatted
        ? formatted.charAt(0).toLocaleUpperCase(locale) + formatted.slice(1)
        : formatted;
    }
    const short = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
    });
    const first = weekDays[0]?.date ?? currentDate;
    const last = weekDays[weekDays.length - 1]?.date ?? currentDate;
    return `${short.format(first)} – ${short.format(last)}`;
  }, [currentDate, locale, viewMode, weekDays]);
  usePageBinding(
    !selectedTaskId && viewMode !== "timeline"
      ? {
          key: "calendar",
          data: {
            kind: "calendar",
            start: visibleRange.startIso,
            end: visibleRange.endIso,
          },
        }
      : null,
  );

  const errorMessage = tasksQuery.isError
    ? getApiErrorMessage(tasksQuery.error, t("errorLoadingTasks"))
    : "";

  const move = (direction: -1 | 1) => {
    setSelectedDate(null);
    setCurrentDate((date) =>
      viewMode === "month"
        ? addMonths(date, direction)
        : addDays(date, direction * 7),
    );
  };

  const selectViewMode = (nextMode: CalendarPageMode) => {
    if (nextMode === "timeline") {
      setSelectedDate(null);
      const freshToday = startOfDay(new Date());
      setTimelineAnchor((prev) =>
        prev.getTime() === freshToday.getTime() ? prev : freshToday,
      );
    }
    setViewMode(nextMode);
  };

  const jumpToToday = () => {
    const freshToday = startOfDay(new Date());
    if (viewMode === "timeline") {
      setTimelineAnchor((prev) =>
        prev.getTime() === freshToday.getTime() ? prev : freshToday,
      );
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      calendarRootRef.current?.scrollIntoView({
        block: "start",
        behavior: reducedMotion ? "auto" : "smooth",
      });
      return;
    }
    setSelectedDate(null);
    setCurrentDate(freshToday);
    setScrollResetNonce((nonce) => nonce + 1);
  };

  const openDay = (date: Date) => setSelectedDate(date);

  const openNewTask = () => {
    setQuickSlotRange(null);
    setCreating(true);
  };

  const handleCreateAtSlot = (date: Date, rawMinute: number) => {
    setQuickSlotRange(buildQuickSlotRange(date, rawMinute));
    setCreating(true);
  };

  const handleMoveTask = async (
    taskId: string,
    target: Date,
    minute: number | null,
  ) => {
    const task = renderedTasks.find((candidate) => candidate._id === taskId);
    if (!task) return;
    const movedDates = buildMovedTaskDates(task, target, minute);

    setMoveError(null);
    try {
      if (movedDates.startDate !== undefined) {
        await calendarMutations.changeTaskDates(task, movedDates);
      } else {
        await calendarMutations.changeTaskDueDate(task, movedDates.dueDate);
      }
    } catch (err) {
      setMoveError(err instanceof Error ? err.message : t("errorMovingTask"));
    }
  };

  const dateDropTarget = (date: Date) => {
    const key = dayKey(date);
    return {
      "data-drop": dropCellKey === key,
      onDragOver: (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        setDropCellKey(key);
      },
      onDragLeave: (event: DragEvent<HTMLDivElement>) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node && event.currentTarget.contains(next))) {
          setDropCellKey(null);
        }
      },
      onDrop: (event: DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        const taskId = event.dataTransfer.getData("text/plain");
        setDropCellKey(null);
        if (taskId) void handleMoveTask(taskId, date, null);
      },
    };
  };

  const selectedTasks = selectedDate ? dayTasks(tasksByDay, selectedDate) : [];
  const isWeekDetail = viewMode === "week" && weekLayout === "detail";

  const viewTabs = (
    <div
      className="v2-agent-tabs inline-flex flex-wrap max-w-full min-w-0 gap-[3px] p-[3px] [border:1px_solid_var(--v2-border)] rounded-[var(--v2-radius-pill)] v2-calendar-views [@media(max-width:639px)]:flex-1 [@media(max-width:639px)]:flex-nowrap"
      role="group"
      aria-label={t("calendarViewLabel")}
    >
      <button
        type="button"
        className="v2-agent-tab inline-flex items-center justify-center gap-[6px] min-h-[32px] px-[12px] [@media(max-width:639px)]:px-[6px] py-[5px] text-[12px] [@media(max-width:639px)]:text-[11px] font-medium rounded-[var(--v2-radius-pill)] whitespace-nowrap
          [transition:color_140ms_ease,background_140ms_ease] [&[data-active=true]]:[background:var(--v2-input-fill)]
          [&[data-active=true]]:[box-shadow:var(--v2-shadow-sm)] [&[data-active=true]]:font-semibold
          [@media(prefers-reduced-motion:reduce)]:[transition:none] [@media(max-width:639px)]:flex-1"
        data-active={viewMode === "week"}
        aria-pressed={viewMode === "week"}
        onClick={() => selectViewMode("week")}
      >
        {t("weekView")}
      </button>
      <button
        type="button"
        className="v2-agent-tab inline-flex items-center justify-center gap-[6px] min-h-[32px] px-[12px] [@media(max-width:639px)]:px-[6px] py-[5px] text-[12px] [@media(max-width:639px)]:text-[11px] font-medium rounded-[var(--v2-radius-pill)] whitespace-nowrap
          [transition:color_140ms_ease,background_140ms_ease] [&[data-active=true]]:[background:var(--v2-input-fill)]
          [&[data-active=true]]:[box-shadow:var(--v2-shadow-sm)] [&[data-active=true]]:font-semibold
          [@media(prefers-reduced-motion:reduce)]:[transition:none] [@media(max-width:639px)]:flex-1"
        data-active={viewMode === "month"}
        aria-pressed={viewMode === "month"}
        onClick={() => selectViewMode("month")}
      >
        {t("monthView")}
      </button>
      <button
        type="button"
        className="v2-agent-tab inline-flex items-center justify-center gap-[6px] min-h-[32px] px-[12px] [@media(max-width:639px)]:px-[6px] py-[5px] text-[12px] [@media(max-width:639px)]:text-[11px] font-medium rounded-[var(--v2-radius-pill)] whitespace-nowrap
          [transition:color_140ms_ease,background_140ms_ease] [&[data-active=true]]:[background:var(--v2-input-fill)]
          [&[data-active=true]]:[box-shadow:var(--v2-shadow-sm)] [&[data-active=true]]:font-semibold
          [@media(prefers-reduced-motion:reduce)]:[transition:none] [@media(max-width:639px)]:flex-1"
        data-active={viewMode === "timeline"}
        aria-pressed={viewMode === "timeline"}
        onClick={() => selectViewMode("timeline")}
      >
        {t("timelineView")}
      </button>
    </div>
  );

  const newTaskButton = (
    <button
      type="button"
      className="v2-btn v2-btn-primary v2-calendar-new-btn min-w-11 shrink-0 hover:brightness-105"
      onClick={openNewTask}
      aria-label={t("newTask")}
    >
      <Plus size={16} className="shrink-0" aria-hidden="true" />
      <span className="[@media(max-width:639px)]:sr-only">{t("newTask")}</span>
    </button>
  );

  const timelineToolbarControls = (
    <div className="v2-calendar-toolbar-right flex flex-wrap items-center gap-[8px]">
      <div
        className="v2-calendar-nav inline-flex items-center gap-[2px] p-[3px] [border:1px_solid_var(--v2-border)] rounded-[var(--v2-radius-pill)]"
        role="group"
        aria-label={t("calendar")}
      >
        <button
          type="button"
          className="v2-btn v2-calendar-today"
          onClick={jumpToToday}
        >
          {t("today")}
        </button>
      </div>
      {viewTabs}
      {newTaskButton}
    </div>
  );

  const editorInitialStartDate = quickSlotRange
    ? quickSlotRange.startDate
    : selectedDate && viewMode !== "timeline"
      ? startOfDay(selectedDate)
      : undefined;
  const editorInitialDueDate = quickSlotRange
    ? quickSlotRange.dueDate
    : selectedDate && viewMode !== "timeline"
      ? endOfDay(selectedDate)
      : undefined;

  return (
    <div
      ref={calendarRootRef}
      className="v2-calendar flex flex-col gap-[12px] scroll-mt-[16px]"
      data-testid="v2-calendar-page"
      onDragEnd={() => setDropCellKey(null)}
    >
      <h1 className="sr-only">{t("calendar")}</h1>

      {moveError && (
        <p className="v2-form-error text-[13px]" role="alert">
          {moveError}
        </p>
      )}

      {viewMode === "timeline" ? (
        <CalendarTimeline
          anchorDate={timelineAnchor}
          onOpenTask={setSelectedTaskId}
          toolbarControls={timelineToolbarControls}
        />
      ) : (
        <section
          className={`v2-agent-panel [border:1px_solid_var(--v2-glass-border)] rounded-[var(--v2-radius-card)] flex-col min-w-[0] min-h-[0] v2-calendar-panel v2-calendar-panel--flush ${
            isWeekDetail ? "v2-calendar-panel--viewport" : ""
          }`}
        >
          <div
            className="v2-calendar-toolbar flex items-center justify-between gap-x-[12px] gap-y-[8px] flex-wrap px-[16px] py-[10px] [@media(max-width:639px)]:px-[10px] [@media(max-width:639px)]:py-[8px] [@media(max-width:639px)]:gap-[8px] [border-bottom:1px_solid_var(--v2-border)]
            [&_h2]:[font-family:var(--v2-font-heading)] [&_h2]:text-[18px] [@media(max-width:639px)]:[&_h2]:text-[15px] [&_h2]:[font-weight:650]
            [&_h2]:[letter-spacing:-0.015em] [&_h2]:m-0"
          >
            <div className="v2-calendar-toolbar-left flex flex-wrap items-center gap-[10px] [@media(max-width:639px)]:w-full [@media(max-width:639px)]:flex-nowrap [@media(max-width:639px)]:justify-between [@media(max-width:639px)]:gap-[6px] min-w-[0]">
              <div
                className="v2-calendar-nav inline-flex shrink-0 items-center gap-[2px] p-[3px] [border:1px_solid_var(--v2-border)] rounded-[var(--v2-radius-pill)]"
                role="group"
                aria-label={t("calendar")}
              >
                <button
                  type="button"
                  className="v2-btn v2-calendar-nav-btn"
                  onClick={() => move(-1)}
                  aria-label={t("previousPeriod")}
                >
                  <ChevronLeft size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="v2-btn v2-calendar-today"
                  onClick={jumpToToday}
                >
                  {t("today")}
                </button>
                <button
                  type="button"
                  className="v2-btn v2-calendar-nav-btn"
                  onClick={() => move(1)}
                  aria-label={t("nextPeriod")}
                >
                  <ChevronRight size={15} aria-hidden="true" />
                </button>
              </div>
              <h2
                aria-live="polite"
                className="min-w-0 text-balance leading-tight max-sm:text-right"
              >
                {periodLabel}
              </h2>
              <span className="v2-calendar-count inline-flex items-center gap-[5px] rounded-[var(--v2-radius-pill)] [border:1px_solid_var(--v2-border)] [background:var(--v2-input-fill)] px-[9px] py-[3px] text-[var(--v2-muted)] text-[11px] font-medium [font-variant-numeric:tabular-nums] whitespace-nowrap [@media(max-width:639px)]:hidden">
                <CalendarDays size={13} aria-hidden="true" />
                {renderedTasks.length} {t("tasks")}
              </span>
            </div>

            <div className="v2-calendar-toolbar-right flex flex-wrap items-center gap-[8px] [@media(max-width:639px)]:w-full [@media(max-width:639px)]:flex-nowrap [@media(max-width:639px)]:justify-between [@media(max-width:639px)]:gap-[6px]">
              {viewMode === "week" && (
                <div
                  className="v2-agent-tabs inline-flex shrink-0 gap-[3px] p-[3px] [border:1px_solid_var(--v2-border)] rounded-[var(--v2-radius-pill)] v2-calendar-week-layouts"
                  role="group"
                  aria-label={t("weekLayoutLabel")}
                >
                  <button
                    type="button"
                    className="v2-agent-tab inline-flex items-center gap-[5px] min-h-[32px] px-[10px] [@media(max-width:639px)]:px-[8px] py-[5px] text-[12px] font-medium rounded-[var(--v2-radius-pill)] whitespace-nowrap
                    [transition:color_140ms_ease,background_140ms_ease] [&[data-active=true]]:[background:var(--v2-input-fill)]
                    [&[data-active=true]]:[box-shadow:var(--v2-shadow-sm)] [&[data-active=true]]:font-semibold
                    [@media(prefers-reduced-motion:reduce)]:[transition:none]"
                    data-active={weekLayout === "detail"}
                    aria-pressed={weekLayout === "detail"}
                    onClick={() => setWeekLayout("detail")}
                  >
                    <LayoutGrid size={14} aria-hidden="true" />
                    <span className="[@media(max-width:639px)]:sr-only">
                      {t("weekDetail")}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="v2-agent-tab inline-flex items-center gap-[5px] min-h-[32px] px-[10px] [@media(max-width:639px)]:px-[8px] py-[5px] text-[12px] font-medium rounded-[var(--v2-radius-pill)] whitespace-nowrap
                    [transition:color_140ms_ease,background_140ms_ease] [&[data-active=true]]:[background:var(--v2-input-fill)]
                    [&[data-active=true]]:[box-shadow:var(--v2-shadow-sm)] [&[data-active=true]]:font-semibold
                    [@media(prefers-reduced-motion:reduce)]:[transition:none]"
                    data-active={weekLayout === "agenda"}
                    aria-pressed={weekLayout === "agenda"}
                    onClick={() => setWeekLayout("agenda")}
                  >
                    <List size={14} aria-hidden="true" />
                    <span className="[@media(max-width:639px)]:sr-only">
                      {t("weekAgenda")}
                    </span>
                  </button>
                </div>
              )}
              {viewTabs}
              {newTaskButton}
            </div>
          </div>

          {tasksQuery.isLoading ? (
            <p
              className="v2-skills-status flex flex-col items-center gap-[12px] p-[48px_16px] text-[var(--v2-muted)] text-[13px] text-center [&_>_svg]:flex-[0_0_auto]"
              role="status"
            >
              {t("loadingCalendar")}
            </p>
          ) : errorMessage ? (
            <div
              className="v2-skills-status flex flex-col items-center gap-[12px] p-[48px_16px] text-[var(--v2-muted)] text-[13px] text-center [&_>_svg]:flex-[0_0_auto]"
              role="alert"
            >
              <p>{errorMessage}</p>
              <button
                type="button"
                className="v2-btn"
                onClick={() => void tasksQuery.refetch()}
              >
                {t("retry")}
              </button>
            </div>
          ) : viewMode === "month" ? (
            <div
              className="v2-calendar-month flex flex-1 flex-col overflow-hidden"
              role="grid"
              aria-label={periodLabel}
            >
              <div
                className="v2-calendar-weekdays grid grid-cols-[repeat(7,minmax(0,1fr))] [background:var(--v2-input-fill)] [&_span]:[letter-spacing:0.08em] [&_span]:uppercase [&_span]:text-[var(--v2-muted)] [&_span]:font-semibold"
                role="row"
              >
                {monthRows[0]?.map(({ date }) => (
                  <span key={date.toISOString()} role="columnheader">
                    {weekdayFormat.format(date)}
                  </span>
                ))}
              </div>
              {monthRows.map((row) => (
                <div
                  className="v2-calendar-week grid flex-1 grid-cols-[repeat(7,minmax(0,1fr))]"
                  role="row"
                  key={row[0]?.date.toISOString()}
                >
                  {row.map(({ date, isCurrentMonth }) => {
                    const tasks = dayTasks(tasksByDay, date);
                    const isToday = dayKey(date) === dayKey(today);
                    return (
                      <div
                        className="v2-calendar-cell v2-calendar-date-target relative flex flex-col gap-[4px] [border-top:1px_solid_var(--v2-border)]
                        [&[data-outside=true]]:opacity-[0.5] [&[data-today=true]]:[background:color-mix(in_srgb,var(--v2-accent)_5%,var(--v2-input-fill))]
                        [&[data-has-tasks=true]::after]:w-[5px]
                        [&[data-has-tasks=true]::after]:h-[5px] [&[data-has-tasks=true]::after]:mt-auto
                        [&[data-has-tasks=true]::after]:rounded-[100%] [&[data-has-tasks=true]::after]:[background:var(--v2-accent)]
                        [@media(max-width:640px)]:items-center [@media(max-width:640px)]:[&[data-has-tasks=true]::after]:absolute
                        [@media(max-width:640px)]:[&[data-has-tasks=true]::after]:bottom-[8px]
                        [@media(max-width:640px)]:[&[data-has-tasks=true]::after]:pointer-events-none"
                        role="gridcell"
                        key={date.toISOString()}
                        data-outside={!isCurrentMonth}
                        data-today={isToday}
                        data-has-tasks={tasks.some(
                          (task) =>
                            task.status === "pending" ||
                            task.status === "in-progress",
                        )}
                        onClick={(event) => {
                          if (
                            event.target instanceof Element &&
                            event.target.closest("button")
                          ) {
                            return;
                          }
                          openDay(date);
                        }}
                        {...dateDropTarget(date)}
                      >
                        <button
                          type="button"
                          className="v2-calendar-day flex min-h-[28px] items-center p-[2px_4px] [border:0] [background:none] cursor-pointer
                          [@media(max-width:640px)]:w-full [@media(max-width:640px)]:min-h-[55px] [@media(max-width:640px)]:h-full
                          [@media(max-width:640px)]:justify-center [@media(max-width:640px)]:items-start
                          [@media(max-width:640px)]:pt-[9px] [&[aria-pressed=true]]:[background:var(--v2-shell-fill)]
                          [&[aria-pressed=true]]:[box-shadow:inset_0_0_0_2px_var(--v2-accent)] [&[aria-pressed=true]]:rounded-[6px]"
                          aria-current={isToday ? "date" : undefined}
                          aria-pressed={
                            selectedDate !== null &&
                            dayKey(selectedDate) === dayKey(date)
                          }
                          onClick={() => openDay(date)}
                          aria-label={`${fullDateFormat.format(date)} · ${tasks.length} ${t("tasks")}`}
                        >
                          <span
                            className={`v2-calendar-day-number inline-flex h-[24px] min-w-[24px] items-center justify-center rounded-full px-[5px] text-[12px] [font-weight:600] [font-variant-numeric:tabular-nums] ${
                              isToday
                                ? "[background:var(--v2-accent)] text-[var(--v2-accent-ink)]"
                                : "text-[var(--v2-ink)]"
                            }`}
                          >
                            {date.getDate()}
                          </span>
                        </button>
                        <ul className="v2-calendar-chips flex flex-col gap-[3px] m-[0] p-[0] [list-style:none] min-w-[0] [@media(max-width:640px)]:[display:none]">
                          {tasks.slice(0, 3).map((task) => (
                            <li key={task._id}>
                              <CalendarTaskCard
                                task={task}
                                variant="month"
                                time={
                                  task.dueDate
                                    ? timeFormat.format(new Date(task.dueDate))
                                    : undefined
                                }
                                onClick={() => setSelectedTaskId(task._id)}
                              />
                            </li>
                          ))}
                        </ul>
                        {tasks.length > 3 && (
                          <button
                            type="button"
                            className="v2-calendar-more self-start min-h-[0] p-[0_4px] [border:0] [background:none] text-left cursor-pointer [@media(max-width:640px)]:[display:none]"
                            onClick={() => openDay(date)}
                          >
                            +{tasks.length - 3}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          ) : weekLayout === "detail" ? (
            <WeekDetailGrid
              days={weekDays}
              tasksByDay={tasksByDay}
              todayKey={dayKey(today)}
              dayKeyOf={dayKey}
              scrollResetNonce={scrollResetNonce}
              onOpenTask={setSelectedTaskId}
              onOpenDay={openDay}
              onCreateAtSlot={handleCreateAtSlot}
              onMoveTask={(taskId, target, minute) =>
                void handleMoveTask(taskId, target, minute)
              }
              onResizeTask={async (taskId, dates) => {
                const task = renderedTasks.find(
                  (candidate) => candidate._id === taskId,
                );
                if (task) await calendarMutations.changeTaskDates(task, dates);
              }}
            />
          ) : (
            <div className="v2-calendar-week-view grid grid-cols-[repeat(7,minmax(0,1fr))] gap-[10px] p-[14px] [@media(max-width:899px)]:grid-cols-[minmax(0,1fr)]">
              {weekDays.map(({ date }) => {
                const tasks = dayTasks(tasksByDay, date);
                const isToday = dayKey(date) === dayKey(today);
                return (
                  <div
                    className="v2-calendar-week-col v2-calendar-date-target flex flex-col gap-[8px] min-h-[260px] p-[10px] [border:1px_solid_var(--v2-border)]
                    rounded-[14px] [background:var(--v2-input-fill)]
                    [&[data-today=true]]:[box-shadow:inset_0_0_0_1px_var(--v2-accent)]
                    [&[data-today=true]]:[background:color-mix(in_srgb,var(--v2-accent)_5%,var(--v2-input-fill))]
                    [@media(max-width:899px)]:min-h-[0]"
                    key={date.toISOString()}
                    data-today={isToday}
                    {...dateDropTarget(date)}
                  >
                    <button
                      type="button"
                      className="v2-calendar-week-head flex flex-col items-start gap-[3px] min-h-[0] p-[0] [border:0] [background:none]
                      cursor-pointer [&_span:first-child]:text-[11px] [&_span:first-child]:font-semibold [&_span:first-child]:[letter-spacing:0.06em]
                      [&_span:first-child]:uppercase [&_span:first-child]:text-[var(--v2-muted)]"
                      onClick={() => openDay(date)}
                      aria-label={`${fullDateFormat.format(date)} · ${tasks.length} ${t("tasks")}`}
                    >
                      <span
                        className={isToday ? "!text-[var(--v2-accent)]" : ""}
                      >
                        {weekdayFormat.format(date)}
                      </span>
                      <span
                        className={`inline-flex h-[28px] min-w-[28px] items-center justify-center rounded-full px-[6px] [font-family:var(--v2-font-heading)] text-[17px] [font-weight:600] tabular-nums ${
                          isToday
                            ? "[background:var(--v2-accent)] text-[var(--v2-accent-ink)]"
                            : "text-[var(--v2-ink)]"
                        }`}
                      >
                        {date.getDate()}
                      </span>
                    </button>
                    {tasks.length ? (
                      <ul className="v2-calendar-week-list flex flex-col gap-[4px] m-[0] p-[0] [list-style:none]">
                        {tasks.map((task) => (
                          <li key={task._id}>
                            <CalendarTaskCard
                              task={task}
                              variant="agenda"
                              time={
                                task.dueDate
                                  ? timeFormat.format(new Date(task.dueDate))
                                  : undefined
                              }
                              onClick={() => setSelectedTaskId(task._id)}
                            />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="v2-calendar-week-empty text-[11px] text-[var(--v2-muted)]">
                        {t("noTasks")}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {selectedDate && viewMode !== "timeline" && (
        <aside
          className="v2-agent-panel [border:1px_solid_var(--v2-glass-border)] rounded-[var(--v2-radius-card)] flex-col min-w-[0]
            min-h-[0] v2-calendar-day-panel right-[24px] bottom-[96px] z-55 w-[min(320px,calc(100vw_-_32px))]
            max-h-[60dvh] [@media(max-width:899px)]:w-full [@media(max-width:899px)]:max-h-none"
          aria-label={fullDateFormat.format(selectedDate)}
        >
          <div
            className="v2-agent-panel-head flex items-center justify-between gap-[10px] mb-[12px] pb-[12px]
            [border-bottom:1px_solid_var(--v2-border)] [&_h2]:text-[12px] [&_h2]:[font-weight:600]
            [&_h2]:[letter-spacing:0.08em] [&_h2]:uppercase [&_h2]:text-[var(--v2-muted)]"
          >
            <h2>{fullDateFormat.format(selectedDate)}</h2>
            <button
              type="button"
              className="v2-btn v2-agent-panel-close"
              onClick={() => setSelectedDate(null)}
              aria-label={t("closeDay")}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
          <div className="v2-agent-panel-body flex-1 min-h-[0] flex flex-col">
            {selectedTasks.length ? (
              <ul className="v2-calendar-day-list flex flex-col gap-[6px] m-[0] p-[0] [list-style:none] overflow-y-auto">
                {selectedTasks.map((task) => (
                  <li
                    key={task._id}
                    className="v2-calendar-day-item flex flex-col gap-[6px]"
                  >
                    <CalendarTaskCard
                      task={task}
                      variant="day"
                      time={
                        task.dueDate
                          ? timeFormat.format(new Date(task.dueDate))
                          : undefined
                      }
                      onClick={() => setSelectedTaskId(task._id)}
                    />
                    <TaskStatusActions task={task} compact />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="v2-calendar-week-empty text-[11px] text-[var(--v2-muted)]">
                {t("noTasks")}
              </p>
            )}
          </div>
        </aside>
      )}

      {selectedTaskId && (
        <TaskDetailsDialog
          taskId={selectedTaskId}
          onClose={() => setSelectedTaskId(null)}
        />
      )}

      {creating && (
        <TaskEditor
          initialStartDate={editorInitialStartDate}
          initialDueDate={editorInitialDueDate}
          onSaved={() => {
            setCreating(false);
            setQuickSlotRange(null);
          }}
          onCancel={() => {
            setCreating(false);
            setQuickSlotRange(null);
          }}
        />
      )}
    </div>
  );
}
