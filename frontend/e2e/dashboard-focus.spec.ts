import { expect, test } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

test("focus filters show the first result without scrolling", async ({
  page,
}) => {
  await installV2Fixture(page, { preferredVersion: "v2", theme: "dark" });
  await page.setViewportSize({ width: 1440, height: 825 });
  await page.goto("/v2/dashboard");
  const first = page.locator(".v2-task-row").first();
  await expect(first).toBeVisible();
  await expect(first).toBeInViewport({ ratio: 1, timeout: 1500 });
  const focus = page.getByTestId("v2-dashboard-focus");
  await focus.getByRole("button", { name: /Filter in progress/ }).click();
  await expect(first).toContainText("Task Item 4");
  await expect(first).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(focus.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "20",
  );
  await focus.getByRole("button", { name: /Show all tasks/ }).click();
  await expect(first).toContainText("Task Item 1");
  await page.screenshot({ path: test.info().outputPath("desktop.png") });
});

test("Vietnamese focus actions fit without swiping", async ({ page }) => {
  await installV2Fixture(page, { preferredVersion: "v2", language: "vi" });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/v2/dashboard");
  const focus = page.getByTestId("v2-dashboard-focus");
  await expect(
    focus.getByRole("button", { name: /Lọc việc chờ làm/ }),
  ).toBeVisible();
  for (const button of await focus.getByRole("button").all()) {
    await expect(button).toBeInViewport({ ratio: 1, timeout: 1500 });
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.screenshot({ path: test.info().outputPath("mobile.png") });
  await focus.getByRole("button", { name: /Lọc việc chờ làm/ }).click();
  const first = page.locator(".v2-task-row").first();
  await expect(first).toContainText("Task Item 7");
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".v2-workspace-panel")).toBeFocused();
});

test("dashboard focus covers both pages and refreshes after a deadline", async ({
  page,
}) => {
  await installV2Fixture(page, { preferredVersion: "v2", language: "en" });
  let overdue = 1;
  await page.route("**/api/stats/**", (route) =>
    route.fulfill({
      json: {
        totalTasks: 15,
        completedTasks: 3,
        inProgressTasks: 3,
        pendingTasks: 9,
        givenUpTasks: 0,
        dailyStats: [],
        overdueCount: overdue,
        highPriorityCount: 6,
      },
    }),
  );
  await page.clock.install();
  await page.goto("/v2/dashboard");
  const focus = page.getByText("1 overdue · 6 high priority active");
  await expect(focus).toBeVisible();
  await page.getByRole("button", { name: /^Next/i }).click();
  await expect(page.getByText("Task Item 11", { exact: true })).toBeVisible();
  await expect(focus).toBeVisible();
  overdue = 2;
  await page.clock.fastForward(61000);
  await expect(
    page.getByText("2 overdue · 6 high priority active"),
  ).toBeVisible();
});
