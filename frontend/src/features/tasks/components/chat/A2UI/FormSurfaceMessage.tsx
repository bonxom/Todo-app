import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, CheckCircle2, RotateCcw } from "lucide-react";
import { A2uiHost } from "@/shared/A2UI/A2uiHost";
import { createFormRegistry } from "@/shared/A2UI/formCatalog";
import type { UiActionLocation } from "@/shared/types/A2UI/uiAction";
import type { FormActionBinding } from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import { useUiForm } from "../../../hooks/A2UI/useUiForm";
import MarkdownText from "../MarkdownText";

export interface FormSurfaceMessageProps {
  surface: UiSurfaceEnvelope;
  location: UiActionLocation;
  bindings: FormActionBinding[];
  disabled?: boolean;
  onDirtyChange?: (surfaceId: string, dirty: boolean) => void;
}

export function FormSurfaceMessage({
  surface,
  location,
  bindings,
  disabled,
  onDirtyChange,
}: FormSurfaceMessageProps) {
  const { t } = useTranslation("agent");

  const {
    forms,
    actionStates,
    statusMessage,
    errorMessage,
    sessionRevision,
    invalidFocusTarget,
    dataPatches,
    onFieldChange,
    submitForm,
    retryForm,
    keepEditing,
    discardFormChanges,
  } = useUiForm({
    surface,
    location,
    bindings,
    disabled,
    onDirtyChange,
  });

  const containerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!invalidFocusTarget) return;
    const timer = window.setTimeout(() => {
      const root = containerRef.current;
      if (!root) return;
      const candidates = Array.from(
        root.querySelectorAll<HTMLElement>("[data-form-key][data-field-key]"),
      );
      const exactMatch = invalidFocusTarget.fieldKey
        ? candidates.find(
            (el) =>
              el.dataset.formKey === invalidFocusTarget.formKey &&
              el.dataset.fieldKey === invalidFocusTarget.fieldKey,
          )
        : undefined;
      const invalidMatch =
        exactMatch ??
        candidates.find(
          (el) =>
            el.dataset.formKey === invalidFocusTarget.formKey &&
            el.getAttribute("aria-invalid") === "true",
        );
      invalidMatch?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [invalidFocusTarget]);

  const registry = useMemo(
    () => createFormRegistry({ onFieldChange }),
    [onFieldChange],
  );
  const identityKey = `${sessionRevision}:${location.turnId ?? "saved"}:${surface.a2ui.surfaceId}:${surface.a2ui.catalogId}`;

  const conflictEntries = Object.entries(forms).filter(
    ([, sess]) => sess.conflict !== null,
  );
  const uncertainFormKeys = Object.entries(forms)
    .filter(([, sess]) => {
      if (!sess.pending) return false;
      const binding = bindings.find((b) => b.id === sess.pending?.actionId);
      return Boolean(
        binding && actionStates[binding.key]?.status === "uncertain",
      );
    })
    .map(([formKey]) => formKey);
  const uncertainSet = new Set(uncertainFormKeys);
  const dirtyNonConflictEntries = Object.entries(forms).filter(
    ([formKey, sess]) =>
      sess.conflict === null &&
      ((sess.dirty && !sess.pending) || uncertainSet.has(formKey)),
  );

  return (
    <div
      ref={containerRef}
      className="a2ui-form-surface flex min-w-0 flex-col gap-2"
    >
      <A2uiHost
        identityKey={identityKey}
        payload={surface.a2ui}
        registry={registry}
        dataPatches={dataPatches}
        fallback={<MarkdownText text={surface.text} />}
        onAction={async (action) => {
          const context = action.context as
            { actionId?: unknown; formKey?: unknown } | undefined;
          const actionId =
            typeof context?.actionId === "string"
              ? context.actionId
              : undefined;
          const formKey =
            typeof context?.formKey === "string" ? context.formKey : undefined;
          if (!actionId || !formKey) return;
          await submitForm(actionId, formKey);
        }}
      />

      {statusMessage && (
        <div
          className="flex items-center gap-2 rounded-[var(--radius-md,8px)] border border-[color-mix(in_srgb,var(--color-success,#2f7d5a)_30%,transparent)] bg-[var(--color-success-soft,#eaf5ef)] px-3 py-2 text-xs font-medium text-[var(--color-success,#2f7d5a)]"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={14} aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md,8px)] border border-[color-mix(in_srgb,var(--color-danger,#b25547)_35%,transparent)] bg-[var(--color-danger-soft,#fdf2f0)] px-3 py-2 text-xs font-medium text-[var(--color-danger,#b25547)]"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={14} aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          {uncertainFormKeys.map((formKey) => (
            <button
              key={formKey}
              type="button"
              onClick={() => void retryForm(formKey)}
              className="inline-flex min-h-[32px] cursor-pointer items-center gap-1 rounded-full border border-[color-mix(in_srgb,var(--color-danger,#b25547)_40%,transparent)] bg-[var(--color-surface,#ffffff)] px-3 py-1 text-xs font-semibold text-[var(--color-danger,#b25547)] hover:bg-[var(--color-danger-soft,#fdf2f0)]"
            >
              <RotateCcw size={12} aria-hidden="true" />
              <span>{t("uiActionRetry")}</span>
            </button>
          ))}
        </div>
      )}

      {dirtyNonConflictEntries.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {dirtyNonConflictEntries.map(([formKey]) => (
            <button
              key={formKey}
              type="button"
              data-discard-form={formKey}
              onClick={() => void discardFormChanges(formKey)}
              className="min-h-[32px] cursor-pointer rounded-full border border-[var(--color-line,#d0d7de)] bg-[var(--color-surface,#ffffff)] px-3 py-1 text-xs font-semibold text-[var(--color-text-muted,#57606a)] hover:text-[var(--color-text,#1f2328)]"
            >
              {t("uiFormDiscardDraft")}
            </button>
          ))}
        </div>
      )}

      {conflictEntries.map(([formKey, sess]) => (
        <div
          key={formKey}
          className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md,8px)] border border-[var(--color-warning,#a46a2a)] bg-[var(--color-surface-muted,#fffbeb)] px-3 py-2 text-xs text-[var(--color-text,#1f2328)]"
          role="alert"
        >
          <span>{sess.conflict?.message}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => keepEditing(formKey)}
              className="min-h-[32px] cursor-pointer rounded-full border border-[var(--color-line,#d0d7de)] bg-[var(--color-surface,#ffffff)] px-3 py-1 text-xs font-semibold hover:brightness-95"
            >
              {t("uiFormKeepMine")}
            </button>
            <button
              type="button"
              onClick={() => void discardFormChanges(formKey)}
              className="min-h-[32px] cursor-pointer rounded-full border border-[var(--color-danger,#b25547)] bg-[var(--color-surface,#ffffff)] px-3 py-1 text-xs font-semibold text-[var(--color-danger,#b25547)] hover:bg-[var(--color-danger-soft,#fdf2f0)]"
            >
              {t("uiFormDiscardDraft")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
