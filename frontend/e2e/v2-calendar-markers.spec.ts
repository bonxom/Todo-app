import { test, expect } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

test.use({
  timezoneId: "Asia/Ho_Chi_Minh",
  viewport: { width: 390, height: 844 },
});

test("Month marks tasks of every status on their local due day and keeps completed details", async ({
  page,
}) => {
  await installV2Fixture(page, { preferredVersion: "v2" });
  await page.clock.setFixedTime(new Date("2026-12-29T03:00:00Z"));
  const tasks = [
    ["completed", "2026-12-16T11:00:00Z"],
    ["given-up", "2026-12-17T05:45:00Z"],
    ["in-progress", "2026-12-28T11:00:00Z"],
    ["pending", "2026-12-31T17:00:00Z"],
  ].map(([status, dueDate]) => ({
    _id: status,
    title: status,
    status,
    dueDate,
    priority: "Medium",
  }));
  await page.route("**/api/tasks?**", (route) =>
    route.fulfill({
      json: {
        data: tasks,
        pageInfo: {
          pageNo: 1,
          pageSize: 100,
          totalCount: tasks.length,
          totalPage: 1,
        },
      },
    }),
  );
  await page.goto("/v2/calendar");
  await expect(page.getByRole("grid")).toBeVisible({ timeout: 20000 });
  const cell = (day: string) =>
    page.getByRole("gridcell", {
      name: day === "1" ? "January 1," : "December " + day + ",",
    });
  const marker = (day: string) =>
    cell(day).evaluate((el) => {
      const style = getComputedStyle(el, "::after");
      return (
        style.content !== "none" &&
        style.display !== "none" &&
        parseFloat(style.width) > 0
      );
    });
  for (const day of ["16", "17", "28"]) {
    await expect(cell(day).locator(".v2-calendar-day")).toHaveAttribute(
      "aria-label",
      /· 1 /,
    );
  }
  expect(await marker("28")).toBe(true);
  expect(await marker("31")).toBe(false);
  expect(await marker("1")).toBe(true);
  expect(await marker("16")).toBe(true);
  expect(await marker("17")).toBe(true);
  await cell("16").click();
  await expect(page.locator(".v2-calendar-day-panel")).toContainText(
    "Completed",
  );
});

test("Month includes late December tasks beyond the first 100 results", async ({
  page,
}) => {
  await installV2Fixture(page, { preferredVersion: "v2" });
  await page.clock.setFixedTime(new Date("2026-12-29T03:00:00Z"));
  const tasks = Array.from({ length: 101 }, (_, i) => ({
    _id: String(i),
    title: "Task " + i,
    priority: "Medium",
    status: i < 100 ? "completed" : "in-progress",
    dueDate: i < 100 ? "2026-12-19T11:00:00Z" : "2026-12-28T11:00:00Z",
  }));
  await page.route("**/api/tasks?**", (route) => {
    const pageNo = Number(
      new URL(route.request().url()).searchParams.get("pageNo") || 1,
    );
    return route.fulfill({
      json: {
        data: tasks.slice((pageNo - 1) * 100, pageNo * 100),
        pageInfo: { pageNo, pageSize: 100, totalCount: 101, totalPage: 2 },
      },
    });
  });
  await page.goto("/v2/calendar");
  await expect(page.getByRole("grid")).toBeVisible({ timeout: 20000 });
  const day = page.getByRole("gridcell", { name: "December 28," });
  await expect(day).toHaveAttribute("data-has-tasks", "true");
  await day.click();
  await expect(page.locator(".v2-calendar-day-panel")).toContainText(
    "Task 100",
  );
});
