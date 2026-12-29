import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import { getLocale } from "@/shared/i18n";
import {
  entitlementsService,
  type EntitlementSummary,
} from "@/shared/services/entitlementsService";
import { useAuthStore } from "@/stores/useAuthStore";
import type { SettingsVersion } from "../types";
import { SettingsCard, SettingsFeedbackBanner } from "./SettingsPrimitives";
import {
  settingsBorderClass,
  settingsSecondaryButtonClass,
  settingsTextClass,
} from "./settingsStyles";

function formatEntitlementBytes(
  bytes: number,
  locale: string = getLocale(),
): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  const format = (value: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
  if (bytes >= 1_000_000_000) return `${format(bytes / 1_000_000_000)} GB`;
  if (bytes >= 1_000_000) return `${format(bytes / 1_000_000)} MB`;
  if (bytes >= 1_000) return `${format(bytes / 1_000)} KB`;
  return `${format(bytes)} B`;
}

function formatResetTime(value: string, locale: string): string | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(date);
}

function hasValidUsage(summary: EntitlementSummary): boolean {
  const { limits, usage } = summary;
  return (
    Boolean(limits && usage) &&
    typeof limits.aiOperationsPerDay === "number" &&
    typeof limits.storageBytes === "number" &&
    typeof usage.aiOperationsToday === "number" &&
    typeof usage.storageBytes === "number" &&
    typeof usage.aiOverLimitToday === "boolean" &&
    typeof usage.storageOverLimit === "boolean" &&
    typeof usage.resetsAt === "string"
  );
}

export function PlanCard({ version }: { version: SettingsVersion }) {
  const { t } = useTranslation("entitlements");
  const isV2 = version === "v2";
  const actorId = useAuthStore(
    (state) => state.user?._id ?? state.user?.id ?? "",
  );
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  const enabled = useAuthStore(
    (state) =>
      state.isAuthReady &&
      Boolean(state.token || state.refreshToken) &&
      Boolean(state.user?._id ?? state.user?.id),
  );

  const query = useQuery<EntitlementSummary, Error>({
    queryKey: ["entitlements", "owner", actorId, sessionRevision, "me"],
    queryFn: ({ signal }) => entitlementsService.me(signal),
    enabled: enabled && actorId !== "",
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: "always",
    refetchOnMount: "always",
  });

  const tileClass = isV2
    ? "rounded-[16px] border border-[var(--v2-border)] bg-[var(--v2-shell-fill)] px-3.5 py-3"
    : "rounded-[var(--radius-lg)] border border-[var(--color-line)] bg-[var(--color-surface-muted)] px-3.5 py-3";

  const badgeClass = isV2
    ? "bg-[color-mix(in_srgb,var(--v2-accent)_14%,transparent)] text-[var(--v2-accent)]"
    : "bg-[var(--color-accent-soft)] text-[var(--color-accent)]";

  const overBadgeClass = isV2
    ? "bg-[rgb(190_68_62_/_16%)] text-[var(--v2-ink)]"
    : "bg-[var(--color-danger-soft)] text-[var(--color-danger)]";

  if (query.isLoading) {
    return (
      <SettingsCard version={version} title={t("owner.plan")}>
        <div
          className="space-y-3"
          role="status"
          aria-busy="true"
          aria-label={t("owner.loading")}
        >
          <div className="h-6 w-24 animate-pulse rounded-full bg-[var(--v2-input-fill,var(--color-surface-muted))]" />
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="h-20 animate-pulse rounded-[16px] bg-[var(--v2-input-fill,var(--color-surface-muted))]" />
            <div className="h-20 animate-pulse rounded-[16px] bg-[var(--v2-input-fill,var(--color-surface-muted))]" />
          </div>
          <p className={`m-0 text-sm ${settingsTextClass(version, "muted")}`}>
            {t("owner.loading")}
          </p>
        </div>
      </SettingsCard>
    );
  }

  if (query.isError || !query.data) {
    return (
      <SettingsCard version={version} title={t("owner.plan")}>
        <div className="space-y-3">
          <SettingsFeedbackBanner
            version={version}
            tone="error"
            message={t("owner.loadError")}
          />
          <button
            type="button"
            onClick={() => void query.refetch()}
            className={`${settingsSecondaryButtonClass(version)} min-h-[44px]`}
          >
            <RefreshCw size={16} aria-hidden="true" />
            <span>{t("owner.retry")}</span>
          </button>
        </div>
      </SettingsCard>
    );
  }

  const summary = query.data;
  if (!hasValidUsage(summary)) {
    return (
      <SettingsCard version={version} title={t("owner.plan")}>
        <div className="space-y-3">
          <SettingsFeedbackBanner
            version={version}
            tone="error"
            message={t("owner.unavailable")}
          />
          <button
            type="button"
            onClick={() => void query.refetch()}
            className={`${settingsSecondaryButtonClass(version)} min-h-[44px]`}
          >
            <RefreshCw size={16} aria-hidden="true" />
            <span>{t("owner.retry")}</span>
          </button>
        </div>
      </SettingsCard>
    );
  }

  const locale = getLocale();
  const resetTime = formatResetTime(summary.usage.resetsAt, locale);
  const planLabel = t(`owner.plans.${summary.plan}`);

  return (
    <SettingsCard version={version} title={t("owner.plan")}>
      <div
        className={`flex flex-wrap items-center gap-2 pb-4 mb-4 border-b ${settingsBorderClass(version)}`}
      >
        <span
          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}
        >
          {planLabel}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className={tileClass}>
          <p
            className={`m-0 text-xs font-medium ${settingsTextClass(version, "muted")}`}
          >
            {t("owner.aiHeading")}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <p
              className={`m-0 text-xl font-bold tabular-nums ${settingsTextClass(version, "primary")}`}
            >
              {t("owner.usedOfLimit", {
                used: summary.usage.aiOperationsToday,
                limit: summary.limits.aiOperationsPerDay,
              })}
            </p>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
                summary.usage.aiOverLimitToday ? overBadgeClass : badgeClass
              }`}
            >
              {summary.usage.aiOverLimitToday
                ? t("owner.overLimit")
                : t("owner.withinLimit")}
            </span>
          </div>
          {resetTime && (
            <p
              className={`mt-1 mb-0 text-xs ${settingsTextClass(version, "muted")}`}
            >
              {t("owner.aiReset", { time: resetTime })}
            </p>
          )}
        </div>

        <div className={tileClass}>
          <p
            className={`m-0 text-xs font-medium ${settingsTextClass(version, "muted")}`}
          >
            {t("owner.storageHeading")}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <p
              className={`m-0 text-xl font-bold tabular-nums ${settingsTextClass(version, "primary")}`}
            >
              {t("owner.usedOfLimit", {
                used: formatEntitlementBytes(
                  summary.usage.storageBytes,
                  locale,
                ),
                limit: formatEntitlementBytes(
                  summary.limits.storageBytes,
                  locale,
                ),
              })}
            </p>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
                summary.usage.storageOverLimit ? overBadgeClass : badgeClass
              }`}
            >
              {summary.usage.storageOverLimit
                ? t("owner.overLimit")
                : t("owner.withinLimit")}
            </span>
          </div>
        </div>
      </div>

      <p
        className={`mt-4 mb-0 text-xs leading-relaxed ${settingsTextClass(version, "muted")}`}
      >
        {summary.mode === "report_only"
          ? t("owner.reportOnlyNote")
          : t("owner.enforcedNote")}
      </p>
    </SettingsCard>
  );
}
