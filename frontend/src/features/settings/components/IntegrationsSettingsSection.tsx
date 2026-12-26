import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plug, RefreshCw, ShieldCheck, Unplug } from "lucide-react";
import type {
  ExternalConnectionDto,
  ExternalConnectionStatus,
  ExternalServiceState,
  IntegrationProvider,
} from "@/shared/types/integration";
import type { SettingsVersion } from "../types";
import {
  useConnectIntegrationMutation,
  useDisconnectIntegrationMutation,
  useIntegrationsQuery,
  useTestIntegrationMutation,
  useToggleIntegrationServiceMutation,
} from "../hooks/useIntegrations";
import {
  SettingsCard,
  SettingsFeedbackBanner,
  SettingsToggleRow,
} from "./SettingsPrimitives";
import {
  settingsBorderClass,
  settingsPrimaryButtonClass,
  settingsSecondaryButtonClass,
  settingsSurfaceClass,
  settingsTextClass,
} from "./settingsStyles";

interface Feedback {
  tone: "success" | "error" | "info";
  message: string;
}

interface OAuthCallbackParams {
  status: "connected" | "cancelled" | "error";
  provider: string | null;
  reason: string | null;
}

const OAUTH_CALLBACK_KEYS = [
  "integrationStatus",
  "provider",
  "reason",
] as const;

function readOAuthCallbackParams(): OAuthCallbackParams | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const status = params.get("integrationStatus");
  if (status !== "connected" && status !== "cancelled" && status !== "error") {
    return null;
  }
  return {
    status,
    provider: params.get("provider"),
    reason: params.get("reason"),
  };
}

function stripOAuthCallbackParams() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  let changed = false;
  for (const key of OAUTH_CALLBACK_KEYS) {
    if (url.searchParams.has(key)) {
      url.searchParams.delete(key);
      changed = true;
    }
  }
  if (!changed) return;
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}${url.search}${url.hash}`,
  );
}

function statusBadgeClass(
  version: SettingsVersion,
  tone: "success" | "warning" | "danger" | "neutral",
): string {
  const isV2 = version === "v2";
  if (tone === "success") {
    return isV2
      ? "bg-[color-mix(in_srgb,var(--v2-accent)_16%,transparent)] text-[var(--v2-accent)] border-[color-mix(in_srgb,var(--v2-accent)_32%,transparent)]"
      : "bg-[var(--color-accent-soft)] text-[var(--color-accent)] border-transparent";
  }
  if (tone === "warning") {
    return isV2
      ? "bg-amber-500/12 text-amber-500 border-amber-500/25"
      : "bg-[var(--color-warning-soft)] text-[var(--color-warning)] border-transparent";
  }
  if (tone === "danger") {
    return isV2
      ? "bg-rose-500/12 text-rose-500 border-rose-500/25"
      : "bg-[var(--color-danger-soft)] text-[var(--color-danger)] border-transparent";
  }
  return isV2
    ? "bg-[var(--v2-input-fill)] text-[var(--v2-muted)] border-[var(--v2-border)]"
    : "bg-[var(--color-surface-muted)] text-[var(--color-text-muted)] border-[var(--color-line)]";
}

const STATUS_BADGE_TONE: Record<
  ExternalConnectionStatus,
  "success" | "warning" | "danger"
> = {
  connected: "success",
  needs_reauth: "warning",
  error: "danger",
};

const STATUS_LABEL_KEY: Record<ExternalConnectionStatus, string> = {
  connected: "integrations.status.connected",
  needs_reauth: "integrations.status.needsReauth",
  error: "integrations.status.error",
};

const ACCOUNT_TYPE_LABEL_KEY: Record<
  ExternalConnectionDto["accountType"],
  string
> = {
  personal: "integrations.accountType.personal",
  work_school: "integrations.accountType.workSchool",
  unknown: "integrations.accountType.unknown",
};

function StatusPill({
  version,
  status,
}: {
  version: SettingsVersion;
  status: ExternalConnectionStatus;
}) {
  const { t } = useTranslation("settings");
  return (
    <span
      data-testid="integration-status-badge"
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(version, STATUS_BADGE_TONE[status])}`}
    >
      {t(STATUS_LABEL_KEY[status])}
    </span>
  );
}

function AccountTypeBadge({
  version,
  accountType,
}: {
  version: SettingsVersion;
  accountType: ExternalConnectionDto["accountType"];
}) {
  const { t } = useTranslation("settings");
  return (
    <span
      data-testid="integration-account-type-badge"
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass(version, "neutral")}`}
    >
      {t(ACCOUNT_TYPE_LABEL_KEY[accountType])}
    </span>
  );
}

function ConnectionActionButtons({
  version,
  connection,
  providerLabel,
  reconnectLabel,
  onReconnect,
}: {
  version: SettingsVersion;
  connection: ExternalConnectionDto;
  providerLabel: string;
  reconnectLabel: string | null;
  onReconnect: () => void;
}) {
  const { t } = useTranslation("settings");
  const testMutation = useTestIntegrationMutation();
  const disconnectMutation = useDisconnectIntegrationMutation();
  const [confirming, setConfirming] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const identity =
    connection.accountEmail ?? connection.accountDisplayName ?? providerLabel;

  const handleTest = async () => {
    setFeedback(null);
    try {
      const result = await testMutation.mutateAsync(connection.id);
      if (result.status === "needs_reauth") {
        setFeedback({
          tone: "error",
          message: t("integrations.testNeedsReauth"),
        });
      } else if (result.ok) {
        setFeedback({
          tone: "success",
          message: t("integrations.testSuccess"),
        });
      } else {
        setFeedback({ tone: "error", message: t("integrations.testError") });
      }
    } catch {
      setFeedback({ tone: "error", message: t("integrations.testError") });
    }
  };

  const handleDisconnect = async () => {
    setFeedback(null);
    try {
      await disconnectMutation.mutateAsync(connection.id);
      setConfirming(false);
    } catch {
      setFeedback({
        tone: "error",
        message: t("integrations.disconnectError"),
      });
    }
  };

  const testing = testMutation.isPending;
  const disconnecting = disconnectMutation.isPending;

  return (
    <div
      className={`mt-4 pt-4 border-t space-y-3 ${settingsBorderClass(version)}`}
    >
      {feedback && (
        <SettingsFeedbackBanner
          version={version}
          tone={feedback.tone}
          message={feedback.message}
        />
      )}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          className={settingsSecondaryButtonClass(version)}
          onClick={() => void handleTest()}
          disabled={testing || disconnecting}
          aria-busy={testing}
        >
          <RefreshCw size={15} aria-hidden="true" />
          <span>
            {testing
              ? t("integrations.actions.testing")
              : t("integrations.actions.test")}
          </span>
        </button>
        {reconnectLabel && (
          <button
            type="button"
            className={settingsSecondaryButtonClass(version)}
            onClick={onReconnect}
            disabled={testing || disconnecting}
          >
            <Plug size={15} aria-hidden="true" />
            <span>{reconnectLabel}</span>
          </button>
        )}
        {!confirming && (
          <button
            type="button"
            className={`${settingsSecondaryButtonClass(version)} !text-[var(--color-danger)]`}
            onClick={() => setConfirming(true)}
            disabled={testing || disconnecting}
          >
            <Unplug size={15} aria-hidden="true" />
            <span>{t("integrations.actions.disconnect")}</span>
          </button>
        )}
      </div>
      {confirming && (
        <div
          role="alertdialog"
          aria-label={t("integrations.disconnectConfirmTitle", {
            account: identity,
          })}
          className={`rounded-[12px] border p-3.5 space-y-3 ${settingsBorderClass(version)}`}
        >
          <div className="space-y-1">
            <p
              className={`m-0 text-sm font-semibold ${settingsTextClass(version, "primary")}`}
            >
              {t("integrations.disconnectConfirmTitle", { account: identity })}
            </p>
            <p
              className={`m-0 text-xs sm:text-sm leading-relaxed ${settingsTextClass(version, "muted")}`}
            >
              {t("integrations.disconnectConfirmBody", {
                provider: providerLabel,
              })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              className={settingsSecondaryButtonClass(version)}
              onClick={() => setConfirming(false)}
              disabled={disconnecting}
            >
              {t("integrations.actions.cancel")}
            </button>
            <button
              type="button"
              className={`${settingsSecondaryButtonClass(version)} !text-[var(--color-danger)]`}
              onClick={() => void handleDisconnect()}
              disabled={disconnecting}
              aria-busy={disconnecting}
            >
              {disconnecting
                ? t("integrations.actions.disconnecting")
                : t("integrations.actions.disconnect")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ServiceToggle({
  version,
  id,
  label,
  description,
  service,
  pending,
  onToggle,
}: {
  version: SettingsVersion;
  id: string;
  label: string;
  description: string;
  service: ExternalServiceState | undefined;
  pending: boolean;
  onToggle: (next: boolean) => void;
}) {
  const active = service?.status === "active";
  return (
    <SettingsToggleRow
      version={version}
      id={id}
      label={label}
      description={description}
      checked={Boolean(service?.enabled)}
      disabled={pending || !active}
      onChange={onToggle}
    />
  );
}

function GoogleIntegrationCard({
  version,
  configured,
  connection,
  onConnect,
}: {
  version: SettingsVersion;
  configured: boolean;
  connection: ExternalConnectionDto | undefined;
  onConnect: (requestedServices?: string[]) => Promise<void>;
}) {
  const { t } = useTranslation("settings");
  const toggleMutation = useToggleIntegrationServiceMutation();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const gmail = connection?.services.gmail;
  const gmailMissingScope = gmail?.status === "missing_scope";

  const handleToggle = async (enabled: boolean) => {
    if (!connection) return;
    setFeedback(null);
    try {
      await toggleMutation.mutateAsync({
        connectionId: connection.id,
        service: "gmail",
        enabled,
      });
    } catch {
      setFeedback({ tone: "error", message: t("integrations.toggleError") });
    }
  };

  return (
    <SettingsCard
      version={version}
      title={t("integrations.google.title")}
      description={t("integrations.google.description")}
      action={
        connection ? (
          <StatusPill version={version} status={connection.status} />
        ) : undefined
      }
    >
      {feedback && (
        <div className="mb-3">
          <SettingsFeedbackBanner
            version={version}
            tone={feedback.tone}
            message={feedback.message}
          />
        </div>
      )}
      {connection ? (
        <div>
          <p
            className={`m-0 text-sm font-semibold ${settingsTextClass(version, "primary")}`}
          >
            {connection.accountEmail ??
              connection.accountDisplayName ??
              t("integrations.accountUnknown")}
          </p>
          <p
            className={`m-0 mt-0.5 text-xs sm:text-sm ${settingsTextClass(version, "muted")}`}
          >
            {t("integrations.google.connectedHint")}
          </p>
          <div className="mt-4">
            <ServiceToggle
              version={version}
              id={`integration-gmail-${connection.id}`}
              label={t("integrations.google.gmailToggle")}
              description={
                gmailMissingScope
                  ? t("integrations.google.gmailMissingScope")
                  : t("integrations.google.gmailHint")
              }
              service={gmail}
              pending={toggleMutation.isPending}
              onToggle={(next) => void handleToggle(next)}
            />
          </div>
          <ConnectionActionButtons
            version={version}
            connection={connection}
            providerLabel={t("integrations.providers.google")}
            reconnectLabel={
              connection.status === "needs_reauth" || gmailMissingScope
                ? t("integrations.actions.reconnect")
                : null
            }
            onReconnect={() => void onConnect(["gmail"])}
          />
        </div>
      ) : !configured ? (
        <div className="space-y-3">
          <p
            className={`m-0 text-sm leading-relaxed ${settingsTextClass(version, "muted")}`}
          >
            {t("integrations.google.notConfigured")}
          </p>
          <button
            type="button"
            className={settingsPrimaryButtonClass(version)}
            disabled
          >
            <Plug size={15} aria-hidden="true" />
            <span>{t("integrations.google.connect")}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p
            className={`m-0 text-sm leading-relaxed ${settingsTextClass(version, "muted")}`}
          >
            {t("integrations.google.disconnected")}
          </p>
          <button
            type="button"
            className={settingsPrimaryButtonClass(version)}
            onClick={() => void onConnect(["gmail"])}
          >
            <Plug size={15} aria-hidden="true" />
            <span>{t("integrations.google.connect")}</span>
          </button>
        </div>
      )}
    </SettingsCard>
  );
}

function MicrosoftIntegrationCard({
  version,
  configured,
  connection,
  onConnect,
}: {
  version: SettingsVersion;
  configured: boolean;
  connection: ExternalConnectionDto | undefined;
  onConnect: (requestedServices?: string[]) => Promise<void>;
}) {
  const { t } = useTranslation("settings");
  const toggleMutation = useToggleIntegrationServiceMutation();
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const outlook = connection?.services.outlook;
  const teams = connection?.services.teams;
  const teamsUnsupported =
    connection?.accountType === "personal" || teams?.status === "unsupported";
  const teamsMissingScope = teams?.status === "missing_scope";
  const outlookMissingScope = outlook?.status === "missing_scope";
  const needsReauth = connection?.status === "needs_reauth";

  const handleToggle = async (
    service: "outlook" | "teams",
    enabled: boolean,
  ) => {
    if (!connection) return;
    setFeedback(null);
    try {
      await toggleMutation.mutateAsync({
        connectionId: connection.id,
        service,
        enabled,
      });
    } catch {
      setFeedback({ tone: "error", message: t("integrations.toggleError") });
    }
  };

  const teamsDescription = teamsUnsupported
    ? t("integrations.microsoft.teamsRequiresWorkSchool")
    : teamsMissingScope
      ? t("integrations.microsoft.teamsMissingScope")
      : t("integrations.microsoft.teamsHint");

  const reconnectLabel = needsReauth
    ? t("integrations.actions.reconnect")
    : teamsMissingScope || outlookMissingScope
      ? t("integrations.microsoft.grantPermission")
      : null;

  const reconnectServices = (): string[] | undefined => {
    if (!connection) return undefined;
    if (connection.accountType === "personal") return ["outlook"];
    if (needsReauth || teamsMissingScope) return ["outlook", "teams"];
    return ["outlook"];
  };

  return (
    <SettingsCard
      version={version}
      title={t("integrations.microsoft.title")}
      description={t("integrations.microsoft.description")}
      action={
        connection ? (
          <StatusPill version={version} status={connection.status} />
        ) : undefined
      }
    >
      {feedback && (
        <div className="mb-3">
          <SettingsFeedbackBanner
            version={version}
            tone={feedback.tone}
            message={feedback.message}
          />
        </div>
      )}
      {connection ? (
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p
              className={`m-0 text-sm font-semibold ${settingsTextClass(version, "primary")}`}
            >
              {connection.accountEmail ??
                connection.accountDisplayName ??
                t("integrations.accountUnknown")}
            </p>
            <AccountTypeBadge
              version={version}
              accountType={connection.accountType}
            />
          </div>
          <div className="mt-4">
            <ServiceToggle
              version={version}
              id={`integration-outlook-${connection.id}`}
              label={t("integrations.microsoft.outlookToggle")}
              description={
                outlookMissingScope
                  ? t("integrations.microsoft.outlookMissingScope")
                  : t("integrations.microsoft.outlookHint")
              }
              service={outlook}
              pending={toggleMutation.isPending}
              onToggle={(next) => void handleToggle("outlook", next)}
            />
            <ServiceToggle
              version={version}
              id={`integration-teams-${connection.id}`}
              label={t("integrations.microsoft.teamsToggle")}
              description={teamsDescription}
              service={teams}
              pending={toggleMutation.isPending}
              onToggle={(next) => void handleToggle("teams", next)}
            />
          </div>
          <ConnectionActionButtons
            version={version}
            connection={connection}
            providerLabel={t("integrations.providers.microsoft")}
            reconnectLabel={reconnectLabel}
            onReconnect={() => void onConnect(reconnectServices())}
          />
        </div>
      ) : !configured ? (
        <div className="space-y-3">
          <p
            className={`m-0 text-sm leading-relaxed ${settingsTextClass(version, "muted")}`}
          >
            {t("integrations.microsoft.notConfigured")}
          </p>
          <button
            type="button"
            className={settingsPrimaryButtonClass(version)}
            disabled
          >
            <Plug size={15} aria-hidden="true" />
            <span>{t("integrations.microsoft.connectBoth")}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <p
            className={`m-0 text-sm leading-relaxed ${settingsTextClass(version, "muted")}`}
          >
            {t("integrations.microsoft.disconnected")}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              className={settingsPrimaryButtonClass(version)}
              onClick={() => void onConnect(["outlook", "teams"])}
            >
              <Plug size={15} aria-hidden="true" />
              <span>{t("integrations.microsoft.connectBoth")}</span>
            </button>
            <button
              type="button"
              className={settingsSecondaryButtonClass(version)}
              onClick={() => void onConnect(["outlook"])}
            >
              <Plug size={15} aria-hidden="true" />
              <span>{t("integrations.microsoft.connectOutlookOnly")}</span>
            </button>
          </div>
          <p
            className={`m-0 text-xs leading-relaxed ${settingsTextClass(version, "muted")}`}
          >
            {t("integrations.microsoft.connectOptionsHint")}
          </p>
        </div>
      )}
    </SettingsCard>
  );
}

function CallbackBanner({
  version,
  callback,
}: {
  version: SettingsVersion;
  callback: OAuthCallbackParams | null;
}) {
  const { t } = useTranslation("settings");
  if (!callback) return null;
  const providerName =
    callback.provider === "google"
      ? t("integrations.providers.google")
      : callback.provider === "microsoft"
        ? t("integrations.providers.microsoft")
        : t("integrations.providers.unknown");
  if (callback.status === "connected") {
    return (
      <SettingsFeedbackBanner
        version={version}
        tone="success"
        message={t("integrations.callback.connected", {
          provider: providerName,
        })}
      />
    );
  }
  if (callback.status === "cancelled") {
    return (
      <SettingsFeedbackBanner
        version={version}
        tone="info"
        message={t("integrations.callback.cancelled", {
          provider: providerName,
        })}
      />
    );
  }
  return (
    <SettingsFeedbackBanner
      version={version}
      tone="error"
      message={
        callback.reason === "invalid_state"
          ? t("integrations.callback.invalidState")
          : t("integrations.callback.error", { provider: providerName })
      }
    />
  );
}

export default function IntegrationsSettingsSection({
  version,
}: {
  version: SettingsVersion;
}) {
  const { t } = useTranslation("settings");
  const query = useIntegrationsQuery();
  const connectMutation = useConnectIntegrationMutation();
  const [callback] = useState<OAuthCallbackParams | null>(() =>
    readOAuthCallbackParams(),
  );
  const [connectError, setConnectError] = useState<Feedback | null>(null);

  useEffect(() => {
    stripOAuthCallbackParams();
  }, []);

  const handleConnect = async (
    provider: IntegrationProvider,
    requestedServices?: string[],
  ) => {
    setConnectError(null);
    try {
      const result = await connectMutation.mutateAsync({
        provider,
        requestedServices,
        returnPath:
          version === "v2"
            ? "/v2/settings?section=integrations"
            : "/settings?section=integrations",
      });
      window.location.assign(result.authorizationUrl);
    } catch {
      setConnectError({
        tone: "error",
        message: t("integrations.connectError"),
      });
    }
  };

  if (query.isLoading) {
    return (
      <section className={settingsSurfaceClass(version)}>
        <p className={`m-0 text-sm ${settingsTextClass(version, "muted")}`}>
          {t("integrations.loading")}
        </p>
      </section>
    );
  }

  if (query.isError || !query.data) {
    return (
      <SettingsCard version={version} title={t("integrations.heading")}>
        <div className="space-y-3">
          <SettingsFeedbackBanner
            version={version}
            tone="error"
            message={t("integrations.loadError")}
          />
          <button
            type="button"
            className={settingsSecondaryButtonClass(version)}
            onClick={() => void query.refetch()}
          >
            {t("integrations.retry")}
          </button>
        </div>
      </SettingsCard>
    );
  }

  const googleConnection = query.data.connections.find(
    (connection) => connection.provider === "google",
  );
  const microsoftConnection = query.data.connections.find(
    (connection) => connection.provider === "microsoft",
  );

  return (
    <div className="space-y-5">
      <CallbackBanner version={version} callback={callback} />
      {connectError && (
        <SettingsFeedbackBanner
          version={version}
          tone={connectError.tone}
          message={connectError.message}
        />
      )}

      <GoogleIntegrationCard
        version={version}
        configured={query.data.providers.google.configured}
        connection={googleConnection}
        onConnect={(requestedServices) =>
          handleConnect("google", requestedServices)
        }
      />

      <MicrosoftIntegrationCard
        version={version}
        configured={query.data.providers.microsoft.configured}
        connection={microsoftConnection}
        onConnect={(requestedServices) =>
          handleConnect("microsoft", requestedServices)
        }
      />

      <SettingsCard version={version}>
        <div className="flex items-start gap-3">
          <ShieldCheck
            size={18}
            className={settingsTextClass(version, "muted")}
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-1">
            <h3
              className={`m-0 text-sm font-semibold ${settingsTextClass(version, "primary")}`}
            >
              {t("integrations.securityHeading")}
            </h3>
            <p
              className={`m-0 text-xs sm:text-sm leading-relaxed ${settingsTextClass(version, "muted")}`}
            >
              {t("integrations.securityHint")}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-xs">
              <a
                href="/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className={`font-semibold hover:underline ${
                  version === "v2"
                    ? "text-[var(--v2-accent)]"
                    : "text-[var(--color-accent)]"
                }`}
              >
                {t("legal.privacyPolicy", { ns: "common" })}
              </a>
              <a
                href="/terms"
                target="_blank"
                rel="noopener noreferrer"
                className={`font-semibold hover:underline ${
                  version === "v2"
                    ? "text-[var(--v2-accent)]"
                    : "text-[var(--color-accent)]"
                }`}
              >
                {t("legal.termsOfService", { ns: "common" })}
              </a>
            </div>
          </div>
        </div>
      </SettingsCard>
    </div>
  );
}
