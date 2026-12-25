import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/shared/i18n";
import { integrationService } from "@/shared/services/integrationService";
import { useAuthStore } from "@/stores/useAuthStore";
import type {
  ExternalConnectionDto,
  IntegrationsListResponse,
} from "@/shared/types/integration";
import IntegrationsSettingsSection from "../components/IntegrationsSettingsSection";
import { useIntegrationsQuery } from "../hooks/useIntegrations";
import SettingsWorkspace from "../SettingsWorkspace";

const googleConnection: ExternalConnectionDto = {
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
};

function microsoftConnection(
  overrides: Partial<ExternalConnectionDto> = {},
): ExternalConnectionDto {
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

function renderSection(version: "v1" | "v2" = "v2") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <IntegrationsSettingsSection version={version} />
    </QueryClientProvider>,
  );
}

function mockList(response: IntegrationsListResponse) {
  return vi.spyOn(integrationService, "list").mockResolvedValue(response);
}

const configuredProviders: IntegrationsListResponse["providers"] = {
  google: { configured: true },
  microsoft: { configured: true },
};

describe("IntegrationsSettingsSection", () => {
  beforeEach(async () => {
    window.history.replaceState({}, "", "/settings");
    useAuthStore.setState({
      user: {
        _id: "alice",
        name: "Alice",
        email: "alice@example.com",
        role: "USER",
      },
      token: "token",
      isAuthReady: true,
      sessionRevision: 0,
    });
    await i18n.changeLanguage("en");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, "", "/settings");
  });

  it("renders a neutral not-configured message and disabled connect buttons when providers are unconfigured", async () => {
    mockList({
      providers: {
        google: { configured: false },
        microsoft: { configured: false },
      },
      connections: [],
    });

    renderSection();

    expect(
      await screen.findByText(
        "Google OAuth is not configured on this server yet.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Microsoft OAuth is not configured on this server yet."),
    ).toBeInTheDocument();

    const connectButtons = screen.getAllByRole("button", {
      name: /Connect/i,
    });
    expect(connectButtons.length).toBeGreaterThanOrEqual(2);
    for (const button of connectButtons) {
      expect(button).toBeDisabled();
    }
  });

  it("renders a connected Google account with email, status badge, Gmail toggle, test, and confirmed disconnect", async () => {
    mockList({
      providers: configuredProviders,
      connections: [googleConnection],
    });
    const updateServices = vi
      .spyOn(integrationService, "updateServices")
      .mockResolvedValue({
        connection: {
          ...googleConnection,
          services: {
            gmail: { enabled: false, status: "active", reasonCode: null },
          },
        },
      });
    const testConnection = vi
      .spyOn(integrationService, "testConnection")
      .mockResolvedValue({
        ok: true,
        status: "connected",
        connection: googleConnection,
      });
    const disconnect = vi
      .spyOn(integrationService, "disconnect")
      .mockResolvedValue({ deleted: true, connectionId: googleConnection.id });
    const user = userEvent.setup();

    renderSection();

    expect(await screen.findByText("minh@gmail.com")).toBeInTheDocument();
    expect(screen.getByTestId("integration-status-badge")).toHaveTextContent(
      "Connected",
    );

    const gmailSwitch = screen.getByRole("switch", {
      name: /Gmail \(read-only\)/i,
    });
    expect(gmailSwitch).toHaveAttribute("aria-checked", "true");
    await user.click(gmailSwitch);
    await waitFor(() =>
      expect(updateServices).toHaveBeenCalledWith(googleConnection.id, {
        gmail: { enabled: false },
      }),
    );

    await user.click(screen.getByRole("button", { name: "Test" }));
    await waitFor(() =>
      expect(testConnection).toHaveBeenCalledWith(googleConnection.id),
    );
    expect(
      await screen.findByText("Connection is healthy."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(disconnect).not.toHaveBeenCalled();
    const dialog = screen.getByRole("alertdialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Disconnect" }),
    );
    await waitFor(() =>
      expect(disconnect).toHaveBeenCalledWith(googleConnection.id),
    );
  });

  it("shows a Personal badge, enabled Outlook toggle, and disabled Teams toggle with explanation for Microsoft personal accounts", async () => {
    mockList({
      providers: configuredProviders,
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

    renderSection();

    expect(await screen.findByText("minh@outlook.com")).toBeInTheDocument();
    expect(
      screen.getByTestId("integration-account-type-badge"),
    ).toHaveTextContent("Personal");

    const outlookSwitch = screen.getByRole("switch", {
      name: /Outlook Mail \(read-only\)/i,
    });
    expect(outlookSwitch).not.toBeDisabled();
    expect(outlookSwitch).toHaveAttribute("aria-checked", "true");

    const teamsSwitch = screen.getByRole("switch", {
      name: /Microsoft Teams/i,
    });
    expect(teamsSwitch).toBeDisabled();
    expect(
      screen.getByText(/Microsoft 365 Work\/School account/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Personal accounts can use Outlook Mail only/i),
    ).toBeInTheDocument();
  });

  it("allows independent Outlook and Teams toggles for Microsoft work accounts and shows Reconnect required when needs_reauth", async () => {
    mockList({
      providers: configuredProviders,
      connections: [microsoftConnection({ status: "needs_reauth" })],
    });
    const updateServices = vi
      .spyOn(integrationService, "updateServices")
      .mockResolvedValue({
        connection: microsoftConnection({
          status: "needs_reauth",
          services: {
            outlook: { enabled: true, status: "active", reasonCode: null },
            teams: { enabled: false, status: "active", reasonCode: null },
          },
        }),
      });
    const user = userEvent.setup();

    renderSection();

    expect(await screen.findByText("minh@contoso.com")).toBeInTheDocument();
    expect(
      screen.getByTestId("integration-account-type-badge"),
    ).toHaveTextContent("Work / School");
    expect(screen.getByTestId("integration-status-badge")).toHaveTextContent(
      "Reconnect required",
    );

    const outlookSwitch = screen.getByRole("switch", {
      name: /Outlook Mail \(read-only\)/i,
    });
    const teamsSwitch = screen.getByRole("switch", {
      name: /Microsoft Teams/i,
    });
    expect(outlookSwitch).not.toBeDisabled();
    expect(teamsSwitch).not.toBeDisabled();

    await user.click(teamsSwitch);
    await waitFor(() =>
      expect(updateServices).toHaveBeenCalledWith("conn-ms", {
        teams: { enabled: false },
      }),
    );
    expect(
      screen.getByRole("button", { name: "Reconnect" }),
    ).toBeInTheDocument();
  });

  it("displays the OAuth callback banner and strips transient query params from the URL", async () => {
    window.history.replaceState(
      {},
      "",
      "/settings?section=integrations&integrationStatus=connected&provider=google",
    );
    mockList({
      providers: configuredProviders,
      connections: [googleConnection],
    });

    renderSection("v1");

    const banner = await screen.findByRole("status");
    expect(banner).toHaveTextContent(
      /Google is connected\. Choose which read-only services Orbit may use\./i,
    );

    await waitFor(() => {
      expect(window.location.search).not.toContain("integrationStatus");
      expect(window.location.search).not.toContain("provider=");
      expect(window.location.search).not.toContain("reason=");
    });
    expect(window.location.search).toContain("section=integrations");
  });

  it.each([
    { version: "v1" as const, path: "/settings?section=integrations" },
    { version: "v2" as const, path: "/v2/settings?section=integrations" },
  ])(
    "renders the integrations section from the $version settings workspace",
    async ({ version, path }) => {
      mockList({
        providers: {
          google: { configured: true },
          microsoft: { configured: false },
        },
        connections: [googleConnection],
      });
      const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
      });

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[path]}>
            <SettingsWorkspace version={version} />
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(screen.getByTestId("settings-tab-integrations")).toHaveAttribute(
        "data-active",
        "true",
      );
      expect(await screen.findByText("minh@gmail.com")).toBeInTheDocument();
    },
  );

  it("keys the integrations query by sessionRevision so account switches refetch", async () => {
    const list = vi
      .spyOn(integrationService, "list")
      .mockResolvedValueOnce({
        providers: configuredProviders,
        connections: [googleConnection],
      })
      .mockResolvedValueOnce({
        providers: configuredProviders,
        connections: [],
      });

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useIntegrationsQuery(), { wrapper });
    await waitFor(() =>
      expect(result.current.data?.connections).toHaveLength(1),
    );

    act(() => {
      useAuthStore.setState({
        user: {
          _id: "bob",
          name: "Bob",
          email: "bob@example.com",
          role: "USER",
        },
        sessionRevision: 1,
      });
    });

    await waitFor(() =>
      expect(result.current.data?.connections).toHaveLength(0),
    );
    expect(list).toHaveBeenCalledTimes(2);

    act(() => {
      queryClient.clear();
    });
  });
});
