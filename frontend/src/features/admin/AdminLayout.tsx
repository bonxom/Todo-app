import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useMatches } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  BarChart3,
  BookOpen,
  HeartPulse,
  History,
  LayoutDashboard,
  Megaphone,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  UsersRound,
  X,
} from "lucide-react";
import OrbitMark from "@/shared/components/OrbitMark";
import { authService } from "@/shared/services/authService";
import { ApiError } from "@/shared/services/apiError";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminKeys } from "./api/adminKeys";
import {
  STAFF_CAPABILITIES,
  useCapabilities,
  type StaffCapability,
} from "./api/capabilities";
import { useSystemSkills } from "./api/systemSkills";
import {
  readReturnPath,
  rememberReturnPath,
  safePersonalPath,
} from "./returnPath";

type AdminSection = {
  key:
    | "overview"
    | "users"
    | "audit"
    | "usage"
    | "health"
    | "announcements"
    | "controls"
    | "systemSkills"
    | "staff"
    | "support";
  to: string;
  Icon: typeof LayoutDashboard;
  capability: StaffCapability;
};

const ADMIN_SECTIONS: AdminSection[] = [
  {
    key: "overview",
    to: "/admin",
    Icon: LayoutDashboard,
    capability: "overview.read",
  },
  {
    key: "users",
    to: "/admin/users",
    Icon: UsersRound,
    capability: "accounts.read",
  },
  {
    key: "audit",
    to: "/admin/audit",
    Icon: History,
    capability: "audit.read",
  },
  {
    key: "usage",
    to: "/admin/usage",
    Icon: BarChart3,
    capability: "usage.read",
  },
  {
    key: "health",
    to: "/admin/health",
    Icon: HeartPulse,
    capability: "health.read",
  },
  {
    key: "announcements",
    to: "/admin/announcements",
    Icon: Megaphone,
    capability: "announcements.read",
  },
  {
    key: "controls",
    to: "/admin/controls",
    Icon: SlidersHorizontal,
    capability: "controls.read",
  },
];

const SYSTEM_SKILLS_SECTION: AdminSection = {
  key: "systemSkills",
  to: "/admin/system-skills",
  Icon: BookOpen,
  capability: "skills.read",
};

const STAFF_SECTION: AdminSection = {
  key: "staff",
  to: "/admin/staff",
  Icon: UsersRound,
  capability: "staff.read",
};

const SUPPORT_SECTION: AdminSection = {
  key: "support",
  to: "/admin/support",
  Icon: ShieldCheck,
  capability: "support.read",
};

function isActiveSection(pathname: string, to: string): boolean {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (to === "/admin") return normalized === "/admin";
  return normalized === to || normalized.startsWith(`${to}/`);
}

type AdminGuardPhase = "checking" | "admin" | "forbidden" | "error";

function AdminPending() {
  const { t } = useTranslation("admin");
  return (
    <div
      className="v2-app flex min-h-dvh items-center justify-center p-6"
      role="status"
      aria-live="polite"
    >
      <p className="text-sm font-medium text-[var(--v2-muted)]">
        {t("checkingSession")}
      </p>
    </div>
  );
}

export function AdminGuard() {
  const isAuthReady = useAuthStore((state) => state.isAuthReady);
  const hasSession = useAuthStore((state) =>
    Boolean(state.token || state.refreshToken),
  );
  const actorId = useAuthStore(
    (state) => state.user?._id ?? state.user?.id ?? "",
  );
  const revision = useAuthStore((state) => state.sessionRevision);

  if (!isAuthReady || !hasSession) {
    return <AdminPending />;
  }

  return (
    <AdminSessionGuard
      key={`${actorId}:${revision}`}
      actorId={actorId}
      revision={revision}
    />
  );
}

function AdminSessionGuard({
  actorId,
  revision,
}: {
  actorId: string;
  revision: number;
}) {
  const { t } = useTranslation("admin");
  const location = useLocation();
  const queryClient = useQueryClient();
  const liveRole = useAuthStore((state) => state.user?.role);
  const [phase, setPhase] = useState<AdminGuardPhase>("checking");
  const requestSequence = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const evictActor = useCallback(() => {
    queryClient.removeQueries({
      queryKey: adminKeys.actor(actorId, revision),
    });
  }, [queryClient, actorId, revision]);

  const revalidate = useCallback(async () => {
    const sequence = ++requestSequence.current;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const isCurrent = () => {
      const state = useAuthStore.getState();
      const currentId = state.user?._id ?? state.user?.id ?? "";
      return (
        requestSequence.current === sequence &&
        !controller.signal.aborted &&
        currentId === actorId &&
        state.sessionRevision === revision
      );
    };
    await authService.getMe({ signal: controller.signal }).then(
      (me) => {
        if (!isCurrent()) return;
        const store = useAuthStore.getState();
        if (store.user) {
          store.syncUser({
            ...store.user,
            ...me,
            _id: me._id ?? me.id ?? store.user._id,
            id: me.id ?? me._id ?? store.user.id,
            role: me.role,
          });
        } else {
          store.syncUser(me);
        }
        if (me.role === "ADMIN") {
          setPhase("admin");
        } else {
          evictActor();
          setPhase("forbidden");
        }
      },
      (error) => {
        if (!isCurrent()) return;
        const candidate = error as {
          name?: string;
          code?: string;
          status?: number;
        } | null;
        if (
          candidate?.name === "AbortError" ||
          candidate?.name === "CanceledError" ||
          candidate?.code === "ERR_CANCELED"
        ) {
          return;
        }
        evictActor();
        const status =
          error instanceof ApiError ? error.status : candidate?.status;
        if (status === 401) {
          if (!isCurrent()) return;
          useAuthStore.getState().clearSession();
          return;
        }
        setPhase(status === 403 ? "forbidden" : "error");
      },
    );
  }, [actorId, revision, evictActor]);

  useEffect(() => {
    void revalidate();

    const handleFocus = () => {
      void revalidate();
    };
    const handleVisibility = () => {
      if (document.visibilityState !== "hidden") {
        void revalidate();
      }
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
      abortRef.current?.abort();
      requestSequence.current += 1;
    };
  }, [revalidate]);

  useEffect(() => {
    if (phase === "admin" && liveRole !== "ADMIN") {
      evictActor();
    }
  }, [phase, liveRole, evictActor]);

  const stateFrom = (location.state as { from?: unknown } | null)?.from;
  const returnTo =
    typeof stateFrom === "string"
      ? safePersonalPath(stateFrom)
      : readReturnPath(actorId);

  const effectivePhase: AdminGuardPhase =
    phase === "admin" && liveRole !== "ADMIN" ? "forbidden" : phase;

  if (effectivePhase === "checking") {
    return <AdminPending />;
  }

  if (effectivePhase === "forbidden") {
    return (
      <div className="v2-app flex min-h-dvh items-center justify-center p-6">
        <section
          role="alert"
          className="v2-glass-panel flex w-full max-w-md min-w-0 flex-col gap-3 p-6"
        >
          <h1 className="m-0 text-xl font-semibold text-[var(--v2-ink)]">
            {t("forbidden.title")}
          </h1>
          <p className="m-0 text-sm text-[var(--v2-muted)]">
            {t("forbidden.description")}
          </p>
          <Link
            to={returnTo}
            aria-label={t("forbidden.returnLabel")}
            className="v2-btn ui-focus-ring inline-flex min-h-11 w-fit items-center gap-1.5 [text-decoration:none]"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{t("backToOrbit")}</span>
          </Link>
        </section>
      </div>
    );
  }

  if (effectivePhase === "error") {
    return (
      <div className="v2-app flex min-h-dvh items-center justify-center p-6">
        <section
          role="alert"
          className="v2-glass-panel flex w-full max-w-md min-w-0 flex-col gap-3 p-6"
        >
          <h1 className="m-0 text-xl font-semibold text-[var(--v2-ink)]">
            {t("sessionError.title")}
          </h1>
          <p className="m-0 text-sm text-[var(--v2-muted)]">
            {t("sessionError.description")}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="v2-btn v2-btn-primary ui-focus-ring min-h-11"
              onClick={() => {
                setPhase("checking");
                void revalidate();
              }}
            >
              {t("sessionError.retry")}
            </button>
            <Link
              to={returnTo}
              aria-label={t("sessionError.returnLabel")}
              className="v2-btn ui-focus-ring inline-flex min-h-11 items-center gap-1.5 [text-decoration:none]"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>{t("backToOrbit")}</span>
            </Link>
          </div>
        </section>
      </div>
    );
  }

  return <AdminLayout />;
}

export function AdminLayout() {
  const actorId = useAuthStore(
    (state) => state.user?._id ?? state.user?.id ?? "",
  );
  const revision = useAuthStore((state) => state.sessionRevision);
  const role = useAuthStore((state) => state.user?.role);
  const location = useLocation();
  const stateFrom = (location.state as { from?: unknown } | null)?.from;

  if (role !== "ADMIN") return null;

  return (
    <AdminShell
      key={`${actorId}:${revision}`}
      actorId={actorId}
      stateFrom={stateFrom}
    />
  );
}

function AdminNavLink({
  to,
  Icon,
  label,
  pathname,
  onNavigate,
}: {
  to: string;
  Icon: typeof LayoutDashboard;
  label: string;
  pathname: string;
  onNavigate: () => void;
}) {
  const active = isActiveSection(pathname, to);
  return (
    <Link
      to={to}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      data-active={active ? "true" : "false"}
      className={`flex min-h-11 min-w-0 items-center gap-3 rounded-[var(--v2-radius-control)] border px-3 py-2 text-sm font-semibold [text-decoration:none] transition-colors duration-150 ${
        active
          ? "border-[var(--v2-glass-border)] bg-[var(--v2-shell-fill)] text-[var(--v2-accent)]"
          : "border-transparent text-[var(--v2-ink)] hover:bg-[var(--v2-shell-fill)]"
      }`}
    >
      <Icon
        size={18}
        strokeWidth={1.8}
        aria-hidden="true"
        className="shrink-0"
      />
      <span className="min-w-0 truncate">{label}</span>
    </Link>
  );
}

function SystemSkillsNavItem({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate: () => void;
}) {
  const { t } = useTranslation("admin");
  const query = useSystemSkills();
  if (!query.isSuccess) return null;
  return (
    <AdminNavLink
      to={SYSTEM_SKILLS_SECTION.to}
      Icon={SYSTEM_SKILLS_SECTION.Icon}
      label={t("systemSkills.title")}
      pathname={pathname}
      onNavigate={onNavigate}
    />
  );
}

function AdminShell({
  actorId,
  stateFrom,
}: {
  actorId: string;
  stateFrom: unknown;
}) {
  const { t } = useTranslation("admin");
  const { t: tSupport } = useTranslation("support");
  const location = useLocation();
  const [initialFrom] = useState(() =>
    typeof stateFrom === "string" ? safePersonalPath(stateFrom) : null,
  );
  const [returnTo] = useState(() => initialFrom ?? readReturnPath(actorId));
  const [openMenuPath, setOpenMenuPath] = useState<string | null>(null);

  useEffect(() => {
    if (initialFrom) {
      rememberReturnPath(actorId, initialFrom);
    }
  }, [actorId, initialFrom]);

  const matches = useMatches();
  const capabilitiesQuery = useCapabilities();
  const access = capabilitiesQuery.data;
  const effectiveCapabilities: readonly StaffCapability[] = access
    ? access.recovery
      ? STAFF_CAPABILITIES
      : STAFF_CAPABILITIES.filter((capability) =>
          access.capabilities.includes(capability),
        )
    : [];
  const can = (capability: StaffCapability) =>
    effectiveCapabilities.includes(capability);
  const outletKey = effectiveCapabilities.join(",");
  const routeCapability = [...matches]
    .reverse()
    .map(
      (match) =>
        (match.handle as { capability?: StaffCapability } | undefined)
          ?.capability,
    )
    .find((capability): capability is StaffCapability => Boolean(capability));
  const sections = [
    ...ADMIN_SECTIONS,
    SYSTEM_SKILLS_SECTION,
    STAFF_SECTION,
    SUPPORT_SECTION,
  ].filter((section) => can(section.capability));

  const pathname = location.pathname.replace(/\/+$/, "") || "/";
  const menuOpen = openMenuPath === pathname;
  const activeSection = sections.find((section) =>
    isActiveSection(pathname, section.to),
  );
  const capabilitiesPending =
    capabilitiesQuery.isPending && !capabilitiesQuery.isError;
  const sectionAllowed = Boolean(
    access &&
    !capabilitiesQuery.isError &&
    routeCapability &&
    can(routeCapability),
  );

  const renderDenied = () => (
    <section
      role="alert"
      className="v2-glass-panel flex w-full max-w-md min-w-0 flex-col gap-3 p-6"
    >
      <h1 className="m-0 text-xl font-semibold text-[var(--v2-ink)]">
        {t("staff.noAccess")}
      </h1>
      <Link
        to={returnTo}
        aria-label={t("forbidden.returnLabel")}
        className="v2-btn ui-focus-ring inline-flex min-h-11 w-fit items-center gap-1.5 [text-decoration:none]"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>{t("backToOrbit")}</span>
      </Link>
    </section>
  );

  const renderLinks = () =>
    sections.map(({ key, to, Icon }) => {
      if (key === "systemSkills") {
        return (
          <SystemSkillsNavItem
            key={key}
            pathname={pathname}
            onNavigate={() => setOpenMenuPath(null)}
          />
        );
      }
      return (
        <AdminNavLink
          key={key}
          to={to}
          Icon={Icon}
          label={
            key === "staff"
              ? t("staff.title")
              : key === "support"
                ? tSupport("title")
                : t(`navigation.${key}`)
          }
          pathname={pathname}
          onNavigate={() => setOpenMenuPath(null)}
        />
      );
    });

  return (
    <div
      className="v2-app min-h-dvh"
      data-ui-version="v2"
      data-testid="admin-layout"
    >
      <div className="mx-auto flex min-h-[calc(100dvh-44px)] w-full max-w-[1440px] min-w-0 flex-col gap-4 lg:flex-row lg:items-start">
        <aside className="v2-glass-panel hidden w-[232px] shrink-0 flex-col gap-4 p-4 lg:sticky lg:top-[22px] lg:flex lg:max-h-[calc(100dvh-44px)] lg:overflow-y-auto">
          <div className="flex min-w-0 items-center gap-2.5 px-1 py-1">
            <OrbitMark className="h-8 w-8 shrink-0" />
            <span className="text-lg font-semibold tracking-[-1px] text-[var(--v2-ink)]">
              Orbit
            </span>
            <span className="ml-auto rounded-full border border-[var(--v2-border)] px-2 py-0.5 text-[10px] font-semibold tracking-[0.08em] text-[var(--v2-muted)]">
              {t("badge")}
            </span>
          </div>
          <nav
            aria-label={t("navigation.label")}
            className="flex min-w-0 flex-col gap-1"
          >
            {renderLinks()}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <header className="v2-glass-panel flex min-w-0 flex-wrap items-center gap-2 p-3 sm:gap-3 sm:p-4">
            <Link
              to={returnTo}
              className="v2-btn ui-focus-ring inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 px-3 text-[13px] [text-decoration:none]"
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>{t("backToOrbit")}</span>
            </Link>
            <span className="min-w-0 truncate text-base font-semibold tracking-tight text-[var(--v2-ink)] sm:text-lg">
              {t("title")}
            </span>
            <span className="ml-auto inline-flex lg:hidden">
              <button
                type="button"
                className="v2-btn ui-focus-ring inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 px-3"
                aria-expanded={menuOpen}
                aria-haspopup="true"
                aria-controls="admin-mobile-nav"
                aria-label={
                  menuOpen ? t("navigation.close") : t("navigation.menu")
                }
                onClick={() =>
                  setOpenMenuPath((open) =>
                    open === pathname ? null : pathname,
                  )
                }
              >
                {menuOpen ? (
                  <X size={18} aria-hidden="true" />
                ) : (
                  <Menu size={18} aria-hidden="true" />
                )}
              </button>
            </span>
          </header>

          {menuOpen && (
            <nav
              id="admin-mobile-nav"
              aria-label={t("navigation.label")}
              className="v2-glass-panel flex max-h-[70dvh] min-w-0 flex-col gap-1 overflow-y-auto p-2 lg:hidden"
            >
              {renderLinks()}
            </nav>
          )}

          <div
            role="region"
            aria-label={
              activeSection
                ? activeSection.key === "systemSkills"
                  ? t("systemSkills.title")
                  : activeSection.key === "staff"
                    ? t("staff.title")
                    : activeSection.key === "support"
                      ? tSupport("title")
                      : t(`navigation.${activeSection.key}`)
                : t("title")
            }
            className="min-w-0 flex-1"
          >
            {capabilitiesPending ? (
              <div role="status" aria-live="polite" className="p-4 text-sm">
                {t("checkingSession")}
              </div>
            ) : sectionAllowed ? (
              <Outlet key={outletKey} />
            ) : (
              renderDenied()
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default AdminLayout;
