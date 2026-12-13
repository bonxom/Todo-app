import { test, expect } from "@playwright/test";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";
test("calendar attaches on demand and detaches on close", async ({ page }) => {
  await agentWorkspaceFixture(page);
  await page.goto("/v2/calendar");
  await page.getByTestId("v2-assistant-trigger").click();
  const panel = page.getByTestId("v2-assistant-panel");
  await panel
    .getByRole("button", { name: /Attach calendar/i })
    .click({ timeout: 5000 });
  await expect(
    panel.getByRole("button", { name: "Remove page context" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByTestId("v2-assistant-trigger").click();
  await expect(
    panel.getByRole("button", { name: /Attach calendar/i }),
  ).toBeVisible();
});

const id = "507f1f77bcf86cd799439011";
for (const kind of ["project", "task", "calendar"]) {
  test(kind + " sends only the selected reference", async ({ page }) => {
    await agentWorkspaceFixture(page);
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
    await page.goto(
      kind === "task"
        ? "/v2/dashboard?taskId=" + id
        : kind === "calendar"
          ? "/v2/calendar"
          : "/v2/dashboard",
    );
    const panel = page.getByTestId("v2-assistant-panel");
    if (kind === "task") {
      await page
        .getByRole("button", { name: "Ask Orbit about this task" })
        .click({ timeout: 7000 });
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
      await panel
        .getByRole("button", { name: new RegExp("Attach " + kind, "i") })
        .click({ timeout: 5000 });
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
      ...(kind === "calendar"
        ? { start: expect.any(String), end: expect.any(String) }
        : { id }),
    });
    expect(payload.skillContext).toBeUndefined();
    await panel.getByRole("button", { name: "Remove page context" }).click();
    if (kind === "task")
      await expect(
        page.getByRole("dialog", { name: "Open work" }),
      ).toBeVisible();
  });
}

test("changing the calendar period invalidates the attached range", async ({
  page,
}) => {
  await agentWorkspaceFixture(page);
  await page.goto("/v2/calendar");
  await page.getByTestId("v2-assistant-trigger").click();
  const panel = page.getByTestId("v2-assistant-panel");
  const attach = panel.getByRole("button", { name: /Attach calendar/i });
  const old = await attach.textContent();
  await attach.click();
  await page
    .getByRole("button", { name: "Next period" })
    .click({ timeout: 6000 });
  await expect(attach).toBeVisible();
  await expect(attach).not.toHaveText(old!);
  await expect(
    panel.getByRole("button", { name: "Remove page context" }),
  ).toHaveCount(0);
});
