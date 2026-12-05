import { useTranslation } from "react-i18next";
import { Fragment, useContext, useEffect, useRef, useState } from "react";
import { AlertCircle, ChevronDown } from "lucide-react";
import type { ProposalItem } from "@/shared/types/A2UI/taskProposal";
import {
  TaskProposalEditorContext,
  type TaskProposalEditorState,
} from "./taskProposalEditorContext";
import { TaskProposalCompactList } from "./TaskProposalCompactList";

type TaskListProps = {
  bare?: boolean;
};

function getInvalidProposalField(
  item: ProposalItem,
  choices: TaskProposalEditorState["choices"],
): "title" | "description" | "startDate" | "categoryId" | "projectId" | null {
  if (!item.title.trim() || item.title.length > 200) return "title";
  if ((item.description?.length ?? 0) > 1000) return "description";
  if (
    item.startDate &&
    item.dueDate &&
    new Date(item.startDate) > new Date(item.dueDate)
  ) {
    return "startDate";
  }
  if (
    choices.loaded &&
    item.categoryId &&
    !choices.categories.some((category) => category._id === item.categoryId)
  ) {
    return "categoryId";
  }
  if (
    choices.loaded &&
    item.projectId &&
    !choices.projects.some(
      (project) =>
        project._id === item.projectId && project.status !== "completed",
    )
  ) {
    return "projectId";
  }
  return null;
}

export function TaskList({ bare = false }: TaskListProps) {
  const { t } = useTranslation("agent");
  const editor = useContext(TaskProposalEditorContext);
  if (!editor) {
    throw new Error("Missing task proposal editor context");
  }

  const {
    draft,
    locked,
    terminal,
    choices,
    validation,
    updateItem,
    toggleItemSelection,
    toggleAllSelection,
  } = editor;

  const items = draft.items;
  const totalCount = items.length;
  const selectedCount = draft.selectedItemIds.length;
  const allSelected = totalCount > 0 && selectedCount === totalCount;
  const someSelected = selectedCount > 0 && selectedCount < totalCount;
  const hasMultiple = totalCount > 1;

  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [showTerminalDetails, setShowTerminalDetails] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const invalidIndices = !terminal
    ? validation.reduce<number[]>((acc, message, idx) => {
        if (message) acc.push(idx);
        return acc;
      }, [])
    : [];
  const errorCount = invalidIndices.length;
  const firstInvalidIndex = invalidIndices[0] ?? -1;
  const showToolbar = !terminal && (hasMultiple || errorCount > 0);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const jumpToFirstInvalid = () => {
    const targetItem = items[firstInvalidIndex];
    if (!targetItem) return;
    setExpandedIds((prev) => ({ ...prev, [targetItem.id]: true }));
    const field = getInvalidProposalField(targetItem, choices);
    window.setTimeout(() => {
      const row = rootRef.current?.querySelector<HTMLElement>(
        `[data-proposal-row-id="${targetItem.id}"]`,
      );
      if (!row) return;
      const control = field
        ? row.querySelector<HTMLElement>(`[data-proposal-field="${field}"]`)
        : null;
      const errorRegion = row.querySelector<HTMLElement>(
        `[data-proposal-row-error="${targetItem.id}"]`,
      );
      (control ?? errorRegion)?.focus();
    }, 0);
  };

  const listBody = (
    <Fragment>
      {showToolbar && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {hasMultiple && (
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))] px-3 py-1.5 text-[0.75rem] font-semibold text-[var(--v2-ink,var(--color-text,#1f2328))] select-none">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  checked={allSelected}
                  disabled={locked}
                  aria-label={
                    allSelected
                      ? t("proposalDeselectAll")
                      : t("proposalSelectAll")
                  }
                  onChange={toggleAllSelection}
                  className="h-4 w-4 cursor-pointer rounded-[3px] accent-[var(--v2-accent,var(--color-accent,#456b8c))] disabled:cursor-default disabled:opacity-50"
                />
                <span className="tabular-nums">
                  {selectedCount}/{totalCount}
                </span>
              </label>
            )}
          </div>

          {errorCount > 0 && (
            <button
              type="button"
              onClick={jumpToFirstInvalid}
              aria-label={t("proposalJumpToIssue")}
              title={t("proposalJumpToIssue")}
              className="ui-focus-ring ml-auto inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full border border-[color-mix(in_srgb,var(--color-danger,#b25547)_35%,transparent)] bg-[var(--color-danger-soft,#f9ecea)] px-3 py-1.5 text-[0.75rem] font-semibold !text-[var(--color-danger,#b25547)] transition-opacity duration-150 hover:opacity-85"
            >
              <AlertCircle size={13} aria-hidden="true" />
              <span>{t("proposalErrorCount", { count: errorCount })}</span>
            </button>
          )}
        </div>
      )}

      <TaskProposalCompactList
        items={items}
        selectedItemIds={draft.selectedItemIds}
        expandedIds={expandedIds}
        locked={locked}
        terminal={terminal}
        choices={choices}
        validation={validation}
        onToggleSelect={toggleItemSelection}
        onToggleExpand={toggleExpand}
        onUpdateItem={updateItem}
      />
    </Fragment>
  );

  const content = terminal ? (
    <div ref={rootRef} className="min-w-0">
      <button
        type="button"
        aria-expanded={showTerminalDetails}
        onClick={() => setShowTerminalDetails((prev) => !prev)}
        className="ui-focus-ring inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-[9px] border border-transparent bg-transparent px-1.5 py-1.5 text-[0.78rem] font-medium !text-[var(--v2-muted,var(--color-text-muted,#667085))] transition-colors duration-150 hover:!text-[var(--v2-ink,var(--color-text,#1f2328))]"
      >
        <span>{t("proposalOriginalDetails", { count: totalCount })}</span>
        <ChevronDown
          size={14}
          className={`transition-transform duration-150 ${
            showTerminalDetails ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>
      {showTerminalDetails && <div className="mt-1.5">{listBody}</div>}
    </div>
  ) : (
    <div ref={rootRef} className="flex min-w-0 flex-col gap-2">
      {listBody}
    </div>
  );

  if (bare) {
    return content;
  }

  return <div className="task-proposal">{content}</div>;
}
