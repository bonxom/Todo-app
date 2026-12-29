import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { ApiError } from "@/shared/services/apiError";
import type { AdminActor, Reason } from "@/shared/types/admin";
import { isAdminActorCurrent, readAdminActor } from "../api/adminMutations";
import { adminKeys } from "../api/adminKeys";
import { useAdminActor } from "../api/adminQueries";
import { useCanAdmin } from "../api/capabilities";
import {
  useQuotaDetail,
  useQuotaMutation,
  type QuotaPolicy,
} from "../api/usage";

const REASONS: Reason[] = [
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
];

const MAX_DAILY_LIMIT = 1_000_000;

type FeedbackKind =
  "conflict" | "uncertain" | "forbidden" | "notFound" | "generic";

type PendingPayload = {
  dailyLimit: number | null;
  reasonCode: Reason;
};

export interface QuotaDialogProps {
  ownerId: string;
  onClose: () => void;
  onPolicySaved?: (ownerId: string, effectiveDailyLimit: number) => void;
}

const parseDailyLimitInput = (value: string): number | null => {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_DAILY_LIMIT) {
    return null;
  }
  return parsed;
};

export function QuotaDialog({
  ownerId,
  onClose,
  onPolicySaved,
}: QuotaDialogProps) {
  const { t } = useTranslation("admin");
  const queryClient = useQueryClient();
  const actor = useAdminActor();
  const canManageQuota = useCanAdmin("quotas.manage");
  const quotaQuery = useQuotaDetail(ownerId);
  const quotaMutation = useQuotaMutation();
  const data = quotaQuery.data;
  const policy = data?.policy;
  const titleId = useId();
  const effectiveId = useId();
  const limitId = useId();
  const reasonId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const pendingRef = useRef(false);
  const policyRef = useRef<QuotaPolicy | undefined>(policy);
  policyRef.current = policy;
  const openedActorRef = useRef(actor);

  const [limitDraft, setLimitDraft] = useState<{
    key: string;
    value: string;
  } | null>(null);
  const [reason, setReason] = useState<Reason | "">("");
  const [confirmAction, setConfirmAction] = useState<
    { kind: "set" } | { kind: "clear" } | null
  >(null);
  const [pending, setPending] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackKind | null>(null);
  const [capabilityDenied, setCapabilityDenied] = useState(false);
  const [retryPayload, setRetryPayload] = useState<PendingPayload | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    if (confirmAction !== null) cancelRef.current?.focus();
  }, [confirmAction]);

  useEffect(() => {
    const opened = openedActorRef.current;
    if (opened.id !== actor.id || opened.revision !== actor.revision) {
      abortRef.current?.abort();
      onClose();
    }
  }, [actor.id, actor.revision, onClose]);

  const closeDialog = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    onClose();
  }, [onClose]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      closeDialog();
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusables = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), select:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const writesEnabled = data?.writesEnabled ?? false;
  const editable = writesEnabled && canManageQuota && !capabilityDenied;
  const inputsLocked = !editable || pending || reloading;
  const policyKey = policy ? `${policy.ownerId}:${policy.revision}` : "";
  const limitInput =
    limitDraft !== null && limitDraft.key === policyKey
      ? limitDraft.value
      : policy?.overrideLimit === null || policy === undefined
        ? ""
        : String(policy.overrideLimit);
  const parsedLimit = parseDailyLimitInput(limitInput);
  const canSave = parsedLimit !== null && reason !== "";
  const canTry =
    editable &&
    !pending &&
    !reloading &&
    confirmAction === null &&
    feedback !== "uncertain";
  const canClear =
    reason !== "" && Boolean(policy) && policy?.overrideLimit !== null;

  const submitMutation = async (
    payload: PendingPayload,
    actorSession: AdminActor,
  ) => {
    const currentPolicy = policyRef.current;
    if (!currentPolicy || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setFeedback(null);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const input = {
      ownerId: currentPolicy.ownerId,
      dailyLimit: payload.dailyLimit,
      expectedRevision: currentPolicy.revision,
      reasonCode: payload.reasonCode,
    };
    try {
      const result = await quotaMutation.mutateAsync({
        input,
        signal: controller.signal,
      });
      if (controller.signal.aborted || !mountedRef.current) return;
      if (!isAdminActorCurrent(actorSession)) return;
      setConfirmAction(null);
      setFeedback(null);
      setRetryPayload(null);
      onPolicySaved?.(result.policy.ownerId, result.policy.effectiveDailyLimit);
      await queryClient
        .invalidateQueries({
          queryKey: [
            ...adminKeys.actor(actorSession.id, actorSession.revision),
            "usage",
          ],
        })
        .catch(() => undefined);
      if (!mountedRef.current || !isAdminActorCurrent(actorSession)) return;
      pendingRef.current = false;
      setPending(false);
      closeDialog();
    } catch (error) {
      if (controller.signal.aborted || !mountedRef.current) {
        pendingRef.current = false;
        return;
      }
      pendingRef.current = false;
      setPending(false);
      if (!isAdminActorCurrent(actorSession)) return;
      if (error instanceof ApiError) {
        if (error.status === 401) return;
        if (error.status === 409) {
          setConfirmAction(null);
          setReason("");
          setRetryPayload(null);
          setFeedback("conflict");
          setReloading(true);
          try {
            await quotaQuery.refetch();
          } finally {
            if (mountedRef.current) setReloading(false);
          }
          return;
        }
        if (error.status === 403) {
          setConfirmAction(null);
          setCapabilityDenied(true);
          setFeedback("forbidden");
          return;
        }
        if (error.status === 404) {
          setConfirmAction(null);
          setFeedback("notFound");
          return;
        }
        if (error.status === undefined || error.kind !== "http") {
          setConfirmAction(null);
          setFeedback("uncertain");
          setReloading(true);
          try {
            await quotaQuery.refetch();
          } finally {
            if (mountedRef.current) setReloading(false);
          }
          return;
        }
      }
      setConfirmAction(null);
      setFeedback("generic");
    }
  };

  const confirmSubmit = () => {
    if (!confirmAction || inputsLocked || pendingRef.current || !policy) {
      return;
    }
    const actorSession = readAdminActor();
    if (!actorSession) return;
    if (confirmAction.kind === "clear") {
      if (reason === "" || policy.overrideLimit === null) return;
      const payload: PendingPayload = { dailyLimit: null, reasonCode: reason };
      setRetryPayload(payload);
      void submitMutation(payload, actorSession);
      return;
    }
    if (parsedLimit === null || reason === "") return;
    const payload: PendingPayload = {
      dailyLimit: parsedLimit,
      reasonCode: reason,
    };
    setRetryPayload(payload);
    void submitMutation(payload, actorSession);
  };

  const retryUncertain = () => {
    if (reloading || pendingRef.current || !retryPayload || !editable) return;
    if (!policy) return;
    const actorSession = readAdminActor();
    if (!actorSession) return;
    void submitMutation(retryPayload, actorSession);
  };

  const initialError = quotaQuery.isError && !data;
  const errorMessage =
    quotaQuery.error instanceof ApiError && quotaQuery.error.status === 403
      ? t("usage.quota.errors.forbidden")
      : t("usage.quota.unavailable");

  return (
    <div
      className="fixed inset-[0] z-2000 flex items-center justify-center p-4 [background:rgb(14_34_39_/_38%)] [backdrop-filter:blur(8px)] max-sm:items-end max-sm:p-0"
      onClick={(event) => {
        if (event.target === event.currentTarget) closeDialog();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-busy={quotaQuery.isPending || pending || reloading}
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        className="w-full max-w-[540px] max-h-[min(92dvh,780px)] min-w-0 overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-5 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none"
      >
        <h2
          id={titleId}
          className="m-0 mb-3 text-lg font-semibold tracking-tight text-[var(--v2-ink)]"
        >
          {t("usage.quota.title")}
        </h2>

        <p className="m-0 mb-3 break-all text-sm text-[var(--v2-muted)]">
          {t("usage.quota.ownerId")}:{" "}
          <span className="font-semibold text-[var(--v2-ink)]">{ownerId}</span>
        </p>

        {quotaQuery.isPending ? (
          <p role="status" className="m-0 py-4 text-sm text-[var(--v2-muted)]">
            {t("usage.quota.loading")}
          </p>
        ) : initialError ? (
          <div
            role="alert"
            className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
          >
            <span className="text-sm text-[var(--v2-ink)]">{errorMessage}</span>
            <button
              type="button"
              className="v2-btn ui-focus-ring min-h-[44px]"
              onClick={() => {
                void quotaQuery.refetch();
              }}
            >
              {t("usage.quota.retry")}
            </button>
          </div>
        ) : data && policy ? (
          <div className="flex min-w-0 flex-col gap-4">
            {!data.writesEnabled && (
              <p
                role="status"
                className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-warning)] p-3 text-sm text-[var(--v2-warning)]"
              >
                {t("usage.quota.writesDisabled")}
              </p>
            )}

            <dl className="m-0 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.plan")}
                </dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                  {t(`usage.quota.plans.${policy.plan}`)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  <label htmlFor={effectiveId}>
                    {t("usage.quota.effectiveLimit")}
                  </label>
                </dt>
                <dd className="m-0 mt-1 flex min-h-[44px] items-center rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] bg-[var(--v2-input-fill)] px-3 text-sm font-semibold text-[var(--v2-ink)]">
                  <span aria-hidden="true">{policy.effectiveDailyLimit}</span>
                  <input
                    id={effectiveId}
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={String(policy.effectiveDailyLimit)}
                    className="sr-only"
                  />
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.planDefault")}
                </dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                  {policy.planDefaultLimit}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.override")}
                </dt>
                <dd className="m-0 mt-1 break-words text-sm font-semibold text-[var(--v2-ink)]">
                  {policy.overrideLimit === null
                    ? t("usage.quota.noOverride")
                    : policy.overrideLimit}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.usedToday")}
                </dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                  {policy.today.used}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.wouldDenyToday")}
                </dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                  {policy.today.wouldDeny}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.remaining")}
                </dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                  {policy.today.remaining}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.status")}
                </dt>
                <dd
                  className={`m-0 mt-1 text-sm font-semibold ${
                    policy.today.overLimit
                      ? "text-[var(--v2-warning)]"
                      : "text-[var(--v2-success)]"
                  }`}
                >
                  {policy.today.overLimit
                    ? t("usage.quota.overLimit")
                    : t("usage.quota.withinLimit")}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.mode")}
                </dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                  {t(`usage.quota.modes.${data.mode}`)}
                </dd>
              </div>
              <div className="min-w-0">
                <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                  {t("usage.quota.revision")}
                </dt>
                <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                  {policy.revision}
                </dd>
              </div>
            </dl>

            <div className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3">
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={limitId}
                  className="text-xs font-semibold text-[var(--v2-muted)]"
                >
                  {t("usage.quota.dailyLimit")}
                </label>
                <input
                  id={limitId}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_DAILY_LIMIT}
                  step={1}
                  autoComplete="off"
                  className="v2-input ui-focus-ring min-h-[44px] min-w-0 w-full"
                  value={limitInput}
                  disabled={inputsLocked}
                  onChange={(event) => {
                    setLimitDraft({
                      key: policyKey,
                      value: event.target.value,
                    });
                    setConfirmAction(null);
                    if (feedback === "conflict") setFeedback(null);
                  }}
                />
                <p className="m-0 text-xs text-[var(--v2-muted)]">
                  {t("usage.quota.dailyLimitHint")}
                </p>
              </div>
              <div className="flex min-w-0 flex-col gap-1">
                <label
                  htmlFor={reasonId}
                  className="text-xs font-semibold text-[var(--v2-muted)]"
                >
                  {t("usage.quota.reason")}
                </label>
                <select
                  id={reasonId}
                  className="v2-select v2-input min-h-[44px] min-w-0 w-full"
                  value={reason}
                  disabled={inputsLocked}
                  onChange={(event) => {
                    setReason(event.target.value as Reason | "");
                    setConfirmAction(null);
                  }}
                >
                  <option value="">{t("usage.quota.reasonPlaceholder")}</option>
                  {REASONS.map((code) => (
                    <option key={code} value={code}>
                      {t(`usage.quota.reasons.${code}`)}
                    </option>
                  ))}
                </select>
              </div>
              {confirmAction !== null && editable && (
                <p className="m-0 text-sm font-medium text-[var(--v2-ink)]">
                  {confirmAction.kind === "clear"
                    ? t("usage.quota.confirmClear")
                    : t("usage.quota.confirmSet", {
                        value: parsedLimit ?? "",
                      })}
                </p>
              )}
            </div>

            {feedback !== null && (
              <p
                role="alert"
                className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3 text-sm text-[var(--color-danger)]"
              >
                {t(`usage.quota.errors.${feedback}`)}
              </p>
            )}
            {(pending || reloading) && (
              <p
                role="status"
                aria-live="polite"
                className="m-0 text-sm text-[var(--v2-muted)]"
              >
                {reloading
                  ? t("usage.quota.reloading")
                  : t("usage.quota.submitting")}
              </p>
            )}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            className="v2-btn ui-focus-ring min-h-[44px]"
            onClick={closeDialog}
          >
            {t("usage.quota.cancel")}
          </button>
          {data && policy && (
            <>
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-[44px]"
                disabled={!canTry || !canClear}
                onClick={() => {
                  if (!canTry || !canClear) return;
                  setConfirmAction({ kind: "clear" });
                }}
              >
                {t("usage.quota.clearOverride")}
              </button>
              <button
                type="button"
                className="v2-btn ui-focus-ring min-h-[44px]"
                disabled={!canTry || !canSave}
                onClick={() => {
                  if (!canTry || !canSave) return;
                  setConfirmAction({ kind: "set" });
                }}
              >
                {t("usage.quota.save")}
              </button>
              {confirmAction !== null && editable && (
                <button
                  type="button"
                  className="v2-btn v2-btn-primary ui-focus-ring min-h-[44px]"
                  disabled={pending || reloading || !editable}
                  onClick={() => {
                    confirmSubmit();
                  }}
                >
                  {t("usage.quota.confirm")}
                </button>
              )}
              {feedback === "uncertain" && (
                <button
                  type="button"
                  className="v2-btn v2-btn-primary ui-focus-ring min-h-[44px]"
                  disabled={
                    reloading ||
                    pending ||
                    !editable ||
                    retryPayload === null ||
                    !policy
                  }
                  onClick={retryUncertain}
                >
                  {t("usage.quota.retry")}
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default QuotaDialog;
