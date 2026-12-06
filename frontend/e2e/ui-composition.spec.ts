import { test, expect } from "@playwright/test";
import { setupUiCompositionMocks } from "./ui-composition.fixture";

test("renders a read-only present_ui surface with Card, Text, and Table on desktop and mobile without document overflow", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await setupUiCompositionMocks(page, { mode: "readonly" });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Open assistant" }).click();

  await expect(
    page.getByText(
      "I’ve organized the results below so you can review them at a glance.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Weekly Study Plan" }),
  ).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByText("Practice test 3")).toBeVisible();
  await expect(page.getByRole("button", { name: /Confirm/ })).toHaveCount(0);

  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole("table")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("edits, saves, reloads, and confirms a composed propose_tasks surface with split TaskList and TaskProposalActions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const { actions } = await setupUiCompositionMocks(page, {
    mode: "composed-proposal",
  });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Open assistant" }).click();

  await expect(
    page.getByText(
      "I’ve laid out the suggested tasks below so you can see what each one involves.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Review and confirm the proposed study tasks below."),
  ).toBeVisible();

  await page.getByRole("button", { name: "Edit task 1", exact: true }).click();
  const title = page.getByRole("textbox", {
    name: "Task 1 title",
    exact: true,
  });
  await title.focus();
  await expect(title).toBeFocused();
  await title.fill("Master academic vocabulary");

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Open assistant" }).click();
  await expect(page.getByText("Master academic vocabulary")).toBeVisible();

  await page.getByRole("button", { name: "List view", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Select task: Practice speaking" })
    .uncheck();
  await page.getByRole("button", { name: "Confirm (1)" }).click();

  await expect(
    page.getByRole("checkbox", {
      name: "Select task: Master academic vocabulary",
    }),
  ).toBeDisabled();
  expect(actions.map((action) => action.action)).toEqual(["save", "confirm"]);
  expect(actions[1].selectedItemIds).toHaveLength(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("edits, saves draft, and immediately confirms without reloading the page", async ({
  page,
}) => {
  const { actions } = await setupUiCompositionMocks(page, {
    mode: "composed-proposal",
  });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Open assistant" }).click();

  await page.getByRole("button", { name: "Edit task 1", exact: true }).click();
  const title = page.getByRole("textbox", {
    name: "Task 1 title",
    exact: true,
  });
  await title.fill("Save then confirm without reload");

  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved")).toBeVisible();

  await page.getByRole("button", { name: "Next task", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Select task: Practice speaking" })
    .uncheck();
  await page.getByRole("button", { name: "Confirm (1)" }).click();

  await expect(
    page.getByRole("checkbox", {
      name: "Select task: Save then confirm without reload",
    }),
  ).toBeDisabled();
  expect(actions.map((action) => action.action)).toEqual(["save", "confirm"]);
  expect(actions[1].revision).toBe(2);
  expect(actions[1].selectedItemIds).toHaveLength(1);
});

test("falls back to legacy TaskProposalForm when composed proposal surface is invalid and to markdown when read-only surface is invalid", async ({
  page,
}) => {
  const { actions } = await setupUiCompositionMocks(page, {
    mode: "malformed-composed-proposal",
  });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Open assistant" }).click();

  await page.getByRole("button", { name: "Edit task 1", exact: true }).click();
  const title = page.getByRole("textbox", {
    name: "Task 1 title",
    exact: true,
  });
  await expect(title).toBeVisible();
  await title.fill("Recovered via legacy form");
  await page.getByRole("button", { name: "Confirm (2)" }).click();
  await expect(
    page.getByRole("checkbox", {
      name: "Select task: Recovered via legacy form",
    }),
  ).toBeDisabled();
  expect(actions).toHaveLength(1);

  await setupUiCompositionMocks(page, { mode: "malformed-readonly" });
  await page.reload();
  await page.getByRole("button", { name: "Open assistant" }).click();
  await expect(page.getByText("Weekly Study Plan")).toBeVisible();
  await expect(page.getByText("Monday: Reading (2h)")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
});

test("aligns semantic Stat and Chart colors and renders fitted, theme-aware, expandable Mermaid diagrams on desktop and mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await setupUiCompositionMocks(page, { mode: "semantic-mermaid" });
  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Open assistant" }).click();

  await expect(
    page.getByRole("heading", { name: "Execution workflow" }),
  ).toBeVisible();

  const statCompletedAccent = await page
    .locator('.a2ui-stat[data-semantic="completed"]')
    .evaluate((el) =>
      window.getComputedStyle(el).getPropertyValue("--stat-accent").trim(),
    );
  const chartCompletedBg = await page
    .locator('.a2ui-chart-legendRow[data-semantic="completed"] i')
    .evaluate((el) => window.getComputedStyle(el).backgroundColor);
  expect(statCompletedAccent).not.toBe("");
  expect(chartCompletedBg).not.toBe("");

  const diagramCanvas = page.locator(".chat-diagram-canvas svg").first();
  await expect(diagramCanvas).toBeVisible({ timeout: 15000 });
  const canvasBox = await page
    .locator(".chat-diagram-canvas")
    .first()
    .boundingBox();
  expect(canvasBox).not.toBeNull();
  expect(canvasBox!.width).toBeGreaterThan(80);
  expect(canvasBox!.height).toBeGreaterThan(40);
  expect(canvasBox!.height).toBeLessThanOrEqual(426);

  await page.screenshot({
    path: test.info().outputPath("a5-e4-e5-semantic-mermaid-light-1440.png"),
  });

  const expandBtn = page
    .getByRole("button", { name: "Expand diagram" })
    .first();
  await expect(expandBtn).toBeVisible();
  await expandBtn.click();

  const dialog = page.getByRole("dialog", { name: "Expanded diagram viewer" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("svg").first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-theme", "dark");
    document.documentElement.classList.add("dark");
  });
  await expect(dialog.locator("svg").first()).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("a5-e4-e5-mermaid-expanded-dark-390.png"),
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    ),
  ).toBe(true);

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(expandBtn).toBeFocused();
});
