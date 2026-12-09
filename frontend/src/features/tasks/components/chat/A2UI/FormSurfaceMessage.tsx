import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, CheckCircle2, RefreshCw, RotateCcw } from "lucide-react";
import { A2uiHost } from "@/shared/A2UI/A2uiHost";
import { formatDateTime } from "@/shared/utils/dateTime";
import {
  createContextualFormRegistry,
  createFormRegistry,
} from "@/shared/A2UI/formCatalog";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionSummary,
  type ContextualValue,
} from "@/shared/types/A2UI/contextualUi";
import type { UiActionLocation } from "@/shared/types/A2UI/uiAction";
import type { FormActionBinding } from "@/shared/types/A2UI/uiForm";
import type { UiSurfaceEnvelope } from "@/shared/types/A2UI/uiSurface";
import {
  useUiAction,
  type ContextualFixedActionBinding,
} from "../../../hooks/A2UI/useUiAction";
import {
  useUiForm,
  type AnyFormActionBinding,
} from "../../../hooks/A2UI/useUiForm";
import MarkdownText from "../MarkdownText";
import {
  ContextualDeleteConfirmPanel,
  ContextualSummaryBar,
} from "./ContextualActionOverlays";

export interface FormSurfaceMessageProps {
  surface: UiSurfaceEnvelope;
  location: UiActionLocation;
  bindings: AnyFormActionBinding[];
  fixedBindings?: ContextualFixedActionBinding[];
  disabled?: boolean;
  isHistorical?: boolean;
  onDirtyChange?: (surfaceId: string, dirty: boolean) => void;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isLegacyPreviewBinding(
  binding: AnyFormActionBinding,
): binding is Extract<FormActionBinding, { name: "tasks.preview" }> {
  return !("mode" in binding) && binding.name === "tasks.preview";
}

function removePreviewControls(
  surface: UiSurfaceEnvelope,
  bindings: AnyFormActionBinding[],
): UiSurfaceEnvelope {
  if (surface.a2ui.catalogId === UI_INTERACTIVE_V3_CATALOG_ID) {
    return surface;
  }
  const previews = bindings.filter(isLegacyPreviewBinding);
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
  const isContextual =
    props.surface.a2ui.catalogId === UI_INTERACTIVE_V3_CATALOG_ID;
  const editSurface = useMemo(
    () => removePreviewControls(props.surface, props.bindings),
    [props.surface, props.bindings],
  );
  if (
    !isContextual &&
    props.bindings.length > 0 &&
    props.bindings.every(isLegacyPreviewBinding)
  ) {
    return <MarkdownText text={props.surface.text} />;
  }
  return (
    <EditableFormSurfaceMessage
      {...props}
      surface={editSurface}
      bindings={
        isContextual
          ? props.bindings
          : props.bindings.filter((binding) => !isLegacyPreviewBinding(binding))
      }
    />
  );
}

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

const formatDisplayValue = (
  val: unknown,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string => {
  if (val === null || val === undefined || val === "") return "—";
  const str = String(val);
  if (ISO_TIMESTAMP_REGEX.test(str)) {
    return formatDateTime(str, str);
  }
  return t(`contextualFieldValues.${str}`, { defaultValue: str });
};

function EditableFormSurfaceMessage({
  surface,
  location,
  bindings,
  fixedBindings = [],
  disabled,
  isHistorical,
  onDirtyChange,
}: FormSurfaceMessageProps) {
  const { t } = useTranslation("agent");
  const isContextual = surface.a2ui.catalogId === UI_INTERACTIVE_V3_CATALOG_ID;

  const {
    forms,
    actionStates,
    fieldMeta,
    statusMessage,
    errorMessage,
    loadingLatestForms,
    serverExecutionDisabled,
    sessionRevision,
    invalidFocusTarget,
    dataPatches: formDataPatches,
    onFieldChange,
    onFieldValidityChange,
    submitForm,
    retryForm,
    keepEditing,
    discardFormChanges,
    loadLatestBaseline,
    acceptBaselineRecovery,
  } = useUiForm({
    surface,
    location,
    bindings,
    disabled,
    isHistorical,
    onDirtyChange,
  });

  const fixedAction = useUiAction({
    surface: isContextual ? surface : undefined,
    location,
    bindings: isContextual ? fixedBindings : [],
    disabled: Boolean(disabled || serverExecutionDisabled),
  });

  const [pendingDeleteBinding, setPendingDeleteBinding] =
    useState<ContextualFixedActionBinding | null>(null);
  const [pendingDiscardRecoveryForm, setPendingDiscardRecoveryForm] = useState<
    string | null
  >(null);
  const [lastActionSource, setLastActionSource] = useState<"form" | "fixed">(
    "form",
  );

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
    () =>
      isContextual
        ? createContextualFormRegistry({
            onFieldChange: (formKey, fieldKey, value: ContextualValue) =>
              onFieldChange(formKey, fieldKey, value),
            onFieldValidityChange,
          })
        : createFormRegistry({
            onFieldChange: (formKey, fieldKey, value) =>
              onFieldChange(formKey, fieldKey, value),
          }),
    [isContextual, onFieldChange, onFieldValidityChange],
  );

  const dataPatches = useMemo(() => {
    if (!isContextual || fixedBindings.length === 0) return formDataPatches;
    const merged: Record<string, unknown> = { ...formDataPatches };
    for (const fb of fixedBindings) {
      if (fixedAction.states[fb.id]) {
        merged[`/actionState/${fb.key}`] = fixedAction.states[fb.id];
      }
    }
    return merged;
  }, [isContextual, fixedBindings, formDataPatches, fixedAction.states]);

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

  const summaries = useMemo<ContextualActionSummary[]>(() => {
    if (!isContextual) return [];
    const list: ContextualActionSummary[] = [];
    for (const b of bindings) {
      if ("summary" in b && b.summary) list.push(b.summary);
    }
    for (const fb of fixedBindings) {
      if (fb.summary) list.push(fb.summary);
    }
    return list;
  }, [isContextual, bindings, fixedBindings]);

  const hasProposedDraft = useMemo(
    () =>
      isContextual &&
      Object.values(forms).some(
        (sess) => Boolean(sess.proposed) && sess.dirty && !sess.committed,
      ),
    [isContextual, forms],
  );

  const identityKey = `${sessionRevision}:${location.turnId ?? "saved"}:${surface.a2ui.surfaceId}:${surface.a2ui.catalogId}`;

  const conflictEntries = Object.entries(forms).filter(
    ([, sess]) => sess.conflict !== null || Boolean(sess.recoveryRequired),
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
  const uncertainFixedBindings = isContextual
    ? fixedBindings.filter(
        (b) => fixedAction.states[b.id]?.status === "uncertain",
      )
    : [];
  const uncertainSet = new Set(uncertainFormKeys);
  const dirtyNonConflictEntries = Object.entries(forms).filter(
    ([formKey, sess]) =>
      sess.conflict === null &&
      !sess.recoveryRequired &&
      ((sess.dirty && !sess.pending) || uncertainSet.has(formKey)),
  );

  const combinedStatus =
    lastActionSource === "fixed"
      ? (fixedAction.statusMessage ?? statusMessage)
      : (statusMessage ?? fixedAction.statusMessage);
  const combinedError =
    lastActionSource === "fixed"
      ? (fixedAction.errorMessage ?? errorMessage)
      : (errorMessage ?? fixedAction.errorMessage);
  const retryDisabled = Boolean(disabled || serverExecutionDisabled);

  return (
    <div
      ref={containerRef}
      data-bounded-card="true"
      className={`a2ui-form-surface flex min-w-0 flex-col gap-2.5 whitespace-normal ${
        hasCardRoot ? "" : "a2ui-glass-shell p-4"
      }`.trim()}
    >
      {isContextual && (
        <ContextualSummaryBar
          summaries={summaries}
          hasProposedDraft={hasProposedDraft}
        />
      )}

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
          if (!actionId) return;

          if (formKey) {
            setLastActionSource("form");
            await submitForm(actionId, formKey);
            return;
          }

          if (isContextual) {
            const fb = fixedBindings.find((b) => b.id === actionId);
            if (!fb) return;
            if (fb.name.endsWith(".delete")) {
              setPendingDeleteBinding(fb);
              return;
            }
            setLastActionSource("fixed");
            await fixedAction.dispatch(actionId);
          }
        }}
      />

      {pendingDeleteBinding && (
        <ContextualDeleteConfirmPanel
          binding={pendingDeleteBinding}
          onCancel={() => setPendingDeleteBinding(null)}
          onConfirm={() => {
            const target = pendingDeleteBinding;
            setPendingDeleteBinding(null);
            setLastActionSource("fixed");
            void fixedAction.dispatch(target.id);
          }}
        />
      )}

      {combinedStatus && (
        <div
          className="flex items-center gap-2 rounded-[10px] border border-[color-mix(in_srgb,var(--v2-success,var(--color-success,#2f7d5a))_30%,transparent)] bg-[var(--color-success-soft,#eaf4ef)] px-3 py-2 text-[0.78rem] font-medium text-[var(--v2-success,var(--color-success,#2f7d5a))]"
          role="status"
          aria-live="polite"
        >
          <CheckCircle2 size={14} className="shrink-0" aria-hidden="true" />
          <span>{combinedStatus}</span>
        </div>
      )}

      {combinedError && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[color-mix(in_srgb,var(--color-danger,#b25547)_32%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] px-3 py-2 text-[0.78rem] font-medium text-[var(--color-danger,#b25547)]"
          role="alert"
        >
          <div className="flex items-center gap-2">
            <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
            <span>{combinedError}</span>
          </div>
          {!retryDisabled &&
            uncertainFormKeys.map((formKey) => (
              <button
                key={formKey}
                type="button"
                onClick={() => void retryForm(formKey)}
                className="task-proposal-glass-btn relative inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3 py-1 text-[0.76rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_85%)),0_3px_10px_-6px_rgb(16_45_55_/_18%)] backdrop-blur-[12px]"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>
                  {isContextual
                    ? t("contextualRetryExact")
                    : t("uiActionRetry")}
                </span>
              </button>
            ))}
          {!retryDisabled &&
            uncertainFixedBindings.map((fb) => (
              <button
                key={fb.id}
                type="button"
                onClick={() => void fixedAction.retry(fb.id)}
                className="task-proposal-glass-btn relative inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3 py-1 text-[0.76rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_85%)),0_3px_10px_-6px_rgb(16_45_55_/_18%)] backdrop-blur-[12px]"
              >
                <RotateCcw size={12} aria-hidden="true" />
                <span>{t("contextualRetryExact")}</span>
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
              className="task-proposal-glass-btn relative inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3 py-1 text-[0.76rem] font-semibold !text-[var(--v2-muted,var(--color-text-muted,#667085))] shadow-[inset_0_1px_0_var(--v2-glass-border,rgb(255_255_255_/_85%))] backdrop-blur-[12px] hover:!text-[var(--v2-ink,var(--color-text,#1f2328))]"
            >
              {t("uiFormDiscardDraft")}
            </button>
          ))}
        </div>
      )}

      {conflictEntries.map(([formKey, sess]) => {
        if (isContextual && sess.recoveryRequired) {
          const isLoadingLatest = Boolean(loadingLatestForms[formKey]);
          const candidate = sess.recoveryCandidate;
          const confirmingDiscard = pendingDiscardRecoveryForm === formKey;

          return (
            <div
              key={formKey}
              data-contextual-conflict={formKey}
              className="flex flex-col gap-2.5 rounded-[12px] border border-[color-mix(in_srgb,var(--v2-warning,var(--color-warning,#a46a2a))_45%,transparent)] bg-[var(--color-warning-soft,#faf0df)] p-3 text-[0.78rem] text-[var(--v2-ink,var(--color-text,#1f2328))]"
              role="alert"
            >
              <div className="flex flex-col gap-1">
                <strong className="font-semibold">
                  {sess.conflict?.message ?? t("contextualConflictTitle")}
                </strong>
                <span>{t("contextualConflictLoadHint")}</span>
              </div>

              {!candidate ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isLoadingLatest}
                    onClick={() => void loadLatestBaseline(formKey)}
                    className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-4 py-2 text-[0.76rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <RefreshCw
                      size={13}
                      className={isLoadingLatest ? "animate-spin" : ""}
                      aria-hidden="true"
                    />
                    <span>
                      {isLoadingLatest
                        ? t("contextualLoadingLatest")
                        : t("contextualLoadLatest")}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => keepEditing(formKey)}
                    className="task-proposal-glass-btn relative inline-flex min-h-[44px] cursor-pointer items-center overflow-hidden rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[linear-gradient(145deg,var(--v2-glass-fill,var(--color-surface,#ffffff)),var(--v2-shell-fill,var(--color-surface-muted,#f1f3f5)))] px-3 py-1 text-[0.76rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))]"
                  >
                    {t("uiFormKeepMine")}
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2 rounded-[10px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] p-2.5">
                  <strong className="text-[0.76rem] font-semibold">
                    {t("contextualLatestLoadedTitle")}
                  </strong>
                  <dl className="m-0 grid grid-cols-1 gap-1 text-[0.74rem]">
                    {Object.entries(candidate.values).map(
                      ([fieldKey, latestVal]) => {
                        const role = fieldMeta.find(
                          (m) =>
                            m.formKey === formKey && m.fieldKey === fieldKey,
                        )?.fieldRole;
                        const labelKey = role ?? fieldKey;
                        const fieldLabel = t(
                          `contextualFieldLabels.${labelKey}`,
                          { defaultValue: fieldKey },
                        );
                        return (
                          <div
                            key={fieldKey}
                            className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[var(--v2-border,var(--color-line,#e5e7eb))] pb-1 last:border-b-0 last:pb-0"
                          >
                            <dt className="text-[0.72rem] font-medium text-[var(--v2-muted,var(--color-text-muted,#57606a))]">
                              {fieldLabel}
                            </dt>
                            <dd className="m-0 font-medium text-[var(--v2-ink,var(--color-text,#1f2328))]">
                              {formatDisplayValue(latestVal, t)}
                            </dd>
                          </div>
                        );
                      },
                    )}
                  </dl>

                  {confirmingDiscard ? (
                    <div
                      role="dialog"
                      aria-label={t("discardUnsavedChanges")}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[color-mix(in_srgb,var(--color-danger,#b25547)_35%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] p-2"
                    >
                      <span className="font-medium text-[var(--color-danger,#b25547)]">
                        {t("discardUnsavedChanges")}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPendingDiscardRecoveryForm(null)}
                          className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-3 py-1 text-[0.75rem] font-semibold"
                        >
                          {t("contextualCancelAction")}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPendingDiscardRecoveryForm(null);
                            acceptBaselineRecovery(formKey, "discard-draft");
                          }}
                          className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full bg-[var(--color-danger,#b25547)] px-3 py-1 text-[0.75rem] font-semibold text-white"
                        >
                          {t("contextualDiscardChanges")}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          acceptBaselineRecovery(formKey, "keep-draft")
                        }
                        className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-accent,var(--color-accent,#456b8c))] px-4 py-2 text-[0.76rem] font-semibold text-white hover:brightness-105"
                      >
                        {t("contextualKeepDraftOnLatest")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (sess.dirty) {
                            setPendingDiscardRecoveryForm(formKey);
                          } else {
                            acceptBaselineRecovery(formKey, "discard-draft");
                          }
                        }}
                        className="inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[color-mix(in_srgb,var(--color-danger,#b25547)_35%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] px-4 py-2 text-[0.76rem] font-semibold text-[var(--color-danger,#b25547)] hover:brightness-95"
                      >
                        {t("contextualDiscardEditsUseLatest")}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        }

        // Legacy v2 conflict banner
        return (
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
        );
      })}
    </div>
  );
}
