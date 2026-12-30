import { test, expect } from "@playwright/test";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";
test.use({
  viewport: { width: 390, height: 660 },
  hasTouch: true,
  isMobile: true,
});
test("Mobile chat stays within the visible viewport with browser bars expanded", async ({
  page,
}) => {
  await agentWorkspaceFixture(page, {
    initialMessages: [
      {
        id: "long",
        sender: "bot",
        timestamp: "2026-11-18T12:00:00Z",
        text: "A long conversation. ".repeat(250),
      },
    ],
  });
  await page.goto("/v2/agents?conversation=conv-e2e-1");
  const composer = page.locator(".v2-agent-center .agent-workspace-composer");
  await expect(composer).toBeVisible({ timeout: 20000 });
  const nav = page.getByTestId("v2-mobile-bottom-nav");
  await expect(nav).toBeVisible();
  await expect(page.locator(".v2-topbar")).toBeHidden();
  await expect(page.locator(".v2-agents > header h2")).toBeVisible();
  const bottomGap = () =>
    composer.evaluate((el) => innerHeight - el.getBoundingClientRect().bottom);
  // Emulate the shared 100vh root being taller than the visible mobile viewport.
  await page.addStyleTag({
    content: "#root { min-height: calc(100dvh + 110px); }",
  });
  const client = await page.context().newCDPSession(page);
  for (const direction of [-1, 1]) {
    for (let step = 0; step <= 10; step++) {
      await client.send("Input.dispatchTouchEvent", {
        type: step === 0 ? "touchStart" : "touchMove",
        touchPoints: [{ x: 190, y: 310 + direction * (step - 5) * 25 }],
      });
    }
    await client.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    if (direction < 0) {
      await expect(nav).toBeHidden();
      await expect.poll(bottomGap).toBeLessThan(20);
    } else {
      await expect(nav).toBeVisible();
      await expect.poll(bottomGap).toBeGreaterThan(70);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      ),
    ).toBe(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
  const input = page.locator(".v2-agent-center textarea");
  await input.fill("Keep my draft");
  await expect(nav).toBeHidden();
  await page.setViewportSize({ width: 390, height: 400 });
  await expect.poll(bottomGap).toBeLessThan(20);
  await page.setViewportSize({ width: 390, height: 660 });
  await input.blur();
  await expect(nav).toBeVisible();
  await expect(input).toHaveValue("Keep my draft");
  await input.fill("");
  await input.blur();
  await page.getByRole("button", { name: "Show chats" }).click();
  await page
    .locator("#v2-agents-history")
    .getByRole("link", { name: "Skills" })
    .click();
  await expect(page).toHaveURL(/agents\/skills/);
  await expect(page.locator(".v2-topbar")).toBeVisible();
});
