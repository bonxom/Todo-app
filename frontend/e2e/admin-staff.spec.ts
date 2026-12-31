import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  ADMIN_HARNESS_SERVER_URL,
  hasAdminHarness,
  loginAdmin,
  readAdminHarness,
  requireAdminHarness,
  revokeStaffCapabilityForTest,
  STAFF_CAPABILITIES,
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();

const CATALOG = Object.freeze([...STAFF_CAPABILITIES]);

type StaffSummary = {
  id: string;
  email: string;
  role: "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  recovery: boolean;
  capabilities: string[];
  revision: number;
};

const authHeaders = (token: string) => ({ Authorization: `Bearer ${token}` });

const NO_ACCESS =
  /You don't have access to this section|Bạn không có quyền truy cập mục này/i;
const STAFF_NAV = /Staff & permissions|Nhân sự & phân quyền/i;
const STAFF_HEADING = /Staff (&|and) permissions|Nhân sự & phân quyền/i;
const RECOVERY_BADGE = /Recovery admin|Quản trị khôi phục/i;
const NO_MANAGE_BANNER =
  /Read-only — you do not have permission to change grants|Chỉ xem — bạn không có quyền thay đổi phân quyền/i;
const EDIT_BUTTON = /^edit( grants| access)?$|chỉnh sửa|sửa quyền/i;
const SAVE_BUTTON = /^(save|update|apply)( changes| grants)?$|lưu|cập nhật/i;
const CONFLICT_TEXT =
  /conflict|changed|stale|out of date|reload|xung đột|thay đổi|409/i;
const RELOAD_CONFIRM = /reload|refresh|confirm|review|xác nhận|tải lại|đồng ý/i;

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
  "Admin browser harness not running; skipping live admin staff tests",
);

async function readStaff(
  request: APIRequestContext,
  token: string,
  id: string,
): Promise<StaffSummary> {
  const response = await request.get(`${API_BASE}/api/admin/staff/${id}`, {
    headers: authHeaders(token),
  });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as {
    staff: StaffSummary;
    recentEvents: unknown[];
  };
  expect(Array.isArray(body.recentEvents)).toBe(true);
  return body.staff;
}

async function replaceGrants(
  request: APIRequestContext,
  token: string,
  id: string,
  capabilities: readonly string[],
  expectedRevision: number,
): Promise<APIResponse> {
  return request.post(`${API_BASE}/api/admin/staff/${id}/grants`, {
    headers: authHeaders(token),
    data: { capabilities, expectedRevision, reasonCode: "STAFF_CHANGE" },
  });
}

async function restorePeerGrants(
  request: APIRequestContext,
  adminToken: string,
  peerId: string,
): Promise<void> {
  const current = await readStaff(request, adminToken, peerId);
  if (current.recovery) {
    throw new Error("Refusing to modify recovery admin grants");
  }
  if (
    current.capabilities.length === CATALOG.length &&
    CATALOG.every((capability) => current.capabilities.includes(capability))
  ) {
    return;
  }
  const restored = await replaceGrants(
    request,
    adminToken,
    peerId,
    CATALOG,
    current.revision,
  );
  expect(restored.status()).toBe(200);
}

async function openEditDialog(
  page: Page,
  target: StaffSummary,
): Promise<Locator> {
  await page.goto(`/admin/staff/${target.id}`);
  await expect(
    page.getByText(target.email, { exact: false }).first(),
  ).toBeVisible();
  const edit = page.getByRole("button", { name: EDIT_BUTTON }).first();
  await expect(edit).toBeVisible();
  await edit.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

async function chooseReason(dialog: Locator, value: string): Promise<void> {
  const select = dialog.locator("select").first();
  if ((await select.count()) > 0) {
    await select.selectOption(value);
    return;
  }
  await dialog.getByRole("combobox").first().click();
  const option = dialog
    .page()
    .getByRole("option", { name: /staff change|thay đổi nhân sự/i })
    .first();
  await expect(option).toBeVisible();
  await option.click();
}

test.describe("admin console staff permissions", () => {
  test("recovery admin sees staff nav, recovery badge and no self-edit control", async ({
    page,
    request,
  }) => {
    const { admin } = readAdminHarness();

    const response = await request.get(`${API_BASE}/api/admin/capabilities`, {
      headers: authHeaders(admin.token),
    });
    expect(response.status()).toBe(200);
    expect(await response.json()).toMatchObject({
      recovery: true,
      capabilities: [...CATALOG],
    });

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/v2/dashboard");
    await page.getByRole("link", { name: /Admin Console|Quản trị/i }).click();
    await expect(page.getByRole("link", { name: STAFF_NAV })).toBeVisible();
    await page.getByRole("link", { name: STAFF_NAV }).click();
    await expect(page).toHaveURL(/\/admin\/staff\/?$/);
    await expect(
      page.getByRole("heading", { name: STAFF_HEADING }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(admin.email, { exact: false }).first(),
    ).toBeVisible();

    await page.goto(`/admin/staff/${admin.id}`);
    await expect(page.getByText(RECOVERY_BADGE).first()).toBeVisible();
    await expect(page.getByRole("button", { name: EDIT_BUTTON })).toHaveCount(
      0,
    );
  });

  test("USER has no staff navigation or queries and staff routes return 403", async ({
    page,
    request,
  }) => {
    const { user } = readAdminHarness();

    for (const path of [
      "/api/admin/capabilities",
      "/api/admin/staff",
      `/api/admin/staff/${user.id}`,
    ]) {
      const response = await request.get(`${API_BASE}${path}`, {
        headers: authHeaders(user.token),
      });
      expect(response.status(), path).toBe(403);
    }

    const adminRequests: string[] = [];
    page.on("request", (candidate) => {
      const url = new URL(candidate.url());
      if (url.pathname.startsWith("/api/admin/staff")) {
        adminRequests.push(url.pathname);
      }
    });

    await loginAdmin(page, "user", { version: "v2" });
    await page.goto("/v2/dashboard");
    await expect(
      page.getByRole("link", { name: /Admin Console|Quản trị/i }),
    ).toHaveCount(0);
    await page.goto("/admin/staff");
    await expect(
      page
        .getByText(NO_ACCESS)
        .or(page.getByText(/403|forbidden|quyền truy cập/i))
        .first(),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Back to Orbit|Về Orbit/i }).first(),
    ).toBeVisible();
    expect(adminRequests).toEqual([]);
  });

  test("recovery admin edits grants with revision, stale 409 and immediate revocation", async ({
    page,
    browser,
    request,
  }) => {
    const { admin, peer } = readAdminHarness();
    const peerContext = await browser.newContext();
    const peerPage = await peerContext.newPage();

    try {
      const initial = await readStaff(request, admin.token, peer.id);
      expect(initial.recovery).toBe(false);
      expect([...initial.capabilities].sort()).toEqual([...CATALOG].sort());

      await loginAdmin(page, "admin", { version: "v2" });
      const dialog = await openEditDialog(page, initial);
      const auditCheckbox = dialog
        .getByRole("checkbox", {
          name: /audit\.read|audit read|nhật ký kiểm toán/i,
        })
        .first();
      await expect(auditCheckbox).toBeChecked();
      await auditCheckbox.uncheck();
      await chooseReason(dialog, "STAFF_CHANGE");

      const [saveResponse] = await Promise.all([
        page.waitForResponse(
          (candidate) =>
            new URL(candidate.url()).pathname ===
              `/api/admin/staff/${peer.id}/grants` &&
            candidate.request().method() === "POST",
        ),
        dialog.getByRole("button", { name: SAVE_BUTTON }).click(),
      ]);
      expect(saveResponse.status()).toBe(200);
      const saved = (await saveResponse.json()) as {
        staff: StaffSummary;
        eventId: string;
      };
      expect(saved.staff.id).toBe(peer.id);
      expect(saved.staff.capabilities).not.toContain("audit.read");
      expect(saved.staff.revision).toBe(initial.revision + 1);
      expect(typeof saved.eventId).toBe("string");
      await expect(dialog).toBeHidden();

      const afterEdit = await readStaff(request, admin.token, peer.id);
      expect(afterEdit.revision).toBe(saved.staff.revision);
      expect(afterEdit.capabilities).not.toContain("audit.read");

      const staleDialog = await openEditDialog(page, afterEdit);
      const staleAudit = staleDialog
        .getByRole("checkbox", {
          name: /audit\.read|audit read|nhật ký kiểm toán/i,
        })
        .first();
      await expect(staleAudit).not.toBeChecked();
      await staleAudit.check();

      const moved = await replaceGrants(
        request,
        admin.token,
        peer.id,
        afterEdit.capabilities.filter(
          (capability) => capability !== "support.read",
        ),
        afterEdit.revision,
      );
      expect(moved.status()).toBe(200);
      const movedBody = (await moved.json()) as { staff: StaffSummary };

      await chooseReason(staleDialog, "STAFF_CHANGE");
      const [staleResponse] = await Promise.all([
        page.waitForResponse(
          (candidate) =>
            new URL(candidate.url()).pathname ===
              `/api/admin/staff/${peer.id}/grants` &&
            candidate.request().method() === "POST",
        ),
        staleDialog.getByRole("button", { name: SAVE_BUTTON }).click(),
      ]);
      expect(staleResponse.status()).toBe(409);
      await expect(staleDialog).toContainText(CONFLICT_TEXT);
      const reconcile = staleDialog.getByRole("button", {
        name: RELOAD_CONFIRM,
      });
      await expect(reconcile.first()).toBeVisible();
      await reconcile.first().click();
      await expect(staleDialog).toBeHidden();

      const afterConflict = await readStaff(request, admin.token, peer.id);
      expect(afterConflict.revision).toBe(movedBody.staff.revision);
      expect(afterConflict.capabilities).not.toContain("support.read");

      await loginAdmin(peerPage, "peer", { version: "v2" });
      await peerPage.goto("/admin/staff");
      await expect(
        peerPage.getByRole("heading", { name: STAFF_HEADING }).first(),
      ).toBeVisible();
      await expect(
        peerPage.getByRole("link", { name: STAFF_NAV }),
      ).toBeVisible();

      const reduced = afterConflict.capabilities.filter(
        (capability) => capability !== "staff.read",
      );
      const revoked = await replaceGrants(
        request,
        admin.token,
        peer.id,
        reduced,
        afterConflict.revision,
      );
      expect(revoked.status()).toBe(200);

      await peerPage.reload();
      await expect(peerPage.getByText(NO_ACCESS).first()).toBeVisible();
      await expect(peerPage.getByRole("link", { name: STAFF_NAV })).toHaveCount(
        0,
      );
      await expect(
        peerPage.getByRole("link", { name: /Back to Orbit|Về Orbit/i }).first(),
      ).toBeVisible();

      for (const path of [
        "/api/admin/staff",
        `/api/admin/staff/${peer.id}`,
        `/api/admin/staff/${peer.id}/events`,
      ]) {
        const denied = await request.get(`${API_BASE}${path}`, {
          headers: authHeaders(peer.token),
        });
        expect(denied.status(), path).toBe(403);
      }
      const capabilities = await request.get(
        `${API_BASE}/api/admin/capabilities`,
        { headers: authHeaders(peer.token) },
      );
      expect(capabilities.status()).toBe(200);
      const effective = (await capabilities.json()) as {
        capabilities: string[];
        recovery: boolean;
      };
      expect(effective.recovery).toBe(false);
      expect(effective.capabilities).not.toContain("staff.read");
    } finally {
      await peerContext.close();
      await restorePeerGrants(request, admin.token, peer.id);
    }
  });

  test("staff editing is unavailable without staff.manage and rejects grants changes", async ({
    page,
    request,
  }) => {
    const { admin, peer } = readAdminHarness();
    const restore = await revokeStaffCapabilityForTest(
      request,
      API_BASE,
      admin.token,
      peer.id,
      "staff.manage",
    );
    try {
      const target = await readStaff(request, peer.token, peer.id);
      expect(target.capabilities).toContain("staff.read");
      expect(target.capabilities).not.toContain("staff.manage");
      const denied = await replaceGrants(
        request,
        peer.token,
        peer.id,
        target.capabilities.filter((capability) => capability !== "audit.read"),
        target.revision,
      );
      expect(denied.status()).toBe(403);
      // The capability gate must reject this before the self-edit check.
      expect(await denied.json()).toMatchObject({ code: "AUTH_0009" });

      await loginAdmin(page, "peer", { version: "v2" });
      await page.goto("/admin/staff");
      await expect(
        page.getByRole("heading", { name: STAFF_HEADING }).first(),
      ).toBeVisible();
      await expect(page.getByText(NO_MANAGE_BANNER).first()).toBeVisible();
      await expect(page.getByRole("link", { name: EDIT_BUTTON })).toHaveCount(
        0,
      );
      await page.goto(`/admin/staff/${peer.id}`);
      await expect(
        page.getByText(peer.email, { exact: false }).first(),
      ).toBeVisible();
      await expect(page.getByText(NO_MANAGE_BANNER).first()).toBeVisible();
      await expect(page.getByRole("button", { name: EDIT_BUTTON })).toHaveCount(
        0,
      );
    } finally {
      await restore();
    }
  });
});
