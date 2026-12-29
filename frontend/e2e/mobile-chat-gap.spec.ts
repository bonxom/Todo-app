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
    expect(
      await page.evaluate(
        () => document.documentElement.scrollHeight - innerHeight,
      ),
    ).toBe(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
});
