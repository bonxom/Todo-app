import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import i18n from "@/shared/i18n";
import {
  V2_PALETTE_STORAGE_KEY,
  initializeV2Palette,
} from "@/shared/theme/v2Palettes";
import { useSettingsStore } from "@/stores/useSettingsStore";
import SettingsWorkspace from "../SettingsWorkspace";
import V2SettingsPage from "@/features/v2/pages/SettingsPage";
import { authService } from "@/shared/services/authService";
import { useAuthStore } from "@/stores/useAuthStore";

const mockUpdateProfile = vi.fn();
const mockChangePassword = vi.fn();
const mockCreateCategory = vi.fn();
const mockDeleteCategory = vi.fn();
const mockLoadBrowserPushState = vi.fn();
const mockEnableBrowserPush = vi.fn();
const mockUpdateBrowserPushPrefs = vi.fn();
const mockDisableBrowserPush = vi.fn();

vi.mock("@/features/notifications/lib/pushSubscription", () => ({
  DEFAULT_PUSH_PREFS: { taskDeadlines: true, agentReplies: true },
  loadBrowserPushState: () => mockLoadBrowserPushState(),
  enableBrowserPush: (...args: unknown[]) => mockEnableBrowserPush(...args),
  updateBrowserPushPrefs: (...args: unknown[]) =>
    mockUpdateBrowserPushPrefs(...args),
  disableBrowserPush: (...args: unknown[]) => mockDisableBrowserPush(...args),
}));

vi.mock("@/features/profile/api/userQueries", () => ({
  useCurrentUserQuery: () => ({
    data: {
      _id: "u1",
      id: "u1",
      name: "Minh Nguyen",
      email: "minh@orbit.test",
      role: "USER",
      dob: "1998-05-12T00:00:00.000Z",
      nationality: "Vietnam",
      avatarUrl: "",
      createdAt: "2026-01-10T00:00:00.000Z",
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

vi.mock("@/features/profile/api/userMutations", () => ({
  useUpdateProfileMutation: () => ({
    mutateAsync: mockUpdateProfile,
    isPending: false,
  }),
  useChangePasswordMutation: () => ({
    mutateAsync: mockChangePassword,
    isPending: false,
  }),
}));

vi.mock("@/features/tasks/api/taskQueries", () => ({
  useTasksQuery: () => ({
    data: {
      data: [
        { _id: "t1", status: "completed" },
        { _id: "t2", status: "in-progress" },
        { _id: "t3", status: "pending" },
      ],
    },
    isLoading: false,
  }),
}));

vi.mock("@/features/categories/api/categoryQueries", () => ({
  useCategoriesQuery: () => ({
    data: [
      { _id: "c1", name: "Uncategorized" },
      { _id: "c2", name: "Work" },
    ],
    isLoading: false,
  }),
}));

vi.mock("@/features/categories/api/categoryMutations", () => ({
  useCreateCategoryMutation: () => ({
    mutateAsync: mockCreateCategory,
    isPending: false,
  }),
  useDeleteCategoryMutation: () => ({
    mutateAsync: mockDeleteCategory,
    isPending: false,
  }),
}));

vi.mock("@/features/tasks/api/projectQueries", () => ({
  useProjectsQuery: () => ({
    data: [{ _id: "p1", name: "Orbit Core", status: "active" }],
    isLoading: false,
  }),
}));

function renderSettings(version: "v1" | "v2") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter
        initialEntries={[version === "v2" ? "/v2/settings" : "/settings"]}
      >
        <Routes>
          <Route path="/v2/settings" element={<V2SettingsPage />} />
          <Route
            path="/settings"
            element={<SettingsWorkspace version="v1" />}
          />
          <Route path="/" element={<p>Signed out landing</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("SettingsWorkspace", () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.clearAllMocks();
    mockLoadBrowserPushState.mockResolvedValue({
      status: "disabled",
      permission: "default",
      serverSupported: true,
      subscribed: false,
      endpoint: null,
      prefs: { taskDeadlines: true, agentReplies: true },
    });
    await i18n.changeLanguage("en");
    initializeV2Palette();
    useSettingsStore.getState().resetSettings();
  });

  it.each(["en", "vi"])(
    "confirms V2 profile sign out in %s and clears the session",
    async (language) => {
      await i18n.changeLanguage(language);
      useAuthStore.getState().setSession({ accessToken: "test-token" });
      const logout = vi.spyOn(authService, "logout").mockResolvedValue({});
      const user = userEvent.setup();
      renderSettings("v2");
      const label = language === "en" ? "Sign out" : "Đăng xuất";
      const cancel = language === "en" ? "Cancel" : "Hủy";
      const trigger = screen.getByRole("button", { name: label });
      await user.click(trigger);
      const dialog = screen.getByRole("dialog", { name: label });
      expect(logout).not.toHaveBeenCalled();
      await user.click(within(dialog).getByRole("button", { name: cancel }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(trigger).toHaveFocus();
      await user.click(trigger);
      await user.keyboard("{Escape}");
      expect(logout).not.toHaveBeenCalled();
      await user.click(trigger);
      await user.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: label,
        }),
      );
      await screen.findByText("Signed out landing");
      expect(logout).toHaveBeenCalledTimes(1);
      expect(useAuthStore.getState().token).toBeNull();
    },
  );

  it("still clears the session and leaves Settings if logout fails", async () => {
    useAuthStore.getState().setSession({ accessToken: "test-token" });
    vi.spyOn(authService, "logout").mockRejectedValue(new Error("Offline"));
    const user = userEvent.setup();
    renderSettings("v2");
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Sign out",
      }),
    );
    await screen.findByText("Signed out landing");
    expect(useAuthStore.getState().token).toBeNull();
  });

  it("prevents repeated sign out and dismissal while logout is pending", async () => {
    let finishLogout!: () => void;
    const logout = vi.spyOn(authService, "logout").mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishLogout = resolve;
        }),
    );
    const user = userEvent.setup();
    renderSettings("v2");
    await user.click(screen.getByRole("button", { name: "Sign out" }));
    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", {
      name: "Sign out",
    });
    await user.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(confirm).toHaveAttribute("aria-busy", "true");
    await user.click(confirm);
    await user.keyboard("{Escape}");
    expect(dialog).toBeInTheDocument();
    expect(logout).toHaveBeenCalledTimes(1);
    finishLogout();
    await screen.findByText("Signed out landing");
  });

  it("does not add sign out to V1 Profile or V2 Appearance", async () => {
    const user = userEvent.setup();
    const view = renderSettings("v1");
    expect(
      screen.queryByRole("button", { name: "Sign out" }),
    ).not.toBeInTheDocument();
    view.unmount();
    renderSettings("v2");
    await user.click(screen.getByRole("button", { name: /Appearance/i }));
    expect(
      screen.queryByRole("button", { name: "Sign out" }),
    ).not.toBeInTheDocument();
  });

  it("shows V2 color palette selector (Mint, Ocean, Golden, Crimson) ONLY in V2 and persists selection", async () => {
    const user = userEvent.setup();
    renderSettings("v2");

    await user.click(screen.getByRole("button", { name: /Appearance/i }));

    expect(screen.getByTestId("v2-palette-picker")).toBeInTheDocument();
    const oceanBtn = screen.getByRole("button", { name: /Ocean Glass/i });
    const goldenBtn = screen.getByRole("button", { name: /Golden Glass/i });
    const crimsonBtn = screen.getByRole("button", { name: /Crimson Glass/i });

    await user.click(oceanBtn);
    expect(localStorage.getItem(V2_PALETTE_STORAGE_KEY)).toBe("ocean");
    expect(document.documentElement.dataset.v2Palette).toBe("ocean");
    expect(oceanBtn).toHaveAttribute("aria-pressed", "true");

    await user.click(goldenBtn);
    expect(localStorage.getItem(V2_PALETTE_STORAGE_KEY)).toBe("golden");
    expect(document.documentElement.dataset.v2Palette).toBe("golden");
    expect(goldenBtn).toHaveAttribute("aria-pressed", "true");

    await user.click(crimsonBtn);
    expect(localStorage.getItem(V2_PALETTE_STORAGE_KEY)).toBe("crimson");
    expect(document.documentElement.dataset.v2Palette).toBe("crimson");
    expect(crimsonBtn).toHaveAttribute("aria-pressed", "true");
  });

  it("does NOT display the V2 color palette selector in V1", async () => {
    const user = userEvent.setup();
    renderSettings("v1");

    await user.click(screen.getByRole("button", { name: /Appearance/i }));

    expect(screen.queryByTestId("v2-palette-picker")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Ocean Glass/i }),
    ).not.toBeInTheDocument();
  });

  it("persists notification, workspace, and agent preferences to useSettingsStore", async () => {
    const user = userEvent.setup();
    renderSettings("v2");

    // Notifications
    await user.click(screen.getByRole("button", { name: /Notifications/i }));
    const badgeSwitch = screen.getByRole("switch", {
      name: /Show unread count badge/i,
    });
    await user.click(badgeSwitch);
    expect(useSettingsStore.getState().notifications.showUnreadBadge).toBe(
      false,
    );

    // Workspace
    await user.click(screen.getByRole("button", { name: /Workspace/i }));
    await user.click(screen.getByRole("button", { name: /^Monday$/i }));
    expect(useSettingsStore.getState().workspace.weekStartsOn).toBe("monday");

    // Agent
    await user.click(screen.getByRole("button", { name: /AI Assistant/i }));
    const bubbleSwitch = screen.getByRole("switch", {
      name: /Show floating assistant bubble/i,
    });
    await user.click(bubbleSwitch);
    expect(useSettingsStore.getState().agent.showFloatingBubble).toBe(false);
  });

  it("updates profile details and validates password confirmation inline", async () => {
    mockUpdateProfile.mockResolvedValueOnce({
      user: { name: "Minh Updated", email: "minh@orbit.test" },
    });
    const user = userEvent.setup();
    renderSettings("v2");

    const nameInput = screen.getByLabelText(/Full name/i);
    await user.clear(nameInput);
    await user.type(nameInput, "Minh Updated");
    await user.click(screen.getByRole("button", { name: /Save profile/i }));

    await waitFor(() => {
      expect(mockUpdateProfile).toHaveBeenCalledWith(
        expect.objectContaining({ name: "Minh Updated" }),
      );
    });

    // Password mismatch shows inline error without calling API
    await user.type(screen.getByLabelText(/Current password/i), "oldpass123");
    await user.type(screen.getByLabelText(/^New password$/i), "newpass123");
    await user.type(
      screen.getByLabelText(/Confirm new password/i),
      "different123",
    );
    await user.click(screen.getByRole("button", { name: /Update password/i }));

    expect(
      screen.getByText(/New password and confirmation must match/i),
    ).toBeInTheDocument();
    expect(mockChangePassword).not.toHaveBeenCalled();
  });

  it("enables browser push, toggles deadline & agent reply categories, and disables push in Settings", async () => {
    mockEnableBrowserPush.mockResolvedValueOnce({
      endpoint: "https://push.example/dev-1",
      prefs: { taskDeadlines: true, agentReplies: true },
    });
    mockUpdateBrowserPushPrefs.mockResolvedValueOnce({
      subscribed: true,
      prefs: { taskDeadlines: true, agentReplies: false },
    });
    mockDisableBrowserPush.mockResolvedValueOnce({
      endpoint: "https://push.example/dev-1",
      removed: true,
    });

    const user = userEvent.setup();
    renderSettings("v2");

    await user.click(screen.getByRole("button", { name: /Notifications/i }));

    const masterSwitch = await screen.findByRole("switch", {
      name: /Push notifications on this browser/i,
    });
    await waitFor(() => expect(masterSwitch).not.toBeDisabled());
    expect(masterSwitch).toHaveAttribute("aria-checked", "false");

    await user.click(masterSwitch);
    await waitFor(() => {
      expect(mockEnableBrowserPush).toHaveBeenCalledTimes(1);
    });
    expect(masterSwitch).toHaveAttribute("aria-checked", "true");

    const agentRepliesSwitch = screen.getByRole("switch", {
      name: /AI Agent reply completed/i,
    });
    await user.click(agentRepliesSwitch);
    await waitFor(() => {
      expect(mockUpdateBrowserPushPrefs).toHaveBeenCalledWith(
        "https://push.example/dev-1",
        { agentReplies: false },
      );
    });
    expect(agentRepliesSwitch).toHaveAttribute("aria-checked", "false");

    await user.click(masterSwitch);
    await waitFor(() => {
      expect(mockDisableBrowserPush).toHaveBeenCalledWith(
        "https://push.example/dev-1",
      );
    });
    expect(masterSwitch).toHaveAttribute("aria-checked", "false");
  });

  it("shows localized Vietnamese push settings and blocked permission hint", async () => {
    mockLoadBrowserPushState.mockResolvedValueOnce({
      status: "denied",
      permission: "denied",
      serverSupported: true,
      subscribed: false,
      endpoint: null,
      prefs: { taskDeadlines: true, agentReplies: true },
    });
    await i18n.changeLanguage("vi");

    const user = userEvent.setup();
    renderSettings("v1");

    await user.click(screen.getByRole("button", { name: /Thông báo/i }));
    const masterSwitch = await screen.findByRole("switch", {
      name: /Thông báo đẩy trên trình duyệt này/i,
    });
    expect(masterSwitch).toBeDisabled();
    expect(screen.getByText(/trình duyệt đang chặn/i)).toBeInTheDocument();
  });
});
