import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

type Locale = "en" | "vi";
type Surface = "dashboard" | "v2";
type Scenario =
  | "direct-read"
  | "search-read"
  | "pdf-mixed"
  | "pdf-scan"
  | "apply-write"
  | "image-analyze"
  | "delayed-read";

type ProviderRequest = {
  scenario: string;
  stream: boolean;
  toolNames: string[];
  hasImage: boolean;
  userText: string;
  calledTools: string[];
};

const PROVIDER_BASE_URL = "http://127.0.0.1:19185";
const PROVIDER_V1_URL = `${PROVIDER_BASE_URL}/v1`;
const FIXTURE_PATH = fileURLToPath(
  new URL("./fixtures/attachment-provider.mjs", import.meta.url),
);
const VISION_ANALYSIS =
  "The image contains a bright blue square on a white background.";
const NOTES = "Review\nDeadline: 14 May\nSECRET_BODY_SENTINEL";
const CSV = "Item,Note\nInvoice,Total 42\nUNUSED_SECRET_ROW";
const PDF_MIXED = readFileSync(
  new URL("../../backend/test/fixtures/attachments/mixed.pdf", import.meta.url),
);
const PDF_SCAN = readFileSync(
  new URL("../../backend/test/fixtures/attachments/scan.pdf", import.meta.url),
);
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);

const savedToken = process.env.ORBIT_AGENT_BROWSER_TOKEN;
const savedUserJson = process.env.ORBIT_AGENT_BROWSER_USER;
const savedServerUrl = process.env.VITE_SERVER_URL;

let savedUser: Record<string, unknown> | undefined;
try {
  savedUser = savedUserJson
    ? (JSON.parse(savedUserJson) as Record<string, unknown>)
    : undefined;
} catch {
  savedUser = undefined;
}

const requireHarness = process.env.ORBIT_REQUIRE_ATTACHMENT_HARNESS === "1";
const hasHarness = Boolean(savedToken && savedUser && savedServerUrl);
let fixtureProcess: ChildProcess | null = null;

const copy = {
  en: {
    readSucceeded: "Read attachment",
    searchSucceeded: "Searched attachment",
    readFailed: "Failed to read attachment",
    fallback: ["Processing action", "Completed action", "Action failed"],
    directCitation: "notes.md — line 2: Deadline: 14 May",
    searchCitation: "invoice.csv — record 2: Invoice,Total 42",
    pdfCitation: "mixed.pdf — page 3: Deadline: 14 May",
    scan: /scan\.pdf has no extractable text \(NO_EXTRACTABLE_TEXT\); OCR is required/i,
    stopped: /Stopped|Đã dừng/i,
    apply: /Apply changes|Áp dụng thay đổi/i,
    openAssistant: /Open assistant|Mở trợ lý|Mo tro lý/i,
  },
  vi: {
    readSucceeded: "Đã đọc tệp đính kèm",
    searchSucceeded: "Đã tìm trong tệp",
    readFailed: "Không đọc được tệp đính kèm",
    fallback: [
      "Đang xử lý tác vụ",
      "Đã hoàn thành tác vụ",
      "Xử lý tác vụ không thành công",
    ],
    directCitation: "notes.md — dòng 2: Deadline: 14 May",
    searchCitation: "invoice.csv — bản ghi 2: Invoice,Total 42",
    pdfCitation: "mixed.pdf — trang 3: Deadline: 14 May",
    scan: /scan\.pdf không có lớp chữ có thể trích xuất \(NO_EXTRACTABLE_TEXT\); cần OCR/i,
    stopped: /Stopped|Đã dừng/i,
    apply: /Apply changes|Áp dụng thay đổi/i,
    openAssistant: /Open assistant|Mở trợ lý|Mo tro lý/i,
  },
} as const;

function requireCredentials() {
  if (!savedToken || !savedUser || !savedServerUrl) {
    throw new Error(
      "Missing ORBIT_AGENT_BROWSER_TOKEN, ORBIT_AGENT_BROWSER_USER or VITE_SERVER_URL while ORBIT_REQUIRE_ATTACHMENT_HARNESS=1",
    );
  }
  return {
    token: savedToken,
    user: savedUser,
    serverUrl: savedServerUrl,
  };
}

async function fixtureHealthy(): Promise<boolean> {
  try {
    const response = await fetch(`${PROVIDER_BASE_URL}/__test/health`, {
      signal: AbortSignal.timeout(1_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureFixture() {
  if (await fixtureHealthy()) return;
  fixtureProcess = spawn(process.execPath, [FIXTURE_PATH], {
    stdio: "ignore",
  });
  for (let attempt = 0; attempt < 50; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (await fixtureHealthy()) return;
  }
  fixtureProcess.kill("SIGTERM");
  fixtureProcess = null;
  throw new Error(
    `Attachment provider fixture is not reachable at ${PROVIDER_V1_URL}. Start it with: node ${FIXTURE_PATH}`,
  );
}

async function resetProvider(
  scenario: Scenario,
  locale: Locale,
  extra: Record<string, unknown> = {},
) {
  const response = await fetch(`${PROVIDER_BASE_URL}/__test/reset`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ scenario, locale, ...extra }),
  });
  expect(response.ok).toBeTruthy();
}

async function providerRequests(): Promise<ProviderRequest[]> {
  const response = await fetch(`${PROVIDER_BASE_URL}/__test/requests`);
  expect(response.ok).toBeTruthy();
  const data = (await response.json()) as { requests?: ProviderRequest[] };
  return data.requests ?? [];
}

async function expectProviderTool(tool: string) {
  await expect
    .poll(
      async () =>
        (await providerRequests()).some((request) =>
          request.calledTools.includes(tool),
        ),
      {
        timeout: 30_000,
        message: `Backend did not call ${tool} through the attachment provider fixture. Ensure AI_BASE_URL=${PROVIDER_V1_URL}.`,
      },
    )
    .toBe(true);
}

async function configurePage(page: Page, surface: Surface, locale: Locale) {
  const auth = requireCredentials();
  await page.addInitScript(
    ({ token, user, locale, uiVersion }) => {
      localStorage.clear();
      localStorage.setItem("token", token);
      localStorage.setItem("user", JSON.stringify(user));
      localStorage.setItem("orbit-theme", "light");
      localStorage.setItem("orbit.language", locale);
      localStorage.setItem("orbit.ui-version", uiVersion);
    },
    {
      token: auth.token,
      user: auth.user,
      locale,
      uiVersion: surface === "v2" ? "v2" : "v1",
    },
  );
  await openSurface(page, surface, locale);
}

async function openSurface(page: Page, surface: Surface, locale: Locale) {
  if (surface === "dashboard") {
    await page.goto("/dashboard");
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("button", { name: copy[locale].openAssistant })
      .first()
      .click();
  } else {
    await page.goto("/v2/agents");
    await page.waitForLoadState("networkidle");
  }
  await expect(page.locator("textarea.chat-input").last()).toBeVisible({
    timeout: 30_000,
  });
  if (surface === "dashboard") {
    const created = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        new URL(r.url()).pathname === "/api/ai/conversations" &&
        r.status() === 201,
    );
    await page
      .getByRole("button", { name: /^(New chat|Trò chuyện mới)$/i })
      .first()
      .click();
    await created;
  }
  await expect(page.locator("textarea.chat-input").last()).toBeEnabled();
  const askMode = page.locator(".chat-mode-toggle--ask").first();
  if (await askMode.isVisible()) await askMode.click();
}

async function reloadAndOpen(page: Page, surface: Surface, locale: Locale) {
  await page.reload();
  await page.waitForLoadState("networkidle");
  if (surface === "dashboard") {
    await page
      .getByRole("button", { name: copy[locale].openAssistant })
      .first()
      .click();
  }
  await expect(page.locator("textarea.chat-input").last()).toBeVisible({
    timeout: 30_000,
  });
}

async function attachFile(
  page: Page,
  kind: "file" | "image",
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const input = page
    .getByLabel(
      kind === "image"
        ? /Choose images|Chọn hình ảnh/
        : /Choose files|Chọn tệp/,
    )
    .last();
  await input.setInputFiles(file);
  await expect(page.getByText(file.name, { exact: true }).last()).toBeVisible();
}

async function sendPrompt(page: Page, text: string) {
  const composer = page.locator("textarea.chat-input").last();
  await expect(composer).toBeVisible();
  await composer.fill(text);
  const send = page.locator("button.chat-send").last();
  await expect(send).toBeVisible();
  await send.click();
}

async function expectAnswer(page: Page, expected: string | RegExp) {
  await expect(page.locator(".chat-messages")).toContainText(expected, {
    timeout: 12_000,
  });
}

async function expandProcessPanels(page: Page) {
  const collapsed = page.locator(
    '[data-testid="agent-process-toggle"][aria-expanded="false"]',
  );
  while ((await collapsed.count()) > 0) {
    await collapsed.first().click();
  }
}

async function expectToolSteps(
  page: Page,
  expected: string[],
  forbidden: readonly string[],
) {
  await expect(page.getByTestId("agent-process-toggle").last()).toBeVisible({
    timeout: 60_000,
  });
  await expandProcessPanels(page);
  const steps = page.locator('[data-testid^="tool-progress-"]');
  await expect(steps.first()).toBeVisible({ timeout: 30_000 });
  const text = (await steps.allTextContents()).join("\n");
  for (const label of expected) expect(text).toContain(label);
  for (const label of forbidden) expect(text).not.toContain(label);
}

async function expectNoRawLeak(page: Page) {
  await expandProcessPanels(page);
  const text = (await page.locator(".chat-messages").textContent()) ?? "";
  expect(text).not.toMatch(
    /"untrusted"\s*:\s*true|"items"\s*:\s*\[|"attachmentId"\s*:\s*"|call_att_/,
  );
  expect(text).not.toContain("SECRET_BODY_SENTINEL");
  expect(text).not.toContain("UNUSED_SECRET_ROW");
  for (const fallback of [...copy.en.fallback, ...copy.vi.fallback]) {
    expect(text).not.toContain(fallback);
  }
}

async function countTasksByTitle(
  request: APIRequestContext,
  baseUrl: string,
  title: string,
): Promise<number> {
  const auth = requireCredentials();
  const response = await request.get(`${baseUrl}/api/tasks?pageSize=100`, {
    headers: { Authorization: `Bearer ${auth.token}` },
  });
  expect(response.ok()).toBeTruthy();
  const data = (await response.json()) as {
    tasks?: Array<{ title?: string }>;
    data?: Array<{ title?: string }> | { tasks?: Array<{ title?: string }> };
  };
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data.tasks)
      ? data.tasks
      : Array.isArray(data.data)
        ? data.data
        : Array.isArray(data.data?.tasks)
          ? data.data.tasks
          : [];
  return list.filter((task) => task.title === title).length;
}

test.describe.configure({ mode: "serial", timeout: 120_000 });

test.describe("Live attachment reading and search", () => {
  test.skip(
    !hasHarness && !requireHarness,
    "ORBIT_AGENT_BROWSER_TOKEN/USER and VITE_SERVER_URL are not set; skipping live attachment test",
  );

  test.beforeAll(async () => {
    if (!hasHarness && !requireHarness) return;
    requireCredentials();
    await ensureFixture();
  });

  test.afterAll(() => {
    if (fixtureProcess && !fixtureProcess.killed) {
      fixtureProcess.kill("SIGTERM");
    }
    fixtureProcess = null;
  });

  test.beforeEach(async ({ page }) => {
    if (!hasHarness) return;
    const auth = requireCredentials();
    await page.route("**/api/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.startsWith("/api/")) {
        const targetUrl = new URL(url.pathname + url.search, auth.serverUrl);
        return route.continue({ url: targetUrl.href });
      }
      return route.continue();
    });
  });

  for (const surface of ["dashboard", "v2"] as const) {
    for (const locale of ["en", "vi"] as const) {
      test(`${surface} ${locale}: direct read, search/read, PDFs, image, Apply and Stop`, async ({
        page,
        request,
      }) => {
        const auth = requireCredentials();
        if (!hasHarness) return;
        const labels = copy[locale];
        await configurePage(page, surface, locale);

        // 1. Direct read, line citation, localized process progress and replay.
        await resetProvider("direct-read", locale);
        await attachFile(page, "file", {
          name: "notes.md",
          mimeType: "text/markdown",
          buffer: Buffer.from(NOTES),
        });
        await sendPrompt(page, "Read notes.md. Cite the deadline and line 2.");
        await expectAnswer(page, labels.directCitation);
        await expectProviderTool("read_attachment");
        await expectToolSteps(page, [labels.readSucceeded], labels.fallback);
        await expectNoRawLeak(page);

        // 2. Reload, then re-read earlier metadata without re-uploading.
        await reloadAndOpen(page, surface, locale);
        await expectAnswer(page, labels.directCitation);
        await expectToolSteps(page, [labels.readSucceeded], labels.fallback);
        await expectNoRawLeak(page);
        await resetProvider("direct-read", locale);
        await sendPrompt(
          page,
          "What is the deadline in the attached notes.md?",
        );
        await expect(
          page
            .locator(".chat-messages")
            .getByText(labels.directCitation, { exact: false }),
        ).toHaveCount(2, { timeout: 12_000 });
        await expectProviderTool("read_attachment");
        await expectNoRawLeak(page);

        // 3. Targeted CSV search followed by record read.
        await resetProvider("search-read", locale, { query: "Total" });
        await attachFile(page, "file", {
          name: "invoice.csv",
          mimeType: "text/csv",
          buffer: Buffer.from(CSV),
        });
        await sendPrompt(
          page,
          "Find Total in invoice.csv and cite the record.",
        );
        await expectAnswer(page, labels.searchCitation);
        await expectProviderTool("search_attachment");
        await expectProviderTool("read_attachment");
        await expectToolSteps(
          page,
          [labels.searchSucceeded, labels.readSucceeded],
          labels.fallback,
        );
        await expectNoRawLeak(page);

        // 4. Mixed PDF page citation.
        await resetProvider("pdf-mixed", locale);
        await attachFile(page, "file", {
          name: "mixed.pdf",
          mimeType: "application/pdf",
          buffer: PDF_MIXED,
        });
        await sendPrompt(
          page,
          "Read mixed.pdf page 3. Cite the deadline on that page.",
        );
        await expectAnswer(page, labels.pdfCitation);
        await expectProviderTool("read_attachment");
        await expectToolSteps(page, [labels.readSucceeded], labels.fallback);
        await expectNoRawLeak(page);

        // 5. Scan-only PDF limitation.
        await resetProvider("pdf-scan", locale);
        await attachFile(page, "file", {
          name: "scan.pdf",
          mimeType: "application/pdf",
          buffer: PDF_SCAN,
        });
        await sendPrompt(page, "Read scan.pdf. What is the deadline?");
        await expectAnswer(page, labels.scan);
        await expectProviderTool("read_attachment");
        await expectToolSteps(page, [labels.readFailed], labels.fallback);
        await expectNoRawLeak(page);

        // 6. Unchanged image analysis still uses analyze_image.
        await resetProvider("image-analyze", locale);
        await attachFile(page, "image", {
          name: "photo.png",
          mimeType: "image/png",
          buffer: PNG,
        });
        await sendPrompt(page, "Analyze the attached image.");
        await expectAnswer(page, VISION_ANALYSIS);
        await expectProviderTool("analyze_image");
        await expectToolSteps(page, [], labels.fallback);
        await expectNoRawLeak(page);

        // 7. A document turn requesting a write requires Apply before mutation.
        await resetProvider("apply-write", locale);
        await attachFile(page, "file", {
          name: "notes.md",
          mimeType: "text/markdown",
          buffer: Buffer.from(NOTES),
        });
        const taskTitle = "Follow up: Deadline: 14 May";
        const before = await countTasksByTitle(
          request,
          auth.serverUrl,
          taskTitle,
        );
        await sendPrompt(
          page,
          "Read notes.md and create a follow-up task for the deadline.",
        );
        const apply = page.getByRole("button", { name: labels.apply }).last();
        await expect(apply).toBeVisible({ timeout: 12_000 });
        expect(
          await countTasksByTitle(request, auth.serverUrl, taskTitle),
        ).toBe(before);
        await expectToolSteps(page, [labels.readSucceeded], labels.fallback);
        await apply.click();
        await expect
          .poll(() => countTasksByTitle(request, auth.serverUrl, taskTitle), {
            timeout: 60_000,
          })
          .toBe(before + 1);
        await expectNoRawLeak(page);

        // 8. Stop while a read response is delayed.
        await resetProvider("delayed-read", locale, { delayMs: 30_000 });
        await attachFile(page, "file", {
          name: "notes.md",
          mimeType: "text/markdown",
          buffer: Buffer.from(NOTES),
        });
        await sendPrompt(page, "Read notes.md and quote line 2.");
        await expectProviderTool("read_attachment");
        await expect(page.locator(".chat-messages")).toContainText(
          locale === "en"
            ? /Reading attachment|Read attachment/
            : /Đang đọc tệp đính kèm|Đã đọc tệp đính kèm/,
          { timeout: 30_000 },
        );
        const stop = page.locator("button.chat-send").last();
        await expect(stop).toHaveAttribute("aria-label", /Stop|Dừng/i);
        await stop.click();
        await expect(page.locator(".chat-messages")).toContainText(
          labels.stopped,
          { timeout: 30_000 },
        );
        await expectNoRawLeak(page);
      });
    }
  }
});
