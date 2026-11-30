import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { Outlet } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Moon, Sun } from "lucide-react";
import RoutePendingIndicator from "@/app/RoutePendingIndicator";
import { AgentSessionProvider } from "@/features/agent/AgentSessionProvider";
import VersionSwitcher from "@/shared/components/VersionSwitcher";
import { setLanguage } from "@/shared/i18n";
import { useTheme } from "@/shared/theme/theme";
import { useSettingsStore } from "@/stores/useSettingsStore";
import V2Sidebar from "../components/V2Sidebar";
import V2Topbar from "../components/V2Topbar";
import V2Dialog from "../components/V2Dialog";
import V2AgentChatBubble from "../components/V2AgentChatBubble";
import V2MobileBottomNav from "../components/V2MobileBottomNav";
import { useMobileViewport } from "../hooks/useMobileViewport";

const DESKTOP_MEDIA_QUERY = "(min-width: 1024px)";
const MOBILE_NAV_MEDIA_QUERY = "(max-width: 1023px)";

function readIsMobileNav(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia(MOBILE_NAV_MEDIA_QUERY).matches;
}

export default function V2Layout() {
  const { t, i18n } = useTranslation(["v2", "common"]);
  const { theme, setTheme } = useTheme();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isMobileNav, setIsMobileNav] = useState(readIsMobileNav);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [isSidebarFocused, setIsSidebarFocused] = useState(false);
  const [assistantTarget, setAssistantTarget] = useState<HTMLDivElement | null>(
    null,
  );
  const [dock, setDock] = useState({ open: false, width: 420 });
  const showFloatingBubble = useSettingsStore(
    (state) => state.agent.showFloatingBubble,
  );
  const handleDockChange = useCallback(
    (open: boolean, width: number) => setDock({ open, width }),
    [],
  );

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return undefined;
    }
    const desktopQuery = window.matchMedia(DESKTOP_MEDIA_QUERY);
    const mobileQuery = window.matchMedia(MOBILE_NAV_MEDIA_QUERY);
    const syncDesktop = (event: MediaQueryListEvent | MediaQueryList) => {
      setIsSidebarHovered(false);
      setIsSidebarFocused(false);
      if (event.matches) {
        setIsDrawerOpen(false);
      }
    };
    const syncMobile = (event: MediaQueryListEvent | MediaQueryList) => {
      setIsMobileNav(event.matches);
    };
    syncMobile(mobileQuery);
    desktopQuery.addEventListener("change", syncDesktop);
    mobileQuery.addEventListener("change", syncMobile);
    return () => {
      desktopQuery.removeEventListener("change", syncDesktop);
      mobileQuery.removeEventListener("change", syncMobile);
    };
  }, []);

  const sidebarCollapsed = !(isSidebarHovered || isSidebarFocused);
  const isDockActive = showFloatingBubble && dock.open;
  const isDark = theme === "dark";
  const isVi = i18n.resolvedLanguage === "vi";
  const { isKeyboardOpen, viewportHeight } = useMobileViewport(isMobileNav);

  return (
    <AgentSessionProvider>
      <div
        className="v2-app"
        data-ui-version="v2"
        data-dock={isDockActive ? "open" : "closed"}
        data-keyboard-open={isKeyboardOpen ? "true" : "false"}
        data-testid="v2-layout"
        style={
          {
            "--v2-dock-width": `${dock.width}px`,
            ...(viewportHeight !== null
              ? { "--v2-viewport-height": `${viewportHeight}px` }
              : {}),
          } as CSSProperties
        }
      >
        <a
          href="#v2-main-content"
          className="v2-skip-link fixed left-[24px] top-[-100px] z-2200 p-[12px_20px] [background:var(--v2-surface-solid)] rounded-[12px] [&:focus]:top-[12px]"
        >
          {t("v2:skipToMain")}
        </a>
        <RoutePendingIndicator />

        <div className="v2-shell-container flex items-start mx-auto">
          {/* Desktop Sidebar */}
          <div
            className="v2-sidebar-desktop [display:none] sticky [@media(min-width:1024px)]:block"
            data-collapsed={sidebarCollapsed ? "true" : "false"}
          >
            <V2Sidebar
              collapsed={sidebarCollapsed}
              onHoverChange={setIsSidebarHovered}
              onFocusChange={setIsSidebarFocused}
            />
          </div>

          {/* Mobile Navigation Drawer */}
          <V2Dialog
            open={isDrawerOpen}
            title={t("v2:orbitV2")}
            onClose={() => setIsDrawerOpen(false)}
            className="max-w-xs p-4"
          >
            <div
              data-testid="v2-drawer-utilities"
              aria-label={t("v2:quickPreferences")}
              className="mb-3 flex flex-wrap items-center gap-2 border-b border-[var(--v2-border)] pb-3 md:hidden"
            >
              <button
                type="button"
                onClick={() => void setLanguage(isVi ? "en" : "vi")}
                className="v2-btn min-h-[40px] px-3 py-1.5 text-xs font-semibold"
                aria-label={t("common:language")}
              >
                {isVi ? "EN" : "VI"}
              </button>
              <button
                type="button"
                onClick={() => setTheme(isDark ? "light" : "dark")}
                className="v2-btn min-h-[40px] px-3 py-1.5 text-xs font-semibold"
                aria-label={t(
                  isDark ? "common:theme.light" : "common:theme.dark",
                )}
              >
                {isDark ? (
                  <Sun size={16} aria-hidden="true" />
                ) : (
                  <Moon size={16} aria-hidden="true" />
                )}
              </button>
              <VersionSwitcher className="v2-btn min-h-[40px] px-3 py-1.5 text-xs font-semibold" />
            </div>
            <V2Sidebar onNavigate={() => setIsDrawerOpen(false)} />
          </V2Dialog>

          {/* Main Content Area */}
          <div className="v2-main-area flex-1 min-w-[0] [transition:margin-right_160ms_ease] [@media(prefers-reduced-motion:reduce)]:[transition:none]">
            <V2Topbar
              onOpenNavigation={() => setIsDrawerOpen(true)}
              assistantSlotRef={setAssistantTarget}
            />
            <main
              id="v2-main-content"
              className="v2-content-wrapper m-auto min-w-[0] [container-type:inline-size] [container-name:workspace]"
              tabIndex={-1}
            >
              <Outlet />
            </main>
          </div>
        </div>

        {isMobileNav && !isKeyboardOpen && <V2MobileBottomNav />}

        {showFloatingBubble && (
          <V2AgentChatBubble
            onDockChange={handleDockChange}
            triggerContainer={assistantTarget}
          />
        )}
      </div>
    </AgentSessionProvider>
  );
}
