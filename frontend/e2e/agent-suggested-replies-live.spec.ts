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
const requireHarness = process.env.ORBIT_REQUIRE_A2_HARNESS === "1";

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

async function gotoFreshAgent(page: Page, url = "/agent") {
  await page.goto(url);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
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

async function assertLayoutAndTargets(
  page: Page,
  container: ReturnType<Page["locator"]>,
) {
  const noOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth + 1,
  );
  expect(noOverflow).toBe(true);

  const buttons = container
    .getByRole("group", { name: /Suggested replies|Tin nhắn gợi ý/ })
    .getByRole("button");
  const count = await buttons.count();
  expect(count).toBeGreaterThan(0);

  for (let i = 0; i < count; i += 1) {
    const box = await buttons.nth(i).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);

    const truncated = await buttons.nth(i).evaluate((el) => {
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

test.describe("Live Agent Suggested Replies (A2)", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(() => {
    if (!token || !providerUrl) {
      if (requireHarness) {
        throw new Error(
          "ORBIT_REQUIRE_A2_HARNESS=1 requires running agentTaskCreationBrowserHarness.ts with providerPort.",
        );
      }
      test.skip(true, "A2 live browser harness not running");
    }
  });

  test("withholds suggestions during streaming, clicks via keyboard Enter with identical /turns body, and persists across reload", async ({
    page,
    request,
  }) => {
    const capResp = await request.get(
      `${serverUrl}/api/ai/conversations/capabilities`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(capResp.ok()).toBeTruthy();
    const caps = (await capResp.json()) as {
      data?: { suggestedReplies?: boolean };
      suggestedReplies?: boolean;
    };
    const enabled = caps.data?.suggestedReplies ?? caps.suggestedReplies;
    test.skip(!enabled, "Requires CHAT_SUGGESTED_REPLIES_ENABLED=true");

    const turnBodies: Array<Record<string, unknown>> = [];
    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await page.route("**/api/ai/conversations/*/turns", async (route) => {
      if (route.request().method() === "POST") {
        const payload = route.request().postDataJSON() as Record<
          string,
          unknown
        >;
        turnBodies.push(payload);
      }
      await route.fallback();
    });

    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Open assistant" }).click();
    const chat = page.getByRole("region", { name: "Assistant chat" });
    await chat.getByRole("button", { name: "New chat", exact: true }).click();
    await ensureMode(chat, "auto");

    // Hold fake provider so processing stays active while we inspect the DOM
    await request.post(`${providerUrl}/__test/hold`);

    const composer = chat.getByRole("textbox", { name: "Message" });
    await composer.fill("A2: Explain Redis vs MongoDB");
    await chat.getByRole("button", { name: "Send message" }).click();

    await expect(
      chat.getByRole("button", { name: /Stop|Stopping/ }),
    ).toBeVisible();
    await expect(
      chat.getByRole("group", { name: "Suggested replies" }),
    ).toHaveCount(0);

    await request.post(`${providerUrl}/__test/release`);

    await expect(
      chat.getByText("Redis runs in memory while MongoDB stores documents."),
    ).toBeVisible({ timeout: 15000 });
    const group = chat.getByRole("group", { name: "Suggested replies" });
    await expect(group).toBeVisible();

    const firstBubble = group.getByRole("button", {
      name: "Compare Redis persistence options",
      exact: true,
    });
    await expect(firstBubble).toBeVisible();
    await captureScreenshot(page, "a2-v1-dashboard-light-en-1440");

    // Send exact visible text via keyboard Enter
    await firstBubble.focus();
    await page.keyboard.press("Enter");

    await expect(
      chat.getByText(
        "Redis offers RDB snapshots and AOF append-only logs for durability.",
      ),
    ).toBeVisible({ timeout: 15000 });

    // Verify typed turn and bubble turn share exact schema (no selection/approval metadata)
    expect(turnBodies).toHaveLength(2);
    expect(Object.keys(turnBodies[1]).sort()).toEqual(
      Object.keys(turnBodies[0]).sort(),
    );
    expect(turnBodies[1].userInput).toBe("Compare Redis persistence options");
    expect(turnBodies[1].requestId).not.toBe(turnBodies[0].requestId);
    expect(turnBodies[1]).not.toHaveProperty("selection");
    expect(turnBodies[1]).not.toHaveProperty("intent");
    expect(turnBodies[1]).not.toHaveProperty("suggestedReplySelection");

    // Reload preserves only the newest completed answer's suggestions
    await page.reload();
    await page.getByRole("button", { name: "Open assistant" }).click();
    const reloadedChat = page.getByRole("region", { name: "Assistant chat" });
    await expect(
      reloadedChat.getByRole("button", {
        name: "When should I enable AOF fsync?",
        exact: true,
      }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      reloadedChat.getByRole("button", {
        name: "Compare Redis persistence options",
        exact: true,
      }),
    ).toHaveCount(0);
  });

  test("guards double-clicks, rejects 429 cleanly, disables on draft/skill, suppresses on grill_user and Ask proposal", async ({
    page,
    request,
  }) => {
    const capResp = await request.get(
      `${serverUrl}/api/ai/conversations/capabilities`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const caps = (await capResp.json()) as {
      data?: { suggestedReplies?: boolean };
      suggestedReplies?: boolean;
    };
    const enabled = caps.data?.suggestedReplies ?? caps.suggestedReplies;
    test.skip(!enabled, "Requires CHAT_SUGGESTED_REPLIES_ENABLED=true");

    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await gotoFreshAgent(page);

    const main = page.getByRole("region", { name: "Agent conversation" });
    const composer = main.getByRole("textbox", { name: "Message" });
    await expect(composer).toBeVisible();
    await composer.fill("A2: Explain Redis vs MongoDB");
    await main.getByRole("button", { name: "Send message" }).click();

    const group = main.getByRole("group", { name: "Suggested replies" });
    const bubble = group.getByRole("button", {
      name: "Compare Redis persistence options",
      exact: true,
    });
    await expect(bubble).toBeVisible({ timeout: 15000 });
    await captureScreenshot(page, "a2-v1-agent-light-en-1280");

    // Unsent composer draft disables suggestions with explanation and stays intact
    await composer.fill("Unsent user draft");
    await expect(bubble).toBeDisabled();
    await expect(bubble).toHaveAccessibleDescription(
      "Send or clear your current draft before choosing a suggested message.",
    );
    await expect(composer).toHaveValue("Unsent user draft");
    await composer.fill("");
    await expect(bubble).toBeEnabled();

    // Selecting a slash skill disables suggestions cleanly
    await composer.fill("/gym");
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("Remove skill gym")).toBeVisible();
    await expect(bubble).toBeDisabled();
    await page.getByLabel("Remove skill gym").click();
    await expect(bubble).toBeEnabled();

    // Double-click sends at most one request & handles 429 rejection cleanly
    let postCount = 0;
    const reject429Handler = async (
      route: import("@playwright/test").Route,
    ) => {
      if (route.request().method() === "POST") {
        postCount += 1;
        return route.fulfill({
          status: 429,
          contentType: "application/json",
          body: JSON.stringify({
            success: false,
            message: "Too many requests",
          }),
        });
      }
      return route.fallback();
    };
    await page.route("**/api/ai/conversations/*/turns", reject429Handler);

    await bubble.evaluate((el: HTMLButtonElement) => {
      el.click();
      el.click();
    });
    await expect.poll(() => postCount).toBe(1);
    await expect(main.getByRole("alert")).toContainText("Too many requests", {
      timeout: 10000,
    });
    await expect(bubble).toBeDisabled();
    await page.unroute("**/api/ai/conversations/*/turns", reject429Handler);

    // Reload conversation clears pending uncertainty before next send
    await main
      .getByRole("button", { name: "Reload conversation", exact: true })
      .click();
    await expect(
      main.getByRole("button", { name: "Reload conversation" }),
    ).toHaveCount(0);

    // Pending grill_user clarification suppresses suggestions
    await composer.fill("A2: Ambiguous delete request");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(
      main.getByText("Which task would you like me to delete?"),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      main.getByRole("group", { name: "Suggested replies" }),
    ).toHaveCount(0);

    // Ask mode proposal also suppresses suggestions
    await gotoFreshAgent(page);
    await ensureMode(main, "ask");
    await composer.fill("A2: Propose a Redis benchmark task");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(main.getByRole("textbox", { name: /Title/i })).toHaveValue(
      "Benchmark Redis",
      { timeout: 15000 },
    );
    await expect(
      main.getByRole("button", { name: "Apply changes" }),
    ).toBeVisible();
    await expect(
      main.getByRole("group", { name: "Suggested replies" }),
    ).toHaveCount(0);
  });

  test("preserves Ask preview vs Auto commit on bubble click and hides older-page suggestions after before pagination", async ({
    page,
    request,
  }) => {
    const capResp = await request.get(
      `${serverUrl}/api/ai/conversations/capabilities`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const caps = (await capResp.json()) as {
      data?: { suggestedReplies?: boolean };
      suggestedReplies?: boolean;
    };
    const enabled = caps.data?.suggestedReplies ?? caps.suggestedReplies;
    test.skip(!enabled, "Requires CHAT_SUGGESTED_REPLIES_ENABLED=true");

    const countTasks = async (title: string) => {
      const resp = await request.get(`${serverUrl}/api/tasks?pageSize=50`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = (await resp.json()) as {
        tasks?: Array<{ title: string }>;
        data?: Array<{ title: string }>;
      };
      return (json.tasks ?? json.data ?? []).filter((t) => t.title === title)
        .length;
    };
    const beforeCount = await countTasks("Benchmark Redis");
    const beforeV2Count = await countTasks("Benchmark Redis v2");

    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await gotoFreshAgent(page);
    const main = page.getByRole("region", { name: "Agent conversation" });
    await ensureMode(main, "ask");

    const composer = main.getByRole("textbox", { name: "Message" });
    await composer.fill("A2: Explain Redis vs MongoDB");
    await main.getByRole("button", { name: "Send message" }).click();

    const writeBubble = main
      .getByRole("group", { name: "Suggested replies" })
      .getByRole("button", {
        name: "Create a task to benchmark Redis",
        exact: true,
      });
    await expect(writeBubble).toBeVisible({ timeout: 15000 });
    await writeBubble.click();

    // Ask mode produces a proposal preview with zero DB writes, then supports inline edit + apply
    const titleInput = main.getByRole("textbox", { name: /Title/i });
    await expect(titleInput).toHaveValue("Benchmark Redis", {
      timeout: 15000,
    });
    const applyButton = main.getByRole("button", { name: "Apply changes" });
    await expect(applyButton).toBeVisible();
    await expect(
      main.getByRole("group", { name: "Suggested replies" }),
    ).toHaveCount(0);
    await titleInput.fill("Benchmark Redis v2");
    expect(await countTasks("Benchmark Redis")).toBe(beforeCount);
    expect(await countTasks("Benchmark Redis v2")).toBe(beforeV2Count);

    await applyButton.click();
    await expect
      .poll(() => countTasks("Benchmark Redis v2"))
      .toBe(beforeV2Count + 1);
    await page.reload();
    await expect(
      main.getByRole("button", { name: "Apply changes" }),
    ).toBeDisabled({
      timeout: 15000,
    });
    expect(await countTasks("Benchmark Redis v2")).toBe(beforeV2Count + 1);

    // Switch to Auto mode on a new chat and click the same write suggestion
    await gotoFreshAgent(page);
    await ensureMode(main, "auto");
    await composer.fill("A2: Explain Redis vs MongoDB");
    await main.getByRole("button", { name: "Send message" }).click();
    await expect(writeBubble).toBeVisible({ timeout: 15000 });
    await writeBubble.click();

    await expect(main.getByText("Created task Benchmark Redis.")).toBeVisible({
      timeout: 15000,
    });
    await expect
      .poll(() => countTasks("Benchmark Redis"))
      .toBe(beforeCount + 1);

    // Seed > 25 turns in a fresh conversation to exercise `before` pagination
    const convId = crypto.randomUUID();
    const createConvResp = await request.post(
      `${serverUrl}/api/ai/conversations`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { conversationId: convId },
      },
    );
    expect(createConvResp.ok()).toBeTruthy();

    for (let i = 0; i <= 51; i += 1) {
      const userInput =
        i === 0
          ? "A2: Explain Redis vs MongoDB"
          : i === 51
            ? "Compare Redis persistence options"
            : `A2: Quiet ping ${i}`;
      const r = await request.post(
        `${serverUrl}/api/ai/conversations/${convId}/turns`,
        {
          headers: { Authorization: `Bearer ${token}` },
          data: {
            userInput,
            mode: "auto",
            requestId: crypto.randomUUID(),
          },
        },
      );
      expect(r.ok()).toBeTruthy();
      const body = (await r.json()) as {
        data?: { turnId?: string };
        turnId?: string;
      };
      const tid = body.data?.turnId ?? body.turnId;
      await expect
        .poll(async () => {
          const s = await request.get(
            `${serverUrl}/api/ai/conversations/${convId}/turns/${tid}`,
            { headers: { Authorization: `Bearer ${token}` } },
          );
          const sj = (await s.json()) as {
            data?: { status?: string };
            status?: string;
          };
          return sj.data?.status ?? sj.status;
        })
        .toBe("completed");
    }

    await page.goto(`/agent?conversation=${convId}`);
    await expect(
      main
        .getByRole("group", { name: "Suggested replies" })
        .getByRole("button", {
          name: "When should I enable AOF fsync?",
          exact: true,
        }),
    ).toBeVisible({ timeout: 15000 });

    const loadEarlier = main.getByRole("button", {
      name: "Load earlier messages",
    });
    await expect(loadEarlier).toBeVisible();
    await loadEarlier.click();

    // Older turn text loads, but older turn suggestions never reappear
    await expect(
      main
        .getByText("Redis runs in memory while MongoDB stores documents.")
        .first(),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      main
        .getByRole("group", { name: "Suggested replies" })
        .getByRole("button", {
          name: "Compare Redis persistence options",
          exact: true,
        }),
    ).toHaveCount(0);
    await expect(
      main
        .getByRole("group", { name: "Suggested replies" })
        .getByRole("button", {
          name: "When should I enable AOF fsync?",
          exact: true,
        }),
    ).toBeVisible();
  });

  test("withholds suggestions during resultRef hydration, handles multi-tab stale bubble, and clears across account switch", async ({
    page,
    context,
    request,
  }) => {
    const capResp = await request.get(
      `${serverUrl}/api/ai/conversations/capabilities`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const caps = (await capResp.json()) as {
      data?: { suggestedReplies?: boolean };
      suggestedReplies?: boolean;
    };
    const enabled = caps.data?.suggestedReplies ?? caps.suggestedReplies;
    test.skip(!enabled, "Requires CHAT_SUGGESTED_REPLIES_ENABLED=true");

    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });

    // Hold reply hydration fetch until we assert bubbles are withheld
    let releaseReply!: () => void;
    const replyGate = new Promise<void>((resolve) => {
      releaseReply = resolve;
    });
    let replyRequested = false;
    const hydrationHandler = async (
      route: import("@playwright/test").Route,
    ) => {
      const reqUrl = new URL(route.request().url());
      if (
        route.request().method() === "GET" &&
        !reqUrl.pathname.endsWith("/events") &&
        reqUrl.searchParams.has("mode") === false
      ) {
        // Check GET /api/ai/conversations/:convId/turns/:turnId
        const segments = reqUrl.pathname.split("/").filter(Boolean);
        if (segments.length === 6 && segments[4] === "turns") {
          replyRequested = true;
          await replyGate;
        }
      }
      await route.fallback();
    };
    await page.route("**/api/ai/conversations/*/turns/*", hydrationHandler);

    await gotoFreshAgent(page);
    const main = page.getByRole("region", { name: "Agent conversation" });
    const composer = main.getByRole("textbox", { name: "Message" });
    await expect(composer).toBeVisible();
    await composer.fill("A2: Large multi-block reply");
    await main.getByRole("button", { name: "Send message" }).click();

    await expect.poll(() => replyRequested, { timeout: 15000 }).toBe(true);
    await expect(
      main.getByRole("group", { name: "Suggested replies" }),
    ).toHaveCount(0);

    releaseReply();
    await page.unroute("**/api/ai/conversations/*/turns/*", hydrationHandler);
    await expect(
      main
        .getByRole("group", { name: "Suggested replies" })
        .getByRole("button", {
          name: "Summarize Section 2 in 3 bullets",
          exact: true,
        }),
    ).toBeVisible({ timeout: 15000 });

    // Resolve conversation ID reliably so tabB opens the exact same thread
    const latestResp = await request.get(
      `${serverUrl}/api/ai/conversations/latest`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(latestResp.ok()).toBeTruthy();
    const latestJson = (await latestResp.json()) as {
      data?: {
        conversationId?: string;
        id?: string;
        conversation?: { _id?: string; id?: string };
      };
      conversationId?: string;
      id?: string;
    };
    const latestConvId =
      latestJson.data?.conversationId ??
      latestJson.conversationId ??
      latestJson.data?.conversation?._id ??
      latestJson.data?.conversation?.id ??
      latestJson.data?.id ??
      latestJson.id ??
      "";
    expect(latestConvId).toBeTruthy();

    const tabB = await context.newPage();
    await setupRouteAndInit(tabB, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await tabB.goto(`/agent?conversation=${latestConvId}`);
    await tabB
      .getByRole("region", { name: "Agent conversation" })
      .getByRole("textbox", { name: "Message" })
      .fill("A2: Quiet ping 99");
    await tabB
      .getByRole("region", { name: "Agent conversation" })
      .getByRole("button", { name: "Send message" })
      .click();
    await expect(
      tabB
        .getByRole("region", { name: "Agent conversation" })
        .getByText("Ack 99"),
    ).toBeVisible({
      timeout: 15000,
    });
    await tabB.close();

    // Clicking stale bubble in tabA still works as an ordinary user message
    await main
      .getByRole("button", {
        name: "Summarize Section 2 in 3 bullets",
        exact: true,
      })
      .click();
    await expect(main.getByText("Summary of Section 2 ready.")).toBeVisible({
      timeout: 15000,
    });

    // Account switch resets suggestions and does not leak previous user's state
    const secondEmail = `a2-user2-${Date.now()}@example.test`;
    const regResp = await request.post(`${serverUrl}/api/auth/register`, {
      data: {
        name: "Second User",
        email: secondEmail,
        password: "Password123!",
        dob: "1995-01-01",
      },
    });
    expect(regResp.ok()).toBeTruthy();
    const regJson = (await regResp.json()) as {
      token?: string;
      data?: { token?: string; user?: typeof user };
      user?: typeof user;
    };
    let token2 = regJson.token ?? regJson.data?.token;
    let user2 = regJson.user ?? regJson.data?.user;
    if (!token2) {
      const loginResp = await request.post(`${serverUrl}/api/auth/login`, {
        data: { email: secondEmail, password: "Password123!" },
      });
      expect(loginResp.ok()).toBeTruthy();
      const loginJson = (await loginResp.json()) as {
        token?: string;
        accessToken?: string;
        data?: { token?: string; accessToken?: string; user?: typeof user };
        user?: typeof user;
      };
      token2 =
        loginJson.token ??
        loginJson.accessToken ??
        loginJson.data?.token ??
        loginJson.data?.accessToken;
      user2 = loginJson.user ?? loginJson.data?.user ?? user2;
    }
    expect(token2).toBeTruthy();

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
    await user2Page.goto(`/agent?conversation=${latestConvId}`);
    await expect(
      user2Page
        .getByRole("region", { name: "Agent conversation" })
        .getByRole("group", { name: "Suggested replies" }),
    ).toHaveCount(0);
    await user2Page.close();
  });

  test("renders cleanly across V1/V2, light/dark, EN/VI, keyboard Space, and mobile-to-desktop viewports", async ({
    page,
    context,
    request,
  }) => {
    const capResp = await request.get(
      `${serverUrl}/api/ai/conversations/capabilities`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    const caps = (await capResp.json()) as {
      data?: { suggestedReplies?: boolean };
      suggestedReplies?: boolean;
    };
    const enabled = caps.data?.suggestedReplies ?? caps.suggestedReplies;
    test.skip(!enabled, "Requires CHAT_SUGGESTED_REPLIES_ENABLED=true");

    // V2 desktop light VI -> send VI prompt & test Space key
    await setupRouteAndInit(page, {
      uiVersion: "v2",
      theme: "light",
      lang: "vi",
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/v2/agents");
    const v2Main = page.getByRole("region", { name: "Hội thoại với trợ lý" });
    await v2Main
      .getByRole("textbox", { name: "Tin nhắn" })
      .fill("A2: Giải thích Redis và MongoDB");
    await v2Main.getByRole("button", { name: "Gửi tin nhắn" }).click();

    const viBubble = v2Main
      .getByRole("group", { name: "Tin nhắn gợi ý" })
      .getByRole("button", {
        name: "So sánh chi tiết hiệu năng Redis và MongoDB giúp mình nhé",
        exact: true,
      });
    await expect(viBubble).toBeVisible({ timeout: 15000 });
    await assertLayoutAndTargets(page, v2Main);
    await captureScreenshot(page, "a2-v2-agents-light-vi-1440");

    // Keyboard Space activates bubble cleanly
    await viBubble.focus();
    await page.keyboard.press("Space");
    await expect(
      v2Main.getByText(
        "Redis nhanh hơn cho cache RAM, còn MongoDB mạnh về truy vấn tài liệu.",
      ),
    ).toBeVisible({ timeout: 15000 });

    const latestResp = await request.get(
      `${serverUrl}/api/ai/conversations/latest`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const latestJson = (await latestResp.json()) as {
      data?: {
        conversationId?: string;
        id?: string;
        conversation?: { _id?: string; id?: string };
      };
      conversationId?: string;
      id?: string;
    };
    const v2ConvId =
      latestJson.data?.conversationId ??
      latestJson.conversationId ??
      latestJson.data?.conversation?._id ??
      latestJson.data?.conversation?.id ??
      latestJson.data?.id ??
      latestJson.id ??
      "";
    expect(v2ConvId).toBeTruthy();

    // Check 320px, 390px, 768px on V2 Agents dark theme using a fresh dark page
    const darkPage = await context.newPage();
    await setupRouteAndInit(darkPage, {
      uiVersion: "v2",
      theme: "dark",
      lang: "vi",
    });
    const darkMain = darkPage.getByRole("region", {
      name: "Hội thoại với trợ lý",
    });
    await darkPage.goto(`/v2/agents?conversation=${v2ConvId}`);
    for (const width of [768, 390, 320]) {
      await darkPage.setViewportSize({ width, height: 844 });
      await expect(
        darkMain.getByRole("group", { name: "Tin nhắn gợi ý" }),
      ).toBeVisible({ timeout: 15000 });
      await assertLayoutAndTargets(darkPage, darkMain);
      if (width === 390) {
        await captureScreenshot(darkPage, "a2-v2-agents-dark-vi-390");
      }
    }

    // V2 Dashboard drawer at 1440px in dark theme
    await darkPage.setViewportSize({ width: 1440, height: 900 });
    await darkPage.goto("/v2/dashboard");
    await darkPage.getByRole("button", { name: "Mở trợ lý" }).click();
    const v2Drawer = darkPage.locator('[data-testid="v2-assistant-panel"]');
    await expect(
      v2Drawer.getByRole("group", { name: "Tin nhắn gợi ý" }),
    ).toBeVisible({ timeout: 15000 });
    await assertLayoutAndTargets(darkPage, v2Drawer);
    await captureScreenshot(darkPage, "a2-v2-dashboard-dark-vi-1440");
    await darkPage.close();
  });

  test("hides suggested replies and omits suggest_replies tool when flag is disabled", async ({
    page,
    request,
  }) => {
    const capResp = await request.get(
      `${serverUrl}/api/ai/conversations/capabilities`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(capResp.ok()).toBeTruthy();
    const caps = (await capResp.json()) as {
      data?: { suggestedReplies?: boolean };
      suggestedReplies?: boolean;
    };
    const enabled = caps.data?.suggestedReplies ?? caps.suggestedReplies;
    test.skip(
      Boolean(enabled),
      "Requires CHAT_SUGGESTED_REPLIES_ENABLED=false",
    );

    await setupRouteAndInit(page, {
      uiVersion: "v1",
      theme: "light",
      lang: "en",
    });
    await gotoFreshAgent(page);
    const main = page.getByRole("region", { name: "Agent conversation" });
    await main
      .getByRole("textbox", { name: "Message" })
      .fill("A2: Explain Redis vs MongoDB");
    await main.getByRole("button", { name: "Send message" }).click();

    await expect(
      main.getByText("Redis runs in memory while MongoDB stores documents."),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      main.getByRole("group", { name: "Suggested replies" }),
    ).toHaveCount(0);

    const reqResp = await request.get(`${providerUrl}/__test/requests`);
    expect(reqResp.ok()).toBeTruthy();
    const reqLog = (await reqResp.json()) as {
      requests?: Array<{ tools?: Array<{ function?: { name?: string } }> }>;
    };
    for (const r of reqLog.requests ?? []) {
      const names = (r.tools ?? []).map((t) => t.function?.name);
      expect(names).not.toContain("suggest_replies");
    }
  });
});
