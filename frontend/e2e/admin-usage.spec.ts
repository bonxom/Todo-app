import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type Route,
} from "@playwright/test";
import {
  ADMIN_HARNESS_SERVER_URL,
  adminConsoleEnabled,
  hasAdminHarness,
  loginAdmin,
  readAdminHarness,
  requireAdminHarness,
  type AdminHarnessAccount,
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const CONSOLE_ENABLED = adminConsoleEnabled();
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();
const ACCESS_TOKEN =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6InVzLXN5bnRoZXRpYy1hZG1pbiIsInNlc3Npb25WZXJzaW9uIjoxLCJleHAiOjQxMDI0NDQ4MDB9.synthetic-signature";
const AS_OF = "2026-12-29T12:00:00.000Z";
const OWNER_A = "64b7a9f1c2d3e4f5a6b7c8d9";
const OWNER_B = "64b7a9f1c2d3e4f5a6b7c8d0";
const PRIVATE_SENTINEL = "PRIVATE_PROMPT_SENTINEL_DO_NOT_RENDER";

const metrics = (overrides: Record<string, unknown> = {}) => ({
  operations: 3,
  attempts: 4,
  outcomes: { success: 2, error: 1, cancelled: 0, pending: 0, unknown: 1 },
  latency: { known: 2, totalMs: 900, averageMs: 450, maxMs: 600 },
  inputTokens: { known: 12, unknown: 1 },
  outputTokens: { known: 3, unknown: 2 },
  estimatedCost: { currency: "USD", microUsd: 12500, unknownAttempts: 1 },
  ...overrides,
});

const zeroMetrics = () =>
  metrics({
    operations: 0,
    attempts: 0,
    outcomes: { success: 0, error: 0, cancelled: 0, pending: 0, unknown: 0 },
    latency: { known: 0, totalMs: 0, averageMs: null, maxMs: null },
    inputTokens: { known: 0, unknown: 0 },
    outputTokens: { known: 0, unknown: 0 },
    estimatedCost: { currency: "USD", microUsd: 0, unknownAttempts: 0 },
  });

const report = (
  totals = metrics(),
  overrides: Record<string, unknown> = {},
) => ({
  asOf: AS_OF,
  from: "2026-12-23T00:00:00.000Z",
  before: "2026-12-29T00:00:00.000Z",
  currency: "USD",
  precision: 6,
  groupBy: "owner",
  totals,
  days: [
    { date: "2026-12-23", ...metrics() },
    { date: "2026-12-24", ...zeroMetrics() },
  ],
  rows: [
    {
      key: OWNER_A,
      ...metrics({ operations: 2, attempts: 3 }),
      prompt: PRIVATE_SENTINEL,
    },
    {
      key: OWNER_B,
      ...metrics({ operations: 1, attempts: 1 }),
      prompt: PRIVATE_SENTINEL,
    },
  ],
  nextCursor: null,
  ...overrides,
});

interface MockQuotaPolicy {
  ownerId: string;
  plan: "FREE" | "PRO";
  planDefaultLimit: number;
  overrideLimit: number | null;
  effectiveDailyLimit: number;
  revision: number;
  updatedAt: string | null;
  today: {
    date: string;
    used: number;
    wouldDeny: number;
    remaining: number;
    overLimit: boolean;
  };
}

type UsageHarnessResponse = {
  rows: Record<string, unknown>[];
  [key: string]: unknown;
};

interface QuotaHarnessResponse {
  policy: {
    overrideLimit: number | null;
    effectiveDailyLimit: number;
    planDefaultLimit: number;
    revision: number;
  };
}

interface UsageFixture {
  puts: Record<string, unknown>[];
  usageQueries: Record<string, string>[];
  quotaQueries: string[];
  getPolicy: (ownerId: string) => MockQuotaPolicy;
  setWritesEnabled: (enabled: boolean) => void;
  setMode: (mode: "report_only" | "enforce") => void;
  setReport: (next: Record<string, unknown>) => void;
  dropNextPutResponse: () => void;
  forceConflictOnNextPut: () => void;
}

function installDeterministicUsageFixture(
  page: Page,
  options: {
    writesEnabled?: boolean;
    report?: Record<string, unknown>;
    language?: "en" | "vi";
  } = {},
): Promise<UsageFixture> {
  const policies = new Map<string, MockQuotaPolicy>();
  const policyFor = (
    ownerId: string,
    overrideLimit: number | null,
    revision: number,
  ): MockQuotaPolicy => ({
    ownerId,
    plan: ownerId === OWNER_B ? "PRO" : "FREE",
    planDefaultLimit: ownerId === OWNER_B ? 500 : 50,
    overrideLimit,
    effectiveDailyLimit: overrideLimit ?? (ownerId === OWNER_B ? 500 : 50),
    revision,
    updatedAt: overrideLimit === null ? null : "2026-12-29T10:00:00.000Z",
    today: {
      date: "2026-12-29",
      used: 7,
      wouldDeny: 2,
      remaining: 43,
      overLimit: false,
    },
  });
  policies.set(OWNER_A, policyFor(OWNER_A, null, 2));
  policies.set(OWNER_B, policyFor(OWNER_B, null, 0));
  const state = {
    writesEnabled: options.writesEnabled ?? true,
    mode: "report_only" as "report_only" | "enforce",
    report: options.report ?? report(),
    nextPutStatus: 0 as 0 | 409 | 503,
    dropNextPutResponse: false,
    nextEvent: 1,
  };
  const fixture: UsageFixture = {
    puts: [],
    usageQueries: [],
    quotaQueries: [],
    getPolicy: (ownerId) => policies.get(ownerId)!,
    setWritesEnabled: (enabled) => {
      state.writesEnabled = enabled;
    },
    setMode: (mode) => {
      state.mode = mode;
    },
    setReport: (next) => {
      state.report = next;
    },
    dropNextPutResponse: () => {
      state.dropNextPutResponse = true;
    },
    forceConflictOnNextPut: () => {
      state.nextPutStatus = 409;
    },
  };

  const identity = {
    _id: "synthetic-admin-id",
    id: "synthetic-admin-id",
    name: "Synthetic Admin",
    email: "admin@orbit.test",
    role: "ADMIN",
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
    avatarUrl: "",
  };

  return (async () => {
    await page.addInitScript(
      ({ token, user, language }) => {
        if (window.sessionStorage.getItem("__adminUsageE2eInitialized")) return;
        localStorage.clear();
        localStorage.setItem("token", token);
        localStorage.setItem("refreshToken", "synthetic-refresh-token");
        localStorage.setItem("user", JSON.stringify(user));
        localStorage.setItem("orbit.ui-version", "v2");
        localStorage.setItem("orbit.language", language);
        window.sessionStorage.setItem("__adminUsageE2eInitialized", "1");
      },
      {
        token: ACCESS_TOKEN,
        user: identity,
        language: options.language ?? "en",
      },
    );

    const respondJson = (route: Route, status: number, body: unknown) =>
      route.fulfill({
        status,
        headers: {
          "content-type": "application/json",
          "cache-control": "private, no-store",
        },
        body: JSON.stringify(body),
      });

    const parseQuery = (url: URL) => {
      const values: Record<string, string> = {};
      url.searchParams.forEach((value, key) => {
        values[key] = value;
      });
      return values;
    };

    const quotaDetail = (ownerId: string) => ({
      asOf: AS_OF,
      mode: state.mode,
      writesEnabled: state.writesEnabled,
      planDefaults: { FREE: 50, PRO: 500 },
      policy: policies.get(ownerId) ?? policyFor(ownerId, null, 0),
    });

    const cursorBindings = new Map<string, string>();

    await page.route(
      (url) => url.pathname.startsWith("/api/"),
      async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const pathname = url.pathname.replace(/\/+$/, "") || "/";
        const method = request.method();
        if (pathname === "/api/auth/me" && method === "GET") {
          return respondJson(route, 200, identity);
        }
        if (pathname === "/api/auth/refresh" && method === "POST") {
          return respondJson(route, 200, {
            token: ACCESS_TOKEN,
            accessToken: ACCESS_TOKEN,
            user: identity,
          });
        }
        if (pathname === "/api/auth/logout" && method === "POST") {
          return respondJson(route, 200, { message: "Logged out" });
        }
        if (pathname.includes("/api/admin/")) {
          if (request.headers()["authorization"] !== `Bearer ${ACCESS_TOKEN}`) {
            return respondJson(route, 401, {
              code: "AUTH_SESSION_REVOKED",
              message: "Session is no longer valid",
            });
          }
          if (pathname === "/api/admin/capabilities" && method === "GET") {
            return respondJson(route, 200, {
              capabilities: [
                "overview.read",
                "accounts.read",
                "accounts.manage",
                "audit.read",
                "usage.read",
                "quotas.read",
                "quotas.manage",
                "health.read",
                "announcements.read",
                "announcements.manage",
                "controls.read",
                "controls.manage",
                "skills.read",
                "skills.manage",
                "staff.read",
                "staff.manage",
                "plans.read",
                "plans.manage",
                "support.read",
              ],
              recovery: false,
            });
          }
          if (pathname === "/api/admin/usage" && method === "GET") {
            const query = parseQuery(url);
            fixture.usageQueries.push(query);
            const ownerId = query.ownerId;
            const filteredRows = fixtureRows(
              state.report,
              ownerId,
              query.feature,
              query.model,
            );
            const base = state.report as Record<string, unknown>;
            const fingerprint = JSON.stringify(
              ["ownerId", "feature", "model", "groupBy", "from", "before"].map(
                (key) => query[key] ?? "",
              ),
            );
            if (query.cursor) {
              if (cursorBindings.get(query.cursor) !== fingerprint) {
                return respondJson(route, 400, {
                  code: "ADMIN_0001",
                  message: "Invalid admin request",
                });
              }
              const nextRows = filteredRows.slice(1);
              return respondJson(route, 200, {
                ...base,
                groupBy: query.groupBy || "owner",
                rows: nextRows,
                totals:
                  ownerId && nextRows.length === 0
                    ? zeroMetrics()
                    : base.totals,
                nextCursor: null,
              });
            }
            const nextCursor =
              filteredRows.length > 1 &&
              typeof base.nextCursor === "string" &&
              base.nextCursor.length > 0
                ? base.nextCursor
                : null;
            if (nextCursor) cursorBindings.set(nextCursor, fingerprint);
            return respondJson(route, 200, {
              ...base,
              groupBy: query.groupBy || "owner",
              rows: filteredRows,
              totals:
                ownerId && filteredRows.length === 0
                  ? zeroMetrics()
                  : base.totals,
              nextCursor,
            });
          }
          if (pathname === "/api/admin/quota" && method === "GET") {
            const query = parseQuery(url);
            if (query.ownerId) {
              fixture.quotaQueries.push(query.ownerId);
              if (!query.ownerId.match(/^[0-9a-f]{24}$/)) {
                return respondJson(route, 400, {
                  code: "ADMIN_0001",
                  message: "Invalid admin request",
                });
              }
              return respondJson(route, 200, quotaDetail(query.ownerId));
            }
            const overrides = [...policies.values()].filter(
              (policy) => policy.overrideLimit !== null,
            );
            return respondJson(route, 200, {
              asOf: AS_OF,
              mode: state.mode,
              writesEnabled: state.writesEnabled,
              planDefaults: { FREE: 50, PRO: 500 },
              items: overrides,
              nextCursor: null,
            });
          }
          if (pathname === "/api/admin/quota" && method === "PUT") {
            const body = request.postDataJSON() as Record<string, unknown>;
            fixture.puts.push(body);
            if (!state.writesEnabled) {
              return respondJson(route, 403, {
                code: "ADMIN_0002",
                message: "Admin action is not allowed",
              });
            }
            if (state.nextPutStatus === 409) {
              state.nextPutStatus = 0;
              const current = policies.get(String(body.ownerId));
              if (current) {
                current.overrideLimit = 90;
                current.effectiveDailyLimit = 90;
                current.revision += 1;
              }
              return respondJson(route, 409, {
                code: "ADMIN_0004",
                message: "Account state conflict",
              });
            }
            const ownerId = String(body.ownerId);
            const current = policies.get(ownerId);
            if (!current || current.revision !== body.expectedRevision) {
              return respondJson(route, 409, {
                code: "ADMIN_0004",
                message: "Account state conflict",
              });
            }
            const overrideLimit =
              body.dailyLimit === null ? null : Number(body.dailyLimit);
            current.overrideLimit = overrideLimit;
            current.effectiveDailyLimit =
              overrideLimit ?? current.planDefaultLimit;
            current.revision += 1;
            current.updatedAt =
              overrideLimit === null ? null : new Date().toISOString();
            const result = {
              policy: { ...current },
              eventId: `event-${state.nextEvent++}`,
            };
            if (state.dropNextPutResponse) {
              state.dropNextPutResponse = false;
              return route.abort("failed");
            }
            return respondJson(route, 200, result);
          }
          if (pathname === "/api/admin/overview" && method === "GET") {
            return respondJson(route, 200, {
              asOf: AS_OF,
              total: 0,
              active: 0,
              suspended: 0,
              registrations7d: 0,
              dailyRegistrations: [],
              recentEvents: [],
            });
          }
          if (pathname === "/api/admin/users" && method === "GET") {
            return respondJson(route, 200, { items: [], nextCursor: null });
          }
        }
        return respondJson(route, 404, {
          message: `Unhandled ${method} ${pathname}`,
        });
      },
    );
    return fixture;
  })();
}

function fixtureRows(
  base: Record<string, unknown>,
  ownerId?: string,
  feature?: string,
  model?: string,
) {
  const rows = Array.isArray(base.rows)
    ? (base.rows as Record<string, unknown>[])
    : [];
  let selected = rows;
  if (ownerId) selected = selected.filter((row) => row.key === ownerId);
  if (feature)
    selected = selected.filter(() => feature === "chat" || feature === "agent");
  if (model)
    selected = selected.filter(
      () => model === "gpt-4o-mini" || model === "gpt-4.1",
    );
  return selected;
}

async function openUsage(page: Page, width = 1440) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto("/admin/usage");
  await expect(
    page.getByRole("heading", { name: /Usage|Sử dụng AI/i }).first(),
  ).toBeVisible();
}

function quotaTrigger(row: Locator) {
  return row
    .getByRole("button", { name: /quota|daily limit|hạn mức/i })
    .first();
}

async function openQuotaFor(page: Page, ownerId: string) {
  const row = page.getByRole("row", { name: new RegExp(ownerId) }).first();
  await expect(row).toBeVisible();
  await quotaTrigger(row).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

function field(container: Locator, label: RegExp) {
  return container.getByLabel(label).first();
}

async function submitQuotaChange(
  dialog: Locator,
  limit: number,
  reason = "CORRECTION",
) {
  const limitField = field(dialog, /Daily limit|Hạn mức mỗi ngày/i);
  await limitField.fill(String(limit));
  const reasonSelect = field(dialog, /reason|lý do/i);
  if ((await reasonSelect.evaluate((node) => node.tagName)) === "SELECT") {
    await reasonSelect.selectOption(reason);
  } else {
    await reasonSelect.click();
    await dialog
      .page()
      .getByRole("option", { name: /Correction|Điều chỉnh/i })
      .first()
      .click();
  }
  const save = dialog.getByRole("button", { name: /^Save$|^Lưu$/i }).first();
  await expect(save).toBeEnabled();
  await save.click();
  const confirm = dialog
    .getByRole("button", { name: /^(Confirm|Xác nhận)/i })
    .first();
  if ((await confirm.count()) > 0 && (await confirm.isVisible())) {
    await confirm.click();
  }
}

test.describe("admin usage deterministic routes — enabled build", () => {
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");

  test("shows unknown vs zero, filters, paging and private fields stay out of DOM and storage", async ({
    page,
  }) => {
    const fixture = await installDeterministicUsageFixture(page, {
      report: report(
        metrics({
          estimatedCost: {
            currency: "USD",
            microUsd: null,
            unknownAttempts: 4,
          },
        }),
      ),
    });
    await openUsage(page);
    const body = page.locator("body");
    await expect(body).toContainText(/Estimated cost \(USD\)/i);
    await expect(body).toContainText(/Estimated, not billed/i);
    await expect(body).toContainText(/Unknown|Chưa rõ/i);
    await expect(body).not.toContainText(/\$\s*0\.00\b/);
    await expect(body).toContainText(/overlap|chồng lấn|trùng nhau/i);
    await expect(
      page.getByRole("row", { name: new RegExp(OWNER_A) }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("columnheader", { name: /2026-12-24/ })
        .or(page.getByText("2026-12-24").first()),
    ).toBeVisible();

    await field(page, /Owner|Account ID|Chủ sở hữu/i).fill(OWNER_A);
    await field(page, /^Model$/i).fill("gpt-4o-mini");
    await field(page, /^Feature$/i).selectOption("chat");
    await field(page, /Group by/i).selectOption("model");
    await page
      .getByRole("button", { name: /^(Apply|Filter|Áp dụng|Lọc)/i })
      .click();
    await expect.poll(() => fixture.usageQueries.length).toBeGreaterThan(1);
    const filtered = fixture.usageQueries.at(-1)!;
    expect(filtered).toMatchObject({
      ownerId: OWNER_A,
      model: "gpt-4o-mini",
      feature: "chat",
      groupBy: "model",
    });
    expect(filtered.from).toBeTruthy();
    expect(filtered.before).toBeTruthy();
    await expect(
      page.getByRole("row", { name: new RegExp(OWNER_B) }),
    ).toHaveCount(0);

    const sentinel = PRIVATE_SENTINEL;
    const dom = await page.locator("body").textContent();
    expect(dom ?? "").not.toContain(sentinel);
    expect(page.url()).not.toContain(sentinel);
    expect(page.url()).not.toContain(OWNER_A);
    const storage = await page.evaluate(() =>
      JSON.stringify({ ...localStorage, ...sessionStorage }),
    );
    expect(storage).not.toContain(sentinel);
    expect(storage).not.toContain(OWNER_A);

    fixture.setReport(
      report(zeroMetrics(), {
        days: [{ date: "2026-12-23", ...zeroMetrics() }],
        rows: [],
      }),
    );
    await field(page, /Owner|Account ID|Chủ sở hữu/i).fill("");
    await field(page, /^Model$/i).fill("");
    await field(page, /^Feature$/i).selectOption("");
    await field(page, /Group by/i).selectOption("owner");
    await page
      .getByRole("button", { name: /^(Apply|Filter|Áp dụng|Lọc)/i })
      .click();
    await expect(body).toContainText(/No AI usage in this period/i);
    await expect(body).toContainText(/\$0\.000000/);
    await expect(body).not.toContainText(/\$0\.00\b(?!0)/);

    fixture.setReport(report(metrics(), { nextCursor: "cursor-1" }));
    await field(page, /^Model$/i).fill("gpt-4o-mini");
    await field(page, /Group by/i).selectOption("model");
    const queriesBeforeFirstPage = fixture.usageQueries.length;
    await page
      .getByRole("button", { name: /^(Apply|Filter|Áp dụng|Lọc)/i })
      .click();
    await expect
      .poll(() => fixture.usageQueries.length)
      .toBeGreaterThan(queriesBeforeFirstPage);
    const firstPage = fixture.usageQueries.at(-1)!;
    expect(firstPage).toMatchObject({
      model: "gpt-4o-mini",
      groupBy: "model",
    });
    expect(firstPage.cursor).toBeUndefined();
    await expect(
      page.getByRole("row", { name: new RegExp(OWNER_A) }),
    ).toBeVisible();
    const next = page.getByRole("button", { name: /^(Next|Tiếp|Trang sau)$/i });
    await expect(next).toBeEnabled();
    const queriesBeforeNext = fixture.usageQueries.length;
    await next.click();
    await expect
      .poll(() => fixture.usageQueries.length)
      .toBeGreaterThan(queriesBeforeNext);
    const secondPage = fixture.usageQueries.at(-1)!;
    expect(secondPage).toMatchObject({
      model: "gpt-4o-mini",
      groupBy: "model",
      cursor: "cursor-1",
      from: firstPage.from,
      before: firstPage.before,
    });
    expect(secondPage.ownerId).toBeUndefined();
    expect(secondPage.feature).toBeUndefined();
    await expect(
      page.getByRole("row", { name: new RegExp(OWNER_A) }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("row", { name: new RegExp(OWNER_B) }),
    ).toBeVisible();
    await expect(next).toBeDisabled();

    await field(page, /^Model$/i).fill("gpt-4.1");
    const queriesBeforeRebind = fixture.usageQueries.length;
    await page
      .getByRole("button", { name: /^(Apply|Filter|Áp dụng|Lọc)/i })
      .click();
    await expect
      .poll(() => fixture.usageQueries.length)
      .toBeGreaterThan(queriesBeforeRebind);
    const rebound = fixture.usageQueries.at(-1)!;
    expect(rebound).toMatchObject({ model: "gpt-4.1", groupBy: "model" });
    expect(rebound.cursor).toBeUndefined();
    await expect(
      page.getByRole("row", { name: new RegExp(OWNER_A) }),
    ).toBeVisible();
  });

  test("disabled writes keeps quota read-only and never sends PUT", async ({
    page,
  }) => {
    const fixture = await installDeterministicUsageFixture(page, {
      writesEnabled: false,
    });
    await openUsage(page);
    const dialog = await openQuotaFor(page, OWNER_A);
    await expect(dialog).toContainText(OWNER_A);
    await expect(dialog).toContainText(/Plan default/i);
    await expect(dialog).toContainText(/No override/i);
    await expect(dialog).toContainText(/Report only|Chỉ báo cáo/i);
    await expect(dialog).toContainText(/Admin changes are disabled/i);
    await expect(field(dialog, /Daily limit/i)).toBeDisabled();
    await expect(
      dialog.getByRole("button", { name: /^Save$|^Lưu$/i }),
    ).toBeDisabled();
    await expect(
      dialog.getByRole("button", { name: /Clear override/i }),
    ).toBeDisabled();
    await expect(
      dialog.getByRole("button", { name: /Cancel|Hủy/i }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(fixture.puts).toHaveLength(0);
  });

  test("confirmed quota change, conflict refresh and lost-response reconciliation", async ({
    page,
  }) => {
    const fixture = await installDeterministicUsageFixture(page);
    await openUsage(page);
    let dialog = await openQuotaFor(page, OWNER_A);
    expect(fixture.quotaQueries.at(-1)).toBe(OWNER_A);

    const save = dialog.getByRole("button", { name: /^Save$|^Lưu$/i });
    await field(dialog, /Daily limit/i).fill("75");
    await expect(save).toBeDisabled();
    await field(dialog, /reason|lý do/i).selectOption("CORRECTION");
    await expect(save).toBeEnabled();
    await save.click();
    const confirm = dialog.getByRole("button", {
      name: /^(Confirm|Xác nhận)/i,
    });
    if ((await confirm.count()) > 0) {
      await confirm.click();
    }
    await expect.poll(() => fixture.puts.length).toBe(1);
    expect(fixture.puts[0]).toEqual({
      ownerId: OWNER_A,
      dailyLimit: 75,
      expectedRevision: 2,
      reasonCode: "CORRECTION",
    });
    dialog = page.getByRole("dialog");
    if (await dialog.isVisible()) await page.keyboard.press("Escape");
    await expect(
      page.getByRole("row", { name: new RegExp(OWNER_A) }),
    ).toContainText(/75/);

    fixture.forceConflictOnNextPut();
    dialog = await openQuotaFor(page, OWNER_A);
    await submitQuotaChange(dialog, 80);
    await expect.poll(() => fixture.puts.length).toBe(2);
    await expect(dialog).toContainText(/changed|conflict|409/i);
    await expect(field(dialog, /Effective limit/i)).toHaveValue("90");
    expect(fixture.puts).toHaveLength(2);
    await submitQuotaChange(dialog, 80);
    await expect.poll(() => fixture.puts.length).toBe(3);
    expect(fixture.puts[2]).toMatchObject({
      dailyLimit: 80,
      expectedRevision: 4,
    });
    if (await page.getByRole("dialog").isVisible())
      await page.keyboard.press("Escape");

    fixture.dropNextPutResponse();
    dialog = await openQuotaFor(page, OWNER_A);
    const quotaReadsBefore = fixture.quotaQueries.length;
    await submitQuotaChange(dialog, 65);
    await expect.poll(() => fixture.puts.length).toBe(4);
    await expect
      .poll(() => fixture.quotaQueries.length)
      .toBeGreaterThan(quotaReadsBefore);
    await expect(dialog).toContainText(
      /could not be confirmed|uncertain|reload|không thể xác nhận/i,
    );
    await expect(field(dialog, /Effective limit/i)).toHaveValue("65");
    await expect.poll(() => fixture.getPolicy(OWNER_A).revision).toBe(6);
    const revisionBeforeRetry = fixture.getPolicy(OWNER_A).revision;
    expect(fixture.puts[3]).toMatchObject({
      ownerId: OWNER_A,
      dailyLimit: 65,
      expectedRevision: 5,
    });
    const retry = dialog.getByRole("button", { name: /^(Retry|Thử lại)$/i });
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect.poll(() => fixture.puts.length).toBe(5);
    expect(fixture.puts[4]).toMatchObject({
      ownerId: OWNER_A,
      dailyLimit: 65,
      expectedRevision: revisionBeforeRetry,
    });
    await expect.poll(() => fixture.getPolicy(OWNER_A).revision).toBe(7);
  });

  test("renders Vietnamese labels and mobile width without overflow", async ({
    page,
  }) => {
    await installDeterministicUsageFixture(page, {
      language: "vi",
      report: report(
        metrics({
          estimatedCost: {
            currency: "USD",
            microUsd: null,
            unknownAttempts: 2,
          },
        }),
      ),
      writesEnabled: false,
    });
    await openUsage(page, 390);
    const body = page.locator("body");
    await expect(body).toContainText(/Sử dụng AI/i);
    await expect(body).toContainText(/Lượt thao tác/i);
    await expect(body).toContainText(/Chi phí ước tính \(USD\)/i);
    await expect(body).toContainText(/Chưa rõ/);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    const dialog = await openQuotaFor(page, OWNER_A);
    await expect(dialog).toContainText(/Hạn mức mỗi ngày/i);
    await expect(dialog).toContainText(/Thay đổi quản trị đang tắt/i);
  });
});

test.describe("admin usage live flows", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");
  test.skip(
    !HARNESS_AVAILABLE && !HARNESS_REQUIRED,
    "Admin browser harness not running; skipping live admin usage tests",
  );

  test.beforeAll(() => {
    if (!HARNESS_AVAILABLE && HARNESS_REQUIRED) {
      throw new Error(
        "ORBIT_REQUIRE_ADMIN_HARNESS=1 but no admin browser harness state file exists. Start backend/test/helpers/adminBrowserHarness.ts first.",
      );
    }
  });

  const apiGet = async <T = Record<string, unknown>>(
    request: APIRequestContext,
    token: string,
    path: string,
  ) => {
    const response = await request.get(`${API_BASE}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return {
      status: response.status(),
      cacheControl: response.headers()["cache-control"],
      body: (await response.json()) as T,
    };
  };

  const clearOverrideIfPresent = async (
    request: APIRequestContext,
    account: AdminHarnessAccount,
    targetId: string,
  ) => {
    const detail = await apiGet<QuotaHarnessResponse>(
      request,
      account.token,
      `/api/admin/quota?ownerId=${targetId}`,
    );
    if (detail.status !== 200 || detail.body.policy.overrideLimit === null)
      return;
    const response = await request.put(`${API_BASE}/api/admin/quota`, {
      headers: { Authorization: `Bearer ${account.token}` },
      data: {
        ownerId: targetId,
        dailyLimit: null,
        expectedRevision: detail.body.policy.revision,
        reasonCode: "CORRECTION",
      },
    });
    expect(response.status()).toBe(200);
  };

  test("reads real usage, filters by owner and exposes quota detail over HTTP", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    const { admin, user } = harness;
    const usageResponse = await apiGet<UsageHarnessResponse>(
      request,
      admin.token,
      "/api/admin/usage",
    );
    expect(usageResponse.status).toBe(200);
    expect(usageResponse.cacheControl).toContain("no-store");
    expect(Object.keys(usageResponse.body).sort()).toEqual([
      "asOf",
      "before",
      "currency",
      "days",
      "from",
      "groupBy",
      "nextCursor",
      "precision",
      "rows",
      "totals",
    ]);
    expect(
      usageResponse.body.rows.every(
        (row: Record<string, unknown>) => !("prompt" in row),
      ),
    ).toBe(true);

    const forbidden = await request.get(`${API_BASE}/api/admin/usage`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(forbidden.status()).toBe(403);
    const anonymous = await request.get(`${API_BASE}/api/admin/usage`);
    expect(anonymous.status()).toBe(401);

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/usage");
    await expect(
      page.getByRole("heading", { name: /Usage|Sử dụng AI/i }).first(),
    ).toBeVisible();
    await field(page, /Owner|Account ID|Chủ sở hữu/i).fill(user.id);
    await page
      .getByRole("button", { name: /^(Apply|Filter|Áp dụng|Lọc)/i })
      .click();
    await expect(
      page.getByRole("row", { name: new RegExp(user.id) }),
    ).toBeVisible();
    expect(page.url()).not.toContain(user.id);

    const dialog = await openQuotaFor(page, user.id);
    await expect(dialog).toContainText(user.id);
    await expect(dialog).toContainText(/Plan default/i);
    await expect(dialog).toContainText(/Report only|Enforced/i);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("saves and clears a quota override with a reason and confirmation", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    if (harness.writesEnabled === false)
      test.skip(true, "Harness writes are disabled");
    const { admin, user } = harness;
    await clearOverrideIfPresent(request, admin, user.id);

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/usage");
    await expect(
      page.getByRole("heading", { name: /Usage|Sử dụng AI/i }).first(),
    ).toBeVisible();
    await field(page, /Owner|Account ID|Chủ sở hữu/i).fill(user.id);
    await page
      .getByRole("button", { name: /^(Apply|Filter|Áp dụng|Lọc)/i })
      .click();
    let dialog = await openQuotaFor(page, user.id);

    await submitQuotaChange(dialog, 55, "SUPPORT_REQUEST");
    await expect
      .poll(async () => {
        const detail = await apiGet<QuotaHarnessResponse>(
          request,
          admin.token,
          `/api/admin/quota?ownerId=${user.id}`,
        );
        return detail.body.policy.overrideLimit;
      })
      .toBe(55);
    const afterSet = await apiGet<QuotaHarnessResponse>(
      request,
      admin.token,
      `/api/admin/quota?ownerId=${user.id}`,
    );
    expect(afterSet.body.policy.effectiveDailyLimit).toBe(55);
    expect(afterSet.body.policy.revision).toBeGreaterThan(0);
    if (await page.getByRole("dialog").isVisible()) {
      await page.keyboard.press("Escape");
    }

    dialog = await openQuotaFor(page, user.id);
    await field(dialog, /reason|lý do/i).selectOption("CORRECTION");
    await dialog
      .getByRole("button", { name: /Clear override|Xóa ghi đè/i })
      .click();
    const confirm = dialog.getByRole("button", {
      name: /^(Confirm|Xác nhận)/i,
    });
    if ((await confirm.count()) > 0) await confirm.click();
    await expect
      .poll(async () => {
        const detail = await apiGet<QuotaHarnessResponse>(
          request,
          admin.token,
          `/api/admin/quota?ownerId=${user.id}`,
        );
        return detail.body.policy.overrideLimit;
      })
      .toBeNull();
    const afterClear = await apiGet<QuotaHarnessResponse>(
      request,
      admin.token,
      `/api/admin/quota?ownerId=${user.id}`,
    );
    expect(afterClear.body.policy.effectiveDailyLimit).toBe(
      afterClear.body.policy.planDefaultLimit,
    );
  });

  test("reconciles a lost PUT response before allowing retry without double-charge", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    if (harness.writesEnabled === false)
      test.skip(true, "Harness writes are disabled");
    const { admin, user } = harness;
    await clearOverrideIfPresent(request, admin, user.id);

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/usage");
    await expect(
      page.getByRole("heading", { name: /Usage|Sử dụng AI/i }).first(),
    ).toBeVisible();
    await field(page, /Owner|Account ID|Chủ sở hữu/i).fill(user.id);
    await page
      .getByRole("button", { name: /^(Apply|Filter|Áp dụng|Lọc)/i })
      .click();
    const dialog = await openQuotaFor(page, user.id);

    let dropped = false;
    await page.route(
      (url) => url.pathname === "/api/admin/quota",
      async (route) => {
        if (route.request().method() !== "PUT" || dropped) {
          await route.fallback();
          return;
        }
        dropped = true;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort("failed");
      },
    );

    const quotaGetBefore = await apiGet<QuotaHarnessResponse>(
      request,
      admin.token,
      `/api/admin/quota?ownerId=${user.id}`,
    );
    await submitQuotaChange(dialog, 61, "CORRECTION");
    const dialogAfterDrop = page.getByRole("dialog");
    await expect(dialogAfterDrop).toBeVisible();
    const retry = dialogAfterDrop.getByRole("button", {
      name: /^(Retry|Thử lại)$/i,
    });
    await expect
      .poll(async () => {
        const detail = await apiGet<QuotaHarnessResponse>(
          request,
          admin.token,
          `/api/admin/quota?ownerId=${user.id}`,
        );
        return detail.body.policy.overrideLimit;
      })
      .toBe(61);
    await expect(dialogAfterDrop).toContainText(
      /could not be confirmed|uncertain|reload|không thể xác nhận/i,
    );
    await expect(field(dialogAfterDrop, /Effective limit/i)).toHaveValue("61");
    await expect(retry).toBeEnabled();
    await page.unroute((url) => url.pathname === "/api/admin/quota");
    await retry.click();
    await expect
      .poll(async () => {
        const detail = await apiGet<QuotaHarnessResponse>(
          request,
          admin.token,
          `/api/admin/quota?ownerId=${user.id}`,
        );
        return detail.body.policy.overrideLimit;
      })
      .toBe(61);
    const after = await apiGet<QuotaHarnessResponse>(
      request,
      admin.token,
      `/api/admin/quota?ownerId=${user.id}`,
    );
    expect(after.body.policy.revision).toBeGreaterThan(
      quotaGetBefore.body.policy.revision,
    );
    await clearOverrideIfPresent(request, admin, user.id);
  });
});
