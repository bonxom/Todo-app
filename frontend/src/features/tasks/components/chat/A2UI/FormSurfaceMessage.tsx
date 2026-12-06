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

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function removePreviewControls(
  surface: UiSurfaceEnvelope,
  bindings: FormActionBinding[],
): UiSurfaceEnvelope {
  const previews = bindings.filter(
    (binding) => binding.name === "tasks.preview",
  );
  if (previews.length === 0) return surface;
  const forms = new Set(previews.map((binding) => binding.formKey));
  const actions = new Set(previews.map((binding) => binding.id));
  const results = new Set(
    previews.map((binding) => `/results/${binding.resultKey}`),
  );
  const copy = structuredClone(surface);
  for (const message of copy.a2ui.messages) {
    const update = record(message.updateComponents);
    if (update && Array.isArray(update.components)) {
      const components = update.components
        .map(record)
        .filter((node) => node !== undefined);
      const removed = new Set<unknown>();
      for (const node of components) {
        const context = record(record(record(node.action)?.event)?.context);
        if (
          ((node.component === "Input" ||
            node.component === "Select" ||
            node.component === "Slider") &&
            forms.has(String(node.formKey))) ||
          (node.component === "Button" &&
            (actions.has(String(context?.actionId)) ||
              forms.has(String(context?.formKey)))) ||
          (node.component === "Table" &&
            results.has(String(record(node.rows)?.path)))
        )
          removed.add(node.id);
      }
      let changed = true;
      while (changed) {
        changed = false;
        for (const node of components) {
          if (
            !removed.has(node.id) &&
            Array.isArray(node.children) &&
            node.children.length > 0 &&
            node.children.every((id) => removed.has(id))
          ) {
            removed.add(node.id);
            changed = true;
          }
        }
      }
      update.components = components
        .filter((node) => !removed.has(node.id))
        .map((node) =>
          Array.isArray(node.children)
            ? {
                ...node,
                children: node.children.filter((id) => !removed.has(id)),
              }
            : node,
        );
    }
    const value = record(record(message.updateDataModel)?.value);
    if (value) {
      for (const binding of previews) {
        const formData = record(value.forms);
        const formState = record(value.formState);
        const actionState = record(value.actionState);
        const resultData = record(value.results);
        if (formData) delete formData[binding.formKey];
        if (formState) delete formState[binding.formKey];
        if (actionState) delete actionState[binding.key];
        if (resultData) delete resultData[binding.resultKey];
      }
    }
  }
  return copy;
}

export function FormSurfaceMessage(props: FormSurfaceMessageProps) {
  const editSurface = useMemo(
    () => removePreviewControls(props.surface, props.bindings),
    [props.surface, props.bindings],
  );
  if (
    props.bindings.length > 0 &&
    props.bindings.every((binding) => binding.name === "tasks.preview")
  ) {
    return <MarkdownText text={props.surface.text} />;
  }
  return (
    <EditableFormSurfaceMessage
      {...props}
      surface={editSurface}
      bindings={props.bindings.filter(
        (binding) => binding.name === "task.update",
      )}
    />
  );
}

function EditableFormSurfaceMessage({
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
  const hasCardRoot = useMemo(() => {
    const updateMsg = surface.a2ui.messages.find(
      (m) => m && typeof m === "object" && "updateComponents" in m,
    ) as
      | {
          updateComponents?: {
            components?: Array<{ id?: string; component?: string }>;
          };
        }
      | undefined;
    const root = updateMsg?.updateComponents?.components?.find(
      (c) => c.id === "root",
    );
    return root?.component === "Card";
  }, [surface]);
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
      data-bounded-card="true"
      className={`a2ui-form-surface flex min-w-0 flex-col gap-2.5 ${
        hasCardRoot
          ? ""
          : "rounded-[var(--v2-radius-card,var(--radius-xl,12px))] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] p-3.5 shadow-[var(--v2-shadow-sm,var(--shadow-xs))]"
      }`.trim()}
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
          className="flex items-center gap-2 rounded-[10px] border border-[color-mix(in_srgb,var(--v2-success,var(--color-success,#2f7d5a))_30%,transparent)] bg-[var(--color-success-soft,#eaf4ef)] px-3 py-2 text-[0.78rem] font-medium text-[var(--v2-success,var(--color-success,#2f7d5a))]"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
          <span>{statusMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[color-mix(in_srgb,var(--color-danger,#b25547)_32%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] px-3 py-2 text-[0.78rem] font-medium text-[var(--color-danger,#b25547)]"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          {uncertainFormKeys.map((formKey) => (
            <button
              key={formKey}
              type="button"
              onClick={() => void retryForm(formKey)}
              className="task-proposal-glass-btn relative inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3 py-1 text-[0.76rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_85%)),0_3px_10px_-6px_rgb(16_45_55_/_18%)] backdrop-blur-[12px]"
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
              className="task-proposal-glass-btn relative inline-flex min-h-[34px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3 py-1 text-[0.76rem] font-semibold !text-[var(--v2-muted,var(--color-text-muted,#667085))] shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_85%))] backdrop-blur-[12px] hover:!text-[var(--v2-ink,var(--color-text,#1f2328))]"
            >
              {t("uiFormDiscardDraft")}
            </button>
          ))}
        </div>
      )}

      {conflictEntries.map(([formKey, sess]) => (
        <div
          key={formKey}
          className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[color-mix(in_srgb,var(--v2-warning,var(--color-warning,#a46a2a))_45%,transparent)] bg-[var(--color-warning-soft,#faf0df)] px-3 py-2.5 text-[0.78rem] text-[var(--v2-ink,var(--color-text,#1f2328))]"
          role="alert"
        >
          <span>{sess.conflict?.message}</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => keepEditing(formKey)}
              className="task-proposal-glass-btn relative inline-flex min-h-[34px] cursor-pointer items-center overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3 py-1 text-[0.76rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_85%))] backdrop-blur-[12px]"
            >
              {t("uiFormKeepMine")}
            </button>
            <button
              type="button"
              onClick={() => void discardFormChanges(formKey)}
              className="task-proposal-glass-btn relative inline-flex min-h-[34px] cursor-pointer items-center overflow-hidden rounded-full border border-[color-mix(in_srgb,var(--color-danger,#b25547)_35%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] px-3 py-1 text-[0.76rem] font-semibold text-[var(--color-danger,#b25547)] backdrop-blur-[12px] hover:brightness-95"
            >
              {t("uiFormDiscardDraft")}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
