import { test, expect } from "@playwright/test";
import { installV2Fixture } from "./frontend-v2.fixture";

for (const width of [320, 390, 768, 1023, 1024, 1440]) {
  for (const theme of ["light", "dark"] as const) {
    test(`V2 navigation and Profile sign out at ${width}px (${theme})`, async ({
      page,
    }) => {
      const vi = theme === "dark";
      await page.setViewportSize({ width, height: 900 });
      await installV2Fixture(page, {
        preferredVersion: "v2",
        theme,
        language: vi ? "vi" : "en",
      });
      await page.goto("/v2/dashboard");
      const topbar = page.locator(".v2-topbar");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await expect(
        page.getByRole("button", {
          name: /Open navigation menu|Mở danh mục điều hướng/,
        }),
      ).toHaveCount(0);
      await expect(page.locator(".v2-dialog-backdrop")).toHaveCount(0);
      const title = topbar.locator("p").first();
      const date = topbar.locator("p").nth(1);
      expect(
        Math.abs(
          (await title.boundingBox())!.x - (await date.boundingBox())!.x,
        ),
      ).toBeLessThan(1);
      await expect(title).toHaveCSS("text-align", "left");
      await expect(date).toHaveCSS("text-align", "left");
      const assistant = topbar.getByTestId("v2-assistant-trigger");
      await expect(assistant).toBeVisible();
      await assistant.click();
      await expect(page.getByTestId("v2-assistant-panel")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("v2-assistant-panel")).toBeHidden();
      await topbar.locator(".v2-notification-trigger").click();
      await expect(
        page.getByRole("dialog", {
          name: vi ? "Thông báo" : "Notifications",
          exact: true,
        }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await page.screenshot({
        path: `test-results/v2-mobile-navigation/dashboard-${width}-${theme}.png`,
      });

      const bottomNav = page.getByTestId("v2-mobile-bottom-nav");
      if (width < 1024) {
        await expect(bottomNav.locator("a")).toHaveCount(5);
        for (const route of ["calendar", "statistics", "agents", "settings"]) {
          await bottomNav.locator(`a[href="/v2/${route}"]`).click();
          await expect(page).toHaveURL(new RegExp(`/v2/${route}$`));
          await expect(
            bottomNav.locator(`a[href="/v2/${route}"]`),
          ).toHaveAttribute("aria-current", "page");
        }
        await expect(page.locator(".v2-sidebar-desktop")).toBeHidden();
      } else {
        await expect(bottomNav).toHaveCount(0);
        await expect(page.locator(".v2-sidebar-desktop")).toBeVisible();
        await expect(
          topbar.getByRole("button", { name: vi ? "Về V1" : "Back to V1" }),
        ).toBeVisible();
        await page.getByTestId("v2-sidebar-profile-link").click();
      }
      const content = page.getByTestId("v2-settings-page");
      const signOutLabel = vi ? "Đăng xuất" : "Sign out";
      const trigger = content.getByRole("button", {
        name: signOutLabel,
        exact: true,
      });
      await trigger.scrollIntoViewIfNeeded();
      const box = (await trigger.boundingBox())!;
      const parent = (await trigger.locator("..").boundingBox())!;
      expect(Math.abs(box.width - parent.width)).toBeLessThan(1);
      expect(box.height).toBeGreaterThanOrEqual(44);
      const color = await trigger.evaluate((el) =>
        getComputedStyle(el)
          .backgroundColor.match(/[\d.]+/g)!
          .slice(0, 3)
          .map(Number),
      );
      expect(color[0]).toBeGreaterThan(color[1]);
      expect(color[0]).toBeGreaterThan(color[2]);
      await page.screenshot({
        path: `test-results/v2-mobile-navigation/profile-${width}-${theme}.png`,
      });
      await trigger.click();
      const confirmation = page.getByRole("dialog", {
        name: signOutLabel,
        exact: true,
      });
      await expect(confirmation).toContainText(
        vi
          ? "Bạn có chắc chắn muốn đăng xuất?"
          : "Are you sure you want to sign out?",
      );
      await page.screenshot({
        path: `test-results/v2-mobile-navigation/sign-out-${width}-${theme}.png`,
      });
      await confirmation
        .getByRole("button", { name: vi ? "Hủy" : "Cancel", exact: true })
        .click();
      await expect(trigger).toBeFocused();
      expect(
        await page.evaluate(() => localStorage.getItem("token")),
      ).toBeTruthy();
      await trigger.click();
      await page.keyboard.press("Escape");
      await expect(confirmation).toHaveCount(0);

      await page.getByTestId("settings-tab-appearance").click();
      await content
        .getByRole("button", { name: "English", exact: true })
        .click();
      await content.getByRole("button", { name: "Dark", exact: true }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
      await content
        .getByRole("button", { name: "Tiếng Việt", exact: true })
        .click();
      await expect(
        content.getByRole("button", { name: "English", exact: true }),
      ).toHaveAttribute("aria-pressed", "false");
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: `test-results/v2-mobile-navigation/appearance-${width}-${theme}.png`,
      });
      await content.getByRole("button", { name: /V1/ }).click();
      await expect(page).toHaveURL(/\/settings\?section=appearance$/);
      await expect(page.getByTestId("v1-settings-page")).toBeVisible();
      await page
        .getByTestId("v1-settings-page")
        .getByRole("button", { name: /V2/ })
        .click();
      await expect(page).toHaveURL(/\/v2\/settings\?section=appearance$/);
      await page.getByTestId("settings-tab-profile").click();
      await content
        .getByRole("button", { name: "Đăng xuất", exact: true })
        .click();
      const request = page.waitForRequest(
        (req) =>
          req.url().endsWith("/api/auth/logout") && req.method() === "POST",
      );
      await page
        .getByRole("dialog", { name: "Đăng xuất", exact: true })
        .getByRole("button", { name: "Đăng xuất", exact: true })
        .click();
      await request;
      await expect(page).toHaveURL(/\/$/);
      expect(
        await page.evaluate(() => localStorage.getItem("token")),
      ).toBeNull();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
  }
}

test("sign out remains available if Profile fails to load and navigation follows breakpoint changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1023, height: 900 });
  await installV2Fixture(page, { preferredVersion: "v2" });
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({ status: 500, json: { message: "Unavailable" } }),
  );
  await page.goto("/v2/settings");
  await expect(page.getByTestId("v2-mobile-bottom-nav")).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(page.getByTestId("v2-mobile-bottom-nav")).toHaveCount(0);
  await expect(page.locator(".v2-sidebar-desktop")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("v2-mobile-bottom-nav")).toBeVisible();
  await expect(page.locator(".v2-sidebar-desktop")).toBeHidden();
  const content = page.getByTestId("v2-settings-page");
  await expect(
    content.getByText("Could not load your profile. Retry to continue."),
  ).toBeVisible();
  await content.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Sign out" })).toBeVisible();
  await page
    .locator(".v2-dialog-backdrop")
    .click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole("dialog", { name: "Sign out" })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("token"))).toBeTruthy();
});
