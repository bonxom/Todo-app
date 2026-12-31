import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import {
  ADMIN_HARNESS_SERVER_URL,
  hasAdminHarness,
  loginAdmin,
  readAdminHarness,
  requireAdminHarness,
  revokeStaffCapabilityForTest,
  type AdminHarnessAccount,
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();

const ACTION_LABELS = {
  SUSPEND: /suspend|khóa tài khoản|tạm khóa/i,
  RESTORE: /restore|mở khóa|khôi phục/i,
  REVOKE_SESSIONS:
    /sign out everywhere|revoke sessions|đăng xuất mọi thiết bị/i,
  PROMOTE: /promote|cấp quyền quản trị/i,
  DEMOTE: /demote|gỡ quyền quản trị|hạ quyền/i,
} as const;

type AdminAction = keyof typeof ACTION_LABELS;

interface ActionResponseAccount {
  id: string;
  name: string;
  email: string;
  role: "USER" | "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  createdAt: string;
  accessRevision: number;
}

const EXPECTED_ACCOUNT_KEYS = [
  "accessRevision",
  "createdAt",
  "email",
  "id",
  "name",
  "role",
  "status",
];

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
  "Admin browser harness not running; skipping live admin console tests",
);

function apiHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

async function getDetail(
  request: APIRequestContext,
  token: string,
  id: string,
): Promise<ActionResponseAccount> {
  const response = await request.get(`${API_BASE}/api/admin/users/${id}`, {
    headers: apiHeaders(token),
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as ActionResponseAccount;
}

async function chooseCorrectionReason(page: Page): Promise<void> {
  const dialog = page.getByRole("dialog");
  const nativeSelect = dialog.locator("select");
  if ((await nativeSelect.count()) > 0) {
    const option = nativeSelect.first().locator('option[value="CORRECTION"]');
    if ((await option.count()) > 0) {
      await nativeSelect.first().selectOption("CORRECTION");
    } else {
      await nativeSelect.first().selectOption({ label: "Correction" });
    }
    return;
  }
  await dialog.getByRole("combobox").first().click();
  await page
    .getByRole("option", { name: /correction|điều chỉnh/i })
    .first()
    .click();
}

async function performAccessAction(
  page: Page,
  request: APIRequestContext,
  actor: AdminHarnessAccount,
  target: AdminHarnessAccount,
  action: AdminAction,
  options: { expectDialogText?: RegExp } = {},
): Promise<ActionResponseAccount> {
  const before = await getDetail(request, actor.token, target.id);
  await page.goto(`/admin/users/${target.id}`);
  await expect(
    page.getByText(target.email, { exact: false }).first(),
  ).toBeVisible();
  await page
    .getByRole("button", { name: ACTION_LABELS[action] })
    .first()
    .click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  if (options.expectDialogText) {
    await expect(dialog).toContainText(options.expectDialogText);
  }
  await chooseCorrectionReason(page);

  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().includes(`/api/admin/users/${target.id}/actions`) &&
        candidate.request().method() === "POST",
    ),
    dialog.getByRole("button", { name: ACTION_LABELS[action] }).click(),
  ]);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    account: ActionResponseAccount;
    eventId: string;
  };
  expect(Object.keys(body).sort()).toEqual(["account", "eventId"]);
  expect(Object.keys(body.account).sort()).toEqual(EXPECTED_ACCOUNT_KEYS);
  expect(body.eventId).toEqual(expect.any(String));
  expect(body.account.id).toBe(target.id);
  expect(body.account.accessRevision).toBe(before.accessRevision + 1);
  await expect(dialog).toBeHidden();
  return body.account;
}

async function attemptLogin(
  page: Page,
  account: AdminHarnessAccount,
  expectedStatus: 200 | 401,
): Promise<void> {
  await page.goto("/login");
  await page.locator('input[name="email"]').fill(account.email);
  await page.locator('input[name="password"]').fill(account.password);
  const [response] = await Promise.all([
    page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith("/api/auth/login") &&
        candidate.request().method() === "POST",
    ),
    page.locator('button[type="submit"]').click(),
  ]);
  expect(response.status()).toBe(expectedStatus);
}

test.describe("admin console live flows", () => {
  test("account reads remain available without accounts.manage but promotion is denied", async ({
    page,
    request,
  }) => {
    const { admin, peer, user } = readAdminHarness();

    const overview = await request.get(`${API_BASE}/api/admin/overview`, {
      headers: apiHeaders(admin.token),
    });
    expect(overview.status()).toBe(200);

    const anonymous = await request.get(`${API_BASE}/api/admin/overview`);
    expect(anonymous.status()).toBe(401);

    const userOverview = await request.get(`${API_BASE}/api/admin/overview`, {
      headers: apiHeaders(user.token),
    });
    expect(userOverview.status()).toBe(403);

    const restore = await revokeStaffCapabilityForTest(
      request,
      API_BASE,
      admin.token,
      peer.id,
      "accounts.manage",
    );
    try {
      const before = await getDetail(request, peer.token, user.id);
      await loginAdmin(page, "peer", {
        version: "v2",
        redirectTo: `/admin/users/${user.id}`,
      });
      await expect(page.getByText(user.email).first()).toBeVisible();
      await expect(
        page.getByRole("button", { name: ACTION_LABELS.PROMOTE }),
      ).toHaveCount(0);
      const denied = await request.post(
        `${API_BASE}/api/admin/users/${user.id}/actions`,
        {
          headers: apiHeaders(peer.token),
          data: {
            action: "PROMOTE",
            reasonCode: "SECURITY",
            expectedRevision: before.accessRevision,
          },
        },
      );
      expect(denied.status()).toBe(403);
      expect(await getDetail(request, admin.token, user.id)).toMatchObject({
        role: "USER",
        accessRevision: before.accessRevision,
      });
    } finally {
      await restore();
    }
  });

  test("admin navigation opens the console from dashboard and settings", async ({
    page,
  }) => {
    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/v2/dashboard");
    await page.getByTestId("v2-sidebar-admin-link").click();
    await expect(
      page.getByRole("heading", { name: "Overview" }).first(),
    ).toBeVisible();
    for (const path of ["/v2/settings", "/settings"]) {
      await page.goto(path);
      await expect(
        page.getByTestId("settings-admin-console-link"),
      ).toHaveAttribute("href", "/admin");
    }
  });

  test("admin can correct a wrong current password and sign back in", async ({
    page,
    browser,
  }) => {
    const { admin } = readAdminHarness();
    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/v2/settings");
    const current = page.locator("#settings-current-password");
    const next = `test-${crypto.randomUUID()}`;
    const submit = page
      .locator("form")
      .filter({ has: current })
      .locator('button[type="submit"]');
    const requests: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (path === "/api/auth/change-password" || path === "/api/auth/refresh")
        requests.push(path);
    });
    await current.fill("incorrect-current-password");
    await page.locator("#settings-new-password").fill(next);
    await page.locator("#settings-confirm-password").fill(next);
    await submit.click();
    await expect(
      page.getByText("Current password is incorrect."),
    ).toBeVisible();
    expect(requests).toEqual(["/api/auth/change-password"]);
    await current.fill(admin.password);
    await submit.click();
    await expect(page.getByText("Password updated.")).toBeVisible();
    await expect(current).toHaveValue("");
    const fresh = await browser.newPage();
    try {
      await attemptLogin(fresh, { ...admin, password: next }, 200);
      await expect(fresh).not.toHaveURL(/\/login\/?$/);
      await fresh.goto("/settings");
      await expect(
        fresh.getByTestId("settings-admin-console-link"),
      ).toBeVisible();
      await fresh.locator("#settings-current-password").fill(next);
      await fresh.locator("#settings-new-password").fill(admin.password);
      await fresh.locator("#settings-confirm-password").fill(admin.password);
      await fresh.locator("#settings-confirm-password").press("Enter");
      await expect(fresh.getByText("Password updated.")).toBeVisible();
    } finally {
      await fresh.close();
    }
  });

  test("login lands in Orbit and V1/V2 entries open deep links after reload", async ({
    page,
  }) => {
    const harness = readAdminHarness();
    const { other } = harness;

    await loginAdmin(page, "admin", { version: "v1" });
    await expect(page).toHaveURL(/\/dashboard\/?$/);
    await page.goto("/settings?section=profile");
    await page.getByRole("link", { name: "Admin Console" }).click();
    await expect(page).toHaveURL(/\/admin\/?$/);
    await expect(
      page.getByRole("link", { name: "Back to Orbit" }),
    ).toBeVisible();

    await page.goto("/v2/dashboard");
    await page.getByRole("link", { name: "Admin Console" }).click();
    await expect(page).toHaveURL(/\/admin\/?$/);
    await page.reload();
    await expect(
      page.getByRole("link", { name: "Back to Orbit" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Overview" })).toBeVisible();

    await page.goto("/admin/users");
    await expect(
      page.getByRole("link", { name: "Back to Orbit" }),
    ).toBeVisible();
    const search = page
      .getByRole("searchbox")
      .or(page.getByPlaceholder(/search|tìm kiếm/i))
      .first();
    await expect(search).toBeVisible();
    await search.fill(other.email);
    await expect(
      page.getByText(other.email, { exact: false }).first(),
    ).toBeVisible();
    expect(page.url()).not.toContain(encodeURIComponent(other.email));

    await page.getByText(other.email, { exact: false }).first().click();
    await expect(page).toHaveURL(new RegExp(`/admin/users/${other.id}/?$`));
    await page.reload();
    await expect(
      page.getByText(other.email, { exact: false }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to Orbit" }),
    ).toBeVisible();

    await page.goto("/admin/audit");
    await page.reload();
    await expect(
      page.getByRole("link", { name: "Back to Orbit" }),
    ).toBeVisible();

    await page.goto("/admin");
    await page.getByRole("link", { name: "Back to Orbit" }).click();
    await expect(page).toHaveURL(/\/v2\/dashboard\/?$/);
  });

  test("anonymous is sent to login and USER sees 403 for console and API", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    const { user } = harness;

    await page.goto("/admin");
    await expect(page).toHaveURL(/\/login\/?$/);

    const forbiddenApi = await request.get(`${API_BASE}/api/admin/overview`, {
      headers: apiHeaders(user.token),
    });
    expect(forbiddenApi.status()).toBe(403);

    await loginAdmin(page, "user", { version: "v2" });
    await page.goto("/admin");
    await expect(page).not.toHaveURL(/\/login\/?$/);
    await expect(
      page.getByText(/403|access denied|quyền truy cập/i).first(),
    ).toBeVisible();
    const returnLink = page.getByRole("link", {
      name: /return|dashboard|quay lại|bảng điều khiển/i,
    });
    await expect(returnLink.first()).toBeVisible();
  });

  test("self actions are unavailable and USER cannot forge an admin mutation", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    const { admin, user } = harness;

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto(`/admin/users/${admin.id}`);
    await expect(
      page.getByText(admin.email, { exact: false }).first(),
    ).toBeVisible();
    for (const action of Object.keys(ACTION_LABELS) as AdminAction[]) {
      await expect(
        page.getByRole("button", { name: ACTION_LABELS[action] }),
      ).toHaveCount(0);
    }

    const selfAttempt = await request.post(
      `${API_BASE}/api/admin/users/${admin.id}/actions`,
      {
        headers: apiHeaders(admin.token),
        data: {
          action: "SUSPEND",
          reasonCode: "SECURITY",
          expectedRevision: 0,
        },
      },
    );
    expect(selfAttempt.status()).toBe(403);

    const userAttempt = await request.post(
      `${API_BASE}/api/admin/users/${user.id}/actions`,
      {
        headers: apiHeaders(user.token),
        data: {
          action: "PROMOTE",
          reasonCode: "SECURITY",
          expectedRevision: 0,
        },
      },
    );
    expect(userAttempt.status()).toBe(403);
  });

  test("all five actions update the target, force fresh sign-in and land by new role", async ({
    page,
    request,
    browser,
  }) => {
    const harness = readAdminHarness();
    const { admin, other } = harness;
    const targetContext = await browser.newContext();
    const targetPage = await targetContext.newPage();

    try {
      await loginAdmin(page, "admin", { version: "v2" });
      await loginAdmin(targetPage, "other", { version: "v2" });
      await expect(targetPage).toHaveURL(/\/v2\/dashboard\/?$/);

      const revoked = await performAccessAction(
        page,
        request,
        admin,
        other,
        "REVOKE_SESSIONS",
      );
      expect(revoked.status).toBe("ACTIVE");
      expect(revoked.role).toBe("USER");
      await targetPage.reload();
      await expect(targetPage).toHaveURL(/\/login\/?$/);

      await loginAdmin(targetPage, "other", { version: "v2" });
      await expect(targetPage).toHaveURL(/\/v2\/dashboard\/?$/);

      const promoted = await performAccessAction(
        page,
        request,
        admin,
        other,
        "PROMOTE",
      );
      expect(promoted.role).toBe("ADMIN");
      expect(promoted.status).toBe("ACTIVE");
      await targetPage.reload();
      await expect(targetPage).toHaveURL(/\/login\/?$/);

      await loginAdmin(targetPage, "other", { version: "v2" });
      await targetPage.goto("/admin");
      const noGrants = targetPage.getByRole("alert");
      await expect(noGrants).toContainText(
        "You don't have access to this section",
      );
      await expect(
        noGrants.getByRole("link", { name: "Back to Orbit" }),
      ).toBeVisible();

      const demoted = await performAccessAction(
        page,
        request,
        admin,
        other,
        "DEMOTE",
      );
      expect(demoted.role).toBe("USER");
      await targetPage.reload();
      await expect(targetPage).toHaveURL(/\/login\/?$/);

      await loginAdmin(targetPage, "other", { version: "v2" });
      await targetPage.goto("/admin");
      await expect(
        targetPage.getByText(/403|access denied|quyền truy cập/i).first(),
      ).toBeVisible();

      const suspended = await performAccessAction(
        page,
        request,
        admin,
        other,
        "SUSPEND",
      );
      expect(suspended.status).toBe("SUSPENDED");
      await targetPage.reload();
      await expect(targetPage).toHaveURL(/\/login\/?$/);
      await attemptLogin(targetPage, other, 401);
      await expect(targetPage).toHaveURL(/\/login\/?$/);

      const restored = await performAccessAction(
        page,
        request,
        admin,
        other,
        "RESTORE",
      );
      expect(restored.status).toBe("ACTIVE");
      expect(restored.role).toBe("USER");
      await attemptLogin(targetPage, other, 200);
      await expect(targetPage).not.toHaveURL(/\/login\/?$/);
    } finally {
      await targetContext.close();
    }
  });

  test("peer admin suspend and restore preserve role and audit actor identity", async ({
    page,
    request,
    browser,
  }) => {
    const harness = readAdminHarness();
    const { admin, peer } = harness;
    const peerContext = await browser.newContext();
    const peerPage = await peerContext.newPage();

    try {
      await loginAdmin(page, "admin", { version: "v2" });
      await loginAdmin(peerPage, "peer", { version: "v2" });

      const suspended = await performAccessAction(
        page,
        request,
        admin,
        peer,
        "SUSPEND",
      );
      expect(suspended.status).toBe("SUSPENDED");
      expect(suspended.role).toBe("ADMIN");
      await peerPage.reload();
      await expect(peerPage).toHaveURL(/\/login\/?$/);
      await attemptLogin(peerPage, peer, 401);

      const restored = await performAccessAction(
        page,
        request,
        admin,
        peer,
        "RESTORE",
        { expectDialogText: /admin|quản trị/i },
      );
      expect(restored.status).toBe("ACTIVE");
      expect(restored.role).toBe("ADMIN");
      await attemptLogin(peerPage, peer, 200);
      await peerPage.goto("/admin");
      await expect(
        peerPage.getByRole("link", { name: "Back to Orbit" }),
      ).toBeVisible();
    } finally {
      await peerContext.close();
    }
  });

  test("audit lists committed actions with actor, target and metadata only", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    const { admin, other } = harness;

    const response = await request.get(
      `${API_BASE}/api/admin/audit?targetId=${other.id}&limit=50`,
      { headers: apiHeaders(admin.token) },
    );
    expect(response.status()).toBe(200);
    const pageBody = (await response.json()) as {
      items: Array<{
        id: string;
        occurredAt: string;
        actorId: string;
        targetId: string;
        requestId: string;
        action: AdminAction;
        reasonCode: string;
        before: Record<string, unknown>;
        after: Record<string, unknown>;
      }>;
      nextCursor: string | null;
    };
    expect(Object.keys(pageBody).sort()).toEqual(["items", "nextCursor"]);
    const actions = pageBody.items.map((event) => event.action).sort();
    expect(actions).toEqual(
      ["REVOKE_SESSIONS", "PROMOTE", "DEMOTE", "SUSPEND", "RESTORE"].sort(),
    );
    for (const event of pageBody.items) {
      expect(Object.keys(event).sort()).toEqual([
        "action",
        "actorId",
        "after",
        "before",
        "id",
        "occurredAt",
        "reasonCode",
        "requestId",
        "targetId",
      ]);
      expect(event.actorId).toBe(admin.id);
      expect(event.targetId).toBe(other.id);
      expect(event.reasonCode).toBe("CORRECTION");
      expect(Object.keys(event.before).sort()).toEqual([
        "accessRevision",
        "role",
        "status",
      ]);
      expect(Object.keys(event.after).sort()).toEqual([
        "accessRevision",
        "role",
        "status",
      ]);
    }
    const serialized = JSON.stringify(pageBody);
    expect(serialized).not.toContain(other.email);
    expect(serialized).not.toContain(other.password);
    expect(serialized).not.toContain("accessToken");

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/audit");
    await expect(
      page.getByText(other.id, { exact: false }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(admin.id, { exact: false }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/correction|điều chỉnh/i).first(),
    ).toBeVisible();

    const targetLink = page
      .getByRole("link", { name: new RegExp(other.id) })
      .or(page.getByRole("link", { name: new RegExp(other.email) }))
      .first();
    if ((await targetLink.count()) > 0) {
      await targetLink.click();
      await expect(page).toHaveURL(new RegExp(`/admin/users/${other.id}/?$`));
    }
  });

  test("logout clears session and console access", async ({ page }) => {
    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin");
    await expect(
      page.getByRole("link", { name: "Back to Orbit" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Back to Orbit" }).click();
    await expect(page).toHaveURL(/\/v2\/dashboard\/?$/);
    await page.getByRole("button", { name: /sign out|đăng xuất/i }).click();
    await expect(page).toHaveURL("/");
    await page.goto("/admin");
    await expect(page).toHaveURL("/login");

    const storage = await page.evaluate(() => ({
      token: localStorage.getItem("token"),
      user: localStorage.getItem("user"),
    }));
    expect(storage.token).toBeNull();
    expect(storage.user).toBeNull();
  });
});
