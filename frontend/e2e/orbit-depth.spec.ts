import { expect, test, type Locator } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

const background = (locator: Locator) =>
  locator.evaluate((element) => getComputedStyle(element).backgroundImage);

for (const theme of ["light", "dark"] as const) {
  test(`V2 keeps the Dashboard canvas and action material in ${theme}`, async ({
    page,
  }) => {
    await installV2Fixture(page, { preferredVersion: "v2", theme });
    await page.goto("/v2/dashboard");
    const canvas = page.getByTestId("v2-layout");
    await expect(page.locator(".v2-create-task")).toBeVisible();
    const reference = await background(canvas);
    const action = await background(page.locator(".v2-create-task"));
    expect(action).toContain("linear-gradient");
    for (const [path, selector] of [
      ["calendar", ".v2-calendar-new-btn"],
      ["statistics", '.v2-statistics-preset-btn[aria-pressed="true"]'],
      ["agents/skills", ".v2-skills-header .v2-btn-primary"],
      ["agents/skills/new", ".v2-skills-header .v2-btn-primary"],
      ["unknown", "main .v2-btn-primary"],
    ]) {
      await page.goto(`/v2/${path}`);
      const primary = page.locator(selector).first();
      await expect(primary).toBeVisible();
      expect.soft(await background(canvas), path).toBe(reference);
      expect.soft(await background(primary), path).toBe(action);
      expect
        .soft((await primary.boundingBox())!.height, path)
        .toBeGreaterThanOrEqual(44);
    }
    await expect(page.locator(".v2-topbar")).toContainText("Page not found");
  });
}

test("phone navigation exposes all settings, inbox controls and skill tabs", async ({
  page,
}) => {
  await installV2Fixture(page, {
    preferredVersion: "v2",
    theme: "dark",
    language: "vi",
  });
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/v2/settings");
  const sections = page.locator('main [data-testid^="settings-tab-"]');
  await expect(sections).toHaveCount(6);
  for (const section of await sections.all())
    await expect.soft(section).toBeInViewport({ ratio: 1 });
  await sections.nth(1).click();
  await expect(sections.nth(1)).toHaveAttribute("aria-current", "true");
  for (const [path, selector] of [
    ["notifications", ".notification-filters button"],
    ["agents", ".v2-agent-tab"],
  ]) {
    await page.goto(`/v2/${path}`);
    const tabs = page.locator(selector);
    await expect(tabs).toHaveCount(2);
    for (const tab of await tabs.all())
      expect.soft((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await tabs.last().press("Enter");
    if (path === "notifications")
      await expect(tabs.last()).toHaveAttribute("aria-pressed", "true");
    else await expect(page).toHaveURL(/\/agents\/skills$/);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  }
});

test("the calendar period fits a narrow Vietnamese phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 });
  await installV2Fixture(page, { preferredVersion: "v2", language: "vi" });
  await page.goto("/v2/calendar");
  const period = page.locator(".v2-calendar-toolbar h2");
  await expect(period).toBeVisible();
  expect(await period.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
});

test("a week across New Year shows each year only once", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 30, 12));
  await installV2Fixture(page);
  await page.goto("/calendar");
  const title = page
    .locator(".calendar-board")
    .getByRole("heading", { level: 2 })
    .filter({ hasText: /2026/ });
  await expect(title).toBeVisible();
  expect((await title.innerText()).match(/202[67]/g)).toEqual(["2026", "2027"]);
});

test("classic workspace has a softly lit canvas", async ({ page }) => {
  await installV2Fixture(page);
  await page.goto("/dashboard");
  expect(await background(page.locator(".ui-main-shell"))).toContain(
    "radial-gradient",
  );
});

test("visitor forms and error recovery share the canvas, legal navigation sits beside long text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [path, selector] of [
    ["login", ".auth-page-shell"],
    ["register", ".auth-page-shell"],
    ["v1", ".landing-page"],
    ["404", "main"],
  ]) {
    await page.goto(`/${path}`);
    await expect(page.locator(selector)).toBeVisible();
    expect
      .soft(await background(page.locator(selector)), path)
      .toContain("radial-gradient");
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/v1");
  const menu = page.locator("#landing-menu-toggle");
  await expect(menu).toBeInViewport({ ratio: 1 });
  await menu.click();
  await page.locator('#landing-navigation a[href="/register"]').click();
  await expect(page).toHaveURL(/\/register$/);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/privacy");
  const toc = page.locator("main nav");
  const article = page.locator("article");
  await expect(toc).toBeVisible();
  expect((await toc.boundingBox())!.x).toBeLessThan(
    (await article.boundingBox())!.x,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  expect((await toc.boundingBox())!.y).toBeLessThan(
    (await article.boundingBox())!.y,
  );
});

test("standalone demo keeps its dark accent when changing views", async ({
  page,
}) => {
  await page.goto("/ui-demo");
  await expect(
    page.getByRole("region", { name: "Daily progress" }),
  ).toBeVisible();
  expect(await background(page.locator(".od-app"))).toContain(
    "radial-gradient",
  );
  for (const view of ["Projects", "Calendar", "Today"]) {
    const tab = page
      .locator(".od-sidebar nav")
      .getByRole("button", { name: view });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-current", "page");
    expect(await background(page.locator("main .od-primary"))).toContain(
      "linear-gradient",
    );
  }
});
