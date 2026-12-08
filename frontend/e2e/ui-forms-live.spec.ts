import { expect, test } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync } from "node:fs";

const SEED_METADATA_PATH = "/tmp/orbit_ui_action_live_seed.json";
const DEFAULT_TEST_CREDENTIAL = "Orbit-Local-Playwright-Only-Pass#2026";
const SCREENSHOT_DIR =
  process.env.ORBIT_FORMS_SCREENSHOT_DIR ||
  "/home/bonxom/.gemini/antigravity-cli/brain/e641cdea-f9cc-4cc1-b2dc-27277a9d78f2/scratch/screenshots";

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

function loadSeed(): SeedMetadata {
  if (!existsSync(SEED_METADATA_PATH)) {
    throw new Error(
      `Missing live form seed metadata at ${SEED_METADATA_PATH}. Start seed-interactive-action-test.ts serve first.`,
    );
  }
  const parsed = JSON.parse(
    readFileSync(SEED_METADATA_PATH, "utf-8"),
  ) as SeedMetadata;
  if (!parsed?.conversations?.formEdit) {
    throw new Error(
      "Seed metadata does not include A2UI_FORMS_ENABLED=true form conversations.",
    );
  }
  return parsed;
}

const seed = loadSeed();
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe("Live Interactive v2 Forms", () => {
  let token = "";
  let primaryUser: Record<string, unknown> = {};
  let foreignToken = "";
  let foreignUser: Record<string, unknown> = {};

  test.beforeAll(async ({ request }) => {
    const credential =
      process.env.ORBIT_UI_ACTION_TEST_SECRET || DEFAULT_TEST_CREDENTIAL;
    const [primaryRes, foreignRes] = await Promise.all([
      request.post(`${seed.baseUrl}/api/auth/login`, {
        data: { email: seed.users.primary.email, password: credential },
      }),
      request.post(`${seed.baseUrl}/api/auth/login`, {
        data: { email: seed.users.foreign.email, password: credential },
      }),
    ]);
    expect(primaryRes.ok()).toBeTruthy();
    expect(foreignRes.ok()).toBeTruthy();
    const primaryBody = await primaryRes.json();
    const foreignBody = await foreignRes.json();
    token = primaryBody.accessToken || primaryBody.token;
    primaryUser = primaryBody.user;
    foreignToken = foreignBody.accessToken || foreignBody.token;
    foreignUser = foreignBody.user;
    expect(token).toBeTruthy();
    expect(foreignToken).toBeTruthy();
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

  test("1. Validates invalid edits locally, handles Vietnamese IME, edits task, and reflects in normal task views", async ({
    page,
    request,
  }) => {
    let actionCount = 0;
    page.on("request", (req) => {
      if (req.url().includes("/actions")) actionCount += 1;
    });

    await openConversation(page, "12 Forms Edit");

    const titleInput = page.getByLabel("Task title");
    const prioritySelect = page.getByLabel("Priority");
    const saveBtn = page.getByRole("button", { name: "Save changes" });

    await expect(titleInput).toHaveValue("Form edit target");
    await expect(prioritySelect).toHaveValue("Medium");
    await expect(saveBtn).toBeDisabled();

    // Whitespace title disables save and emits zero requests
    await titleInput.fill("   ");
    await expect(saveBtn).toBeDisabled();
    await expect(page.getByText(/title is required/i)).toBeVisible();
    expect(actionCount).toBe(0);

    // Vietnamese IME composition defers dirty/commit until compositionend
    await titleInput.fill("");
    await titleInput.evaluate((el) => {
      const input = el as HTMLInputElement;
      input.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, "Công");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await expect(saveBtn).toBeDisabled();

    await titleInput.evaluate((el) => {
      const input = el as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set;
      setter?.call(input, "  Công việc tiếng Việt  ");
      input.dispatchEvent(
        new CompositionEvent("compositionend", {
          bubbles: true,
          data: "  Công việc tiếng Việt  ",
        }),
      );
    });
    await prioritySelect.selectOption("High");
    await expect(saveBtn).toBeEnabled();
    expect(actionCount).toBe(0);

    await saveBtn.click();
    await expect(
      page.getByText(/Updated "Công việc tiếng Việt"/i),
    ).toBeVisible();
    expect(actionCount).toBe(1);

    // Normalized trimmed title stored in baseline & MongoDB & visible in normal task list
    await expect(titleInput).toHaveValue("Công việc tiếng Việt");
    const taskRes = await request.get(
      `${seed.baseUrl}/api/tasks/${seed.tasks.formEditTaskId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(taskRes.ok()).toBeTruthy();
    const taskJson = await taskRes.json();
    const task = taskJson.data ?? taskJson.task ?? taskJson;
    expect(task.title).toBe("Công việc tiếng Việt");
    expect(task.priority).toBe("High");

    await page.goto("/dashboard");
    await expect(page.getByText("Công việc tiếng Việt").first()).toBeVisible();
  });

  test("2. Handles 409 TASK_VERSION_CONFLICT keep-editing vs discard-and-load-latest and succeeds after refresh", async ({
    page,
    request,
  }) => {
    await openConversation(page, "13 Forms Stale Conflict");

    const patchRes = await request.put(
      `${seed.baseUrl}/api/tasks/${seed.tasks.formStaleTaskId}`,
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
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/forms-conflict-desktop.png`,
    });

    // Keep editing retains draft and does not advance version
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(titleInput).toHaveValue("Stale draft attempt");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByText(/changed elsewhere since the form opened/i),
    ).toBeVisible();

    // Explicit discard loads latest server value & version, then saving succeeds
    await page
      .locator('[role="alert"]')
      .getByRole("button", { name: "Discard draft" })
      .click();
    await expect(titleInput).toHaveValue("Modified externally");
    await titleInput.fill("Saved after refreshing conflict");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByText(/Updated "Saved after refreshing conflict"/i),
    ).toBeVisible();
  });

  test("3. Retries dropped response after real commit with identical payload, single receipt, and unchanged stats", async ({
    page,
    request,
  }) => {
    const submittedPayloads: Array<Record<string, unknown>> = [];
    let droppedOnce = false;

    await page.route("**/actions", async (route) => {
      const payload = route.request().postDataJSON() as Record<string, unknown>;
      submittedPayloads.push(payload);
      if (!droppedOnce) {
        droppedOnce = true;
        // Let real backend execute & commit, then drop only the response
        await route.fetch();
        return route.abort("failed");
      }
      return route.continue();
    });

    await openConversation(page, "16 Forms Retry");
    const chatRegion = page.getByRole("region", { name: "Assistant chat" });
    await chatRegion.getByLabel("Task title").fill("Retried once logically");
    await chatRegion.getByRole("button", { name: "Save changes" }).click();

    const retryBtn = chatRegion.getByRole("button", {
      name: "Retry",
      exact: true,
    });
    await expect(retryBtn).toBeVisible();

    // Stats and task already reflect the first real commit before replay
    const statsAfterCommit = await (
      await request.get(`${seed.baseUrl}/api/stats`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json();
    const taskAfterCommit = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.formRetryTaskId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    expect(taskAfterCommit.title).toBe("Retried once logically");

    await retryBtn.click();
    await expect(
      page.getByText(/Updated "Retried once logically"/i),
    ).toBeVisible();

    expect(submittedPayloads).toHaveLength(2);
    expect(submittedPayloads[1]).toEqual(submittedPayloads[0]);

    const statsAfterReplay = await (
      await request.get(`${seed.baseUrl}/api/stats`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    ).json();
    const taskAfterReplay = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.formRetryTaskId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    const pickStatTotals = (s: Record<string, unknown>) => ({
      totalTasks: s.totalTasks,
      completedTasks: s.completedTasks,
      inProgressTasks: s.inProgressTasks,
      pendingTasks: s.pendingTasks,
      givenUpTasks: s.givenUpTasks,
    });
    expect(pickStatTotals(statsAfterReplay)).toEqual(
      pickStatTotals(statsAfterCommit),
    );
    expect(taskAfterReplay.updatedAt).toBe(taskAfterCommit.updatedAt);

    // Conversation recentOutcomes holds exactly 1 receipt for this requestId
    const convJson = await (
      await request.get(
        `${seed.baseUrl}/api/ai/conversations/${seed.conversations.formRetry.conversationId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    const convData = convJson.data ?? convJson;
    const matchingOutcomes = (convData.uiActionOutcomes ?? []).filter(
      (o: { requestId: string }) =>
        o.requestId === String(submittedPayloads[0].requestId),
    );
    expect(matchingOutcomes).toHaveLength(1);
  });

  test("4. Supports consecutive saves with new request UUID and refreshed task version", async ({
    page,
    request,
  }) => {
    const requests: Array<{ requestId: string; baseUpdatedAt?: string }> = [];
    page.on("request", (req) => {
      if (req.url().includes("/actions") && req.method() === "POST") {
        requests.push(
          req.postDataJSON() as { requestId: string; baseUpdatedAt?: string },
        );
      }
    });

    await openConversation(page, "17 Forms Consecutive");
    const titleInput = page.getByLabel("Task title");
    const prioritySelect = page.getByLabel("Priority");
    const saveBtn = page.getByRole("button", { name: "Save changes" });

    await titleInput.fill("Consecutive step 1");
    await prioritySelect.selectOption("Low");
    await saveBtn.click();
    await expect(page.getByText(/Updated "Consecutive step 1"/i)).toBeVisible();
    await expect(saveBtn).toBeDisabled();

    await titleInput.fill("Consecutive step 2");
    await prioritySelect.selectOption("High");
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();
    await expect(page.getByText(/Updated "Consecutive step 2"/i)).toBeVisible();

    expect(requests).toHaveLength(2);
    expect(requests[1].requestId).not.toBe(requests[0].requestId);
    expect(requests[1].baseUpdatedAt).not.toBe(requests[0].baseUpdatedAt);

    const finalTask = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.formConsecutiveTaskId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    expect(finalTask.title).toBe("Consecutive step 2");
    expect(finalTask.priority).toBe("High");
  });

  test("5. Removes historical preview filters without hidden query requests", async ({
    page,
  }) => {
    const actionRequests: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "POST" && req.url().endsWith("/actions"))
        actionRequests.push(req.url());
    });
    await openConversation(page, "14 Forms Preview");
    const chatRegion = page.getByRole("region", { name: "Assistant chat" });
    await expect(
      chatRegion.getByText("Preview tasks form", { exact: true }),
    ).toBeVisible();
    await expect(chatRegion.getByLabel("Search tasks")).toHaveCount(0);
    await expect(chatRegion.getByLabel("Status", { exact: true })).toHaveCount(
      0,
    );
    await expect(chatRegion.getByRole("slider")).toHaveCount(0);
    await expect(
      chatRegion.getByRole("button", { name: "Find tasks" }),
    ).toHaveCount(0);
    await expect(chatRegion.getByRole("table")).toHaveCount(0);
    expect(actionRequests).toEqual([]);
  });

  test("6. Preserves edit validation in mixed history while removing sibling filter controls", async ({
    page,
  }) => {
    await openConversation(page, "15 Forms Dual");

    await page.route("**/actions", async (route) => {
      const body = route.request().postDataJSON() as {
        values?: Record<string, unknown>;
      };
      if (body.values && "taskTitle" in body.values) {
        return route.fulfill({
          status: 422,
          contentType: "application/json",
          body: JSON.stringify({
            code: "VALIDATION_FAILED",
            message: "Invalid field",
            details: [
              {
                fieldName: "values.taskTitle",
                message: "Server rejected edit title",
              },
            ],
          }),
        });
      }
      return route.continue();
    });

    const editTitle = page.getByLabel("Edit title");
    await editTitle.fill("Server invalid draft");
    await page.getByRole("button", { name: "Update task" }).click();

    await expect(page.getByText("Server rejected edit title")).toBeVisible();
    await expect(editTitle).toHaveValue("Server invalid draft");
    await expect(editTitle).toBeFocused();

    // The query sibling is removed; genuine editing remains usable.
    await expect(page.getByLabel("Filter text")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Preview matching" }),
    ).toHaveCount(0);
    await expect(page.getByRole("slider")).toHaveCount(0);
    await expect(
      page.getByRole("cell", { name: "Preview Beta task" }),
    ).toHaveCount(0);
    await editTitle.fill("Corrected mixed draft");
    await expect(
      page.getByRole("button", { name: "Update task" }),
    ).toBeEnabled();
    await expect(editTitle).toHaveValue("Corrected mixed draft");
  });

  test("7. Completes pending submission across popup-to-full-page handoff without leaving form stranded", async ({
    page,
    request,
  }) => {
    await page.route("**/actions", async (route) => {
      const res = await route.fetch();
      await new Promise((r) => setTimeout(r, 450));
      await route.fulfill({ response: res });
    });

    await openConversation(page, "18 Forms Handoff");
    await page.getByLabel("Task title").fill("Completed across handoff");
    await page.getByRole("button", { name: "Save changes" }).click();

    // Hand off while request is still in-flight
    await page
      .getByRole("button", { name: "Open in Agent", exact: true })
      .click();
    await expect(page).toHaveURL(/\/agent/);

    await expect(
      page.getByText(/Updated "Completed across handoff"/i),
    ).toBeVisible();
    await expect(page.getByLabel("Task title")).toHaveValue(
      "Completed across handoff",
    );

    const task = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.formHandoffTaskId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    expect(task.title).toBe("Completed across handoff");
  });

  test("8. Supports mixed v2+v1 block replies, dirty route guard, and account-switch draft reset", async ({
    page,
  }) => {
    await page.goto(
      `/agent?conversation=${seed.conversations.formBlockMixed.conversationId}`,
    );

    await expect(page.getByText("Mixed block intro")).toBeVisible();
    const v1Btn = page.getByRole("button", { name: "Complete v1 sibling" });
    await expect(v1Btn).toBeEnabled();
    await v1Btn.click();
    await expect(v1Btn).toBeDisabled();

    // Dirty form triggers route guard when switching conversations
    const titleInput = page.getByLabel("Task title");
    await titleInput.fill("Guarded unsaved edit");

    await page
      .getByRole("button", { name: /12 Forms Edit/ })
      .first()
      .click();
    const discardDialog = page.getByRole("dialog", {
      name: /Discard current changes/i,
    });
    await expect(discardDialog).toBeVisible();
    await discardDialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(titleInput).toHaveValue("Guarded unsaved edit");

    await page
      .getByRole("button", { name: /12 Forms Edit/ })
      .first()
      .click();
    await page
      .getByRole("dialog", { name: /Discard current changes/i })
      .getByRole("button", { name: "Discard changes" })
      .click();
    await expect(
      page
        .getByText(/Form edit target|Công việc tiếng Việt|Edit task/i)
        .first(),
    ).toBeVisible();

    // Account switch resets session & clears primary user's form drafts
    await page.evaluate(
      ({ nextToken, nextUser }) => {
        localStorage.setItem("token", nextToken);
        localStorage.setItem("user", JSON.stringify(nextUser));
      },
      { nextToken: foreignToken, nextUser: foreignUser },
    );
    await page.goto("/agent");
    await expect(page.getByText("Guarded unsaved edit")).toHaveCount(0);
    await expect(page.getByText("12 Forms Edit")).toHaveCount(0);
  });

  test("9. Verifies keyboard navigation, 390px mobile and dark theme layout without overflow or hidden controls", async ({
    page,
  }) => {
    await page.addInitScript(() => localStorage.setItem("orbit-theme", "dark"));
    await page.setViewportSize({ width: 1440, height: 900 });
    await openConversation(page, "17 Forms Consecutive");
    const chatRegion = page.getByRole("region", { name: "Assistant chat" });
    const titleInput = chatRegion.getByLabel("Task title");
    const prioritySelect = chatRegion.getByLabel("Priority", { exact: true });
    const saveBtn = chatRegion.getByRole("button", { name: "Save changes" });
    const initialTitle = await titleInput.inputValue();
    const initialPriority = await prioritySelect.inputValue();
    await titleInput.fill("Keyboard editing check");
    await titleInput.focus();
    await page.keyboard.press("Tab");
    await expect(prioritySelect).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Tab");
    await expect(saveBtn).toBeFocused();
    await expect(saveBtn).toBeEnabled();
    await titleInput.fill(initialTitle);
    await prioritySelect.selectOption(initialPriority);
    await expect(saveBtn).toBeDisabled();
    if ((await page.locator("html").getAttribute("data-theme")) !== "dark")
      await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(chatRegion.getByRole("slider")).toHaveCount(0);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/forms-edit-dark-desktop.png`,
    });

    // 390px mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(
      `/agent?conversation=${seed.conversations.formDual.conversationId}`,
    );
    const editTitle = page.getByLabel("Edit title");
    const updateBtn = page.getByRole("button", { name: "Update task" });
    await expect(editTitle).toBeVisible();
    await expect(updateBtn).toBeVisible();
    const btnBox = await updateBtn.boundingBox();
    expect(btnBox).not.toBeNull();
    expect(btnBox!.height).toBeGreaterThanOrEqual(44);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: `${SCREENSHOT_DIR}/forms-dual-dark-mobile.png`,
    });
  });

  test("A6 due-date-only: renders contextual deadline form without title/priority, validates invalid dates, and persists dueDate", async ({
    page,
    request,
  }) => {
    expect(seed.conversations.ctxDueDate).toBeTruthy();

    let actionCount = 0;
    page.on("request", (req) => {
      if (req.url().includes("/actions") && req.method() === "POST") {
        actionCount += 1;
      }
    });

    await page.goto(
      `/agent?conversation=${seed.conversations.ctxDueDate.conversationId}`,
    );

    const dueInput = page.getByLabel("Due date");
    const saveBtn = page.getByRole("button", { name: "Save deadline" });

    await expect(dueInput).toBeVisible();
    await expect(page.getByLabel("Task title")).toHaveCount(0);
    await expect(page.getByLabel("Priority")).toHaveCount(0);
    await expect(saveBtn).toBeDisabled();

    // Impossible date blocks save and remains visible on blur
    await dueInput.fill("2026-02-31 10:00");
    await dueInput.blur();
    await expect(saveBtn).toBeDisabled();
    expect(actionCount).toBe(0);

    // Clear date maps to null and enables save, then persists to DB
    await page.getByRole("button", { name: "Clear date" }).click();
    await expect(saveBtn).toBeEnabled();
    expect(actionCount).toBe(0);

    await saveBtn.click();
    await expect(page.getByRole("status")).toContainText(
      /Submit Q4 report|completed|updated|saved/i,
    );
    expect(actionCount).toBe(1);

    const taskRes = await request.get(
      `${seed.baseUrl}/api/tasks/${seed.tasks.ctxDueDateTaskId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(taskRes.ok()).toBeTruthy();
    const updatedTask = await taskRes.json();
    expect(updatedTask.dueDate).toBeNull();
    expect(updatedTask.title).toBe("Submit Q4 report");
  });

  test("A6 conflict recovery: keeps Save blocked after TASK_VERSION_CONFLICT until explicit Load latest and user choice", async ({
    page,
    request,
  }) => {
    expect(seed.conversations.ctxConflict).toBeTruthy();

    let actionPosts = 0;
    const actionRequests: Array<{ requestId: string; baseUpdatedAt?: string }> =
      [];
    page.on("request", (req) => {
      if (req.url().includes("/actions") && req.method() === "POST") {
        actionPosts += 1;
        actionRequests.push(
          req.postDataJSON() as { requestId: string; baseUpdatedAt?: string },
        );
      }
    });

    await page.goto(
      `/agent?conversation=${seed.conversations.ctxConflict.conversationId}`,
    );

    const titleInput = page.getByLabel("Task title");
    const saveBtn = page.getByRole("button", { name: "Save task" });
    await expect(titleInput).toHaveValue("Release checklist");

    // External owned write advances task version
    const patchRes = await request.put(
      `${seed.baseUrl}/api/tasks/${seed.tasks.ctxConflictTaskId}`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: {
          title: "Release checklist v2",
          description: "Server-side update",
        },
      },
    );
    expect(patchRes.ok()).toBeTruthy();

    await titleInput.fill("My unsaved release draft");
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();

    await expect(
      page.getByText(/This task changed since it was loaded/i),
    ).toBeVisible();
    await expect(saveBtn).toBeDisabled();

    // Editing another field must NOT re-enable Save while recovery is required
    await page.getByLabel("Description").fill("Edited during conflict");
    await expect(saveBtn).toBeDisabled();
    expect(actionPosts).toBe(1);

    // Explicit Load latest stages candidate without submitting or mutating draft
    await page.getByRole("button", { name: "Load latest" }).click();
    await expect(page.getByText(/Latest saved values loaded/i)).toBeVisible();
    await expect(page.getByText("Release checklist v2")).toBeVisible();
    await expect(titleInput).toHaveValue("My unsaved release draft");
    await expect(saveBtn).toBeDisabled();
    expect(actionPosts).toBe(1);

    // Choosing Keep my edits on latest accepts new baseline/version without writing
    await page.getByRole("button", { name: "Keep my edits on latest" }).click();
    await expect(titleInput).toHaveValue("My unsaved release draft");
    await expect(saveBtn).toBeEnabled();
    expect(actionPosts).toBe(1);

    // Explicit Save uses a new request UUID and recovered baseUpdatedAt
    await saveBtn.click();
    await expect(page.getByRole("status")).toContainText(
      /My unsaved release draft|completed|updated|saved/i,
    );
    expect(actionPosts).toBe(2);
    expect(actionRequests[1].requestId).not.toBe(actionRequests[0].requestId);
    expect(actionRequests[1].baseUpdatedAt).not.toBe(
      actionRequests[0].baseUpdatedAt,
    );

    const finalRes = await request.get(
      `${seed.baseUrl}/api/tasks/${seed.tasks.ctxConflictTaskId}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const finalTask = await finalRes.json();
    expect(finalTask.title).toBe("My unsaved release draft");
    expect(finalTask.description).toBe("Edited during conflict");
  });

  test("A6 CRUD + delete hooks: exercises task.create, project CRUD+unassign hook, category CRUD+Uncategorized hook, and assignment", async ({
    page,
    request,
  }) => {
    const credential =
      process.env.ORBIT_UI_ACTION_TEST_SECRET || DEFAULT_TEST_CREDENTIAL;

    // 1) Task project assignment (nullable Select)
    await page.goto(
      `/agent?conversation=${seed.conversations.ctxAssign.conversationId}`,
    );
    const projSelect = page.getByLabel("Project", { exact: true });
    await expect(projSelect).toBeVisible();
    await projSelect.selectOption({ label: "Active Alpha Project" });
    await page.getByRole("button", { name: "Save assignment" }).click();
    await expect(page.getByRole("status")).toContainText(/Ship milestone/i);

    const assignedTask = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.ctxAssignTaskId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      )
    ).json();
    expect(String(assignedTask.projectId?._id ?? assignedTask.projectId)).toBe(
      (seed as unknown as { projects: Record<string, string> }).projects
        .activeProjectId,
    );

    // 2) Task create form (Input, Textarea, RadioGroup, Select, DateTimeInput)
    await page.goto(
      `/agent?conversation=${seed.conversations.ctxTaskCreate.conversationId}`,
    );
    await page.getByLabel("Task title").fill("Created via A6 form");
    await page.getByLabel("Description").fill("Multiline\ncontextual notes");
    await page.getByRole("radio", { name: "High" }).click();
    await page
      .getByRole("button", { name: "Create task", exact: true })
      .click();
    await expect(page.getByRole("status")).toContainText(
      /Created via A6 form/i,
    );
    // One-shot create disables itself after commit and across reload
    await expect(
      page.getByRole("button", { name: "Create task", exact: true }),
    ).toBeDisabled();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Create task", exact: true }),
    ).toBeDisabled();

    // 3) Project create + edit + delete (with delete confirmation & unassign hook)
    await page.goto(
      `/agent?conversation=${seed.conversations.ctxProjectCrud.conversationId}`,
    );
    await page.getByLabel("New project name").fill("Nova Project");
    await page.getByLabel("New project description").fill("Created in browser");
    await page.getByLabel("New project color", { exact: true }).fill("#10B981");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page.getByRole("status")).toContainText(/Nova Project/i);
    await expect(
      page.getByRole("button", { name: "Create project" }),
    ).toBeDisabled();

    await page.getByLabel("Edit project name").fill("Active Alpha Updated");
    await page.getByRole("button", { name: "Save project" }).click();
    await expect(page.getByRole("status")).toContainText(
      /Active Alpha Updated/i,
    );

    // Delete project requires confirmation naming resource & consequence; Cancel sends zero writes
    await page.getByRole("button", { name: "Delete project" }).click();
    const deleteDialog = page.getByRole("alertdialog", {
      name: /Confirm deletion/i,
    });
    await expect(deleteDialog).toContainText(/Delete Target Project/);
    await expect(deleteDialog).toContainText(/unassigns its tasks/i);
    await deleteDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(deleteDialog).toHaveCount(0);

    // Final confirm executes delete + unassigns member task
    await page.getByRole("button", { name: "Delete project" }).click();
    await page
      .getByRole("alertdialog", { name: /Confirm deletion/i })
      .getByRole("button", { name: "Delete permanently" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      /Delete Target Project/i,
    );

    const unassignedTask = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.ctxProjectMemberTaskId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    expect(unassignedTask.projectId).toBeNull();

    // 4) Category create + edit + delete (moves member task to Uncategorized)
    await page.goto(
      `/agent?conversation=${seed.conversations.ctxCategoryCrud.conversationId}`,
    );
    await page.getByLabel("New category name").fill("A6 Ops Category");
    await page.getByRole("button", { name: "Create category" }).click();
    await expect(page.getByRole("status")).toContainText(/A6 Ops Category/i);

    await page.getByLabel("Edit category name").fill("Work Focus Updated");
    await page.getByRole("button", { name: "Save category" }).click();
    await expect(page.getByRole("status")).toContainText(/Work Focus Updated/i);

    await page.getByRole("button", { name: "Delete category" }).click();
    const catDeleteDialog = page.getByRole("alertdialog", {
      name: /Confirm deletion/i,
    });
    await expect(catDeleteDialog).toContainText(/Delete Target Category/);
    await expect(catDeleteDialog).toContainText(/Uncategorized/i);
    await catDeleteDialog
      .getByRole("button", { name: "Delete permanently" })
      .click();
    await expect(page.getByRole("status")).toContainText(
      /Delete Target Category/i,
    );

    const movedTask = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.ctxCategoryMemberTaskId}`,
        { headers: { Authorization: `Bearer ${token}` } },
      )
    ).json();
    const categoriesMeta = (
      seed as unknown as { categories: Record<string, string> }
    ).categories;
    expect(String(movedTask.categoryId?._id ?? movedTask.categoryId)).toBe(
      categoriesMeta.primaryId,
    );

    // Snapshot confirms real receipts recorded
    const snapRes = await request.get(`${seed.baseUrl}/__fixture/snapshot`, {
      headers: { "x-orbit-fixture-secret": credential },
    });
    expect(snapRes.ok()).toBeTruthy();
    const snap = (await snapRes.json()) as {
      claimCount: number;
      receiptCount: number;
    };
    expect(snap.claimCount).toBeGreaterThanOrEqual(7);
    expect(snap.receiptCount).toBeGreaterThanOrEqual(7);
  });

  test("A6 concurrency race, lost response recovery, and flag-off fallback", async ({
    browser,
    page,
    request,
  }) => {
    const credential =
      process.env.ORBIT_UI_ACTION_TEST_SECRET || DEFAULT_TEST_CREDENTIAL;

    // 1) Two browser contexts race different UUIDs against the same fixed one-shot action
    const ctx2 = await browser.newContext();
    const page2 = await ctx2.newPage();
    await page2.addInitScript(
      ({ authToken, userObj }) => {
        localStorage.clear();
        localStorage.setItem("token", authToken);
        localStorage.setItem("user", JSON.stringify(userObj));
        localStorage.setItem("orbit-theme", "light");
        localStorage.setItem("orbit.language", "en");
      },
      { authToken: token, userObj: primaryUser },
    );

    const fixedUrl = `/agent?conversation=${seed.conversations.ctxFixedActions.conversationId}`;
    await Promise.all([page.goto(fixedUrl), page2.goto(fixedUrl)]);

    const btn1 = page.getByRole("button", { name: "Complete race task" });
    const btn2 = page2.getByRole("button", { name: "Complete race task" });
    await expect(btn1).toBeEnabled();
    await expect(btn2).toBeEnabled();

    const [res1, res2] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes("/actions") && r.request().method() === "POST",
      ),
      page2.waitForResponse(
        (r) => r.url().includes("/actions") && r.request().method() === "POST",
      ),
      btn1.click(),
      btn2.click(),
    ]);
    // Exactly one succeeds (200) and the competing UUID gets rejected (409)
    expect([res1.status(), res2.status()].sort()).toEqual([200, 409]);
    await expect(btn1).toBeDisabled();
    await expect(btn2).toBeDisabled();

    const raceTask = await (
      await request.get(
        `${seed.baseUrl}/api/tasks/${seed.tasks.ctxRaceTaskId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      )
    ).json();
    expect(raceTask.status).toBe("completed");
    await ctx2.close();

    // 2) Lost response after real commit + exact retry + reload hydration
    let droppedOnce = false;
    const reqIds: string[] = [];
    await page.route("**/actions", async (route) => {
      const payload = route.request().postDataJSON() as { requestId: string };
      reqIds.push(payload.requestId);
      if (!droppedOnce) {
        droppedOnce = true;
        await route.fetch();
        return route.abort("failed");
      }
      return route.continue();
    });

    const completeBtn = page.getByRole("button", { name: "Complete v3 task" });
    await expect(completeBtn).toBeEnabled();
    await completeBtn.click();
    const retryExactBtn = page.getByRole("button", {
      name: "Retry exact request",
    });
    await expect(retryExactBtn).toBeVisible();
    await retryExactBtn.click();
    await expect(completeBtn).toBeDisabled();
    expect(reqIds).toHaveLength(2);
    expect(reqIds[1]).toBe(reqIds[0]);

    // History reload hydrates committed resolution
    await page.unroute("**/actions");
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Complete v3 task" }),
    ).toBeDisabled();

    // 3) Temporary flag-off toggle: untouched ready v3 falls back to text, then restore flag
    try {
      const offRes = await request.post(
        `${seed.baseUrl}/__fixture/contextual-flag`,
        {
          headers: {
            "x-orbit-fixture-secret": credential,
            "Content-Type": "application/json",
          },
          data: { enabled: false },
        },
      );
      expect(offRes.ok()).toBeTruthy();

      await page.goto(
        `/agent?conversation=${seed.conversations.ctxFlagOff.conversationId}`,
      );
      await expect(
        page.getByText("Edit Flag-off toggle target.", { exact: false }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Save flag task" }),
      ).toHaveCount(0);
    } finally {
      await request.post(`${seed.baseUrl}/__fixture/contextual-flag`, {
        headers: {
          "x-orbit-fixture-secret": credential,
          "Content-Type": "application/json",
        },
        data: { enabled: true },
      });
    }
  });

  test("A6 responsive, V1/V2, light/dark, and EN/VI matrix with representative screenshots", async ({
    page,
  }) => {
    const matrixCases: Array<{
      name: string;
      uiVersion: "v1" | "v2";
      theme: "light" | "dark";
      lang: "en" | "vi";
      width: number;
      height: number;
    }> = [
      {
        name: "a6-v1-light-en-1440",
        uiVersion: "v1",
        theme: "light",
        lang: "en",
        width: 1440,
        height: 900,
      },
      {
        name: "a6-v2-dark-vi-768",
        uiVersion: "v2",
        theme: "dark",
        lang: "vi",
        width: 768,
        height: 1024,
      },
      {
        name: "a6-v2-light-vi-390",
        uiVersion: "v2",
        theme: "light",
        lang: "vi",
        width: 390,
        height: 844,
      },
      {
        name: "a6-v1-dark-en-320",
        uiVersion: "v1",
        theme: "dark",
        lang: "en",
        width: 320,
        height: 640,
      },
    ];

    for (const c of matrixCases) {
      await page.setViewportSize({ width: c.width, height: c.height });
      await page.addInitScript(
        ({ authToken, userObj, uiVersion, theme, lang }) => {
          localStorage.setItem("token", authToken);
          localStorage.setItem("user", JSON.stringify(userObj));
          localStorage.setItem("orbit.ui-version", uiVersion);
          localStorage.setItem("orbit-theme", theme);
          localStorage.setItem("orbit.language", lang);
        },
        {
          authToken: token,
          userObj: primaryUser,
          uiVersion: c.uiVersion,
          theme: c.theme,
          lang: c.lang,
        },
      );
      const routeBase = c.uiVersion === "v2" ? "/v2/agents" : "/agent";
      await page.goto(
        `${routeBase}?conversation=${seed.conversations.ctxTaskCreate.conversationId}`,
      );
      await expect(page.getByLabel("Task title")).toBeVisible();
      const createBtn = page.getByRole("button", {
        name: "Create task",
        exact: true,
      });
      await expect(createBtn).toBeVisible();
      const box = await createBtn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      const noHorizontalOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      );
      expect(noHorizontalOverflow, `overflow on ${c.name}`).toBe(true);
      await page.screenshot({
        path: `${SCREENSHOT_DIR}/${c.name}.png`,
      });
    }
  });
});
