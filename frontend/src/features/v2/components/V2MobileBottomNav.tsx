import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  BotMessageSquare,
  CalendarDays,
  ChartNoAxesCombined,
  LayoutDashboard,
  Settings,
} from "lucide-react";

const MOBILE_NAV_ITEMS = [
  { to: "/v2/dashboard", label: "mobileDashboard", Icon: LayoutDashboard },
  { to: "/v2/calendar", label: "calendar", Icon: CalendarDays },
  { to: "/v2/agents", label: "agents", Icon: BotMessageSquare },
  { to: "/v2/statistics", label: "statistics", Icon: ChartNoAxesCombined },
  { to: "/v2/settings", label: "settingsTitle", Icon: Settings },
] as const;

export default function V2MobileBottomNav() {
  const { t } = useTranslation("v2");
  const location = useLocation();

  const activeTo = MOBILE_NAV_ITEMS.reduce<string | null>((active, item) => {
    if (!location.pathname.startsWith(item.to)) return active;
    if (active && active.length >= item.to.length) return active;
    return item.to;
  }, null);

  return (
    <nav
      data-testid="v2-mobile-bottom-nav"
      aria-label={t("mobileNavigation")}
      className="v2-mobile-bottom-nav fixed inset-x-[10px] bottom-[max(10px,env(safe-area-inset-bottom))] z-40 grid grid-cols-5 items-center gap-[2px] rounded-[22px] [border:1px_solid_var(--v2-glass-border)] p-[5px_6px] lg:hidden"
    >
      {MOBILE_NAV_ITEMS.map(({ to, label, Icon }) => {
        const isActive = activeTo === to;
        const labelText = t(label);
        return (
          <Link
            key={to}
            to={to}
            data-active={isActive}
            aria-current={isActive ? "page" : undefined}
            className={`v2-mobile-bottom-item flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-[3px] rounded-[16px] px-[2px] py-[5px] [text-decoration:none] motion-safe:transition-colors ${
              isActive
                ? "text-[var(--v2-accent)] [background:color-mix(in_srgb,var(--v2-accent)_13%,transparent)] font-semibold"
                : "text-[var(--v2-muted)] hover:text-[var(--v2-ink)] font-medium"
            }`}
          >
            <Icon
              size={20}
              strokeWidth={isActive ? 2.1 : 1.75}
              aria-hidden="true"
              className="shrink-0"
            />
            <span className="max-w-full truncate text-[10px] leading-tight">
              {labelText}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}
