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
import type { Action, ActionResult, Detail } from "@/shared/types/admin";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  invalidateAdminActor,
  isAdminActorCurrent,
  readAdminActor,
  reconcileAdminAction,
  submitAdminAction,
  type AdminActionInput,
} from "../api/adminMutations";

const REASONS = [
  "SUPPORT_REQUEST",
  "SECURITY",
  "POLICY",
  "STAFF_CHANGE",
  "CORRECTION",
] as const;

type ReasonCode = (typeof REASONS)[number];
type Feedback = {
  kind: "conflict" | "uncertain" | "forbidden" | "notFound" | "generic";
} | null;

export interface AccessDialogProps {
  account: Detail;
}

function eligibleActions(account: Detail): Action[] {
  if (account.status === "SUSPENDED") return ["RESTORE"];
  if (account.role === "ADMIN") {
    return ["REVOKE_SESSIONS", "DEMOTE", "SUSPEND"];
  }
  return ["REVOKE_SESSIONS", "PROMOTE", "SUSPEND"];
}

export function AccessDialog({ account }: AccessDialogProps) {
  const userId = useAuthStore((state) => state.user?._id ?? state.user?.id);
  const isAdmin = useAuthStore((state) => state.user?.role === "ADMIN");
  const sessionRevision = useAuthStore((state) => state.sessionRevision);
  if (!userId || !isAdmin || userId === account.id) return null;
  return (
    <AccessControls
      key={account.id}
      account={account}
      sessionRevision={sessionRevision}
    />
  );
}

function AccessControls({
  account,
  sessionRevision,
}: {
  account: Detail;
  sessionRevision: number;
}) {
  const { t } = useTranslation("admin");
  const queryClient = useQueryClient();
  const titleId = useId();
  const reasonId = useId();
  const triggerRef = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const pendingRef = useRef(false);
  const mountedRef = useRef(true);
  const openActorRef = useRef<{ id: string; revision: number } | null>(null);
  const [openAction, setOpenAction] = useState<Action | null>(null);
  const [reason, setReason] = useState<ReasonCode | "">("");
  const [pending, setPending] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [success, setSuccess] = useState(false);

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
    setReconciling(false);
    setOpenAction(null);
    setReason("");
    setFeedback(null);
  }, []);

  // Session/actor change while the dialog is open closes it without keeping
  // pending work or feedback from the previous identity.
  useEffect(() => {
    if (openAction === null) return;
    const opened = openActorRef.current;
    const actor = readAdminActor();
    if (
      !actor ||
      !opened ||
      actor.id === account.id ||
      actor.id !== opened.id ||
      actor.revision !== opened.revision
    ) {
      closeDialog();
    }
  }, [sessionRevision, openAction, account.id, closeDialog]);

  // Privilege loss unmounts the controls via the parent guard; still abort.
  useEffect(() => {
    if (!readAdminActor()) {
      abortRef.current?.abort();
      setOpenAction(null);
    }
  }, [sessionRevision]);

  useEffect(() => {
    if (openAction !== null) {
      cancelRef.current?.focus();
      return;
    }
    const trigger = triggerRef.current;
    triggerRef.current = null;
    if (trigger?.isConnected) trigger.focus();
  }, [openAction]);

  const openDialog = (action: Action, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    openActorRef.current = readAdminActor();
    abortRef.current?.abort();
    abortRef.current = null;
    pendingRef.current = false;
    setPending(false);
    setReconciling(false);
    setReason("");
    setFeedback(null);
    setSuccess(false);
    setOpenAction(action);
  };

  const handleDialogKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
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

  const submit = async () => {
    if (!openAction || reason === "" || pendingRef.current) return;
    const actor = readAdminActor();
    if (!actor) return;
    const input: AdminActionInput = {
      action: openAction,
      reasonCode: reason,
      expectedRevision: account.accessRevision,
    };
    const controller = new AbortController();
    abortRef.current = controller;
    pendingRef.current = true;
    setPending(true);
    setFeedback(null);
    let result: ActionResult;
    try {
      result = await submitAdminAction(account.id, input, controller.signal);
    } catch (error) {
      if (controller.signal.aborted || !mountedRef.current) return;
      pendingRef.current = false;
      setPending(false);
      if (!isAdminActorCurrent(actor)) return;
      if (error instanceof ApiError) {
        if (error.status === 401) {
          return;
        }
        if (error.status === 409) {
          setReason("");
          setFeedback({ kind: "conflict" });
          await invalidateAdminActor(queryClient, actor).catch(() => undefined);
          return;
        }
        if (error.status === 403) {
          setFeedback({ kind: "forbidden" });
          return;
        }
        if (error.status === 404) {
          setFeedback({ kind: "notFound" });
          return;
        }
        if (error.status === undefined || error.kind !== "http") {
          setReconciling(true);
          setReason("");
          setFeedback({ kind: "uncertain" });
          try {
            await reconcileAdminAction(
              queryClient,
              actor,
              account.id,
              controller.signal,
            );
          } finally {
            if (mountedRef.current) setReconciling(false);
          }
          return;
        }
      }
      setFeedback({ kind: "generic" });
      return;
    }
    if (controller.signal.aborted || !mountedRef.current) return;
    if (!isAdminActorCurrent(actor)) return;
    setReason("");
    await invalidateAdminActor(queryClient, actor).catch(() => undefined);
    if (!mountedRef.current || !isAdminActorCurrent(actor)) return;
    pendingRef.current = false;
    setPending(false);
    setOpenAction(null);
    setSuccess(result.eventId.length > 0);
  };

  const currentActor = readAdminActor();
  const actions = eligibleActions(account);
  const eligible = openAction ? actions.includes(openAction) : false;
  const canSubmit =
    openAction !== null &&
    reason !== "" &&
    !pending &&
    !reconciling &&
    eligible &&
    currentActor !== null;
  const feedbackKey =
    feedback === null ? null : (`actions.errors.${feedback.kind}` as const);

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <button
            key={action}
            type="button"
            className={[
              "v2-btn ui-focus-ring min-h-[44px]",
              action === "PROMOTE" ? "v2-btn-primary" : "",
              action === "SUSPEND" || action === "DEMOTE"
                ? "text-[var(--color-danger)]"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onClick={(event) => openDialog(action, event.currentTarget)}
          >
            {t(`actions.labels.${action}`)}
          </button>
        ))}
      </div>
      {success && (
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-[var(--v2-success)]"
        >
          {t("actions.success")}
        </p>
      )}
      {openAction !== null && (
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
            aria-labelledby={titleId}
            onKeyDown={handleDialogKeyDown}
            className="w-full max-w-[460px] max-h-[min(92dvh,720px)] overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-5 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none"
          >
            <h2
              id={titleId}
              className="mb-3 text-lg font-semibold tracking-tight"
            >
              {t(`actions.labels.${openAction}`)}
            </h2>
            <div className="mb-3 space-y-1 text-sm">
              <p className="break-words font-medium">{account.email}</p>
              <p className="text-[var(--v2-muted)]">
                {t("actions.currentState", {
                  role: t(`actions.roles.${account.role}`),
                  status: t(`actions.statuses.${account.status}`),
                })}
              </p>
            </div>
            <p className="mb-3 text-sm text-[var(--v2-ink)]">
              {t(`actions.consequences.${openAction}`)}
            </p>
            {openAction === "RESTORE" && account.role === "ADMIN" && (
              <p className="mb-3 rounded-[var(--v2-radius-control)] border border-[var(--v2-warning)] p-3 text-sm text-[var(--v2-warning)]">
                {t("actions.restoreAdminWarning")}
              </p>
            )}
            <label
              htmlFor={reasonId}
              className="mb-1 block text-sm font-medium"
            >
              {t("actions.reasonLabel")}
            </label>
            <select
              id={reasonId}
              className="v2-select v2-input mb-3 min-h-[44px] w-full"
              value={reason}
              disabled={pending || reconciling}
              onChange={(event) =>
                setReason(event.target.value as ReasonCode | "")
              }
            >
              <option value="">{t("actions.reasonPlaceholder")}</option>
              {REASONS.map((code) => (
                <option key={code} value={code}>
                  {t(`actions.reasons.${code}`)}
                </option>
              ))}
            </select>
            {feedbackKey && (
              <p
                role="alert"
                className="mb-3 text-sm text-[var(--color-danger)]"
              >
                {t(feedbackKey)}
              </p>
            )}
            {(pending || reconciling) && (
              <p
                role="status"
                aria-live="polite"
                className="mb-3 text-sm text-[var(--v2-muted)]"
              >
                {reconciling
                  ? t("actions.errors.uncertain")
                  : t("actions.submitting")}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <button
                ref={cancelRef}
                type="button"
                className="v2-btn ui-focus-ring min-h-[44px]"
                onClick={closeDialog}
              >
                {t("actions.cancel")}
              </button>
              <button
                type="button"
                className={[
                  "v2-btn ui-focus-ring min-h-[44px]",
                  openAction === "PROMOTE" || openAction === "RESTORE"
                    ? "v2-btn-primary"
                    : "text-[var(--color-danger)]",
                ].join(" ")}
                disabled={!canSubmit}
                aria-busy={pending || reconciling}
                onClick={() => {
                  void submit();
                }}
              >
                {t(`actions.labels.${openAction}`)}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default AccessDialog;
