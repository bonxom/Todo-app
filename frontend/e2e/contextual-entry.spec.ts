import { test, expect } from "@playwright/test";
import { agentWorkspaceFixture } from "./agent-workspace.fixture";

for (const label of [
  "Ask AI to plan today",
  "Triage with AI",
  "Chat now",
  "Tackle 5 overdue tasks",
]) {
  test("fresh conversation after slow load - " + label, async ({ page }) => {
    await agentWorkspaceFixture(page);
    await page.route("**/api/stats/**", (r) =>
      r.fulfill({
        json: {
          totalTasks: 20,
          overdueCount: 5,
          pendingTasks: 12,
          inProgressTasks: 8,
          completedTasks: 0,
          givenUpTasks: 0,
        },
      }),
    );
    let release!: () => void;
    const waiting = new Promise<void>((done) => {
      release = done;
    });
    await page.route("**/api/ai/conversations/latest", async (r) => {
      await waiting;
      await r.fallback();
    });
    const turns: string[] = [];
    await page.route("**/api/ai/conversations/*/turns", (r) => {
      const body = r.request().postDataJSON();
      turns.push(r.request().url());
      return r.fulfill({
        json: {
          data: {
            turnId: "t",
            status: "completed",
            conversationId: new URL(r.request().url()).pathname.split("/")[4],
            requestId: body.requestId,
            lastEventSeq: 2,
            result: { response: "OK" },
          },
        },
      });
    });
    await page.goto("/v2/dashboard");
    const panel = page.getByTestId("v2-dashboard-chat-now");
    const box = panel.getByRole("textbox");
    if (label === "Chat now") {
      await box.fill("My own prompt");
      await box.press("Enter");
    } else
      await page
        .getByRole("button", { name: label, exact: true })
        .click({ timeout: 4500 });
    const request = page.waitForRequest("**/api/ai/conversations/*/turns", {
      timeout: 5000,
    });
    release();
    const req = await request;
    expect(req.url()).not.toContain("conv-e2e-1");
    expect(req.postDataJSON().userInput).toEqual(
      label === "Chat now" ? "My own prompt" : expect.stringMatching(/.{35}/),
    );
    await expect(page).toHaveURL(/agents/);
    expect(turns).toHaveLength(1);
  });
}

const id = "507f1f77bcf86cd799439011";
test("project suggestions use the selected project and create a scoped chat", async ({
  page,
}) => {
  await agentWorkspaceFixture(page);
  await page.route("**/api/projects**", (r) =>
    r.fulfill({
      json: [
        {
          _id: id,
          name: "Orbit rollout",
          status: "active",
          color: "#334455",
          summary: { totalTasks: 3, completedTasks: 1, completionRate: 33 },
        },
      ],
    }),
  );
  const posts: string[] = [];
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().includes("/api/ai/"))
      posts.push(req.url());
  });
  await page.goto("/v2/dashboard");
  await page
    .getByTestId("v2-dashboard-projects-rail")
    .getByText("Orbit rollout")
    .click();
  const panel = page.getByTestId("v2-dashboard-chat-now");
  const starter = panel.getByRole("button", { name: "Review Orbit rollout" });
  await expect(starter).toBeVisible();
  await expect(panel.getByRole("button")).toHaveCount(4);
  expect(posts).toEqual([]);
  const created = page.waitForRequest(
    (r) => r.method() === "POST" && r.url().endsWith("/api/ai/conversations"),
  );
  const turn = page.waitForRequest("**/api/ai/conversations/*/turns");
  await starter.click();
  const body = (await created).postDataJSON();
  expect(body.projectId).toBe(id);
  const request = await turn;
  expect(request.url()).toContain("/" + body.conversationId + "/turns");
  expect(request.postDataJSON().pageContext).toMatchObject({
    kind: "project",
    id,
  });
});

test("calendar asks about the selected task, retrying after an unavailable opening", async ({
  page,
}) => {
  await agentWorkspaceFixture(page);
  const task = {
    _id: id,
    title: "Write report",
    status: "pending",
    priority: "High",
    dueDate: new Date().toISOString(),
    startDate: new Date(Date.now() - 3600000).toISOString(),
  };
  await page.route("**/api/tasks?**", (r) =>
    r.fulfill({
      json: {
        data: [task],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 1, totalPage: 1 },
      },
    }),
  );
  await page.route("**/api/tasks/" + id, (r) => r.fulfill({ json: task }));
  let hits = 0;
  await page.route("**/api/ai/tasks/" + id + "/conversation", (r) =>
    ++hits === 1
      ? r.fulfill({ status: 404, json: { message: "Unavailable" } })
      : r.fulfill({ json: { data: { conversationId: "conv-other-2" } } }),
  );
  await page.goto("/v2/calendar");
  await page.getByText("Write report", { exact: true }).first().click();
  const ask = page.getByRole("button", { name: "Ask Orbit about this task" });
  await ask.click();
  await expect(
    page.getByText("Could not open this task conversation. Please try again."),
  ).toBeVisible();
  const load = page.waitForRequest("**/api/ai/conversations/conv-other-2");
  await ask.click();
  await load;
  expect(hits).toBe(2);
});
