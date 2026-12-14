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
      !pathname.startsWith("/api/ai/conversations/" + conversationId) &&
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
  await page.goto("/v2/agents/skills/new");
  await page.getByLabel("Skill name").fill("Tutor");
  await page.getByRole("button", { name: "Draft with AI" }).click();
  const composer = page
    .getByTestId("v2-assistant-panel")
    .getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Improve this skill");
  await composer.press("Enter");
  await expect(page.getByLabel("Skill name")).toHaveValue("JLPT tutor", {
    timeout: 12000,
  });
  await page.getByRole("button", { name: "Save skill" }).click();
  await expect(page).toHaveURL(/skills\/[a-f0-9-]{36}$/);
  await page.reload();
  await expect(page.getByLabel("Instructions")).toHaveValue(
    "Draft marker 漢字",
  );
});
