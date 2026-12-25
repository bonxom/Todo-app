import { expect, test, type Page, type Route } from "@playwright/test";

type IntegrationVersion = "v1" | "v2";
type ServiceKey = "gmail" | "outlook" | "teams";

interface ServiceState {
  enabled: boolean;
  status: "active" | "unsupported" | "missing_scope";
  reasonCode: string | null;
}

interface IntegrationConnection {
  id: string;
  provider: "google" | "microsoft";
  transport: "builtin_oauth" | "remote_http";
  accountEmail: string | null;
  accountDisplayName: string | null;
  accountType: "personal" | "work_school" | "unknown";
  status: "connected" | "needs_reauth" | "error";
  services: Partial<Record<ServiceKey, ServiceState>>;
  lastUsedAt: string | null;
  lastTestedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

interface IntegrationProviders {
  google: { configured: boolean };
  microsoft: { configured: boolean };
}

interface ServicePatchCall {
  connectionId: string;
  body: { services?: Partial<Record<ServiceKey, { enabled: boolean }>> };
}

interface IntegrationsFixtureState {
  providers: IntegrationProviders;
  connections: IntegrationConnection[];
  listCalls: number;
  patchCalls: ServicePatchCall[];
  testCalls: string[];
  disconnectCalls: string[];
}

interface IntegrationsFixtureOptions {
  version?: IntegrationVersion;
  providers?: IntegrationProviders;
  connections?: IntegrationConnection[];
}

const V2_INTEGRATIONS_PATH = "/v2/settings?section=integrations";
const V1_INTEGRATIONS_PATH = "/settings?section=integrations";

const CONFIGURED_BOTH: IntegrationProviders = {
  google: { configured: true },
  microsoft: { configured: true },
};

function googleConnection(
  overrides: Partial<IntegrationConnection> = {},
): IntegrationConnection {
  return {
    id: "conn-google",
    provider: "google",
    transport: "builtin_oauth",
    accountEmail: "minh@gmail.com",
    accountDisplayName: "Minh Nguyen",
    accountType: "personal",
    status: "connected",
    services: {
      gmail: { enabled: true, status: "active", reasonCode: null },
    },
    lastUsedAt: null,
    lastTestedAt: null,
    lastErrorCode: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function microsoftConnection(
  overrides: Partial<IntegrationConnection> = {},
): IntegrationConnection {
  return {
    id: "conn-ms",
    provider: "microsoft",
    transport: "builtin_oauth",
    accountEmail: "minh@contoso.com",
    accountDisplayName: "Minh Nguyen",
    accountType: "work_school",
    status: "connected",
    services: {
      outlook: { enabled: true, status: "active", reasonCode: null },
      teams: { enabled: true, status: "active", reasonCode: null },
    },
    lastUsedAt: null,
    lastTestedAt: null,
    lastErrorCode: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function fulfillJson(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function installIntegrationsFixture(
  page: Page,
  options: IntegrationsFixtureOptions = {},
): Promise<IntegrationsFixtureState> {
  const {
    version = "v2",
    providers = CONFIGURED_BOTH,
    connections = [],
  } = options;

  const state: IntegrationsFixtureState = {
    providers,
    connections: connections.map((connection) => structuredClone(connection)),
    listCalls: 0,
    patchCalls: [],
    testCalls: [],
    disconnectCalls: [],
  };

  const currentUser = {
    _id: "507f1f77bcf86cd799439000",
    id: "507f1f77bcf86cd799439000",
    name: "Minh Nguyen",
    email: "minh@orbit.test",
    role: "USER",
    avatarUrl: "",
    createdAt: "2026-01-10T00:00:00.000Z",
    updatedAt: "2026-11-18T10:00:00.000Z",
  };

  await page.addInitScript(
    ({ user, ver }) => {
      if (!window.sessionStorage.getItem("__integrationsFixtureInitialized")) {
        localStorage.clear();
        localStorage.setItem("token", "valid-integrations-token");
        localStorage.setItem("user", JSON.stringify(user));
        localStorage.setItem("orbit.ui-version", ver);
        localStorage.setItem("orbit-theme", "light");
        localStorage.setItem("orbit.language", "en");
        localStorage.setItem("orbit.v2-palette", "ocean");
        window.sessionStorage.setItem("__integrationsFixtureInitialized", "1");
      }
    },
    { user: currentUser, ver: version },
  );

  await page.route("**/api/**", async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const pathname = url.pathname;
    const method = req.method();
    if (!pathname.startsWith("/api/")) {
      return route.continue();
    }

    if (pathname === "/api/auth/me" && method === "GET") {
      return fulfillJson(route, currentUser);
    }

    if (pathname === "/api/notifications/unread-count" && method === "GET") {
      return fulfillJson(route, { count: 0 });
    }

    if (pathname === "/api/notifications" && method === "GET") {
      return fulfillJson(route, {
        data: [],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 0, totalPage: 1 },
      });
    }

    if (pathname === "/api/ai/conversations/capabilities" && method === "GET") {
      return fulfillJson(route, {
        taskProposals: false,
        suggestedReplies: false,
      });
    }

    if (pathname === "/api/ai/conversations/latest" && method === "GET") {
      return fulfillJson(route, { data: null });
    }

    if (pathname === "/api/ai/conversations" && method === "GET") {
      return fulfillJson(route, { data: [] });
    }

    if (pathname === "/api/integrations" && method === "GET") {
      state.listCalls += 1;
      return fulfillJson(route, {
        providers: state.providers,
        connections: state.connections,
      });
    }

    const servicesMatch = pathname.match(
      /^\/api\/integrations\/([^/]+)\/services$/,
    );
    if (servicesMatch && method === "PATCH") {
      const connectionId = decodeURIComponent(servicesMatch[1]);
      const body = (req.postDataJSON() ?? {}) as ServicePatchCall["body"];
      state.patchCalls.push({ connectionId, body });
      const connection = state.connections.find(
        (entry) => entry.id === connectionId,
      );
      if (!connection) {
        return fulfillJson(route, { message: "Connection not found" }, 404);
      }
      for (const [service, patch] of Object.entries(body.services ?? {})) {
        const key = service as ServiceKey;
        const current = connection.services[key];
        connection.services[key] = {
          enabled: Boolean(patch?.enabled),
          status: current?.status ?? "active",
          reasonCode: current?.reasonCode ?? null,
        };
      }
      connection.updatedAt = new Date().toISOString();
      return fulfillJson(route, { connection });
    }

    const testMatch = pathname.match(/^\/api\/integrations\/([^/]+)\/test$/);
    if (testMatch && method === "POST") {
      const connectionId = decodeURIComponent(testMatch[1]);
      state.testCalls.push(connectionId);
      const connection = state.connections.find(
        (entry) => entry.id === connectionId,
      );
      if (!connection) {
        return fulfillJson(route, { message: "Connection not found" }, 404);
      }
      return fulfillJson(route, {
        ok: connection.status === "connected",
        status: connection.status,
        connection,
      });
    }

    const connectionMatch = pathname.match(/^\/api\/integrations\/([^/]+)$/);
    if (connectionMatch && method === "DELETE") {
      const connectionId = decodeURIComponent(connectionMatch[1]);
      state.disconnectCalls.push(connectionId);
      state.connections = state.connections.filter(
        (entry) => entry.id !== connectionId,
      );
      return fulfillJson(route, { deleted: true, connectionId });
    }

    if (pathname.startsWith("/api/ai/")) {
      return fulfillJson(route, {
        data: [],
        capabilities: { taskProposals: false },
      });
    }

    return fulfillJson(route, {});
  });

  return state;
}

test.describe("Settings integrations", () => {
  const settingsVariants = [
    {
      version: "v2" as const,
      path: V2_INTEGRATIONS_PATH,
      pageTestId: "v2-settings-page",
    },
    {
      version: "v1" as const,
      path: V1_INTEGRATIONS_PATH,
      pageTestId: "v1-settings-page",
    },
  ];

  for (const { version, path, pageTestId } of settingsVariants) {
    test(`${version} integrations settings renders Google and Microsoft cards with zero console errors`, async ({
      page,
    }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        // The axios debug logger (VITE_API_DEBUG=true in local .env) prints
        // benign unmount cancellations; they are not product errors.
        if (
          message.type() === "error" &&
          !message.text().includes("CanceledError")
        ) {
          errors.push(message.text());
        }
      });

      await page.setViewportSize({ width: 1440, height: 900 });
      await installIntegrationsFixture(page, { version, connections: [] });

      await page.goto(path);

      await expect(page.getByTestId(pageTestId)).toBeVisible();
      await expect(
        page.getByTestId("settings-tab-integrations"),
      ).toHaveAttribute("data-active", "true");

      await expect(
        page.getByRole("heading", { name: "Google (Gmail)", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", {
          name: "Microsoft (Outlook & Teams)",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Connect Google", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", {
          name: "Connect Outlook & Teams",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Connect Outlook only", exact: true }),
      ).toBeVisible();
      await expect(page.getByTestId("integration-status-badge")).toHaveCount(0);

      expect(errors).toEqual([]);
    });
  }

  test("OAuth callback shows a feedback banner and strips transient query params", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installIntegrationsFixture(page, {
      version: "v2",
      connections: [googleConnection()],
    });

    await page.goto(
      `${V2_INTEGRATIONS_PATH}&integrationStatus=connected&provider=google`,
    );

    const banner = page.getByRole("status").filter({
      hasText:
        "Google is connected. Choose which read-only services Orbit may use.",
    });
    await expect(banner).toBeVisible();

    await expect
      .poll(() => {
        const url = new URL(page.url());
        return {
          pathname: url.pathname,
          section: url.searchParams.get("section"),
          integrationStatus: url.searchParams.get("integrationStatus"),
          provider: url.searchParams.get("provider"),
          reason: url.searchParams.get("reason"),
        };
      })
      .toEqual({
        pathname: "/v2/settings",
        section: "integrations",
        integrationStatus: null,
        provider: null,
        reason: null,
      });

    await expect(
      page.getByText("minh@gmail.com", { exact: true }),
    ).toBeVisible();
    await expect(banner).toBeVisible();
  });

  test("connected Google card toggles Gmail with a PATCH and persists across reload", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const state = await installIntegrationsFixture(page, {
      version: "v2",
      connections: [googleConnection()],
    });

    await page.goto(V2_INTEGRATIONS_PATH);

    await expect(
      page.getByText("minh@gmail.com", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("integration-status-badge")).toHaveText(
      "Connected",
    );

    const gmailSwitch = page.getByRole("switch", {
      name: "Gmail (read-only)",
      exact: true,
    });
    await expect(gmailSwitch).toBeEnabled();
    await expect(gmailSwitch).toHaveAttribute("aria-checked", "true");

    await gmailSwitch.click();

    await expect
      .poll(() => state.patchCalls)
      .toEqual([
        {
          connectionId: "conn-google",
          body: { services: { gmail: { enabled: false } } },
        },
      ]);
    await expect(gmailSwitch).toHaveAttribute("aria-checked", "false");

    const listCallsBeforeReload = state.listCalls;
    await page.reload();

    await expect(
      page.getByText("minh@gmail.com", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", { name: "Gmail (read-only)", exact: true }),
    ).toHaveAttribute("aria-checked", "false");
    await expect
      .poll(() => state.listCalls)
      .toBeGreaterThan(listCallsBeforeReload);
  });

  test("Microsoft personal account disables Teams and explains why", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await installIntegrationsFixture(page, {
      version: "v2",
      connections: [
        microsoftConnection({
          accountEmail: "minh@outlook.com",
          accountType: "personal",
          services: {
            outlook: { enabled: true, status: "active", reasonCode: null },
            teams: {
              enabled: false,
              status: "unsupported",
              reasonCode: "MICROSOFT_PERSONAL_ACCOUNT_UNSUPPORTED",
            },
          },
        }),
      ],
    });

    await page.goto(V2_INTEGRATIONS_PATH);

    await expect(
      page.getByText("minh@outlook.com", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("integration-account-type-badge")).toHaveText(
      "Personal",
    );
    await expect(page.getByTestId("integration-status-badge")).toHaveText(
      "Connected",
    );

    const outlookSwitch = page.getByRole("switch", {
      name: "Outlook Mail (read-only)",
      exact: true,
    });
    const teamsSwitch = page.getByRole("switch", {
      name: "Microsoft Teams (chats & channels, read-only)",
      exact: true,
    });
    await expect(outlookSwitch).toBeEnabled();
    await expect(outlookSwitch).toHaveAttribute("aria-checked", "true");
    await expect(teamsSwitch).toBeDisabled();
    await expect(teamsSwitch).toHaveAttribute("aria-checked", "false");
    await expect(
      page.getByText(/Teams requires a Microsoft 365 Work\/School account/),
    ).toBeVisible();
    await expect(
      page.getByText(/Personal accounts can use Outlook Mail only/),
    ).toBeVisible();
  });

  test("Microsoft work/school account enables Outlook and Teams toggles independently", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const state = await installIntegrationsFixture(page, {
      version: "v2",
      connections: [microsoftConnection()],
    });

    await page.goto(V2_INTEGRATIONS_PATH);

    await expect(
      page.getByText("minh@contoso.com", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("integration-account-type-badge")).toHaveText(
      "Work / School",
    );

    const outlookSwitch = page.getByRole("switch", {
      name: "Outlook Mail (read-only)",
      exact: true,
    });
    const teamsSwitch = page.getByRole("switch", {
      name: "Microsoft Teams (chats & channels, read-only)",
      exact: true,
    });
    await expect(outlookSwitch).toBeEnabled();
    await expect(outlookSwitch).toHaveAttribute("aria-checked", "true");
    await expect(teamsSwitch).toBeEnabled();
    await expect(teamsSwitch).toHaveAttribute("aria-checked", "true");

    await teamsSwitch.click();

    await expect
      .poll(() => state.patchCalls)
      .toEqual([
        {
          connectionId: "conn-ms",
          body: { services: { teams: { enabled: false } } },
        },
      ]);
    await expect(teamsSwitch).toHaveAttribute("aria-checked", "false");
    await expect(outlookSwitch).toHaveAttribute("aria-checked", "true");
  });

  test("Microsoft needs_reauth connection shows the reconnect badge and test feedback", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const state = await installIntegrationsFixture(page, {
      version: "v2",
      connections: [microsoftConnection({ status: "needs_reauth" })],
    });

    await page.goto(V2_INTEGRATIONS_PATH);

    await expect(
      page.getByText("minh@contoso.com", { exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId("integration-status-badge")).toHaveText(
      "Reconnect required",
    );
    await expect(
      page.getByRole("button", { name: "Reconnect", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("switch", {
        name: "Microsoft Teams (chats & channels, read-only)",
        exact: true,
      }),
    ).toBeEnabled();

    await page.getByRole("button", { name: "Test", exact: true }).click();

    await expect.poll(() => state.testCalls).toEqual(["conn-ms"]);
    await expect(page.getByRole("alert")).toHaveText(
      "Reconnect required: this account needs to sign in again.",
    );
  });

  test("tests a connection and disconnects only after inline confirmation", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const state = await installIntegrationsFixture(page, {
      version: "v2",
      connections: [googleConnection()],
    });

    await page.goto(V2_INTEGRATIONS_PATH);

    await expect(
      page.getByText("minh@gmail.com", { exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Test", exact: true }).click();
    await expect.poll(() => state.testCalls).toEqual(["conn-google"]);
    await expect(
      page.getByRole("status").filter({ hasText: "Connection is healthy." }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Disconnect", exact: true }).click();
    const dialog = page.getByRole("alertdialog", {
      name: "Disconnect minh@gmail.com?",
    });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      "Orbit will remove the stored tokens for this Google connection and stop reading its data.",
    );
    expect(state.disconnectCalls).toEqual([]);

    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    expect(state.disconnectCalls).toEqual([]);

    await page.getByRole("button", { name: "Disconnect", exact: true }).click();
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", { name: "Disconnect", exact: true })
      .click();

    await expect.poll(() => state.disconnectCalls).toEqual(["conn-google"]);
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText("minh@gmail.com", { exact: true })).toHaveCount(
      0,
    );
    await expect(
      page.getByText(
        "Connect a Google account to let Orbit search and read your Gmail messages (read-only).",
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Connect Google", exact: true }),
    ).toBeVisible();
  });
});
