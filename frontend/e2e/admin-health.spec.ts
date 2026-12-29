import {
  expect,
  test,
  type APIRequestContext,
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
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const CONSOLE_ENABLED = adminConsoleEnabled();
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();

const IDS = [
  "api",
  "mongodb",
  "storage",
  "notificationWorker",
  "push",
  "connector:gmail",
  "connector:outlook",
  "connector:teams",
] as const;
type Id = (typeof IDS)[number];
type Status = "ok" | "degraded" | "unavailable" | "stale" | "unknown";
type Component = {
  id: Id;
  kind: "api" | "mongodb" | "storage" | "worker" | "push" | "connector";
  status: Status;
  reason: string | null;
  observedAt: string | null;
  lastSuccessAt: string | null;
  ageSeconds: number | null;
  windowSeconds: 900 | null;
  instances: { fresh: number; stale: number };
  metrics: Record<string, number | null>;
};
type Health = {
  asOf: string;
  probesEnabled: boolean;
  cadenceSeconds: 60;
  staleAfterSeconds: 180;
  retentionDays: 7;
  overall: Status;
  components: Component[];
};

const HEALTH_KEYS = [
  "asOf",
  "cadenceSeconds",
  "components",
  "overall",
  "probesEnabled",
  "retentionDays",
  "staleAfterSeconds",
];
const COMPONENT_KEYS = [
  "ageSeconds",
  "id",
  "instances",
  "kind",
  "lastSuccessAt",
  "metrics",
  "observedAt",
  "reason",
  "status",
  "windowSeconds",
];
const KINDS: Record<Id, Component["kind"]> = {
  api: "api",
  mongodb: "mongodb",
  storage: "storage",
  notificationWorker: "worker",
  push: "push",
  "connector:gmail": "connector",
  "connector:outlook": "connector",
  "connector:teams": "connector",
};
const WINDOWED: Record<string, true> = {
  notificationWorker: true,
  push: true,
  "connector:gmail": true,
  "connector:outlook": true,
  "connector:teams": true,
};

const respondJson = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
    },
    body: JSON.stringify(body),
  });

function metricsFor(id: Id): Record<string, number | null> {
  if (id === "notificationWorker") {
    return { scanned: 48, inserted: 5, samplesDropped: 0 };
  }
  if (id === "push") {
    return { attempts: 9, delivered: 8, failed: 1, gone: 0, suppressed: 0 };
  }
  if (id.startsWith("connector:")) {
    return {
      success: 12,
      reauthRequired: 0,
      timeout: 0,
      rateLimited: 0,
      unavailable: 0,
      invalidResponse: 0,
      unknown: 0,
    };
  }
  return {};
}

function buildHealth(
  asOf: Date,
  mutate: Partial<Record<Id, Partial<Component>>> = {},
  overall: Status = "ok",
): Health {
  const ago = (seconds: number) =>
    new Date(asOf.getTime() - seconds * 1000).toISOString();
  return {
    asOf: asOf.toISOString(),
    probesEnabled: true,
    cadenceSeconds: 60,
    staleAfterSeconds: 180,
    retentionDays: 7,
    overall,
    components: IDS.map((id): Component => ({
      id,
      kind: KINDS[id],
      status: "ok",
      reason: null,
      observedAt: ago(20),
      lastSuccessAt: ago(20),
      ageSeconds: 20,
      windowSeconds: WINDOWED[id] ? 900 : null,
      instances: { fresh: 1, stale: 0 },
      metrics: metricsFor(id),
      ...mutate[id],
    })),
  };
}

async function installHealthMock(
  page: Page,
  options: { clock?: Date; theme?: "light" | "dark" } = {},
) {
  const now = options.clock ?? new Date();
  const state = {
    outage: false,
    health: buildHealth(now),
    healthRequests: [] as string[],
  };
  const user = {
    _id: "us-health-admin",
    id: "us-health-admin",
    name: "Hana Health",
    email: "hana.health@orbit.test",
    role: "ADMIN",
  };
  const accessToken = "synthetic-health-access-token";
  await page.addInitScript(
    ({ token, account, selectedTheme }) => {
      if (!window.sessionStorage.getItem("__adminHealthInitialized")) {
        localStorage.clear();
        localStorage.setItem("token", token);
        localStorage.setItem("refreshToken", "synthetic-health-refresh");
        localStorage.setItem("user", JSON.stringify(account));
        localStorage.setItem("orbit-theme", selectedTheme);
        localStorage.setItem("orbit.language", "en");
        localStorage.setItem("orbit.ui-version", "v2");
        window.sessionStorage.setItem("__adminHealthInitialized", "1");
      }
    },
    {
      token: accessToken,
      account: user,
      selectedTheme: options.theme ?? "light",
    },
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      const method = request.method();
      if (pathname === "/api/auth/me" && method === "GET") {
        return respondJson(route, 200, user);
      }
      if (pathname === "/api/auth/refresh" && method === "POST") {
        return respondJson(route, 200, {
          token: accessToken,
          accessToken,
          refreshToken: "synthetic-health-refresh",
          user,
        });
      }
      if (pathname === "/api/auth/logout" && method === "POST") {
        return respondJson(route, 200, { message: "Logged out" });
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
      if (pathname === "/api/admin/health" && method === "GET") {
        state.healthRequests.push(url.search);
        if (state.outage) {
          return respondJson(route, 503, {
            code: "COMMON_0003",
            message: "Service unavailable",
          });
        }
        return respondJson(route, 200, state.health);
      }
      if (pathname.startsWith("/api/admin/")) {
        return respondJson(route, 404, {
          code: "COMMON_0004",
          message: "Not found",
        });
      }
      return route.abort("aborted").catch(() => undefined);
    },
  );
  return state;
}

test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  if (!HARNESS_AVAILABLE && HARNESS_REQUIRED) {
    throw new Error(
      "ORBIT_REQUIRE_ADMIN_HARNESS=1 but no admin browser harness state file exists. Start backend/test/helpers/adminBrowserHarness.ts first.",
    );
  }
});

test.describe("admin health live API contract", () => {
  test.skip(
    !HARNESS_AVAILABLE && !HARNESS_REQUIRED,
    "Admin browser harness not running; skipping live admin health tests",
  );
  test.skip(
    !CONSOLE_ENABLED,
    "Run live health tests with VITE_ADMIN_CONSOLE_ENABLED=true",
  );

  test("returns exact health keys, ordered components and no-store with probes off", async ({
    request,
  }: {
    request: APIRequestContext;
  }) => {
    const { admin, user } = readAdminHarness();
    const anonymous = await request.get(`${API_BASE}/api/admin/health`);
    expect(anonymous.status()).toBe(401);
    expect(anonymous.headers()["cache-control"]).toContain("no-store");

    const forbidden = await request.get(`${API_BASE}/api/admin/health`, {
      headers: { Authorization: `Bearer ${user.token}` },
    });
    expect(forbidden.status()).toBe(403);
    expect(forbidden.headers()["cache-control"]).toContain("no-store");

    const response = await request.get(`${API_BASE}/api/admin/health`, {
      headers: { Authorization: `Bearer ${admin.token}` },
    });
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
    const health = (await response.json()) as Health;
    expect(Object.keys(health).sort()).toEqual(HEALTH_KEYS);
    expect(health.cadenceSeconds).toBe(60);
    expect(health.staleAfterSeconds).toBe(180);
    expect(health.retentionDays).toBe(7);
    expect(health.components.map((item) => item.id)).toEqual(IDS);
    for (const component of health.components) {
      expect(Object.keys(component).sort()).toEqual(COMPONENT_KEYS);
      expect(Object.keys(component.instances).sort()).toEqual([
        "fresh",
        "stale",
      ]);
    }
    test.skip(
      health.probesEnabled,
      "Harness is running with probes enabled; default-off check needs ADMIN_HEALTH_PROBES_ENABLED unset",
    );
    expect(health.probesEnabled).toBe(false);
    expect(health.overall).toBe("unknown");
    expect(health.asOf).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    for (const component of health.components) {
      expect(component.status).toBe("unknown");
      expect(component.reason).toBe("PROBES_DISABLED");
      expect(component.observedAt).toBeNull();
      expect(component.lastSuccessAt).toBeNull();
      expect(component.ageSeconds).toBeNull();
    }
  });
});

test.describe("admin health browser flows (deterministic faults)", () => {
  test.skip(
    !CONSOLE_ENABLED,
    "Run browser health tests with VITE_ADMIN_CONSOLE_ENABLED=true",
  );

  test("shows fresh, stale, degraded, unavailable and unknown sources", async ({
    page,
  }) => {
    const now = new Date("2026-12-29T12:00:00.000Z");
    const state = await installHealthMock(page, { clock: now });
    const ago = (seconds: number) =>
      new Date(now.getTime() - seconds * 1000).toISOString();
    state.health = buildHealth(
      now,
      {
        mongodb: {
          status: "degraded",
          reason: "TIMEOUT",
          observedAt: ago(25),
          ageSeconds: 25,
        },
        storage: {
          status: "unavailable",
          reason: "UNAVAILABLE",
          observedAt: ago(30),
          lastSuccessAt: ago(9000),
          ageSeconds: 30,
        },
        notificationWorker: {
          status: "stale",
          observedAt: ago(400),
          lastSuccessAt: ago(7200),
          ageSeconds: 400,
        },
        push: {
          status: "unknown",
          reason: "NO_RECENT_TRAFFIC",
          lastSuccessAt: null,
          metrics: {
            attempts: null,
            delivered: null,
            failed: null,
            gone: null,
            suppressed: null,
          },
        },
        "connector:outlook": {
          status: "unknown",
          reason: "AUTH_ONLY",
          lastSuccessAt: null,
          metrics: {
            ...metricsFor("connector:outlook"),
            reauthRequired: 4,
            success: null,
          },
        },
        "connector:teams": {
          status: "unknown",
          reason: "NOT_CONFIGURED",
          observedAt: null,
          lastSuccessAt: null,
          ageSeconds: null,
          windowSeconds: null,
          instances: { fresh: 0, stale: 0 },
        },
      },
      "unavailable",
    );

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/admin/health");

    await expect(page.getByRole("heading", { name: /health/i })).toBeVisible();
    await expect(page.getByText("Last successful scan")).toBeVisible();
    await expect(page.getByText(/last sample/i).first()).toBeVisible();
    await expect(page.getByText(/sample window/i).first()).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(8);

    const card = (name: RegExp) => page.getByRole("article", { name });
    await expect(card(/^api\b/i)).toContainText("OK");
    await expect(card(/^mongodb\b/i)).toContainText("Degraded");
    await expect(card(/^storage\b/i)).toContainText("Unavailable");
    await expect(card(/notification worker/i)).toContainText("Stale");
    await expect(card(/notification worker/i)).toContainText(
      "Last successful scan",
    );
    // An old heartbeat with an old ok sample must not render the worker healthy.
    await expect(card(/notification worker/i)).not.toContainText(/\bOK\b/);
    await expect(card(/^push\b/i)).toContainText("Unknown");
    await expect(card(/outlook/i)).toContainText("Unknown");
    await expect(card(/outlook/i)).toContainText("4");
    await expect(card(/teams/i)).toContainText(/not[_ ]configured/i);
    expect(state.healthRequests).toEqual([""]);
  });

  test("separates complete API outage from a failed card and retries per card", async ({
    page,
  }) => {
    const now = new Date("2026-12-29T12:00:00.000Z");
    const state = await installHealthMock(page, { clock: now });
    const ago = (seconds: number) =>
      new Date(now.getTime() - seconds * 1000).toISOString();
    state.health = buildHealth(
      now,
      {
        storage: {
          status: "unavailable",
          reason: "UNAVAILABLE",
          observedAt: ago(30),
          ageSeconds: 30,
        },
      },
      "unavailable",
    );

    await page.goto("/admin/health");
    const storage = page.getByRole("article", { name: /^storage\b/i });
    await expect(storage).toContainText("Unavailable");
    await expect(page.getByRole("article", { name: /^api\b/i })).toContainText(
      "OK",
    );
    const requestsBefore = state.healthRequests.length;

    state.health = buildHealth(now);
    await storage.getByRole("button", { name: /retry/i }).click();
    await expect
      .poll(() => state.healthRequests.length)
      .toBe(requestsBefore + 1);
    await expect(storage).toContainText("OK");

    state.outage = true;
    await page.reload();
    await expect(page.getByText(/API unavailable/i)).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(0);

    state.outage = false;
    const retry = page.getByRole("button", { name: /retry/i }).first();
    await expect(retry).toBeEnabled();
    await retry.click();
    await expect(page.getByRole("article")).toHaveCount(8);
    await expect(
      page.getByRole("article", { name: /^storage\b/i }),
    ).toContainText("OK");
  });

  test("polls every 60s while visible and stops when hidden", async ({
    page,
  }) => {
    const now = new Date("2026-12-29T12:00:00.000Z");
    await page.clock.install({ time: now });
    const state = await installHealthMock(page, { clock: now });
    await page.goto("/admin/health");
    await expect(page.getByText("Last successful scan")).toBeVisible();
    await expect.poll(() => state.healthRequests.length).toBe(1);

    await page.clock.fastForward(61_000);
    await expect.poll(() => state.healthRequests.length).toBe(2);

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.fastForward(180_000);
    expect(state.healthRequests.length).toBe(2);

    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.clock.fastForward(61_000);
    await expect
      .poll(() => state.healthRequests.length)
      .toBeGreaterThanOrEqual(3);
  });

  test("recovers a stale worker after heartbeat and scan refresh", async ({
    page,
  }) => {
    const now = new Date("2026-12-29T12:00:00.000Z");
    const state = await installHealthMock(page, { clock: now });
    const ago = (seconds: number) =>
      new Date(now.getTime() - seconds * 1000).toISOString();
    state.health = buildHealth(
      now,
      {
        notificationWorker: {
          status: "stale",
          observedAt: ago(300),
          lastSuccessAt: ago(7200),
          ageSeconds: 300,
        },
      },
      "stale",
    );
    await page.goto("/admin/health");
    const worker = page.getByRole("article", { name: /notification worker/i });
    await expect(worker).toContainText("Stale");
    await expect(worker).toContainText("Last successful scan");

    state.health = buildHealth(now);
    await worker.getByRole("button", { name: /retry/i }).click();
    await expect(worker).toContainText("OK");
    await expect(worker).not.toContainText("Stale");
  });

  test("renders live harness health with probes off when harness is running", async ({
    page,
  }) => {
    test.skip(
      !HARNESS_AVAILABLE && !HARNESS_REQUIRED,
      "Live harness not running; run ORBIT_REQUIRE_ADMIN_HARNESS=1 with the harness",
    );
    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/health");
    await expect(page.getByRole("heading", { name: /health/i })).toBeVisible();
    await expect(page.getByRole("article")).toHaveCount(8);
    const text = await page.locator("main").innerText();
    expect(text).toMatch(/API|MongoDB/i);
    expect(text).toMatch(/Unknown/i);
  });
});
