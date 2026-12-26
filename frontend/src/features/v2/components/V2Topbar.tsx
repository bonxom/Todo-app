import type { Ref } from "react";
import NotificationBell from "@/features/notifications/components/NotificationBell";
import { useTranslation } from "react-i18next";
import { matchPath, useLocation } from "react-router-dom";
import { ChevronRight, Sun, Moon } from "lucide-react";
import { getLocale, setLanguage } from "@/shared/i18n";
import { useTheme } from "@/shared/theme/theme";
import VersionSwitcher from "@/shared/components/VersionSwitcher";

const sectionLabels: Readonly<Record<string, string>> = {
  "/v2/dashboard": "dashboard",
  "/v2/calendar": "calendar",
  "/v2/statistics": "statistics",
  "/v2/notifications": "common:notifications.title",
  "/v2/settings": "settingsTitle",
  "/v2/agents": "agents",
  "/v2/agents/skills": "skillsTab",
};

export interface V2TopbarProps {
  assistantSlotRef?: Ref<HTMLDivElement>;
}

export default function V2Topbar({ assistantSlotRef }: V2TopbarProps) {
  const { t, i18n } = useTranslation(["v2", "common"]);
  const { theme, setTheme } = useTheme();
  const { pathname } = useLocation();
  const sectionTitle = t(
    sectionLabels[pathname.replace(/\/+$/, "").toLowerCase()] ??
      (matchPath("/v2/agents/skills/:skillId", pathname)
        ? "skillsTab"
        : "notFoundTitle"),
  );

  const isDark = theme === "dark";
  const formattedDate = new Intl.DateTimeFormat(getLocale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date());

  const isVi = i18n.resolvedLanguage === "vi";

  return (
    <header
      className="v2-topbar rounded-[var(--v2-radius-card)] items-center justify-between relative z-5
      [@media(max-width:767px)]:rounded-[20px] [@media(max-width:767px)]:flex-nowrap [@media(max-width:767px)]:gap-[8px]
      [@media(forced-colors:active)]:text-[CanvasText] [&::before]:absolute [&::before]:top-[0]
      [&::before]:left-[4%] [&::before]:right-[4%] [&::before]:h-[1px] [&::before]:pointer-events-none
      [&_>_div:first-child_>_div_>_p:first-child]:items-center"
    >
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <div className="min-w-0 text-left">
          <p className="truncate text-base sm:text-lg font-semibold text-[var(--v2-ink)] leading-tight">
            <span className="v2-breadcrumb-root inline-flex items-center gap-[8px] text-[var(--v2-muted)] [font-weight:400] [@media(max-width:767px)]:[display:none]">
              Orbit <ChevronRight size={14} aria-hidden="true" />
            </span>
            {sectionTitle}
          </p>
          <p className="truncate text-xs text-[var(--v2-muted)] font-normal">
            {formattedDate}
          </p>
        </div>
      </div>

      <div className="v2-topbar-actions flex shrink-0 items-center ml-auto flex-wrap [@media(max-width:767px)]:flex-nowrap">
        <div className="v2-topbar-utilities flex items-center gap-[10px] [@media(max-width:767px)]:hidden">
          {/* Language switch */}
          <button
            type="button"
            onClick={() => void setLanguage(isVi ? "en" : "vi")}
            className="v2-btn px-2.5 py-1 text-xs font-semibold"
            aria-label={t("common:language")}
          >
            {isVi ? "EN" : "VI"}
          </button>

          {/* Theme toggle */}
          <button
            type="button"
            onClick={() => setTheme(isDark ? "light" : "dark")}
            className="v2-btn p-2 min-h-0"
            aria-label={t(isDark ? "common:theme.light" : "common:theme.dark")}
          >
            {isDark ? (
              <Sun size={17} aria-hidden="true" />
            ) : (
              <Moon size={17} aria-hidden="true" />
            )}
          </button>

          {/* Version Switcher */}
          <VersionSwitcher className="v2-btn font-semibold text-xs sm:text-sm" />
        </div>
        <div className="v2-topbar-primary flex items-center gap-[10px] [@media(max-width:767px)]:gap-[8px]">
          <div ref={assistantSlotRef} className="v2-assistant-slot flex" />
          <NotificationBell version="v2" />
        </div>
      </div>
    </header>
  );
}
