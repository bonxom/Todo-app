import {
  expect,
  test,
  type Locator,
  type Page,
  type Route,
  type TestInfo,
} from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const CONSOLE_ENABLED = process.env.VITE_ADMIN_CONSOLE_ENABLED === "true";
const ACCESS_TOKEN =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6InVzLXN5bnRoZXRpYy1hZG1pbiIsInNlc3Npb25WZXJzaW9uIjoxLCJleHAiOjQxMDI0NDQ4MDB9.synthetic-signature";
const AS_OF = "2026-12-28T23:59:59.999Z";

const WIDTHS = [320, 390, 768, 1023, 1024, 1440] as const;
const THEMES = ["light", "dark"] as const;
const LANGUAGES = ["en", "vi"] as const;

type Theme = (typeof THEMES)[number];
type Language = (typeof LANGUAGES)[number];
type Role = "USER" | "ADMIN";
type Status = "ACTIVE" | "SUSPENDED";
type Action = "SUSPEND" | "RESTORE" | "REVOKE_SESSIONS" | "PROMOTE" | "DEMOTE";
type Reason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";
type ActionKey = "suspend" | "restore" | "revoke" | "promote" | "demote";

type AccountSummary = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: Status;
  createdAt: string;
  accessRevision: number;
};

type Snapshot = Pick<AccountSummary, "role" | "status" | "accessRevision">;

type ActionInput = {
  action: Action;
  reasonCode: Reason;
  expectedRevision: number;
};

type AuditEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  requestId: string;
  action: Action;
  reasonCode: Reason;
  before: Snapshot;
  after: Snapshot;
};

type PageResponse<T> = { items: T[]; nextCursor: string | null };

const ACCOUNT_IDS = {
  actor: "us-synthetic-admin",
  blake: "us-synthetic-blake",
  cora: "us-synthetic-cora",
  dylan: "us-synthetic-dylan",
} as const;

const TARGET_EMAILS = {
  blake: "blake.synthetic@orbit.test",
  cora: "cora.suspended@orbit.test",
  dylan: "dylan.sample@orbit.test",
} as const;

const REASON_LABELS: Record<Language, Record<Reason, string>> = {
  en: {
    SUPPORT_REQUEST: "Support request",
    SECURITY: "Security",
    POLICY: "Policy",
    STAFF_CHANGE: "Staff change",
    CORRECTION: "Correction",
  },
  vi: {
    SUPPORT_REQUEST: "Yêu cầu hỗ trợ",
    SECURITY: "Bảo mật",
    POLICY: "Chính sách",
    STAFF_CHANGE: "Thay đổi nhân sự",
    CORRECTION: "Điều chỉnh",
  },
};

const ACTIONS: Action[] = [
  "SUSPEND",
  "RESTORE",
  "REVOKE_SESSIONS",
  "PROMOTE",
  "DEMOTE",
];

const REASONS: Reason[] = [
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
];

interface ConsoleText {
  adminEntry: RegExp;
  back: RegExp;
  overview: RegExp;
  users: RegExp;
  audit: RegExp;
  suspend: RegExp;
  restore: RegExp;
  revoke: RegExp;
  promote: RegExp;
  demote: RegExp;
  cancel: RegExp;
  retry: RegExp;
  reason: RegExp;
  search: RegExp;
  unavailable: RegExp;
  forbidden: RegExp;
  returnLink: RegExp;
}

const TEXT: Record<Language, ConsoleText> = {
  en: {
    adminEntry: /^Admin Console$/i,
    back: /^Back to Orbit$/i,
    overview: /^Overview$/i,
    users: /^Users$/i,
    audit: /^Audit(?: logs?)?$/i,
    suspend: /Suspend/i,
    restore: /Restore/i,
    revoke: /(Sign out everywhere|Revoke sessions)/i,
    promote: /Promote/i,
    demote: /Demote/i,
    cancel: /^(Cancel|Hủy)$/i,
    retry: /retry|try again/i,
    reason: /reason/i,
    search: /search/i,
    unavailable: /Unavailable/i,
    forbidden:
      /403|access denied|not authorized|forbidden|do(?:es)? not have (?:access|permission)|don['’]t have (?:access|permission)|no access/i,
    returnLink:
      /Back to Orbit|Back to dashboard|Go to dashboard|Return to Orbit/i,
  },
  vi: {
    adminEntry: /^Quản trị$/i,
    back: /^Về Orbit$/i,
    overview: /Tổng quan/i,
    users: /Người dùng/i,
    audit: /Nhật ký|Lịch sử kiểm toán|Kiểm toán/i,
    suspend: /Tạm khóa|Khóa tài khoản/i,
    restore: /Khôi phục|Mở khóa/i,
    revoke: /Đăng xuất mọi thiết bị|Thu hồi phiên/i,
    promote: /Cấp quyền quản trị/i,
    demote: /Gỡ quyền quản trị/i,
    cancel: /^(Cancel|Hủy)$/i,
    retry: /thử lại|retry|try again/i,
    reason: /lý do|reason/i,
    search: /tìm kiếm|tìm tài khoản/i,
    unavailable: /Không khả dụng|Không có sẵn/i,
    forbidden:
      /403|quyền truy cập bị từ chối|không có quyền|không được phép|từ chối/i,
    returnLink: /Về Orbit|Về bảng điều khiển|Quay lại Orbit/i,
  },
};

const STAFF_CAPABILITIES = [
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
] as const;

interface AdminFixture {
  state: {
    role: Role;
    capabilities: Set<string>;
    overviewOutage: boolean;
    overviewAuditOutage: boolean;
    detailCountsAvailable: boolean;
    writesDisabled: boolean;
  };
  actionRequests: ActionInput[];
  usersQueries: Record<string, string>[];
  auditQueries: Record<string, string>[];
  adminRequests: { method: string; pathname: string; search: string }[];
  meCalls: () => number;
  delayNextAction: () => () => void;
}

function seedAccounts(): AccountSummary[] {
  return [
    {
      id: ACCOUNT_IDS.actor,
      name: "Avery Synthetic",
      email: "avery.synthetic@orbit.test",
      role: "ADMIN",
      status: "ACTIVE",
      createdAt: "2026-12-01T08:00:00.000Z",
      accessRevision: 3,
    },
    {
      id: ACCOUNT_IDS.blake,
      name: "Blake Synthetic",
      email: TARGET_EMAILS.blake,
      role: "ADMIN",
      status: "ACTIVE",
      createdAt: "2026-12-20T10:00:00.000Z",
      accessRevision: 4,
    },
    {
      id: ACCOUNT_IDS.cora,
      name: "Cora Suspended",
      email: TARGET_EMAILS.cora,
      role: "USER",
      status: "SUSPENDED",
      createdAt: "2026-12-23T12:00:00.000Z",
      accessRevision: 2,
    },
    {
      id: ACCOUNT_IDS.dylan,
      name: "Dylan Sample",
      email: TARGET_EMAILS.dylan,
      role: "USER",
      status: "ACTIVE",
      createdAt: "2026-12-26T09:00:00.000Z",
      accessRevision: 1,
    },
  ];
}

function seedAuditEvents(): AuditEvent[] {
  return [
    {
      id: "evt-synthetic-seed-3",
      occurredAt: "2026-12-28T12:00:00.000Z",
      actorId: ACCOUNT_IDS.actor,
      targetId: ACCOUNT_IDS.cora,
      requestId: "req-synthetic-seed-3",
      action: "SUSPEND",
      reasonCode: "POLICY",
      before: { role: "USER", status: "ACTIVE", accessRevision: 1 },
      after: { role: "USER", status: "SUSPENDED", accessRevision: 2 },
    },
    {
      id: "evt-synthetic-seed-2",
      occurredAt: "2026-12-27T09:00:00.000Z",
      actorId: ACCOUNT_IDS.actor,
      targetId: ACCOUNT_IDS.blake,
      requestId: "req-synthetic-seed-2",
      action: "REVOKE_SESSIONS",
      reasonCode: "SECURITY",
      before: { role: "ADMIN", status: "ACTIVE", accessRevision: 3 },
      after: { role: "ADMIN", status: "ACTIVE", accessRevision: 4 },
    },
    {
      id: "evt-synthetic-seed-1",
      occurredAt: "2026-12-26T09:00:00.000Z",
      actorId: ACCOUNT_IDS.actor,
      targetId: ACCOUNT_IDS.dylan,
      requestId: "req-synthetic-seed-1",
      action: "REVOKE_SESSIONS",
      reasonCode: "SUPPORT_REQUEST",
      before: { role: "USER", status: "ACTIVE", accessRevision: 0 },
      after: { role: "USER", status: "ACTIVE", accessRevision: 1 },
    },
  ];
}

const DAILY_REGISTRATIONS = [
  { date: "2026-12-22", count: 0 },
  { date: "2026-12-23", count: 1 },
  { date: "2026-12-24", count: 0 },
  { date: "2026-12-25", count: 0 },
  { date: "2026-12-26", count: 1 },
  { date: "2026-12-27", count: 0 },
  { date: "2026-12-28", count: 0 },
];

const respondJson = (route: Route, status: number, body: unknown) =>
  route.fulfill({
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "private, no-store",
    },
    body: JSON.stringify(body),
  });

const normalizeKey = (value: string) =>
  value
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();

const toSummary = (account: AccountSummary): AccountSummary => ({
  id: account.id,
  name: account.name,
  email: account.email,
  role: account.role,
  status: account.status,
  createdAt: account.createdAt,
  accessRevision: account.accessRevision,
});

function sortAuditEvents(events: AuditEvent[]) {
  return events.sort(
    (left, right) =>
      right.occurredAt.localeCompare(left.occurredAt) ||
      right.id.localeCompare(left.id),
  );
}

async function installAdminFixture(
  page: Page,
  options: {
    role?: Role;
    theme?: Theme;
    language?: Language;
    capabilities?: readonly string[];
  } = {},
): Promise<AdminFixture> {
  const { role = "ADMIN", theme = "light", language = "en" } = options;
  const accounts = seedAccounts();
  const auditEvents = seedAuditEvents();
  const actor = accounts.find((account) => account.id === ACCOUNT_IDS.actor)!;
  const state = {
    role,
    capabilities: new Set(options.capabilities ?? STAFF_CAPABILITIES),
    overviewOutage: false,
    overviewAuditOutage: false,
    detailCountsAvailable: false,
    writesDisabled: false,
  };
  const actionRequests: ActionInput[] = [];
  const usersQueries: Record<string, string>[] = [];
  const auditQueries: Record<string, string>[] = [];
  const adminRequests: { method: string; pathname: string; search: string }[] =
    [];
  let meCallCount = 0;
  let actionSequence = 0;
  let actionGate: Promise<void> | null = null;
  let releaseActionGate: (() => void) | null = null;

  const personalUser = (currentRole: Role) => ({
    _id: actor.id,
    id: actor.id,
    name: actor.name,
    email: actor.email,
    role: currentRole,
    createdAt: actor.createdAt,
    updatedAt: actor.createdAt,
    avatarUrl: "",
  });

  const detailCounts = (accountId: string) => {
    if (accountId === ACCOUNT_IDS.actor) {
      return { tasks: 3, projects: 1, categories: 4 };
    }
    if (accountId === ACCOUNT_IDS.blake) {
      return { tasks: 7, projects: 2, categories: 4 };
    }
    if (accountId === ACCOUNT_IDS.cora) {
      return { tasks: 0, projects: 0, categories: 2 };
    }
    return {
      tasks: state.detailCountsAvailable ? 5 : null,
      projects: 2,
      categories: 1,
    };
  };

  await page.addInitScript(
    ({ token, user, selectedTheme, selectedLanguage }) => {
      if (!window.sessionStorage.getItem("__adminConsoleE2eInitialized")) {
        localStorage.clear();
        localStorage.setItem("token", token);
        localStorage.setItem("refreshToken", "synthetic-refresh-token");
        localStorage.setItem("user", JSON.stringify(user));
        localStorage.setItem("orbit-theme", selectedTheme);
        localStorage.setItem("orbit.language", selectedLanguage);
        localStorage.setItem("orbit.ui-version", "v2");
        window.sessionStorage.setItem("__adminConsoleE2eInitialized", "1");
      }
    },
    {
      token: ACCESS_TOKEN,
      user: personalUser(role),
      selectedTheme: theme,
      selectedLanguage: language,
    },
  );

  await page.route(/^https?:\/\/[^/]+\/api\//, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method();

    if (pathname === "/api/auth/me" && method === "GET") {
      meCallCount += 1;
      return respondJson(route, 200, personalUser(state.role));
    }

    if (pathname === "/api/auth/refresh" && method === "POST") {
      return respondJson(route, 200, {
        token: ACCESS_TOKEN,
        accessToken: ACCESS_TOKEN,
        refreshToken: "synthetic-refresh-token",
        user: personalUser(state.role),
      });
    }

    if (pathname === "/api/auth/logout" && method === "POST") {
      return respondJson(route, 200, { message: "Logged out" });
    }

    if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
      adminRequests.push({ method, pathname, search: url.search });
      const authorization = request.headers()["authorization"];
      if (authorization !== `Bearer ${ACCESS_TOKEN}`) {
        return respondJson(route, 401, {
          code: "AUTH_SESSION_REVOKED",
          message: "Session is no longer valid",
        });
      }
      if (state.role !== "ADMIN") {
        return respondJson(route, 403, {
          code: "ADMIN_FORBIDDEN",
          message: "Forbidden",
        });
      }
      if (pathname === "/api/admin/capabilities" && method === "GET") {
        return respondJson(route, 200, {
          capabilities: STAFF_CAPABILITIES.filter((capability) =>
            state.capabilities.has(capability),
          ),
          recovery: false,
        });
      }

      const routeCapability =
        pathname === "/api/admin/overview" && method === "GET"
          ? "overview.read"
          : (pathname === "/api/admin/users" && method === "GET") ||
              (pathname.startsWith("/api/admin/users/") &&
                method === "GET" &&
                !pathname.endsWith("/actions"))
            ? "accounts.read"
            : pathname.match(/^\/api\/admin\/users\/[^/]+\/actions$/) &&
                method === "POST"
              ? "accounts.manage"
              : pathname === "/api/admin/audit" && method === "GET"
                ? "audit.read"
                : null;
      if (routeCapability && !state.capabilities.has(routeCapability)) {
        return respondJson(route, 403, {
          code: "ADMIN_CAPABILITY_REQUIRED",
          message: "Missing capability",
        });
      }

      if (pathname === "/api/admin/overview" && method === "GET") {
        if (state.overviewOutage) {
          return respondJson(route, 503, {
            code: "COMMON_0003",
            message: "Service unavailable",
          });
        }
        const active = accounts.filter(
          (account) => account.status === "ACTIVE",
        ).length;
        const sortedEvents = sortAuditEvents([...auditEvents]);
        return respondJson(route, 200, {
          asOf: AS_OF,
          total: accounts.length,
          active,
          suspended: accounts.length - active,
          registrations7d: 2,
          dailyRegistrations: DAILY_REGISTRATIONS.map((day) => ({ ...day })),
          recentEvents: state.overviewAuditOutage
            ? null
            : sortedEvents.slice(0, 5),
        });
      }

      if (pathname === "/api/admin/users" && method === "GET") {
        usersQueries.push(Object.fromEntries(url.searchParams.entries()));
        const query = (url.searchParams.get("q") ?? "").trim();
        const normalizedQuery = normalizeKey(query);
        const roleFilter = url.searchParams.get("role");
        const statusFilter = url.searchParams.get("status");
        const createdFrom = url.searchParams.get("createdFrom");
        const createdBefore = url.searchParams.get("createdBefore");
        let items = accounts.filter((account) => {
          if (
            query &&
            account.id !== query &&
            !normalizeKey(account.name).startsWith(normalizedQuery) &&
            !normalizeKey(account.email).startsWith(normalizedQuery)
          ) {
            return false;
          }
          if (roleFilter && account.role !== roleFilter) return false;
          if (statusFilter && account.status !== statusFilter) return false;
          if (createdFrom && account.createdAt < createdFrom) return false;
          if (createdBefore && account.createdAt >= createdBefore) return false;
          return true;
        });
        items = [...items].sort(
          (left, right) =>
            right.createdAt.localeCompare(left.createdAt) ||
            right.id.localeCompare(left.id),
        );
        const rawLimit = Number(url.searchParams.get("limit") ?? "25");
        const limit = Number.isFinite(rawLimit)
          ? Math.min(100, Math.max(1, Math.trunc(rawLimit)))
          : 25;
        return respondJson(route, 200, {
          items: items.slice(0, limit).map(toSummary),
          nextCursor: items.length > limit ? "cursor-synthetic-users" : null,
        });
      }

      const actionMatch = pathname.match(
        /^\/api\/admin\/users\/([^/]+)\/actions$/,
      );
      if (actionMatch && method === "POST") {
        const targetId = decodeURIComponent(actionMatch[1]);
        const body = request.postDataJSON() as Partial<ActionInput> | null;
        if (body && typeof body === "object") {
          actionRequests.push({ ...(body as ActionInput) });
        }
        const keys =
          body && typeof body === "object" ? Object.keys(body).sort() : [];
        if (
          keys.join(",") !== "action,expectedRevision,reasonCode" ||
          !body ||
          !ACTIONS.includes(body.action as Action) ||
          !REASONS.includes(body.reasonCode as Reason) ||
          typeof body.expectedRevision !== "number" ||
          !Number.isInteger(body.expectedRevision) ||
          body.expectedRevision < 0
        ) {
          return respondJson(route, 400, {
            code: "COMMON_0005",
            message: "Invalid request payload",
          });
        }
        const input = body as ActionInput;
        if (state.writesDisabled) {
          return respondJson(route, 403, {
            code: "ADMIN_WRITES_DISABLED",
            message: "Admin writes are disabled",
          });
        }
        const target = accounts.find((account) => account.id === targetId);
        if (!target) {
          return respondJson(route, 404, {
            code: "ADMIN_ACCOUNT_NOT_FOUND",
            message: "Account not found",
          });
        }
        if (target.id === ACCOUNT_IDS.actor) {
          return respondJson(route, 403, {
            code: "ADMIN_SELF_ACTION",
            message: "Self actions are not allowed",
          });
        }
        if (input.expectedRevision !== target.accessRevision) {
          return respondJson(route, 409, {
            code: "ADMIN_REVISION_CONFLICT",
            message: "Account revision changed",
          });
        }

        let nextRole = target.role;
        let nextStatus = target.status;
        switch (input.action) {
          case "SUSPEND":
            if (target.status !== "ACTIVE") {
              return respondJson(route, 409, {
                code: "ADMIN_INVALID_TRANSITION",
                message: "Account cannot be suspended",
              });
            }
            nextStatus = "SUSPENDED";
            break;
          case "RESTORE":
            if (target.status !== "SUSPENDED") {
              return respondJson(route, 409, {
                code: "ADMIN_INVALID_TRANSITION",
                message: "Account cannot be restored",
              });
            }
            nextStatus = "ACTIVE";
            break;
          case "REVOKE_SESSIONS":
            if (target.status !== "ACTIVE") {
              return respondJson(route, 409, {
                code: "ADMIN_INVALID_TRANSITION",
                message: "Sessions cannot be revoked",
              });
            }
            break;
          case "PROMOTE":
            if (target.status !== "ACTIVE" || target.role !== "USER") {
              return respondJson(route, 409, {
                code: "ADMIN_INVALID_TRANSITION",
                message: "Account cannot be promoted",
              });
            }
            nextRole = "ADMIN";
            break;
          case "DEMOTE":
            if (target.status !== "ACTIVE" || target.role !== "ADMIN") {
              return respondJson(route, 409, {
                code: "ADMIN_INVALID_TRANSITION",
                message: "Account cannot be demoted",
              });
            }
            nextRole = "USER";
            break;
        }

        if (actionGate) {
          const gate = actionGate;
          await gate;
        }

        const before: Snapshot = {
          role: target.role,
          status: target.status,
          accessRevision: target.accessRevision,
        };
        target.role = nextRole;
        target.status = nextStatus;
        target.accessRevision += 1;
        const after: Snapshot = {
          role: target.role,
          status: target.status,
          accessRevision: target.accessRevision,
        };
        actionSequence += 1;
        const event: AuditEvent = {
          id: `evt-synthetic-action-${actionSequence}`,
          occurredAt: new Date(
            Date.parse("2026-12-28T22:00:00.000Z") + actionSequence * 60_000,
          ).toISOString(),
          actorId: ACCOUNT_IDS.actor,
          targetId: target.id,
          requestId: `req-synthetic-action-${actionSequence}`,
          action: input.action,
          reasonCode: input.reasonCode,
          before,
          after,
        };
        auditEvents.push(event);
        return respondJson(route, 200, {
          account: toSummary(target),
          eventId: event.id,
        });
      }

      const detailMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (detailMatch && method === "GET") {
        const accountId = decodeURIComponent(detailMatch[1]);
        const account = accounts.find((item) => item.id === accountId);
        if (!account) {
          return respondJson(route, 404, {
            code: "ADMIN_ACCOUNT_NOT_FOUND",
            message: "Account not found",
          });
        }
        const recentEvents = sortAuditEvents(
          auditEvents.filter((event) => event.targetId === account.id),
        ).slice(0, 5);
        return respondJson(route, 200, {
          ...toSummary(account),
          counts: detailCounts(account.id),
          recentEvents,
        });
      }

      if (pathname === "/api/admin/audit" && method === "GET") {
        auditQueries.push(Object.fromEntries(url.searchParams.entries()));
        if (state.overviewAuditOutage) {
          return respondJson(route, 503, {
            code: "COMMON_0003",
            message: "Service unavailable",
          });
        }
        const actorId = url.searchParams.get("actorId");
        const targetId = url.searchParams.get("targetId");
        const action = url.searchParams.get("action");
        const from = url.searchParams.get("from");
        const before = url.searchParams.get("before");
        const items = sortAuditEvents([...auditEvents]).filter((event) => {
          if (actorId && event.actorId !== actorId) return false;
          if (targetId && event.targetId !== targetId) return false;
          if (action && event.action !== action) return false;
          if (from && event.occurredAt < from) return false;
          if (before && event.occurredAt >= before) return false;
          return true;
        });
        const rawLimit = Number(url.searchParams.get("limit") ?? "25");
        const limit = Number.isFinite(rawLimit)
          ? Math.min(100, Math.max(1, Math.trunc(rawLimit)))
          : 25;
        const pageResult: PageResponse<AuditEvent> = {
          items: items.slice(0, limit),
          nextCursor: items.length > limit ? "cursor-synthetic-audit" : null,
        };
        return respondJson(route, 200, pageResult);
      }

      return respondJson(route, 404, {
        code: "COMMON_0002",
        message: `Route ${method} ${pathname} not found`,
      });
    }

    if (pathname === "/api/tasks" && method === "GET") {
      return respondJson(route, 200, {
        data: [],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
      });
    }
    if (pathname === "/api/tasks/today-deadlines" && method === "GET") {
      return respondJson(route, 200, {
        data: [],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
      });
    }
    if (pathname === "/api/categories" && method === "GET") {
      return respondJson(route, 200, []);
    }
    if (pathname === "/api/projects" && method === "GET") {
      return respondJson(route, 200, []);
    }
    if (pathname === "/api/stats" && method === "GET") {
      return respondJson(route, 200, {
        totalTasks: 0,
        completedTasks: 0,
        inProgressTasks: 0,
        pendingTasks: 0,
        givenUpTasks: 0,
        dailyStats: [],
        categoryStats: [],
      });
    }
    if (pathname === "/api/notifications/unread-count" && method === "GET") {
      return respondJson(route, 200, { count: 2 });
    }
    if (pathname.startsWith("/api/notifications") && method === "GET") {
      return respondJson(route, 200, {
        data: [],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 0 },
      });
    }
    if (pathname.startsWith("/api/ai/") && method === "GET") {
      if (pathname.endsWith("/capabilities")) {
        return respondJson(route, 200, { taskProposals: false });
      }
      if (pathname.endsWith("/latest")) {
        return respondJson(route, 200, { data: null });
      }
      if (pathname.includes("/drafts")) {
        return respondJson(route, 200, {
          data: { items: [], next: null },
        });
      }
      return respondJson(route, 200, { data: [] });
    }

    return respondJson(route, 404, {
      code: "COMMON_0002",
      message: `Unhandled ${method} ${pathname}`,
    });
  });

  return {
    state,
    actionRequests,
    usersQueries,
    auditQueries,
    adminRequests,
    meCalls: () => meCallCount,
    delayNextAction: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      actionGate = promise;
      releaseActionGate = resolve;
      return () => {
        releaseActionGate?.();
        releaseActionGate = null;
        actionGate = null;
      };
    },
  };
}

async function captureDiagnostic(page: Page, testInfo: TestInfo, name: string) {
  const outputPath = join(testInfo.outputDir, `${name}.png`);
  mkdirSync(testInfo.outputDir, { recursive: true });
  await page.mouse.move(0, 0);
  await page.screenshot({
    path: outputPath,
    fullPage: true,
    animations: "disabled",
  });
}

async function expectNoHorizontalOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

async function navigateAdmin(
  page: Page,
  section: "overview" | "users" | "audit",
  language: Language,
) {
  const label = TEXT[language][section];
  const direct = page.getByRole("link", { name: label });
  if ((await direct.count()) === 0 || !(await direct.first().isVisible())) {
    await page.getByRole("button", { name: /^(Menu|Mục)$/i }).click();
  }
  const link = page.getByRole("link", { name: label }).first();
  await expect(link).toBeVisible();
  await link.click();
}

function findSearchInput(page: Page, language: Language) {
  return page.getByRole("searchbox", { name: TEXT[language].search });
}

async function openAccountFromList(page: Page, accountName: string) {
  const escaped = accountName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  await page
    .getByRole("link", { name: new RegExp(escaped, "i") })
    .first()
    .click();
}

function submitButtonFor(dialog: Locator, actionPattern: RegExp) {
  return dialog.getByRole("button", { name: actionPattern });
}

async function chooseReason(
  dialog: Locator,
  reasonCode: Reason,
  language: Language,
) {
  const select = dialog.getByLabel(TEXT[language].reason);
  await expect(select).toBeVisible();
  await select.selectOption({ label: REASON_LABELS[language][reasonCode] });
}

test.describe("Admin console deterministic routes — default-off build", () => {
  test.skip(
    CONSOLE_ENABLED,
    "Default-off tests run without VITE_ADMIN_CONSOLE_ENABLED=true",
  );

  test("hides admin navigation and routes and sends no admin queries for an admin", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });

    await page.goto("/v2/dashboard");
    await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Admin Console|Quản trị/i }),
    ).toHaveCount(0);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/v2/settings");
    await expect(page.getByTestId("v2-settings-page")).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Admin Console|Quản trị/i }),
    ).toHaveCount(0);
    await expect(
      page.getByTestId("v2-mobile-bottom-nav").locator("a"),
    ).toHaveCount(5);

    await page.goto("/admin");
    await expect(
      page.getByRole("heading", {
        name: /Overview|Tổng quan|Admin Console/i,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /Back to Orbit|Về Orbit/i }),
    ).toHaveCount(0);
    expect(fixture.adminRequests).toEqual([]);
    await captureDiagnostic(page, testInfo, "default-off-admin-route");
  });
});

test.describe("Admin console deterministic routes — enabled build", () => {
  test.skip(!CONSOLE_ENABLED, "Run with VITE_ADMIN_CONSOLE_ENABLED=true");

  test("desktop sidebar exposes one admin entry, verifies identity fresh and returns safely", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });
    await page.goto("/v2/dashboard");
    await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();

    const sidebar = page.locator(".v2-sidebar-desktop");
    await expect(sidebar).toBeVisible();
    const adminLink = sidebar.getByRole("link", { name: TEXT.en.adminEntry });
    await expect(adminLink).toHaveCount(1);
    const settingsLink = sidebar.getByTestId("v2-sidebar-profile-link");
    await expect(settingsLink).toBeVisible();
    const adminBox = await adminLink.boundingBox();
    const settingsBox = await settingsLink.boundingBox();
    expect(adminBox).not.toBeNull();
    expect(settingsBox).not.toBeNull();
    expect(adminBox!.y).toBeLessThan(settingsBox!.y);

    const meBeforeEntry = fixture.meCalls();
    await adminLink.focus();
    await expect(adminLink).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/admin\/?$/);
    await expect(
      page.getByRole("heading", { name: TEXT.en.overview }).first(),
    ).toBeVisible();
    await expect.poll(() => fixture.meCalls()).toBeGreaterThan(meBeforeEntry);

    await page.reload();
    await expect(
      page.getByRole("heading", { name: TEXT.en.overview }).first(),
    ).toBeVisible();
    const back = page.getByRole("link", { name: TEXT.en.back });
    await expect(back).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/\/v2\/dashboard$/);
    await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("token"))).toBe(
      ACCESS_TOKEN,
    );
    await captureDiagnostic(page, testInfo, "sidebar-entry-return");
  });

  const mobileEntryCases: {
    width: number;
    theme: Theme;
    language: Language;
  }[] = [
    { width: 320, theme: "light", language: "en" },
    { width: 390, theme: "dark", language: "vi" },
    { width: 768, theme: "light", language: "vi" },
    { width: 1023, theme: "dark", language: "en" },
  ];

  for (const entryCase of mobileEntryCases) {
    test(`below 1024px keeps five tabs and places the admin entry in Settings at ${entryCase.width}px (${entryCase.theme}, ${entryCase.language})`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({
        width: entryCase.width,
        height: 844,
      });
      await installAdminFixture(page, {
        role: "ADMIN",
        theme: entryCase.theme,
        language: entryCase.language,
      });
      const labels = TEXT[entryCase.language];

      await page.goto("/v2/settings");
      await expect(page.getByTestId("v2-settings-page")).toBeVisible();
      const bottomNav = page.getByTestId("v2-mobile-bottom-nav");
      await expect(bottomNav).toBeVisible();
      await expect(bottomNav.locator("a")).toHaveCount(5);
      await expect(
        bottomNav.getByRole("link", { name: labels.adminEntry }),
      ).toHaveCount(0);

      const adminEntry = page.getByTestId("settings-admin-console-link");
      await expect(adminEntry).toBeVisible();
      await adminEntry.click();
      await expect(page).toHaveURL(/\/admin\/?$/);
      await expect(
        page.getByRole("heading", { name: labels.overview }),
      ).toBeVisible();
      await expect(page.getByTestId("v2-mobile-bottom-nav")).toHaveCount(0);

      await page.getByRole("link", { name: labels.back }).click();
      await expect(page).toHaveURL(/\/v2\/settings$/);
      await expect(page.getByTestId("v2-settings-page")).toBeVisible();
      await expect(
        page.getByTestId("v2-mobile-bottom-nav").locator("a"),
      ).toHaveCount(5);
      await captureDiagnostic(
        page,
        testInfo,
        `mobile-entry-${entryCase.width}-${entryCase.theme}-${entryCase.language}`,
      );
    });
  }

  for (const width of WIDTHS) {
    for (const theme of THEMES) {
      for (const language of LANGUAGES) {
        test(`console layout, themes and language at ${width}px (${theme}, ${language})`, async ({
          page,
        }, testInfo) => {
          await page.setViewportSize({
            width,
            height: width < 768 ? 844 : 900,
          });
          await installAdminFixture(page, {
            role: "ADMIN",
            theme,
            language,
          });
          const labels = TEXT[language];

          await page.goto("/admin");
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await expect(page.locator("html")).toHaveAttribute("lang", language);
          const back = page.getByRole("link", { name: labels.back });
          await expect(back).toBeVisible();
          await expect(
            page.getByRole("heading", { name: labels.overview }),
          ).toBeVisible();
          await expect(page.getByTestId("v2-mobile-bottom-nav")).toHaveCount(0);
          const backBox = await back.boundingBox();
          expect(backBox).not.toBeNull();
          expect(backBox!.height).toBeGreaterThanOrEqual(44);
          await expectNoHorizontalOverflow(page);
          await captureDiagnostic(
            page,
            testInfo,
            `overview-${width}-${theme}-${language}`,
          );

          await navigateAdmin(page, "users", language);
          await expect(page).toHaveURL(/\/admin\/users$/);
          await expect(
            page.getByRole("heading", { name: labels.users }),
          ).toBeVisible();
          await expectNoHorizontalOverflow(page);

          await navigateAdmin(page, "audit", language);
          await expect(page).toHaveURL(/\/admin\/audit/);
          await expect(
            page.getByRole("heading", { name: labels.audit }),
          ).toBeVisible();
          await expectNoHorizontalOverflow(page);

          await navigateAdmin(page, "overview", language);
          await expect(page).toHaveURL(/\/admin\/?$/);
          await captureDiagnostic(
            page,
            testInfo,
            `console-${width}-${theme}-${language}`,
          );
        });
      }
    }
  }

  test("preserves user search and list context across account detail without leaking search into URL or storage", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });
    await page.goto("/admin/users");
    await expect(
      page.getByRole("heading", { name: TEXT.en.users }),
    ).toBeVisible();
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();

    const searchQuery = "blake.synthetic";
    const search = findSearchInput(page, "en");
    await expect(search).toBeVisible();
    await search.fill(searchQuery);
    await expect
      .poll(() => fixture.usersQueries.some((query) => query.q === searchQuery))
      .toBe(true);
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();
    await expect(page.getByText("Dylan Sample")).toHaveCount(0);
    expect(page.url()).not.toContain(searchQuery);
    const localStorageContents = await page.evaluate(() =>
      JSON.stringify({ ...localStorage }),
    );
    expect(localStorageContents).not.toContain(searchQuery);
    expect(localStorageContents).not.toContain("Blake Synthetic");

    await openAccountFromList(page, "Blake Synthetic");
    await expect(page).toHaveURL(
      new RegExp(`/admin/users/${ACCOUNT_IDS.blake}$`),
    );
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();
    await expect(page.getByText(TARGET_EMAILS.blake).first()).toBeVisible();
    expect(page.url()).not.toContain(searchQuery);

    await page.goBack();
    await expect(page).toHaveURL(/\/admin\/users$/);
    const restoredSearch = findSearchInput(page, "en");
    await expect(restoredSearch).toBeVisible();
    await expect(restoredSearch).toHaveValue(searchQuery);
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();
    await expect(page.getByText("Dylan Sample")).toHaveCount(0);
    expect(page.url()).not.toContain(searchQuery);
    await captureDiagnostic(page, testInfo, "users-search-preserved");
  });

  test("supports direct detail deep links and reload", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installAdminFixture(page, {
      role: "ADMIN",
      theme: "dark",
      language: "en",
    });
    const detailPath = `/admin/users/${ACCOUNT_IDS.blake}`;
    await page.goto(detailPath);
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();
    await expect(page.getByText(TARGET_EMAILS.blake).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: TEXT.en.demote }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();
    await expect(page.getByText(TARGET_EMAILS.blake).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: TEXT.en.demote }),
    ).toBeVisible();
    await captureDiagnostic(page, testInfo, "direct-detail-reload");
  });

  test("confirms all five access actions with exact payloads, keyboard dialog behavior and refreshed revisions", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });
    await page.goto(`/admin/users/${ACCOUNT_IDS.dylan}`);
    await expect(page.getByText("Dylan Sample").first()).toBeVisible();
    await expect(page.getByText(TARGET_EMAILS.dylan).first()).toBeVisible();

    const steps: {
      key: ActionKey;
      next: ActionKey;
      body: ActionInput;
    }[] = [
      {
        key: "revoke",
        next: "promote",
        body: {
          action: "REVOKE_SESSIONS",
          reasonCode: "SECURITY",
          expectedRevision: 1,
        },
      },
      {
        key: "promote",
        next: "demote",
        body: {
          action: "PROMOTE",
          reasonCode: "SUPPORT_REQUEST",
          expectedRevision: 2,
        },
      },
      {
        key: "demote",
        next: "promote",
        body: {
          action: "DEMOTE",
          reasonCode: "STAFF_CHANGE",
          expectedRevision: 3,
        },
      },
      {
        key: "suspend",
        next: "restore",
        body: {
          action: "SUSPEND",
          reasonCode: "POLICY",
          expectedRevision: 4,
        },
      },
      {
        key: "restore",
        next: "promote",
        body: {
          action: "RESTORE",
          reasonCode: "CORRECTION",
          expectedRevision: 5,
        },
      },
    ];

    const firstTrigger = page.getByRole("button", { name: TEXT.en.revoke });
    await expect(firstTrigger).toBeVisible();
    await firstTrigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(TARGET_EMAILS.dylan);
    const cancel = dialog.getByRole("button", { name: TEXT.en.cancel });
    await expect(cancel).toBeFocused();
    const initialSubmit = submitButtonFor(dialog, TEXT.en.revoke);
    await expect(initialSubmit).toBeDisabled();
    await page.keyboard.press("Shift+Tab");
    expect(
      await dialog.evaluate((element) =>
        element.contains(document.activeElement),
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(firstTrigger).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(dialog).toBeVisible();

    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      if (index > 0) {
        const trigger = page.getByRole("button", { name: TEXT.en[step.key] });
        await expect(trigger).toBeVisible();
        await trigger.click();
        await expect(dialog).toBeVisible();
      }
      await expect(dialog).toContainText(TARGET_EMAILS.dylan);
      const submit = submitButtonFor(dialog, TEXT.en[step.key]);
      await expect(submit).toBeDisabled();
      await chooseReason(dialog, step.body.reasonCode, "en");
      await expect(submit).toBeEnabled();
      const refresh = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          new URL(response.url()).pathname ===
            `/api/admin/users/${ACCOUNT_IDS.dylan}` &&
          response.status() === 200,
      );
      if (index === 0) {
        const release = fixture.delayNextAction();
        await submit.click();
        await expect(submit).toBeDisabled();
        await expect.poll(() => fixture.actionRequests.length).toBe(1);
        release();
        await expect(dialog).toBeHidden();
        await refresh;
      } else {
        await submit.click();
        await expect(dialog).toBeHidden();
        await refresh;
      }
      await page.waitForLoadState("networkidle");
      expect(fixture.actionRequests.length).toBe(index + 1);
      expect(fixture.actionRequests[index]).toEqual(step.body);
      await expect(
        page.getByRole("button", { name: TEXT.en[step.next] }),
      ).toBeVisible();
    }

    expect(fixture.actionRequests).toEqual(steps.map((step) => step.body));
    const drawer = page.getByRole("region", { name: "Account details" });
    await drawer.locator('a[href="/admin/users"]').click();
    await expect(page).toHaveURL(/\/admin\/users$/);
    await expect(drawer).toBeHidden();

    await navigateAdmin(page, "audit", "en");
    await expect(page).toHaveURL(/\/admin\/audit/);
    await expect(
      page.getByRole("heading", { name: TEXT.en.audit }).first(),
    ).toBeVisible();
    await expect(
      page.getByText(/req-synthetic-action-5/i).first(),
    ).toBeVisible();
    await captureDiagnostic(page, testInfo, "console-actions-audit");
  });

  test("shows forbidden with a return link and sends no admin queries for a USER", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "USER",
      theme: "light",
      language: "en",
    });
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: TEXT.en.forbidden }),
    ).toBeVisible();
    expect(fixture.adminRequests).toEqual([]);
    const returnLink = page.getByRole("link", {
      name: TEXT.en.returnLink,
    });
    await expect(returnLink).toBeVisible();
    await returnLink.click();
    await expect(page).toHaveURL(/\/v2\/dashboard$/);
    await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();
    expect(fixture.adminRequests).toEqual([]);
    await captureDiagnostic(page, testInfo, "user-forbidden-return");
  });

  test("clears open admin data on privilege loss during focus revalidation", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });
    await page.goto("/admin/users");
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();

    const meBeforeLoss = fixture.meCalls();
    fixture.state.role = "USER";
    await page.bringToFront();
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => fixture.meCalls()).toBeGreaterThan(meBeforeLoss);
    await expect(
      page.getByRole("heading", { name: TEXT.en.forbidden }),
    ).toBeVisible();
    await expect(page.getByText("Blake Synthetic")).toHaveCount(0);
    await expect(page.getByText(TARGET_EMAILS.blake)).toHaveCount(0);

    const returnLink = page.getByRole("link", {
      name: TEXT.en.returnLink,
    });
    await expect(returnLink).toBeVisible();
    await returnLink.click();
    await expect(page).toHaveURL(/\/v2\/dashboard$/);
    await expect(page.getByTestId("v2-dashboard-page")).toBeVisible();
    await captureDiagnostic(page, testInfo, "privilege-loss");
  });

  test("shows overview failure on outage and recovers on retry without zero placeholders", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });
    fixture.state.overviewOutage = true;
    await page.goto("/admin");
    const retry = page.getByRole("button", { name: TEXT.en.retry }).first();
    await expect(retry).toBeVisible();
    await captureDiagnostic(page, testInfo, "overview-outage");

    fixture.state.overviewOutage = false;
    await retry.click();
    await expect
      .poll(
        () =>
          fixture.adminRequests.filter(
            (request) => request.pathname === "/api/admin/overview",
          ).length,
      )
      .toBeGreaterThanOrEqual(2);
    await expect(page.getByRole("button", { name: TEXT.en.retry })).toHaveCount(
      0,
    );
    await expect(
      page.getByText("req-synthetic-seed-3", { exact: true }),
    ).toBeVisible();
    await captureDiagnostic(page, testInfo, "overview-recovered");
  });

  test("keeps overview totals and retries a partial audit failure independently via /audit?limit=5", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });
    fixture.state.overviewAuditOutage = true;
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: TEXT.en.overview }).first(),
    ).toBeVisible();
    const retry = page.getByRole("button", { name: TEXT.en.retry });
    await expect(retry).toBeVisible();
    await expect(
      page.getByText("req-synthetic-seed-3", { exact: true }),
    ).toHaveCount(0);

    fixture.state.overviewAuditOutage = false;
    await retry.click();
    await expect
      .poll(() => fixture.auditQueries.some((query) => query.limit === "5"))
      .toBe(true);
    await expect(page.getByRole("button", { name: TEXT.en.retry })).toHaveCount(
      0,
    );
    await expect(
      page.getByText("req-synthetic-seed-3", { exact: true }),
    ).toBeVisible();
  });

  test("active ADMIN without a section capability sees localized no-access without section queries", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      capabilities: [],
    });
    await page.goto("/admin");
    await expect(
      page
        .getByText(
          /You don't have access to this section|Bạn không có quyền truy cập mục này/i,
        )
        .first(),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Back to Orbit|Về Orbit/i }).first(),
    ).toBeVisible();
    expect(
      fixture.adminRequests.filter(
        (request) => request.pathname !== "/api/admin/capabilities",
      ),
    ).toEqual([]);
  });

  test("revoking console capabilities returns 403 per route and clears open admin data on focus", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, { role: "ADMIN" });
    await page.goto("/admin/users");
    await expect(page.getByText("Blake Synthetic").first()).toBeVisible();

    const matrix = [
      {
        method: "GET",
        pathname: "/api/admin/overview",
        capability: "overview.read",
      },
      {
        method: "GET",
        pathname: "/api/admin/users",
        capability: "accounts.read",
      },
      {
        method: "GET",
        pathname: `/api/admin/users/${ACCOUNT_IDS.blake}`,
        capability: "accounts.read",
      },
      { method: "GET", pathname: "/api/admin/audit", capability: "audit.read" },
      {
        method: "POST",
        pathname: `/api/admin/users/${ACCOUNT_IDS.dylan}/actions`,
        capability: "accounts.manage",
      },
    ];
    for (const entry of matrix) {
      const status = await page.evaluate(
        async ({ method, pathname, token }) => {
          const response = await fetch(pathname, {
            method,
            headers: {
              Authorization: `Bearer ${token}`,
              "content-type": "application/json",
            },
            body:
              method === "POST"
                ? JSON.stringify({
                    action: "SUSPEND",
                    expectedRevision: 1,
                    reasonCode: "POLICY",
                  })
                : undefined,
          });
          return response.status;
        },
        { ...entry, token: ACCESS_TOKEN },
      );
      expect(status).not.toBe(403);
      fixture.state.capabilities.delete(entry.capability);
      const denied = await page.evaluate(
        async ({ method, pathname, token }) => {
          const response = await fetch(pathname, {
            method,
            headers: {
              Authorization: `Bearer ${token}`,
              "content-type": "application/json",
            },
            body:
              method === "POST"
                ? JSON.stringify({
                    action: "SUSPEND",
                    expectedRevision: 1,
                    reasonCode: "POLICY",
                  })
                : undefined,
          });
          return response.status;
        },
        { ...entry, token: ACCESS_TOKEN },
      );
      expect(denied, `${entry.method} ${entry.pathname}`).toBe(403);
      fixture.state.capabilities.add(entry.capability);
    }

    fixture.state.capabilities.delete("accounts.read");
    await page.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect(
      page
        .getByText(
          /You don't have access to this section|Bạn không có quyền truy cập mục này/i,
        )
        .first(),
    ).toBeVisible();
    await expect(page.getByText("Blake Synthetic")).toHaveCount(0);
  });

  test("shows unavailable account counts instead of zero and retries the count", async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const fixture = await installAdminFixture(page, {
      role: "ADMIN",
      theme: "light",
      language: "en",
    });
    await page.goto(`/admin/users/${ACCOUNT_IDS.dylan}`);
    await expect(page.getByText("Dylan Sample").first()).toBeVisible();
    await expect(page.getByText("Unavailable", { exact: true })).toBeVisible();
    await captureDiagnostic(page, testInfo, "account-count-unavailable");

    fixture.state.detailCountsAvailable = true;
    const retry = page.getByRole("button", { name: TEXT.en.retry });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(page.getByText("Unavailable", { exact: true })).toHaveCount(0);
    await expect(page.getByText("5", { exact: true })).toBeVisible();
    await captureDiagnostic(page, testInfo, "account-count-recovered");
  });
});
