import { test, expect } from "@playwright/test";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";
test.beforeEach(async ({ page }) => {
  await agentWorkspaceFixture(page);
  await page.route("**/api/ai/conversations/*/turns", (route) =>
    route.fulfill({
      json: {
        data: {
          turnId: "review",
          status: "completed",
          conversationId: "conv-e2e-1",
          requestId: route.request().postDataJSON().requestId,
          lastEventSeq: 2,
          result: { response: "Reviewed" },
        },
      },
    }),
  );
});

test("full chat drops page context after dashboard handoff", async ({
  page,
}) => {
  await page.goto("/v2/dashboard");
  await page.getByTestId("v2-assistant-trigger").click();
  const panel = page.getByTestId("v2-assistant-panel");
  await expect(panel).toBeVisible();
  await expect(
    panel.getByRole("button", {
      name: /Remove page context|Attach dashboard|Back to page/,
    }),
  ).toHaveCount(0);
  await panel.getByRole("button", { name: "Open in Agents" }).click();
  await expect(page).toHaveURL(/agents/);
  const composer = page.getByRole("textbox", { name: "Message", exact: true });
  await composer.fill("In full chat");
  const request = page.waitForRequest("**/api/ai/conversations/*/turns");
  await composer.press("Enter");
  expect((await request).postDataJSON().pageContext).toBeUndefined();
});
const id = "507f1f77bcf86cd799439011";
for (const kind of ["project", "task", "calendar", "dashboard"]) {
  test(kind + " sends only the selected reference", async ({ page }) => {
    await page.route("**/api/tasks/" + id, (route) =>
      route.fulfill({
        json: {
          _id: id,
          title: "Open work",
          description: "Private content",
          status: "pending",
          priority: "High",
        },
      }),
    );
    await page.route("**/api/projects**", (route) =>
      route.fulfill({
        json: [
          {
            _id: id,
            name: "Orbit rollout",
            status: "active",
            color: "#334455",
            summary: { totalTasks: 1, completedTasks: 0, completionRate: 0 },
          },
        ],
      }),
    );
    await page.goto(
      kind === "task"
        ? "/v2/dashboard?taskId=" + id
        : kind === "calendar"
          ? "/v2/calendar"
          : "/v2/dashboard",
    );
    const panel = page.getByTestId("v2-assistant-panel");
    if (kind === "task") {
      await page.route("**/api/ai/tasks/" + id + "/conversation", (r) =>
        r.fulfill({ json: { data: { conversationId: "conv-other-2" } } }),
      );
      const opened = page.waitForRequest(
        "**/api/ai/tasks/" + id + "/conversation",
        { timeout: 5000 },
      );
      await page
        .getByRole("button", { name: "Ask Orbit about this task" })
        .click({ timeout: 7000 });
      expect((await opened).postDataJSON()).toEqual({ locale: "en" });
      await expect(page.getByRole("dialog", { name: "Open work" })).toHaveCount(
        0,
      );
    } else {
      if (kind === "project")
        await page
          .getByTestId("v2-dashboard-projects-rail")
          .getByText("Orbit rollout")
          .click({ timeout: 6000 });
      await page.getByTestId("v2-assistant-trigger").click();
    }
    const composer = panel.getByRole("textbox", {
      name: "Message",
      exact: true,
    });
    const waiting = page.waitForRequest("**/api/ai/conversations/*/turns", {
      timeout: 6000,
    });
    await composer.fill("Review this");
    await composer.press("Enter");
    const payload = (await waiting).postDataJSON();
    expect(payload.pageContext).toEqual({
      kind,
      revision: expect.any(String),
      ...(kind === "dashboard"
        ? {}
        : kind === "calendar"
          ? { start: expect.any(String), end: expect.any(String) }
          : { id }),
    });
    expect(payload.skillContext).toBeUndefined();
    await expect(
      panel.getByRole("button", {
        name: /Remove page context|Back to page|Attach calendar|Attach project/,
      }),
    ).toHaveCount(0);
    if (kind === "calendar") {
      await page.getByRole("button", { name: "Next period" }).click();
      await composer.fill("Review next period");
      const next = page.waitForRequest("**/api/ai/conversations/*/turns");
      await composer.press("Enter");
      const updated = (await next).postDataJSON().pageContext;
      expect(updated.kind).toBe("calendar");
      expect(updated.start).not.toBe(payload.pageContext.start);
    }
    await panel.getByRole("button", { name: "Close assistant" }).click();
    if (kind === "task")
      await expect(
        page.getByRole("dialog", { name: "Open work" }),
      ).toBeVisible();
  });
}
