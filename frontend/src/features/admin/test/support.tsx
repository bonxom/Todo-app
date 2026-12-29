import { useEffect } from "react";
import { act, render, type RenderResult } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  type Location,
} from "react-router-dom";
import { vi, type Mock } from "vitest";
import { AuthCacheBoundary } from "@/app/AuthCacheBoundary";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminService } from "@/shared/services/adminService";
import { AccountDetail } from "../AccountDetail";
import { AuditPage } from "../AuditPage";
import { OverviewPage } from "../OverviewPage";
import { UsersPage } from "../UsersPage";
import { adminKeys } from "../api/adminKeys";

export type Role = "USER" | "ADMIN";
export type Status = "ACTIVE" | "SUSPENDED";
export type Action =
  "SUSPEND" | "RESTORE" | "REVOKE_SESSIONS" | "PROMOTE" | "DEMOTE";
export type Reason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";

export type AdminAccount = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: Status;
  createdAt: string;
  accessRevision: number;
};

export type AdminSnapshot = Pick<
  AdminAccount,
  "role" | "status" | "accessRevision"
>;

export type AdminAuditEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  requestId: string;
  action: Action;
  reasonCode: Reason;
  before: AdminSnapshot;
  after: AdminSnapshot;
};

export type AdminPage<T> = {
  items: T[];
  nextCursor: string | null;
};

export type AdminDetail = AdminAccount & {
  counts: Record<"tasks" | "projects" | "categories", number | null>;
  recentEvents: AdminAuditEvent[];
};

export type AdminOverview = {
  asOf: string;
  total: number;
  active: number;
  suspended: number;
  registrations7d: number;
  dailyRegistrations: { date: string; count: number }[];
  recentEvents: AdminAuditEvent[] | null;
};

export const ADMIN_ACTIONS: Action[] = [
  "SUSPEND",
  "RESTORE",
  "REVOKE_SESSIONS",
  "PROMOTE",
  "DEMOTE",
];

export const ADMIN_REASONS: Reason[] = [
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
];

export function makeAccount(
  overrides: Partial<AdminAccount> = {},
): AdminAccount {
  return {
    id: "user-1",
    name: "Target User",
    email: "target@orbit.test",
    role: "USER",
    status: "ACTIVE",
    createdAt: "2026-12-01T10:00:00.000Z",
    accessRevision: 4,
    ...overrides,
  };
}

export function makeEvent(
  overrides: Partial<AdminAuditEvent> = {},
): AdminAuditEvent {
  return {
    id: "event-1",
    occurredAt: "2026-12-28T23:00:00.000Z",
    actorId: "admin-1",
    targetId: "user-1",
    requestId: "REQ-1001",
    action: "SUSPEND",
    reasonCode: "SUPPORT_REQUEST",
    before: { role: "USER", status: "ACTIVE", accessRevision: 3 },
    after: { role: "USER", status: "SUSPENDED", accessRevision: 4 },
    ...overrides,
  };
}

export function makePage<T>(
  items: T[],
  nextCursor: string | null = null,
): AdminPage<T> {
  return { items, nextCursor };
}

export function makeDetail(overrides: Partial<AdminDetail> = {}): AdminDetail {
  return {
    ...makeAccount(),
    counts: { tasks: 3, projects: 2, categories: 1 },
    recentEvents: [],
    ...overrides,
  };
}

export function makeOverview(
  overrides: Partial<AdminOverview> = {},
): AdminOverview {
  return {
    asOf: "2026-12-28T23:59:59.999Z",
    total: 10,
    active: 8,
    suspended: 2,
    registrations7d: 4,
    dailyRegistrations: [
      { date: "2026-12-22", count: 0 },
      { date: "2026-12-23", count: 1 },
      { date: "2026-12-24", count: 0 },
      { date: "2026-12-25", count: 2 },
      { date: "2026-12-26", count: 0 },
      { date: "2026-12-27", count: 1 },
      { date: "2026-12-28", count: 0 },
    ],
    recentEvents: [
      makeEvent({ id: "event-1", requestId: "REQ-1001" }),
      makeEvent({
        id: "event-2",
        requestId: "REQ-1002",
        occurredAt: "2026-12-28T22:00:00.000Z",
      }),
    ],
    ...overrides,
  };
}

type AdminServiceMethod = "overview" | "users" | "detail" | "audit" | "act";
type AdminServiceFunction = (...args: unknown[]) => unknown;

export async function loadAdminKeys(): Promise<typeof adminKeys> {
  return adminKeys;
}

export async function mockAdminMethod<K extends AdminServiceMethod>(
  method: K,
  implementation?: AdminServiceFunction,
) {
  const service = adminService as unknown as Record<
    AdminServiceMethod,
    AdminServiceFunction
  >;
  const spy = vi.spyOn(service, method) as Mock<AdminServiceFunction>;
  if (implementation) spy.mockImplementation(implementation);
  return spy;
}

export function resetAdminTestEnvironment() {
  localStorage.clear();
  sessionStorage.clear();
  useAuthStore.setState({
    token: null,
    refreshToken: null,
    user: null,
    isAuthReady: true,
    sessionRevision: 0,
  });
}

export function setAdminSession(id = "admin-1", revision = 1) {
  useAuthStore.setState({
    token: "admin-access-token",
    refreshToken: "admin-refresh-token",
    user: {
      _id: id,
      id,
      email: "operator@orbit.test",
      name: "Admin Operator",
      role: "ADMIN",
    },
    isAuthReady: true,
    sessionRevision: revision,
  });
}

export function setSessionRole(role: Role) {
  const user = useAuthStore.getState().user;
  if (user) useAuthStore.setState({ user: { ...user, role } });
}

export async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
}

export function createDeferred<T>(): Deferred<T> {
  return (
    Promise as unknown as { withResolvers: <U>() => Deferred<U> }
  ).withResolvers<T>();
}

export interface AdminRenderResult extends RenderResult {
  queryClient: QueryClient;
  getLocation: () => Location | null;
}

export async function renderAdminRoute(
  initialEntries: string | string[] = "/admin",
  options: { queryClient?: QueryClient } = {},
): Promise<AdminRenderResult> {
  const queryClient =
    options.queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: { retry: false },
        mutations: { retry: false },
      },
    });
  const locationRef: { current: Location | null } = { current: null };
  function LocationObserver() {
    const location = useLocation();
    useEffect(() => {
      locationRef.current = location;
    }, [location]);
    return null;
  }
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter
        initialEntries={
          Array.isArray(initialEntries) ? initialEntries : [initialEntries]
        }
      >
        <AuthCacheBoundary fallback={<div>session changed</div>}>
          <LocationObserver />
          <Routes>
            <Route path="/admin" element={<OverviewPage />} />
            <Route path="/admin/users" element={<UsersPage />}>
              <Route path=":id" element={<AccountDetail />} />
            </Route>
            <Route path="/admin/audit" element={<AuditPage />} />
          </Routes>
        </AuthCacheBoundary>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return Object.assign(view, {
    queryClient,
    getLocation: () => locationRef.current,
  });
}

export function linkHrefs(): string[] {
  return Array.from(document.querySelectorAll("a")).map(
    (anchor) => anchor.getAttribute("href") ?? "",
  );
}

export function linkParams(href: string): URLSearchParams {
  return new URL(href, "http://orbit.test").searchParams;
}
