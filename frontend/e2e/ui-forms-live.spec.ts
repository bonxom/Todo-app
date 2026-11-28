import { expect, test } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";

const SEED_METADATA_PATH = "/tmp/orbit_ui_action_live_seed.json";
const DEFAULT_TEST_CREDENTIAL = "Orbit-Local-Playwright-Only-Pass#2026";

interface SeedMetadata {
  baseUrl: string;
  dbName: string;
  users: {
    primary: { id: string; email: string };
    foreign: { id: string; email: string };
  };
  tasks: Record<string, string>;
  conversations: Record<
    string,
    {
      conversationId: string;
      turnId: string;
      surfaceId: string;
      bindings: Array<{
        id: string;
        key: string;
        name: string;
        taskId?: string;
        formKey?: string;
        resultKey?: string;
      }>;
    }
  >;
}

function loadSeed(): SeedMetadata | null {
  if (!existsSync(SEED_METADATA_PATH)) return null;
  try {
    return JSON.parse(
      readFileSync(SEED_METADATA_PATH, "utf-8"),
    ) as SeedMetadata;
  } catch {
    return null;
  }
}

const seed = loadSeed();

test.describe("Live Interactive v2 Forms", () => {
  test.skip(
    !seed || !seed.conversations.formEdit,
    "Live form seed server metadata missing at /tmp/orbit_ui_action_live_seed.json",
  );

  let token = "";
  let primaryUser: Record<string, unknown> = {};

  test.beforeAll(async ({ request }) => {
    if (!seed) return;
    const credential =
      process.env.ORBIT_UI_ACTION_TEST_SECRET || DEFAULT_TEST_CREDENTIAL;
    const res = await request.post(`${seed.baseUrl}/api/auth/login`, {
      data: {
        email: seed.users.primary.email,
        password: credential,
      },
    });
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    token = body.accessToken || body.token;
    primaryUser = body.user;
    expect(token).toBeTruthy();
  });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(
      ({ authToken, userObj }) => {
        localStorage.clear();
        localStorage.setItem("token", authToken);
        localStorage.setItem("user", JSON.stringify(userObj));
        localStorage.setItem("orbit-theme", "light");
        localStorage.setItem("orbit.language", "en");
        localStorage.setItem("orbit.ui-version", "v1");
      },
      { authToken: token, userObj: primaryUser },
    );
  });

  async function openConversation(
    page: import("@playwright/test").Page,
    title: string,
  ) {
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Open assistant" }).click();
    await page.getByRole("button", { name: "Chat history" }).click();
    const target = page.getByRole("button", { name: new RegExp(title) });
    if ((await target.count()) === 0) {
      const viewAll = page.getByRole("button", { name: /View all/i });
      if ((await viewAll.count()) > 0) {
        await viewAll.click();
      }
    }
    await target.first().click();
  }

  test("1. Edits task title & priority cleanly via v2 form and persists in MongoDB", async ({
    page,
    request,
  }) => {
    await openConversation(page, "12 Forms Edit");

    const titleInput = page.getByLabel("Task title");
    const prioritySelect = page.getByLabel("Priority");
    const saveBtn = page.getByRole("button", { name: "Save changes" });

    await expect(titleInput).toHaveValue("Form edit target");
    await expect(prioritySelect).toHaveValue("Medium");
    await expect(saveBtn).toBeDisabled();

    await titleInput.fill("Form edited live");
    await prioritySelect.selectOption("High");
    await expect(saveBtn).toBeEnabled();

    await saveBtn.click();
    await expect(page.getByText(/Updated "Form edited live"/i)).toBeVisible();

    const taskRes = await request.get(
      `${seed!.baseUrl}/api/tasks/${seed!.tasks.formEditTaskId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(taskRes.ok()).toBeTruthy();
    const taskJson = await taskRes.json();
    const task = taskJson.data ?? taskJson.task ?? taskJson;
    expect(task.title).toBe("Form edited live");
    expect(task.priority).toBe("High");
  });

  test("2. Surfaces 409 TASK_VERSION_CONFLICT cleanly when task changed externally and lets user discard", async ({
    page,
    request,
  }) => {
    await openConversation(page, "13 Forms Stale Conflict");

    // Mutate task outside the form session
    const patchRes = await request.put(
      `${seed!.baseUrl}/api/tasks/${seed!.tasks.formStaleTaskId}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { title: "Modified externally" },
      },
    );
    expect(patchRes.ok()).toBeTruthy();

    const titleInput = page.getByLabel("Task title");
    await titleInput.fill("Stale draft attempt");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(
      page.getByText(/changed elsewhere since the form opened/i),
    ).toBeVisible();
    await page.getByRole("button", { name: "Discard draft" }).click();
    await expect(titleInput).toHaveValue("Stale form target");
  });

  test("3. Executes read-only tasks.preview search and populates Table results without mutations", async ({
    page,
  }) => {
    await openConversation(page, "14 Forms Preview");

    const chatRegion = page.getByRole("region", { name: "Assistant chat" });
    const searchInput = chatRegion.getByLabel("Search tasks");
    const statusSelect = chatRegion.getByLabel("Status");
    const findBtn = chatRegion.getByRole("button", { name: "Find tasks" });

    await searchInput.fill("Preview Alpha");
    await statusSelect.selectOption("pending");
    await expect(findBtn).toBeEnabled();

    await findBtn.click();
    await expect(page.getByText(/1 matching task/i)).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Preview Alpha task" }),
    ).toBeVisible();
  });

  test("4. Preserves dirty draft across popup-to-full-page handoff and runs dual forms independently", async ({
    page,
  }) => {
    await openConversation(page, "15 Forms Dual");

    const editTitle = page.getByLabel("Edit title");
    await editTitle.fill("Unsaved dual draft");

    // Hand off popup chat to full-page /agent keeping dirty draft
    await page
      .getByRole("button", { name: "Open in Agent", exact: true })
      .click();
    await expect(page).toHaveURL(/\/agent/);
    await expect(page.getByLabel("Edit title")).toHaveValue(
      "Unsaved dual draft",
    );

    // Use independent preview form in same surface without clearing edit draft
    await page.getByLabel("Filter text").fill("Preview Beta");
    await page.getByRole("button", { name: "Preview matching" }).click();
    await expect(
      page.getByRole("cell", { name: "Preview Beta task" }),
    ).toBeVisible();
    await expect(page.getByLabel("Edit title")).toHaveValue(
      "Unsaved dual draft",
    );
  });
});
