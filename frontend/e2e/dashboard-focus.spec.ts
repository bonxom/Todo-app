import { expect, test } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";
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
