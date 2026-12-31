/// <reference types="node" />

import {
  test,
  expect,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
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
  userText?: string;
  messages?: ProviderMessage[];
}
type ExpectedMessage = [role: "user" | "assistant", text: string];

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
const taskId = "507f1f77bcf86cd799439099";
const retained = [
  ["user", "Schedule my week"],
  ["assistant", "Created nine tasks"],
  ["user", "Keep this task"],
  ["assistant", "Task saved"],
] satisfies ExpectedMessage[];
const edited = [
  ["user", "Do you remember?"],
  ["assistant", "I remember"],
] satisfies ExpectedMessage[];
const removed = [
  "Replace this message",
  "Old reply",
  "Check my schedule",
  "Schedule checked",
];

async function setupRouteAndInit(page: Page) {
  await page.route("**/api/**", (route) => {
    const url = new URL(route.request().url());
    return url.pathname.startsWith("/api/")
      ? route.continue({
          url: new URL(url.pathname + url.search, serverUrl).href,
        })
      : route.continue();
  });
  await page.addInitScript(
    ({ authToken, authUser }) => {
      localStorage.clear();
      localStorage.setItem("token", authToken);
      localStorage.setItem("user", JSON.stringify(authUser));
      Object.entries({
        "orbit-theme": "light",
        "orbit.language": "en",
        "orbit.ui-version": "v1",
      }).forEach(([key, value]) => localStorage.setItem(key, value));
    },
    { authToken: token!, authUser: user },
  );
}

async function providerRequests(request: APIRequestContext) {
  const response = await request.get(`${providerUrl}/__test/requests`);
  expect(response.ok()).toBeTruthy();
  return (
    ((await response.json()) as { requests?: ProviderRequest[] }).requests ?? []
  );
}

async function waitForRequest(request: APIRequestContext, userText: string) {
  let requests: ProviderRequest[] = [];
  await expect
    .poll(
      async () =>
        (requests = await providerRequests(request)).filter(
          (entry) => entry.userText === userText,
        ).length,
      { timeout: 20_000, message: `Missing provider request for ${userText}` },
    )
    .toBe(1);
  return {
    request: requests.find((entry) => entry.userText === userText)!,
    requests,
  };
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

function expectHistory(
  request: ProviderRequest,
  included: ExpectedMessage[],
  excluded: string[],
) {
  const lines = (request.messages ?? []).map((m) => ({
    role: m.role ?? "",
    text: contentText(m.content),
  }));
  const has = (role: ExpectedMessage[0], text: string) =>
    lines.some((line) => line.role === role && line.text.includes(text));
  expect(has("user", "[Earlier request]")).toBe(true);
  expect(has("assistant", "[Earlier answer]")).toBe(true);
  for (const [role, text] of included) {
    expect(has(role, text), `${role}: ${text}`).toBe(true);
  }
  expect(JSON.stringify(request.messages)).not.toContain("HISTORY_PRIVATE");
  const createCall = request.messages
    ?.flatMap((message) =>
      message.role === "assistant" ? (message.tool_calls ?? []) : [],
    )
    .find((call) => call.function.name === "orbit_create_task");
  expect(createCall?.id).toBeTruthy();
  const result = request.messages?.find(
    (message) =>
      message.role === "tool" && message.tool_call_id === createCall?.id,
  );
  expect(result).toBeDefined();
  expect(JSON.parse(contentText(result?.content))).toMatchObject({
    structuredContent: { task: { id: taskId } },
  });
  for (const text of excluded) {
    expect(
      lines.some((line) => line.text.includes(text)),
      `unexpected ${text}`,
    ).toBe(false);
  }
}

async function expectVisible(main: Locator, texts: string[], count = 1) {
  for (const text of texts) {
    const message = main.getByText(text, { exact: true });
    if (count === 0) await expect(message).toHaveCount(0);
    else await expect(message).toBeVisible({ timeout: 15_000 });
  }
}

test.describe("Live agent history compaction", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(() => {
    if (!hasHarness) {
      if (process.env.ORBIT_REQUIRE_HISTORY_HARNESS === "1") {
        throw new Error(
          "ORBIT_REQUIRE_HISTORY_HARNESS=1 requires running agentTaskCreationBrowserHarness.ts with providerPort.",
        );
      }
      test.skip(true, "History live browser harness not running");
    }
  });

  test("summarizes earlier turns and drops truncated turns after an edit", async ({
    page,
    request,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (
        message.type() === "error" &&
        !message.text().includes("CanceledError")
      )
        errors.push(message.text());
    });

    expect(
      (await request.post(`${providerUrl}/__test/reset`)).ok(),
    ).toBeTruthy();
    const seed = await request.post(`${providerUrl}/__test/seed-history`);
    expect(seed.ok()).toBeTruthy();
    const { conversationId } = (await seed.json()) as {
      conversationId: string;
    };
    expect(conversationId).toBeTruthy();
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupRouteAndInit(page);
    await page.goto(`/agent?conversation=${conversationId}`);
    const main = page.getByRole("region", { name: "Agent conversation" });
    const composer = main.getByRole("textbox", { name: "Message" });
    const send = main.getByRole("button", { name: "Send message" });
    const sendAndWait = async (text: string, reply: string) => {
      await composer.fill(text);
      await send.click();
      await expectVisible(main, [reply]);
    };
    await expect(composer).toBeVisible({ timeout: 15_000 });
    await expectVisible(main, [
      ...retained.map(([, text]) => text),
      "Replace this message",
      "Old reply",
    ]);

    await sendAndWait("Check my schedule", "Schedule checked");
    const schedule = await waitForRequest(request, "Check my schedule");
    expectHistory(
      schedule.request,
      [
        ...retained,
        ["user", "Replace this message"],
        ["assistant", "Old reply"],
        ["user", "Check my schedule"],
      ],
      [],
    );

    const row = main
      .locator(".chat-message-row--user")
      .filter({ hasText: "Replace this message" });
    await expect(row).toHaveCount(1);
    await row.hover();
    await row.getByRole("button", { name: "Edit message" }).click();
    const editor = main.getByRole("textbox", { name: "Edit message" });
    await expect(editor).toBeVisible();
    await editor.fill("Do you remember?");
    const resend = main.getByRole("button", { name: "Resend", exact: true });
    await expect(resend).toBeEnabled();
    await resend.click();
    await expectVisible(main, [
      "Do you remember?",
      "I remember",
      ...retained.map(([, text]) => text),
    ]);
    await expectVisible(main, removed, 0);

    const edit = await waitForRequest(request, "Do you remember?");
    expectHistory(
      edit.request,
      [...retained, ["user", "Do you remember?"]],
      removed,
    );

    await sendAndWait("Summarize our conversation", "Summary ready");
    const summary = await waitForRequest(request, "Summarize our conversation");
    expectHistory(
      summary.request,
      [...retained, ...edited, ["user", "Summarize our conversation"]],
      removed,
    );
    await expectVisible(main, [
      ...retained.map(([, text]) => text),
      ...edited.map(([, text]) => text),
      "Summarize our conversation",
      "Summary ready",
    ]);
    expect(summary.requests.map((entry) => entry.userText)).toEqual([
      "Check my schedule",
      "Do you remember?",
      "Summarize our conversation",
    ]);
    expect(errors).toEqual([]);
  });
});
