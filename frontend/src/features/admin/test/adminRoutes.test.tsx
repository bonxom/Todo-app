import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryRouter,
  RouterProvider,
  type RouteObject,
} from "react-router-dom";
import MockAdapter from "axios-mock-adapter";
import axios from "axios";
import i18n from "@/shared/i18n";
import type { AppEnv } from "@/config/env";
import { useAuthStore } from "@/stores/useAuthStore";
import axiosInstance from "@/shared/services/httpClient";
import SettingsWorkspace from "@/features/settings/SettingsWorkspace";
import V2Layout from "@/features/v2/layouts/V2Layout";
import { routes } from "@/app/router";
import {
  ALL_STAFF_CAPABILITIES,
  mockCapabilities,
  type StaffCapability,
} from "@/test/adminCapabilities";
import {
  AdminLayout,
  OverviewPage,
  UsersPage,
  AccountDetail,
  AuditPage,
  AccessDialog,
  adminRoutes,
  safePersonalPath,
} from "../index";

const envState = vi.hoisted(() => ({
  adminConsoleEnabled: true,
}));

vi.mock("@/config/env", async (importOriginal) => {
  const actual = await importOriginal<{ env: AppEnv }>();
  return {
    ...actual,
    env: {
      ...actual.env,
      get adminConsoleEnabled() {
        return envState.adminConsoleEnabled;
      },
    },
  };
});

const adminUser = {
  _id: "admin-1",
  id: "admin-1",
  name: "Admin One",
  email: "admin@orbit.test",
  role: "ADMIN" as const,
};

const regularUser = {
  _id: "user-1",
  id: "user-1",
  name: "User One",
  email: "user@orbit.test",
  role: "USER" as const,
};

const adminApiPattern = /\/api\/admin(?:\/|\?|$)/;

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function renderRouter(
  entries: string[],
  queryClient: QueryClient,
  routeObjects: RouteObject[],
) {
  const router = createMemoryRouter(routeObjects, { initialEntries: entries });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, queryClient, ...view };
}

function mockMe(instanceMock: MockAdapter, role: "ADMIN" | "USER") {
  instanceMock
    .onGet("/api/auth/me")
    .reply(() => [200, role === "ADMIN" ? adminUser : regularUser]);
}

function mockAdminReads(instanceMock: MockAdapter) {
  instanceMock.onGet(/\/api\/admin\/overview/).reply(() => [
    200,
    {
      asOf: "2026-12-28T23:59:59.999Z",
      total: 0,
      active: 0,
      suspended: 0,
      registrations7d: 0,
      dailyRegistrations: [],
      recentEvents: [],
    },
  ]);
  instanceMock.onGet(/\/api\/admin\/users\/[^/?]+/).reply(() => [
    200,
    {
      id: "user-1",
      name: "User One",
      email: "user@orbit.test",
      role: "USER",
      status: "ACTIVE",
      createdAt: "2026-12-01T10:00:00.000Z",
      accessRevision: 1,
      counts: { tasks: 0, projects: 0, categories: 0 },
      recentEvents: [],
    },
  ]);
  instanceMock
    .onGet(/\/api\/admin\/users/)
    .reply(() => [200, { items: [], nextCursor: null }]);
  instanceMock
    .onGet(/\/api\/admin\/audit/)
    .reply(() => [200, { items: [], nextCursor: null }]);
}

function mockAppRequests(
  instanceMock: MockAdapter,
  capabilities: readonly StaffCapability[] = ALL_STAFF_CAPABILITIES,
) {
  mockAdminReads(instanceMock);
  mockCapabilities(instanceMock, capabilities);
  instanceMock
    .onGet(/\/api\/tasks/)
    .reply(() => [200, { data: [], pageInfo: { totalPage: 0 } }]);
  instanceMock.onGet(/\/api\/categories/).reply(() => [200, []]);
}

function setSession(
  store: typeof useAuthStore,
  user: typeof adminUser | typeof regularUser,
  ready = true,
) {
  store.getState().setSession({
    accessToken: `${user.role.toLowerCase()}-token`,
    user,
  });
  store.getState().setAuthReady(ready);
}

function hasAdminRequest(instanceMock: MockAdapter) {
  return instanceMock.history.get.some((request) =>
    adminApiPattern.test(request.url ?? ""),
  );
}

interface LoadedAppModules {
  routes: RouteObject[];
  httpClient: typeof axiosInstance;
  store: typeof useAuthStore;
  V2Layout: typeof V2Layout;
  SettingsWorkspace: typeof SettingsWorkspace;
  axios: typeof axios;
  MockAdapter: typeof MockAdapter;
}

let instanceMock: MockAdapter;
let rootMock: MockAdapter;

async function loadFlagOffModules(): Promise<LoadedAppModules> {
  // Rollout setting is read when router/env modules first evaluate; reset the
  // module graph to exercise the built route inventory with the flag off.
  vi.resetModules();
  const [
    routerModule,
    httpClientModule,
    storeModule,
    layoutModule,
    settingsModule,
    axiosModule,
    mockAdapterModule,
  ] = await Promise.all([
    import("@/app/router"),
    import("@/shared/services/httpClient"),
    import("@/stores/useAuthStore"),
    import("@/features/v2/layouts/V2Layout"),
    import("@/features/settings/SettingsWorkspace"),
    import("axios"),
    import("axios-mock-adapter"),
  ]);
  return {
    routes: routerModule.routes,
    httpClient: httpClientModule.default,
    store: storeModule.useAuthStore,
    V2Layout: layoutModule.default,
    SettingsWorkspace: settingsModule.default,
    axios: axiosModule.default,
    MockAdapter: mockAdapterModule.default,
  };
}

function attachMocks(
  MockAdapterCtor: typeof MockAdapter,
  httpClient: typeof axiosInstance,
  axiosClient: typeof axios,
  me?: "ADMIN" | "USER",
) {
  instanceMock = new MockAdapterCtor(httpClient);
  rootMock = new MockAdapterCtor(axiosClient);
  if (me) mockMe(instanceMock, me);
  mockAppRequests(instanceMock);
}

describe("admin safe return paths", () => {
  it.each([
    "//example.test",
    "https://example.test",
    "/admin/users",
    "/admin",
    "/login",
    "/\\evil",
    "/v2/calendar?redirect=https://evil.test",
    "",
    "javascript:alert(1)",
  ])("rejects unsafe path %s", (candidate) => {
    expect(safePersonalPath(candidate)).toBe("/v2/dashboard");
  });

  it.each([
    "/v2/dashboard",
    "/v2/calendar",
    "/v2/agents?conversation=abc",
    "/settings",
  ])("accepts recognized internal personal path %s", (candidate) => {
    const result = safePersonalPath(candidate);
    expect(result === candidate || result === "/v2/dashboard").toBe(true);
    if (!candidate.includes("?")) expect(result).toBe(candidate);
  });

  it("accepts the concrete personal route from the spec", () => {
    expect(safePersonalPath("/v2/calendar")).toBe("/v2/calendar");
  });
});

describe("admin routes, guard revalidation and navigation", () => {
  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    window.history.replaceState({}, "", "/");
    envState.adminConsoleEnabled = true;
    vi.stubEnv("VITE_ADMIN_CONSOLE_ENABLED", "true");
    await i18n.changeLanguage("en");
    attachMocks(MockAdapter, axiosInstance, axios);
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setAuthReady(false);
  });

  afterEach(() => {
    instanceMock.restore();
    rootMock.restore();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    envState.adminConsoleEnabled = true;
  });

  it("exposes the required admin component and route symbols", () => {
    expect(adminRoutes).toBeInstanceOf(Array);
    const components = [
      AdminLayout,
      OverviewPage,
      UsersPage,
      AccountDetail,
      AuditPage,
      AccessDialog,
    ];
    for (const component of components) {
      expect(component).toBeTypeOf("function");
    }
    expect(JSON.stringify(adminRoutes)).toContain("admin");
  });

  it("renders neutral loading without admin requests before identity is ready", () => {
    setSession(useAuthStore, adminUser, false);
    const { router } = renderRouter(["/admin"], makeQueryClient(), routes);

    expect(screen.getByText(/Checking your session/i)).toBeInTheDocument();
    expect(instanceMock.history.get).toHaveLength(0);
    expect(router.state.location.pathname).not.toBe("/admin/users");
  });

  it("redirects a guest login request and makes no admin requests", async () => {
    useAuthStore.getState().clearSession();
    useAuthStore.getState().setAuthReady(true);
    const { router } = renderRouter(["/admin"], makeQueryClient(), routes);

    await waitFor(() => {
      expect(router.state.location.pathname).toBe("/login");
    });
    expect(instanceMock.history.get).toHaveLength(0);
  });

  it("shows a 403 with a return link for an authenticated USER", async () => {
    setSession(useAuthStore, regularUser);
    mockMe(instanceMock, "USER");

    renderRouter(["/admin/users"], makeQueryClient(), routes);

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /403/i })).toBeInTheDocument();
    });
    const returnLinks = screen.getAllByRole("link");
    const returnLink = returnLinks.find((link) =>
      /back to orbit|về orbit|dashboard|orbit/i.test(
        link.getAttribute("aria-label") ?? link.textContent ?? "",
      ),
    );
    expect(returnLink).toBeDefined();
    expect(returnLink).toHaveAttribute(
      "href",
      expect.stringMatching(/^\/(v2\/)?dashboard$/),
    );
    expect(hasAdminRequest(instanceMock)).toBe(false);
  });

  it("shows admin shell and entry for a verified ADMIN with fresh /api/auth/me", async () => {
    setSession(useAuthStore, regularUser);
    mockMe(instanceMock, "ADMIN");

    renderRouter(["/admin/users"], makeQueryClient(), routes);

    await waitFor(() => {
      expect(
        instanceMock.history.get.some((request) =>
          request.url?.includes("/api/auth/me"),
        ),
      ).toBe(true);
    });
    expect(screen.queryByText(/403|forbidden/i)).not.toBeInTheDocument();
    expect(
      await screen.findByText(/Admin Console|Quản trị/i),
    ).toBeInTheDocument();
  });

  it("denies a direct URL without firing the section query when the capability is missing", async () => {
    setSession(useAuthStore, adminUser);
    instanceMock.resetHandlers();
    mockMe(instanceMock, "ADMIN");
    mockAppRequests(instanceMock, ["overview.read"]);

    renderRouter(["/admin/users"], makeQueryClient(), routes);

    expect(
      await screen.findByText(
        /You don't have access to this section|Bạn không có quyền truy cập mục này/i,
      ),
    ).toBeVisible();
    expect(
      screen
        .getAllByRole("link", { name: /Back to Orbit|Về Orbit/i })
        .some((link) => link.getAttribute("href") === "/v2/dashboard"),
    ).toBe(true);
    expect(document.querySelector('a[href="/admin/users"]')).toBeNull();
    expect(
      screen.queryByPlaceholderText(i18n.t("admin:users.searchPlaceholder")),
    ).not.toBeInTheDocument();
    expect(
      instanceMock.history.get.some((request) =>
        /\/api\/admin\/users/.test(request.url ?? ""),
      ),
    ).toBe(false);
  });

  it("drops a section immediately when a capability grant is revoked on refetch", async () => {
    setSession(useAuthStore, adminUser);
    instanceMock.resetHandlers();
    mockMe(instanceMock, "ADMIN");
    instanceMock.onGet(/\/api\/admin\/users(?:\?|$)/).reply(200, {
      items: [
        {
          id: regularUser.id,
          name: regularUser.name,
          email: regularUser.email,
          role: regularUser.role,
          status: "ACTIVE",
          createdAt: "2026-12-01T10:00:00.000Z",
          accessRevision: 1,
        },
      ],
      nextCursor: null,
    });
    mockAppRequests(instanceMock);

    renderRouter(["/admin/users"], makeQueryClient(), routes);
    expect(await screen.findByText(regularUser.email)).toBeVisible();
    expect(document.querySelector('a[href="/admin/users"]')).not.toBeNull();

    instanceMock.resetHistory();
    instanceMock.resetHandlers();
    mockMe(instanceMock, "ADMIN");
    mockAppRequests(instanceMock, ["overview.read"]);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(
      await screen.findByText(
        /You don't have access to this section|Bạn không có quyền truy cập mục này/i,
      ),
    ).toBeVisible();
    expect(screen.queryByText(regularUser.email)).not.toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText(i18n.t("admin:users.searchPlaceholder")),
    ).not.toBeInTheDocument();
    expect(document.querySelector('a[href="/admin/users"]')).toBeNull();
    expect(
      instanceMock.history.get.some((request) =>
        /\/api\/admin\/users/.test(request.url ?? ""),
      ),
    ).toBe(false);
  });

  it("revalidates on window focus and drops access after privilege loss", async () => {
    setSession(useAuthStore, adminUser);
    mockMe(instanceMock, "ADMIN");

    renderRouter(["/admin"], makeQueryClient(), routes);

    await waitFor(() => {
      expect(
        instanceMock.history.get.some((request) =>
          request.url?.includes("/api/auth/me"),
        ),
      ).toBe(true);
    });
    const initialMeCalls = instanceMock.history.get.filter((request) =>
      request.url?.includes("/api/auth/me"),
    ).length;

    instanceMock.resetHandlers();
    mockMe(instanceMock, "USER");
    mockAppRequests(instanceMock);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      const calls = instanceMock.history.get.filter((request) =>
        request.url?.includes("/api/auth/me"),
      ).length;
      expect(calls).toBeGreaterThan(initialMeCalls);
    });
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /403/i })).toBeInTheDocument();
    });
  });

  it("supports matching direct reloads for admin subroutes", async () => {
    setSession(useAuthStore, adminUser);
    mockMe(instanceMock, "ADMIN");

    for (const path of [
      "/admin",
      "/admin/users",
      "/admin/users/user-1",
      "/admin/audit",
    ]) {
      const queryClient = makeQueryClient();
      const view = renderRouter([path], queryClient, routes);
      await waitFor(() => {
        expect(
          screen.queryByText(/Checking your session/i),
        ).not.toBeInTheDocument();
      });
      expect(view.router.state.location.pathname).toBe(path);
      view.unmount();
      queryClient.clear();
    }
  });

  it("shows a single admin entry immediately above Settings in the V2 sidebar", () => {
    setSession(useAuthStore, adminUser);
    mockMe(instanceMock, "ADMIN");

    const router = createMemoryRouter(
      [
        {
          path: "/v2",
          element: <V2Layout />,
          children: [{ path: "dashboard", element: <div>Dashboard</div> }],
        },
      ],
      { initialEntries: ["/v2/dashboard"] },
    );
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    const adminLinks = screen.getAllByRole("link", {
      name: /Admin Console|Quản trị/i,
    });
    expect(adminLinks).toHaveLength(1);
    const adminLink = adminLinks[0];
    expect(adminLink).toHaveAttribute("href", "/admin");
    const settingsLink = screen.getByTestId("v2-sidebar-profile-link");
    const navLinks = [...document.querySelectorAll("a[href]")].filter((link) =>
      ["/admin", "/v2/settings"].includes(link.getAttribute("href") ?? ""),
    );
    expect(navLinks.indexOf(adminLink)).toBeLessThan(
      navLinks.indexOf(settingsLink),
    );
  });

  it("keeps the collapsed tooltip/accessible name and the five mobile tabs", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 1023px)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    setSession(useAuthStore, adminUser);
    mockMe(instanceMock, "ADMIN");

    const router = createMemoryRouter(
      [
        {
          path: "/v2",
          element: <V2Layout />,
          children: [{ path: "dashboard", element: <div>Dashboard</div> }],
        },
      ],
      { initialEntries: ["/v2/dashboard"] },
    );
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    const adminLink = screen.getByRole("link", {
      name: /Admin Console|Quản trị/i,
    });
    expect(adminLink).toHaveAttribute(
      "title",
      expect.stringMatching(/Admin Console|Quản trị/i),
    );
    const bottomNav = screen.getByTestId("v2-mobile-bottom-nav");
    expect(bottomNav.querySelectorAll("a")).toHaveLength(5);
  });

  it("shows the admin entry in V2 mobile Profile and V1 profile account settings", async () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 1023px)",
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    setSession(useAuthStore, adminUser);
    mockMe(instanceMock, "ADMIN");

    const queryClient = makeQueryClient();
    const v2Router = createMemoryRouter(
      [
        {
          path: "/v2/settings",
          element: <SettingsWorkspace version="v2" />,
        },
      ],
      { initialEntries: ["/v2/settings"] },
    );
    const v2View = render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={v2Router} />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("v2-settings-page")).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        screen.getAllByRole("link", { name: /Admin Console|Quản trị/i }).length,
      ).toBeGreaterThanOrEqual(1),
    );
    v2View.unmount();
    queryClient.clear();

    const v1Router = createMemoryRouter(
      [
        {
          path: "/settings",
          element: <SettingsWorkspace version="v1" />,
        },
      ],
      { initialEntries: ["/settings"] },
    );
    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={v1Router} />
      </QueryClientProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("v1-settings-page")).toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(
        screen.getAllByRole("link", { name: /Admin Console|Quản trị/i }).length,
      ).toBeGreaterThanOrEqual(1),
    );
  });

  it("hides admin navigation when the rollout flag is off", async () => {
    instanceMock.restore();
    rootMock.restore();
    envState.adminConsoleEnabled = false;
    vi.stubEnv("VITE_ADMIN_CONSOLE_ENABLED", "false");
    const offMods = await loadFlagOffModules();
    attachMocks(
      offMods.MockAdapter,
      offMods.httpClient,
      offMods.axios,
      "ADMIN",
    );
    setSession(offMods.store, adminUser);

    const router = createMemoryRouter(
      [
        {
          path: "/v2",
          element: <offMods.V2Layout />,
          children: [{ path: "dashboard", element: <div>Dashboard</div> }],
        },
      ],
      { initialEntries: ["/v2/dashboard"] },
    );
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    expect(
      screen.queryByRole("link", { name: /Admin Console|Quản trị/i }),
    ).not.toBeInTheDocument();
    const adminRoutesMounted = offMods.routes.filter(
      (route) =>
        JSON.stringify(route).includes('"admin"') ||
        JSON.stringify(route).includes("'/admin'"),
    );
    expect(adminRoutesMounted).toHaveLength(0);
    expect(hasAdminRequest(instanceMock)).toBe(false);
  });

  it("exposes no admin route or queries when the rollout flag is unset", async () => {
    instanceMock.restore();
    rootMock.restore();
    envState.adminConsoleEnabled = false;
    vi.stubEnv("VITE_ADMIN_CONSOLE_ENABLED", undefined as unknown as string);
    const offMods = await loadFlagOffModules();
    attachMocks(
      offMods.MockAdapter,
      offMods.httpClient,
      offMods.axios,
      "ADMIN",
    );

    const adminRoutesMounted = offMods.routes.filter((route) =>
      JSON.stringify(route).includes("/admin"),
    );
    expect(adminRoutesMounted).toHaveLength(0);
    expect(
      offMods.routes.some((route) =>
        JSON.stringify(route).includes("adminRoutes"),
      ),
    ).toBe(false);

    setSession(offMods.store, adminUser);
    const router = createMemoryRouter(offMods.routes, {
      initialEntries: ["/admin"],
    });
    render(
      <QueryClientProvider client={makeQueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(
      await screen.findByRole("heading", { name: /page not found/i }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("admin-layout")).not.toBeInTheDocument();
    expect(hasAdminRequest(instanceMock)).toBe(false);
  });
});
