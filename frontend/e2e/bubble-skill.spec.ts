import { test, expect } from "@playwright/test";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";
test("attach the editor to the existing assistant", async ({ page }) => {
  await agentWorkspaceFixture(page);
  await page.goto("/v2/agents/skills/new");
  await page.getByLabel("Skill name").fill("Tutor");
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await expect(page.locator(".v2-assistant")).toHaveAttribute(
    "data-mode",
    "docked",
  );
  await expect(
    page.getByTestId("v2-assistant-panel").getByText("Tutor"),
  ).toBeVisible();
});

const draft = {
  name: "JLPT tutor",
  description: "For Japanese practice",
  instructions: "Give 3 examples.",
};
for (const scenario of ["manual", "undo", "save"]) {
  const manual = scenario === "manual";
  const existing = scenario === "save";
  test(
    manual
      ? "preserve manual edits during a pending proposal"
      : existing
        ? "preserve version and disabled status on explicit save"
        : "apply, compare and undo without saving",
    async ({ page }) => {
      await agentWorkspaceFixture(page);
      let reply: (typeof draft & { revision: string }) | undefined;
      let writes = 0;
      const id = "727c065f-c633-42ee-86d0-4aeca9633f74";
      const original = {
        ...draft,
        id,
        version: 7,
        enabled: false,
        name: "Original",
        updatedAt: new Date().toISOString(),
      };
      if (existing)
        await page.route("**/api/ai/skills/" + id, async (route) => {
          const update = route.request().method() === "PUT";
          if (update)
            expect(route.request().postDataJSON()).toEqual({
              ...draft,
              expectedVersion: 7,
              enabled: false,
            });
          await route.fulfill({
            json: {
              data: update ? { ...original, ...draft, version: 8 } : original,
            },
          });
        });
      page.on("request", (r) => {
        if (r.url().includes("/api/ai/skills") && r.method() !== "GET")
          writes++;
      });
      await page.route("**/api/ai/conversations/*/turns", async (route) => {
        const payload = route.request().postDataJSON();
        expect(payload.pageContext.kind).toBe("skill");
        expect(payload.pageContext.name).toBe("Tutor");
        expect(payload.userInput).toBe("Improve this skill");
        reply = { ...draft, revision: payload.pageContext.revision };
        if (manual) await page.getByLabel("Skill name").fill("My own edit");
        await route.fulfill({
          json: {
            data: {
              turnId: "turn-1",
              status: "completed",
              conversationId: "conv-e2e-1",
              requestId: payload.requestId,
              lastEventSeq: 2,
              result: { response: "Ready", skillDraft: reply },
            },
          },
        });
      });
      await page.route("**/api/ai/conversations/conv-e2e-1", async (route) => {
        if (!reply) return route.fallback();
        await route.fulfill({
          json: {
            success: true,
            data: {
              conversationId: "conv-e2e-1",
              mode: "auto",
              pending: [],
              activities: [],
              messages: [
                {
                  id: "turn-1:bot",
                  sender: "bot",
                  text: "Ready",
                  timestamp: new Date().toISOString(),
                  skillDraft: reply,
                },
              ],
            },
          },
        });
      });
      await page.goto("/v2/agents/skills/" + (existing ? id : "new"));
      const name = page.getByLabel("Skill name");
      await name.fill("Tutor");
      await page.getByRole("button", { name: "Draft with AI" }).click();
      const composer = page
        .getByTestId("v2-assistant-panel")
        .getByRole("textbox", { name: "Message", exact: true });
      await composer.fill("Improve this skill");
      await composer.press("Enter");
      if (manual) {
        await expect(
          page.getByText("The draft changed. Review the suggestion in chat."),
        ).toBeVisible();
        await expect(name).toHaveValue("My own edit");
      } else {
        await expect(name).toHaveValue(draft.name);
        await expect(page.getByLabel("Instructions")).toHaveValue(
          draft.instructions,
        );
        await page.getByText("Review changes").click();
        await expect(page.locator("del").first()).toHaveText("Tutor");
        if (existing) {
          expect(writes).toBe(0);
          await page.getByRole("button", { name: "Save skill" }).click();
          await expect(page.getByText("v8", { exact: true })).toBeVisible();
          expect(writes).toBe(1);
          return;
        }
        await page.getByText("Undo AI changes").click();
        await expect(name).toHaveValue("Tutor");
      }
      expect(writes).toBe(0);
      await page.getByRole("button", { name: "Remove skill context" }).click();
      await expect(
        page.getByRole("button", { name: "Remove skill context" }),
      ).toHaveCount(0);
    },
  );
}

test("open a proposal from chat as an unsaved skill on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await agentWorkspaceFixture(page, {
    initialMessages: [
      {
        id: "draft",
        sender: "bot",
        text: "Ready",
        skillDraft: draft,
        timestamp: new Date().toISOString(),
      },
    ],
  });
  await page.goto("/v2/agents?conversation=conv-e2e-1");
  await page.getByText("Open as new skill").first().click({ timeout: 8000 });
  await expect(page.getByLabel("Skill name")).toHaveValue(draft.name);
  await page.getByRole("button", { name: "Draft with AI" }).click();
  const panel = page.getByTestId("v2-assistant-panel");
  await panel.getByText(draft.name, { exact: true }).first().click();
  await expect(panel).toBeHidden();
  await expect(page.getByLabel("Instructions")).toHaveValue(draft.instructions);
});
