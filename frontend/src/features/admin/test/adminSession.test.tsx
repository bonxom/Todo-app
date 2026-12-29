import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import axios from "axios";
import MockAdapter from "axios-mock-adapter";
import axiosInstance from "@/shared/services/httpClient";
import { useAuthStore } from "@/stores/useAuthStore";
import { AuthCacheBoundary } from "@/app/AuthCacheBoundary";
type Overview = {
  asOf: string;
  total: number;
  active: number;
  suspended: number;
  registrations7d: number;
  dailyRegistrations: { date: string; count: number }[];
  recentEvents: unknown[] | null;
};

const makeOverview = (total: number, marker = ""): Overview => ({
  asOf: "2026-12-28T23:59:59.999Z",
  total,
  active: total,
  suspended: 0,
  registrations7d: 0,
  dailyRegistrations: [],
  recentEvents: marker ? [{ marker }] : [],
});

type AdminKeys = { actor(id: string, revision: number): readonly unknown[] };
type AdminActor = { id: string; revision: number };
type AdminQueries = {
  useAdminActor: () => AdminActor;
  useOverview: () => { data?: Overview; status: string; error?: unknown };
};
type AdminService = {
  overview(signal: AbortSignal): Promise<Overview>;
  users(
    filters: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<unknown>;
  detail(id: string, signal: AbortSignal): Promise<unknown>;
  audit(
    filters: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<unknown>;
  act(
    id: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<unknown>;
};

const adminKeysModules = import.meta.glob<{ adminKeys?: AdminKeys }>(
  "../api/adminKeys.ts",
  { eager: true },
);
const adminQueriesModules = import.meta.glob<Partial<AdminQueries>>(
  "../api/adminQueries.ts",
  { eager: true },
);
const adminServiceModules = import.meta.glob<{ adminService?: AdminService }>(
  "../../../shared/services/adminService.ts",
  { eager: true },
);
const adminServiceLoaders = import.meta.glob<{ adminService?: AdminService }>(
  "../../../shared/services/adminService.ts",
);

function moduleFor<T>(
  modules: Record<string, T>,
  filename: string,
): T | undefined {
  const key = Object.keys(modules).find(
    (candidate) => candidate === filename || candidate.endsWith(`/${filename}`),
  );
  return key ? modules[key] : undefined;
}

function requireAdminKeys(): AdminKeys {
  const value = moduleFor(adminKeysModules, "adminKeys.ts")?.adminKeys;
  expect(
    value,
    "adminKeys must be exported from admin/api/adminKeys.ts",
  ).toBeDefined();
  return value as AdminKeys;
}

function requireAdminQueries(): AdminQueries {
  const mod = moduleFor(adminQueriesModules, "adminQueries.ts");
  expect(mod, "admin/api/adminQueries.ts must exist").toBeDefined();
  expect(mod?.useAdminActor, "useAdminActor must be exported").toBeTypeOf(
    "function",
  );
  expect(mod?.useOverview, "useOverview must be exported").toBeTypeOf(
    "function",
  );
  return mod as AdminQueries;
}

function requireAdminService(): AdminService {
  const value = moduleFor(adminServiceModules, "adminService.ts")?.adminService;
  expect(
    value,
    "adminService must be exported from shared/services/adminService.ts",
  ).toBeDefined();
  return value as AdminService;
}

function signIn(
  id: string,
  role: "ADMIN" | "USER" = "ADMIN",
  token = `token-${id}`,
): void {
  useAuthStore.getState().setSession({
    accessToken: token,
    refreshToken: `refresh-${id}`,
    user: {
      _id: id,
      id,
      name: `${id} Orbit`,
      email: `${id}@orbit.test`,
      role,
    },
  });
}

describe("admin session isolation and transport", () => {
  let mock: MockAdapter;
  let rootMock: MockAdapter;

  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, "", "/admin");
    useAuthStore.getState().clearSession();
    mock = new MockAdapter(axiosInstance);
    rootMock = new MockAdapter(axios);
  });

  afterEach(() => {
    mock.restore();
    rootMock.restore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("scopes admin keys by actor id and session revision", () => {
    const adminKeys = requireAdminKeys();
    expect(adminKeys.actor("a", 1)).toEqual(["admin", "a", 1]);
    expect(adminKeys.actor("a", 1)).not.toEqual(adminKeys.actor("a", 2));
    expect(adminKeys.actor("a", 2)).not.toEqual(adminKeys.actor("b", 2));
  });

  it("passes abort signals and keeps private searches out of the URL", async () => {
    const adminService = requireAdminService();
    signIn("a1");
    const controller = new AbortController();
    const signal = controller.signal;
    const overview = makeOverview(1);
    mock.onGet("/api/admin/overview").reply(200, overview);
    mock.onGet("/api/admin/users").reply(200, { items: [], nextCursor: null });

    await expect(adminService.overview(signal)).resolves.toEqual(overview);
    const overviewRequest = mock.history.get.at(-1);
    expect(overviewRequest?.headers?.Authorization).toBe("Bearer token-a1");
    expect(overviewRequest?.signal).toBe(signal);

    const privateSearch = "private-search-sentinel-42";
    await adminService.users({ q: privateSearch }, signal);
    const usersRequest = mock.history.get.at(-1);
    expect(usersRequest?.url).toBe("/api/admin/users");
    expect(usersRequest?.params).toMatchObject({ q: privateSearch });
    expect(window.location.href).not.toContain(privateSearch);
  });

  it("keeps admin entries across normal token rotation", async () => {
    const adminKeys = requireAdminKeys();
    signIn("a1");
    const revision = useAuthStore.getState().sessionRevision;
    const actorKey = adminKeys.actor("a1", revision);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData([...actorKey, "overview"], { keep: "rotation" });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthCacheBoundary>
          <div />
        </AuthCacheBoundary>
      </QueryClientProvider>,
    );

    await act(async () => {
      useAuthStore.getState().updateTokens({
        accessToken: "rotated-token",
        refreshToken: "rotated-refresh",
      });
    });

    expect(useAuthStore.getState().sessionRevision).toBe(revision);
    expect(queryClient.getQueryData([...actorKey, "overview"])).toEqual({
      keep: "rotation",
    });
  });

  it("drops the old actor cache for a same-id new session", async () => {
    const adminKeys = requireAdminKeys();
    signIn("a1");
    const oldRevision = useAuthStore.getState().sessionRevision;
    const oldKey = adminKeys.actor("a1", oldRevision);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData([...oldKey, "overview"], { stale: true });

    render(
      <QueryClientProvider client={queryClient}>
        <AuthCacheBoundary>
          <div />
        </AuthCacheBoundary>
      </QueryClientProvider>,
    );

    await act(async () => {
      signIn("a1", "ADMIN", "brand-new-token");
    });

    expect(useAuthStore.getState().sessionRevision).not.toBe(oldRevision);
    const newKey = adminKeys.actor(
      "a1",
      useAuthStore.getState().sessionRevision,
    );
    expect(newKey).not.toEqual(oldKey);
    expect(queryClient.getQueriesData({ queryKey: oldKey })).toHaveLength(0);
  });

  it("removes admin queries on role loss without clearing personal data", async () => {
    const adminKeys = requireAdminKeys();
    signIn("a1", "ADMIN");
    const revision = useAuthStore.getState().sessionRevision;
    const actorKey = adminKeys.actor("a1", revision);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    queryClient.setQueryData([...actorKey, "overview"], { count: 9 });
    queryClient.setQueryData(["tasks", "list", {}], [{ _id: "personal-task" }]);

    render(
      <QueryClientProvider client={queryClient}>
        <AuthCacheBoundary>
          <div />
        </AuthCacheBoundary>
      </QueryClientProvider>,
    );

    await act(async () => {
      useAuthStore.getState().syncUser({
        _id: "a1",
        id: "a1",
        name: "a1 Orbit",
        email: "a1@orbit.test",
        role: "USER",
      });
    });

    expect(useAuthStore.getState().sessionRevision).toBe(revision);
    await waitFor(() => {
      expect(queryClient.getQueriesData({ queryKey: ["admin"] })).toHaveLength(
        0,
      );
    });
    expect(queryClient.getQueryData(["tasks", "list", {}])).toEqual([
      { _id: "personal-task" },
    ]);
  });

  it("treats AUTH_SESSION_REVOKED as terminal without refreshing", async () => {
    const adminService = requireAdminService();
    signIn("a1");
    mock.onGet("/api/admin/overview").reply(401, {
      code: "AUTH_SESSION_REVOKED",
      message: "Session revoked",
    });
    rootMock.onPost(/\/api\/auth\/refresh/).reply(200, {
      accessToken: "should-not-refresh",
      refreshToken: "should-not-refresh",
    });

    let cleared = 0;
    const unsubscribe = useAuthStore.subscribe((state, previous) => {
      if (previous.token && !state.token) cleared += 1;
    });

    try {
      await expect(
        adminService.overview(new AbortController().signal),
      ).rejects.toMatchObject({
        status: 401,
        serverCode: "AUTH_SESSION_REVOKED",
      });
    } finally {
      unsubscribe();
    }

    expect(rootMock.history.post).toHaveLength(0);
    expect(cleared).toBe(1);
    expect(useAuthStore.getState().token).toBeNull();
    expect(localStorage.getItem("refreshToken")).toBeNull();
  });

  it("refreshes and retries once for refreshable access expiry", async () => {
    const adminService = requireAdminService();
    signIn("a1");
    const overview = makeOverview(3);
    mock.onGet("/api/admin/overview").replyOnce(401, {
      code: "AUTH_0003",
      message: "Access token expired",
    });
    rootMock.onPost(/\/api\/auth\/refresh/).reply(200, {
      accessToken: "refreshed-token",
      refreshToken: "refreshed-refresh",
    });
    mock.onGet("/api/admin/overview").reply(200, overview);

    await expect(
      adminService.overview(new AbortController().signal),
    ).resolves.toEqual(overview);

    expect(rootMock.history.post).toHaveLength(1);
    expect(useAuthStore.getState().token).toBe("refreshed-token");
    expect(mock.history.get.at(-1)?.headers?.Authorization).toBe(
      "Bearer refreshed-token",
    );
  });

  it("derives the admin actor from the live account id and session revision", () => {
    const { useAdminActor } = requireAdminQueries();
    useAuthStore.getState().setSession({
      accessToken: "token-a1",
      user: {
        _id: "a1",
        id: "do-not-trust-this-id",
        name: "a1 Orbit",
        email: "a1@orbit.test",
        role: "ADMIN",
      },
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useAdminActor(), { wrapper });
    expect(result.current.id).toBe("a1");
    expect(result.current.revision).toBe(
      useAuthStore.getState().sessionRevision,
    );

    const firstRevision = result.current.revision;
    act(() => {
      signIn("a1", "ADMIN", "same-id-new-token");
    });
    expect(result.current.id).toBe("a1");
    expect(result.current.revision).toBeGreaterThan(firstRevision);

    const rotatedRevision = result.current.revision;
    act(() => {
      useAuthStore.getState().updateTokens({ accessToken: "rotated" });
    });
    expect(result.current.revision).toBe(rotatedRevision);
  });

  it("aborts in-flight admin queries and ignores late results on role loss", async () => {
    const { useOverview } = requireAdminQueries();
    const adminKeys = requireAdminKeys();
    signIn("a1", "ADMIN");
    const revision = useAuthStore.getState().sessionRevision;
    const oldKey = adminKeys.actor("a1", revision);
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    let requestSignal: AbortSignal | undefined;
    const late = (() => {
      let resolve!: (value: [number, unknown]) => void;
      const promise = new Promise<[number, unknown]>((next) => {
        resolve = next;
      });
      return { promise, resolve };
    })();
    mock.onGet(/\/api\/admin\/overview/).reply((config) => {
      requestSignal = config.signal as AbortSignal | undefined;
      return late.promise;
    });

    const AdminOnlyOverview = () => {
      useOverview();
      return <div data-testid="admin-overview">loading</div>;
    };
    const RoleGate = () => {
      const role = useAuthStore((state) => state.user?.role);
      return role === "ADMIN" ? (
        <AdminOnlyOverview />
      ) : (
        <div data-testid="role-lost">lost</div>
      );
    };

    render(
      <QueryClientProvider client={queryClient}>
        <AuthCacheBoundary>
          <RoleGate />
        </AuthCacheBoundary>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(requestSignal).toBeDefined());

    await act(async () => {
      useAuthStore.getState().syncUser({
        _id: "a1",
        id: "a1",
        name: "a1 Orbit",
        email: "a1@orbit.test",
        role: "USER",
      });
    });

    await waitFor(() => expect(requestSignal?.aborted).toBe(true));
    expect(screen.getByTestId("role-lost")).toBeInTheDocument();
    expect(queryClient.getQueriesData({ queryKey: oldKey })).toHaveLength(0);

    await act(async () => {
      late.resolve([200, makeOverview(7, "private-sentinel-role-loss")]);
      await Promise.resolve();
    });

    const cached = JSON.stringify(
      queryClient
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data),
    );
    expect(cached).not.toContain("private-sentinel-role-loss");
    expect(queryClient.getQueriesData({ queryKey: ["admin"] })).toHaveLength(0);
  });

  it.each([
    ["late success", 200, makeOverview(99, "private-sentinel-late-success")],
    [
      "late error",
      500,
      { code: "COMMON_500", message: "private-sentinel-late-error" },
    ],
  ] as const)(
    "aborts the previous actor request and isolates %s after an account switch",
    async (_label, lateStatus, lateBody) => {
      const { useOverview } = requireAdminQueries();
      const adminKeys = requireAdminKeys();
      signIn("a1", "ADMIN");
      const oldRevision = useAuthStore.getState().sessionRevision;
      const oldKey = adminKeys.actor("a1", oldRevision);
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      let firstSignal: AbortSignal | undefined;
      let calls = 0;
      const late = (() => {
        let resolve!: (value: [number, unknown]) => void;
        const promise = new Promise<[number, unknown]>((next) => {
          resolve = next;
        });
        return { promise, resolve };
      })();
      const freshOverview = makeOverview(2);
      mock.onGet(/\/api\/admin\/overview/).reply((config) => {
        calls += 1;
        if (calls === 1) {
          firstSignal = config.signal as AbortSignal | undefined;
          return late.promise;
        }
        return [200, freshOverview];
      });

      const OverviewProbe = () => {
        const query = useOverview();
        return (
          <div data-testid="overview-total">
            {query.data ? String(query.data.total) : query.status}
          </div>
        );
      };

      render(
        <QueryClientProvider client={queryClient}>
          <AuthCacheBoundary>
            <OverviewProbe />
          </AuthCacheBoundary>
        </QueryClientProvider>,
      );

      await waitFor(() => expect(firstSignal).toBeDefined());

      act(() => {
        signIn("b2", "ADMIN", "token-b2");
      });

      await waitFor(() => expect(firstSignal?.aborted).toBe(true));
      await waitFor(() => expect(calls).toBeGreaterThanOrEqual(2));
      await screen.findByText("2");

      await act(async () => {
        late.resolve([lateStatus, lateBody]);
        await Promise.resolve();
      });

      const newRevision = useAuthStore.getState().sessionRevision;
      const newKey = adminKeys.actor("b2", newRevision);
      expect(queryClient.getQueriesData({ queryKey: oldKey })).toHaveLength(0);
      expect(
        queryClient.getQueriesData({ queryKey: newKey }).length,
      ).toBeGreaterThan(0);
      expect(useAuthStore.getState().token).toBe("token-b2");
      expect(screen.getByTestId("overview-total")).toHaveTextContent("2");

      const cached = JSON.stringify(
        queryClient
          .getQueryCache()
          .getAll()
          .map((query) => query.state.data),
      );
      expect(cached).not.toContain("private-sentinel");
    },
  );

  it("does not log or persist admin sentinels even when API debug is enabled", async () => {
    // Module boundaries: reset modules and dynamic import to observe debug gating on admin paths.
    vi.resetModules();
    vi.stubEnv("VITE_API_DEBUG", "true");

    const freshAxios = (await import("axios")).default;
    const freshInstance = (await import("@/shared/services/httpClient"))
      .default;
    const { useAuthStore: freshStore } = await import("@/stores/useAuthStore");
    const freshMock = new MockAdapter(freshInstance);
    const freshRootMock = new MockAdapter(freshAxios);
    const serviceLoaderKey = Object.keys(adminServiceLoaders).find((key) =>
      key.endsWith("/adminService.ts"),
    );
    expect(
      serviceLoaderKey,
      "adminService loader must resolve shared/services/adminService.ts",
    ).toBeDefined();

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      const { adminService: freshService } =
        await adminServiceLoaders[serviceLoaderKey!]();
      expect(freshService).toBeDefined();
      freshStore.getState().setSession({
        accessToken: "token-a1",
        refreshToken: "refresh-a1",
        user: {
          _id: "a1",
          id: "a1",
          name: "a1 Orbit",
          email: "a1@orbit.test",
          role: "ADMIN",
        },
      });
      const sentinel = "private-sentinel-debug-77";
      freshMock.onGet("/api/admin/users").reply(200, {
        items: [
          {
            id: "u1",
            name: "User One",
            email: `${sentinel}@orbit.test`,
            role: "USER",
            status: "ACTIVE",
            createdAt: "2026-12-01T00:00:00.000Z",
            accessRevision: 0,
          },
        ],
        nextCursor: null,
      });

      const result = await freshService!.users(
        { q: sentinel },
        new AbortController().signal,
      );
      expect(JSON.stringify(result)).toContain(sentinel);

      const debugOutput = JSON.stringify([
        ...logSpy.mock.calls,
        ...errorSpy.mock.calls,
      ]);
      expect(debugOutput).not.toContain(sentinel);

      const stored = Object.keys(localStorage)
        .map((key) => localStorage.getItem(key) ?? "")
        .join("\n");
      expect(stored).not.toContain(sentinel);
    } finally {
      freshMock.restore();
      freshRootMock.restore();
      logSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});
