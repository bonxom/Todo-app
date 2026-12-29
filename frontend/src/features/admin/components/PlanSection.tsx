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
import { adminKeys } from "../api/adminKeys";
import { isAdminActorCurrent, readAdminActor } from "../api/adminMutations";
import { useAdminActor } from "../api/adminQueries";
import { useCanAdmin } from "../api/capabilities";
import {
  useAdminEntitlements,
  useAssignPlanMutation,
  type AccountPlan,
  type PlanReason,
} from "../api/entitlements";

const PLAN_OPTIONS: AccountPlan[] = ["FREE", "PRO"];

function formatBytes(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

const PLAN_REASONS: PlanReason[] = [
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
];

type Feedback =
  | "conflict"
  | "uncertain"
  | "forbidden"
  | "writesDisabled"
  | "notFound"
  | "generic";

export interface PlanSectionProps {
  accountId: string;
  accountEmail: string;
  isSelf: boolean;
}

export function PlanSection({
  accountId,
  accountEmail,
  isSelf,
}: PlanSectionProps) {
  const { t } = useTranslation("entitlements");
  const canReadPlans = useCanAdmin("accounts.readPlans");
  const canManagePlans = useCanAdmin("accounts.managePlans");
  const actor = useAdminActor();
  const queryClient = useQueryClient();
  const headingId = useId();
  const dialogTitleId = useId();
  const newPlanId = useId();
  const reasonId = useId();
  const query = useAdminEntitlements(accountId, {
    enabled: canReadPlans && accountId !== "",
  });
  const mutation = useAssignPlanMutation();
  const data = query.data;

  const [open, setOpen] = useState(false);
  const [selectedPlan, setSelectedPlan] = useState<AccountPlan | "">("");
  const [reason, setReason] = useState<PlanReason | "">("");
  const [pending, setPending] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [capabilityDenied, setCapabilityDenied] = useState(false);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);
  const openedRef = useRef(false);
  const openActorRef = useRef<{ id: string; revision: number } | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const closeDialog = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    setPending(false);
    setReloading(false);
    setOpen(false);
    setSelectedPlan("");
    setReason("");
    setFeedback(null);
  }, []);

  useEffect(() => {
    if (open) {
      openedRef.current = true;
      cancelRef.current?.focus();
      return;
    }
    if (!openedRef.current) return;
    openedRef.current = false;
    const trigger = triggerRef.current;
    if (trigger?.isConnected) trigger.focus();
  }, [open]);

  // Actor or session change while open closes without carrying pending state.
  useEffect(() => {
    if (!open) return;
    const opened = openActorRef.current;
    if (
      !opened ||
      opened.id !== actor.id ||
      opened.revision !== actor.revision
    ) {
      closeDialog();
    }
  }, [actor.id, actor.revision, open, closeDialog]);

  // Privilege loss closes an open dialog and disables changes.
  useEffect(() => {
    if (!canManagePlans || isSelf) closeDialog();
  }, [canManagePlans, isSelf, closeDialog]);

  if (!canReadPlans) return null;

  const writesEnabled = data?.writesEnabled === true;
  const editable =
    writesEnabled &&
    canManagePlans &&
    !isSelf &&
    !capabilityDenied &&
    data !== undefined;
  const locked = !editable || pending || reloading;
  const planUnchanged =
    data !== undefined &&
    selectedPlan !== "" &&
    selectedPlan === data.account.plan;
  const canSubmit =
    editable &&
    !pending &&
    !reloading &&
    selectedPlan !== "" &&
    reason !== "" &&
    !planUnchanged;

  const openDialog = () => {
    if (!editable) return;
    openActorRef.current = readAdminActor();
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    setPending(false);
    setReloading(false);
    setSelectedPlan("");
    setReason("");
    setFeedback(null);
    setOpen(true);
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      event.preventDefault();
      if (!pendingRef.current) closeDialog();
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

  const submit = async () => {
    const current = dataRef.current;
    if (!current || locked || pendingRef.current) return;
    if (selectedPlan === "" || reason === "") return;
    if (selectedPlan === current.account.plan) return;
    const session = readAdminActor();
    if (!session) return;
    pendingRef.current = true;
    setPending(true);
    setFeedback(null);
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    try {
      await mutation.mutateAsync({
        id: accountId,
        input: {
          plan: selectedPlan,
          expectedPlanRevision: current.account.planRevision,
          reasonCode: reason,
        },
      });
      if (controller.signal.aborted || !mountedRef.current) return;
      if (!isAdminActorCurrent(session)) return;
      pendingRef.current = false;
      setPending(false);
      await queryClient
        .invalidateQueries({
          queryKey: adminKeys.actor(session.id, session.revision),
        })
        .catch(() => undefined);
      if (!mountedRef.current || !isAdminActorCurrent(session)) return;
      closeDialog();
    } catch (error) {
      if (controller.signal.aborted || !mountedRef.current) {
        pendingRef.current = false;
        return;
      }
      pendingRef.current = false;
      setPending(false);
      if (!isAdminActorCurrent(session)) return;
      setSelectedPlan("");
      setReason("");
      const status = error instanceof ApiError ? error.status : undefined;
      if (status === 401) return;
      if (status === 409) {
        setFeedback("conflict");
        setReloading(true);
        try {
          await query.refetch();
        } finally {
          if (mountedRef.current) setReloading(false);
        }
        return;
      }
      if (status === 403) {
        setCapabilityDenied(true);
        setFeedback("forbidden");
        void query.refetch().catch(() => undefined);
        return;
      }
      if (status === 404) {
        setFeedback("notFound");
        void query.refetch().catch(() => undefined);
        return;
      }
      if (status === 503) {
        setFeedback("writesDisabled");
        setReloading(true);
        try {
          await query.refetch();
        } finally {
          if (mountedRef.current) setReloading(false);
        }
        return;
      }
      setFeedback("uncertain");
      setReloading(true);
      try {
        await query.refetch();
      } finally {
        if (mountedRef.current) setReloading(false);
      }
    }
  };

  const triggerLabel = isSelf ? undefined : t("admin.changePlan");
  const showChangeButton = canReadPlans && !isSelf && data !== undefined;

  return (
    <section
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3
          id={headingId}
          className="m-0 text-sm font-semibold text-[var(--v2-ink)]"
        >
          {t("admin.heading")}
        </h3>
        {showChangeButton && (
          <button
            ref={triggerRef}
            type="button"
            className="v2-btn ui-focus-ring min-h-[44px]"
            disabled={!editable}
            aria-label={triggerLabel}
            onClick={openDialog}
          >
            {t("admin.changePlan")}
          </button>
        )}
      </div>

      {query.isPending ? (
        <p role="status" className="m-0 text-sm text-[var(--v2-muted)]">
          {t("admin.loading")}
        </p>
      ) : query.isError && !data ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-3"
        >
          <span className="text-sm text-[var(--v2-ink)]">
            {t("admin.loadError")}
          </span>
          <button
            type="button"
            className="v2-btn ui-focus-ring min-h-[44px]"
            onClick={() => {
              void query.refetch();
            }}
          >
            {t("admin.retry")}
          </button>
        </div>
      ) : data ? (
        <>
          <p className="m-0 break-all text-sm text-[var(--v2-muted)]">
            {data.account.email}
          </p>

          <dl className="m-0 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.currentPlan")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {t(`admin.plans.${data.account.plan}`)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.planRevision")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {data.account.planRevision}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.planDefaultAiLimit")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {data.limits.planDefaultAiOperationsPerDay}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.overrideLimit")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {data.limits.overrideLimit === null
                  ? t("admin.overrideNone")
                  : data.limits.overrideLimit}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.effectiveAiLimit")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {data.limits.aiOperationsPerDay}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.usedToday")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {`${data.usage.aiOperationsToday} / ${data.limits.aiOperationsPerDay}`}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.remainingToday")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {data.usage.aiRemainingToday}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.storage")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {`${formatBytes(data.usage.storageBytes)} / ${formatBytes(data.limits.storageBytes)}`}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs font-semibold text-[var(--v2-muted)]">
                {t("admin.mode")}
              </dt>
              <dd className="m-0 mt-1 text-sm font-semibold text-[var(--v2-ink)]">
                {t(
                  data.mode === "enforce"
                    ? "admin.modeEnforce"
                    : "admin.modeReportOnly",
                )}
              </dd>
            </div>
          </dl>

          {(data.usage.aiOverLimitToday || data.usage.storageOverLimit) && (
            <p
              role="status"
              className="m-0 rounded-[var(--v2-radius-control)] border border-[var(--v2-warning)] p-2 text-xs font-semibold text-[var(--v2-warning)]"
            >
              {t("admin.overLimit")}
            </p>
          )}

          {isSelf ? (
            <p className="m-0 text-sm text-[var(--v2-muted)]">
              {t("admin.selfChange")}
            </p>
          ) : !canManagePlans ? (
            <p className="m-0 text-sm text-[var(--v2-muted)]">
              {t("admin.readOnly")}
            </p>
          ) : !writesEnabled ? (
            <p className="m-0 text-sm text-[var(--v2-muted)]">
              {t("admin.writesDisabled")}
            </p>
          ) : null}

          <section className="flex min-w-0 flex-col gap-2">
            <h4 className="m-0 text-xs font-semibold text-[var(--v2-muted)]">
              {t("admin.recentEvents")}
            </h4>
            {data.recentPlanEvents.length === 0 ? (
              <p className="m-0 text-sm text-[var(--v2-muted)]">
                {t("admin.noEvents")}
              </p>
            ) : (
              <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0">
                {data.recentPlanEvents.map((event) => (
                  <li
                    key={event.id}
                    className="flex min-w-0 flex-col gap-0.5 rounded-[var(--v2-radius-control)] border border-[var(--v2-border)] p-2 text-xs text-[var(--v2-muted)]"
                  >
                    <span className="font-semibold text-[var(--v2-ink)]">
                      {t(`admin.reasons.${event.reasonCode}`)}
                    </span>
                    <span>
                      {`${t(`admin.plans.${event.before.plan}`)} → ${t(
                        `admin.plans.${event.after.plan}`,
                      )}`}
                      {` · ${t("admin.planRevision")} ${event.after.planRevision}`}
                    </span>
                    <span className="break-all">{event.occurredAt}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}

      {open && data && (
        <div
          className="fixed inset-[0] z-2000 flex items-center justify-center p-4 [background:rgb(14_34_39_/_38%)] [backdrop-filter:blur(8px)] max-sm:items-end max-sm:p-0"
          onClick={(event) => {
            if (event.target === event.currentTarget && !pendingRef.current) {
              closeDialog();
            }
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-busy={pending || reloading}
            aria-labelledby={dialogTitleId}
            onKeyDown={handleKeyDown}
            className="w-full max-w-[540px] max-h-[min(92dvh,780px)] min-w-0 overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-5 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none"
          >
            <h2
              id={dialogTitleId}
              className="m-0 mb-3 text-lg font-semibold tracking-tight text-[var(--v2-ink)]"
            >
              {t("admin.dialogTitle")}
            </h2>

            <p className="m-0 mb-3 break-all text-sm text-[var(--v2-muted)]">
              {t("admin.targetEmail")}:{" "}
              <span className="font-semibold text-[var(--v2-ink)]">
                {accountEmail}
              </span>
            </p>

            <p className="m-0 mb-3 text-sm text-[var(--v2-ink)]">
              {t("admin.current")}:{" "}
              <span className="font-semibold">
                {t(`admin.plans.${data.account.plan}`)}
              </span>
            </p>

            {feedback && (
              <p
                role="alert"
                className="m-0 mb-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-warning)] p-2 text-sm text-[var(--v2-warning)]"
              >
                {feedback === "conflict"
                  ? t("admin.conflict")
                  : feedback === "forbidden"
                    ? t("admin.forbidden")
                    : feedback === "writesDisabled"
                      ? t("admin.writesDisabled")
                      : feedback === "notFound"
                        ? t("admin.error")
                        : t("admin.error")}
              </p>
            )}

            <div className="mb-3 flex min-w-0 flex-col gap-1">
              <label
                htmlFor={newPlanId}
                className="text-xs font-semibold text-[var(--v2-muted)]"
              >
                {t("admin.newPlanLabel")}
              </label>
              <select
                id={newPlanId}
                className="v2-select v2-input ui-focus-ring min-h-[44px]"
                value={selectedPlan}
                disabled={locked}
                onChange={(event) => {
                  const value = event.target.value;
                  setSelectedPlan(
                    value === "FREE" || value === "PRO" ? value : "",
                  );
                }}
              >
                <option value="">{t("admin.reasonPlaceholder")}</option>
                {PLAN_OPTIONS.map((plan) => (
                  <option key={plan} value={plan}>
                    {t(`admin.plans.${plan}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="mb-3 flex min-w-0 flex-col gap-1">
              <label
                htmlFor={reasonId}
                className="text-xs font-semibold text-[var(--v2-muted)]"
              >
                {t("admin.reasonLabel")}
              </label>
              <select
                id={reasonId}
                className="v2-select v2-input ui-focus-ring min-h-[44px]"
                value={reason}
                disabled={locked}
                onChange={(event) => {
                  const value = event.target.value;
                  setReason(
                    (PLAN_REASONS as string[]).includes(value)
                      ? (value as PlanReason)
                      : "",
                  );
                }}
              >
                <option value="">{t("admin.reasonPlaceholder")}</option>
                {PLAN_REASONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`admin.reasons.${value}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="mb-4 flex min-w-0 flex-col gap-1 text-sm text-[var(--v2-muted)]">
              <p className="m-0">{t("admin.consequenceImmediate")}</p>
              <p className="m-0">{t("admin.consequenceExisting")}</p>
              <p className="m-0">{t("admin.consequenceOverride")}</p>
              <p className="m-0">{t("admin.consequenceNoBilling")}</p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                ref={cancelRef}
                type="button"
                className="v2-btn ui-focus-ring min-h-[44px]"
                disabled={pending}
                onClick={closeDialog}
              >
                {t("admin.cancel")}
              </button>
              <button
                type="button"
                className="v2-btn v2-btn-primary ui-focus-ring min-h-[44px]"
                disabled={!canSubmit || locked}
                onClick={() => {
                  void submit();
                }}
              >
                {pending ? t("admin.saving") : t("admin.confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
