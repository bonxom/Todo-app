import { useTranslation } from "react-i18next";
import { useContext } from "react";
import { AlertCircle, CheckCircle2, X } from "lucide-react";
import {
  useTaskProposalEditor,
  type TaskProposalEditorProps,
} from "@/features/tasks/hooks/A2UI/useTaskProposalEditor";
import { TaskList } from "./TaskList";
import { TaskProposalActions } from "./TaskProposalActions";
import { TaskProposalEditorContext } from "./taskProposalEditorContext";

export type { TaskProposalEditorProps };

export function TaskProposalForm(props: TaskProposalEditorProps) {
  const { t } = useTranslation("agent");

  const existingEditor = useContext(TaskProposalEditorContext);
  const localEditor = useTaskProposalEditor(props, !existingEditor);
  const editor = existingEditor ?? localEditor;

  const { proposal, terminal, dirty, error, choiceError } = editor;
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

  return (
    <TaskProposalEditorContext.Provider value={editor}>
      <section className="task-proposal" aria-label={t("taskProposal")}>
        {terminal ? (
          <>
            <p
              role="status"
              className={`m-0 flex items-center gap-2 text-[0.84rem] font-medium ${
                proposal.status === "created"
                  ? "text-[var(--v2-success,var(--color-success,#2f7d5a))]"
                  : "text-[var(--v2-muted,var(--color-text-muted,#667085))]"
              }`}
            >
              {proposal.status === "created" ? (
                <CheckCircle2
                  size={15}
                  className="shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <X size={15} className="shrink-0" aria-hidden="true" />
              )}
              <span>{terminalOutcome}</span>
            </p>
            {(error || choiceError) && (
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
            <TaskProposalActions
              bare
              showHeader={false}
              showAlerts={false}
              onDispatchAction={props.onAction}
            />
            <TaskList bare />
          </>
        ) : (
          <>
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
            {(error || choiceError) && (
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
            <TaskList bare />
            <TaskProposalActions
              bare
              showHeader={false}
              showAlerts={false}
              onDispatchAction={props.onAction}
            />
          </>
        )}
      </section>
    </TaskProposalEditorContext.Provider>
  );
}
