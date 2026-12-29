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
const TOKEN = "synthetic-controls-token";

type Language = "en" | "vi";
type Theme = "light" | "dark";
type ControlKey = "suggestedReplies.enabled" | "suggestedReplies.maxCount";
type Rollout =
  | { mode: "ALL" }
  | { mode: "GROUP"; groupCount: number; activeGroups: number[] };
type ControlRevision = {
  key: ControlKey;
  revision: number;
  value: boolean | number;
  rollout: Rollout;
  createdAt: string;
  actorId: string;
  previousRevision: number | null;
};
type ControlEntry = {
  key: ControlKey;
  valueType: "BOOLEAN" | "INTEGER";
  allowedValues: Array<boolean | number>;
  unconfiguredDefault: boolean | number;
  safeFallback: boolean | number;
  revision: number;
  value: boolean | number;
  rollout: Rollout;
  source: "DEFAULT" | "DB";
  updatedAt: string | null;
  updatedBy: string | null;
  revisions: ControlRevision[];
};

const COPY: Record<Language, Record<string, RegExp>> = {
  en: {
    heading: /^(?:Platform )?(?:Feature )?Controls$/i,
    enabled: /suggested replies/i,
    max: /maximum count/i,
    all: /^all accounts$/i,
    groups: /^groups$/i,
    groupCount: /group count/i,
    activeGroup: /^group [0-9]+$/i,
    edit: /^edit/i,
    save: /^save/i,
    cancel: /^cancel$/i,
    rollback: /rollback/i,
    conflict: /changed.*review.*latest/i,
    readOnly: /admin changes are disabled/i,
    unconfigured: /unconfigured.*deployment default/i,
    retry: /retry|try again/i,
    forbidden: /403|access denied|quyền truy cập bị từ chối/i,
  },
  vi: {
    heading: /^Cấu hình kiểm soát$/i,
    enabled: /trả lời gợi ý/i,
    max: /số lượng tối đa/i,
    all: /^tất cả tài khoản$/i,
    groups: /^nhóm$/i,
    groupCount: /số nhóm/i,
    activeGroup: /^nhóm [0-9]+$/i,
    edit: /^chỉnh sửa$/i,
    save: /^lưu$/i,
    cancel: /^hủy$/i,
    rollback: /khôi phục/i,
    conflict: /đã thay đổi.*phiên bản mới nhất/i,
    readOnly: /thay đổi quản trị đang tắt/i,
    unconfigured: /chưa cấu hình.*mặc định triển khai/i,
    retry: /thử lại/i,
    forbidden: /403|quyền truy cập bị từ chối/i,
  },
};

const unconfigured = (): ControlEntry[] => [
  {
    key: "suggestedReplies.enabled",
    valueType: "BOOLEAN",
    allowedValues: [true, false],
    unconfiguredDefault: true,
    safeFallback: false,
    revision: 0,
    value: true,
    rollout: { mode: "ALL" },
    source: "DEFAULT",
    updatedAt: null,
    updatedBy: null,
    revisions: [],
  },
  {
    key: "suggestedReplies.maxCount",
    valueType: "INTEGER",
    allowedValues: [1, 2, 3, 4],
    unconfiguredDefault: 4,
    safeFallback: 4,
    revision: 0,
    value: 4,
    rollout: { mode: "ALL" },
    source: "DEFAULT",
    updatedAt: null,
    updatedBy: null,
    revisions: [],
  },
];

interface ControlsFixture {
  state: {
    role: "ADMIN" | "USER";
    revoked: boolean;
    writesDisabled: boolean;
    conflictNextWrite: boolean;
    readOutage: boolean;
  };
  controls: ControlEntry[];
  writeRequests: Array<Record<string, unknown>>;
  adminRequests: Array<{ method: string; pathname: string }>;
  meCalls: () => number;
  delayNextWrite: () => () => void;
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
    controls?: ControlEntry[];
    seedSession?: boolean;
  } = {},
): Promise<ControlsFixture> {
  const {
    role = "ADMIN",
    language = "en",
    theme = "light",
    seedSession = true,
  } = options;
  const controls = options.controls ?? unconfigured();
  const state: ControlsFixture["state"] = {
    role,
    revoked: false,
    writesDisabled: false,
    conflictNextWrite: false,
    readOutage: false,
  };
  const writeRequests: ControlsFixture["writeRequests"] = [];
  const adminRequests: ControlsFixture["adminRequests"] = [];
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
      ({ token, currentUser, selectedTheme, selectedLanguage }) => {
        // A terminal 401 clears storage then redirects to /login; do not re-seed.
        if (window.location.pathname === "/login") return;
        localStorage.clear();
        localStorage.setItem("token", token);
        localStorage.setItem("refreshToken", "synthetic-refresh");
        localStorage.setItem("user", JSON.stringify(currentUser));
        localStorage.setItem("orbit-theme", selectedTheme);
        localStorage.setItem("orbit.language", selectedLanguage);
        localStorage.setItem("orbit.ui-version", "v2");
      },
      {
        token: TOKEN,
        currentUser: user,
        selectedTheme: theme,
        selectedLanguage: language,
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
        return respond(route, 200, {
          items: [],
          asOf: "2026-12-29T00:00:00.000Z",
        });
      }
      if (pathname.startsWith("/api/admin/")) {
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
        if (pathname === "/api/admin/controls" && method === "GET") {
          if (state.readOutage)
            return respond(route, 503, {
              code: "COMMON_0003",
              message: "Unavailable",
            });
          return respond(route, 200, { items: controls });
        }
        if (pathname === "/api/admin/controls" && method === "POST") {
          if (state.writesDisabled)
            return respond(route, 503, {
              code: "ADMIN_WRITES_DISABLED",
              message: "Admin writes are disabled",
            });
          const body = request.postDataJSON() as Record<string, unknown>;
          writeRequests.push(body);
          const keys = Object.keys(body).sort().join(",");
          const setKeys = "action,expectedRevision,key,rollout,value";
          const rollbackKeys = "action,expectedRevision,key,targetRevision";
          if (keys !== setKeys && keys !== rollbackKeys)
            return respond(route, 400, {
              code: "COMMON_0005",
              message: "Invalid payload",
            });
          const entry = controls.find((item) => item.key === body.key);
          if (!entry)
            return respond(route, 400, {
              code: "COMMON_0005",
              message: "Invalid payload",
            });
          if (entry.revision !== body.expectedRevision)
            return respond(route, 409, {
              code: "PLATFORM_CONFLICT",
              message: "Revision conflict",
            });
          if (gate) {
            const current = gate;
            await current;
          }
          if (state.conflictNextWrite) {
            state.conflictNextWrite = false;
            entry.revision += 1;
            entry.source = "DB";
            entry.value = body.key === "suggestedReplies.enabled" ? false : 2;
            entry.updatedAt = "2026-12-29T12:00:00.000Z";
            entry.updatedBy = "peer-admin";
            const conflict: ControlRevision = {
              key: entry.key,
              revision: entry.revision,
              value: entry.value,
              rollout: { mode: "ALL" },
              createdAt: "2026-12-29T12:00:00.000Z",
              actorId: "peer-admin",
              previousRevision: entry.revision - 1,
            };
            entry.revisions.unshift(conflict);
            return respond(route, 409, {
              code: "PLATFORM_CONFLICT",
              message: "Revision conflict",
            });
          }
          let value: boolean | number;
          let rollout: Rollout;
          if (body.action === "ROLLBACK") {
            const target = entry.revisions.find(
              (item) => item.revision === body.targetRevision,
            );
            if (!target)
              return respond(route, 404, {
                code: "NOT_FOUND",
                message: "Target not found",
              });
            value = target.value;
            rollout = target.rollout;
          } else {
            value = body.value as boolean | number;
            rollout = body.rollout as Rollout;
          }
          const previousRevision = entry.revision || null;
          entry.revision += 1;
          entry.value = value;
          entry.rollout = rollout;
          entry.source = "DB";
          entry.updatedAt = "2026-12-29T13:00:00.000Z";
          entry.updatedBy = "admin-1";
          entry.revisions.unshift({
            key: entry.key,
            revision: entry.revision,
            value,
            rollout,
            createdAt: "2026-12-29T13:00:00.000Z",
            actorId: "admin-1",
            previousRevision,
          });
          entry.revisions = entry.revisions.slice(0, 20);
          return respond(route, 200, {
            control: entry,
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
    controls,
    writeRequests,
    adminRequests,
    meCalls: () => meCalls,
    delayNextWrite: () => {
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

function controlSection(page: Page, keyLabel: RegExp): Locator {
  return page
    .locator("article, section, li")
    .filter({ hasText: keyLabel })
    .first();
}

async function waitForRegistry(page: Page): Promise<void> {
  await expect(
    page.getByText("suggestedReplies.enabled", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("suggestedReplies.maxCount", { exact: true }),
  ).toBeVisible();
}

async function setEnabledValue(
  section: Locator,
  value: boolean,
): Promise<void> {
  const checkbox = section
    .getByRole("switch")
    .or(section.getByRole("checkbox"));
  const named = section.getByRole("checkbox", {
    name: /enabled|bật|suggested replies|trả lời gợi ý/i,
  });
  const toggle = (await named.count()) > 0 ? named : checkbox;
  if (await toggle.count()) {
    if ((await toggle.first().isChecked()) !== value) {
      await toggle.first().click();
    }
    return;
  }
  const radio = section.getByRole("radio", {
    name: value ? /^(true|enabled|bật)$/i : /^(false|disabled|tắt)$/i,
  });
  if (await radio.count()) {
    await radio.first().check();
    return;
  }
  const select = section.getByRole("combobox").first();
  if (await select.count()) {
    await select.selectOption(String(value));
  }
}

async function chooseRollout(
  page: Page,
  language: Language,
  mode: "ALL" | "GROUP",
  groupCount = 2,
  activeGroups: number[] = [],
): Promise<void> {
  const label = mode === "ALL" ? COPY[language].all : COPY[language].groups;
  const radio = page.getByRole("radio", { name: label }).first();
  if (await radio.count()) {
    await radio.check();
  } else {
    const select = page
      .getByRole("combobox", { name: /rollout|triển khai/i })
      .first();
    if (await select.count()) await select.selectOption(mode);
  }
  if (mode === "ALL") return;
  const count = page.getByLabel(COPY[language].groupCount).first();
  await count.fill(String(groupCount));
  for (const group of activeGroups) {
    const box = page
      .getByRole("checkbox", {
        name: new RegExp(`^(group|nhóm) ${group}$`, "i"),
      })
      .first();
    await box.check();
  }
}

test.describe("controls deterministic fixture", () => {
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");

  test("guest, USER and revoked ADMIN are denied without admin leakage", async ({
    page,
  }) => {
    await page.goto("/admin/controls");
    await expect(page).toHaveURL(/\/login\/?$/);

    const context = page.context();
    await page.close();
    const userPage = await context.newPage();
    const userFixture = await installFixture(userPage, { role: "USER" });
    await userPage.goto("/admin/controls");
    await expect(userPage.getByText(COPY.en.forbidden).first()).toBeVisible();
    expect(userFixture.adminRequests).toEqual([]);
    await userPage.close();

    const revokedPage = await context.newPage();
    const fixture = await installFixture(revokedPage);
    await revokedPage.goto("/admin/controls");
    await expect(
      revokedPage.getByRole("heading", { name: COPY.en.heading }),
    ).toBeVisible();
    await waitForRegistry(revokedPage);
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

  test("shows the finite registry, unconfigured defaults and no arbitrary key editor", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    await page.goto("/admin/controls");
    await expect(
      page.getByRole("heading", { name: COPY.en.heading }),
    ).toBeVisible();
    await waitForRegistry(page);
    const text = (
      await page.locator("main, [role='region'], body").first().innerText()
    ).toLowerCase();
    expect(text).toContain("suggestedreplies.enabled");
    expect(text).toContain("suggestedreplies.maxcount");
    expect(text).not.toContain("jwt_secret");
    await expect(page.getByText(COPY.en.unconfigured).first()).toBeVisible();
    await expect(page.getByText(COPY.en.all).first()).toBeVisible();
    await expect(
      page.getByRole("textbox", { name: /key|tên khóa|environment/i }),
    ).toHaveCount(0);
    expect(
      fixture.adminRequests.filter((r) => r.pathname === "/api/admin/controls"),
    ).toHaveLength(1);
  });

  test("saves enabled, maxCount 1..4 and grouped rollout with confirmation, focus and no optimistic mutation", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    await page.goto("/admin/controls");
    await waitForRegistry(page);
    let section = controlSection(page, COPY.en.enabled);
    const trigger = section.getByRole("button", { name: COPY.en.edit });
    await trigger.focus();
    await trigger.click();
    await setEnabledValue(section, false);
    await chooseRollout(page, "en", "GROUP", 4, [0, 2]);
    await section.getByRole("button", { name: COPY.en.save }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(/suggestedReplies\.enabled/);
    await expect(dialog).toContainText(/false/i);
    await expect(dialog).toContainText(/4|groups|nhóm/i);
    await expect(dialog).toContainText(/new turns|cache|phiên/i);
    const cancel = dialog.getByRole("button", { name: COPY.en.cancel });
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    expect(
      await dialog.evaluate((node) => node.contains(document.activeElement)),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(
      section.getByRole("button", { name: COPY.en.edit }),
    ).toBeFocused();

    await section.getByRole("button", { name: COPY.en.edit }).click();
    await section.getByRole("button", { name: COPY.en.save }).click();
    const release = fixture.delayNextWrite();
    const submit = page
      .getByRole("dialog")
      .getByRole("button", { name: COPY.en.save });
    await submit.click();
    await expect(submit).toBeDisabled();
    expect(fixture.controls[0].revision).toBe(0);
    release();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(fixture.writeRequests).toHaveLength(1);
    expect(fixture.writeRequests[0]).toEqual({
      action: "SET",
      key: "suggestedReplies.enabled",
      expectedRevision: 0,
      value: false,
      rollout: { mode: "GROUP", groupCount: 4, activeGroups: [0, 2] },
    });
    await expect(
      page.getByText(/saved revision|phiên bản đã lưu|revision/i).first(),
    ).toBeVisible();

    section = controlSection(page, COPY.en.max);
    await section.getByRole("button", { name: COPY.en.edit }).click();
    const max = section.getByLabel(COPY.en.max).first();
    await max.fill("2");
    await section.getByRole("button", { name: COPY.en.save }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: COPY.en.save })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(fixture.writeRequests[1]).toEqual({
      action: "SET",
      key: "suggestedReplies.maxCount",
      expectedRevision: 0,
      value: 2,
      rollout: { mode: "ALL" },
    });
  });

  test("rollback copies a prior revision into a new revision with confirmation", async ({
    page,
  }) => {
    const controls = unconfigured();
    controls[0] = {
      ...controls[0],
      revision: 2,
      value: false,
      source: "DB",
      updatedAt: "2026-12-29T12:00:00.000Z",
      updatedBy: "admin-1",
      revisions: [
        {
          key: "suggestedReplies.enabled",
          revision: 2,
          value: false,
          rollout: { mode: "GROUP", groupCount: 5, activeGroups: [1, 3] },
          createdAt: "2026-12-29T12:00:00.000Z",
          actorId: "admin-1",
          previousRevision: 1,
        },
        {
          key: "suggestedReplies.enabled",
          revision: 1,
          value: true,
          rollout: { mode: "ALL" },
          createdAt: "2026-12-29T11:00:00.000Z",
          actorId: "admin-1",
          previousRevision: null,
        },
      ],
    };
    const fixture = await installFixture(page, { controls });
    await page.goto("/admin/controls");
    await waitForRegistry(page);
    const section = page
      .locator("article, section, li")
      .filter({ hasText: COPY.en.enabled })
      .first();
    const exactRollback = section.getByRole("button", {
      name: /rollback to revision 1/i,
    });
    if (await exactRollback.count()) {
      await exactRollback.first().click();
    } else {
      await section
        .getByRole("button", { name: COPY.en.rollback })
        .last()
        .click();
    }
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(
      /Rollback to revision 1\? This creates a new revision\./i,
    );
    await expect(
      dialog.getByRole("button", { name: COPY.en.cancel }),
    ).toBeFocused();
    await dialog.getByRole("button", { name: COPY.en.rollback }).click();
    await expect(dialog).toBeHidden();
    expect(fixture.writeRequests[0]).toEqual({
      action: "ROLLBACK",
      key: "suggestedReplies.enabled",
      expectedRevision: 2,
      targetRevision: 1,
    });
    expect(fixture.controls[0].revisions).toHaveLength(3);
    expect(fixture.controls[0]).toMatchObject({
      revision: 3,
      value: true,
      rollout: { mode: "ALL" },
    });
  });

  test("409 reloads the latest entry, preserves unsaved choices locally and requires renewed confirmation", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    fixture.state.conflictNextWrite = true;
    await page.goto("/admin/controls");
    await waitForRegistry(page);
    const section = controlSection(page, COPY.en.max);
    await section.getByRole("button", { name: COPY.en.edit }).click();
    await section.getByLabel(COPY.en.max).first().fill("3");
    await section.getByRole("button", { name: COPY.en.save }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: COPY.en.save })
      .click();
    await expect(page.getByText(COPY.en.conflict).first()).toBeVisible();
    await expect(section.getByLabel(COPY.en.max).first()).toHaveValue("3");
    await expect(
      page.getByText(/saved revision|phiên bản đã lưu|revision/i).first(),
    ).toBeVisible();
    expect(fixture.controls[1]).toMatchObject({ revision: 1, value: 2 });
    expect(
      fixture.adminRequests.filter(
        (r) => r.method === "GET" && r.pathname === "/api/admin/controls",
      ).length,
    ).toBeGreaterThanOrEqual(2);

    await section.getByRole("button", { name: COPY.en.save }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText(/3/);
    await page
      .getByRole("dialog")
      .getByRole("button", { name: COPY.en.save })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();
    expect(fixture.writeRequests[1]).toMatchObject({
      action: "SET",
      key: "suggestedReplies.maxCount",
      value: 3,
      expectedRevision: 1,
    });
  });

  test("writes disabled shows read-only copy and never mutates", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    fixture.state.writesDisabled = true;
    await page.goto("/admin/controls");
    await waitForRegistry(page);
    const section = controlSection(page, COPY.en.max);
    await section.getByRole("button", { name: COPY.en.edit }).click();
    await section.getByLabel(COPY.en.max).first().fill("1");
    await section.getByRole("button", { name: COPY.en.save }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    const [failure] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          new URL(r.url()).pathname === "/api/admin/controls",
      ),
      dialog.getByRole("button", { name: COPY.en.save }).click(),
    ]);
    expect(failure.status()).toBe(503);
    expect(await failure.json()).toMatchObject({
      code: "ADMIN_WRITES_DISABLED",
    });
    await expect(dialog.getByText(COPY.en.readOnly)).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: COPY.en.save }),
    ).toBeDisabled();
    expect(fixture.controls).toEqual(unconfigured());
    expect(fixture.writeRequests).toEqual([]);
    expect(
      fixture.adminRequests.filter(
        (r) => r.method === "POST" && r.pathname === "/api/admin/controls",
      ),
    ).toHaveLength(1);
  });

  test("shows a retryable error state on outage and recovers", async ({
    page,
  }) => {
    const fixture = await installFixture(page);
    fixture.state.readOutage = true;
    await page.goto("/admin/controls");
    const retry = page.getByRole("button", { name: COPY.en.retry }).first();
    await expect(retry).toBeVisible();
    fixture.state.readOutage = false;
    await retry.click();
    await expect(
      page.getByRole("heading", { name: COPY.en.heading }),
    ).toBeVisible();
    await waitForRegistry(page);
    await expect(page.getByText(COPY.en.unconfigured).first()).toBeVisible();
  });

  for (const view of [
    { width: 320, theme: "light", language: "en" },
    { width: 390, theme: "dark", language: "vi" },
    { width: 768, theme: "light", language: "vi" },
    { width: 1440, theme: "dark", language: "en" },
  ] as const) {
    test(`controls layout ${view.width}px ${view.theme} ${view.language}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: view.width, height: 844 });
      await installFixture(page, {
        theme: view.theme,
        language: view.language,
      });
      const copy = COPY[view.language];
      await page.goto("/admin/controls");
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        view.theme,
      );
      await expect(page.locator("html")).toHaveAttribute("lang", view.language);
      await expect(
        page.getByRole("heading", { name: copy.heading }),
      ).toBeVisible();
      await expect(page.getByText(copy.unconfigured).first()).toBeVisible();
      const edit = page.getByRole("button", { name: copy.edit }).first();
      await expect(edit).toBeVisible();
      expect((await edit.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
    });
  }
});

test.describe("controls live harness", () => {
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

  test("sets, rolls back and exposes effective capability through the real API", async ({
    page,
    request,
  }) => {
    const harness = readAdminHarness();
    const headers = { Authorization: `Bearer ${harness.admin.token}` };
    const userHeaders = { Authorization: `Bearer ${harness.user.token}` };
    expect((await request.get(`${API_BASE}/api/admin/controls`)).status()).toBe(
      401,
    );
    expect(
      (
        await request.get(`${API_BASE}/api/admin/controls`, {
          headers: userHeaders,
        })
      ).status(),
    ).toBe(403);

    await loginAdmin(page, "admin", { version: "v2" });
    await page.goto("/admin/controls");
    await expect(
      page.getByRole("heading", { name: COPY.en.heading }),
    ).toBeVisible();
    const section = page
      .locator("article, section, li")
      .filter({ hasText: COPY.en.max })
      .first();
    await section.getByRole("button", { name: COPY.en.edit }).click();
    await section.getByLabel(COPY.en.max).first().fill("2");
    await section.getByRole("button", { name: COPY.en.save }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: COPY.en.save })
      .click();
    await expect(page.getByRole("dialog")).toBeHidden();

    const before = await request.get(`${API_BASE}/api/admin/controls`, {
      headers,
    });
    expect(before.status()).toBe(200);
    const beforeBody = (await before.json()) as { items: ControlEntry[] };
    const maxEntry = beforeBody.items.find(
      (item) => item.key === "suggestedReplies.maxCount",
    )!;
    expect(maxEntry).toMatchObject({ value: 2, source: "DB" });
    const revisions = maxEntry.revisions;
    expect(revisions.length).toBeGreaterThanOrEqual(1);

    await section
      .getByRole("button", { name: COPY.en.rollback })
      .first()
      .click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/Rollback to revision/i);
    await dialog.getByRole("button", { name: COPY.en.rollback }).click();
    await expect(dialog).toBeHidden();

    const after = await request.get(`${API_BASE}/api/admin/controls`, {
      headers,
    });
    const afterBody = (await after.json()) as { items: ControlEntry[] };
    const rolled = afterBody.items.find(
      (item) => item.key === "suggestedReplies.maxCount",
    )!;
    expect(rolled.revision).toBe(maxEntry.revision + 1);
    expect(rolled.value).toBe(revisions[0].value);
    expect(rolled.revisions.length).toBeGreaterThan(revisions.length);

    const capabilities = await request.get(
      `${API_BASE}/api/ai/conversations/capabilities`,
      { headers: userHeaders },
    );
    expect(capabilities.status()).toBe(200);
    const capabilityBody = (await capabilities.json()) as {
      suggestedReplies?: boolean;
      suggestedRepliesMaxCount?: number;
    };
    expect(typeof capabilityBody.suggestedReplies).toBe("boolean");
    expect(capabilityBody.suggestedRepliesMaxCount).toBeGreaterThanOrEqual(1);
    expect(capabilityBody.suggestedRepliesMaxCount).toBeLessThanOrEqual(4);
  });
});
