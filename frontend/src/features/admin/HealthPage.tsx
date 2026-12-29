import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { adminService } from "@/shared/services/adminService";
import type {
  Health,
  HealthComponent,
  HealthComponentId,
  HealthStatus,
} from "@/shared/types/adminHealth";
import { useAuthStore } from "@/stores/useAuthStore";
import { useAdminActor } from "./api/adminQueries";

const POLL_INTERVAL_MS = 60_000;

const STATUS_CLASS: Record<HealthStatus, string> = {
  ok: "border-[var(--v2-success)] text-[var(--v2-success)]",
  degraded: "border-[var(--v2-warning)] text-[var(--v2-warning)]",
  unavailable:
    "border-[var(--color-danger)] bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
  stale: "border-[var(--v2-warning)] text-[var(--v2-warning)]",
  unknown:
    "border-[var(--v2-border)] bg-[var(--v2-input-fill)] text-[var(--v2-muted)]",
};

const COMPONENT_KEY: Record<HealthComponentId, string> = {
  api: "api",
  mongodb: "mongodb",
  storage: "storage",
  notificationWorker: "notificationWorker",
  push: "push",
  "connector:gmail": "connectorGmail",
  "connector:outlook": "connectorOutlook",
  "connector:teams": "connectorTeams",
};

const FAILURE_REASONS: Record<string, true> = {
  TIMEOUT: true,
  UNAVAILABLE: true,
  AUTH: true,
  RATE_LIMITED: true,
  INVALID_RESPONSE: true,
  INTERNAL: true,
  UNKNOWN: true,
};

function isActiveAdminActor(actorId: string, revision: number): boolean {
  const state = useAuthStore.getState();
  const currentId = state.user?._id ?? state.user?.id ?? "";
  return (
    state.isAuthReady &&
    Boolean(state.token || state.refreshToken) &&
    state.user?.role === "ADMIN" &&
    currentId === actorId &&
    state.sessionRevision === revision
  );
}

export function HealthPage() {
  const actor = useAdminActor();
  const enabled = useAuthStore(
    (state) =>
      state.isAuthReady &&
      Boolean(state.token || state.refreshToken) &&
      Boolean(state.user?._id ?? state.user?.id) &&
      state.user?.role === "ADMIN",
  );
  if (!enabled || actor.id === "") return null;
  return <HealthSession key={`${actor.id}:${actor.revision}`} actor={actor} />;
}

interface HealthSessionProps {
  actor: { id: string; revision: number };
}

function HealthSession({ actor }: HealthSessionProps) {
  const { t } = useTranslation("admin");
  const [data, setData] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);
  const [pendingCard, setPendingCard] = useState<HealthComponentId | null>(
    null,
  );
  const [visible, setVisible] = useState(
    () =>
      typeof document === "undefined" || document.visibilityState !== "hidden",
  );

  const controllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const dataRef = useRef<Health | null>(null);

  const abortInFlight = useCallback((): boolean => {
    const controller = controllerRef.current;
    if (!controller) return false;
    controllerRef.current = null;
    controller.abort();
    return true;
  }, []);

  const fetchSnapshot = useCallback(
    (
      mode: "initial" | "poll" | "outage" | "card",
      cardId?: HealthComponentId,
    ) => {
      abortInFlight();
      if (!isActiveAdminActor(actor.id, actor.revision)) return;
      const controller = new AbortController();
      controllerRef.current = controller;
      const fail = () => {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          !isActiveAdminActor(actor.id, actor.revision)
        ) {
          return;
        }
        setPendingCard(null);
        if (mode !== "card") setFailed(true);
      };
      adminService.health(controller.signal).then((next) => {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
        if (
          controller.signal.aborted ||
          !mountedRef.current ||
          !isActiveAdminActor(actor.id, actor.revision)
        ) {
          return;
        }
        setPendingCard(null);
        setFailed(false);
        if (mode === "card" && cardId) {
          const updated = next.components.find(
            (component) => component.id === cardId,
          );
          const previous = dataRef.current;
          if (updated && previous) {
            const updatedData = {
              ...previous,
              components: previous.components.map((component) =>
                component.id === cardId ? updated : component,
              ),
            };
            dataRef.current = updatedData;
            setData(updatedData);
          }
          return;
        }
        dataRef.current = next;
        setData(next);
      }, fail);
    },
    [abortInFlight, actor.id, actor.revision],
  );

  useEffect(() => {
    mountedRef.current = true;
    fetchSnapshot("initial");
    return () => {
      mountedRef.current = false;
      abortInFlight();
    };
  }, [abortInFlight, fetchSnapshot]);

  useEffect(() => {
    const handleVisibility = () => {
      const nextVisible = document.visibilityState !== "hidden";
      setVisible(nextVisible);
      if (!nextVisible && abortInFlight()) {
        setPendingCard(null);
      }
    };
    const handleFocus = () => {
      if (!isActiveAdminActor(actor.id, actor.revision)) return;
      if (document.visibilityState === "hidden") return;
      fetchSnapshot(dataRef.current ? "poll" : "initial");
    };
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("focus", handleFocus);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("focus", handleFocus);
    };
  }, [abortInFlight, actor.id, actor.revision, fetchSnapshot]);

  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => {
      fetchSnapshot("poll");
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [visible, data, failed, fetchSnapshot]);

  const handleOutageRetry = () => {
    fetchSnapshot("outage");
  };

  const handleCardRetry = (id: HealthComponentId) => {
    if (pendingCard) return;
    setPendingCard(id);
    fetchSnapshot("card", id);
  };

  const statusLabel = (status: HealthStatus) => t(`health.statuses.${status}`);

  const renderCard = (component: HealthComponent) => {
    const name = t(`health.components.${COMPONENT_KEY[component.id]}`);
    const status = component.status;
    const isWorker = component.id === "notificationWorker";
    const isStorage = component.id === "storage";
    const isConnector = component.kind === "connector";
    const reason =
      component.reason && isWorker && FAILURE_REASONS[component.reason]
        ? t("health.lastScanFailureSummary", {
            reason: t(`health.reasons.${component.reason}`, {
              defaultValue: component.reason,
            }),
          })
        : component.reason
          ? t("health.reasonSummary", {
              reason: t(`health.reasons.${component.reason}`, {
                defaultValue: component.reason,
              }),
            })
          : null;
    const metricEntries = Object.entries(component.metrics);
    return (
      <article
        key={component.id}
        aria-label={name}
        data-status={status}
        className={`flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border bg-[var(--v2-surface-solid)] p-4 ${
          status === "unavailable"
            ? "border-[var(--color-danger)]"
            : status === "stale" || status === "unknown"
              ? "border-dashed border-[var(--v2-border)]"
              : "border-[var(--v2-border)]"
        }`}
      >
        <header className="flex min-w-0 flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="m-0 break-words text-base font-semibold text-[var(--v2-ink)]">
              {name}
            </h2>
            {reason && (
              <p className="m-0 break-words text-xs text-[var(--v2-muted)]">
                {reason}
              </p>
            )}
          </div>
          <span
            data-status-label={status}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_CLASS[status]}`}
          >
            <span aria-hidden="true" className="text-[10px]">
              {status === "ok"
                ? "✓"
                : status === "degraded" || status === "stale"
                  ? "!"
                  : status === "unavailable"
                    ? "×"
                    : "?"}
            </span>
            <span>{statusLabel(status)}</span>
          </span>
        </header>

        <dl className="m-0 grid min-w-0 grid-cols-1 gap-2 text-xs sm:grid-cols-2">
          {isWorker && (
            <div className="flex min-w-0 flex-col gap-0.5 sm:col-span-2">
              <dt className="font-semibold text-[var(--v2-muted)]">
                {t("health.lastSuccessfulScan")}
              </dt>
              <dd className="m-0 break-words text-[var(--v2-ink)]">
                {component.lastSuccessAt ?? t("health.noValue")}
              </dd>
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="font-semibold text-[var(--v2-muted)]">
              {t("health.lastSample")}
            </dt>
            <dd className="m-0 break-words text-[var(--v2-ink)]">
              {component.observedAt ?? t("health.noValue")}
            </dd>
          </div>
          <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="font-semibold text-[var(--v2-muted)]">
              {t("health.age")}
            </dt>
            <dd className="m-0 tabular-nums text-[var(--v2-ink)]">
              {component.ageSeconds === null
                ? t("health.noValue")
                : t("health.secondsAgo", { value: component.ageSeconds })}
            </dd>
          </div>
          {component.windowSeconds !== null && (
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="font-semibold text-[var(--v2-muted)]">
                {t("health.sampleWindow")}
              </dt>
              <dd className="m-0 break-words text-[var(--v2-ink)]">
                {t("health.windowSummary", {
                  minutes: component.windowSeconds / 60,
                  seconds: component.windowSeconds,
                })}
              </dd>
            </div>
          )}
          {isStorage && (
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="font-semibold text-[var(--v2-muted)]">
                {t("health.configuration")}
              </dt>
              <dd className="m-0 break-words text-[var(--v2-ink)]">
                {component.reason === "NOT_CONFIGURED"
                  ? t("health.notConfigured")
                  : t("health.configured")}
              </dd>
            </div>
          )}
        </dl>

        {metricEntries.length > 0 && (
          <div className="flex min-w-0 flex-col gap-1.5 border-t border-[var(--v2-border)] pt-2">
            <p className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
              {t("health.metricsLabel")}
              {isConnector && component.windowSeconds !== null
                ? ` · ${t("health.windowSummary", {
                    minutes: component.windowSeconds / 60,
                    seconds: component.windowSeconds,
                  })}`
                : ""}
            </p>
            <dl className="m-0 grid min-w-0 grid-cols-2 gap-x-3 gap-y-1 text-xs sm:grid-cols-3">
              {metricEntries.map(([key, value]) => (
                <div key={key} className="flex min-w-0 flex-col">
                  <dt className="break-words text-[var(--v2-muted)]">
                    {t(`health.metrics.${key}`, { defaultValue: key })}
                  </dt>
                  <dd className="m-0 break-words font-semibold tabular-nums text-[var(--v2-ink)]">
                    {value === null ? t("health.noValue") : value}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        <button
          type="button"
          className="v2-btn ui-focus-ring mt-auto min-h-11 self-start"
          disabled={pendingCard === component.id}
          onClick={() => {
            handleCardRetry(component.id);
          }}
        >
          {t("health.retry")}
        </button>
      </article>
    );
  };

  return (
    <main className="mx-auto flex w-full max-w-[1200px] min-w-0 flex-col gap-4 p-4">
      <header className="flex min-w-0 flex-col gap-1">
        <h1 className="m-0 text-xl font-semibold text-[var(--v2-ink)]">
          {t("health.title")}
        </h1>
        <p className="m-0 text-sm text-[var(--v2-muted)]">
          {t("health.subtitle")}
        </p>
      </header>

      {failed && !data ? (
        <section
          role="alert"
          className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--color-danger)] bg-[var(--color-danger-soft)] p-4"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="m-0 text-base font-semibold text-[var(--color-danger)]">
              {t("health.apiUnavailable")}
            </h2>
            <p className="m-0 text-sm text-[var(--v2-ink)]">
              {t("health.apiUnavailableDescription")}
            </p>
          </div>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11 self-start"
            onClick={handleOutageRetry}
          >
            {t("health.retry")}
          </button>
        </section>
      ) : failed && data ? (
        <section
          role="alert"
          className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-card)] border border-[var(--color-danger)] bg-[var(--color-danger-soft)] p-4"
        >
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="m-0 text-base font-semibold text-[var(--color-danger)]">
              {t("health.apiUnavailable")}
            </h2>
            <p className="m-0 text-sm text-[var(--v2-ink)]">
              {t("health.lastKnownDescription")}
            </p>
            <p className="m-0 break-words text-xs text-[var(--v2-muted)]">
              {t("health.lastKnown")}:{" "}
              <time dateTime={data.asOf}>{data.asOf}</time>
            </p>
          </div>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11 self-start"
            onClick={handleOutageRetry}
          >
            {t("health.retry")}
          </button>
        </section>
      ) : !data ? (
        <p role="status" className="m-0 text-sm text-[var(--v2-muted)]">
          {t("health.loading")}
        </p>
      ) : data ? (
        <>
          <section
            aria-label={t("health.overall")}
            className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-4 text-sm"
          >
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${STATUS_CLASS[data.overall]}`}
            >
              <span aria-hidden="true" className="text-[10px]">
                {data.overall === "ok"
                  ? "✓"
                  : data.overall === "unavailable"
                    ? "×"
                    : data.overall === "unknown"
                      ? "?"
                      : "!"}
              </span>
              <span>{`${t("health.overall")}: ${statusLabel(data.overall)}`}</span>
            </span>
            <span className="break-words text-[var(--v2-muted)]">
              {t("health.updated")}:{" "}
              <time dateTime={data.asOf}>{data.asOf}</time>
            </span>
            <span className="break-words text-[var(--v2-muted)]">
              {t("health.cadence", { seconds: data.cadenceSeconds })}
            </span>
          </section>

          {!data.probesEnabled && (
            <p
              role="status"
              className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-input-fill)] p-3 text-sm text-[var(--v2-muted)]"
            >
              {t("health.probesDisabled")}
            </p>
          )}

          <section
            aria-label={t("health.sourcesLabel")}
            className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4"
          >
            {data.components.map(renderCard)}
          </section>
        </>
      ) : null}
    </main>
  );
}

export default HealthPage;
