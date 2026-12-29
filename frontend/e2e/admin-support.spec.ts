import { expect, test, type Page, type Route } from "@playwright/test";
import {
  ADMIN_HARNESS_SERVER_URL,
  adminConsoleEnabled,
  hasAdminHarness,
  loginAdmin,
  readAdminHarness,
  requireAdminHarness,
  revokeStaffCapabilityForTest,
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const SUPPORT_UI_ENABLED =
  process.env.VITE_SUPPORT_DIAGNOSTICS_ENABLED === "true";
const CONSOLE_ENABLED = adminConsoleEnabled();
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();
const BASE_URL = "http://127.0.0.1:5000";

type Language = "en" | "vi";
type Actor = "owner" | "staff";
type ConsentState = "ACTIVE" | "EXPIRED" | "REVOKED";
type Consent = {
  id: string;
  ownerId: string;
  staffId: string;
  staffEmail: string;
  scope: "SYNC_DIAGNOSTICS";
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
};
type StoredConsent = Consent & { state: ConsentState };

const SENTINELS = [
  "SECRET TASK TITLE",
  "private email subject",
  "chat secret text",
  "attachment-private.pdf",
  "ya29.secret-token",
  "external-person@gmail.com",
  "raw upstream stack trace",
];

const COPY: Record<Language, Record<string, RegExp>> = {
  en: {
    ownerHeading: /Support diagnostic access/i,
    ownerNav: /privacy|support/i,
    staffEmail: /Staff email/i,
    grant: /^Grant 15 minutes$/i,
    revoke: /^Revoke$/i,
    cancel: /^Cancel$/i,
    staffHeading: /^Support diagnostics$/i,
    open: /Open diagnostics/i,
    refresh: /Refresh/i,
    readOnly: /Read-only diagnostics/i,
    denied: /Access is no longer available/i,
    disabled: /disabled|unavailable|not available|not found|access denied/i,
    connected: /CONNECTED|Connected/i,
    needsReauth: /NEEDS_REAUTH|Needs reauth|Re-authenticate/i,
    notConnected: /NOT_CONNECTED|Not connected/i,
    scope: /Sync diagnostics|SYNC_DIAGNOSTICS/i,
  },
  vi: {
    ownerHeading: /Quyền truy cập chẩn đoán hỗ trợ/i,
    ownerNav: /quyền riêng tư|hỗ trợ|riêng tư/i,
    staffEmail: /Email nhân viên hỗ trợ/i,
    grant: /^Cho phép 15 phút$/i,
    revoke: /^Thu hồi$/i,
    cancel: /^Hủy$/i,
    staffHeading: /^Chẩn đoán hỗ trợ$/i,
    open: /Mở chẩn đoán/i,
    refresh: /Làm mới/i,
    readOnly: /Chẩn đoán chỉ đọc/i,
    denied: /Quyền truy cập không còn hiệu lực/i,
    disabled: /đã tắt|không khả dụng|không có sẵn|từ chối|không tìm thấy/i,
    connected: /CONNECTED|Đã kết nối/i,
    needsReauth: /NEEDS_REAUTH|Cần xác thực lại/i,
    notConnected: /NOT_CONNECTED|Chưa kết nối/i,
    scope: /Chẩn đoán đồng bộ|SYNC_DIAGNOSTICS/i,
  },
};

const ACCOUNT: Record<
  Actor,
  {
    id: string;
    email: string;
    name: string;
    role: "USER" | "ADMIN";
    token: string;
  }
> = {
  owner: {
    id: "owner-1",
    email: "uma@example.test",
    name: "Uma Owner",
    role: "USER",
    token: "owner-token",
  },
  staff: {
    id: "staff-1",
    email: "avery@example.test",
    name: "Avery Staff",
    role: "ADMIN",
    token: "staff-token",
  },
};

const iso = (ms: number): string => new Date(ms).toISOString();

interface MockBackend {
  featureEnabled: boolean;
  caps: string[];
  consents: Consent[];
  diagnosticsCalls: number;
  seq: number;
}

function createBackend(): MockBackend {
  return {
    featureEnabled: true,
    caps: ["support.read"],
    consents: [],
    diagnosticsCalls: 0,
    seq: 0,
  };
}

function stateOf(consent: Consent, now: number): ConsentState {
  if (consent.revokedAt) return "REVOKED";
  return now >= Date.parse(consent.expiresAt) ? "EXPIRED" : "ACTIVE";
}

function withState(consent: Consent, now = Date.now()): StoredConsent {
  return { ...consent, state: stateOf(consent, now) };
}

function addConsent(
  backend: MockBackend,
  overrides: Partial<Consent> = {},
): Consent {
  const now = Date.now();
  const consent: Consent = {
    id: `consent-${++backend.seq}`,
    ownerId: ACCOUNT.owner.id,
    staffId: ACCOUNT.staff.id,
    staffEmail: ACCOUNT.staff.email,
    scope: "SYNC_DIAGNOSTICS",
    createdAt: iso(now),
    expiresAt: iso(now + 900000),
    revokedAt: null,
    ...overrides,
  };
  backend.consents.unshift(consent);
  return consent;
}

function diagnosticsFor(consent: Consent, now: number) {
  return {
    consentId: consent.id,
    ownerId: consent.ownerId,
    staffId: consent.staffId,
    scope: "SYNC_DIAGNOSTICS",
    asOf: iso(now),
    expiresAt: consent.expiresAt,
    overall: "NEEDS_REAUTH",
    connections: [
      {
        service: "gmail",
        status: "NEEDS_REAUTH",
        lastAttemptAt: "2026-12-29T08:00:00.000Z",
        lastSuccessAt: "2026-12-28T08:00:00.000Z",
        lastErrorCode: "REAUTH_REQUIRED",
      },
      {
        service: "outlook",
        status: "CONNECTED",
        lastAttemptAt: "2026-12-29T08:05:00.000Z",
        lastSuccessAt: "2026-12-29T08:05:00.000Z",
        lastErrorCode: null,
      },
      {
        service: "teams",
        status: "NOT_CONNECTED",
        lastAttemptAt: null,
        lastSuccessAt: null,
        lastErrorCode: null,
      },
    ],
  };
}

async function installMock(
  page: Page,
  backend: MockBackend,
  actor: Actor,
  options: {
    language?: Language;
    theme?: "light" | "dark";
    seedSession?: boolean;
  } = {},
): Promise<void> {
  const { language = "en", theme = "light", seedSession = true } = options;
  const account = ACCOUNT[actor];
  const user = {
    _id: account.id,
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    avatarUrl: "",
  };
  if (seedSession) {
    await page.addInitScript(
      ({ token, currentUser, selectedTheme, selectedLanguage }) => {
        if (window.location.pathname === "/login") return;
        if (window.sessionStorage.getItem("__supportE2eInitialized")) return;
        localStorage.clear();
        sessionStorage.clear();
        sessionStorage.setItem("__supportE2eInitialized", "1");
        localStorage.setItem("token", token);
        localStorage.setItem("refreshToken", "synthetic-refresh");
        localStorage.setItem("user", JSON.stringify(currentUser));
        localStorage.setItem("orbit-theme", selectedTheme);
        localStorage.setItem("orbit.language", selectedLanguage);
        localStorage.setItem("orbit.ui-version", "v2");
      },
      {
        token: account.token,
        currentUser: user,
        selectedTheme: theme,
        selectedLanguage: language,
      },
    );
  }
  const reply = (route: Route, status: number, body: unknown) =>
    route.fulfill({
      status,
      headers: {
        "content-type": "application/json",
        "cache-control": "private, no-store",
      },
      body: JSON.stringify(body),
    });

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const pathname =
        new URL(request.url()).pathname.replace(/\/+$/, "") || "/";
      const method = request.method();
      if (
        (request.headers()["authorization"] ?? "") !== `Bearer ${account.token}`
      ) {
        return reply(route, 401, {
          code: "AUTH_UNAUTHORIZED",
          message: "Unauthorized",
        });
      }
      if (pathname === "/api/auth/me" && method === "GET")
        return reply(route, 200, user);
      if (pathname === "/api/auth/refresh" && method === "POST")
        return reply(route, 200, {
          token: account.token,
          accessToken: account.token,
          refreshToken: "synthetic-refresh",
          user,
        });
      if (pathname === "/api/auth/logout" && method === "POST")
        return reply(route, 200, { message: "Logged out" });

      if (pathname === "/api/support/consents" && method === "GET") {
        const now = Date.now();
        return reply(route, 200, {
          items: backend.consents
            .filter((item) => item.ownerId === account.id)
            .slice(0, 20)
            .map((item) => withState(item, now)),
        });
      }
      if (pathname === "/api/support/consents" && method === "POST") {
        if (!backend.featureEnabled)
          return reply(route, 403, {
            code: "SUPPORT_DISABLED",
            message: "Support diagnostics are disabled.",
          });
        const body = request.postDataJSON() as Record<string, unknown>;
        if (
          Object.keys(body).sort().join(",") !== "scope,staffEmail" ||
          body.scope !== "SYNC_DIAGNOSTICS"
        )
          return reply(route, 400, {
            code: "COMMON_0005",
            message: "Invalid payload",
          });
        const email = String(body.staffEmail).trim().toLowerCase();
        if (email === account.email)
          return reply(route, 403, {
            code: "SUPPORT_SELF_CONSENT",
            message: "Self consent is not allowed.",
          });
        if (
          email !== ACCOUNT.staff.email ||
          !backend.caps.includes("support.read")
        )
          return reply(route, 400, {
            code: "SUPPORT_STAFF_UNAVAILABLE",
            message: "Support staff unavailable.",
          });
        const now = Date.now();
        for (const existing of backend.consents) {
          if (
            existing.ownerId === account.id &&
            stateOf(existing, now) === "ACTIVE"
          )
            existing.revokedAt = iso(now);
        }
        const created = addConsent(backend, {
          ownerId: account.id,
          staffEmail: email,
          createdAt: iso(now),
          expiresAt: iso(now + 900000),
        });
        return reply(route, 201, { consent: withState(created, now) });
      }
      const revokeMatch = pathname.match(
        /^\/api\/support\/consents\/([^/]+)\/revoke$/,
      );
      if (revokeMatch && method === "POST") {
        const target = backend.consents.find(
          (item) => item.id === decodeURIComponent(revokeMatch[1]),
        );
        if (!target || target.ownerId !== account.id)
          return reply(route, 404, { code: "NOT_FOUND", message: "Not found" });
        if (!target.revokedAt) target.revokedAt = iso(Date.now());
        return reply(route, 200, { consent: withState(target) });
      }

      if (pathname === "/api/admin/capabilities" && method === "GET") {
        if (account.role !== "ADMIN")
          return reply(route, 403, {
            code: "ADMIN_FORBIDDEN",
            message: "Forbidden",
          });
        return reply(route, 200, {
          capabilities: actor === "staff" ? backend.caps : [],
          recovery: false,
        });
      }
      if (pathname === "/api/admin/support/consents" && method === "GET") {
        if (account.role !== "ADMIN")
          return reply(route, 403, {
            code: "ADMIN_FORBIDDEN",
            message: "Forbidden",
          });
        if (!backend.caps.includes("support.read"))
          return reply(route, 403, {
            code: "ADMIN_CAPABILITY_REQUIRED",
            message: "Missing capability",
          });
        if (!backend.featureEnabled)
          return reply(route, 403, {
            code: "SUPPORT_DISABLED",
            message: "Support diagnostics are disabled.",
          });
        const now = Date.now();
        return reply(route, 200, {
          items: backend.consents
            .filter((item) => item.staffId === account.id)
            .map((item) => withState(item, now)),
          nextCursor: null,
        });
      }
      const diagMatch = pathname.match(
        /^\/api\/admin\/support\/consents\/([^/]+)\/diagnostics$/,
      );
      if (diagMatch && method === "GET") {
        backend.diagnosticsCalls += 1;
        if (account.role !== "ADMIN")
          return reply(route, 403, {
            code: "ADMIN_FORBIDDEN",
            message: "Forbidden",
          });
        if (!backend.featureEnabled)
          return reply(route, 403, {
            code: "SUPPORT_DISABLED",
            message: "Support diagnostics are disabled.",
          });
        if (!backend.caps.includes("support.read"))
          return reply(route, 403, {
            code: "ADMIN_CAPABILITY_REQUIRED",
            message: "Missing capability",
          });
        const now = Date.now();
        const target = backend.consents.find(
          (item) => item.id === decodeURIComponent(diagMatch[1]),
        );
        if (
          !target ||
          target.staffId !== account.id ||
          target.ownerId !== ACCOUNT.owner.id ||
          stateOf(target, now) !== "ACTIVE"
        )
          return reply(route, 403, {
            code: "SUPPORT_CONSENT_NOT_ACTIVE",
            message: "Consent is not active.",
          });
        return reply(route, 200, diagnosticsFor(target, now));
      }

      if (pathname === "/api/announcements")
        return reply(route, 200, { items: [], asOf: iso(Date.now()) });
      if (pathname === "/api/notifications/unread-count")
        return reply(route, 200, { count: 0 });
      if (pathname.startsWith("/api/notifications"))
        return reply(route, 200, {
          data: [],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      if (
        pathname === "/api/tasks/today-deadlines" ||
        pathname === "/api/tasks"
      )
        return reply(route, 200, {
          data: [],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      if (
        pathname.startsWith("/api/projects") ||
        pathname.startsWith("/api/categories")
      )
        return reply(route, 200, []);
      if (pathname.startsWith("/api/stats"))
        return reply(route, 200, {
          totalTasks: 0,
          completedTasks: 0,
          inProgressTasks: 0,
          pendingTasks: 0,
          givenUpTasks: 0,
          dailyStats: [],
          categoryStats: [],
        });
      if (pathname.startsWith("/api/ai/")) {
        if (pathname.endsWith("/capabilities"))
          return reply(route, 200, {
            taskProposals: false,
            suggestedReplies: true,
            suggestedRepliesMaxCount: 4,
          });
        if (pathname.endsWith("/latest"))
          return reply(route, 200, { data: null });
        return reply(route, 200, { data: [] });
      }
      return reply(route, 404, {
        code: "COMMON_0002",
        message: `Unhandled ${pathname}`,
      });
    },
  );
}

async function openOwnerSection(page: Page, language: Language): Promise<void> {
  await page.goto("/v2/settings");
  const heading = page
    .getByRole("heading", { name: COPY[language].ownerHeading })
    .first();
  const appeared = await heading
    .waitFor({ state: "visible", timeout: 2500 })
    .then(
      () => true,
      () => false,
    );
  if (!appeared) {
    const nav = page
      .getByRole("button", { name: COPY[language].ownerNav })
      .first();
    if (await nav.isVisible().catch(() => false)) await nav.click();
  }
  await expect(heading).toBeVisible();
}

async function grantThroughOwnerUi(
  page: Page,
  language: Language,
  email: string,
  expectedStatus = 201,
) {
  await openOwnerSection(page, language);
  await page.getByLabel(COPY[language].staffEmail).first().fill(email);
  const grant = page
    .getByRole("button", { name: COPY[language].grant })
    .first();
  await grant.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/15|diagnostic|sync|chẩn đoán|đồng bộ/i);
  const cancel = dialog
    .getByRole("button", { name: COPY[language].cancel })
    .first();
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(grant).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toBeVisible();
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        new URL(r.url()).pathname === "/api/support/consents",
    ),
    dialog.getByRole("button", { name: COPY[language].grant }).click(),
  ]);
  expect(response.status()).toBe(expectedStatus);
  await expect(dialog).toBeHidden();
  return response;
}

async function openStaffPanel(page: Page, language: Language): Promise<void> {
  await page.goto("/admin/support");
  await expect(
    page.getByRole("heading", { name: COPY[language].staffHeading }).first(),
  ).toBeVisible();
  const trigger = page
    .getByRole("button", { name: COPY[language].open })
    .first();
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText(COPY[language].readOnly).first()).toBeVisible();
}

async function refreshPanel(page: Page, language: Language): Promise<void> {
  const refresh = page
    .getByRole("button", { name: COPY[language].refresh })
    .first();
  if (await refresh.isVisible().catch(() => false)) await refresh.click();
  else await page.evaluate(() => window.dispatchEvent(new Event("focus")));
}

async function revokeThroughOwnerUi(
  page: Page,
  language: Language,
): Promise<void> {
  await page
    .getByRole("button", { name: COPY[language].revoke })
    .first()
    .click();
  const dialog = page.getByRole("dialog");
  if (await dialog.isVisible().catch(() => false)) {
    await dialog.getByRole("button", { name: COPY[language].revoke }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(
    page.getByRole("button", { name: COPY[language].revoke }).first(),
  ).toBeVisible();
}

test.describe("support consent deterministic fixture", () => {
  test("default-off hides owner section and denied staff never queries support", async ({
    browser,
  }) => {
    test.skip(
      SUPPORT_UI_ENABLED,
      "Run default-off build test with VITE_SUPPORT_DIAGNOSTICS_ENABLED=false",
    );
    const backend = createBackend();
    backend.featureEnabled = false;
    const ownerContext = await browser.newContext({ baseURL: BASE_URL });
    const ownerPage = await ownerContext.newPage();
    await installMock(ownerPage, backend, "owner");
    await ownerPage.route(
      (url) => url.pathname === "/api/support/consents",
      async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        await route.fulfill({
          status: 200,
          headers: {
            "content-type": "text/html; charset=utf-8",
            "cache-control": "private, no-store",
          },
          body: "<!doctype html><html><body>Orbit backend fallback</body></html>",
        });
      },
    );
    const [legacyResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (r) =>
          r.request().method() === "GET" &&
          new URL(r.url()).pathname === "/api/support/consents",
      ),
      ownerPage.goto("/v2/settings"),
    ]);
    expect(legacyResponse.status()).toBe(200);
    expect(legacyResponse.headers()["content-type"]).toContain("text/html");
    await expect(ownerPage.getByTestId("v2-settings-page")).toBeVisible();
    await expect(
      ownerPage.getByRole("heading", { name: "Account profile" }),
    ).toBeVisible();
    await expect(ownerPage.getByTestId("settings-tab-profile")).toBeVisible();
    await expect(ownerPage.getByTestId("settings-tab-support")).toHaveCount(0);
    await expect(ownerPage.getByText(COPY.en.ownerHeading)).toHaveCount(0);
    await expect(ownerPage.getByLabel(COPY.en.staffEmail)).toHaveCount(0);
    await expect(
      ownerPage.getByRole("button", { name: COPY.en.grant }),
    ).toHaveCount(0);
    await ownerPage.getByTestId("settings-tab-appearance").click();
    await expect(
      ownerPage.getByRole("heading", { name: "Appearance & display" }),
    ).toBeVisible();
    const [legacySupportSectionResponse] = await Promise.all([
      ownerPage.waitForResponse(
        (r) =>
          r.request().method() === "GET" &&
          new URL(r.url()).pathname === "/api/support/consents",
      ),
      ownerPage.goto("/v2/settings?section=support"),
    ]);
    expect(legacySupportSectionResponse.status()).toBe(200);
    expect(legacySupportSectionResponse.headers()["content-type"]).toContain(
      "text/html",
    );
    await expect(ownerPage.getByTestId("v2-settings-page")).toBeVisible();
    await expect(ownerPage.getByTestId("settings-tab-profile")).toBeVisible();
    await expect(ownerPage.getByTestId("settings-tab-support")).toHaveCount(0);
    await expect(ownerPage.getByText(COPY.en.ownerHeading)).toHaveCount(0);
    await expect(ownerPage.getByLabel(COPY.en.staffEmail)).toHaveCount(0);
    await expect(
      ownerPage.getByRole("button", { name: COPY.en.grant }),
    ).toHaveCount(0);
    await expect(ownerPage).not.toHaveURL(/section=support/);
    await expect(
      ownerPage.getByRole("heading", { name: "Account profile" }),
    ).toBeVisible();
    await ownerContext.close();

    const staffContext = await browser.newContext({ baseURL: BASE_URL });
    const staffPage = await staffContext.newPage();
    await installMock(staffPage, backend, "staff");
    await staffPage.goto("/admin/support");
    if (CONSOLE_ENABLED) {
      await expect(staffPage.getByText(COPY.en.disabled).first()).toBeVisible();
    } else {
      await expect(
        staffPage.getByRole("heading", { name: COPY.en.staffHeading }),
      ).toHaveCount(0);
    }
    await expect(
      staffPage.getByRole("button", { name: COPY.en.open }),
    ).toHaveCount(0);
    await ownerContext.close();
    await staffContext.close();
  });

  test("owner grants, staff opens diagnostics, owner revoke clears the panel", async ({
    browser,
  }) => {
    test.skip(
      !CONSOLE_ENABLED,
      "Run staff diagnostics UI test with VITE_ADMIN_CONSOLE_ENABLED=true",
    );
    const backend = createBackend();
    const ownerContext = await browser.newContext({ baseURL: BASE_URL });
    const staffContext = await browser.newContext({ baseURL: BASE_URL });
    const ownerPage = await ownerContext.newPage();
    const staffPage = await staffContext.newPage();
    await installMock(ownerPage, backend, "owner");
    await installMock(staffPage, backend, "staff");

    if (SUPPORT_UI_ENABLED) {
      await grantThroughOwnerUi(ownerPage, "en", ACCOUNT.staff.email);
    } else {
      addConsent(backend);
      await openOwnerSection(ownerPage, "en");
      await expect(ownerPage.getByLabel(COPY.en.staffEmail)).toHaveCount(0);
    }
    expect(backend.consents).toHaveLength(1);
    const consent = backend.consents[0];
    await expect(
      ownerPage.getByText(ACCOUNT.staff.email, { exact: false }).first(),
    ).toBeVisible();
    await expect(ownerPage.getByText(COPY.en.scope).first()).toBeVisible();

    const beforeOpen = backend.diagnosticsCalls;
    await openStaffPanel(staffPage, "en");
    await expect
      .poll(() => backend.diagnosticsCalls)
      .toBeGreaterThan(beforeOpen);
    for (const text of [ACCOUNT.owner.id, "gmail", "outlook", "teams"]) {
      await expect(
        staffPage.getByText(text, { exact: false }).first(),
      ).toBeVisible();
    }
    await expect(
      staffPage.getByText(COPY.en.needsReauth).first(),
    ).toBeVisible();
    await expect(staffPage.getByText(COPY.en.connected).first()).toBeVisible();
    await expect(
      staffPage.getByText(COPY.en.notConnected).first(),
    ).toBeVisible();

    const pageText = await staffPage.locator("body").innerText();
    for (const secret of [...SENTINELS, ACCOUNT.owner.email])
      expect(pageText).not.toContain(secret);
    await expect(
      staffPage.getByRole("button", {
        name: /open account|sign in as|impersonat|mở tài khoản/i,
      }),
    ).toHaveCount(0);
    const storage = await staffPage.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    );
    for (const secret of [consent.id, "NEEDS_REAUTH", SENTINELS[0]])
      expect(storage).not.toContain(secret);

    const [diagResponse] = await Promise.all([
      staffPage.waitForResponse((r) =>
        new URL(r.url()).pathname.endsWith(
          `/consents/${consent.id}/diagnostics`,
        ),
      ),
      refreshPanel(staffPage, "en"),
    ]);
    expect(diagResponse.status()).toBe(200);
    const diagBody = await diagResponse.json();
    expect(
      typeof diagBody === "object" && diagBody !== null
        ? Object.keys(diagBody).sort()
        : [],
    ).toEqual([
      "asOf",
      "connections",
      "consentId",
      "expiresAt",
      "overall",
      "ownerId",
      "scope",
      "staffId",
    ]);

    await revokeThroughOwnerUi(ownerPage, "en");
    const [denied] = await Promise.all([
      staffPage.waitForResponse((r) =>
        new URL(r.url()).pathname.endsWith("/diagnostics"),
      ),
      refreshPanel(staffPage, "en"),
    ]);
    expect(denied.status()).toBe(403);
    await expect(staffPage.getByText(COPY.en.denied).first()).toBeVisible();
    await expect(staffPage.getByText(COPY.en.connected).first()).toHaveCount(0);
    await expect(staffPage.getByText(COPY.en.needsReauth).first()).toHaveCount(
      0,
    );
    await expect(staffPage.getByText(COPY.en.readOnly).first()).toHaveCount(0);
    const callsAfterDenial = backend.diagnosticsCalls;
    await staffPage.evaluate(() => window.dispatchEvent(new Event("focus")));
    await staffPage.waitForTimeout(250);
    expect(backend.diagnosticsCalls).toBe(callsAfterDenial);
    await ownerContext.close();
    await staffContext.close();
  });

  test("local expiry clears diagnostics and stops polling", async ({
    browser,
  }) => {
    test.skip(
      !CONSOLE_ENABLED,
      "Run staff diagnostics UI test with VITE_ADMIN_CONSOLE_ENABLED=true",
    );
    const backend = createBackend();
    addConsent(backend, {
      createdAt: iso(Date.now()),
      expiresAt: iso(Date.now() + 2200),
    });
    const context = await browser.newContext({ baseURL: BASE_URL });
    const page = await context.newPage();
    await installMock(page, backend, "staff");
    await openStaffPanel(page, "en");
    await expect(page.getByText(COPY.en.connected).first()).toBeVisible();
    await expect(page.getByText(COPY.en.denied).first()).toBeVisible({
      timeout: 8000,
    });
    await expect(page.getByText(COPY.en.connected).first()).toHaveCount(0);
    await expect(page.getByText(COPY.en.readOnly).first()).toHaveCount(0);
    const calls = backend.diagnosticsCalls;
    await page.waitForTimeout(300);
    expect(backend.diagnosticsCalls).toBe(calls);
    await context.close();
  });

  test("feature disabled still allows owner listing and revoke while staff reads fail", async ({
    browser,
  }) => {
    const backend = createBackend();
    backend.featureEnabled = false;
    addConsent(backend);
    const ownerContext = await browser.newContext({ baseURL: BASE_URL });
    const ownerPage = await ownerContext.newPage();
    await installMock(ownerPage, backend, "owner");
    await openOwnerSection(ownerPage, "en");
    await expect(
      ownerPage.getByText(ACCOUNT.staff.email, { exact: false }).first(),
    ).toBeVisible();
    if (SUPPORT_UI_ENABLED) {
      const disabled = await grantThroughOwnerUi(
        ownerPage,
        "en",
        ACCOUNT.staff.email,
        403,
      );
      expect(disabled.status()).toBe(403);
      const disabledBody: unknown = await disabled.json();
      expect(
        typeof disabledBody === "object" &&
          disabledBody !== null &&
          "code" in disabledBody
          ? disabledBody.code
          : null,
      ).toBe("SUPPORT_DISABLED");
      await expect(ownerPage.getByText(COPY.en.disabled).first()).toBeVisible();
    } else {
      await expect(ownerPage.getByLabel(COPY.en.staffEmail)).toHaveCount(0);
    }
    await revokeThroughOwnerUi(ownerPage, "en");
    expect(backend.consents[0].revokedAt).not.toBeNull();

    const staffContext = await browser.newContext({ baseURL: BASE_URL });
    const staffPage = await staffContext.newPage();
    await installMock(staffPage, backend, "staff");
    await staffPage.goto("/admin/support");
    if (CONSOLE_ENABLED) {
      await expect(staffPage.getByText(COPY.en.disabled).first()).toBeVisible();
      await expect(
        staffPage.getByRole("button", { name: COPY.en.open }),
      ).toHaveCount(0);
    } else {
      await expect(
        staffPage.getByRole("heading", { name: COPY.en.staffHeading }),
      ).toHaveCount(0);
      await expect(
        staffPage.getByRole("button", { name: COPY.en.open }),
      ).toHaveCount(0);
    }
    await ownerContext.close();
    await staffContext.close();
  });

  test("permission loss in second context denies next refresh and clears the panel", async ({
    browser,
  }) => {
    test.skip(
      !CONSOLE_ENABLED,
      "Run staff diagnostics UI test with VITE_ADMIN_CONSOLE_ENABLED=true",
    );
    const backend = createBackend();
    addConsent(backend);
    const context = await browser.newContext({ baseURL: BASE_URL });
    const page = await context.newPage();
    await installMock(page, backend, "staff");
    await openStaffPanel(page, "en");
    await expect(page.getByText(COPY.en.connected).first()).toBeVisible();
    backend.caps = [];
    const [denied] = await Promise.all([
      page.waitForResponse((r) =>
        new URL(r.url()).pathname.endsWith("/diagnostics"),
      ),
      refreshPanel(page, "en"),
    ]);
    expect(denied.status()).toBe(403);
    await expect(
      page
        .getByText(COPY.en.denied)
        .or(page.getByText(COPY.en.disabled))
        .first(),
    ).toBeVisible();
    await expect(page.getByText(COPY.en.connected).first()).toHaveCount(0);
    await expect(page.getByText(COPY.en.readOnly).first()).toHaveCount(0);
    await context.close();
  });

  test("Vietnamese dark theme, responsive widths, 44px targets and no impersonation", async ({
    browser,
  }) => {
    test.skip(
      !CONSOLE_ENABLED,
      "Run staff diagnostics UI test with VITE_ADMIN_CONSOLE_ENABLED=true",
    );
    const backend = createBackend();
    addConsent(backend);
    const staffContext = await browser.newContext({ baseURL: BASE_URL });
    const staffPage = await staffContext.newPage();
    await installMock(staffPage, backend, "staff", {
      language: "vi",
      theme: "dark",
    });
    for (const width of [320, 390, 768, 1440]) {
      await staffPage.setViewportSize({ width, height: 900 });
      await staffPage.goto("/admin/support");
      await expect(
        staffPage.getByRole("heading", { name: COPY.vi.staffHeading }).first(),
      ).toBeVisible();
      await expect(staffPage.locator("html")).toHaveAttribute(
        "data-theme",
        "dark",
      );
      expect(
        await staffPage.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      const openButton = staffPage
        .getByRole("button", { name: COPY.vi.open })
        .first();
      const box = await openButton.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
      await openButton.click();
      await expect(staffPage.getByText(COPY.vi.readOnly).first()).toBeVisible();
      expect(
        await staffPage.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await expect(staffPage.getByText(ACCOUNT.owner.email)).toHaveCount(0);
      await expect(
        staffPage.getByRole("button", {
          name: /mở tài khoản|đăng nhập thay|open account|sign in as|impersonat/i,
        }),
      ).toHaveCount(0);
    }
    const body = await staffPage.locator("body").innerText();
    for (const secret of SENTINELS) expect(body).not.toContain(secret);
    await staffContext.close();

    const ownerContext = await browser.newContext({ baseURL: BASE_URL });
    const ownerPage = await ownerContext.newPage();
    await ownerPage.setViewportSize({ width: 390, height: 900 });
    await installMock(ownerPage, backend, "owner", {
      language: "vi",
      theme: "dark",
    });
    await openOwnerSection(ownerPage, "vi");
    await expect(ownerPage.locator("html")).toHaveAttribute(
      "data-theme",
      "dark",
    );
    await expect(
      ownerPage.getByText(ACCOUNT.staff.email, { exact: false }).first(),
    ).toBeVisible();
    await expect(
      ownerPage.getByRole("button", { name: COPY.vi.revoke }).first(),
    ).toBeVisible();
    expect(
      await ownerPage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    await ownerContext.close();
  });
});

test.describe("support consent live harness", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeAll(() => {
    if (!HARNESS_AVAILABLE && HARNESS_REQUIRED) {
      throw new Error(
        "ORBIT_REQUIRE_ADMIN_HARNESS=1 but no admin browser harness state file exists. Start backend/test/helpers/adminBrowserHarness.ts first.",
      );
    }
  });

  test.skip(
    !HARNESS_AVAILABLE && !HARNESS_REQUIRED,
    "Admin browser harness not running",
  );
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  test("live owner grant, staff diagnostics, revoke denial and read-only privacy", async ({
    browser,
    request,
  }) => {
    const harness = readAdminHarness();
    const capsRes = await request.get(`${API_BASE}/api/admin/capabilities`, {
      headers: auth(harness.admin.token),
    });
    expect(capsRes.status()).toBe(200);
    const caps = (await capsRes.json()) as { capabilities: unknown };
    if (
      !Array.isArray(caps.capabilities) ||
      !caps.capabilities.includes("support.read")
    ) {
      const denied = await request.get(
        `${API_BASE}/api/admin/support/consents`,
        {
          headers: auth(harness.admin.token),
        },
      );
      expect(denied.status()).toBe(403);
      return;
    }

    const listBefore = await request.get(
      `${API_BASE}/api/admin/support/consents`,
      {
        headers: auth(harness.admin.token),
      },
    );
    if (listBefore.status() === 403) {
      const deniedBody = await listBefore.json();
      expect(
        typeof deniedBody === "object" &&
          deniedBody !== null &&
          "code" in deniedBody
          ? deniedBody.code
          : null,
      ).toBe("SUPPORT_DISABLED");
      expect(
        (
          await request.get(`${API_BASE}/api/support/consents`, {
            headers: auth(harness.user.token),
          })
        ).status(),
      ).toBe(200);
      const grant = await request.post(`${API_BASE}/api/support/consents`, {
        headers: auth(harness.user.token),
        data: { staffEmail: harness.admin.email, scope: "SYNC_DIAGNOSTICS" },
      });
      expect(grant.status()).toBe(403);
      return;
    }
    expect(listBefore.status()).toBe(200);
    test.skip(
      !CONSOLE_ENABLED,
      "Run browser support flows with VITE_ADMIN_CONSOLE_ENABLED=true",
    );

    const ownerContext = await browser.newContext();
    const staffContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    const staffPage = await staffContext.newPage();
    await loginAdmin(ownerPage, "user", { version: "v2" });
    await loginAdmin(staffPage, "admin", { version: "v2" });

    if (SUPPORT_UI_ENABLED) {
      await grantThroughOwnerUi(ownerPage, "en", harness.admin.email);
    } else {
      const created = await request.post(`${API_BASE}/api/support/consents`, {
        headers: auth(harness.user.token),
        data: { staffEmail: harness.admin.email, scope: "SYNC_DIAGNOSTICS" },
      });
      expect(created.status()).toBe(201);
      await ownerPage.goto("/v2/settings?section=support");
      await expect(
        ownerPage.getByText(harness.admin.email, { exact: false }).first(),
      ).toBeVisible();
    }

    await openStaffPanel(staffPage, "en");
    await expect(
      staffPage.getByText(harness.user.id, { exact: false }).first(),
    ).toBeVisible();
    for (const service of ["gmail", "outlook", "teams"]) {
      await expect(
        staffPage.getByText(service, { exact: false }).first(),
      ).toBeVisible();
    }
    await expect(
      staffPage.getByText(harness.user.email, { exact: false }),
    ).toHaveCount(0);
    await expect(
      staffPage.getByRole("button", {
        name: /open account|sign in as|impersonat|mở tài khoản/i,
      }),
    ).toHaveCount(0);

    const ownerConsents = await request.get(
      `${API_BASE}/api/support/consents`,
      {
        headers: auth(harness.user.token),
      },
    );
    const ownerConsentsBody = await ownerConsents.json();
    const firstConsentId =
      typeof ownerConsentsBody === "object" &&
      ownerConsentsBody !== null &&
      "items" in ownerConsentsBody &&
      Array.isArray(ownerConsentsBody.items) &&
      ownerConsentsBody.items[0] &&
      typeof ownerConsentsBody.items[0] === "object" &&
      "id" in ownerConsentsBody.items[0]
        ? ownerConsentsBody.items[0].id
        : null;
    expect(typeof firstConsentId).toBe("string");
    const consentId = String(firstConsentId);
    const liveDiag = await request.get(
      `${API_BASE}/api/admin/support/consents/${consentId}/diagnostics`,
      {
        headers: auth(harness.admin.token),
      },
    );
    expect(liveDiag.status()).toBe(200);
    const diag = await liveDiag.json();
    const services =
      typeof diag === "object" &&
      diag !== null &&
      "connections" in diag &&
      Array.isArray(diag.connections)
        ? diag.connections.map((connection) =>
            typeof connection === "object" &&
            connection !== null &&
            "service" in connection
              ? connection.service
              : null,
          )
        : [];
    expect(services).toEqual(["gmail", "outlook", "teams"]);

    const revoked = await request.post(
      `${API_BASE}/api/support/consents/${consentId}/revoke`,
      {
        headers: auth(harness.user.token),
      },
    );
    expect(revoked.status()).toBe(200);
    const afterRevoke = await request.get(
      `${API_BASE}/api/admin/support/consents/${consentId}/diagnostics`,
      {
        headers: auth(harness.admin.token),
      },
    );
    expect(afterRevoke.status()).toBe(403);
    const revokeBody = await afterRevoke.json();
    expect(
      typeof revokeBody === "object" &&
        revokeBody !== null &&
        "code" in revokeBody
        ? revokeBody.code
        : null,
    ).toBe("SUPPORT_CONSENT_NOT_ACTIVE");

    await refreshPanel(staffPage, "en");
    await expect(staffPage.getByText(COPY.en.denied).first()).toBeVisible();
    await expect(
      staffPage.getByText(/NEEDS_REAUTH|Connected|NOT_CONNECTED/i),
    ).toHaveCount(0);
    await ownerPage.goto("/v2/settings?section=support");
    await expect(
      ownerPage.getByText(harness.admin.email, { exact: false }).first(),
    ).toBeVisible();
    await expect(ownerPage.getByText(COPY.en.scope).first()).toBeVisible();
    await expect(
      ownerPage.getByText(/^Revoked$|^Đã thu hồi$/i).first(),
    ).toBeVisible();
    await ownerContext.close();
    await staffContext.close();
  });

  test("owner list stays reachable and USER is denied admin support list", async ({
    request,
  }) => {
    const harness = readAdminHarness();
    const ownerList = await request.get(`${API_BASE}/api/support/consents`, {
      headers: auth(harness.user.token),
    });
    expect(ownerList.status()).toBe(200);
    const ownerBody = await ownerList.json();
    expect(
      typeof ownerBody === "object" &&
        ownerBody !== null &&
        "items" in ownerBody
        ? ownerBody.items
        : null,
    ).toEqual(expect.any(Array));
    const deniedUser = await request.get(
      `${API_BASE}/api/admin/support/consents`,
      {
        headers: auth(harness.user.token),
      },
    );
    expect(deniedUser.status()).toBe(403);
  });

  test("live support capability revocation denies diagnostics until restored", async ({
    request,
  }) => {
    const harness = readAdminHarness();
    test.skip(
      harness.writesEnabled === false,
      "Run against a writes-enabled harness",
    );
    const peerHeaders = auth(harness.peer.token);
    const ownerHeaders = auth(harness.user.token);
    const created = await request.post(`${API_BASE}/api/support/consents`, {
      headers: ownerHeaders,
      data: { staffEmail: harness.peer.email, scope: "SYNC_DIAGNOSTICS" },
    });
    if (created.status() === 403) {
      const body = (await created.json()) as { code?: string };
      expect(body.code).toBe("SUPPORT_DISABLED");
      return;
    }
    expect(created.status()).toBe(201);
    const consent = ((await created.json()) as { consent: { id: string } })
      .consent;
    const restore = await revokeStaffCapabilityForTest(
      request,
      API_BASE,
      harness.admin.token,
      harness.peer.id,
      "support.read",
    );
    try {
      const denied = await request.get(
        `${API_BASE}/api/admin/support/consents/${consent.id}/diagnostics`,
        { headers: peerHeaders },
      );
      expect(denied.status()).toBe(403);
    } finally {
      await restore();
      const revoked = await request.post(
        `${API_BASE}/api/support/consents/${consent.id}/revoke`,
        { headers: ownerHeaders },
      );
      expect(revoked.status()).toBe(200);
    }
  });
});
