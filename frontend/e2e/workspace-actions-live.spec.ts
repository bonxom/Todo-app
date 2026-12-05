import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
const seed = JSON.parse(
  readFileSync("/tmp/orbit_workspace_seed.json", "utf8"),
) as {
  baseUrl: string;
  token: string;
  foreignToken: string;
  user: Record<string, unknown>;
  taskId: string;
  retry: { conversationId: string; turnId: string; surfaceId: string };
  cancelled: { conversationId: string; turnId: string; surfaceId: string };
};
test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ token, user }) => {
    localStorage.clear();
    localStorage.setItem("token", token);
    localStorage.setItem("user", JSON.stringify(user));
    localStorage.setItem("orbit-theme", "light");
    localStorage.setItem("orbit.language", "en");
    localStorage.setItem("orbit.ui-version", "v1");
  }, seed);
});
const headers = { Authorization: `Bearer ${seed.token}` };
async function open(
  page: import("@playwright/test").Page,
  conversationId?: string,
) {
  await page.goto(
    conversationId ? `/agent?conversation=${conversationId}` : "/dashboard",
  );
  if (!conversationId)
    await page.getByRole("button", { name: "Open assistant" }).click();
  return page.getByRole("region", {
    name: conversationId ? "Agent conversation" : "Assistant chat",
  });
}
async function send(
  page: import("@playwright/test").Page,
  text: string,
  mode: "auto" | "ask",
) {
  const chat = await open(page);
  await chat.getByRole("button", { name: "New chat", exact: true }).click();
  const toggle = chat.locator("button.chat-mode-toggle");
  if (!(await toggle.isVisible()))
    await chat.getByRole("button", { name: "Expand options" }).click();
  if (!(await chat.locator(`button.chat-mode-toggle--${mode}`).isVisible()))
    await toggle.click();
  await chat.getByRole("textbox", { name: "Message" }).fill(text);
  await chat.getByRole("button", { name: "Send message" }).click();
  return chat;
}
test("Auto creates project and five tasks; reads use Markdown without filter UI", async ({
  page,
  request,
}) => {
  const chat = await send(
    page,
    "workspace-auto create project and five tasks",
    "auto",
  );
  await expect(
    chat.getByText(
      "Created project and five tasks from the committed workflow.",
      { exact: true },
    ),
  ).toBeVisible();
  const projects = await (
    await request.get(`${seed.baseUrl}/api/projects`, { headers })
  ).json();
  const project = projects.find(
    (p: { name: string }) => p.name === "Auto Website",
  );
  expect(project).toBeTruthy();
  const data = await (
    await request.get(`${seed.baseUrl}/api/tasks`, {
      headers,
      params: { projectId: project._id, pageSize: 50 },
    })
  ).json();
  expect(data.data).toHaveLength(5);
  await chat
    .getByRole("textbox", { name: "Message" })
    .fill("workspace-read show my tasks");
  await chat.getByRole("button", { name: "Send message" }).click();
  await expect(chat.getByRole("table")).toBeVisible();
  await expect(
    chat.getByRole("cell", { name: "Workspace existing task", exact: true }),
  ).toBeVisible();
  await expect(chat.getByRole("slider")).toHaveCount(0);
  await expect(
    chat.getByLabel(/Search tasks|Max results|Số lượng tối đa/),
  ).toHaveCount(0);
  await expect(
    chat.getByRole("button", { name: /Find tasks|Xem trước danh sách/ }),
  ).toHaveCount(0);
});
test("Ask previews without writes, inline edit and Apply execute once and survive reload", async ({
  page,
  request,
}) => {
  const chat = await send(
    page,
    "workspace-ask create project and five tasks",
    "ask",
  );
  const preview = chat
    .getByRole("region", { name: "Review changes" })
    .or(chat.locator('section[aria-label="Review changes"]'));
  await expect(
    preview.getByRole("button", { name: "Apply changes" }),
  ).toBeVisible();
  let projects = await (
    await request.get(`${seed.baseUrl}/api/projects`, { headers })
  ).json();
  expect(projects.some((p: { name: string }) => p.name === "Ask Website")).toBe(
    false,
  );
  await preview
    .getByRole("button", { name: /Details/i })
    .first()
    .click();
  await preview
    .getByLabel("Name: project", { exact: true })
    .fill("Reviewed Website");
  await preview.getByRole("button", { name: "Apply changes" }).click();
  await expect(preview.getByRole("status")).toContainText(/applied/i);
  projects = await (
    await request.get(`${seed.baseUrl}/api/projects`, { headers })
  ).json();
  expect(
    projects.filter((p: { name: string }) => p.name === "Reviewed Website"),
  ).toHaveLength(1);
  const project = projects.find(
    (p: { name: string }) => p.name === "Reviewed Website",
  );
  const tasks = await (
    await request.get(`${seed.baseUrl}/api/tasks`, {
      headers,
      params: { projectId: project._id, pageSize: 50 },
    })
  ).json();
  expect(tasks.data).toHaveLength(5);
  await page.reload();
  await page.getByRole("button", { name: "Open assistant" }).click();
  const reloadedPreview = page.getByRole("region", {
    name: "Review changes",
    exact: true,
  });
  await expect(reloadedPreview.getByRole("status")).toContainText(/applied/i);
  await expect(
    reloadedPreview.getByRole("button", { name: "Apply changes" }),
  ).toHaveCount(0);
});
test("lost response retries the same Apply; foreign account cannot execute bound commands", async ({
  page,
  request,
}) => {
  const chat = await open(page, seed.retry.conversationId);
  const bodies: string[] = [];
  await page.route("**/workspace-actions", async (route) => {
    bodies.push(route.request().postData()!);
    if (bodies.length === 1) {
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await chat.getByRole("button", { name: "Apply changes" }).click();
  await expect(
    chat.getByRole("button", { name: "Retry", exact: true }),
  ).toBeVisible();
  await chat.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(chat.getByRole("status")).toContainText(/applied/i);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toBe(bodies[0]);
  const categories = await (
    await request.get(`${seed.baseUrl}/api/categories`, { headers })
  ).json();
  expect(
    categories.filter((c: { name: string }) => c.name === "Retry category"),
  ).toHaveLength(1);
  const response = await request.post(
    `${seed.baseUrl}/api/ai/conversations/${seed.retry.conversationId}/turns/${seed.retry.turnId}/surfaces/${seed.retry.surfaceId}/workspace-actions`,
    {
      headers: { Authorization: `Bearer ${seed.foreignToken}` },
      data: { action: "apply", requestId: randomUUID() },
    },
  );
  expect(response.status()).toBe(404);
});
test("Cancel writes nothing; preview supports mobile dark keyboard editing", async ({
  page,
  request,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("orbit-theme", "dark"));
  const chat = await open(page, seed.cancelled.conversationId);
  const preview = chat.getByRole("region", { name: /Workspace cancel/ });
  await preview
    .getByRole("button", { name: /Details/i })
    .first()
    .click();
  const input = chat.getByLabel("Name: category", { exact: true });
  await input.focus();
  await expect(input).toBeFocused();
  await input.fill("Keyboard draft");
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(preview.getByRole("status")).toContainText(/cancelled/i);
  await expect(
    preview.getByRole("button", { name: "Apply changes" }),
  ).toHaveCount(0);
  const categories = await (
    await request.get(`${seed.baseUrl}/api/categories`, { headers })
  ).json();
  expect(
    categories.some((c: { name: string }) =>
      ["Cancelled category", "Keyboard draft"].includes(c.name),
    ),
  ).toBe(false);
  await page.screenshot({
    path: testInfo.outputPath("orbit-workspace-mobile-dark.png"),
    fullPage: true,
  });
});
test("unclear requests ask a question in Auto before any write", async ({
  page,
}) => {
  const chat = await send(
    page,
    "workspace-clarify organize these tasks",
    "auto",
  );
  await expect(
    chat.getByText("Which project should these tasks belong to?", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(chat.getByRole("button", { name: "Website" })).toBeVisible();
});
test("explicit action click runs task lifecycle and Project/Category management with no second approval", async ({
  page,
  request,
}, testInfo) => {
  const chat = await send(
    page,
    "workspace-actions show useful task, project and category action controls",
    "auto",
  );
  const actions = chat.getByRole("region", {
    name: "Task and workspace actions",
  });
  await expect(
    actions.getByRole("button", { name: "Apply changes" }),
  ).toBeVisible();
  const before = await (
    await request.get(`${seed.baseUrl}/api/tasks/${seed.taskId}`, { headers })
  ).json();
  expect(before.title).toBe("Workspace existing task");
  let actionRequests = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/workspace-actions")) actionRequests++;
  });
  await actions.getByRole("button", { name: "Apply changes" }).click();
  await expect(actions.getByRole("status")).toContainText(/applied/i);
  expect(actionRequests).toBe(1);
  expect(
    (
      await request.get(`${seed.baseUrl}/api/tasks/${seed.taskId}`, { headers })
    ).status(),
  ).toBe(404);
  const projects = await (
    await request.get(`${seed.baseUrl}/api/projects`, { headers })
  ).json();
  const categories = await (
    await request.get(`${seed.baseUrl}/api/categories`, { headers })
  ).json();
  expect(
    projects.some((p: { name: string }) => p.name === "Action project"),
  ).toBe(false);
  expect(
    categories.some(
      (c: { name: string }) => c.name === "Action renamed category",
    ),
  ).toBe(false);
  await page.screenshot({
    path: testInfo.outputPath("orbit-workspace-actions-desktop.png"),
    fullPage: true,
  });
});

test("V2 mobile dark renders the applied preview without a filter or replacement grid", async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => localStorage.setItem("orbit-theme", "dark"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/v2/agents?conversation=${seed.retry.conversationId}`);
  const preview = page.getByRole("region", {
    name: "01 Workspace retry",
    exact: true,
  });
  await expect(preview).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(preview.getByRole("status")).toContainText(/applied/i);
  await expect(
    preview.getByRole("button", { name: "Apply changes" }),
  ).toHaveCount(0);
  await preview.getByRole("button", { name: /Original details/i }).click();
  await preview
    .getByRole("button", { name: /Details for/i })
    .first()
    .click();
  await expect(
    preview.getByLabel("Name: category", { exact: true }),
  ).toHaveValue("Retry category");
  await expect(preview.getByRole("slider")).toHaveCount(0);
  await expect(preview.getByRole("table")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("orbit-workspace-v2-mobile-dark.png"),
    fullPage: true,
  });
});
