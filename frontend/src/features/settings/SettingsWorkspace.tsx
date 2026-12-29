import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { RotateCcw } from "lucide-react";
import { useSettingsStore } from "@/stores/useSettingsStore";
import { DEFAULT_V2_PALETTE, setV2Palette } from "@/shared/theme/v2Palettes";
import {
  isSettingsSectionId,
  type SettingsSectionId,
  type SettingsVersion,
} from "./types";
import SettingsNav from "./components/SettingsNav";
import ProfileSettingsSection from "./components/ProfileSettingsSection";
import AppearanceSettingsSection from "./components/AppearanceSettingsSection";
import NotificationsSettingsSection from "./components/NotificationsSettingsSection";
import WorkspaceSettingsSection from "./components/WorkspaceSettingsSection";
import AgentSettingsSection from "./components/AgentSettingsSection";
import IntegrationsSettingsSection from "./components/IntegrationsSettingsSection";
import SupportSettingsSection from "./components/SupportSettingsSection";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  supportService,
  type ConsentSummary,
} from "@/shared/services/supportService";
import { SettingsFeedbackBanner } from "./components/SettingsPrimitives";
import {
  settingsSecondaryButtonClass,
  settingsTextClass,
} from "./components/settingsStyles";

const SUPPORT_UI_ENABLED =
  import.meta.env.VITE_SUPPORT_DIAGNOSTICS_ENABLED === "true";

function SupportConsentsScope({ version }: { version: SettingsVersion }) {
  const [consents, setConsents] = useState<ConsentSummary[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const requestRef = useRef(0);

  const loadConsents = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestRef.current;
    supportService
      .list(controller.signal)
      .then((result) => {
        if (controller.signal.aborted || requestId !== requestRef.current) {
          return;
        }
        setConsents(result.items);
      })
      .catch(() => {
        if (controller.signal.aborted || requestId !== requestRef.current) {
          return;
        }
        setConsents([]);
      });
  }, []);

  useEffect(() => {
    loadConsents();
    return () => {
      requestRef.current += 1;
      abortRef.current?.abort();
    };
  }, [loadConsents]);

  return (
    <SupportSettingsSection
      version={version}
      items={consents}
      onChange={loadConsents}
    />
  );
}

export default function SettingsWorkspace({
  version,
  profileFooter,
}: {
  version: SettingsVersion;
  profileFooter?: ReactNode;
}) {
  const { t } = useTranslation("settings");
  const [searchParams, setSearchParams] = useSearchParams();
  const resetSettings = useSettingsStore((state) => state.resetSettings);
  const [resetMessage, setResetMessage] = useState("");
  const userId = useAuthStore(
    (state) => state.user?._id ?? state.user?.id ?? null,
  );
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  const supportScopeKey = userId ? `${userId}:${sessionRevision}` : null;
  const [retainedSupport, setRetainedSupport] = useState<{
    scopeKey: string;
    items: ConsentSummary[];
  } | null>(null);
  const retainedAbortRef = useRef<AbortController | null>(null);
  const retainedRequestRef = useRef(0);

  const loadRetainedConsents = useCallback(() => {
    if (SUPPORT_UI_ENABLED || !supportScopeKey) return;
    retainedAbortRef.current?.abort();
    const controller = new AbortController();
    retainedAbortRef.current = controller;
    const requestId = ++retainedRequestRef.current;
    supportService
      .list(controller.signal)
      .then((result) => {
        if (
          controller.signal.aborted ||
          requestId !== retainedRequestRef.current
        ) {
          return;
        }
        setRetainedSupport({ scopeKey: supportScopeKey, items: result.items });
      })
      .catch(() => {
        if (
          controller.signal.aborted ||
          requestId !== retainedRequestRef.current
        ) {
          return;
        }
        setRetainedSupport({ scopeKey: supportScopeKey, items: [] });
      });
  }, [supportScopeKey]);

  useEffect(() => {
    if (SUPPORT_UI_ENABLED || !supportScopeKey) return;
    loadRetainedConsents();
    return () => {
      retainedRequestRef.current += 1;
      retainedAbortRef.current?.abort();
      retainedAbortRef.current = null;
    };
  }, [loadRetainedConsents, supportScopeKey]);

  const retainedScopeLoaded =
    !SUPPORT_UI_ENABLED &&
    supportScopeKey !== null &&
    retainedSupport?.scopeKey === supportScopeKey;
  const retainedConsents =
    retainedScopeLoaded && retainedSupport ? retainedSupport.items : [];
  const hasRetainedSupport = retainedScopeLoaded && retainedConsents.length > 0;
  const supportVisible = SUPPORT_UI_ENABLED || hasRetainedSupport;

  const paramSection = searchParams.get("section");
  const activeSection: SettingsSectionId = isSettingsSectionId(paramSection)
    ? paramSection
    : "profile";
  const effectiveSection: SettingsSectionId =
    activeSection === "support" && !supportVisible ? "profile" : activeSection;

  useEffect(() => {
    if (SUPPORT_UI_ENABLED || activeSection !== "support") return;
    if (userId && (!retainedScopeLoaded || hasRetainedSupport)) return;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("section");
        return next;
      },
      { replace: true },
    );
  }, [
    activeSection,
    hasRetainedSupport,
    retainedScopeLoaded,
    setSearchParams,
    userId,
  ]);

  const handleSelectSection = (section: SettingsSectionId) => {
    setResetMessage("");
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("integrationStatus");
        next.delete("provider");
        next.delete("reason");
        if (section === "profile") {
          next.delete("section");
        } else {
          next.set("section", section);
        }
        return next;
      },
      { replace: true },
    );
  };

  const handleResetPreferences = () => {
    resetSettings();
    if (version === "v2") {
      setV2Palette(DEFAULT_V2_PALETTE);
    }
    setResetMessage(t("resetDone"));
  };

  const isV2 = version === "v2";

  return (
    <div
      data-testid={isV2 ? "v2-settings-page" : "v1-settings-page"}
      className={
        isV2
          ? "mx-auto flex max-w-[1200px] flex-col gap-4"
          : "ui-page-shell mx-auto flex flex-col gap-6"
      }
    >
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1
            className={
              isV2
                ? "sr-only"
                : "ui-page-title m-0 text-[var(--color-text)] [font-weight:650] text-balance"
            }
          >
            {t("title")}
          </h1>
          <p
            className={`m-0 max-w-[66ch] text-sm sm:text-[15px] leading-relaxed ${settingsTextClass(version, "muted")}`}
          >
            {t("subtitle")}
          </p>
          <p
            className={`m-0 text-xs leading-relaxed ${settingsTextClass(version, "muted")}`}
          >
            {t("localOnlyNote")}
          </p>
        </div>

        <div className="lg:hidden shrink-0">
          <button
            type="button"
            onClick={handleResetPreferences}
            className={settingsSecondaryButtonClass(version)}
          >
            <RotateCcw size={15} aria-hidden="true" />
            <span>{t("resetAll")}</span>
          </button>
        </div>
      </header>

      {resetMessage && (
        <SettingsFeedbackBanner
          version={version}
          tone="success"
          message={resetMessage}
        />
      )}

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[248px_minmax(0,1fr)] lg:items-start">
        <SettingsNav
          version={version}
          activeSection={effectiveSection}
          onSelectSection={handleSelectSection}
          onResetPreferences={handleResetPreferences}
          showSupport={supportVisible}
        />

        <div className="min-w-0">
          {effectiveSection === "profile" && (
            <>
              <ProfileSettingsSection version={version} />
              {profileFooter && <div className="mt-5">{profileFooter}</div>}
            </>
          )}
          {effectiveSection === "appearance" && (
            <AppearanceSettingsSection version={version} />
          )}
          {effectiveSection === "notifications" && (
            <NotificationsSettingsSection version={version} />
          )}
          {effectiveSection === "workspace" && (
            <WorkspaceSettingsSection version={version} />
          )}
          {effectiveSection === "agent" && (
            <AgentSettingsSection version={version} />
          )}
          {effectiveSection === "integrations" && (
            <IntegrationsSettingsSection version={version} />
          )}
          {effectiveSection === "support" &&
            userId &&
            (SUPPORT_UI_ENABLED ? (
              <SupportConsentsScope
                key={`${userId}:${sessionRevision}`}
                version={version}
              />
            ) : (
              <SupportSettingsSection
                key={`${userId}:${sessionRevision}`}
                version={version}
                items={retainedConsents}
                onChange={loadRetainedConsents}
              />
            ))}
        </div>
      </div>
    </div>
  );
}
