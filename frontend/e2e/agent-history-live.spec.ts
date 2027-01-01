/// <reference types="node" />

import {
  test,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

interface Harness {
  token?: string;
  port?: number;
  providerPort?: number;
  user?: { _id: string; [key: string]: unknown };
}
interface ProviderMessage {
  role?: string;
  content?: unknown;
  tool_calls?: Array<{ id: string; function: { name: string } }>;
  tool_call_id?: string;
}
interface ProviderRequest {
  id?: string;
  kind?: "main" | "summary";
  model?: string;
  stream?: boolean;
  userText?: string;
  messages?: ProviderMessage[];
  toolNames?: string[];
}
interface ConversationDetail {
  data?: {
    conversationId?: string;
    messages?: Array<{
      sender?: string;
      turnStatus?: string;
      terminalReason?: string;
      text?: string;
    }>;
  };
}

const SUMMARY_REUSE_MARKER = "FIXTURE_SUMMARY_REUSE_MARKER";
const STALE_SUMMARY_MARKER = "STALE_SUMMARY_MARKER";
const LOW_PRESSURE_MIDDLE_SENTINEL = "LOW-PRESSURE-MIDDLE-SENTINEL";
const LOW_PRESSURE_TAIL_SENTINEL = "LOW-PRESSURE-TAIL-SENTINEL";
const OLD_MIDDLE_SENTINEL = "OLD-HIGH-PRESSURE-MIDDLE-SENTINEL";
const RECENT_MIDDLE_SENTINEL = "RECENT-HIGH-PRESSURE-MIDDLE-SENTINEL";
const DELETED_DOWNSTREAM_SENTINEL = "DELETED-DOWNSTREAM-SENTINEL";
const PRIVATE_HISTORY_MARKER = "HISTORY_PRIVATE";
const REASONING_SENTINEL = "FIXTURE_REASONING_SENTINEL";
const PROVIDER_SECRET = "FIXTURE_PROVIDER_SECRET";

let saved: Harness = {};
if (existsSync("/tmp/orbit_agent_browser_harness.json")) {
  try {
    saved = JSON.parse(
      readFileSync("/tmp/orbit_agent_browser_harness.json", "utf-8"),
    ) as Harness;
  } catch {
    /* ignore */
  }
}
const token = process.env.ORBIT_AGENT_BROWSER_TOKEN || saved.token;
const serverUrl =
  process.env.VITE_SERVER_URL ||
  (saved.port ? `http://127.0.0.1:${saved.port}` : "http://127.0.0.1:3011");
const providerUrl =
  process.env.ORBIT_FAKE_PROVIDER_URL ||
  (saved.providerPort ? `http://127.0.0.1:${saved.providerPort}` : "");
const hasHarness = Boolean(token && providerUrl);
const user = (process.env.ORBIT_AGENT_BROWSER_USER
  ? JSON.parse(process.env.ORBIT_AGENT_BROWSER_USER)
  : saved.user) || {
  _id: "seeded-user",
  email: "user@example.test",
  name: "Seeded User",
  role: "USER",
};

const fixtureReply = (text: string) => `Fixture reply: ${text}`;
const chatCopy = {
  en: {
    region: "Agent conversation",
    message: "Message",
    send: "Send message",
  },
  vi: {
    region: "Hội thoại với trợ lý",
    message: "Tin nhắn",
    send: "Gửi tin nhắn",
  },
} as const;

async function setupRouteAndInit(page: Page, lang: "en" | "vi" = "en") {
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    return url.pathname.startsWith("/api/")
      ? route.continue({
          url: new URL(url.pathname + url.search, serverUrl).href,
        })
      : route.continue();
  });
  await page.addInitScript(
    ({ authToken, authUser, selectedLang }) => {
      localStorage.clear();
      localStorage.setItem("token", authToken);
      localStorage.setItem("user", JSON.stringify(authUser));
      Object.entries({
        "orbit-theme": "light",
        "orbit.language": selectedLang,
        "orbit.ui-version": "v1",
      }).forEach(([key, value]) => localStorage.setItem(key, value));
    },
    { authToken: token!, authUser: user, selectedLang: lang },
  );
}

async function providerControl(
  request: APIRequestContext,
  path: string,
  data?: Record<string, unknown>,
) {
  const response = await request.post(`${providerUrl}${path}`, {
    data: data ?? {},
  });
  expect(response.ok(), `POST ${path} failed`).toBeTruthy();
  return response;
}

async function providerRequests(request: APIRequestContext, kind?: string) {
  const response = await request.get(`${providerUrl}/__test/requests`);
  expect(response.ok()).toBeTruthy();
  const requests =
    ((await response.json()) as { requests?: ProviderRequest[] }).requests ??
    [];
  return kind ? requests.filter((entry) => entry.kind === kind) : requests;
}

async function seedContext(
  request: APIRequestContext,
  scenario: "low-pressure" | "high-pressure" | "paged-500",
) {
  const response = await providerControl(request, "/__test/seed-context", {
    scenario,
  });
  const body = (await response.json()) as { conversationId?: string };
  expect(body.conversationId).toBeTruthy();
  return body.conversationId!;
}

async function waitForMainRequest(
  request: APIRequestContext,
  userText: string,
) {
  let match: ProviderRequest | undefined;
  await expect
    .poll(
      async () => {
        const requests = await providerRequests(request, "main");
        match = requests.find((entry) => entry.userText === userText);
        return Boolean(match);
      },
      {
        timeout: 30_000,
        message: `Missing main provider request for ${userText}`,
      },
    )
    .toBe(true);
  return match!;
}

function contentText(content: unknown) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) =>
      typeof part === "string"
        ? part
        : part &&
            typeof part === "object" &&
            "text" in part &&
            typeof part.text === "string"
          ? part.text
          : "",
    )
    .join("");
}

function transcriptText(request: ProviderRequest) {
  return (request.messages ?? [])
    .map((message) => contentText(message.content))
    .join("\n");
}

async function openConversation(
  page: Page,
  conversationId: string,
  lang: "en" | "vi" = "en",
) {
  await setupRouteAndInit(page, lang);
  await page.goto(`/agent?conversation=${conversationId}`);
  const labels = chatCopy[lang];
  const main = page.getByRole("region", { name: labels.region });
  await expect(main.getByRole("textbox", { name: labels.message })).toBeVisible(
    {
      timeout: 30_000,
    },
  );
  return main;
}

async function sendAndWait(
  main: Locator,
  text: string,
  reply: string,
  lang: "en" | "vi" = "en",
) {
  const labels = chatCopy[lang];
  const composer = main.getByRole("textbox", { name: labels.message });
  await composer.fill(text);
  await main.getByRole("button", { name: labels.send }).click();
  await expect(main.getByText(reply, { exact: true })).toBeVisible({
    timeout: 30_000,
  });
}

async function createConversation(request: APIRequestContext) {
  const conversationId = randomUUID();
  const response = await request.post(`${serverUrl}/api/ai/conversations`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { conversationId },
  });
  expect(response.ok()).toBeTruthy();
  return conversationId;
}

async function conversationDetail(
  request: APIRequestContext,
  conversationId: string,
): Promise<ConversationDetail> {
  const response = await request.get(
    `${serverUrl}/api/ai/conversations/${conversationId}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as ConversationDetail;
}

async function expectSummaryNotPublic(
  request: APIRequestContext,
  conversationId: string,
  marker: string,
) {
  const detail = await conversationDetail(request, conversationId);
  const serialized = JSON.stringify(detail);
  expect(serialized).not.toContain(marker);
  expect(serialized).not.toContain("contextSummary");
}

test.describe("Live agent adaptive context", () => {
  test.describe.configure({ mode: "default" });

  test.beforeEach(async ({ page }) => {
    if (!hasHarness) {
      if (process.env.ORBIT_REQUIRE_HISTORY_HARNESS === "1") {
        throw new Error(
          "ORBIT_REQUIRE_HISTORY_HARNESS=1 requires running agentTaskCreationBrowserHarness.ts with providerPort.",
        );
      }
      test.skip(true, "History live browser harness not running");
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("shows the intact long answer in the transcript and provider payload below pressure", async ({
    page,
    request,
  }) => {
    await providerControl(request, "/__test/reset");
    const conversationId = await seedContext(request, "low-pressure");
    const main = await openConversation(page, conversationId);
    const transcript = main.locator(".chat-messages");

    await expect(transcript).toContainText(LOW_PRESSURE_MIDDLE_SENTINEL, {
      timeout: 30_000,
    });
    await expect(transcript).toContainText(LOW_PRESSURE_TAIL_SENTINEL);

    const prompt = "Low pressure follow-up";
    await sendAndWait(main, prompt, fixtureReply(prompt));
    const providerRequest = await waitForMainRequest(request, prompt);
    const promptText = transcriptText(providerRequest);

    expect(promptText).toContain(LOW_PRESSURE_MIDDLE_SENTINEL);
    expect(promptText).toContain(LOW_PRESSURE_TAIL_SENTINEL);
    expect(promptText).not.toContain(PRIVATE_HISTORY_MARKER);
    expect(await providerRequests(request, "summary")).toHaveLength(0);
  });

  test("persists one reusable summary while keeping recent turns and transcript intact", async ({
    page,
    request,
  }) => {
    await providerControl(request, "/__test/reset");
    const conversationId = await seedContext(request, "high-pressure");
    const main = await openConversation(page, conversationId);
    const transcript = main.locator(".chat-messages");

    await expect(transcript).toContainText(OLD_MIDDLE_SENTINEL, {
      timeout: 30_000,
    });
    await expect(transcript).toContainText(RECENT_MIDDLE_SENTINEL);

    const firstPrompt = "High pressure follow-up";
    await sendAndWait(main, firstPrompt, fixtureReply(firstPrompt));
    const firstRequest = await waitForMainRequest(request, firstPrompt);
    const firstPayload = JSON.stringify(firstRequest.messages);

    expect(firstPayload).toContain(SUMMARY_REUSE_MARKER);
    expect(firstPayload).toContain(RECENT_MIDDLE_SENTINEL);
    expect(firstPayload).not.toContain(OLD_MIDDLE_SENTINEL);

    const summaryRequests = await providerRequests(request, "summary");
    expect(summaryRequests.length).toBeGreaterThan(0);
    expect(summaryRequests.length).toBeLessThanOrEqual(2);
    for (const summaryRequest of summaryRequests) {
      expect(summaryRequest.kind).toBe("summary");
      expect(summaryRequest.stream).not.toBe(true);
      expect(summaryRequest.toolNames ?? []).toHaveLength(0);
    }
    const summaryCountAfterFirstTurn = summaryRequests.length;

    await expectSummaryNotPublic(request, conversationId, SUMMARY_REUSE_MARKER);

    const secondPrompt = "Reuse summary";
    await sendAndWait(main, secondPrompt, fixtureReply(secondPrompt));
    const secondRequest = await waitForMainRequest(request, secondPrompt);
    const secondPayload = JSON.stringify(secondRequest.messages);

    expect(secondPayload).toContain(SUMMARY_REUSE_MARKER);
    expect(secondPayload).not.toContain(OLD_MIDDLE_SENTINEL);
    expect(await providerRequests(request, "summary")).toHaveLength(
      summaryCountAfterFirstTurn,
    );

    await page.reload();
    await expect(
      main.getByRole("textbox", { name: chatCopy.en.message }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(main.locator(".chat-messages")).toContainText(
      OLD_MIDDLE_SENTINEL,
    );
    await expect(main.locator(".chat-messages")).toContainText(
      RECENT_MIDDLE_SENTINEL,
    );
    await expectSummaryNotPublic(request, conversationId, SUMMARY_REUSE_MARKER);
  });

  test("edits turn 5 of 500 after UI paging and drops stale summary and downstream turns", async ({
    page,
    request,
  }) => {
    await providerControl(request, "/__test/reset");
    const conversationId = await seedContext(request, "paged-500");
    await expectSummaryNotPublic(request, conversationId, STALE_SUMMARY_MARKER);

    const main = await openConversation(page, conversationId);
    await expect(
      main.getByText("Seeded reply 500", { exact: true }),
    ).toBeVisible({
      timeout: 30_000,
    });

    for (let loaded = 50; loaded < 500; loaded += 50) {
      const loadEarlier = main.getByRole("button", {
        name: "Load earlier messages",
      });
      await expect(loadEarlier).toBeVisible();
      await loadEarlier.click();
      await expect
        .poll(() => main.locator(".chat-message-row--user").count(), {
          timeout: 30_000,
        })
        .toBe(loaded + 50);
    }
    await expect(
      main.getByRole("button", { name: "Load earlier messages" }),
    ).toHaveCount(0);

    const targetRow = main
      .locator(".chat-message-row--user")
      .filter({ hasText: "Edit target request 5" });
    await expect(targetRow).toHaveCount(1);
    await targetRow.scrollIntoViewIfNeeded();
    await targetRow.hover();
    await targetRow.getByRole("button", { name: "Edit message" }).click();

    const editor = main.getByRole("textbox", { name: "Edit message" });
    await expect(editor).toBeVisible();
    await editor.fill("Edited request 5");
    await main.getByRole("button", { name: "Resend", exact: true }).click();

    const editedReply = fixtureReply("Edited request 5");
    await expect(main.getByText(editedReply, { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expect(main.getByText("Edit target request 5")).toHaveCount(0);
    await expect(
      main.getByText("Seeded request 6", { exact: true }),
    ).toHaveCount(0);
    await expect(
      main.getByText(DELETED_DOWNSTREAM_SENTINEL, { exact: false }),
    ).toHaveCount(0);

    const editRequest = await waitForMainRequest(request, "Edited request 5");
    const payload = JSON.stringify(editRequest.messages);
    expect(payload).toContain("Seeded request 1");
    expect(payload).toContain("Seeded reply 4");
    expect(payload).toContain("Edited request 5");
    expect(payload).not.toContain("Edit target request 5");
    expect(payload).not.toContain("Edit target reply 5");
    expect(payload).not.toContain("Seeded request 6");
    expect(payload).not.toContain(DELETED_DOWNSTREAM_SENTINEL);
    expect(payload).not.toContain(STALE_SUMMARY_MARKER);

    await expectSummaryNotPublic(request, conversationId, STALE_SUMMARY_MARKER);
  });

  test("stops a turn while the summary provider call is pending", async ({
    page,
    request,
  }) => {
    await providerControl(request, "/__test/reset");
    await providerControl(request, "/__test/summary", { mode: "hold" });
    const conversationId = await seedContext(request, "high-pressure");
    const main = await openConversation(page, conversationId);

    const prompt = "Cancel during summary";
    await main.getByRole("textbox", { name: "Message" }).fill(prompt);
    await main.getByRole("button", { name: "Send message" }).click();

    await expect
      .poll(async () => (await providerRequests(request, "summary")).length, {
        timeout: 30_000,
        message: "Summary provider call was not started",
      })
      .toBe(1);

    const stop = main.getByRole("button", { name: "Stop", exact: true });
    await expect(stop).toBeVisible();
    await stop.click();

    await expect(main.getByTestId("run-status-cancelled")).toContainText(
      "Stopped before finishing.",
      { timeout: 30_000 },
    );
    await providerControl(request, "/__test/release", { kind: "summary" });

    const mainRequests = (await providerRequests(request, "main")).filter(
      (entry) => entry.userText === prompt,
    );
    expect(mainRequests).toHaveLength(0);
    await expect(main.getByText(fixtureReply(prompt))).toHaveCount(0);
  });

  test("renders streamed reasoning once and preserves it after reload", async ({
    page,
    request,
  }) => {
    await providerControl(request, "/__test/reset");
    await providerControl(request, "/__test/main", {
      mode: "reasoning",
      reasoningText: REASONING_SENTINEL,
      content: "Reasoning answer",
    });
    const conversationId = await createConversation(request);
    const main = await openConversation(page, conversationId);

    const prompt = "Reasoning check";
    await sendAndWait(main, prompt, "Reasoning answer");

    const toggle = main.getByTestId("agent-process-toggle");
    await expect(toggle).toBeVisible();
    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await toggle.click();
    }
    const reasoningBlocks = main.locator('[data-testid^="reasoning-block-"]');
    await expect(reasoningBlocks).toHaveCount(1);
    const rendered = (await reasoningBlocks.first().textContent()) ?? "";
    expect(rendered.split(REASONING_SENTINEL)).toHaveLength(2);

    await page.reload();
    await expect(
      main.getByText("Reasoning answer", { exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    const reloadedToggle = main.getByTestId("agent-process-toggle");
    await expect(reloadedToggle).toBeVisible();
    if ((await reloadedToggle.getAttribute("aria-expanded")) !== "true") {
      await reloadedToggle.click();
    }
    const reloadedBlocks = main.locator('[data-testid^="reasoning-block-"]');
    await expect(reloadedBlocks).toHaveCount(1);
    const reloadedText = (await reloadedBlocks.first().textContent()) ?? "";
    expect(reloadedText.split(REASONING_SENTINEL)).toHaveLength(2);
    expect(
      (await providerRequests(request, "main")).filter(
        (entry) => entry.userText === prompt,
      ),
    ).toHaveLength(1);
  });

  for (const localized of [
    {
      lang: "en" as const,
      guidance: /shorten[\s\S]*(?:new|another) conversation/i,
      generic: "The AI service could not finish this reply.",
    },
    {
      lang: "vi" as const,
      guidance: /rút ngắn[\s\S]*(?:cuộc trò chuyện|hội thoại)/i,
      generic: "Dịch vụ AI không thể hoàn tất phản hồi này.",
    },
  ]) {
    test(`shows localized safe context-length failure (${localized.lang})`, async ({
      page,
      request,
    }) => {
      await providerControl(request, "/__test/reset");
      await providerControl(request, "/__test/main", {
        mode: "context-overflow",
      });
      const conversationId = await createConversation(request);
      const main = await openConversation(page, conversationId, localized.lang);

      const prompt = "Overflow localized";
      const labels = chatCopy[localized.lang];
      await main.getByRole("textbox", { name: labels.message }).fill(prompt);
      await main.getByRole("button", { name: labels.send }).click();

      const status = main.getByTestId("run-status-failed");
      await expect(status).toBeVisible({ timeout: 30_000 });
      await expect(status).toContainText(localized.guidance);
      await expect(status).not.toContainText(localized.generic);
      await expect(status).not.toContainText(PROVIDER_SECRET);
      await expect(page.locator("body")).not.toContainText(PROVIDER_SECRET);

      const detail = await conversationDetail(request, conversationId);
      const bot = detail.data?.messages?.find(
        (message) => message.sender === "bot",
      );
      expect(bot).toMatchObject({
        turnStatus: "failed",
        terminalReason: "context_length_exceeded",
      });
      expect(JSON.stringify(detail)).not.toContain(PROVIDER_SECRET);
    });
  }
});
