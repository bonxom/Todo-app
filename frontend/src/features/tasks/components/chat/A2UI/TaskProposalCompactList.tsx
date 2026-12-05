import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Calendar,
  ChevronDown,
  FolderKanban,
  Tag,
} from "lucide-react";
import type { ProposalItem } from "@/shared/types/A2UI/taskProposal";
import type { Category, Project } from "@/shared/types/domain";
import {
  formatProposalSchedule,
  resolveCategoryName,
  resolveProjectName,
} from "./proposalFormatting";
import { TaskProposalItemFields } from "./TaskProposalItemFields";

export interface TaskProposalCompactListProps {
  items: ProposalItem[];
  selectedItemIds: string[];
  expandedIds: Record<string, boolean>;
  locked: boolean;
  terminal: boolean;
  choices: {
    categories: Category[];
    projects: Project[];
    loaded: boolean;
  };
  validation: string[];
  onToggleSelect: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onUpdateItem: (id: string, changes: Partial<ProposalItem>) => void;
}

const PRIORITY_DOT = {
  High: "bg-[var(--color-danger,#b25547)]",
  Medium: "bg-[var(--v2-warning,var(--color-warning,#a46a2a))]",
  Low: "bg-[var(--v2-accent,var(--color-accent,#456b8c))]",
} as const;

export function TaskProposalCompactList({
  items,
  selectedItemIds,
  expandedIds,
  locked,
  terminal,
  choices,
  validation,
  onToggleSelect,
  onToggleExpand,
  onUpdateItem,
}: TaskProposalCompactListProps) {
  const { t } = useTranslation("agent");

  return (
    <ol className="m-0 min-w-0 list-none divide-y divide-[var(--v2-border,var(--color-line,#d9dee5))] border-y border-[var(--v2-border,var(--color-line,#d9dee5))] p-0">
      {items.map((item, index) => {
        const isSelected = selectedItemIds.includes(item.id);
        const isExpanded = Boolean(expandedIds[item.id]);
        const displayTitle = item.title.trim() || t("proposalUntitledTask");
        const priority = item.priority ?? "Medium";
        const priorityLabel =
          priority === "High"
            ? t("high")
            : priority === "Low"
              ? t("low")
              : t("medium");
        const projectName = resolveProjectName(
          item.projectId,
          choices.projects,
          t("currentProject"),
        );
        const categoryName = resolveCategoryName(
          item.categoryId,
          choices.categories,
          t("currentCategory"),
        );
        const scheduleLabel = formatProposalSchedule(
          item.startDate,
          item.dueDate,
          t,
        );
        const itemError = !terminal ? validation[index] : "";
        const panelId = `proposal-item-details-${item.id}`;

        return (
          <li
            key={item.id}
            role="group"
            aria-label={displayTitle}
            data-proposal-row-id={item.id}
            data-selected={isSelected ? "true" : "false"}
            data-expanded={isExpanded ? "true" : "false"}
            className={`min-w-0 py-2 transition-colors duration-150 ${
              isSelected ? "" : "opacity-75"
            }`}
          >
            <div className="flex min-h-[44px] min-w-0 flex-wrap items-start gap-2">
              <label className="-ml-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center">
                <input
                  type="checkbox"
                  checked={isSelected}
                  disabled={locked}
                  aria-label={t("selectTask", { title: item.title })}
                  onChange={() => onToggleSelect(item.id)}
                  className="h-4 w-4 cursor-pointer rounded-[4px] accent-[var(--v2-accent,var(--color-accent,#456b8c))] disabled:cursor-default disabled:opacity-60"
                />
              </label>

              <div className="min-w-[8.5rem] flex-1 py-2">
                <div
                  className={`break-words text-[0.875rem] font-medium leading-[1.4] text-[var(--v2-ink,var(--color-text,#1f2328))] ${
                    isSelected ? "" : "line-through opacity-65"
                  }`}
                >
                  {displayTitle}
                </div>

                {!isExpanded && item.description?.trim() && (
                  <p className="mt-0.5 mb-0 break-words whitespace-pre-line text-[0.78rem] leading-[1.4] text-[var(--v2-muted,var(--color-text-muted,#667085))]">
                    {item.description.trim()}
                  </p>
                )}

                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.72rem] text-[var(--v2-muted,var(--color-text-muted,#667085))]">
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${PRIORITY_DOT[priority]}`}
                      aria-hidden="true"
                    />
                    {priorityLabel}
                  </span>

                  {categoryName && (
                    <span className="inline-flex max-w-full items-center gap-1 break-words">
                      <Tag size={11} className="shrink-0" aria-hidden="true" />
                      <span>{categoryName}</span>
                    </span>
                  )}

                  {projectName && (
                    <span className="inline-flex max-w-full items-center gap-1 break-words">
                      <FolderKanban
                        size={11}
                        className="shrink-0"
                        aria-hidden="true"
                      />
                      <span>{projectName}</span>
                    </span>
                  )}

                  {scheduleLabel && (
                    <span className="inline-flex max-w-full items-center gap-1 break-words">
                      <Calendar
                        size={11}
                        className="shrink-0"
                        aria-hidden="true"
                      />
                      <span>{scheduleLabel}</span>
                    </span>
                  )}
                </div>

                {itemError && (
                  <p
                    role="alert"
                    tabIndex={-1}
                    data-proposal-row-error={item.id}
                    className="mt-1.5 mb-0 flex items-start gap-1.5 text-[0.75rem] font-medium text-[var(--color-danger,#b25547)]"
                  >
                    <AlertCircle
                      size={13}
                      className="mt-0.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{itemError}</span>
                  </p>
                )}
              </div>

              <button
                type="button"
                aria-expanded={isExpanded}
                aria-controls={panelId}
                aria-label={t("proposalDetailsFor", { title: displayTitle })}
                onClick={() => onToggleExpand(item.id)}
                className="ui-focus-ring inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-surface-solid,var(--color-surface,#ffffff))] px-2.5 py-1.5 text-[0.75rem] font-medium !text-[var(--v2-ink,var(--color-text,#1f2328))] transition-colors duration-150 hover:bg-[var(--v2-input-fill,var(--color-surface-muted,#f1f3f5))]"
              >
                <span>{t("proposalDetails")}</span>
                <ChevronDown
                  size={14}
                  className={`transition-transform duration-150 ${
                    isExpanded ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {isExpanded && (
              <div id={panelId} className="mt-1.5 pr-1 pb-2 pl-2 sm:pl-9">
                <TaskProposalItemFields
                  item={item}
                  index={index}
                  choices={choices}
                  locked={locked}
                  onUpdateItem={onUpdateItem}
                />
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
