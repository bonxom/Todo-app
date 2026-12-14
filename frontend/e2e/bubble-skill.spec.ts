import { test, expect } from "@playwright/test";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";
test("attach the editor to the existing assistant", async ({ page }) => {
  await agentWorkspaceFixture(page);
  await page.goto("/v2/agents/skills/new");
  await page.getByLabel("Skill name").fill("Tutor");
  await page.getByTestId("v2-assistant-trigger").click();
  const panel = page.getByTestId("v2-assistant-panel");
  await expect(panel.getByText("Tutor")).toBeVisible();
  await panel.getByRole("button", { name: "Remove skill context" }).click();
  await page.getByLabel("Skill name").fill("New tutor");
  await expect(
    panel.getByRole("button", { name: /Attach skill/i }),
  ).toBeVisible();
  await panel.getByRole("button", { name: /Attach skill/i }).click();
  await expect(panel.getByText("New tutor")).toBeVisible();
});

test("cancel switching to Draft with AI without losing unsent chat text", async ({
  page,
}) => {
  await agentWorkspaceFixture(page);
  await page.goto("/v2/agents/skills/new");
  await page.getByTestId("v2-assistant-trigger").click();
  const composer = page
    .getByTestId("v2-assistant-panel")
    .getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("Keep this message");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Draft with AI" }).click();
  await page
    .getByTestId("discard-dialog")
    .getByRole("button", { name: "Keep editing" })
    .click({ timeout: 4000 });
  await expect(composer).toHaveValue("Keep this message");
  await expect(
    page.getByRole("button", { name: "Draft with AI" }),
  ).toBeEnabled();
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
      let reply:
        | (typeof draft & {
            revision: string;
            draftId: string;
            draftRevision: number;
            enabled: boolean;
          })
        | undefined;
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
      const draftId = "12345678-1234-4234-9234-123456789abc";
      if (existing)
        await page.route("**/api/ai/skills/" + id, (route) =>
          route.fulfill({
            json: {
              data: writes ? { ...original, ...draft, version: 8 } : original,
            },
          }),
        );
      await page.route("**/api/ai/drafts", async (route) => {
        const body = route.request().postDataJSON();
        expect(body.form).toMatchObject({ name: "Tutor", enabled: !existing });
        if (existing)
          expect(body).toMatchObject({ targetSkillId: id, baseVersion: 7 });
        await route.fulfill({ json: { data: { draftId, draftRevision: 1 } } });
      });
      await page.route(
        "**/api/ai/drafts/" + draftId + "/save",
        async (route) => {
          expect(route.request().postDataJSON()).toEqual({
            requestId: expect.any(String),
            expectedHeadRevision: 2,
          });
          writes++;
          await route.fulfill({ json: { data: { skillId: id, version: 8 } } });
        },
      );
      page.on("request", (r) => {
        if (r.url().includes("/api/ai/skills") && r.method() !== "GET")
          writes++;
      });
      await page.route("**/api/ai/conversations/*/turns", async (route) => {
        const payload = route.request().postDataJSON();
        expect(payload.pageContext.kind).toBe("skill");
        expect(payload.pageContext).toEqual({
          kind: "skill",
          draftId,
          draftRevision: 1,
          revision: expect.any(String),
        });
        expect(payload.userInput).toBe("Improve this skill");
        reply = {
          ...draft,
          draftId,
          draftRevision: 2,
          enabled: !existing,
          revision: payload.pageContext.revision,
        };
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
      await page.getByTestId("v2-assistant-trigger").click();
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
  await page.getByTestId("v2-assistant-trigger").click();
  const panel = page.getByTestId("v2-assistant-panel");
  await panel.getByText(draft.name, { exact: true }).first().click();
  await expect(panel).toBeHidden();
  await expect(page.getByLabel("Instructions")).toHaveValue(draft.instructions);
});

for (const delayed of [false, true])
  test(
    delayed
      ? "compare a delayed proposal, keep C and retry a lost save response"
      : "send only a pinned revision and publish the displayed proposal once",
    async ({ page }) => {
      await agentWorkspaceFixture(page);
      const draftId = "727c065f-c633-42ee-86d0-4aeca9633f74";
      let saves = 0;
      let saveKey = "";
      await page.route("**/api/ai/drafts/*/revisions", async (route) => {
        const body = route.request().postDataJSON();
        expect(body.expectedHeadRevision).toBe(2);
        expect(body.form.name).toBe("My local version");
        await route.fulfill({ json: { data: { draftId, draftRevision: 3 } } });
      });
      await page.route("**/api/ai/drafts", async (route) => {
        expect(route.request().postDataJSON().form.name).toBe("Tutor");
        await route.fulfill({ json: { data: { draftId, draftRevision: 1 } } });
      });
      await page.route("**/api/ai/drafts/*/save", async (route) => {
        expect(route.request().postDataJSON().expectedHeadRevision).toBe(
          delayed ? 3 : 2,
        );
        saves++;
        const key = route.request().postDataJSON().requestId;
        if (delayed && saves === 1) {
          saveKey = key;
          return route.abort("failed");
        }
        if (delayed) expect(key).toBe(saveKey);
        await route.fulfill({
          json: { data: { skillId: draftId, version: 1 } },
        });
      });
      await page.route("**/api/ai/conversations/*/turns", async (route) => {
        const { requestId, pageContext } = route.request().postDataJSON();
        expect(pageContext).toEqual({
          kind: "skill",
          draftId,
          draftRevision: 1,
          revision: expect.any(String),
        });
        if (delayed) {
          await page.getByLabel("Skill name").fill("My local version");
          await page
            .getByLabel("Description", { exact: true })
            .fill("Local description");
          await page.getByLabel("Instructions").fill("Local instructions");
        }
        const reply = {
          ...draft,
          draftId,
          draftRevision: 2,
          revision: pageContext.revision,
        };
        await page.route("**/api/ai/conversations/conv-e2e-1", (r) =>
          r.fulfill({
            json: {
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
                    skillDraft: reply,
                    timestamp: new Date().toISOString(),
                  },
                ],
              },
            },
          }),
        );
        await route.fulfill({
          json: {
            data: {
              turnId: "turn-1",
              status: "completed",
              conversationId: "conv-e2e-1",
              requestId,
              lastEventSeq: 2,
              result: { response: "Ready", skillDraft: reply },
            },
          },
        });
      });
      await page.goto("/v2/agents/skills/new");
      await page.getByLabel("Skill name").fill("Tutor");
      await page.getByTestId("v2-assistant-trigger").click();
      const composer = page
        .getByTestId("v2-assistant-panel")
        .getByRole("textbox", { name: "Message", exact: true });
      await composer.fill("Improve this skill");
      await composer.press("Enter");
      if (delayed) {
        await page.getByText("Review changes").click();
        await page.getByRole("button", { name: "Keep my edits" }).click();
        await expect(page.getByLabel("Skill name")).toHaveValue(
          "My local version",
        );
        await page.getByRole("button", { name: "Save skill" }).click();
        await expect.poll(() => saves).toBe(1);
      } else
        await expect(page.getByLabel("Skill name")).toHaveValue(draft.name);
      await page.getByRole("button", { name: "Save skill" }).click();
      await expect.poll(() => saves).toBe(delayed ? 2 : 1);
      await expect(page).toHaveURL(new RegExp(draftId + "$"));
    },
  );

test("autosave after editing and resume from the drafts list", async ({
  page,
}) => {
  await agentWorkspaceFixture(page);
  const ref = {
    draftId: "12345678-1234-4234-9234-123456789abc",
    draftRevision: 1,
  };
  let writes = 0;
  const form = {
    name: "Practice",
    description: "",
    instructions: "",
    enabled: true,
  };
  const expiresAt = "2030-01-01T00:00:00Z";
  await page.route("**/api/ai/drafts", async (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().postDataJSON().form).toEqual(form);
      writes++;
      return route.fulfill({ json: { data: ref } });
    }
    await route.fulfill({
      json: {
        data: { items: [{ ...ref, name: form.name, expiresAt }], next: null },
      },
    });
  });
  await page.route("**/api/ai/drafts/*/revisions/1", (route) =>
    route.fulfill({
      json: {
        data: { ...ref, form, headRevision: 1, status: "draft", expiresAt },
      },
    }),
  );
  await page.goto("/v2/agents/skills/new");
  await page.getByLabel("Skill name").fill("Practice");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  expect(writes).toBe(1);
  await page.goto("/v2/agents/skills");
  await page.getByRole("link", { name: "Practice" }).click();
  await expect(page.getByLabel("Skill name")).toHaveValue("Practice");
  await page.waitForTimeout(2150);
  expect(writes).toBe(1);
});
