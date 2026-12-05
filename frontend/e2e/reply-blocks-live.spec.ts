import { expect, test } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";

const SEED_METADATA_PATH = "/tmp/orbit_ui_action_live_seed.json";
const PROVIDER_FIXTURE_URL = "http://127.0.0.1:4012";
const DEFAULT_TEST_CREDENTIAL = "Orbit-Local-Playwright-Only-Pass#2026";

interface SeedMetadata {
  baseUrl: string;
  dbName: string;
  users: {
    primary: { id: string; email: string };
    foreign: { id: string; email: string };
  };
  tasks: {
    blockTwoTaskId: string;
    [key: string]: string;
  };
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
        taskId: string;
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

test.describe("Live Block-Based Assistant Messages", () => {
  test.skip(
    !seed,
    "Live seed server metadata missing at /tmp/orbit_ui_action_live_seed.json",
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
    await target.click();
  }

  test("preserves ordered text/UI/text/UI/text on reload, completes second-surface task via keyboard, and updates stats", async ({
    page,
    request,
  }) => {
    if (!seed) return;
    const statsBeforeRes = await request.get(`${seed.baseUrl}/api/stats`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const statsBefore = await statsBeforeRes.json();

    await openConversation(page, "08 Blocks Two Surfaces");

    await expect(page.getByText("Block intro paragraph")).toBeVisible();
    await expect(page.getByText("Weekly Block Summary")).toBeVisible();
    await expect(page.getByText("Middle transition text")).toBeVisible();
    const actionBtn = page.getByRole("button", {
      name: "Complete block task",
      exact: true,
    });
    await expect(actionBtn).toBeEnabled();
    await expect(page.getByText("Block closing note")).toBeVisible();

    const orderedCheck = await page.evaluate(() => {
      const content = document.body.textContent ?? "";
      return [
        content.indexOf("Block intro paragraph"),
        content.indexOf("Weekly Block Summary"),
        content.indexOf("Middle transition text"),
        content.indexOf("Complete block task"),
        content.indexOf("Block closing note"),
      ];
    });
    expect(orderedCheck[0]).toBeLessThan(orderedCheck[1]);
    expect(orderedCheck[1]).toBeLessThan(orderedCheck[2]);
    expect(orderedCheck[2]).toBeLessThan(orderedCheck[3]);
    expect(orderedCheck[3]).toBeLessThan(orderedCheck[4]);

    await actionBtn.focus();
    await actionBtn.press("Enter");
    await expect(actionBtn).toBeDisabled();
    await expect(page.getByRole("status")).toContainText(/Completed/i);

    await expect
      .poll(async () => {
        const res = await request.get(
          `${seed.baseUrl}/api/tasks/${seed.tasks.blockTwoTaskId}`,
          { headers: { Authorization: `Bearer ${token}` } },
        );
        return (await res.json()).status;
      })
      .toBe("completed");

    await expect
      .poll(async () => {
        const res = await request.get(`${seed.baseUrl}/api/stats`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return (await res.json()).completedTasks;
      })
      .toBe((statsBefore.completedTasks ?? 0) + 1);

    await page.reload();
    await openConversation(page, "08 Blocks Two Surfaces");
    await expect(page.getByText("Block closing note")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Complete block task", exact: true }),
    ).toBeDisabled();
  });

  test("falls back locally on missing-proposal UI block while keeping sibling blocks visible", async ({
    page,
  }) => {
    await openConversation(page, "09 Blocks Fallback");
    await expect(page.getByText("Sibling text before fallback")).toBeVisible();
    await expect(
      page.getByText("Missing proposal safe fallback text"),
    ).toBeVisible();
    await expect(page.getByText("Weekly Block Summary")).toBeVisible();
  });

  test("saves and confirms proposal inside a block reply and preserves dirty edits across popup/full-page handoff", async ({
    page,
    request,
  }) => {
    await openConversation(page, "10 Blocks Proposal");
    await expect(page.getByText("Proposal intro block")).toBeVisible();

    await page
      .getByRole("button", { name: /Details for/i })
      .first()
      .click();
    const titleInput = page.getByRole("textbox", { name: "Task 1 title" });
    await titleInput.fill("Edited block proposal task");

    // Popup -> full-page handoff preserves draft
    await page.getByRole("button", { name: /Open in Agent/i }).click();
    await expect(page.getByText("Edited block proposal task")).toBeVisible();

    await page.getByRole("button", { name: /Confirm/ }).click();
    await expect(
      page.getByText(/Created 1 task|Created/i).first(),
    ).toBeVisible();

    const listRes = await request.get(
      `${seed!.baseUrl}/api/tasks?search=Edited`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const listBody = await listRes.json();
    expect(
      listBody.data.some(
        (t: { title: string }) => t.title === "Edited block proposal task",
      ),
    ).toBe(true);
  });

  test("renders earlier multi-block reply through history pagination", async ({
    page,
  }) => {
    await openConversation(page, "11 Blocks Paginated");
    const loadEarlierBtn = page.getByRole("button", {
      name: /Load earlier messages/i,
    });
    await expect(loadEarlierBtn).toBeVisible();
    await loadEarlierBtn.click();

    await expect(page.getByText("Earliest page block intro")).toBeVisible();
    await expect(page.getByText("Weekly Block Summary")).toBeVisible();
    await expect(page.getByText("Earliest page block outro")).toBeVisible();
  });

  test("streams live large >16 KiB reply from provider fixture using terminal resultRef and supports retry on snapshot fetch failure", async ({
    page,
    request,
  }) => {
    // Check if provider fixture is available on 4012
    const resetRes = await request
      .post(`${PROVIDER_FIXTURE_URL}/fixtures/reset`, {
        data: { scenario: "large-block" },
      })
      .catch(() => null);
    test.skip(!resetRes || !resetRes.ok(), "Provider fixture 4012 not running");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/agent");

    let liveTurnId = "";
    let liveConversationId = "";
    page.on("response", async (res) => {
      if (
        res.request().method() === "POST" &&
        /\/api\/ai\/conversations\/[^/]+\/turns$/.test(res.url()) &&
        res.status() === 202
      ) {
        const json = (await res.json().catch(() => null)) as {
          data?: { turnId?: string; conversationId?: string };
        } | null;
        if (json?.data?.turnId && json?.data?.conversationId) {
          liveTurnId = json.data.turnId;
          liveConversationId = json.data.conversationId;
        }
      }
    });

    // Fail the first turn snapshot GET to verify recoverable retry without stale controls
    let failedOnce = false;
    await page.route("**/turns/*", async (route) => {
      if (
        route.request().method() === "GET" &&
        !route.request().url().includes("/events") &&
        !failedOnce
      ) {
        failedOnce = true;
        return route.abort("failed");
      }
      return route.continue();
    });

    const input = page.getByRole("textbox", { name: /message/i });
    await input.fill("Generate large multi-block plan");
    await input.press("Enter");

    const retryBtn = page.getByRole("button", {
      name: /Retry loading reply/i,
    });
    await expect(retryBtn).toBeVisible({ timeout: 15_000 });
    await retryBtn.click();

    await expect(page.getByText("Fixture Study Plan")).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByText("Large fixture closing summary."),
    ).toBeVisible();

    expect(liveTurnId).toBeTruthy();
    expect(liveConversationId).toBeTruthy();

    const sseRes = await fetch(
      `${seed!.baseUrl}/api/ai/conversations/${liveConversationId}/turns/${liveTurnId}/events?after=0`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(sseRes.ok).toBe(true);
    const reader = sseRes.body!.getReader();
    const decoder = new TextDecoder();
    let joinedFrames = "";
    while (!joinedFrames.includes("turn.finished")) {
      const { done, value } = await reader.read();
      if (done) break;
      joinedFrames += decoder.decode(value, { stream: true });
    }
    await reader.cancel();

    expect(joinedFrames).toContain("turn.finished");
    expect(joinedFrames).toContain("resultRef");
    for (const line of joinedFrames.split("\n")) {
      if (line.startsWith("data:")) {
        expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(16 * 1024);
      }
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  });
});
