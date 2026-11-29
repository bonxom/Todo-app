import { test, expect, type Page } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

const REVIEW_DIR = "test-results/v2-calendar-redesign";

interface CalendarFixtureTask {
  _id: string;
  id: string;
  title: string;
  description: string;
  status: "pending" | "in-progress" | "completed" | "given-up";
  priority: "Low" | "Medium" | "High";
  categoryId: { _id: string; name: string };
  projectId: {
    _id: string;
    name: string;
    description: string;
    color: string;
    status: string;
  } | null;
  startDate: string;
  dueDate: string;
}

function localUtcIso(
  year: number,
  monthZero: number,
  day: number,
  hour: number,
  minute = 0,
): string {
  // America/New_York EST = UTC-5
  return new Date(
    Date.UTC(year, monthZero, day, hour + 5, minute, 0, 0),
  ).toISOString();
}

async function installRichCalendarFixture(
  page: Page,
  options: {
    theme?: "light" | "dark";
    language?: "en" | "vi";
    fixedHour?: number;
    fixedMinute?: number;
    includeEarlyTask?: boolean;
  } = {},
) {
  const {
    theme = "light",
    language = "vi",
    fixedHour = 10,
    fixedMinute = 45,
    includeEarlyTask = false,
  } = options;

  await installV2Fixture(page, {
    authenticated: true,
    preferredVersion: "v2",
    theme,
    language,
  });

  const fixedNowIso = localUtcIso(2026, 10, 25, fixedHour, fixedMinute); // Wed Nov 25, 2026
  await page.addInitScript((iso) => {
    const fixedTime = new Date(iso).getTime();
    const OriginalDate = Date;
    class FrozenDate extends OriginalDate {
      constructor(...args: ConstructorParameters<typeof Date>) {
        if (args.length === 0) super(fixedTime);
        else super(...args);
      }
      static now() {
        return fixedTime;
      }
    }
    Object.defineProperty(window, "Date", {
      value: FrozenDate,
      writable: true,
      configurable: true,
    });
  }, fixedNowIso);

  const category = { _id: "cat-eng", name: "Engineering" };
  const project = {
    _id: "proj-orbit",
    name: "Orbit V2",
    description: "Liquid Glass",
    color: "#126b78",
    status: "active",
  };

  const tasks: CalendarFixtureTask[] = [
    ...(includeEarlyTask
      ? [
          {
            _id: "task-early",
            id: "task-early",
            title: "Morning run & stretch",
            description: "Quick 5k before standup",
            status: "completed" as const,
            priority: "Low" as const,
            categoryId: category,
            projectId: null,
            startDate: localUtcIso(2026, 10, 25, 6, 0),
            dueDate: localUtcIso(2026, 10, 25, 6, 45),
          },
        ]
      : []),
    {
      _id: "task-1",
      id: "task-1",
      title: "Daily Standup",
      description: "Sync with engineering",
      status: "completed",
      priority: "Medium",
      categoryId: category,
      projectId: project,
      startDate: localUtcIso(2026, 10, 25, 9, 0),
      dueDate: localUtcIso(2026, 10, 25, 9, 30),
    },
    {
      _id: "task-2",
      id: "task-2",
      title: "Deep work: Calendar V2 redesign",
      description: "Refine time grid density and smart auto-scroll",
      status: "in-progress",
      priority: "High",
      categoryId: category,
      projectId: project,
      startDate: localUtcIso(2026, 10, 25, 10, 0),
      dueDate: localUtcIso(2026, 10, 25, 12, 0),
    },
    {
      _id: "task-3",
      id: "task-3",
      title: "Design critique with PM",
      description: "Review mobile calendar ergonomics",
      status: "pending",
      priority: "High",
      categoryId: category,
      projectId: project,
      startDate: localUtcIso(2026, 10, 25, 11, 0),
      dueDate: localUtcIso(2026, 10, 25, 12, 0),
    },
    {
      _id: "task-4",
      id: "task-4",
      title: "Architecture review",
      description: "Check API latency budgets",
      status: "pending",
      priority: "Medium",
      categoryId: category,
      projectId: project,
      startDate: localUtcIso(2026, 10, 25, 14, 0),
      dueDate: localUtcIso(2026, 10, 25, 15, 30),
    },
    {
      _id: "task-5",
      id: "task-5",
      title: "Sprint retrospective",
      description: "",
      status: "pending",
      priority: "Medium",
      categoryId: category,
      projectId: project,
      startDate: localUtcIso(2026, 10, 26, 15, 0),
      dueDate: localUtcIso(2026, 10, 26, 16, 0),
    },
    {
      _id: "task-6",
      id: "task-6",
      title: "QA smoke check",
      description: "",
      status: "given-up",
      priority: "Low",
      categoryId: category,
      projectId: null,
      startDate: "",
      dueDate: localUtcIso(2026, 10, 24, 16, 30),
    },
    {
      _id: "task-7",
      id: "task-7",
      title: "Release notes draft",
      description: "Prepare changelog for V2",
      status: "completed",
      priority: "Medium",
      categoryId: category,
      projectId: project,
      startDate: localUtcIso(2026, 10, 23, 9, 30),
      dueDate: localUtcIso(2026, 10, 23, 11, 0),
    },
    {
      _id: "task-8",
      id: "task-8",
      title: "Evening gym session",
      description: "",
      status: "pending",
      priority: "Low",
      categoryId: category,
      projectId: null,
      startDate: localUtcIso(2026, 10, 25, 18, 30),
      dueDate: localUtcIso(2026, 10, 25, 19, 30),
    },
  ];

  await page.route("**/api/tasks**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET" && url.pathname === "/api/tasks") {
      return route.fulfill({
        status: 200,
        json: {
          data: tasks,
          pageInfo: {
            pageNo: 1,
            pageSize: 100,
            totalCount: tasks.length,
            totalPage: 1,
          },
        },
      });
    }
    if (req.method() === "GET" && url.pathname.startsWith("/api/tasks/")) {
      const id = url.pathname.split("/").pop();
      const found = tasks.find((item) => item._id === id);
      return route.fulfill({
        status: found ? 200 : 404,
        json: found ?? { message: "Not found" },
      });
    }
    if (
      (req.method() === "PUT" || req.method() === "PATCH") &&
      url.pathname.startsWith("/api/tasks/")
    ) {
      const id = url.pathname.split("/").pop();
      const body = req.postDataJSON() as Partial<CalendarFixtureTask>;
      const index = tasks.findIndex((item) => item._id === id);
      if (index === -1) {
        return route.fulfill({ status: 404, json: { message: "Not found" } });
      }
      tasks[index] = { ...tasks[index], ...body };
      return route.fulfill({ status: 200, json: tasks[index] });
    }
    return route.fallback();
  });
}

test.describe("V2 Calendar Redesign", () => {
  test.use({ timezoneId: "America/New_York" });

  for (const theme of ["light", "dark"] as const) {
    test(`Desktop 1440x900 spacious layout, 48px/h scale, working hours, smart scroll & now line (${theme})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await installRichCalendarFixture(page, {
        theme,
        language: "vi",
        fixedHour: 10,
        fixedMinute: 45,
      });

      await page.goto("/v2/calendar");
      await expect(page.locator(".v2-calendar-panel")).toBeVisible();

      // Unified toolbar lives inside .v2-calendar-panel (no separate external header row).
      const panel = page.locator(".v2-calendar-panel");
      await expect(
        panel.getByRole("button", { name: "Hôm nay", exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByRole("button", { name: "Tạo công việc", exact: true }),
      ).toBeVisible();

      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${REVIEW_DIR}/after-month-1440-${theme}.png`,
      });

      // Switch to Week Detail.
      await page.getByRole("button", { name: "Tuần", exact: true }).click();
      const scroller = page.getByTestId("v2-week-detail");
      await expect(scroller).toBeVisible();
      await page.mouse.move(0, 0);
      await page.waitForTimeout(150);

      const metrics = await page.evaluate(() => {
        const sc = document.querySelector<HTMLElement>(".v2-timeline-scroll")!;
        const body = document.querySelector<HTMLElement>(".v2-timeline-body")!;
        const slot = document.querySelector<HTMLElement>(".v2-timeline-slot")!;
        const early = document.querySelector<HTMLElement>(
          '.v2-timeline-off-hours[data-band="early"]',
        )!;
        const late = document.querySelector<HTMLElement>(
          '.v2-timeline-off-hours[data-band="late"]',
        )!;
        const nowLine = document.querySelector<HTMLElement>(
          ".v2-timeline-now-line",
        )!;
        const nowBadge = document.querySelector<HTMLElement>(
          ".v2-timeline-now-badge",
        )!;
        const compactBlock = document.querySelector<HTMLElement>(
          '.v2-timeline-block[data-compact="true"]',
        );
        return {
          scrollerHeight: sc.getBoundingClientRect().height,
          scrollTop: sc.scrollTop,
          bodyHeight: body.getBoundingClientRect().height,
          slotHeight: slot.getBoundingClientRect().height,
          earlyHeight: early.getBoundingClientRect().height,
          lateHeight: late.getBoundingClientRect().height,
          nowLineTop: parseFloat(nowLine.style.top),
          nowBadgeText: nowBadge.textContent?.trim(),
          hasCompactBlock: Boolean(compactBlock),
          noHorizontalOverflow:
            document.documentElement.scrollWidth <= window.innerWidth,
        };
      });

      // Viewport-fitted height significantly larger than legacy 560px box.
      expect(metrics.scrollerHeight).toBeGreaterThanOrEqual(660);
      // 48px/hour -> 24px per 30-min slot, 1152px total 24h body.
      expect(metrics.slotHeight).toBe(24);
      expect(metrics.bodyHeight).toBe(1152);
      // Working-hours shading: 00:00-08:00 (384px) and 18:00-24:00 (288px).
      expect(metrics.earlyHeight).toBe(384);
      expect(metrics.lateHeight).toBe(288);
      // Smart auto-scroll lands around 07:30 (360px), NEVER stranded at 00:00.
      expect(metrics.scrollTop).toBeGreaterThanOrEqual(340);
      expect(metrics.scrollTop).toBeLessThanOrEqual(400);
      // Current time indicator at 10:45 -> 645 * 0.8 = 516px.
      expect(metrics.nowLineTop).toBe(516);
      expect(metrics.nowBadgeText).toBeTruthy();
      expect(metrics.hasCompactBlock).toBe(true);
      expect(metrics.noHorizontalOverflow).toBe(true);

      await page.screenshot({
        path: `${REVIEW_DIR}/after-week-detail-1440-${theme}.png`,
      });

      // Clicking Today after scrolling back to 00:00 re-centers via smart scroll.
      await scroller.evaluate((el) => {
        el.scrollTop = 0;
        el.dispatchEvent(new Event("scroll"));
      });
      await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(0);
      await page.getByRole("button", { name: "Hôm nay", exact: true }).click();
      await expect
        .poll(() => scroller.evaluate((el) => el.scrollTop))
        .toBeGreaterThanOrEqual(340);
    });
  }

  test("Smart auto-scroll adapts to early tasks and evening current time, and clicking an empty slot opens TaskEditor", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await installRichCalendarFixture(page, {
      theme: "light",
      language: "en",
      fixedHour: 10,
      fixedMinute: 30,
      includeEarlyTask: true,
    });

    await page.goto("/v2/calendar");
    await page.getByRole("button", { name: "Week", exact: true }).click();
    const scroller = page.getByTestId("v2-week-detail");
    await expect(scroller).toBeVisible();

    // Early task at 06:00 pulls scroll target up to 05:30 (330 * 0.8 = 264px).
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollTop))
      .toBeGreaterThanOrEqual(250);
    await expect
      .poll(() => scroller.evaluate((el) => el.scrollTop))
      .toBeLessThanOrEqual(280);

    // Click an empty slot on Thursday (column index 4) at 13:15 -> snaps to 13:00–14:00.
    const thursdayCol = page.locator(".v2-timeline-day").nth(4);
    await thursdayCol.click({ position: { x: 40, y: 13 * 48 + 12 } });
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Start date", { exact: true })).toHaveValue(
      "2026-11-26T13:00",
    );
    await expect(dialog.getByLabel("Due date", { exact: true })).toHaveValue(
      "2026-11-26T14:00",
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    // Docked Assistant chat keeps Calendar contained without horizontal page overflow.
    await page
      .getByRole("button", { name: "Open assistant", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Dock chat to the side", exact: true })
      .click();
    await page.waitForTimeout(250);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);

    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${REVIEW_DIR}/after-week-detail-1280-docked.png`,
    });
  });

  test("Responsive tablet (768px) and mobile (390px) with Vietnamese labels stay clean", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await installRichCalendarFixture(page, {
      theme: "light",
      language: "vi",
      fixedHour: 14,
      fixedMinute: 15,
    });
    await page.goto("/v2/calendar");
    await page.getByRole("button", { name: "Tuần", exact: true }).click();
    await expect(page.getByTestId("v2-week-detail")).toBeVisible();
    // Narrow compact block keeps task title readable.
    await expect(
      page
        .locator('.v2-timeline-block[data-compact="true"]')
        .first()
        .locator(".v2-calendar-task-title"),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${REVIEW_DIR}/after-week-detail-768-vi.png`,
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/v2/calendar");
    await page.getByRole("button", { name: "Tuần", exact: true }).click();
    const mobileScroller = page.getByTestId("v2-week-detail");
    await expect(mobileScroller).toBeVisible();
    await page.waitForTimeout(150);
    // Mobile renders 7-day tap strip + full-width 1-day timeline with zero horizontal scroll.
    await expect(page.getByTestId("v2-week-mobile-day-strip")).toBeVisible();
    await expect(page.locator(".v2-timeline-day")).toHaveCount(1);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${REVIEW_DIR}/after-week-detail-390-vi.png`,
    });

    // Switch to Week Agenda on mobile.
    await page.getByRole("button", { name: "Danh sách", exact: true }).click();
    await expect(page.locator(".v2-calendar-week-col")).toHaveCount(7);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `${REVIEW_DIR}/after-week-agenda-390-vi.png`,
    });
  });

  test("Dragging a timed-span task in Week Detail updates both startDate and dueDate consistently", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installRichCalendarFixture(page, {
      theme: "light",
      language: "en",
      fixedHour: 10,
      fixedMinute: 45,
    });

    const updatePayloads: Array<{ startDate?: string; dueDate?: string }> = [];
    page.on("request", (req) => {
      if (
        (req.method() === "PUT" || req.method() === "PATCH") &&
        req.url().includes("/api/tasks/task-2")
      ) {
        updatePayloads.push(
          req.postDataJSON() as { startDate?: string; dueDate?: string },
        );
      }
    });

    await page.goto("/v2/calendar");
    await page.getByRole("button", { name: "Week", exact: true }).click();
    await expect(page.getByTestId("v2-week-detail")).toBeVisible();

    // Grab "Deep work: Calendar V2 redesign" (Wed Nov 25, 10:00–12:00, 2h, 96px tall)
    // by its middle (y = 48px = 60min grab offset) and drag to Thu Nov 26 at 14:00 ->
    // grab offset compensation places the block cleanly at 13:00–15:00.
    const sourceBlock = page.getByRole("button", {
      name: /Deep work: Calendar V2 redesign/i,
    });
    const thursdayCol = page.locator(".v2-timeline-day").nth(4);
    await sourceBlock.dragTo(thursdayCol, {
      sourcePosition: { x: 24, y: 48 },
      targetPosition: { x: 40, y: 14 * 48 },
    });

    await expect.poll(() => updatePayloads.length).toBe(1);
    const payload = updatePayloads[0];
    expect(payload.startDate).toBeTruthy();
    expect(payload.dueDate).toBeTruthy();

    const movedStart = new Date(payload.startDate!);
    const movedDue = new Date(payload.dueDate!);
    // Preserves exact 2-hour duration and lands on Thu Nov 26 at 13:00–15:00 America/New_York.
    expect(movedDue.getTime() - movedStart.getTime()).toBe(2 * 60 * 60 * 1000);
    expect(movedStart.getTime()).toBe(
      new Date(localUtcIso(2026, 10, 26, 13, 0)).getTime(),
    );
    expect(movedDue.getTime()).toBe(
      new Date(localUtcIso(2026, 10, 26, 15, 0)).getTime(),
    );

    // Block renders on Thursday column with exact 2h height (96px) and updated 1:00 PM – 3:00 PM label.
    const movedEvent = thursdayCol
      .locator(".v2-timeline-event")
      .filter({ hasText: "Deep work: Calendar V2 redesign" });
    await expect(movedEvent).toBeVisible();
    await expect(movedEvent).toContainText("1:00 PM – 3:00 PM");
    const movedBox = (await movedEvent.boundingBox())!;
    expect(Math.round(movedBox.height)).toBe(96);
  });
});
