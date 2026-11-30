import { describe, it, expect, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import V2Layout from "../layouts/V2Layout";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/useAuthStore";
import i18n from "@/shared/i18n";

const mockLogoutMutateAsync = vi.fn();

vi.mock("@/features/auth/api/authMutations", () => ({
  useLogoutMutation: () => ({
    mutateAsync: mockLogoutMutateAsync,
  }),
}));

function renderLayout() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  const router = createMemoryRouter(
    [
      {
        path: "/v2",
        element: <V2Layout />,
        children: [
          {
            path: "dashboard",
            element: (
              <div data-testid="dashboard-content">
                Dashboard Content
                <textarea aria-label="Message" />
              </div>
            ),
          },
        ],
      },
      {
        path: "/",
        element: <div data-testid="landing-page">Landing</div>,
      },
    ],
    { initialEntries: ["/v2/dashboard"] },
  );

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

describe("V2Layout shell", () => {
  beforeEach(async () => {
    localStorage.clear();
    vi.clearAllMocks();
    await i18n.changeLanguage("en");
    useAuthStore.getState().setSession({ accessToken: "test-token" });
    useAuthStore.getState().setAuthReady(true);
  });

  it("renders skip link, landmarks, and content outlet", () => {
    renderLayout();

    const skipLink = screen.getByText(/Skip to main content/i);
    expect(skipLink).toBeInTheDocument();
    expect(skipLink).toHaveAttribute("href", "#v2-main-content");

    expect(screen.getByTestId("v2-layout")).toHaveAttribute(
      "data-ui-version",
      "v2",
    );
    expect(screen.getByTestId("dashboard-content")).toBeInTheDocument();
  });

  it("renders version switcher with 'Back to V1'", () => {
    renderLayout();

    const switchers = screen.getAllByRole("button", { name: /Back to V1/i });
    expect(switchers.length).toBeGreaterThan(0);
  });

  it("keeps navigation within implemented V2 pages", () => {
    renderLayout();

    const v2Hrefs = screen
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"))
      .filter((href): href is string => Boolean(href?.startsWith("/v2")));
    expect(v2Hrefs).toEqual(
      expect.arrayContaining(["/v2/dashboard", "/v2/agents", "/v2/calendar"]),
    );
    expect(screen.queryByText("V1")).not.toBeInTheDocument();
    for (const link of screen.getAllByRole("link")) {
      expect(link.getAttribute("href")).toMatch(/^(#|\/v2)/);
    }
  });

  it("invokes logout mutation and navigates to '/' on Sign out", async () => {
    mockLogoutMutateAsync.mockResolvedValueOnce({});
    const user = userEvent.setup();
    renderLayout();

    const signOutBtn = screen.getByRole("button", { name: /Sign out/i });
    await user.click(signOutBtn);

    await waitFor(() => {
      expect(mockLogoutMutateAsync).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("landing-page")).toBeInTheDocument();
    });
  });

  it("toggles language between EN and VI", async () => {
    const user = userEvent.setup();
    renderLayout();

    const langBtn = screen.getByRole("button", { name: /Language/i });
    expect(langBtn).toHaveTextContent("VI");

    await user.click(langBtn);

    await waitFor(() => {
      expect(i18n.language).toMatch(/vi/);
    });
  });

  it("toggles theme between light and dark", async () => {
    const user = userEvent.setup();
    renderLayout();

    const themeBtn = screen.getByRole("button", { name: /dark|light/i });
    await user.click(themeBtn);

    const theme = document.documentElement.getAttribute("data-theme");
    expect(theme === "dark" || theme === "light").toBe(true);
  });

  it("opens mobile navigation drawer and closes on Escape", async () => {
    const user = userEvent.setup();
    renderLayout();

    // Drawer is closed initially
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // Click mobile menu button
    const menuBtn = screen.getByRole("button", {
      name: /Open navigation menu/i,
    });
    await user.click(menuBtn);

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();

    // Press Escape
    await user.keyboard("{Escape}");

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("renders a 5-tab bottom navigation bar and drawer utilities on mobile viewports", async () => {
    const originalMatchMedia = window.matchMedia;
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 1023px)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    try {
      const user = userEvent.setup();
      renderLayout();

      const bottomNav = screen.getByTestId("v2-mobile-bottom-nav");
      expect(bottomNav).toBeInTheDocument();
      const navLinks = bottomNav.querySelectorAll("a");
      expect(navLinks).toHaveLength(5);
      expect(bottomNav.querySelector('a[aria-current="page"]')).toHaveAttribute(
        "href",
        "/v2/dashboard",
      );

      // Mobile drawer surfaces quick utilities (language, theme, version switcher).
      await user.click(
        screen.getByRole("button", { name: /Open navigation menu/i }),
      );
      const dialog = await screen.findByRole("dialog");
      expect(
        dialog.querySelector('[data-testid="v2-drawer-utilities"]'),
      ).toBeInTheDocument();
    } finally {
      vi.stubGlobal("matchMedia", originalMatchMedia);
    }
  });

  it("hides mobile bottom navigation while a text input is focused and restores it on blur or keyboard dismiss", async () => {
    const originalMatchMedia = window.matchMedia;
    const originalVisualViewport = window.visualViewport;
    const listeners = new Map<string, Set<EventListener>>();
    const mockViewport = {
      height: 844,
      width: 390,
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
      addEventListener: (type: string, listener: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(listener);
      },
      removeEventListener: (type: string, listener: EventListener) => {
        listeners.get(type)?.delete(listener);
      },
      dispatchResize: (nextHeight: number) => {
        mockViewport.height = nextHeight;
        for (const fn of listeners.get("resize") ?? []) {
          fn(new Event("resize"));
        }
      },
    };
    vi.stubGlobal(
      "matchMedia",
      vi.fn((query: string) => ({
        matches: query === "(max-width: 1023px)",
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    );
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: mockViewport,
    });

    try {
      renderLayout();
      const layout = screen.getByTestId("v2-layout");
      const textarea = screen.getByRole("textbox", { name: "Message" });

      expect(layout).toHaveAttribute("data-keyboard-open", "false");
      expect(screen.getByTestId("v2-mobile-bottom-nav")).toBeInTheDocument();

      // Focus textarea -> keyboard opens and bottom nav hides
      fireEvent.focusIn(textarea);
      await waitFor(() => {
        expect(layout).toHaveAttribute("data-keyboard-open", "true");
        expect(
          screen.queryByTestId("v2-mobile-bottom-nav"),
        ).not.toBeInTheDocument();
      });

      // Viewport shrinks for soft keyboard, then expands back without blur (Android back/chevron dismiss)
      mockViewport.dispatchResize(430);
      expect(layout).toHaveAttribute("data-keyboard-open", "true");

      mockViewport.dispatchResize(844);
      await waitFor(() => {
        expect(layout).toHaveAttribute("data-keyboard-open", "false");
        expect(screen.getByTestId("v2-mobile-bottom-nav")).toBeInTheDocument();
      });

      // Tapping focused input again re-opens keyboard state
      fireEvent.pointerDown(textarea);
      await waitFor(() => {
        expect(layout).toHaveAttribute("data-keyboard-open", "true");
        expect(
          screen.queryByTestId("v2-mobile-bottom-nav"),
        ).not.toBeInTheDocument();
      });

      // Blur restores bottom navigation
      fireEvent.focusOut(textarea, { relatedTarget: document.body });
      await waitFor(() => {
        expect(layout).toHaveAttribute("data-keyboard-open", "false");
        expect(screen.getByTestId("v2-mobile-bottom-nav")).toBeInTheDocument();
      });
    } finally {
      vi.stubGlobal("matchMedia", originalMatchMedia);
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: originalVisualViewport,
      });
    }
  });

  it("renders user avatar settings link next to Sign out in V2Sidebar", () => {
    useAuthStore.getState().setSession({
      accessToken: "test-token",
      user: {
        _id: "u1",
        id: "u1",
        name: "Alice Orbit",
        email: "alice@orbit.test",
        role: "USER",
        avatarUrl: "",
      },
    });
    renderLayout();

    const settingsLink = screen.getByTestId("v2-sidebar-profile-link");
    expect(settingsLink).toHaveAttribute("href", "/v2/settings");
    expect(settingsLink).toHaveTextContent("Alice Orbit");

    const footer = settingsLink.closest("[data-testid='v2-sidebar-footer']");
    expect(footer).toBeInTheDocument();
    expect(
      footer?.querySelector('button[aria-label="Sign out"]'),
    ).toBeInTheDocument();
  });

  it("defaults desktop sidebar to collapsed and expands on hover / collapses on leave like V1", () => {
    renderLayout();

    const desktopSidebar = document.querySelector(
      ".v2-sidebar-desktop",
    ) as HTMLElement;
    const aside = desktopSidebar.querySelector(
      "aside.v2-navigation",
    ) as HTMLElement;
    expect(desktopSidebar).toHaveAttribute("data-collapsed", "true");
    expect(aside).toHaveAttribute("data-collapsed", "true");
    // Navigation links remain accessible by name even while collapsed
    expect(screen.getByRole("link", { name: "Dashboard" })).toBeInTheDocument();

    // Touch pointer enter must not stick expanded (emulate native pointerover/mouseover with pointerType="touch")
    const touchEnter = new MouseEvent("pointerover", { bubbles: true });
    Object.defineProperty(touchEnter, "pointerType", { value: "touch" });
    aside.dispatchEvent(touchEnter);
    expect(desktopSidebar).toHaveAttribute("data-collapsed", "true");

    // Mouse hover expands sidebar
    fireEvent.pointerEnter(aside, { pointerType: "mouse" });
    expect(desktopSidebar).toHaveAttribute("data-collapsed", "false");
    expect(aside).toHaveAttribute("data-collapsed", "false");

    // Leaving sidebar collapses it back
    fireEvent.pointerLeave(aside);
    expect(desktopSidebar).toHaveAttribute("data-collapsed", "true");
    expect(aside).toHaveAttribute("data-collapsed", "true");
  });

  it("expands desktop sidebar on keyboard focus-visible and collapses on blur outside", async () => {
    const user = userEvent.setup();
    renderLayout();

    const desktopSidebar = document.querySelector(
      ".v2-sidebar-desktop",
    ) as HTMLElement;
    const aside = desktopSidebar.querySelector(
      "aside.v2-navigation",
    ) as HTMLElement;
    expect(desktopSidebar).toHaveAttribute("data-collapsed", "true");

    const dashboardLink = aside.querySelector(
      'a[href="/v2/dashboard"]',
    ) as HTMLElement;
    // Move focus via keyboard so :focus-visible matches
    await user.tab();
    dashboardLink.focus();
    fireEvent.focus(dashboardLink);
    expect(desktopSidebar).toHaveAttribute("data-collapsed", "false");

    fireEvent.blur(aside, { relatedTarget: document.body });
    expect(desktopSidebar).toHaveAttribute("data-collapsed", "true");
  });
});
