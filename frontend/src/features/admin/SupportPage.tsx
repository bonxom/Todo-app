import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import {
  supportService,
  type ConsentSummary,
  type DiagnosticStatus,
  type SupportDiagnostics,
} from "@/shared/services/supportService";
import { ApiError } from "@/shared/services/apiError";
import { useAuthStore } from "@/stores/useAuthStore";
import { useAdminActor } from "./api/adminQueries";
import { useCapabilities } from "./api/capabilities";

type AdminActor = { id: string; revision: number };

type Phase = "loading" | "ready" | "disabled" | "error";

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

const isAbortError = (error: unknown): boolean => {
  const candidate = error as { name?: string; code?: string } | null;
  return (
    candidate?.name === "AbortError" ||
    candidate?.name === "CanceledError" ||
    candidate?.code === "ERR_CANCELED"
  );
};

const errorStatus = (error: unknown): number | undefined => {
  if (error instanceof ApiError) return error.status;
  const candidate = error as { status?: number } | null;
  return candidate?.status;
};

const errorCode = (error: unknown): string | undefined => {
  if (error instanceof ApiError) return error.serverCode;
  const candidate = error as { serverCode?: string; code?: string } | null;
  return candidate?.serverCode ?? candidate?.code;
};

const formatTime = (iso: string, language: string): string => {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  try {
    return new Date(ms).toLocaleString(language === "vi" ? "vi-VN" : "en-US", {
      dateStyle: "medium",
      timeStyle: "medium",
    });
  } catch {
    return iso;
  }
};

const formatCountdown = (remainingMs: number): string => {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};

const STATUS_CLASS: Record<DiagnosticStatus, string> = {
  CONNECTED: "border-[var(--v2-success)] text-[var(--v2-success)]",
  NEEDS_REAUTH: "border-[var(--v2-warning)] text-[var(--v2-warning)]",
  ERROR:
    "border-[var(--color-danger)] bg-[var(--color-danger-soft)] text-[var(--color-danger)]",
  NOT_CONNECTED:
    "border-[var(--v2-border)] bg-[var(--v2-input-fill)] text-[var(--v2-muted)]",
  UNKNOWN:
    "border-[var(--v2-border)] bg-[var(--v2-input-fill)] text-[var(--v2-muted)]",
};

export function SupportPage() {
  const actor = useAdminActor();
  const access = useCapabilities();
  const role = useAuthStore((state) => state.user?.role);
  const hasSupport =
    Boolean(access.data) &&
    (Boolean(access.data?.recovery) ||
      Boolean(access.data?.capabilities.includes("support.read")));

  if (role !== "ADMIN" || actor.id === "" || !hasSupport) return null;
  return <SupportSession key={`${actor.id}:${actor.revision}`} actor={actor} />;
}

function SupportSession({ actor }: { actor: AdminActor }) {
  const { t, i18n } = useTranslation("support");
  const language = i18n.resolvedLanguage === "vi" ? "vi" : "en";
  const actorId = actor.id;
  const actorRevision = actor.revision;
  const [phase, setPhase] = useState<Phase>("loading");
  const [items, setItems] = useState<ConsentSummary[]>([]);
  const [tick, setTick] = useState(() => Date.now());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedExpiresAt, setSelectedExpiresAt] = useState<string | null>(
    null,
  );
  const [diagnostics, setDiagnostics] = useState<SupportDiagnostics | null>(
    null,
  );
  const [diagLoading, setDiagLoading] = useState(false);
  const [diagError, setDiagError] = useState(false);
  const [denied, setDenied] = useState(false);

  const mountedRef = useRef(true);
  const listAbortRef = useRef<AbortController | null>(null);
  const diagAbortRef = useRef<AbortController | null>(null);
  const listSeqRef = useRef(0);
  const diagSeqRef = useRef(0);
  const selectedIdRef = useRef<string | null>(null);

  const clearDiagnostics = useCallback(() => {
    diagAbortRef.current?.abort();
    diagAbortRef.current = null;
    diagSeqRef.current += 1;
    selectedIdRef.current = null;
    setSelectedId(null);
    setSelectedExpiresAt(null);
    setDiagnostics(null);
    setDiagLoading(false);
    setDiagError(false);
  }, []);

  const loadList = useCallback(() => {
    listAbortRef.current?.abort();
    const sequence = ++listSeqRef.current;
    const controller = new AbortController();
    listAbortRef.current = controller;
    if (!isActiveAdminActor(actorId, actorRevision)) return null;
    return {
      controller,
      sequence,
      promise: supportService.staffList(undefined, controller.signal),
    };
  }, [actorId, actorRevision]);

  const onListResolved = useCallback(
    (
      sequence: number,
      controller: AbortController,
      result: { items: ConsentSummary[] },
    ) => {
      if (
        !mountedRef.current ||
        listSeqRef.current !== sequence ||
        controller.signal.aborted ||
        !isActiveAdminActor(actorId, actorRevision)
      ) {
        return;
      }
      setItems(result.items);
      setTick(Date.now());
      setPhase("ready");
      const selected = selectedIdRef.current;
      if (selected) {
        const match = result.items.find((item) => item.id === selected);
        if (
          !match ||
          match.state !== "ACTIVE" ||
          Date.parse(match.expiresAt) <= Date.now()
        ) {
          clearDiagnostics();
          setDenied(true);
        }
      }
    },
    [actorId, actorRevision, clearDiagnostics],
  );

  const onListRejected = useCallback(
    (sequence: number, controller: AbortController, error: unknown) => {
      if (
        !mountedRef.current ||
        listSeqRef.current !== sequence ||
        controller.signal.aborted ||
        !isActiveAdminActor(actorId, actorRevision) ||
        isAbortError(error)
      ) {
        return;
      }
      if (errorStatus(error) === 403) {
        setItems([]);
        clearDiagnostics();
        if (errorCode(error) === "SUPPORT_DISABLED") {
          setPhase("disabled");
        } else {
          setDenied(true);
        }
        return;
      }
      setPhase((current) => (current === "ready" ? "ready" : "error"));
    },
    [actorId, actorRevision, clearDiagnostics],
  );

  const startList = useCallback(() => {
    const request = loadList();
    if (!request) return;
    request.promise.then(
      (result) => onListResolved(request.sequence, request.controller, result),
      (error) => onListRejected(request.sequence, request.controller, error),
    );
  }, [loadList, onListResolved, onListRejected]);

  const fetchDiagnostics = useCallback(
    async (consent: ConsentSummary) => {
      diagAbortRef.current?.abort();
      const sequence = ++diagSeqRef.current;
      const controller = new AbortController();
      diagAbortRef.current = controller;
      if (!isActiveAdminActor(actorId, actorRevision)) return;
      if (Date.parse(consent.expiresAt) <= Date.now()) {
        clearDiagnostics();
        setDenied(true);
        return;
      }
      const isCurrent = () =>
        mountedRef.current &&
        diagSeqRef.current === sequence &&
        !controller.signal.aborted &&
        isActiveAdminActor(actorId, actorRevision);
      selectedIdRef.current = consent.id;
      setSelectedId(consent.id);
      setSelectedExpiresAt(consent.expiresAt);
      setDenied(false);
      setDiagError(false);
      setDiagnostics(null);
      setDiagLoading(true);
      try {
        const result = await supportService.diagnostics(
          consent.id,
          controller.signal,
        );
        if (!isCurrent()) return;
        if (
          result.consentId !== consent.id ||
          result.ownerId !== consent.ownerId ||
          result.staffId !== consent.staffId ||
          result.scope !== "SYNC_DIAGNOSTICS" ||
          Date.parse(result.expiresAt) <= Date.now()
        ) {
          clearDiagnostics();
          setDenied(true);
          return;
        }
        setDiagnostics(result);
        setSelectedExpiresAt(result.expiresAt);
        setTick(Date.now());
        setDiagLoading(false);
      } catch (error) {
        if (!isCurrent() || isAbortError(error)) return;
        if (errorStatus(error) === 403) {
          clearDiagnostics();
          if (errorCode(error) === "SUPPORT_DISABLED") {
            setItems([]);
            setPhase("disabled");
            setDenied(false);
          } else {
            setDenied(true);
          }
          return;
        }
        setDiagnostics(null);
        setDiagLoading(false);
        setDiagError(true);
      }
    },
    [actorId, actorRevision, clearDiagnostics],
  );

  useEffect(() => {
    mountedRef.current = true;
    const request = loadList();
    request?.promise.then(
      (result) => onListResolved(request.sequence, request.controller, result),
      (error) => onListRejected(request.sequence, request.controller, error),
    );
    return () => {
      mountedRef.current = false;
      listSeqRef.current += 1;
      diagSeqRef.current += 1;
      listAbortRef.current?.abort();
      diagAbortRef.current?.abort();
    };
  }, [loadList, onListResolved, onListRejected]);

  const hasActiveRows = items.some(
    (item) => item.state === "ACTIVE" && Date.parse(item.expiresAt) > tick,
  );

  useEffect(() => {
    if (!selectedExpiresAt && !hasActiveRows) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (selectedExpiresAt && now >= Date.parse(selectedExpiresAt)) {
        setTick(now);
        clearDiagnostics();
        setDenied(true);
        return;
      }
      setTick(now);
    }, 250);
    return () => window.clearInterval(timer);
  }, [hasActiveRows, selectedExpiresAt, clearDiagnostics]);

  const refreshOpen = useCallback(() => {
    if (denied) return;
    if (!selectedId) {
      startList();
      return;
    }
    const consent = items.find((item) => item.id === selectedId);
    if (!consent) {
      clearDiagnostics();
      return;
    }
    void fetchDiagnostics(consent);
  }, [
    clearDiagnostics,
    denied,
    fetchDiagnostics,
    items,
    selectedId,
    startList,
  ]);

  useEffect(() => {
    const onFocus = () => {
      if (!isActiveAdminActor(actorId, actorRevision)) return;
      if (denied || !selectedId) return;
      const consent = items.find((item) => item.id === selectedId);
      if (!consent) return;
      void fetchDiagnostics(consent);
    };
    const onVisibility = () => {
      if (document.visibilityState !== "hidden") onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [actorId, actorRevision, denied, fetchDiagnostics, items, selectedId]);

  const selectedConsent =
    selectedId !== null
      ? (items.find((item) => item.id === selectedId) ?? null)
      : null;
  const remainingMs = selectedExpiresAt
    ? Math.max(0, Date.parse(selectedExpiresAt) - tick)
    : 0;

  const isRowActive = (item: ConsentSummary) =>
    item.state === "ACTIVE" && Date.parse(item.expiresAt) > tick;

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section className="v2-glass-panel flex min-w-0 flex-col gap-2 p-4 sm:p-5">
        <h1 className="m-0 text-xl font-semibold tracking-tight text-[var(--v2-ink)]">
          {t("staff.title")}
        </h1>
        <p className="m-0 break-words text-sm text-[var(--v2-muted)]">
          {t("staff.subtitle")}
        </p>
      </section>

      {denied && (
        <section
          role="alert"
          className="v2-glass-panel min-w-0 p-4 text-sm font-medium text-[var(--color-danger)] [overflow-wrap:anywhere]"
        >
          {t("staff.denied")}
        </section>
      )}

      {phase === "disabled" && (
        <section
          role="status"
          className="v2-glass-panel min-w-0 p-4 text-sm font-medium text-[var(--v2-muted)]"
        >
          {t("staff.disabled")}
        </section>
      )}

      {phase === "loading" && (
        <div
          role="status"
          aria-live="polite"
          className="p-4 text-sm text-[var(--v2-muted)]"
        >
          {t("staff.loading")}
        </div>
      )}

      {phase === "error" && (
        <section className="v2-glass-panel flex min-w-0 flex-col gap-3 p-4">
          <p role="alert" className="m-0 text-sm text-[var(--color-danger)]">
            {t("staff.loadError")}
          </p>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-11 w-fit"
            onClick={() => {
              setPhase("loading");
              startList();
            }}
          >
            {t("staff.retry")}
          </button>
        </section>
      )}

      {phase === "ready" && (
        <section className="v2-glass-panel flex min-w-0 flex-col gap-3 p-4 sm:p-5">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold text-[var(--v2-ink)]">
              {t("staff.listTitle")}
            </h2>
            <button
              type="button"
              className="v2-btn ui-focus-ring inline-flex min-h-11 items-center gap-1.5 px-3"
              onClick={refreshOpen}
            >
              <RefreshCw size={16} aria-hidden="true" />
              <span>{t("staff.refresh")}</span>
            </button>
          </div>
          {items.length === 0 ? (
            <p className="m-0 text-sm text-[var(--v2-muted)]">
              {t("staff.empty")}
            </p>
          ) : (
            <ul className="m-0 flex min-w-0 list-none flex-col gap-3 p-0">
              {items.map((item) => {
                const active = isRowActive(item);
                const itemRemaining = Math.max(
                  0,
                  Date.parse(item.expiresAt) - tick,
                );
                return (
                  <li
                    key={item.id}
                    className="flex min-w-0 flex-col gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
                  >
                    <dl className="m-0 grid min-w-0 grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-[var(--v2-muted)]">
                          {t("staff.columns.ownerId")}
                        </dt>
                        <dd className="m-0 break-all font-mono text-[var(--v2-ink)]">
                          {item.ownerId}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-[var(--v2-muted)]">
                          {t("staff.columns.scope")}
                        </dt>
                        <dd className="m-0 text-[var(--v2-ink)]">
                          {t("staff.scope.SYNC_DIAGNOSTICS")}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-[var(--v2-muted)]">
                          {t("staff.columns.expires")}
                        </dt>
                        <dd className="m-0 break-words text-[var(--v2-ink)]">
                          {formatTime(item.expiresAt, language)}
                          {active && (
                            <span className="ml-2 text-xs text-[var(--v2-muted)]">
                              {t("staff.remaining", {
                                time: formatCountdown(itemRemaining),
                              })}
                            </span>
                          )}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs font-medium text-[var(--v2-muted)]">
                          {t("staff.columns.state")}
                        </dt>
                        <dd className="m-0 text-[var(--v2-ink)]">
                          {t(
                            `staff.state.${item.state.toLowerCase()}` as
                              | "staff.state.active"
                              | "staff.state.expired"
                              | "staff.state.revoked",
                          )}
                        </dd>
                      </div>
                    </dl>
                    {active && (
                      <div className="flex min-w-0 flex-wrap gap-2">
                        <button
                          type="button"
                          className="v2-btn v2-btn-primary ui-focus-ring min-h-11 w-fit"
                          onClick={() => void fetchDiagnostics(item)}
                        >
                          {t("staff.open")}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {(selectedId !== null || diagLoading || diagError) && !denied && (
        <section className="v2-glass-panel flex min-w-0 flex-col gap-3 p-4 sm:p-5">
          <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="m-0 text-base font-semibold text-[var(--v2-ink)]">
                {t("staff.panelTitle")}
              </h2>
              <p className="m-0 break-words text-xs font-medium text-[var(--v2-muted)] [overflow-wrap:anywhere]">
                {t("staff.readOnly")}
              </p>
            </div>
            <div className="flex min-w-0 flex-wrap gap-2">
              <button
                type="button"
                className="v2-btn ui-focus-ring inline-flex min-h-11 items-center gap-1.5 px-3"
                onClick={refreshOpen}
              >
                <RefreshCw size={16} aria-hidden="true" />
                <span>{t("staff.refresh")}</span>
              </button>
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11 px-3"
                onClick={() => clearDiagnostics()}
              >
                {t("staff.close")}
              </button>
            </div>
          </div>

          {selectedId !== null && selectedExpiresAt && (
            <dl className="m-0 grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 text-sm sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[var(--v2-muted)]">
                  {t("staff.diagnostics.ownerId")}
                </dt>
                <dd className="m-0 break-all font-mono text-[var(--v2-ink)]">
                  {selectedConsent?.ownerId ?? diagnostics?.ownerId ?? ""}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-medium text-[var(--v2-muted)]">
                  {t("staff.diagnostics.expiresAt")}
                </dt>
                <dd className="m-0 break-words text-[var(--v2-ink)]">
                  {formatTime(selectedExpiresAt, language)}
                  <span className="ml-2 text-xs text-[var(--v2-muted)]">
                    {t("staff.remaining", {
                      time: formatCountdown(remainingMs),
                    })}
                  </span>
                </dd>
              </div>
              {diagnostics && (
                <div className="min-w-0">
                  <dt className="text-xs font-medium text-[var(--v2-muted)]">
                    {t("staff.diagnostics.asOf")}
                  </dt>
                  <dd className="m-0 break-words text-[var(--v2-ink)]">
                    {formatTime(diagnostics.asOf, language)}
                  </dd>
                </div>
              )}
            </dl>
          )}

          {diagLoading && (
            <p
              role="status"
              aria-live="polite"
              className="m-0 text-sm text-[var(--v2-muted)]"
            >
              {t("staff.loadingDiagnostics")}
            </p>
          )}

          {diagError && (
            <div className="flex min-w-0 flex-col gap-2">
              <p
                role="alert"
                className="m-0 text-sm text-[var(--color-danger)]"
              >
                {t("staff.error")}
              </p>
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-11 w-fit px-3"
                onClick={refreshOpen}
              >
                {t("staff.retry")}
              </button>
            </div>
          )}

          {diagnostics && !diagLoading && (
            <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-3">
              {diagnostics.connections.map((connection) => (
                <article
                  key={connection.service}
                  className="flex min-w-0 flex-col gap-2 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
                >
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <h3 className="m-0 font-mono text-sm font-semibold text-[var(--v2-ink)]">
                      {connection.service}
                    </h3>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[connection.status]}`}
                    >
                      {t(`staff.status.${connection.status}`)}
                    </span>
                  </div>
                  <dl className="m-0 flex min-w-0 flex-col gap-1 text-xs">
                    <div className="min-w-0">
                      <dt className="text-[var(--v2-muted)]">
                        {t("staff.labels.lastAttempt")}
                      </dt>
                      <dd className="m-0 break-words text-[var(--v2-ink)]">
                        {connection.lastAttemptAt
                          ? formatTime(connection.lastAttemptAt, language)
                          : t("staff.labels.none")}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[var(--v2-muted)]">
                        {t("staff.labels.lastSuccess")}
                      </dt>
                      <dd className="m-0 break-words text-[var(--v2-ink)]">
                        {connection.lastSuccessAt
                          ? formatTime(connection.lastSuccessAt, language)
                          : t("staff.labels.none")}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-[var(--v2-muted)]">
                        {t("staff.labels.errorCode")}
                      </dt>
                      <dd className="m-0 break-words font-mono text-[var(--v2-ink)]">
                        {connection.lastErrorCode ?? t("staff.labels.none")}
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

export default SupportPage;
