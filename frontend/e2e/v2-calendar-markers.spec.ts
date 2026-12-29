import { test, expect } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

test.use({
  timezoneId: "Asia/Ho_Chi_Minh",
  viewport: { width: 390, height: 844 },
});

test("Month marks only open tasks on their local due day and keeps completed details", async ({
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
  expect(await marker("16")).toBe(false);
  expect(await marker("17")).toBe(false);
  await cell("16").click();
  await expect(page.locator(".v2-calendar-day-panel")).toContainText(
    "Completed",
  );
});
