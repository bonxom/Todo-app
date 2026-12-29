import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react";
import { ApiError } from "@/shared/services/apiError";
import {
  supportService,
  type ConsentSummary,
} from "@/shared/services/supportService";
import type { SettingsVersion } from "../types";
import { SettingsCard, SettingsFeedbackBanner } from "./SettingsPrimitives";
import {
  settingsBorderClass,
  settingsInputClass,
  settingsPrimaryButtonClass,
  settingsSecondaryButtonClass,
  settingsTextClass,
} from "./settingsStyles";

const SUPPORT_UI_ENABLED =
  import.meta.env.VITE_SUPPORT_DIAGNOSTICS_ENABLED === "true";

function errorKey(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === "network" || error.kind === "timeout") {
      return "owner.errors.network";
    }
    switch (error.serverCode) {
      case "SUPPORT_SELF_CONSENT":
        return "owner.errors.selfConsent";
      case "SUPPORT_STAFF_UNAVAILABLE":
        return "owner.errors.staffUnavailable";
      case "SUPPORT_DISABLED":
        return "owner.errors.disabled";
      case "SUPPORT_NOT_FOUND":
        return "owner.errors.notFound";
      case "SUPPORT_INVALID":
      case "COMMON_0005":
      case "VALIDATION_ERROR":
        return "owner.errors.invalidEmail";
    }
  }
  return "owner.errors.generic";
}

export interface SupportSettingsSectionProps {
  version: SettingsVersion;
  items: ConsentSummary[];
  onChange: () => void;
}

function ConfirmDialog({
  title,
  description,
  confirmLabel,
  busyLabel,
  cancelLabel,
  pending,
  danger,
  onCancel,
  onConfirm,
  initialFocusRef,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  busyLabel: string;
  cancelLabel: string;
  pending: boolean;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  initialFocusRef: RefObject<HTMLButtonElement | null>;
}) {
  const titleId = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    initialFocusRef.current?.focus();
  }, [initialFocusRef]);

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      if (!pending) onCancel();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    );
    if (!focusables || focusables.length === 0) return;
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

  return (
    <div
      className="fixed inset-[0] z-2000 flex items-center justify-center p-4 [background:rgb(14_34_39_/_38%)] [backdrop-filter:blur(8px)] max-sm:items-end max-sm:p-0"
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onKeyDown={handleKeyDown}
        className="w-full max-w-[460px] max-h-[min(92dvh,720px)] overflow-y-auto rounded-[var(--v2-radius-card)] border border-[var(--v2-border)] bg-[var(--v2-surface-solid)] p-5 text-[var(--v2-ink)] shadow-[var(--v2-shadow-lg)] max-sm:rounded-b-none"
      >
        <h2 id={titleId} className="mb-3 text-lg font-semibold tracking-tight">
          {title}
        </h2>
        <p
          id={descriptionId}
          className="mb-4 text-sm leading-relaxed text-[var(--v2-muted)]"
        >
          {description}
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            ref={initialFocusRef}
            type="button"
            className="v2-btn ui-focus-ring min-h-[44px]"
            onClick={onCancel}
            disabled={pending}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`v2-btn ui-focus-ring min-h-[44px] ${
              danger ? "text-[var(--color-danger)]" : "v2-btn-primary"
            }`}
            onClick={onConfirm}
            disabled={pending}
            aria-busy={pending}
          >
            {pending ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SupportSettingsSection({
  version,
  items,
  onChange,
}: SupportSettingsSectionProps) {
  const { t, i18n } = useTranslation("support");
  const [staffEmail, setStaffEmail] = useState("");
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [pendingGrant, setPendingGrant] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<string | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: "grant"; email: string }
    | { kind: "revoke"; consent: ConsentSummary }
    | null
  >(null);
  const grantTriggerRef = useRef<HTMLButtonElement | null>(null);
  const revokeTriggerRef = useRef<HTMLButtonElement | null>(null);
  const cancelRef = useRef<HTMLButtonElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const canGrant = SUPPORT_UI_ENABLED;
  const sorted = [...items].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt),
  );
  const canShowSection = canGrant || sorted.length > 0;
  if (!canShowSection) return null;

  const restoreFocus = (kind: "grant" | "revoke") => {
    const target =
      kind === "grant" ? grantTriggerRef.current : revokeTriggerRef.current;
    target?.focus();
  };

  const openGrant = (event: FormEvent) => {
    event.preventDefault();
    const email = staffEmail.trim();
    if (!email) {
      setFeedback({ tone: "error", message: t("owner.errors.invalidEmail") });
      return;
    }
    setFeedback(null);
    setDialog({ kind: "grant", email });
  };

  const openRevoke = (consent: ConsentSummary) => {
    setFeedback(null);
    setDialog({ kind: "revoke", consent });
  };

  const closeDialog = () => {
    const kind = dialog?.kind;
    setDialog(null);
    if (kind) {
      window.requestAnimationFrame(() => restoreFocus(kind));
    }
  };

  const submitGrant = async () => {
    if (!dialog || dialog.kind !== "grant" || pendingGrant) return;
    setPendingGrant(true);
    try {
      await supportService.grant(dialog.email);
      if (!mountedRef.current) return;
      setStaffEmail("");
      setFeedback({ tone: "success", message: t("owner.success.granted") });
      setDialog(null);
      onChange();
      window.requestAnimationFrame(() => grantTriggerRef.current?.focus());
    } catch (error) {
      if (!mountedRef.current) return;
      setFeedback({ tone: "error", message: t(errorKey(error)) });
      setDialog(null);
    } finally {
      if (mountedRef.current) setPendingGrant(false);
    }
  };

  const submitRevoke = async () => {
    if (!dialog || dialog.kind !== "revoke" || pendingRevoke) return;
    const id = dialog.consent.id;
    setPendingRevoke(id);
    try {
      await supportService.revoke(id);
      if (!mountedRef.current) return;
      setFeedback({ tone: "success", message: t("owner.success.revoked") });
      setDialog(null);
      onChange();
    } catch (error) {
      if (!mountedRef.current) return;
      setFeedback({ tone: "error", message: t(errorKey(error)) });
      setDialog(null);
    } finally {
      if (mountedRef.current) setPendingRevoke(null);
    }
  };

  const formatTime = (value: string) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString(i18n.language === "vi" ? "vi-VN" : "en-US");
  };

  return (
    <div className="space-y-4">
      <SettingsCard
        version={version}
        title={t("owner.heading")}
        description={t("owner.summary")}
      >
        {canGrant ? (
          <form onSubmit={openGrant} className="space-y-3">
            <div className="space-y-1.5">
              <label
                htmlFor="support-staff-email"
                className={`block text-sm font-semibold ${settingsTextClass(version, "primary")}`}
              >
                {t("owner.staffEmailLabel")}
              </label>
              <input
                id="support-staff-email"
                type="email"
                autoComplete="email"
                value={staffEmail}
                onChange={(event) => setStaffEmail(event.target.value)}
                placeholder={t("owner.staffEmailPlaceholder")}
                disabled={pendingGrant}
                className={`${settingsInputClass(version)} w-full min-h-[44px]`}
              />
            </div>
            <button
              ref={grantTriggerRef}
              type="submit"
              className={settingsPrimaryButtonClass(version)}
              disabled={pendingGrant}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                {pendingGrant ? t("owner.granting") : t("owner.grant")}
              </span>
            </button>
          </form>
        ) : (
          <p className={`m-0 text-sm ${settingsTextClass(version, "muted")}`}>
            {t("owner.summary")}
          </p>
        )}
      </SettingsCard>

      {feedback && (
        <SettingsFeedbackBanner
          version={version}
          tone={feedback.tone}
          message={feedback.message}
        />
      )}

      <SettingsCard version={version}>
        {sorted.length === 0 ? (
          <p className={`m-0 text-sm ${settingsTextClass(version, "muted")}`}>
            {t("owner.empty")}
          </p>
        ) : (
          <ul className="m-0 list-none space-y-3 p-0">
            {sorted.map((item) => {
              const stateKey =
                item.state === "ACTIVE"
                  ? "owner.state.active"
                  : item.state === "EXPIRED"
                    ? "owner.state.expired"
                    : "owner.state.revoked";
              const stateTone =
                item.state === "ACTIVE"
                  ? "bg-[var(--color-accent-soft)] text-[var(--color-accent)]"
                  : item.state === "EXPIRED"
                    ? "bg-[var(--color-warning-soft)] text-[var(--color-warning)]"
                    : "bg-[var(--color-surface-muted)] text-[var(--color-text-muted)]";
              return (
                <li
                  key={item.id}
                  className={`flex flex-col gap-3 rounded-[12px] border p-3.5 sm:flex-row sm:items-center sm:justify-between ${settingsBorderClass(version)}`}
                >
                  <div className="min-w-0 space-y-1">
                    <p
                      className={`m-0 break-all text-sm font-semibold ${settingsTextClass(version, "primary")}`}
                    >
                      {item.staffEmail}
                    </p>
                    <p
                      className={`m-0 text-xs ${settingsTextClass(version, "muted")}`}
                    >
                      <span>{t("owner.scopeLabel")}: </span>
                      <span>SYNC_DIAGNOSTICS</span>
                    </p>
                    <p
                      className={`m-0 text-xs ${settingsTextClass(version, "muted")}`}
                    >
                      {t("owner.expiresAt")}: {formatTime(item.expiresAt)}
                    </p>
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${stateTone}`}
                    >
                      {t(stateKey)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`${settingsSecondaryButtonClass(version)} !text-[var(--color-danger)] shrink-0`}
                    onClick={(event) => {
                      revokeTriggerRef.current = event.currentTarget;
                      openRevoke(item);
                    }}
                    disabled={pendingRevoke === item.id}
                  >
                    {pendingRevoke === item.id
                      ? t("owner.revoking")
                      : t("owner.revoke")}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SettingsCard>

      {dialog && (
        <ConfirmDialog
          title={
            dialog.kind === "grant"
              ? t("owner.confirmTitle")
              : t("owner.confirmRevokeTitle")
          }
          description={
            dialog.kind === "grant"
              ? t("owner.confirmGrantDescription", { email: dialog.email })
              : t("owner.confirmRevokeDescription")
          }
          confirmLabel={
            dialog.kind === "grant" ? t("owner.grant") : t("owner.revoke")
          }
          busyLabel={
            dialog.kind === "grant" ? t("owner.granting") : t("owner.revoking")
          }
          cancelLabel={t("owner.cancel")}
          pending={
            dialog.kind === "grant"
              ? pendingGrant
              : pendingRevoke === dialog.consent.id
          }
          danger={dialog.kind === "revoke"}
          onCancel={closeDialog}
          onConfirm={() =>
            dialog.kind === "grant" ? void submitGrant() : void submitRevoke()
          }
          initialFocusRef={cancelRef}
        />
      )}
    </div>
  );
}
