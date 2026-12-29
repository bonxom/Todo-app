import {
  expect,
  test,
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
  revokeStaffCapabilityForTest,
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const CONSOLE_ENABLED = adminConsoleEnabled();
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();
const ADMIN_ID = "64b7a9f1c2d3e4f5a6b7c8d9";
const TARGET_ID = "64b7a9f1c2d3e4f5a6b7c8d0";
const ADMIN_EMAIL = "admin@orbit.test";
const TARGET_EMAIL = "target@orbit.test";
const TOKEN = "synthetic-entitlements-token";

type Plan = "FREE" | "PRO";
type Mode = "report_only" | "enforce";

interface EntitlementSummary {
  plan: Plan;
  planRevision: number;
  mode: Mode;
  limits: {
    planDefaultAiOperationsPerDay: number;
    overrideLimit: number | null;
    aiOperationsPerDay: number;
    storageBytes: number;
  };
  usage: {
    aiOperationsToday: number;
    aiRemainingToday: number;
    aiOverLimitToday: boolean;
    storageBytes: number;
    storageOverLimit: boolean;
    dayStart: string;
    resetsAt: string;
  };
}

const summary = (
  plan: Plan,
  overrides: {
    mode?: Mode;
    planRevision?: number;
    limit?: number;
    used?: number;
    storageBytes?: number;
  } = {},
): EntitlementSummary => {
  const planMax = plan === "PRO" ? 500 : 50;
  const limit = overrides.limit ?? planMax;
  const used = overrides.used ?? 7;
  return {
    plan,
    planRevision: overrides.planRevision ?? 0,
    mode: overrides.mode ?? "report_only",
    limits: {
      planDefaultAiOperationsPerDay: planMax,
      overrideLimit: limit === planMax ? null : limit,
      aiOperationsPerDay: limit,
      storageBytes: plan === "PRO" ? 5000000000 : 100000000,
    },
    usage: {
      aiOperationsToday: used,
      aiRemainingToday: Math.max(0, limit - used),
      aiOverLimitToday: used > limit,
      storageBytes: overrides.storageBytes ?? 20000000,
      storageOverLimit: false,
      dayStart: "2026-12-29T00:00:00.000Z",
      resetsAt: "2026-12-30T00:00:00.000Z",
    },
  };
};

const accountObject = (id: string, role: "ADMIN" | "USER", email: string) => ({
  _id: id,
  id,
  name: role === "ADMIN" ? "Synthetic Admin" : "Synthetic User",
  email,
  role,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  avatarUrl: "",
});

function reply(
  route: Route,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  return route.fulfill({
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

async function openFixture(
  page: Page,
  who: { id: string; email: string; role: "ADMIN" | "USER" },
  options: {
    language?: "en" | "vi";
    theme?: "light" | "dark";
    paths?: (
      route: Route,
      path: string,
      method: string,
      url: URL,
    ) => boolean | Promise<boolean>;
  } = {},
) {
  await page.addInitScript(
    ({ user, token, language, theme }) => {
      if (window.sessionStorage.getItem("__entitlementsFixture")) return;
      localStorage.clear();
      localStorage.setItem("token", token);
      localStorage.setItem("refreshToken", "synthetic-refresh");
      localStorage.setItem("user", JSON.stringify(user));
      localStorage.setItem("orbit.ui-version", "v2");
      localStorage.setItem("orbit.language", language);
      localStorage.setItem("orbit-theme", theme);
      window.sessionStorage.setItem("__entitlementsFixture", "1");
    },
    {
      user: accountObject(who.id, who.role, who.email),
      token: TOKEN,
      language: options.language ?? "en",
      theme: options.theme ?? "light",
    },
  );
  const user = accountObject(who.id, who.role, who.email);
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname.replace(/\/+$/, "") || "/";
      const method = request.method();
      if (await options.paths?.(route, path, method, url)) return;
      if (path === "/api/auth/me") return reply(route, 200, user);
      if (path === "/api/auth/refresh") {
        return reply(route, 200, { token: TOKEN, accessToken: TOKEN, user });
      }
      if (path === "/api/auth/logout") {
        return reply(route, 200, { message: "Logged out" });
      }
      if (path === "/api/tasks") {
        return reply(route, 200, {
          data: [],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      }
      if (path === "/api/categories" || path === "/api/projects") {
        return reply(route, 200, []);
      }
      if (path === "/api/stats") {
        return reply(route, 200, {
          totalTasks: 0,
          completedTasks: 0,
          inProgressTasks: 0,
          pendingTasks: 0,
          givenUpTasks: 0,
          dailyStats: [],
          categoryStats: [],
        });
      }
      if (path.startsWith("/api/notifications")) {
        return reply(
          route,
          200,
          path.endsWith("unread-count")
            ? { count: 0 }
            : {
                data: [],
                pageInfo: {
                  pageNo: 1,
                  pageSize: 10,
                  totalCount: 0,
                  totalPage: 0,
                },
              },
        );
      }
      if (path.startsWith("/api/ai/")) {
        return reply(
          route,
          200,
          path.endsWith("/capabilities")
            ? { taskProposals: false }
            : { data: path.endsWith("/latest") ? null : [] },
        );
      }
      return reply(route, 404, {
        code: "COMMON_0002",
        message: `Unhandled ${method} ${path}`,
      });
    },
  );
}

const planCard = (page: Page): Locator =>
  page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: /^(Plan|Gói)/i }) })
    .first();

async function expectNoPurchaseCta(scope: Page | Locator) {
  await expect(
    scope.getByRole("button", {
      name: /upgrade|billing|payment|checkout|thanh toán/i,
    }),
  ).toHaveCount(0);
  await expect(
    scope.getByRole("link", {
      name: /upgrade|billing|payment|checkout|thanh toán/i,
    }),
  ).toHaveCount(0);
}

async function expectPlanChangeUnavailable(page: Page) {
  const change = page.getByRole("button", { name: /^Change plan$|^Đổi gói$/i });
  if ((await change.count()) > 0) {
    await expect(change.first()).toBeDisabled();
  }
}

test.describe("account entitlements deterministic flows", () => {
  test("Profile plan card shows overage, effective quota, storage and no billing action", async ({
    page,
  }) => {
    await openFixture(
      page,
      { id: TARGET_ID, email: TARGET_EMAIL, role: "USER" },
      {
        paths: async (route, path) => {
          if (path !== "/api/entitlements/me") return false;
          await reply(
            route,
            200,
            summary("FREE", {
              limit: 20,
              used: 25,
              storageBytes: 100000000,
            }),
          );
          return true;
        },
      },
    );
    await page.goto("/v2/settings?section=profile");
    const card = planCard(page);
    await expect(card).toBeVisible();
    await expect(card.getByText(/Free|Gói Free/i).first()).toBeVisible();
    await expect(card.getByText(/25\s*\/\s*20/)).toBeVisible();
    await expect(
      card.getByText(/100(?:,000,000|\s*MB)/i).first(),
    ).toBeVisible();
    await expect(card.getByText(/UTC/)).toBeVisible();
    await expect(
      card.getByText(/over.?limit|vượt giới hạn/i).first(),
    ).toBeVisible();
    await expect(
      card.getByText("Limits are informational during rollout"),
    ).toBeVisible();
    await expectNoPurchaseCta(card);
  });

  test("Profile error is retryable, localized, never zero and mobile-safe", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let fail = true;
    await openFixture(
      page,
      { id: TARGET_ID, email: TARGET_EMAIL, role: "USER" },
      {
        language: "vi",
        theme: "dark",
        paths: async (route, path) => {
          if (path !== "/api/entitlements/me") return false;
          if (fail) {
            fail = false;
            await reply(route, 503, {
              code: "ENTITLEMENTS_UNAVAILABLE",
              message: "Temporarily unavailable",
            });
            return true;
          }
          await reply(route, 200, summary("PRO", { used: 7 }));
          return true;
        },
      },
    );
    await page.goto("/v2/settings?section=profile");
    const card = planCard(page);
    await expect(card.getByRole("alert")).toBeVisible();
    await expect(card.getByText(/0\s*\/\s*500/)).toHaveCount(0);
    const retry = card.getByRole("button", { name: /thử lại|retry/i });
    expect((await retry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await retry.click();
    await expect(card.getByText("Gói Pro")).toBeVisible();
    await expect(card.getByText(/7\s*\/\s*500/)).toBeVisible();
    await expect(
      card.getByText(
        "Giới hạn chỉ mang tính thông tin trong giai đoạn triển khai",
      ),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  });

  test("Admin detail shows plan diagnostics and keyboard-safe change dialog", async ({
    page,
  }) => {
    test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");
    let plan: Plan = "FREE";
    let revision = 2;
    const firstPut = Promise.withResolvers<void>();
    const pendingPut = Promise.withResolvers<void>();
    const puts: Record<string, unknown>[] = [];
    const detail = {
      id: TARGET_ID,
      name: "Target User",
      email: TARGET_EMAIL,
      role: "USER",
      status: "ACTIVE",
      createdAt: "2026-12-10T09:00:00.000Z",
      accessRevision: 4,
      counts: { tasks: 3, projects: 1, categories: 2 },
      recentEvents: [],
    };
    const adminEntitlements = (mode: Mode) => {
      const base = summary(plan, { planRevision: revision, limit: 20 });
      return {
        account: {
          id: TARGET_ID,
          email: TARGET_EMAIL,
          plan,
          planRevision: revision,
        },
        mode,
        limits: base.limits,
        usage: {
          ...base.usage,
          aiOperationsToday: 25,
          aiRemainingToday: 0,
          aiOverLimitToday: true,
          storageBytes: 100000000,
          storageOverLimit: true,
        },
        recentPlanEvents: [
          {
            id: "evt-plan-1",
            occurredAt: "2026-12-29T12:00:00.000Z",
            actorId: ADMIN_ID,
            targetId: TARGET_ID,
            action: "SET_PLAN",
            reasonCode: "CORRECTION",
            requestId: "req-plan-1",
            before: { plan: "PRO", planRevision: 1 },
            after: { plan, planRevision: revision },
          },
        ],
      };
    };
    await openFixture(
      page,
      { id: ADMIN_ID, email: ADMIN_EMAIL, role: "ADMIN" },
      {
        paths: async (route, path, method) => {
          if (path === "/api/admin/capabilities") {
            await reply(route, 200, {
              capabilities: [
                "overview.read",
                "accounts.read",
                "accounts.readPlans",
                "accounts.managePlans",
              ],
              recovery: true,
            });
            return true;
          }
          if (path === `/api/admin/users/${TARGET_ID}`) {
            await reply(route, 200, detail);
            return true;
          }
          if (path === `/api/admin/users/${TARGET_ID}/entitlements`) {
            await reply(route, 200, adminEntitlements("report_only"), {
              "X-Admin-Writes-Enabled": "true",
              "Access-Control-Expose-Headers": "X-Admin-Writes-Enabled",
            });
            return true;
          }
          if (
            path === `/api/admin/users/${TARGET_ID}/plan` &&
            method === "PUT"
          ) {
            const raw: unknown = route.request().postDataJSON();
            if (
              typeof raw !== "object" ||
              raw === null ||
              !("plan" in raw) ||
              !("expectedPlanRevision" in raw) ||
              !("reasonCode" in raw)
            ) {
              return false;
            }
            const body = {
              plan: raw.plan === "PRO" ? "PRO" : "FREE",
              expectedPlanRevision:
                typeof raw.expectedPlanRevision === "number"
                  ? raw.expectedPlanRevision
                  : -1,
              reasonCode:
                typeof raw.reasonCode === "string" ? raw.reasonCode : "",
            };
            puts.push(body);
            firstPut.resolve();
            if (body.expectedPlanRevision !== revision) {
              revision += 1;
              await reply(route, 409, {
                code: "ADMIN_CONFLICT",
                message: "Account changed",
              });
              return true;
            }
            plan = body.plan;
            revision += 1;
            await pendingPut.promise;
            await reply(route, 200, {
              account: {
                id: TARGET_ID,
                email: TARGET_EMAIL,
                plan,
                planRevision: revision,
              },
              eventId: "evt-plan-2",
            });
            return true;
          }
          if (path === "/api/admin/users") {
            await reply(route, 200, { items: [detail], nextCursor: null });
            return true;
          }
          return false;
        },
      },
    );
    await page.goto(`/admin/users/${TARGET_ID}`);
    await expect(
      page.getByText(TARGET_EMAIL, { exact: false }).first(),
    ).toBeVisible();
    const section = planCard(page);
    await expect(section.getByText(/Free|Gói Free/i).first()).toBeVisible();
    await expect(section).toContainText(/revision|phiên bản/i);
    await expect(section).toContainText("2");
    await expect(section.getByText(/25\s*\/\s*20/)).toBeVisible();
    await expect(
      section.getByText(/over.?limit|vượt giới hạn/i).first(),
    ).toBeVisible();
    await expect(section.getByText(/report.only|chỉ báo cáo/i)).toBeVisible();
    await expect(
      section.getByText(/Correction|Điều chỉnh/i).first(),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^quota$/i })).toHaveCount(0);

    const change = page.getByRole("button", {
      name: /^Change plan$|^Đổi gói$/i,
    });
    await change.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(TARGET_EMAIL)).toBeVisible();
    await expect(dialog.getByText(/Free|Gói Free/i).first()).toBeVisible();
    await expect(
      dialog.getByText(/applies immediately|áp dụng ngay/i),
    ).toBeVisible();
    await expect(dialog.getByText(/override|ghi đè/i)).toBeVisible();
    await expect(
      dialog.getByText(/no billing|no payment|không thanh toán/i),
    ).toBeVisible();
    await expect(dialog.locator('input[type="text"], textarea')).toHaveCount(0);
    const reason = dialog.getByLabel(/reason|lý do/i);
    const options = (await reason.locator("option").allTextContents()).map(
      (t) => t.trim(),
    );
    for (const label of [
      "Support request",
      "Security",
      "Policy",
      "Staff change",
      "Correction",
    ]) {
      expect(options).toContain(label);
    }
    const cancel = dialog.getByRole("button", { name: /Cancel|Hủy/i });
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(change).toBeFocused();

    await change.click();
    const reopened = page.getByRole("dialog");
    const newPlan = reopened.getByLabel(/new plan|gói mới/i);
    const planSelect = (await newPlan.count())
      ? newPlan.first()
      : reopened.getByRole("combobox").first();
    await planSelect.selectOption("PRO");
    await reopened.getByLabel(/reason|lý do/i).selectOption("CORRECTION");
    const confirm = reopened.getByRole("button", {
      name: /^(Change plan|Apply change|Confirm|Xác nhận|Đổi gói)$/i,
    });
    const responsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/admin/users/${TARGET_ID}/plan`) &&
        response.request().method() === "PUT",
    );
    await confirm.dblclick();
    await firstPut.promise;
    const saving = reopened.getByRole("button", {
      name: /^(Saving…|Đang lưu…)$/i,
    });
    await expect(saving).toBeDisabled();
    await expect(reopened).toHaveAttribute("aria-busy", "true");
    expect(puts).toHaveLength(1);
    pendingPut.resolve();
    expect((await responsePromise).status()).toBe(200);
    expect(puts).toHaveLength(1);
    expect(puts[0]).toEqual({
      plan: "PRO",
      expectedPlanRevision: 2,
      reasonCode: "CORRECTION",
    });
    await expect(reopened).toBeHidden();
    await expect(change).toBeFocused();
  });

  test("Admin plan section is read-only without accounts.managePlans or writes and fits mobile", async ({
    page,
  }) => {
    test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");
    await page.setViewportSize({ width: 320, height: 740 });
    const detail = {
      id: TARGET_ID,
      name: "Target User",
      email: TARGET_EMAIL,
      role: "USER",
      status: "ACTIVE",
      createdAt: "2026-12-10T09:00:00.000Z",
      accessRevision: 4,
      counts: { tasks: 3, projects: 1, categories: 2 },
      recentEvents: [],
    };
    const base = summary("FREE", { planRevision: 2 });
    await openFixture(
      page,
      { id: ADMIN_ID, email: ADMIN_EMAIL, role: "ADMIN" },
      {
        paths: async (route, path) => {
          if (path === "/api/admin/capabilities") {
            await reply(route, 200, {
              capabilities: [
                "overview.read",
                "accounts.read",
                "accounts.readPlans",
              ],
              recovery: false,
            });
            return true;
          }
          if (path === `/api/admin/users/${TARGET_ID}`) {
            await reply(route, 200, detail);
            return true;
          }
          if (path === `/api/admin/users/${TARGET_ID}/entitlements`) {
            await reply(route, 200, {
              account: {
                id: TARGET_ID,
                email: TARGET_EMAIL,
                plan: "FREE",
                planRevision: 2,
              },
              mode: "enforce",
              limits: base.limits,
              usage: base.usage,
              recentPlanEvents: [],
            });
            return true;
          }
          if (path === "/api/admin/users") {
            await reply(route, 200, { items: [detail], nextCursor: null });
            return true;
          }
          return false;
        },
      },
    );
    await page.goto(`/admin/users/${TARGET_ID}`);
    await expect(
      page.getByText(TARGET_EMAIL, { exact: false }).first(),
    ).toBeVisible();
    await expectPlanChangeUnavailable(page);
    await expect(page.getByText(/enforce|thực thi/i).first()).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);
  });
});

test.describe("account entitlements live harness", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeAll(() => {
    if (!HARNESS_AVAILABLE && HARNESS_REQUIRED) {
      throw new Error(
        "ORBIT_REQUIRE_ADMIN_HARNESS=1 but no admin harness state exists. Start backend/test/helpers/adminBrowserHarness.ts first.",
      );
    }
  });
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");
  test.skip(
    !HARNESS_AVAILABLE && !HARNESS_REQUIRED,
    "Admin browser harness not running",
  );

  test("admin assigns the other plan and the owner profile reflects it", async ({
    page,
    request,
    browser,
  }) => {
    const harness = readAdminHarness();
    test.skip(
      harness.writesEnabled === false,
      "Run against a writes-enabled harness",
    );
    const owner = harness.user;
    const beforeResponse = await request.get(
      `${API_BASE}/api/entitlements/me`,
      {
        headers: { Authorization: `Bearer ${owner.token}` },
      },
    );
    expect(beforeResponse.status()).toBe(200);
    const before = (await beforeResponse.json()) as EntitlementSummary;
    const nextPlan: Plan = before.plan === "FREE" ? "PRO" : "FREE";

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto(`/admin/users/${owner.id}`);
    await expect(
      page.getByText(owner.email, { exact: false }).first(),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /^Change plan$|^Đổi gói$/i })
      .click();
    const dialog = page.getByRole("dialog");
    await expect(
      dialog.getByText(/no billing|no payment|không thanh toán/i),
    ).toBeVisible();
    const newPlan = dialog.getByLabel(/new plan|gói mới/i);
    const planSelect = (await newPlan.count())
      ? newPlan.first()
      : dialog.getByRole("combobox").first();
    await planSelect.selectOption(nextPlan);
    await dialog.getByLabel(/reason|lý do/i).selectOption("CORRECTION");
    const [response] = await Promise.all([
      page.waitForResponse(
        (candidate) =>
          candidate.url().endsWith(`/api/admin/users/${owner.id}/plan`) &&
          candidate.request().method() === "PUT",
      ),
      dialog
        .getByRole("button", {
          name: /^(Change plan|Apply change|Confirm|Xác nhận|Đổi gói)$/i,
        })
        .click(),
    ]);
    expect(response.status()).toBe(200);
    const body = (await response.json()) as {
      account: { id: string; email: string; plan: Plan; planRevision: number };
      eventId: string;
    };
    expect(body.account).toEqual({
      id: owner.id,
      email: owner.email,
      plan: nextPlan,
      planRevision: before.planRevision + 1,
    });
    expect(body.eventId).toEqual(expect.any(String));
    await expect(dialog).toBeHidden();

    const ownerContext = await browser.newContext();
    const ownerPage = await ownerContext.newPage();
    try {
      await loginAdmin(ownerPage, "user", { version: "v2" });
      await ownerPage.goto("/v2/settings?section=profile");
      const card = planCard(ownerPage);
      await expect(
        card
          .getByText(nextPlan === "PRO" ? /Pro|Gói Pro/i : /Free|Gói Free/i)
          .first(),
      ).toBeVisible();
      await expect(card.getByText(/UTC/)).toBeVisible();
      await expectNoPurchaseCta(card);
      const afterResponse = await ownerPage.request.get(
        `${API_BASE}/api/entitlements/me`,
        { headers: { Authorization: `Bearer ${owner.token}` } },
      );
      expect(afterResponse.status()).toBe(200);
      const after = (await afterResponse.json()) as EntitlementSummary;
      expect(after.plan).toBe(nextPlan);
      expect(after.planRevision).toBe(body.account.planRevision);
      expect(after.limits.aiOperationsPerDay).toBe(
        nextPlan === "PRO" ? 500 : 50,
      );
    } finally {
      await ownerContext.close();
    }
  });

  test("writes-disabled harness keeps plan section read-only and rejects PUT", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    test.skip(
      harness.writesEnabled !== false,
      "Run against a writes-disabled harness",
    );
    const headers = { Authorization: `Bearer ${harness.admin.token}` };
    const detail = await request.get(
      `${API_BASE}/api/admin/users/${harness.user.id}/entitlements`,
      { headers },
    );
    expect(detail.status()).toBe(200);
    const detailBody = (await detail.json()) as {
      account: { plan: Plan; planRevision: number };
      mode: Mode;
    };
    const attempted = await request.put(
      `${API_BASE}/api/admin/users/${harness.user.id}/plan`,
      {
        headers,
        data: {
          plan: detailBody.account.plan === "FREE" ? "PRO" : "FREE",
          expectedPlanRevision: detailBody.account.planRevision,
          reasonCode: "CORRECTION",
        },
      },
    );
    expect(attempted.status()).toBe(503);
    const attemptBody = (await attempted.json()) as { code: string };
    expect(attemptBody.code).toBe("ADMIN_WRITES_DISABLED");

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto(`/admin/users/${harness.user.id}`);
    await expect(
      page.getByText(harness.user.email, { exact: false }).first(),
    ).toBeVisible();
    await expectPlanChangeUnavailable(page);
    const refreshed = await request.get(
      `${API_BASE}/api/admin/users/${harness.user.id}/entitlements`,
      { headers },
    );
    expect(refreshed.status()).toBe(200);
    const refreshedBody = (await refreshed.json()) as {
      account: { planRevision: number };
    };
    expect(refreshedBody.account.planRevision).toBe(
      detailBody.account.planRevision,
    );
  });

  test("live capability revocation denies plan reads until restored", async ({
    request,
  }) => {
    const harness = readAdminHarness();
    test.skip(
      harness.writesEnabled === false,
      "Run against a writes-enabled harness",
    );
    const restore = await revokeStaffCapabilityForTest(
      request,
      API_BASE,
      harness.admin.token,
      harness.peer.id,
      "accounts.readPlans",
    );
    try {
      const denied = await request.get(
        `${API_BASE}/api/admin/users/${harness.user.id}/entitlements`,
        { headers: { Authorization: `Bearer ${harness.peer.token}` } },
      );
      expect(denied.status()).toBe(403);
    } finally {
      await restore();
    }
    const allowed = await request.get(
      `${API_BASE}/api/admin/users/${harness.user.id}/entitlements`,
      { headers: { Authorization: `Bearer ${harness.peer.token}` } },
    );
    expect(allowed.status()).toBe(200);
  });
});
