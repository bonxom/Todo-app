import { test, expect, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";

interface SavedHarness {
  token?: string;
  user?: {
    _id: string;
    email: string;
    name: string;
    role: string;
  };
  port?: number;
  providerPort?: number;
}

let savedHarness: SavedHarness = {};
if (existsSync("/tmp/orbit_agent_browser_harness.json")) {
  try {
    savedHarness = JSON.parse(
      readFileSync("/tmp/orbit_agent_browser_harness.json", "utf-8"),
    ) as SavedHarness;
  } catch {
    // ignore invalid file
  }
}

const token = process.env.ORBIT_AGENT_BROWSER_TOKEN || savedHarness.token;
const serverUrl =
  process.env.VITE_SERVER_URL ||
  (savedHarness.port
    ? `http://127.0.0.1:${savedHarness.port}`
    : "http://127.0.0.1:3011");
const providerUrl =
  process.env.ORBIT_FAKE_PROVIDER_URL ||
  (savedHarness.providerPort
    ? `http://127.0.0.1:${savedHarness.providerPort}`
    : "");
const requireHarness = process.env.ORBIT_REQUIRE_A3_HARNESS === "1";

const user = (process.env.ORBIT_AGENT_BROWSER_USER
  ? JSON.parse(process.env.ORBIT_AGENT_BROWSER_USER)
  : savedHarness.user) || {
  _id: "seeded-user",
  email: "user@example.test",
  name: "Seeded User",
  role: "USER",
};

async function setupRouteAndInit(
  page: Page,
  options: {
    uiVersion?: "v1" | "v2";
    theme?: "light" | "dark";
    lang?: "en" | "vi";
    customToken?: string;
    customUser?: typeof user;
  } = {},
) {
  const {
    uiVersion = "v1",
    theme = "light",
    lang = "en",
    customToken = token!,
    customUser = user,
  } = options;

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/")) {
      const targetUrl = new URL(url.pathname + url.search, serverUrl);
      return route.continue({ url: targetUrl.href });
    }
    return route.continue();
  });

  await page.addInitScript(
    ({ authToken, authUser, version, selectedTheme, selectedLang }) => {
      localStorage.clear();
      localStorage.setItem("token", authToken);
      localStorage.setItem("user", JSON.stringify(authUser));
      localStorage.setItem("orbit-theme", selectedTheme);
      localStorage.setItem("orbit.language", selectedLang);
      localStorage.setItem("orbit.ui-version", version);
    },
    {
      authToken: customToken,
      authUser: customUser,
      version: uiVersion,
      selectedTheme: theme,
      selectedLang: lang,
    },
  );
}

async function ensureMode(
  chatContainer: ReturnType<Page["locator"]>,
  mode: "ask" | "auto",
) {
  let toggle = chatContainer.getByRole("button", { name: /Agent mode/i });
  if (!(await toggle.isVisible())) {
    await chatContainer
      .getByRole("button", { name: /Expand options|Mở rộng tùy chọn/ })
      .click();
    toggle = chatContainer.getByRole("button", { name: /Agent mode/i });
  }
  const wantPressed = mode === "ask" ? "true" : "false";
  if ((await toggle.getAttribute("aria-pressed")) !== wantPressed) {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-pressed", wantPressed);
}

async function assertClarificationLayout(
  page: Page,
  container: ReturnType<Page["locator"]>,
  groupLabel: RegExp | string,
) {
  const noOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
  expect(noOverflow).toBe(true);

  const radiogroup = container.getByRole("radiogroup", { name: groupLabel });
  await expect(radiogroup).toBeVisible();
  const radios = radiogroup.getByRole("radio");
  expect(await radios.count()).toBeGreaterThan(0);

  const actionButtons = container.getByRole("button", {
    name: /Send answer|Confirm|Cancel|Change request|Gửi câu trả lời|Hủy|Đổi yêu cầu/i,
  });
  const count = await actionButtons.count();
  expect(count).toBeGreaterThanOrEqual(2);

  for (let i = 0; i < count; i += 1) {
    const truncated = await actionButtons.nth(i).evaluate((el) => {
      const style = window.getComputedStyle(el);
      return (
        style.textOverflow === "ellipsis" || el.scrollWidth > el.clientWidth + 2
      );
    });
    expect(truncated).toBe(false);
  }
}

function captureScreenshot(page: Page, name: string) {
  return page.screenshot({
    path: test.info().outputPath(`${name}.png`),
    fullPage: false,
  });
}

test.describe("Live Agent Compact Clarification & Explicit Reply Mode (A3)", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(() => {
    if (!token || !providerUrl) {
      if (requireHarness) {
        throw new Error(
          "ORBIT_REQUIRE_A3_HARNESS=1 requires running agentTaskCreationBrowserHarness.ts with providerPort.",
        );
      }
      test.skip(true, "A3 live browser harness not running");
    }
  });

  test("one-click option answer, explicit custom reply mode, and normal-mode reload default", async ({
    page,
    request,
  }) => {
    await request.post(`${providerUrl}/__test/reset`);
    const turnBodies: Array<Record<string, unknown>> = [];
    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await page.route("**/api/ai/conversations/*/turns", async (route) => {
      if (route.request().method() === "POST") {
        turnBodies.push(
          route.request().postDataJSON() as Record<string, unknown>,
        );
      }
      await route.fallback();
    });

    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Open assistant" }).click();
    const chat = page.getByRole("region", { name: "Assistant chat" });
    await chat.getByRole("button", { name: "New chat", exact: true }).click();
    await ensureMode(chat, "auto");

    const composer = chat.getByRole("textbox", { name: "Message" });
    await composer.fill("A3: Ask study duration");
    await chat.getByRole("button", { name: "Send message" }).click();

    await expect(
      chat.getByRole("radiogroup", {
        name: "How many weeks should the study plan cover?",
      }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      chat.getByRole("radio", { name: /Four weeks/i }),
    ).toBeVisible();
    await expect(
      chat.getByText("Balanced pace with weekly practice."),
    ).toBeVisible();
    await expect(
      chat.getByRole("button", { name: "Send answer" }),
    ).toBeVisible();
    await expect(chat.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(
      chat.getByRole("button", { name: "Change request" }),
    ).toBeVisible();
    await captureScreenshot(page, "a3-v1-dashboard-normal-en-1440");

    // 1. Radio option + Send answer submits once and resolves into summary + single user message
    await chat.getByRole("radio", { name: /Four weeks/i }).check();
    await chat.getByRole("button", { name: "Send answer" }).click();
    await expect(
      chat.getByText("Structured 4-week study plan ready."),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      chat
        .locator(".chat-message--user")
        .getByText("Four weeks", { exact: true }),
    ).toHaveCount(1);
    const optionSummary = chat
      .locator("summary")
      .filter({ hasText: "Four weeks" });
    await expect(optionSummary).toBeVisible();
    await optionSummary.click();
    await expect(
      chat.getByText("Balanced pace with weekly practice."),
    ).toBeVisible();
    expect(turnBodies).toHaveLength(2);
    expect(turnBodies[1]).toMatchObject({
      userInput: "Four weeks",
      selection: { optionId: "four" },
    });

    // 2. Ask duration again -> inline Write my own answer -> "Six weeks" -> reload restores normal composer
    await composer.fill("A3: Ask study duration");
    await chat.getByRole("button", { name: "Send message" }).click();
    await expect(
      chat.getByRole("radio", { name: /Write my own answer/i }),
    ).toBeVisible({ timeout: 15000 });

    await chat.getByRole("radio", { name: /Write my own answer/i }).click();
    const customAnswerBox = chat.getByRole("textbox", { name: "Your answer" });
    await expect(customAnswerBox).toBeFocused();
    await captureScreenshot(page, "a3-v1-dashboard-custom-inline-en-1440");

    await customAnswerBox.fill("Six weeks");
    await chat.getByRole("button", { name: "Send answer" }).click();
    await expect(
      chat.getByText("Structured custom plan ready for: Six weeks."),
    ).toBeVisible({ timeout: 15000 });
    expect(turnBodies[3]).toMatchObject({
      userInput: "Six weeks",
      selection: { customAnswer: "Six weeks" },
    });
    await expect(chat.getByText("Your answer:")).toBeVisible();
    await expect(chat.getByRole("textbox", { name: "Message" })).toBeVisible();

    // Reload stays in normal mode and preserves resolved history
    await page.reload();
    await page.getByRole("button", { name: "Open assistant" }).click();
    const reloadedChat = page.getByRole("region", { name: "Assistant chat" });
    await expect(
      reloadedChat.getByText("Structured custom plan ready for: Six weeks."),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      reloadedChat.getByRole("button", { name: "← Back to question" }),
    ).toHaveCount(0);
  });

  test("supersedes pending duration question with Docker via Change request and preserves draft across Back to question", async ({
    page,
    request,
  }) => {
    await request.post(`${providerUrl}/__test/reset`);
    const tasksRespBefore = await request.get(`${serverUrl}/api/tasks`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const tasksBefore = ((await tasksRespBefore.json()).data ?? []).length;

    const turnBodies: Array<Record<string, unknown>> = [];
    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await page.route("**/api/ai/conversations/*/turns", async (route) => {
      if (route.request().method() === "POST") {
        turnBodies.push(
          route.request().postDataJSON() as Record<string, unknown>,
        );
      }
      await route.fallback();
    });

    await page.goto("/agent");
    const main = page.getByRole("region", { name: "Agent conversation" });
    const composer = main.getByRole("textbox", { name: "Message" });
    await composer.fill("A3: Ask study duration");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByRole("button", { name: "Change request" }),
    ).toBeVisible({ timeout: 15000 });

    // Enter Change request composer, type Docker request, switch back locally without sending, then return
    await main.getByRole("button", { name: "Change request" }).click();
    await expect(
      main.getByRole("button", { name: "Skip question" }),
    ).toBeVisible();
    await composer.fill("Never mind, explain Docker");
    const requestsBeforeExit = await (
      await request.get(`${providerUrl}/__test/requests`)
    ).json();
    await main.getByRole("button", { name: "← Back to question" }).click();
    await expect(
      main.getByRole("button", { name: "Send answer" }),
    ).toBeVisible();
    await main.getByRole("button", { name: "Change request" }).click();
    await expect(composer).toHaveValue("Never mind, explain Docker");
    await expect(composer).toBeFocused();
    const requestsAfterExit = await (
      await request.get(`${providerUrl}/__test/requests`)
    ).json();
    expect(requestsAfterExit.requests.length).toBe(
      requestsBeforeExit.requests.length,
    );

    // Explicitly submit ordinary message -> supersedes old question and answers Docker cleanly
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByText(
        "Docker packages applications and dependencies into isolated containers.",
      ),
    ).toBeVisible({ timeout: 15000 });
    expect(turnBodies[1]).not.toHaveProperty("selection");
    await expect(
      main.locator("summary").filter({ hasText: /Cancelled/i }),
    ).toBeVisible();

    const providerReqs = (
      await (await request.get(`${providerUrl}/__test/requests`)).json()
    ).requests as Array<{
      userText?: string;
      hasAnsweredClarification?: boolean;
      hasApprovedInteraction?: boolean;
    }>;
    const dockerReq = providerReqs.find(
      (r) => r.userText === "Never mind, explain Docker",
    );
    expect(dockerReq).toBeDefined();
    expect(dockerReq?.hasAnsweredClarification).toBe(false);
    expect(dockerReq?.hasApprovedInteraction).toBe(false);

    const tasksRespAfter = await request.get(`${serverUrl}/api/tasks`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const tasksAfter = ((await tasksRespAfter.json()).data ?? []).length;
    expect(tasksAfter).toBe(tasksBefore);
  });

  test("handles allowCustomAnswer=false and legacy confirmation while keeping normal composer reachable", async ({
    page,
    request,
  }) => {
    await request.post(`${providerUrl}/__test/reset`);
    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });

    await page.goto("/agent");
    const main = page.getByRole("region", { name: "Agent conversation" });
    const composer = main.getByRole("textbox", { name: "Message" });

    // 1. allowCustomAnswer=false removes inline custom radio, keeps Change request escape reachable
    await composer.fill("A3: Ask fixed choice");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByRole("radio", { name: /Option Alpha/i }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      main.getByRole("radio", { name: /Write my own answer/i }),
    ).toHaveCount(0);
    await expect(
      main.getByRole("button", { name: "Change request" }),
    ).toBeVisible();

    // 2. Seed a real legacy kind="confirmation" turn in MongoDB and open it
    const seedResp = await request.post(
      `${providerUrl}/__test/seed-confirmation`,
      {
        data: {
          question: "Confirm deleting 2 legacy items?",
        },
      },
    );
    expect(seedResp.ok()).toBeTruthy();
    const { conversationId } = (await seedResp.json()) as {
      conversationId: string;
    };

    await page.goto(`/agent?conversation=${conversationId}`);
    await expect(
      main.getByText("Confirm deleting 2 legacy items?"),
    ).toBeVisible({ timeout: 15000 });
    await expect(main.getByRole("button", { name: "Confirm" })).toBeVisible();
    await expect(main.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(
      main.getByRole("button", { name: "Change request" }),
    ).toBeVisible();

    // Supersede confirmation via Change request with ordinary Docker request without granting approval
    await main.getByRole("button", { name: "Change request" }).click();
    await main
      .getByRole("textbox", { name: "Message" })
      .fill("Never mind, explain Docker");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByText(
        "Docker packages applications and dependencies into isolated containers.",
      ),
    ).toBeVisible({ timeout: 15000 });

    const providerReqs = (
      await (await request.get(`${providerUrl}/__test/requests`)).json()
    ).requests as Array<{
      userText?: string;
      hasApprovedInteraction?: boolean;
    }>;
    const dockerReq = providerReqs.find(
      (r) => r.userText === "Never mind, explain Docker",
    );
    expect(dockerReq?.hasApprovedInteraction).toBe(false);
  });

  test("recovers from two-tab 409 AI_0010 conflict preserving draft and retries uncertain admission with frozen selection", async ({
    page,
    context,
    request,
  }) => {
    await request.post(`${providerUrl}/__test/reset`);
    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });

    await page.goto("/agent");
    const main = page.getByRole("region", { name: "Agent conversation" });
    const composer = main.getByRole("textbox", { name: "Message" });
    await composer.fill("A3: Ask study duration");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByRole("radio", { name: /Write my own answer/i }),
    ).toBeVisible({ timeout: 15000 });

    const convId = new URL(page.url()).searchParams.get("conversation");
    expect(convId).toBeTruthy();

    // Tab A selects custom radio and drafts a custom answer inline
    await main.getByRole("radio", { name: /Write my own answer/i }).click();
    await main.getByRole("textbox", { name: "Your answer" }).fill("Six weeks");

    // Tab B supersedes the same question first via Change request
    const tabB = await context.newPage();
    await setupRouteAndInit(tabB, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await tabB.goto(`/agent?conversation=${convId}`);
    const tabBMain = tabB.getByRole("region", { name: "Agent conversation" });
    await expect(
      tabBMain.getByRole("radio", { name: /Four weeks/i }),
    ).toBeVisible({ timeout: 15000 });
    await tabBMain.getByRole("button", { name: "Change request" }).click();
    await tabBMain
      .getByRole("textbox", { name: "Message" })
      .fill("Never mind, explain Docker");
    await tabBMain.getByRole("button", { name: "Send message" }).click();
    await expect(
      tabBMain.getByText(
        "Docker packages applications and dependencies into isolated containers.",
      ),
    ).toBeVisible({ timeout: 15000 });
    await tabB.close();

    // Tab A submits stale custom answer -> real 409 AI_0010 -> draft kept in composer, notice shown, no auto-resend
    let turnPostCount = 0;
    const countPosts = async (route: import("@playwright/test").Route) => {
      if (route.request().method() === "POST") turnPostCount += 1;
      await route.fallback();
    };
    await page.route("**/api/ai/conversations/*/turns", countPosts);
    await main.getByRole("button", { name: "Send answer" }).click();

    await expect(
      main.getByText(
        "This question changed. Your draft is kept; choose how to send it.",
      ),
    ).toBeVisible({ timeout: 15000 });
    await captureScreenshot(page, "a3-v1-agent-conflict-en-1440");
    await expect(composer).toHaveValue("Six weeks");
    expect(turnPostCount).toBe(1);
    await page.unroute("**/api/ai/conversations/*/turns", countPosts);

    // Uncertain admission: open new question, drop first POST response, retry exact selection/requestId
    await composer.fill("A3: Ask study duration");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByRole("radio", { name: /Write my own answer/i }),
    ).toBeVisible({ timeout: 15000 });
    await main.getByRole("radio", { name: /Write my own answer/i }).click();
    await main.getByRole("textbox", { name: "Your answer" }).fill("Six weeks");

    const retryBodies: Array<Record<string, unknown>> = [];
    let dropFirst = true;
    const dropOnce = async (route: import("@playwright/test").Route) => {
      if (route.request().method() === "POST") {
        retryBodies.push(
          route.request().postDataJSON() as Record<string, unknown>,
        );
        if (dropFirst) {
          dropFirst = false;
          return route.abort("failed");
        }
      }
      await route.fallback();
    };
    await page.route("**/api/ai/conversations/*/turns", dropOnce);
    await main.getByRole("button", { name: "Send answer" }).click();

    await expect(
      main.getByRole("button", { name: "Retry message" }),
    ).toBeVisible({
      timeout: 15000,
    });
    // During uncertain retry, frozen selection is held and Change request / Send answer stay locked until Retry completes
    await expect(main.getByText(/Your answer:/)).toBeVisible();
    await expect(
      main.getByRole("button", { name: "Change request" }),
    ).toBeDisabled();

    // Retry replays exact original requestId & customAnswer selection
    await main.getByRole("button", { name: "Retry message" }).click();
    await expect(
      main.getByText("Structured custom plan ready for: Six weeks."),
    ).toBeVisible({ timeout: 15000 });
    expect(retryBodies).toHaveLength(2);
    expect(retryBodies[1]).toEqual(retryBodies[0]);
    expect(retryBodies[1]).toMatchObject({
      userInput: "Six weeks",
      selection: { customAnswer: "Six weeks" },
    });
    await page.unroute("**/api/ai/conversations/*/turns", dropOnce);
  });

  test("preserves draft files/skill on option click, uploads attachments in custom reply, handles upload failure and dirty guard", async ({
    page,
    request,
  }) => {
    await request.post(`${providerUrl}/__test/reset`);
    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });

    await page.goto("/agent");
    const main = page.getByRole("region", { name: "Agent conversation" });
    const composer = main.getByRole("textbox", { name: "Message" });

    await composer.fill("A3: Ask study duration");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(main.getByRole("radio", { name: /Four weeks/i })).toBeVisible({
      timeout: 15000,
    });

    // Prepare draft text, file, and /gym skill in Change request mode, then return and answer card option
    await main.getByRole("button", { name: "Change request" }).click();
    await composer.fill("/gym");
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Remove skill gym")).toBeVisible();
    await main
      .locator('input[type="file"][aria-label="Choose files"]')
      .setInputFiles({
        name: "notes.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("Study notes"),
      });
    await composer.fill("Independent draft");

    // Answering docked clarification does NOT consume composer draft, file, or skill
    await main.getByRole("button", { name: "← Back to question" }).click();
    await main.getByRole("radio", { name: /Four weeks/i }).check();
    await main.getByRole("button", { name: "Send answer" }).click();
    await expect(
      main.getByText("Structured 4-week study plan ready."),
    ).toBeVisible({ timeout: 15000 });
    await expect(composer).toHaveValue("Independent draft");
    await expect(main.getByText("notes.txt")).toBeVisible();
    await expect(page.getByLabel("Remove skill gym")).toBeVisible();

    // Open another duration question in a fresh conversation and test failed upload -> keeps draft & question pending -> then succeed
    await page
      .getByRole("button", { name: "New conversation", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page
      .getByRole("button", { name: "Discard changes", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(main.getByText("notes.txt")).toHaveCount(0);
    await expect(composer).toHaveValue("");
    await expect(page.getByLabel("Remove skill gym")).toHaveCount(0);
    await composer.fill("A3: Ask study duration");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByRole("button", { name: "Change request" }),
    ).toBeVisible({ timeout: 15000 });

    await main.getByRole("button", { name: "Change request" }).click();
    await composer.fill("/gym");
    await page.keyboard.press("Enter");
    await main
      .locator('input[type="file"][aria-label="Choose files"]')
      .setInputFiles({
        name: "schedule.txt",
        mimeType: "text/plain",
        buffer: Buffer.from("6 weeks plan"),
      });
    await composer.fill("Six weeks");

    let failUploadOnce = true;
    await page.route("**/api/ai/conversations/*/attachments", async (route) => {
      if (failUploadOnce) {
        failUploadOnce = false;
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ message: "Upload unavailable" }),
        });
      }
      await route.fallback();
    });

    await main.getByRole("button", { name: "Send message" }).click();
    await expect(main.getByText("Upload unavailable")).toBeVisible({
      timeout: 10000,
    });
    await expect(composer).toHaveValue("Six weeks");
    await expect(main.getByText("schedule.txt")).toBeVisible();
    await expect(
      main.getByRole("button", { name: "← Back to question" }),
    ).toBeVisible();

    // Retry submit succeeds with formatted skill & uploaded file
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByText(
        "Ordinary chat overview ready for: [Skill: gym] Six weeks.",
      ),
    ).toBeVisible({ timeout: 15000 });
    await expect(composer).toHaveValue("");
    await expect(
      main.getByRole("button", { name: "Download schedule.txt" }),
    ).toBeVisible();
    await expect(
      main.getByRole("button", { name: "Remove schedule.txt" }),
    ).toHaveCount(0);

    // Dirty proposal guard prevents answering docked clarification until user accepts discard
    await ensureMode(main, "ask");
    await composer.fill("Lên kế hoạch dự án và đánh dấu khảo sát hoàn thành");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(main.getByText("Khảo sát yêu cầu khách hàng")).toBeVisible({
      timeout: 15000,
    });
    await main.getByRole("button", { name: "Edit task" }).first().click();
    await main
      .getByRole("textbox", { name: "Task 1 title" })
      .fill("Dirty edited task");

    await composer.fill("A3: Ask study duration");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(main.getByRole("radio", { name: /Four weeks/i })).toBeVisible({
      timeout: 15000,
    });

    await main.getByRole("radio", { name: /Four weeks/i }).check();
    await main.getByRole("button", { name: "Send answer" }).click();
    const discardDialog = page.getByRole("dialog");
    await expect(discardDialog).toBeVisible();
    await discardDialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(discardDialog).toHaveCount(0);
    await expect(
      main.getByRole("radio", { name: /Four weeks/i }),
    ).toBeVisible();
  });

  test("supports drawer/full-page transition, account isolation, V1/V2, EN/VI, light/dark, keyboard, and 320-1440px", async ({
    page,
    context,
    request,
  }) => {
    await request.post(`${providerUrl}/__test/reset`);

    // 1. V2 mobile 320px dark Vietnamese drawer & full-page transition
    await page.setViewportSize({ width: 320, height: 640 });
    await setupRouteAndInit(page, {
      uiVersion: "v2",
      theme: "dark",
      lang: "vi",
    });
    await page.goto("/v2/dashboard");
    await page.locator('[data-testid="v2-assistant-trigger"]').click();
    const viDrawer = page.locator('[data-testid="v2-assistant-panel"]');
    await viDrawer
      .getByRole("button", { name: /Chat mới|Trò chuyện mới|New chat/i })
      .click();
    const viComposer = viDrawer.getByRole("textbox", { name: "Tin nhắn" });
    await viComposer.fill("A3: Hỏi thời lượng học");
    await viDrawer.getByRole("button", { name: "Gửi tin nhắn" }).click();

    await expect(
      viDrawer.getByRole("radiogroup", {
        name: "Bạn muốn lập kế hoạch học trong bao lâu?",
      }),
    ).toBeVisible({ timeout: 15000 });
    await assertClarificationLayout(
      page,
      viDrawer,
      "Bạn muốn lập kế hoạch học trong bao lâu?",
    );
    await captureScreenshot(page, "a3-v2-drawer-dark-vi-320");

    // Enter Change request mode, type draft, then Open in Agent (drawer -> full-page transition preserves draft & question)
    await viDrawer.getByRole("button", { name: "Đổi yêu cầu" }).click();
    await viComposer.fill("Sáu tuần linh hoạt");
    await viDrawer.getByRole("button", { name: /Mở trong|Open in/i }).click();
    const viPageChat = page.getByRole("region", {
      name: "Hội thoại với trợ lý",
    });
    await expect(
      viPageChat.getByRole("button", { name: "Đổi yêu cầu" }),
    ).toBeVisible({ timeout: 15000 });
    await viPageChat.getByRole("button", { name: "Đổi yêu cầu" }).click();
    await expect(
      viPageChat.getByRole("button", { name: "← Trở lại câu hỏi" }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      viPageChat.getByRole("textbox", { name: "Tin nhắn" }),
    ).toHaveValue("Sáu tuần linh hoạt");
    await captureScreenshot(page, "a3-v2-agents-reply-dark-vi-320");

    // 2. V2 tablet 768px light EN + keyboard Space/Enter activation
    await page.setViewportSize({ width: 768, height: 900 });
    await setupRouteAndInit(page, {
      uiVersion: "v2",
      theme: "light",
      lang: "en",
    });
    await page.goto("/v2/agents");
    const enV2Chat = page.getByRole("region", { name: "Agent conversation" });
    const enV2Composer = enV2Chat.getByRole("textbox", { name: "Message" });
    await enV2Composer.fill("A3: Ask study duration");
    await enV2Chat.getByRole("button", { name: "Send message" }).click();
    await expect(
      enV2Chat.getByRole("radiogroup", {
        name: "How many weeks should the study plan cover?",
      }),
    ).toBeVisible({ timeout: 15000 });
    await assertClarificationLayout(
      page,
      enV2Chat,
      "How many weeks should the study plan cover?",
    );
    await captureScreenshot(page, "a3-v2-agents-light-en-768");

    const fourWeeks = enV2Chat.getByRole("radio", { name: /Four weeks/i });
    await fourWeeks.focus();
    await page.keyboard.press("Space");
    await expect(fourWeeks).toBeChecked();
    await enV2Chat.getByRole("button", { name: "Send answer" }).click();
    await expect(
      enV2Chat.getByText("Structured 4-week study plan ready."),
    ).toBeVisible({ timeout: 15000 });
    await captureScreenshot(page, "a3-v2-agents-resolved-light-en-768");

    // 3. V1 mobile 390px dark EN + account switch isolation
    await page.setViewportSize({ width: 390, height: 844 });
    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "dark",
      lang: "en",
    });
    await page.goto("/agent");
    const v1Chat = page.getByRole("region", { name: "Agent conversation" });
    await v1Chat
      .getByRole("textbox", { name: "Message" })
      .fill("A3: Ask study duration");
    await v1Chat.getByRole("button", { name: "Send message" }).click();
    await expect(
      v1Chat.getByRole("radiogroup", {
        name: "How many weeks should the study plan cover?",
      }),
    ).toBeVisible({ timeout: 15000 });
    await assertClarificationLayout(
      page,
      v1Chat,
      "How many weeks should the study plan cover?",
    );
    await captureScreenshot(page, "a3-v1-agent-dark-en-390");

    const convId = new URL(page.url()).searchParams.get("conversation");
    const secondEmail = `a3-user2-${Date.now()}@example.test`;
    const regResp = await request.post(`${serverUrl}/api/auth/register`, {
      data: {
        name: "Second User",
        email: secondEmail,
        password: "Password123!",
        dob: "1995-01-01",
      },
    });
    expect(regResp.ok()).toBeTruthy();
    const loginResp = await request.post(`${serverUrl}/api/auth/login`, {
      data: { email: secondEmail, password: "Password123!" },
    });
    expect(loginResp.ok()).toBeTruthy();
    const loginJson = (await loginResp.json()) as {
      token?: string;
      data?: { token?: string; user?: typeof user };
      user?: typeof user;
    };
    const token2 = loginJson.token ?? loginJson.data?.token;
    const user2 = loginJson.user ?? loginJson.data?.user;

    const user2Page = await context.newPage();
    await setupRouteAndInit(user2Page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
      customToken: token2!,
      customUser: user2 ?? {
        _id: "user-2",
        email: secondEmail,
        name: "Second User",
        role: "USER",
      },
    });
    await user2Page.goto(`/agent?conversation=${convId}`);
    await expect(
      user2Page
        .getByRole("region", { name: "Agent conversation" })
        .getByRole("radio", { name: /Four weeks/i }),
    ).toHaveCount(0);
    await user2Page.close();
  });
});
