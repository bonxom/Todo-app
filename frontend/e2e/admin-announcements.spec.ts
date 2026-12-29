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
} from "./adminHarness";

const API_BASE =
  process.env.VITE_SERVER_URL?.replace(/\/+$/, "") || ADMIN_HARNESS_SERVER_URL;
const CONSOLE_ENABLED = adminConsoleEnabled();
const HARNESS_AVAILABLE = hasAdminHarness();
const HARNESS_REQUIRED = requireAdminHarness();
const TOKEN = "synthetic-announcements-token";

type Language = "en" | "vi";
type Theme = "light" | "dark";
type Audience = "ALL" | "FREE" | "PRO";
type Status = "DRAFT" | "PUBLISHED" | "WITHDRAWN";
type Announcement = {
  id: string;
  revision: number;
  status: Status;
  title: string;
  body: string;
  audience: Audience;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  withdrawnAt: string | null;
};

const COPY: Record<Language, Record<string, RegExp>> = {
  en: {
    heading: /^Announcements$/i,
    create: /create announcement|new announcement/i,
    edit: /^edit/i,
    title: /^title/i,
    body: /^body/i,
    audience: /^audience/i,
    starts: /^starts/i,
    ends: /^ends/i,
    preview: /^preview$/i,
    save: /^save draft$/i,
    publish: /^publish$/i,
    withdraw: /^withdraw$/i,
    cancel: /^cancel$/i,
    retry: /retry|try again/i,
    draft: /^draft$/i,
    published: /^published$/i,
    withdrawn: /^withdrawn$/i,
    pro: /^pro$/i,
    all: /all accounts/i,
    dismiss: /^dismiss announcement$/i,
    empty: /no announcements yet/i,
    conflict: /changed.*review.*latest/i,
    readOnly: /admin changes are disabled/i,
    forbidden: /403|access denied|quyền truy cập bị từ chối/i,
  },
  vi: {
    heading: /^Thông báo$/i,
    create: /tạo thông báo|thông báo mới/i,
    edit: /chỉnh sửa/i,
    title: /tiêu đề/i,
    body: /nội dung/i,
    audience: /đối tượng/i,
    starts: /bắt đầu/i,
    ends: /kết thúc/i,
    preview: /^xem trước$/i,
    save: /^lưu bản nháp$/i,
    publish: /^xuất bản$/i,
    withdraw: /^thu hồi$/i,
    cancel: /^hủy$/i,
    retry: /thử lại/i,
    draft: /^bản nháp$/i,
    published: /^đã xuất bản$/i,
    withdrawn: /^đã thu hồi$/i,
    pro: /^pro$/i,
    all: /tất cả tài khoản/i,
    dismiss: /^ẩn thông báo$/i,
    empty: /chưa có thông báo/i,
    conflict: /đã thay đổi.*phiên bản mới nhất/i,
    readOnly: /thay đổi quản trị đang tắt/i,
    forbidden: /403|quyền truy cập bị từ chối/i,
  },
};

const hoursFromNow = (hours: number): string =>
  new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

const draft = (overrides: Partial<Announcement> = {}): Announcement => ({
  id: "ann-1",
  revision: 1,
  status: "DRAFT",
  title: "Scheduled maintenance",
  body: "Short maintenance window.",
  audience: "ALL",
  startsAt: hoursFromNow(2),
  endsAt: hoursFromNow(26),
  createdAt: "2026-12-29T08:00:00.000Z",
  updatedAt: "2026-12-29T08:00:00.000Z",
  publishedAt: null,
  withdrawnAt: null,
  ...overrides,
});

interface AnnouncementFixture {
  state: {
    role: "ADMIN" | "USER";
    revoked: boolean;
    writesDisabled: boolean;
    conflictNextSave: boolean;
    bannerItems: Array<
      Pick<
        Announcement,
        | "id"
        | "revision"
        | "title"
        | "body"
        | "startsAt"
        | "endsAt"
        | "publishedAt"
      >
    >;
  };
  announcements: Announcement[];
  adminRequests: Array<{ method: string; pathname: string }>;
  bannerRequests: () => number;
  meCalls: () => number;
  delayNextAction: () => () => void;
}

const respond = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
    },
    body: JSON.stringify(body),
  });

async function installFixture(
  page: Page,
  options: {
    role?: "ADMIN" | "USER";
    language?: Language;
    theme?: Theme;
    version?: "v1" | "v2";
    announcements?: Announcement[];
    bannerItems?: AnnouncementFixture["state"]["bannerItems"];
    seedSession?: boolean;
  } = {},
): Promise<AnnouncementFixture> {
  const {
    role = "ADMIN",
    language = "en",
    theme = "light",
    version = "v2",
    seedSession = true,
  } = options;
  const announcements = options.announcements ?? [];
  const state: AnnouncementFixture["state"] = {
    role,
    revoked: false,
    writesDisabled: false,
    conflictNextSave: false,
    bannerItems: options.bannerItems ?? [],
  };
  const adminRequests: AnnouncementFixture["adminRequests"] = [];
  let bannerCalls = 0;
  let meCalls = 0;
  let sequence = 0;
  let gate: Promise<void> | null = null;
  let releaseGate: (() => void) | null = null;
  const user = {
    _id: role === "ADMIN" ? "admin-1" : "user-1",
    id: role === "ADMIN" ? "admin-1" : "user-1",
    name: role === "ADMIN" ? "Avery Admin" : "Uma User",
    email: role === "ADMIN" ? "avery@example.test" : "uma@example.test",
    role,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    avatarUrl: "",
  };

  if (seedSession) {
    await page.addInitScript(
      ({ token, currentUser, selectedTheme, selectedLanguage, uiVersion }) => {
        // The terminal 401 clears storage and hard-redirects to /login; seed once only.
        if (window.location.pathname === "/login") return;
        if (window.sessionStorage.getItem("__announcementsE2eInitialized"))
          return;
        localStorage.clear();
        window.sessionStorage.setItem("__announcementsE2eInitialized", "1");
        localStorage.setItem("token", token);
        localStorage.setItem("refreshToken", "synthetic-refresh");
        localStorage.setItem("user", JSON.stringify(currentUser));
        localStorage.setItem("orbit-theme", selectedTheme);
        localStorage.setItem("orbit.language", selectedLanguage);
        localStorage.setItem("orbit.ui-version", uiVersion);
      },
      {
        token: TOKEN,
        currentUser: user,
        selectedTheme: theme,
        selectedLanguage: language,
        uiVersion: version,
      },
    );
  } else {
    await page.addInitScript(() => localStorage.clear());
  }

  await page.route(
    (url) => url.pathname.startsWith("/api/"),
    async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      const method = request.method();

      if (pathname === "/api/auth/me" && method === "GET") {
        meCalls += 1;
        if (state.revoked || !seedSession) {
          return respond(route, 401, {
            code: "AUTH_SESSION_REVOKED",
            message: "Session is no longer valid",
          });
        }
        return respond(route, 200, user);
      }
      if (pathname === "/api/auth/refresh" && method === "POST") {
        return respond(route, 200, {
          token: TOKEN,
          accessToken: TOKEN,
          refreshToken: "synthetic-refresh",
          user,
        });
      }
      if (pathname === "/api/auth/logout" && method === "POST") {
        return respond(route, 200, { message: "Logged out" });
      }
      if (pathname === "/api/announcements" && method === "GET") {
        bannerCalls += 1;
        if (state.revoked)
          return respond(route, 401, {
            code: "AUTH_SESSION_REVOKED",
            message: "Session invalid",
          });
        return respond(route, 200, {
          items: state.bannerItems,
          asOf: new Date().toISOString(),
        });
      }

      if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
        adminRequests.push({ method, pathname });
        if (state.revoked)
          return respond(route, 401, {
            code: "AUTH_SESSION_REVOKED",
            message: "Session is no longer valid",
          });
        if (state.role !== "ADMIN")
          return respond(route, 403, {
            code: "ADMIN_FORBIDDEN",
            message: "Forbidden",
          });

        if (pathname === "/api/admin/capabilities" && method === "GET") {
          return respond(route, 200, {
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
        if (pathname === "/api/admin/announcements" && method === "GET") {
          return respond(route, 200, {
            items: announcements,
            nextCursor: null,
          });
        }
        if (pathname === "/api/admin/announcements" && method === "POST") {
          if (state.writesDisabled)
            return respond(route, 503, {
              code: "ADMIN_WRITES_DISABLED",
              message: "Admin changes are disabled.",
            });
          const body = request.postDataJSON() as Record<string, unknown>;
          const keys = Object.keys(body).sort().join(",");
          const createKeys = "audience,body,endsAt,startsAt,title";
          const updateKeys =
            "audience,body,endsAt,expectedRevision,id,startsAt,title";
          if (keys !== createKeys && keys !== updateKeys) {
            return respond(route, 400, {
              code: "COMMON_0005",
              message: "Invalid payload",
            });
          }
          if (updateKeys === keys) {
            const target = announcements.find((item) => item.id === body.id);
            if (!target)
              return respond(route, 404, {
                code: "NOT_FOUND",
                message: "Not found",
              });
            if (
              target.status !== "DRAFT" ||
              target.revision !== body.expectedRevision
            ) {
              return respond(route, 409, {
                code: "PLATFORM_CONFLICT",
                message: "Revision conflict",
              });
            }
            if (state.conflictNextSave) {
              state.conflictNextSave = false;
              target.title = "Server newer title";
              target.revision += 1;
              target.updatedAt = "2026-12-29T09:00:00.000Z";
              return respond(route, 409, {
                code: "PLATFORM_CONFLICT",
                message: "Revision conflict",
              });
            }
            target.title = String(body.title);
            target.body = String(body.body);
            target.audience = body.audience as Audience;
            target.startsAt = String(body.startsAt);
            target.endsAt = String(body.endsAt);
            target.revision += 1;
            target.updatedAt = "2026-12-29T10:00:00.000Z";
            return respond(route, 200, {
              announcement: target,
              eventId: `evt-${++sequence}`,
            });
          }
          const created = draft({
            id: `ann-${++sequence}`,
            title: String(body.title),
            body: String(body.body),
            audience: body.audience as Audience,
            startsAt: String(body.startsAt),
            endsAt: String(body.endsAt),
            createdAt: "2026-12-29T10:00:00.000Z",
            updatedAt: "2026-12-29T10:00:00.000Z",
          });
          announcements.unshift(created);
          return respond(route, 201, {
            announcement: created,
            eventId: `evt-${++sequence}`,
          });
        }
        const actionMatch = pathname.match(
          /^\/api\/admin\/announcements\/([^/]+)\/actions$/,
        );
        if (actionMatch && method === "POST") {
          if (state.writesDisabled)
            return respond(route, 503, {
              code: "ADMIN_WRITES_DISABLED",
              message: "Admin changes are disabled.",
            });
          const body = request.postDataJSON() as {
            action?: string;
            expectedRevision?: number;
            [key: string]: unknown;
          };
          if (
            Object.keys(body).sort().join(",") !== "action,expectedRevision"
          ) {
            return respond(route, 400, {
              code: "COMMON_0005",
              message: "Invalid payload",
            });
          }
          const target = announcements.find(
            (item) => item.id === decodeURIComponent(actionMatch[1]),
          );
          if (!target)
            return respond(route, 404, {
              code: "NOT_FOUND",
              message: "Not found",
            });
          if (target.revision !== body.expectedRevision)
            return respond(route, 409, {
              code: "PLATFORM_CONFLICT",
              message: "Revision conflict",
            });
          if (gate) {
            const current = gate;
            await current;
          }
          const valid =
            (body.action === "PUBLISH" && target.status === "DRAFT") ||
            (body.action === "WITHDRAW" && target.status === "PUBLISHED");
          if (!valid)
            return respond(route, 409, {
              code: "PLATFORM_CONFLICT",
              message: "Invalid transition",
            });
          target.status = body.action === "PUBLISH" ? "PUBLISHED" : "WITHDRAWN";
          target.revision += 1;
          if (target.status === "PUBLISHED")
            target.publishedAt = "2026-12-29T10:05:00.000Z";
          if (target.status === "WITHDRAWN")
            target.withdrawnAt = "2026-12-29T10:10:00.000Z";
          target.updatedAt = "2026-12-29T10:10:00.000Z";
          if (target.status === "PUBLISHED")
            state.bannerItems = [
              {
                id: target.id,
                revision: target.revision,
                title: target.title,
                body: target.body,
                startsAt: target.startsAt,
                endsAt: target.endsAt,
                publishedAt: target.publishedAt,
              },
            ];
          if (target.status === "WITHDRAWN") state.bannerItems = [];
          return respond(route, 200, {
            announcement: target,
            eventId: `evt-${++sequence}`,
          });
        }
        return respond(route, 404, {
          code: "COMMON_0002",
          message: "Not found",
        });
      }

      if (pathname === "/api/tasks/today-deadlines")
        return respond(route, 200, {
          data: [],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      if (pathname === "/api/tasks")
        return respond(route, 200, {
          data: [],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      if (
        pathname.startsWith("/api/projects") ||
        pathname.startsWith("/api/categories")
      )
        return respond(route, 200, []);
      if (pathname.startsWith("/api/stats"))
        return respond(route, 200, {
          totalTasks: 0,
          completedTasks: 0,
          inProgressTasks: 0,
          pendingTasks: 0,
          givenUpTasks: 0,
          dailyStats: [],
          categoryStats: [],
        });
      if (pathname === "/api/notifications/unread-count")
        return respond(route, 200, { count: 0 });
      if (pathname.startsWith("/api/notifications"))
        return respond(route, 200, {
          data: [],
          pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
        });
      if (pathname.startsWith("/api/ai/")) {
        if (pathname.endsWith("/capabilities"))
          return respond(route, 200, {
            taskProposals: false,
            suggestedReplies: true,
            suggestedRepliesMaxCount: 4,
          });
        if (pathname.endsWith("/latest"))
          return respond(route, 200, { data: null });
        return respond(route, 200, { data: [] });
      }
      return respond(route, 404, {
        code: "COMMON_0002",
        message: `Unhandled ${pathname}`,
      });
    },
  );

  return {
    state,
    announcements,
    get adminRequests() {
      return adminRequests;
    },
    bannerRequests: () => bannerCalls,
    meCalls: () => meCalls,
    delayNextAction: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      gate = promise;
      releaseGate = resolve;
      return () => {
        releaseGate?.();
        releaseGate = null;
        gate = null;
      };
    },
  };
}

async function fillField(
  page: Page,
  label: RegExp,
  value: string,
): Promise<void> {
  const field = page.getByLabel(label).first();
  await expect(field).toBeVisible();
  await field.fill(value);
}

async function fillPeriod(
  page: Page,
  label: RegExp,
  iso: string,
  local: string,
) {
  const field = page.getByLabel(label).first();
  const type = await field.getAttribute("type");
  await field.fill(type === "datetime-local" ? local : iso);
}

async function pickAudience(
  page: Page,
  language: Language,
  audience: Audience,
) {
  const audienceField = page.getByLabel(COPY[language].audience).first();
  if ((await audienceField.evaluate((node) => node.tagName)) === "SELECT") {
    await audienceField.selectOption(audience);
    return;
  }
  const label =
    audience === "ALL"
      ? COPY[language].all
      : audience === "PRO"
        ? COPY[language].pro
        : /^Free$/i;
  await page.getByRole("radio", { name: label }).check();
}

async function confirmDialog(
  dialog: Locator,
  language: Language,
  action: RegExp,
): Promise<void> {
  const cancel = dialog.getByRole("button", { name: COPY[language].cancel });
  await expect(cancel).toBeFocused();
  await dialog.getByRole("button", { name: action }).click();
}

test.describe("announcements deterministic fixture", () => {
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");

  test("guest, USER and revoked ADMIN are denied without admin queries", async ({
    page,
  }) => {
    await page.goto("/admin/announcements");
    await expect(page).toHaveURL(/\/login\/?$/);

    const context = page.context();
    await page.close();
    const userPage = await context.newPage();
    const userFixture = await installFixture(userPage, { role: "USER" });
    await userPage.goto("/admin/announcements");
    await expect(userPage.getByText(COPY.en.forbidden).first()).toBeVisible();
    expect(userFixture.adminRequests).toEqual([]);
    await userPage.close();

    const revokedPage = await context.newPage();
    const fixture = await installFixture(revokedPage, {
      role: "ADMIN",
      announcements: [draft()],
    });
    await revokedPage.goto("/admin/announcements");
    await expect(
      revokedPage.getByRole("heading", { name: COPY.en.heading }),
    ).toBeVisible();
    fixture.state.revoked = true;
    await revokedPage.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(revokedPage).toHaveURL(/\/login\/?$/);
    expect(
      await revokedPage.evaluate(() => localStorage.getItem("token")),
    ).toBeNull();
  });

  test("preview, save draft, edit, publish and withdraw with focus-safe confirmation", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    await page.goto("/admin/announcements");
    await expect(
      page.getByRole("heading", { name: COPY.en.heading }),
    ).toBeVisible();
    await expect(page.getByText(COPY.en.empty)).toBeVisible();
    expect(
      fixture.adminRequests.filter(
        (r) => r.pathname === "/api/admin/announcements",
      ).length,
    ).toBeGreaterThanOrEqual(1);

    await page.getByRole("button", { name: COPY.en.create }).click();
    await fillField(page, COPY.en.title, "Maintenance window");
    await fillField(page, COPY.en.body, "Short maintenance at 02:00 UTC.");
    await pickAudience(page, "en", "PRO");
    const startsAt = hoursFromNow(2);
    const endsAt = hoursFromNow(26);
    await fillPeriod(page, COPY.en.starts, startsAt, startsAt.slice(0, 16));
    await fillPeriod(page, COPY.en.ends, endsAt, endsAt.slice(0, 16));
    await page.getByRole("button", { name: COPY.en.preview }).click();
    const preview = page.getByLabel(COPY.en.preview);
    await expect(
      preview.getByText("Maintenance window", { exact: true }),
    ).toBeVisible();
    await expect(
      preview.getByText("Short maintenance at 02:00 UTC.", { exact: true }),
    ).toBeVisible();

    const [createResponse] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/admin/announcements",
      ),
      page.getByRole("button", { name: COPY.en.save }).click(),
    ]);
    expect(createResponse.status()).toBe(201);
    const createPayload = createResponse.request().postDataJSON() as Record<
      string,
      unknown
    >;
    expect(Object.keys(createPayload).sort()).toEqual([
      "audience",
      "body",
      "endsAt",
      "startsAt",
      "title",
    ]);
    expect(createPayload).toMatchObject({
      title: "Maintenance window",
      body: "Short maintenance at 02:00 UTC.",
      audience: "PRO",
    });
    await expect(page.getByText(COPY.en.draft).first()).toBeVisible();

    await page.getByRole("button", { name: COPY.en.edit }).first().click();
    await fillField(page, COPY.en.title, "Maintenance window updated");
    const [editResponse] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/admin/announcements",
      ),
      page.getByRole("button", { name: COPY.en.save }).click(),
    ]);
    expect(editResponse.status()).toBe(200);
    const editPayload = editResponse.request().postDataJSON() as Record<
      string,
      unknown
    >;
    expect(editPayload).toMatchObject({
      id: fixture.announcements[0].id,
      title: "Maintenance window updated",
      expectedRevision: 1,
    });
    expect(fixture.announcements[0].revision).toBe(2);

    const publishTrigger = page
      .getByRole("button", { name: COPY.en.publish })
      .first();
    await publishTrigger.focus();
    await page.keyboard.press("Enter");
    let dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/Pro/);
    await expect(dialog).toContainText(startsAt.slice(0, 10));
    await expect(dialog).toContainText(
      /visible|published|accounts|new turns|tài khoản|hiển thị|xuất bản/i,
    );
    const cancel = dialog.getByRole("button", { name: COPY.en.cancel });
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(
      await dialog.evaluate((node) => node.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(publishTrigger).toBeFocused();

    await publishTrigger.click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const release = fixture.delayNextAction();
    const publishSubmit = dialog.getByRole("button", { name: COPY.en.publish });
    await publishSubmit.click();
    await expect(publishSubmit).toBeDisabled();
    expect(fixture.announcements[0].status).toBe("DRAFT");
    release();
    await expect(dialog).toBeHidden();
    await expect(page.getByText(COPY.en.published).first()).toBeVisible();
    expect(fixture.announcements[0]).toMatchObject({
      status: "PUBLISHED",
      revision: 3,
    });

    const withdrawTrigger = page
      .getByRole("button", { name: COPY.en.withdraw })
      .first();
    await withdrawTrigger.click();
    dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/Pro/);
    await expect(dialog).toContainText(startsAt.slice(0, 10));
    await expect(dialog).toContainText(/withdraw|remove|no longer|thu hồi/i);
    await confirmDialog(dialog, "en", COPY.en.withdraw);
    await expect(dialog).toBeHidden();
    await expect(page.getByText(COPY.en.withdrawn).first()).toBeVisible();
    expect(fixture.announcements[0]).toMatchObject({
      status: "WITHDRAWN",
      revision: 4,
    });
  });

  test("409 reloads latest and preserves local draft edits before a renewed save", async ({
    page,
  }) => {
    const fixture = await installFixture(page, {
      announcements: [draft({ title: "Old title" })],
    });
    fixture.state.conflictNextSave = true;
    await page.goto("/admin/announcements");
    await expect(page.getByText("Old title", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: COPY.en.edit }).first().click();
    await fillField(page, COPY.en.title, "My local edit");
    const [conflict] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/admin/announcements",
      ),
      page.getByRole("button", { name: COPY.en.save }).click(),
    ]);
    expect(conflict.status()).toBe(409);
    await expect(page.getByText(COPY.en.conflict).first()).toBeVisible();
    await expect(page.getByLabel(COPY.en.title).first()).toHaveValue(
      "My local edit",
    );
    await expect(
      page.getByText("Server newer title", { exact: true }).first(),
    ).toBeVisible();
    expect(fixture.announcements[0].revision).toBe(2);
    expect(
      fixture.adminRequests.filter(
        (r) => r.method === "GET" && r.pathname === "/api/admin/announcements",
      ).length,
    ).toBeGreaterThanOrEqual(2);

    const [renewed] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/admin/announcements",
      ),
      page.getByRole("button", { name: COPY.en.save }).click(),
    ]);
    expect(renewed.status()).toBe(200);
    expect(renewed.request().postDataJSON()).toMatchObject({
      id: fixture.announcements[0].id,
      title: "My local edit",
      expectedRevision: 2,
    });
    expect(fixture.announcements[0]).toMatchObject({
      title: "My local edit",
      revision: 3,
    });
  });

  test("writes disabled shows read-only copy and never mutates", async ({
    page,
  }) => {
    const fixture = await installFixture(page, { announcements: [draft()] });
    fixture.state.writesDisabled = true;
    await page.goto("/admin/announcements");
    await expect(
      page.getByText("Scheduled maintenance", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: COPY.en.edit }).first().click();
    await fillField(page, COPY.en.title, "Blocked edit");
    const save = page.getByRole("button", { name: COPY.en.save });
    const [failure] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/admin/announcements",
      ),
      save.first().click(),
    ]);
    expect(failure.status()).toBe(503);
    expect(
      (failure.request().postDataJSON() as Record<string, unknown>).title,
    ).toBe("Blocked edit");
    await expect(page.getByText(COPY.en.readOnly).first()).toBeVisible();
    await expect(save.first()).toBeDisabled();
    expect(fixture.announcements[0].title).toBe("Scheduled maintenance");
    expect(
      fixture.adminRequests.filter((r) => r.method === "POST"),
    ).toHaveLength(1);
  });
});

test.describe("personal announcements deterministic fixture", () => {
  test("personal banner is plain, dismissible, actor-scoped and disappears after withdrawal refetch", async ({
    page,
  }) => {
    const announcement = draft({
      status: "PUBLISHED",
      title: "Scheduled maintenance",
      body: "Read-only note for everyone.",
      startsAt: hoursFromNow(-1),
      endsAt: hoursFromNow(24),
      publishedAt: "2026-12-29T09:00:00.000Z",
    });
    const fixture = await installFixture(page, {
      role: "USER",
      version: "v2",
      bannerItems: [
        {
          id: announcement.id,
          revision: announcement.revision,
          title: announcement.title,
          body: announcement.body,
          startsAt: announcement.startsAt,
          endsAt: announcement.endsAt,
          publishedAt: announcement.publishedAt,
        },
      ],
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/v2/dashboard");
    await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();
    await expect(
      page.getByText("Scheduled maintenance", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Read-only note for everyone.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Admin Console|Quản trị/i }),
    ).toHaveCount(0);
    expect(fixture.adminRequests).toEqual([]);
    expect(page.url()).not.toContain("Scheduled");
    const storage = await page.evaluate(() =>
      JSON.stringify({ ...localStorage }),
    );
    expect(storage).not.toContain("Scheduled maintenance");
    expect(storage).not.toContain("Read-only note");

    const dismiss = page.getByRole("button", { name: COPY.en.dismiss });
    await expect(dismiss).toBeVisible();
    await dismiss.click();
    await expect(
      page.getByText("Scheduled maintenance", { exact: true }),
    ).toHaveCount(0);

    fixture.state.bannerItems = [];
    const before = fixture.bannerRequests();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => fixture.bannerRequests()).toBeGreaterThan(before);
    await page.reload();
    await expect(
      page.getByText("Scheduled maintenance", { exact: true }),
    ).toHaveCount(0);
  });

  test("personal banner mounts in V1 in Vietnamese and withdraws on focus refetch", async ({
    page,
  }) => {
    const fixture = await installFixture(page, {
      role: "USER",
      version: "v1",
      language: "vi",
      bannerItems: [
        {
          id: "ann-9",
          revision: 1,
          title: "Bảo trì hệ thống",
          body: "Ghi chú ngắn.",
          startsAt: hoursFromNow(-1),
          endsAt: hoursFromNow(24),
          publishedAt: "2026-12-29T09:00:00.000Z",
        },
      ],
    });
    await page.goto("/dashboard");
    await expect(page.locator("html")).toHaveAttribute("lang", "vi");
    await expect(
      page.getByText("Bảo trì hệ thống", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: COPY.vi.dismiss }),
    ).toBeVisible();
    fixture.state.bannerItems = [];
    const before = fixture.bannerRequests();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect.poll(() => fixture.bannerRequests()).toBeGreaterThan(before);
    await expect(
      page.getByText("Bảo trì hệ thống", { exact: true }),
    ).toHaveCount(0);
  });

  test("HTML and malformed announcement payloads never crash personal navigation", async ({
    page,
  }) => {
    await installFixture(page, { role: "USER", version: "v2" });
    const payloads = [
      {
        contentType: "text/html; charset=utf-8",
        body: '<!doctype html><html><body><div id="root"></div></body></html>',
      },
      {
        contentType: "application/json",
        body: JSON.stringify({
          items: [null],
          asOf: hoursFromNow(0),
        }),
      },
    ];
    let current = payloads[0];
    await page.route(
      (url) => url.pathname === "/api/announcements",
      async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        await route.fulfill({
          status: 200,
          headers: {
            "content-type": current.contentType,
            "cache-control": "private, no-store",
          },
          body: current.body,
        });
      },
    );

    for (const payload of payloads) {
      current = payload;
      const responsePromise = page.waitForResponse(
        (r) =>
          r.request().method() === "GET" &&
          new URL(r.url()).pathname === "/api/announcements",
      );
      await page.goto("/v2/dashboard");
      const response = await responsePromise;
      expect(response.status()).toBe(200);

      await page
        .getByRole("link", { name: "Dashboard", exact: true })
        .first()
        .click();
      await expect(page).toHaveURL(/\/v2\/dashboard$/);
      await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();
      await expect(
        page.getByRole("button", { name: COPY.en.dismiss }),
      ).toHaveCount(0);
      await expect(
        page.getByText(/The application encountered an unexpected error/i),
      ).toHaveCount(0);
    }
  });
});

test.describe("announcements deterministic layout", () => {
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");

  for (const view of [
    { width: 320, theme: "light", language: "en" },
    { width: 390, theme: "dark", language: "vi" },
    { width: 768, theme: "light", language: "vi" },
    { width: 1440, theme: "dark", language: "en" },
  ] as const) {
    test(`announcements layout ${view.width}px ${view.theme} ${view.language}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: view.width, height: 844 });
      await installFixture(page, {
        theme: view.theme,
        language: view.language,
        announcements: [
          draft({ title: "Draft notes" }),
          draft({
            id: "ann-2",
            revision: 2,
            status: "PUBLISHED",
            title: "Live notice",
            audience: "ALL",
            publishedAt: "2026-12-29T09:00:00.000Z",
          }),
          draft({
            id: "ann-3",
            revision: 3,
            status: "WITHDRAWN",
            title: "Old notice",
            audience: "FREE",
            withdrawnAt: "2026-12-29T09:30:00.000Z",
          }),
        ],
      });
      const copy = COPY[view.language];
      await page.goto("/admin/announcements");
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        view.theme,
      );
      await expect(page.locator("html")).toHaveAttribute("lang", view.language);
      await expect(
        page.getByRole("heading", { name: copy.heading }),
      ).toBeVisible();
      await expect(page.getByText(copy.draft).first()).toBeVisible();
      await expect(page.getByText(copy.published).first()).toBeVisible();
      await expect(page.getByText(copy.withdrawn).first()).toBeVisible();
      const create = page.getByRole("button", { name: copy.create });
      await expect(create).toBeVisible();
      expect((await create.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    });
  }
});

test.describe("announcements live harness", () => {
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

  test("publishes and withdraws a real announcement for a second personal session", async ({
    page,
    request,
    browser,
  }) => {
    const harness = readAdminHarness();
    const headers = { Authorization: `Bearer ${harness.admin.token}` };
    const unauth = await request.get(`${API_BASE}/api/admin/announcements`);
    expect(unauth.status()).toBe(401);
    const userDenied = await request.get(
      `${API_BASE}/api/admin/announcements`,
      {
        headers: { Authorization: `Bearer ${harness.user.token}` },
      },
    );
    expect(userDenied.status()).toBe(403);

    const title = `Live maintenance ${Date.now()}`;
    const created = await request.post(`${API_BASE}/api/admin/announcements`, {
      headers,
      data: {
        title,
        body: "Plain live announcement body.",
        audience: "ALL",
        startsAt: hoursFromNow(-1),
        endsAt: hoursFromNow(24),
      },
    });
    expect(created.status()).toBe(201);
    const createdBody = (await created.json()) as {
      announcement: { id: string; revision: number };
    };
    const published = await request.post(
      `${API_BASE}/api/admin/announcements/${createdBody.announcement.id}/actions`,
      {
        headers,
        data: {
          action: "PUBLISH",
          expectedRevision: createdBody.announcement.revision,
        },
      },
    );
    expect(published.status()).toBe(200);
    const publishedBody = (await published.json()) as {
      announcement: { revision: number };
    };

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/announcements");
    await expect(
      page.getByRole("heading", { name: COPY.en.heading }),
    ).toBeVisible();
    await expect(page.getByText(title, { exact: true })).toBeVisible();
    await expect(page.getByText(COPY.en.published).first()).toBeVisible();

    const userContext = await browser.newContext();
    const userPage = await userContext.newPage();
    try {
      await loginAdmin(userPage, "user", { version: "v2" });
      await expect(userPage.getByText(title, { exact: true })).toBeVisible();
      await expect(
        userPage.getByText("Plain live announcement body.", { exact: true }),
      ).toBeVisible();
      await expect(
        userPage.getByRole("link", { name: /Admin Console|Quản trị/i }),
      ).toHaveCount(0);

      const withdrawn = await request.post(
        `${API_BASE}/api/admin/announcements/${createdBody.announcement.id}/actions`,
        {
          headers,
          data: {
            action: "WITHDRAW",
            expectedRevision: publishedBody.announcement.revision,
          },
        },
      );
      expect(withdrawn.status()).toBe(200);
      await userPage.evaluate(() => window.dispatchEvent(new Event("focus")));
      await expect(userPage.getByText(title, { exact: true })).toHaveCount(0);
      await page.reload();
      await expect(page.getByText(COPY.en.withdrawn).first()).toBeVisible();
    } finally {
      await userContext.close();
    }
  });
});
