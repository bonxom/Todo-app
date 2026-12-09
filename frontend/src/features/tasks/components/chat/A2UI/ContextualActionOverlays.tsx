import { AlertTriangle, Info, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  ContextualActionBinding,
  ContextualActionSummary,
} from "@/shared/types/A2UI/contextualUi";
import { formatDateTime } from "@/shared/utils/dateTime";

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

function formatContextualValue(
  value: string | null,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  if (value === null) return t("workspaceNone");
  if (ISO_TIMESTAMP_REGEX.test(value)) {
    return formatDateTime(value, value);
  }
  return t(`contextualFieldValues.${value}`, { defaultValue: value });
}

function isSimpleTaskCompleteSummary(
  summary: ContextualActionSummary,
): boolean {
  if (summary.operation !== "task.update" || !summary.fixedChanges) {
    return false;
  }
  const entries = Object.entries(summary.fixedChanges);
  return (
    entries.length === 1 &&
    entries[0][0] === "status" &&
    entries[0][1] === "completed"
  );
}

export function ContextualSummaryBar({
  summaries,
  hasProposedDraft,
}: {
  summaries: ContextualActionSummary[];
  hasProposedDraft?: boolean;
}) {
  const { t } = useTranslation("agent");

  const notes: Array<{ key: string; target?: string; text: string }> = [];
  for (let idx = 0; idx < summaries.length; idx++) {
    const summary = summaries[idx];
    if (
      summary.fixedChanges &&
      Object.keys(summary.fixedChanges).length > 0 &&
      !isSimpleTaskCompleteSummary(summary)
    ) {
      const fixedPairs = Object.entries(summary.fixedChanges)
        .map(([k, v]) => {
          const label = t(`contextualFieldLabels.${k}`, { defaultValue: k });
          return `${label}: ${formatContextualValue(v, t)}`;
        })
        .join(" · ");
      notes.push({
        key: `fixed-${summary.operation}-${idx}`,
        target: summary.targetLabel,
        text: t("contextualFixedChangesNote", { changes: fixedPairs }),
      });
    }
    if (summary.defaults && summary.defaults.length > 0) {
      notes.push({
        key: `defaults-${summary.operation}-${idx}`,
        text: t("contextualDefaultsNote", {
          defaults: summary.defaults.join(", "),
        }),
      });
    }
  }

  if (notes.length === 0 && !hasProposedDraft) return null;

  return (
    <div
      data-contextual-summary="true"
      className="flex flex-col gap-1 rounded-[10px] border border-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_22%,var(--v2-border,var(--color-line,#d9dee5)))] bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_6%,var(--v2-surface-subtle,var(--color-surface-muted,#f6f8fa)))] px-3 py-2 text-[0.75rem] leading-relaxed text-[var(--v2-muted,var(--color-text-muted,#57606a))]"
    >
      {notes.map((note) => (
        <div
          key={note.key}
          className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5"
        >
          {note.target && (
            <span className="font-medium text-[var(--v2-ink,var(--color-text,#1f2328))]">
              {note.target}:
            </span>
          )}
          <span>{note.text}</span>
        </div>
      ))}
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
