import { AlertTriangle, Info, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  ContextualActionBinding,
  ContextualActionSummary,
} from "@/shared/types/A2UI/contextualUi";

export function ContextualSummaryBar({
  summaries,
  hasProposedDraft,
}: {
  summaries: ContextualActionSummary[];
  hasProposedDraft?: boolean;
}) {
  const { t } = useTranslation("agent");
  if (summaries.length === 0 && !hasProposedDraft) return null;

  return (
    <div
      data-contextual-summary="true"
      className="flex flex-col gap-1.5 rounded-[10px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-subtle,var(--color-surface-muted,#f6f8fa))] px-3 py-2 text-[0.75rem] text-[var(--v2-muted,var(--color-text-muted,#57606a))]"
    >
      {summaries.map((summary, idx) => {
        const fixedPairs = summary.fixedChanges
          ? Object.entries(summary.fixedChanges)
              .map(([k, v]) => `${k}: ${v === null ? "none" : v}`)
              .join(", ")
          : "";
        const defaultsList = summary.defaults?.length
          ? summary.defaults.join(", ")
          : "";
        const fieldsList = summary.fields?.length
          ? summary.fields.join(", ")
          : "";

        return (
          <div
            key={`${summary.operation}-${summary.targetLabel ?? idx}-${idx}`}
            className="flex flex-col gap-0.5"
          >
            <div className="flex flex-wrap items-center gap-1.5 font-medium text-[var(--v2-ink,var(--color-text,#1f2328))]">
              <span className="rounded bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-1.5 py-0.5 font-mono text-[0.68rem] text-[var(--v2-muted,var(--color-text-muted,#57606a))]">
                {summary.operation}
              </span>
              {summary.targetLabel && <span>{summary.targetLabel}</span>}
              {fieldsList && (
                <span className="font-normal text-[var(--v2-muted,var(--color-text-muted,#57606a))]">
                  ({fieldsList})
                </span>
              )}
            </div>
            {fixedPairs && (
              <span>
                {t("contextualFixedChangesNote", { changes: fixedPairs })}
              </span>
            )}
            {defaultsList && (
              <span>
                {t("contextualDefaultsNote", { defaults: defaultsList })}
              </span>
            )}
          </div>
        );
      })}
      {hasProposedDraft && (
        <div className="flex items-center gap-1.5 font-medium text-[var(--v2-accent,var(--color-accent,#456b8c))]">
          <Info size={13} className="shrink-0" aria-hidden="true" />
          <span>{t("contextualProposedDraftNote")}</span>
        </div>
      )}
    </div>
  );
}

export function ContextualDeleteConfirmPanel({
  binding,
  onCancel,
  onConfirm,
}: {
  binding: Extract<ContextualActionBinding, { mode: "fixed" }>;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation("agent");
  const targetName = binding.summary.targetLabel ?? binding.targetId;
  const consequenceText =
    binding.name === "project.delete"
      ? t("contextualDeleteProjectConsequence", { name: targetName })
      : binding.name === "category.delete"
        ? t("contextualDeleteCategoryConsequence", { name: targetName })
        : t("contextualDeleteTaskConsequence", { name: targetName });

  return (
    <div
      role="alertdialog"
      aria-label={t("contextualDeleteConfirmTitle")}
      data-contextual-delete-confirm="true"
      className="flex flex-col gap-2.5 rounded-[12px] border border-[color-mix(in_srgb,var(--color-danger,#b25547)_45%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] p-3 text-[0.8rem] text-[var(--v2-ink,var(--color-text,#1f2328))]"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle
          size={16}
          className="mt-0.5 shrink-0 text-[var(--color-danger,#b25547)]"
          aria-hidden="true"
        />
        <div className="flex flex-col gap-1">
          <strong className="font-semibold text-[var(--color-danger,#b25547)]">
            {t("contextualDeleteConfirmTitle")}
          </strong>
          <span>{consequenceText}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="task-proposal-glass-btn relative inline-flex min-h-[44px] cursor-pointer items-center rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-4 py-2 text-[0.78rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))]"
        >
          {t("contextualCancelAction")}
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--color-danger,#b25547)_55%,transparent)] bg-[var(--color-danger,#b25547)] px-4 py-2 text-[0.78rem] font-semibold text-white hover:brightness-95"
        >
          <Trash2 size={14} aria-hidden="true" />
          <span>{t("contextualDeleteFinalAction")}</span>
        </button>
      </div>
    </div>
  );
}
