import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toISOStringLocal } from "@/shared/utils/dateTime";
import { taskService } from "@/shared/services/taskService";
import userEvent from "@testing-library/user-event";
import CalendarPage from "../pages/CalendarPage";
import { renderWithProviders, resetTestSession } from "./testSupport";

const mocks = vi.hoisted(() => {
  const makeTask = (id: string, title: string, day: number, hour: number) => ({
    _id: id,
    title,
    status: "pending" as const,
    priority: "Medium" as const,
    dueDate: new Date(2026, 10, day, hour, 0, 0).toISOString(),
    startDate: null,
    description: "",
    categoryId: null,
    projectId: null,
    completedAt: null,
    createdAt: new Date(2026, 10, 1).toISOString(),
    updatedAt: new Date(2026, 10, 1).toISOString(),
  });
  return {
    makeTask,
    tasks: [
      makeTask("t1", "Ship calendar", 10, 9),
      makeTask("t2", "Review spec", 10, 14),
      makeTask("t3", "Plan week", 17, 11),
    ],
    refetch: vi.fn(),
    query: vi.fn(),
    move: vi.fn(),
    resize: vi.fn(),
    start: vi.fn(),
    finish: vi.fn(),
    giveUp: vi.fn(),
    restore: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock("@/features/tasks/api/taskMutations", () => ({
  useStartTaskMutation: () => ({ mutateAsync: mocks.start, isPending: false }),
  useFinishTaskMutation: () => ({
    mutateAsync: mocks.finish,
    isPending: false,
  }),
  useGiveUpTaskMutation: () => ({
    mutateAsync: mocks.giveUp,
    isPending: false,
  }),
  useRestoreTaskMutation: () => ({
    mutateAsync: mocks.restore,
    isPending: false,
  }),
  useDeleteTaskMutation: () => ({
    mutateAsync: mocks.remove,
    isPending: false,
  }),
  useCreateTaskMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateTaskMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

vi.mock("@/features/calendar/api/useCalendarMutations", () => ({
  useCalendarMutations: () => ({
    changeTaskDueDate: mocks.move,
    changeTaskDates: mocks.resize,
    isMutating: false,
  }),
}));

vi.mock("@/features/tasks/api/taskQueries", () => ({
  useCalendarTasksQuery: (range: { startDate: string; endDate: string }) => {
    mocks.query(range);
    return {
      data: mocks.tasks,
      isLoading: false,
      isError: false,
      error: null,
      refetch: mocks.refetch,
    };
  },
}));

vi.mock("../components/TaskDetailsDialog", () => ({
  default: ({ taskId, onClose }: { taskId: string; onClose: () => void }) => (
    <div data-testid="task-details">
      {taskId}
      <button type="button" onClick={onClose}>
        close details
      </button>
    </div>
  ),
}));

vi.mock("../components/TaskEditor", () => ({
  default: ({
    onCancel,
    initialStartDate,
    initialDueDate,
  }: {
    onCancel: () => void;
    initialStartDate?: Date | string;
    initialDueDate?: Date | string;
  }) => (
    <div
      data-testid="task-editor"
      data-start={
        initialStartDate instanceof Date
          ? `${initialStartDate.getFullYear()}-${String(initialStartDate.getMonth() + 1).padStart(2, "0")}-${String(initialStartDate.getDate()).padStart(2, "0")}T${String(initialStartDate.getHours()).padStart(2, "0")}:${String(initialStartDate.getMinutes()).padStart(2, "0")}`
          : (initialStartDate ?? "")
      }
      data-due={
        initialDueDate instanceof Date
          ? `${initialDueDate.getFullYear()}-${String(initialDueDate.getMonth() + 1).padStart(2, "0")}-${String(initialDueDate.getDate()).padStart(2, "0")}T${String(initialDueDate.getHours()).padStart(2, "0")}:${String(initialDueDate.getMinutes()).padStart(2, "0")}`
          : (initialDueDate ?? "")
      }
    >
      <button type="button" onClick={onCancel}>
        cancel editor
      </button>
    </div>
  ),
}));

describe("V2 calendar", () => {
  beforeEach(() => {
    resetTestSession();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 15, 10, 0, 0));
    mocks.query.mockReset();
    mocks.refetch.mockReset();
  });

  it("renders whole month weeks with task chips", () => {
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });

    const grid = screen.getByRole("grid");
    const cells = within(grid).getAllByRole("gridcell");
    expect(cells.length % 7).toBe(0);
    expect(cells.length).toBeGreaterThanOrEqual(35);
    expect(screen.getByText("Ship calendar")).toBeInTheDocument();
    expect(screen.getByText("Review spec")).toBeInTheDocument();
    expect(screen.getByText("Plan week")).toBeInTheDocument();
    expect(screen.queryByText(/^\+\d+$/)).not.toBeInTheDocument();
  });

  it("exposes completed and given-up statuses on month, week, and day task cards", async () => {
    const original = mocks.tasks;
    (mocks as { tasks: unknown[] }).tasks = [
      { ...mocks.makeTask("done", "Send report", 17, 9), status: "completed" },
      {
        ...mocks.makeTask("skipped", "Review notes", 17, 14),
        status: "given-up",
      },
    ];
    try {
      const user = userEvent.setup();
      renderWithProviders(<CalendarPage />, {
        initialEntries: ["/v2/calendar"],
      });
      const getCompleted = () =>
        screen.getByRole("button", { name: /Send report.*Completed/ });
      const getGivenUp = () =>
        screen.getByRole("button", { name: /Review notes.*Given up/ });

      expect(getCompleted()).toHaveClass("v2-calendar-chip");
      expect(getGivenUp()).toHaveClass("v2-calendar-chip");

      await user.click(screen.getByRole("button", { name: "Week" }));
      expect(getCompleted()).toHaveClass("v2-timeline-block");
      expect(getGivenUp()).toHaveClass("v2-timeline-block");

      await user.click(screen.getByRole("button", { name: "Agenda" }));
      expect(within(getCompleted()).getByText("Completed")).not.toHaveClass(
        "sr-only",
      );
      expect(within(getGivenUp()).getByText("Given up")).not.toHaveClass(
        "sr-only",
      );

      await user.click(
        screen.getByRole("button", { name: /November 17, 2026/ }),
      );
      const day = screen.getByRole("complementary", {
        name: /November 17, 2026/,
      });
      expect(
        within(day).getByRole("button", { name: /Send report.*Completed/ }),
      ).toHaveClass("v2-calendar-day-task");
      expect(
        within(day).getByRole("button", { name: /Review notes.*Given up/ }),
      ).toHaveClass("v2-calendar-day-task");
    } finally {
      mocks.tasks = original;
    }
  });

  it("opens the week detail timeline and can switch to the agenda", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<CalendarPage />, {
      initialEntries: ["/v2/calendar"],
    });

    await user.click(screen.getByRole("button", { name: "Week" }));

    expect(screen.getByTestId("v2-week-detail")).toBeInTheDocument();
    expect(container.querySelectorAll(".v2-timeline-day")).toHaveLength(7);
    expect(container.querySelectorAll(".v2-timeline-slot")).toHaveLength(48);
    expect(container.querySelectorAll(".v2-timeline-block")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Agenda" }));

    expect(screen.queryByTestId("v2-week-detail")).not.toBeInTheDocument();
    expect(container.querySelectorAll(".v2-calendar-week-col")).toHaveLength(7);
    expect(screen.getByText("Plan week")).toBeInTheDocument();
  });

  it("places a due-only task in a single compact 24px slot ending at its due time", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<CalendarPage />, {
      initialEntries: ["/v2/calendar"],
    });

    await user.click(screen.getByRole("button", { name: "Week" }));

    const block = container.querySelector<HTMLElement>(".v2-timeline-event");
    // t3 is due at 11:00: 660 minutes * 0.8px/min (528px) - one 24px slot (504px).
    expect(block).toHaveStyle({ top: "504px", height: "24px" });
    expect(container.querySelector(".v2-timeline-block")).toHaveAttribute(
      "data-compact",
      "true",
    );
  });

  it("treats a midnight start as a point in time instead of a full-night block", async () => {
    const original = mocks.tasks;
    const withMidnightStart = {
      ...mocks.tasks[2],
      startDate: new Date(2026, 10, 17, 0, 0, 0).toISOString(),
    };
    (mocks as { tasks: unknown[] }).tasks = [withMidnightStart];
    try {
      const user = userEvent.setup();
      const { container } = renderWithProviders(<CalendarPage />, {
        initialEntries: ["/v2/calendar"],
      });
      await user.click(screen.getByRole("button", { name: "Week" }));

      const block = container.querySelector<HTMLElement>(".v2-timeline-event");
      expect(block).toHaveStyle({ top: "504px", height: "24px" });
    } finally {
      (mocks as { tasks: unknown[] }).tasks = original;
    }
  });

  it("renders a unified calendar toolbar inside the calendar panel with working-hours shading and a live now indicator", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<CalendarPage />, {
      initialEntries: ["/v2/calendar"],
    });

    // No separate floating header outside .v2-calendar-panel in Month/Week modes.
    const panel = container.querySelector<HTMLElement>(".v2-calendar-panel");
    expect(panel).not.toBeNull();
    expect(
      within(panel!).getByRole("button", { name: "Today" }),
    ).toBeInTheDocument();
    expect(
      within(panel!).getByRole("button", { name: "New task" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Week" }));

    // 48 half-hour slots at 24px = 1152px total 24h timeline body.
    const body = container.querySelector<HTMLElement>(".v2-timeline-body");
    expect(body).toHaveStyle({ height: "1152px" });

    // Off-hours bands shade 00:00-08:00 (0..384px) and 18:00-24:00 (864..1152px).
    const earlyBand = container.querySelector<HTMLElement>(
      '.v2-timeline-off-hours[data-band="early"]',
    );
    const lateBand = container.querySelector<HTMLElement>(
      '.v2-timeline-off-hours[data-band="late"]',
    );
    expect(earlyBand).toHaveStyle({ top: "0px", height: "384px" });
    expect(lateBand).toHaveStyle({ top: "864px", height: "288px" });

    // Current-time indicator renders at 10:00 (600 * 0.8 = 480px) on Today's column.
    const nowLine = container.querySelector<HTMLElement>(
      ".v2-timeline-now-line",
    );
    expect(nowLine).not.toBeNull();
    expect(nowLine).toHaveStyle({ top: "480px" });

    // Smart initial scroll targets 07:30 (450 * 0.8 = 360px), not 00:00.
    const scroller = screen.getByTestId("v2-week-detail");
    expect(scroller.scrollTop).toBe(360);
  });

  it("opens TaskEditor pre-filled with the clicked Week Detail time slot", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<CalendarPage />, {
      initialEntries: ["/v2/calendar"],
    });

    await user.click(screen.getByRole("button", { name: "Week" }));
    const columns = container.querySelectorAll<HTMLElement>(".v2-timeline-day");
    // Column index 2 is Tuesday Nov 17. Click at y = 672px -> 672 / 0.8 = 840 min = 14:00.
    fireEvent.click(columns[2], { clientY: 672 });

    const editor = screen.getByTestId("task-editor");
    expect(editor).toBeInTheDocument();
    expect(editor).toHaveAttribute("data-start", "2026-11-17T14:00");
    expect(editor).toHaveAttribute("data-due", "2026-11-17T15:00");
  });

  it("uses 1-day and 3-day focus modes with a 7-day strip on mobile Week Detail", async () => {
    const originalMatchMedia = window.matchMedia;
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 639px)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    try {
      const user = userEvent.setup();
      const { container } = renderWithProviders(<CalendarPage />, {
        initialEntries: ["/v2/calendar"],
      });

      await user.click(screen.getByRole("button", { name: "Week" }));
      expect(
        screen.getByTestId("v2-week-mobile-day-strip"),
      ).toBeInTheDocument();
      expect(container.querySelectorAll(".v2-timeline-day")).toHaveLength(1);

      await user.click(screen.getByRole("button", { name: "3 days" }));
      expect(container.querySelectorAll(".v2-timeline-day")).toHaveLength(3);
    } finally {
      vi.stubGlobal("matchMedia", originalMatchMedia);
    }
  });

  it("opens task details from a timeline block", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });

    await user.click(screen.getByRole("button", { name: "Week" }));
    await user.click(screen.getByRole("button", { name: /Plan week/i }));

    expect(screen.getByTestId("task-details")).toHaveTextContent("t3");
  });

  it("moves the queried range when navigating periods", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });

    const initialRange = mocks.query.mock.calls.at(-1)?.[0];
    const initialLabel = screen.getByRole("heading", { level: 2 }).textContent;

    await user.click(screen.getByRole("button", { name: "Next period" }));

    const nextRange = mocks.query.mock.calls.at(-1)?.[0];
    expect(nextRange.startDate).not.toBe(initialRange.startDate);
    expect(screen.getByRole("heading", { level: 2 }).textContent).not.toBe(
      initialLabel,
    );
  });

  it("opens a day panel and then the task details dialog", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });

    await user.click(screen.getByRole("button", { name: /Ship calendar/i }));

    expect(screen.getByTestId("task-details")).toHaveTextContent("t1");
    await user.click(screen.getByRole("button", { name: "close details" }));
    expect(screen.queryByTestId("task-details")).not.toBeInTheDocument();
  });

  it("lists a selected day's tasks and opens the editor for a new task", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });

    const dayCell = screen.getByRole("button", {
      name: /November 10, 2026.*2 Tasks/i,
    });
    await user.click(dayCell);

    const panel = screen.getByRole("complementary", {
      name: /November 10, 2026/,
    });
    expect(within(panel).getByText("Ship calendar")).toBeInTheDocument();
    expect(within(panel).getByText("Review spec")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "New task" }));
    expect(screen.getByTestId("task-editor")).toBeInTheDocument();
    expect(screen.getByTestId("task-editor")).toHaveAttribute(
      "data-start",
      "2026-11-10T00:00",
    );
    expect(screen.getByTestId("task-editor")).toHaveAttribute(
      "data-due",
      "2026-11-10T23:59",
    );
    await user.click(screen.getByRole("button", { name: "cancel editor" }));
    expect(screen.queryByTestId("task-editor")).not.toBeInTheDocument();
  });

  it("leaves default start and due empty when no calendar cell is selected, and selects day when clicking cell container", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });

    await user.click(screen.getByRole("button", { name: "New task" }));
    expect(screen.getByTestId("task-editor")).toHaveAttribute("data-start", "");
    expect(screen.getByTestId("task-editor")).toHaveAttribute("data-due", "");
    await user.click(screen.getByRole("button", { name: "cancel editor" }));

    const cellButton = screen.getByRole("button", {
      name: /November 18, 2026/i,
    });
    const gridCell = cellButton.closest('[role="gridcell"]')!;
    await user.click(gridCell);

    await user.click(screen.getByRole("button", { name: "New task" }));
    expect(screen.getByTestId("task-editor")).toHaveAttribute(
      "data-start",
      "2026-11-18T00:00",
    );
    expect(screen.getByTestId("task-editor")).toHaveAttribute(
      "data-due",
      "2026-11-18T23:59",
    );
  });

  it("switches to Timeline starting today, preserves browsed period, and refreshes anchor after midnight", async () => {
    const getAllTasksSpy = vi
      .spyOn(taskService, "getAllTasks")
      .mockImplementation(async (params) => {
        const start = params?.startDate ? new Date(params.startDate) : null;
        const isNov15Window =
          start &&
          start.getFullYear() === 2026 &&
          start.getMonth() === 10 &&
          start.getDate() === 15;
        const isNov16Window =
          start &&
          start.getFullYear() === 2026 &&
          start.getMonth() === 10 &&
          start.getDate() === 16;

        const data = (
          isNov15Window
            ? [
                mocks.makeTask("tl-15", "Today deadline", 15, 9),
                mocks.makeTask("tl-16", "Tomorrow deadline", 16, 14),
              ]
            : isNov16Window
              ? [
                  mocks.makeTask(
                    "tl-16-next",
                    "Midnight refreshed task",
                    16,
                    14,
                  ),
                ]
              : []
        ).map((task) => ({ ...task, startDate: "" }));

        return {
          data,
          pageInfo: {
            pageNo: 1,
            pageSize: 100,
            totalCount: data.length,
            totalPage: 1,
          },
        };
      });

    const scrollIntoViewMock = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    try {
      const user = userEvent.setup();
      renderWithProviders(<CalendarPage />, {
        initialEntries: ["/v2/calendar"],
      });

      // Navigate Month view to December 2026 before entering Timeline.
      await user.click(screen.getByRole("button", { name: "Next period" }));
      const browsedHeading = screen.getByRole("heading", {
        level: 2,
      }).textContent;
      expect(browsedHeading).toMatch(/December 2026/i);

      await user.click(screen.getByRole("button", { name: "Timeline" }));

      expect(
        screen.queryByRole("button", { name: "Previous period" }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Next period" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Today" })).toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText("Today deadline")).toBeInTheDocument();
      });
      expect(screen.getByText("Tomorrow deadline")).toBeInTheDocument();

      // Same-day Today action scrolls to top without refetching a new anchor.
      const callsBeforeToday = getAllTasksSpy.mock.calls.length;
      await user.click(screen.getByRole("button", { name: "Today" }));
      expect(scrollIntoViewMock).toHaveBeenCalled();
      expect(getAllTasksSpy.mock.calls.length).toBe(callsBeforeToday);

      // Advance local clock past midnight and click Today to move the query anchor.
      vi.setSystemTime(new Date(2026, 10, 16, 0, 5, 0));
      await user.click(screen.getByRole("button", { name: "Today" }));

      await waitFor(() => {
        expect(screen.getByText("Midnight refreshed task")).toBeInTheDocument();
      });

      // Switching back to Month preserves the previously browsed December 2026 period.
      await user.click(screen.getByRole("button", { name: "Month" }));
      expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
        browsedHeading,
      );
      expect(
        screen.getByRole("button", { name: "Previous period" }),
      ).toBeInTheDocument();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
      getAllTasksSpy.mockRestore();
    }
  });
});

class TestDataTransfer {
  data: Record<string, string> = {};
  effectAllowed = "move";
  dropEffect = "move";
  setData(key: string, value: string) {
    this.data[key] = value;
  }
  getData(key: string) {
    return this.data[key] ?? "";
  }
}

const fireDrag = (
  element: Element,
  type: "dragstart" | "dragover" | "dragleave" | "drop",
  dataTransfer: TestDataTransfer,
  clientY = 0,
) => {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientY,
  });
  Object.defineProperty(event, "dataTransfer", { value: dataTransfer });
  fireEvent(element, event);
};

const dragBlock = (element: Element) => {
  const dataTransfer = new TestDataTransfer();
  fireDrag(element, "dragstart", dataTransfer);
  return dataTransfer;
};

const dropAt = (
  element: Element,
  dataTransfer: TestDataTransfer,
  clientY: number,
) => {
  fireDrag(element, "dragover", dataTransfer, clientY);
  fireDrag(element, "drop", dataTransfer, clientY);
};

describe("V2 calendar drag and drop", () => {
  beforeEach(() => {
    resetTestSession();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 15, 10, 0, 0));
    mocks.move.mockReset().mockResolvedValue({});
    mocks.resize.mockReset().mockResolvedValue({});
  });

  it("updates only the selected endpoint when adjusting a Week Detail handle", async () => {
    const user = userEvent.setup();
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });
    await user.click(screen.getByRole("button", { name: "Week" }));
    const start = screen.getByRole("slider", {
      name: "Adjust start time of Plan week",
    });
    const end = screen.getByRole("slider", {
      name: "Adjust end time of Plan week",
    });

    fireEvent.keyDown(start, { key: "ArrowUp" });
    await waitFor(() =>
      expect(start).toHaveAttribute("aria-disabled", "false"),
    );
    fireEvent.keyDown(end, { key: "ArrowDown" });
    await waitFor(() => expect(end).toHaveAttribute("aria-disabled", "false"));

    expect(mocks.resize.mock.calls).toEqual([
      [
        expect.objectContaining({ _id: "t3" }),
        { startDate: new Date(2026, 10, 17, 10, 15).toISOString() },
      ],
      [
        expect.objectContaining({ _id: "t3" }),
        { dueDate: new Date(2026, 10, 17, 11, 15).toISOString() },
      ],
    ]);
    expect(mocks.move).not.toHaveBeenCalled();
    expect(screen.queryByTestId("task-details")).not.toBeInTheDocument();
  });

  it("reschedules a task to the dropped day and snapped minute", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<CalendarPage />, {
      initialEntries: ["/v2/calendar"],
    });
    await user.click(screen.getByRole("button", { name: "Week" }));

    const block = container.querySelector(".v2-timeline-block");
    const columns = container.querySelectorAll(".v2-timeline-day");
    // Column index 2 is Tuesday 17 Nov in the 15–21 Nov week; y 384px → 08:00.
    dropAt(columns[2], dragBlock(block!), 384);

    await waitFor(() => expect(mocks.move).toHaveBeenCalledTimes(1));
    expect(mocks.move.mock.calls[0][1]).toBe(
      toISOStringLocal(new Date(2026, 10, 17, 8, 0, 0)),
    );
  });

  it("moves both startDate and dueDate together preserving duration when dragging a timed-span task in Week Detail", async () => {
    const original = mocks.tasks;
    const timedTask = {
      ...mocks.tasks[2],
      startDate: new Date(2026, 10, 17, 10, 0, 0).toISOString(),
      dueDate: new Date(2026, 10, 17, 12, 0, 0).toISOString(),
    };
    (mocks as { tasks: unknown[] }).tasks = [timedTask];
    try {
      const user = userEvent.setup();
      const { container } = renderWithProviders(<CalendarPage />, {
        initialEntries: ["/v2/calendar"],
      });
      await user.click(screen.getByRole("button", { name: "Week" }));

      const block = container.querySelector(".v2-timeline-block");
      const columns = container.querySelectorAll(".v2-timeline-day");
      // Drop onto Wednesday Nov 18 (index 3) at y = 672px (14:00) -> expects 14:00–16:00.
      dropAt(columns[3], dragBlock(block!), 672);

      await waitFor(() => expect(mocks.resize).toHaveBeenCalledTimes(1));
      expect(mocks.resize.mock.calls[0][1]).toEqual({
        startDate: toISOStringLocal(new Date(2026, 10, 18, 14, 0, 0)),
        dueDate: toISOStringLocal(new Date(2026, 10, 18, 16, 0, 0)),
      });
      expect(mocks.move).not.toHaveBeenCalled();
    } finally {
      (mocks as { tasks: unknown[] }).tasks = original;
    }
  });

  it("paints a drop indicator while hovering a day column", async () => {
    const user = userEvent.setup();
    const { container } = renderWithProviders(<CalendarPage />, {
      initialEntries: ["/v2/calendar"],
    });
    await user.click(screen.getByRole("button", { name: "Week" }));

    const block = container.querySelector(".v2-timeline-block");
    const columns = container.querySelectorAll(".v2-timeline-day");
    const dataTransfer = dragBlock(block!);
    fireDrag(columns[2], "dragover", dataTransfer, 384);

    expect(container.querySelector(".v2-timeline-drop")).toBeInTheDocument();
  });

  it("moves a month chip to another day, keeping its time", async () => {
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });

    const chip = screen.getByRole("button", { name: /Ship calendar/i });
    const targetDay = screen.getByRole("button", {
      name: /November 12, 2026/i,
    });
    const cell = targetDay.closest('[role="gridcell"]');
    expect(cell).not.toBeNull();

    dropAt(cell!, dragBlock(chip), 0);

    await waitFor(() => expect(mocks.move).toHaveBeenCalledTimes(1));
    expect(mocks.move.mock.calls[0][1]).toBe(
      toISOStringLocal(new Date(2026, 10, 12, 9, 0, 0)),
    );
  });

  it.each(["Month", "Week detail", "Week agenda"])(
    "reschedules a day panel card through the %s view",
    async (view) => {
      const user = userEvent.setup();
      const { container } = renderWithProviders(<CalendarPage />, {
        initialEntries: ["/v2/calendar"],
      });
      if (view !== "Month") {
        await user.click(screen.getByRole("button", { name: "Week" }));
        if (view === "Week agenda")
          await user.click(screen.getByRole("button", { name: "Agenda" }));
      }

      let target: Element;
      let expected: Date;
      if (view === "Week detail") {
        await user.click(
          container.querySelectorAll(".v2-timeline-day-head")[2],
        );
        target = container.querySelectorAll(".v2-timeline-day")[3];
        expected = new Date(2026, 10, 18, 8);
      } else if (view === "Week agenda") {
        await user.click(
          screen.getByRole("button", { name: /November 17, 2026/ }),
        );
        target = container.querySelectorAll(".v2-calendar-week-col")[3];
        expected = new Date(2026, 10, 18, 11);
      } else {
        await user.click(
          screen.getByRole("button", { name: /November 17, 2026/ }),
        );
        target = screen
          .getByRole("button", { name: /November 18, 2026/ })
          .closest('[role="gridcell"]')!;
        expected = new Date(2026, 10, 18, 11);
      }
      const panel = screen.getByRole("complementary", {
        name: /November 17, 2026/,
      });
      const card = within(panel).getByRole("button", { name: /Plan week/ });
      expect(card).toHaveAttribute("draggable", "true");
      dropAt(target, dragBlock(card), 384);

      expect(mocks.move).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ _id: "t3" }),
        toISOStringLocal(expected),
      );
    },
  );

  it("surfaces a move failure without losing the task", async () => {
    mocks.move.mockRejectedValueOnce(new Error("Server said no"));
    const user = userEvent.setup();
    const { container } = renderWithProviders(<CalendarPage />, {
      initialEntries: ["/v2/calendar"],
    });
    await user.click(screen.getByRole("button", { name: "Week" }));

    const block = container.querySelector(".v2-timeline-block");
    const columns = container.querySelectorAll(".v2-timeline-day");
    dropAt(columns[1], dragBlock(block!), 384);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Server said no",
    );
    expect(screen.getByText("Plan week")).toBeInTheDocument();
  });
});

describe("V2 calendar task actions", () => {
  beforeEach(() => {
    resetTestSession();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 10, 15, 10, 0, 0));
    for (const fn of [
      mocks.start,
      mocks.finish,
      mocks.giveUp,
      mocks.restore,
      mocks.remove,
    ]) {
      fn.mockReset().mockResolvedValue({});
    }
  });

  const openDayPanel = async () => {
    const user = userEvent.setup();
    renderWithProviders(<CalendarPage />, { initialEntries: ["/v2/calendar"] });
    await user.click(screen.getByRole("button", { name: /November 10, 2026/ }));
    return user;
  };

  it("starts and gives up a pending task from the day panel", async () => {
    const user = await openDayPanel();

    await user.click(screen.getAllByRole("button", { name: "Start" })[0]);
    expect(mocks.start).toHaveBeenCalledWith("t1");

    await user.click(screen.getAllByRole("button", { name: "Give up" })[0]);
    expect(mocks.giveUp).toHaveBeenCalledWith("t1");
  });

  it("finishes an in-progress task", async () => {
    const original = mocks.tasks;
    (mocks as { tasks: unknown[] }).tasks = [
      { ...mocks.tasks[0], status: "in-progress" },
    ];
    const user = await openDayPanel();

    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(mocks.finish).toHaveBeenCalledWith("t1");

    (mocks as { tasks: unknown[] }).tasks = original;
  });

  it("reopens a completed task", async () => {
    const original = mocks.tasks;
    (mocks as { tasks: unknown[] }).tasks = [
      { ...mocks.tasks[0], status: "completed" },
    ];
    const user = await openDayPanel();

    await user.click(screen.getByRole("button", { name: "Reopen" }));
    expect(mocks.restore).toHaveBeenCalledWith("t1");

    (mocks as { tasks: unknown[] }).tasks = original;
  });

  it("deletes a task after confirmation", async () => {
    const user = await openDayPanel();

    await user.click(screen.getAllByRole("button", { name: "Delete task" })[0]);
    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Delete task" }),
    );

    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith("t1"));
  });
});
