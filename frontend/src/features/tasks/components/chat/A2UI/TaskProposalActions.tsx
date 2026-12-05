import { useTranslation } from "react-i18next";
import { Fragment, useContext } from "react";
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Save,
  X,
} from "lucide-react";
import type { ProposalAction } from "@/shared/types/A2UI/taskProposal";
import { TaskProposalEditorContext } from "./taskProposalEditorContext";

type TaskProposalActionsProps = {
  bare?: boolean;
  showHeader?: boolean;
  showAlerts?: boolean;
  onDispatchAction?: (action: ProposalAction) => Promise<unknown>;
};

export function TaskProposalActions({
  bare = false,
  showHeader = true,
  showAlerts = true,
  onDispatchAction,
}: TaskProposalActionsProps) {
  const { t } = useTranslation("agent");

  const editor = useContext(TaskProposalEditorContext);
  if (!editor) {
    throw new Error("Missing task proposal editor context");
  }

  const {
    proposal,
    draft,
    terminal,
    dirty,
    locked,
    invalid,
    error,
    choiceError,
    onOpenTask,
    submit,
  } = editor;

  const createdCount = proposal.createdTasks.length;
  const terminalOutcome =
    proposal.status === "cancelled"
      ? t("proposalCancelFeedback")
      : proposal.status === "created"
        ? createdCount > 0 && createdCount < proposal.items.length
          ? t("proposalPartialConfirmFeedback", {
              count: createdCount,
              total: proposal.items.length,
            })
          : t("proposalConfirmFeedback", { count: createdCount })
        : "";

  const statusPillClass = dirty
    ? "bg-[var(--color-warning-soft,#faf0df)] text-[var(--v2-warning,var(--color-warning,#a46a2a))]"
    : "bg-[color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_13%,transparent)] text-[var(--v2-accent,var(--color-accent,#456b8c))]";

  const content = (
    <Fragment>
      {showHeader &&
        (terminal ? (
          <p
            role="status"
            className={`m-0 flex items-center gap-2 text-[0.84rem] font-medium ${
              proposal.status === "created"
                ? "text-[var(--v2-success,var(--color-success,#2f7d5a))]"
                : "text-[var(--v2-muted,var(--color-text-muted,#667085))]"
            }`}
          >
            {proposal.status === "created" ? (
              <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
            ) : (
              <X size={15} className="shrink-0" aria-hidden="true" />
            )}
            <span>{terminalOutcome}</span>
          </p>
        ) : (
          <header className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <strong className="text-[0.875rem] font-semibold tracking-[-0.012em] text-[var(--v2-ink,var(--color-text,#1f2328))]">
              {t("taskProposalDraft")}
            </strong>
            <span
              role="status"
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[0.71rem] font-semibold ${statusPillClass}`}
            >
              {dirty ? t("unsavedChanges") : t("draftSaved")}
            </span>
          </header>
        ))}

      {showAlerts && (error || choiceError) && (
        <p
          role="alert"
          className="m-0 flex items-start gap-1.5 rounded-[10px] bg-[var(--color-danger-soft,#f9ecea)] px-2.5 py-2 text-[0.77rem] font-medium text-[var(--color-danger,#b25547)]"
        >
          <AlertCircle
            size={14}
            className="mt-0.5 shrink-0"
            aria-hidden="true"
          />
          <span>{error || choiceError}</span>
        </p>
      )}

      {terminal ? (
        proposal.createdTasks.length > 0 && (
          <ul
            aria-label={t("proposalCreatedList")}
            className="m-0 min-w-0 list-none divide-y divide-[var(--v2-border,var(--color-line,#d9dee5))] border-y border-[var(--v2-border,var(--color-line,#d9dee5))] p-0"
          >
            {proposal.createdTasks.map((task) => (
              <li key={task.taskId}>
                {onOpenTask ? (
                  <button
                    type="button"
                    aria-label={t("createdTask", { title: task.title })}
                    onClick={() => onOpenTask(task.taskId)}
                    className="ui-focus-ring flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-1 py-2 text-left text-[0.82rem] font-medium text-[var(--v2-ink,var(--color-text,#1f2328))] transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--v2-success,var(--color-success,#2f7d5a))_8%,transparent)]"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CheckCircle2
                        size={14}
                        className="shrink-0 text-[var(--v2-success,var(--color-success,#2f7d5a))]"
                        aria-hidden="true"
                      />
                      <span className="break-words">{task.title}</span>
                    </span>
                    <ArrowUpRight
                      size={14}
                      className="shrink-0 text-[var(--v2-muted,var(--color-text-muted,#667085))]"
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <div className="flex min-h-[44px] items-center gap-2 px-1 py-2 text-[0.82rem] font-medium text-[var(--v2-ink,var(--color-text,#1f2328))]">
                    <CheckCircle2
                      size={14}
                      className="shrink-0 text-[var(--v2-success,var(--color-success,#2f7d5a))]"
                      aria-hidden="true"
                    />
                    <span className="break-words">
                      {t("createdTask", { title: task.title })}
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      ) : (
        <footer className="flex flex-wrap items-center justify-end gap-2 pt-1.5">
          <button
            type="button"
            disabled={locked}
            onClick={() => void submit("cancel", onDispatchAction)}
            className="ui-focus-ring mr-auto inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-transparent bg-transparent px-3 py-2 text-[0.78rem] font-medium !text-[var(--v2-muted,var(--color-text-muted,#667085))] transition-colors duration-150 hover:bg-[var(--color-danger-soft,#f9ecea)] hover:!text-[var(--color-danger,#b25547)] disabled:cursor-default disabled:opacity-45"
          >
            <X size={14} aria-hidden="true" />
            <span>{t("cancel")}</span>
          </button>

          <button
            type="button"
            disabled={locked || invalid}
            onClick={() => void submit("save", onDispatchAction)}
            className="ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-3.5 py-2 text-[0.78rem] font-semibold !text-[var(--v2-ink,var(--color-text,#1f2328))] transition-colors duration-150 hover:bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))] disabled:cursor-default disabled:opacity-45"
          >
            <Save size={13} aria-hidden="true" />
            <span>{t("saveDraft")}</span>
          </button>

          <button
            type="button"
            disabled={locked || invalid || !draft.selectedItemIds.length}
            onClick={() => void submit("confirm", onDispatchAction)}
            className="ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-transparent bg-[var(--v2-accent,var(--color-accent,#456b8c))] px-4 py-2 text-[0.78rem] font-semibold !text-[var(--v2-accent-ink,var(--color-primary-text,#ffffff))] transition-opacity duration-150 hover:opacity-90 disabled:cursor-default disabled:opacity-45"
          >
            <Check size={14} strokeWidth={2.35} aria-hidden="true" />
            <span>
              {t("confirmCount", { count: draft.selectedItemIds.length })}
            </span>
          </button>
        </footer>
      )}
    </Fragment>
  );

  if (bare) {
    return content;
  }

  return <div className="task-proposal">{content}</div>;
}
