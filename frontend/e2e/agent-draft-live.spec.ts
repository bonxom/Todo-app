import { test, expect } from "@playwright/test";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";
test("draft, stream, publish and reopen against the test API", async ({
  page,
}) => {
  const url = process.env.DRAFT_TEST_URL;
  test.skip(!url, "Run the isolated backend browser harness");
  const conversationId = process.env.DRAFT_TEST_CONVERSATION!;
  await agentWorkspaceFixture(page, { conversationId });
  await page.route("**/api/ai/**", async (route) => {
    const req = route.request();
    const { pathname, search } = new URL(req.url());
    if (
      !/^\/api\/ai\/conversations\/[a-f0-9-]{36}/.test(pathname) &&
      !pathname.startsWith("/api/ai/tasks/") &&
      !pathname.startsWith("/api/ai/drafts") &&
      !pathname.startsWith("/api/ai/skills")
    )
      return route.fallback();
    const response = await route.fetch({
      url: url + pathname + search,
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + process.env.DRAFT_TEST_TOKEN,
      },
    });
    await route.fulfill({ response });
  });
  const taskId = process.env.TASK_TEST_ID!;
  await page.route("**/api/tasks/" + taskId, (r) =>
    r.fulfill({
      json: {
        _id: taskId,
        title: "Orbit report",
        status: "pending",
        priority: "Medium",
      },
    }),
  );
  await page.goto("/v2/dashboard?taskId=" + taskId);
  for (let i = 0; i < 2; i++) {
    const request = page.waitForResponse(
      "**/api/ai/tasks/" + taskId + "/conversation",
    );
    await page
      .getByRole("button", { name: "Ask Orbit about this task" })
      .click();
    expect((await request).status()).toBe(200);
    const panel = page.getByTestId("v2-assistant-panel");
    await expect(
      panel.getByText("What is left on the Orbit report?", { exact: true }),
    ).toBeVisible({ timeout: 12000 });
    await expect(
      panel.getByText("Ask about a task", { exact: true }),
    ).toHaveCount(0);
    await panel.getByRole("button", { name: "Close assistant" }).click();
  }
  await page.goto("/v2/agents/skills/new");
  await page.getByLabel("Skill name").fill("Tutor");
  await page.getByRole("button", { name: "Draft with AI" }).click();
  const greeting = page.getByText("What would you like to improve?", {
    exact: true,
  });
  await expect(greeting).toBeVisible({ timeout: 12000 });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(greeting).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Draft with AI" }),
  ).toBeEnabled();
  const composer = page
    .getByTestId("v2-assistant-panel")
    .getByRole("textbox", { name: "Message", exact: true });
  await composer.fill(
    "Read my schedule for December 14–20, 2026 and turn my weekly review into a skill.",
  );
  await composer.press("Enter");
  await expect(page.getByLabel("Skill name")).toHaveValue(
    "Weekly schedule review",
    {
      timeout: 12000,
    },
  );
  await page.getByRole("button", { name: "Save skill" }).click();
  await expect(page).toHaveURL(/skills\/[a-f0-9-]{36}$/);
  await page.reload();
  await expect(page.getByLabel("Instructions")).toHaveValue(
    "Draft marker 漢字",
  );
  await page.goto("/v2/agents/skills/new");
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(
    page.getByText("What should this skill help you do?", { exact: true }),
  ).toBeVisible({ timeout: 12000 });
  await expect(page.getByLabel("Skill name")).toHaveValue("");
  await expect(
    page.getByText("Draft a skill with AI", { exact: true }),
  ).toHaveCount(0);
});
