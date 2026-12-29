import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Sidebar, {
  DESKTOP_BREAKPOINT,
  drawerWidthCollapsed,
  drawerWidthExpanded,
} from "../components/Sidebar";
import Topbar from "../components/Topbar";
import PlatformAnnouncement from "../components/PlatformAnnouncement";

const TOPBAR_HEIGHT = 64;

/**
 * @param {{ children?: import('react').ReactNode, assistant?: import('react').ReactNode }} props
 */
const MainLayout = ({ children = null, assistant = null }) => {
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === "undefined") {
      return true;
    }

    return window.innerWidth >= DESKTOP_BREAKPOINT;
  });
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [isSidebarFocused, setIsSidebarFocused] = useState(false);
  const isSidebarExpanded = isDesktop && (isSidebarHovered || isSidebarFocused);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      return undefined;
    }

    const mediaQuery = window.matchMedia(
      `(min-width: ${DESKTOP_BREAKPOINT}px)`,
    );
    const syncViewport = (event) => {
      setIsDesktop(event.matches);
      setIsSidebarHovered(false);
      setIsSidebarFocused(false);
      if (event.matches) {
        setIsSidebarOpen(false);
      }
    };

    syncViewport(mediaQuery);
    mediaQuery.addEventListener("change", syncViewport);

    return () => {
      mediaQuery.removeEventListener("change", syncViewport);
    };
  }, []);

  const sidebarWidth = isDesktop
    ? isSidebarExpanded
      ? drawerWidthExpanded
      : drawerWidthCollapsed
    : 0;

  const location = useLocation();
  const isAgentRoute = location.pathname.startsWith("/agent");

  return (
    <div
      className="ui-workspace-layout
        [--assistant-dock-width:min(_50vw,var(--assistant-dock-preferred-width,clamp(22rem,32vw,30rem))_)]
        [@media(min-width:1024px)]:[&:has(_.ui-assistant-presence[data-open=true]_.ui-assistant-panel--docked_)_>_.ui-main-shell]:mr-[var(--assistant-dock-width)]"
      style={{
        "--sidebar-w": `${sidebarWidth}px`,
        "--topbar-base-height": `${TOPBAR_HEIGHT}px`,
      }}
    >
      <Sidebar
        isDesktop={isDesktop}
        isExpanded={isSidebarExpanded}
        isOpen={isDesktop || isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        onHoverChange={setIsSidebarHovered}
        onFocusChange={setIsSidebarFocused}
      />

      <Topbar
        isDesktop={isDesktop}
        onOpenSidebar={() => setIsSidebarOpen(true)}
      />

      <main
        className="ui-main-shell ui-depth-canvas min-h-screen [transition:margin-left_220ms_ease] [@media(max-width:1023px)]:[transition:none]"
        style={{
          marginLeft: isDesktop ? "var(--sidebar-w)" : 0,
          paddingTop: "var(--topbar-height)",
        }}
      >
        <div className="ui-main-content p-[clamp(1rem,2.2vw,1.5rem)] min-w-[0]">
          <PlatformAnnouncement />
          {children || <Outlet />}
        </div>
      </main>
      {!isAgentRoute && assistant}
    </div>
  );
};

export default MainLayout;
