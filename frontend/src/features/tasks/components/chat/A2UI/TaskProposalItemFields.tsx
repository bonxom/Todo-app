import { useTranslation } from "react-i18next";
import CustomSelect from "@/shared/components/CustomSelect";
import type { ProposalItem } from "@/shared/types/A2UI/taskProposal";
import {
  toDateTimeLocalValue,
  toISOStringLocal,
} from "@/shared/utils/dateTime";
import type { TaskProposalEditorState } from "./taskProposalEditorContext";

export type TaskProposalItemFieldsProps = {
  item: ProposalItem;
  index: number;
  choices: TaskProposalEditorState["choices"];
  locked: boolean;
  onUpdateItem: TaskProposalEditorState["updateItem"];
};

const INPUT_CLASS =
  "box-border min-h-[44px] w-full min-w-0 rounded-[9px] border border-[var(--v2-border,var(--color-line,#d9dee5))] bg-[var(--v2-input-fill,var(--color-surface,#ffffff))] px-2.5 py-2 text-[0.8125rem] text-[var(--v2-ink,var(--color-text,#1f2328))] transition-[border-color,box-shadow] duration-150 focus:border-[var(--v2-accent,var(--color-accent,#456b8c))] focus:outline-none focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--v2-accent,var(--color-accent,#456b8c))_16%,transparent)] disabled:cursor-default disabled:opacity-60";

const FIELD_LABEL_CLASS =
  "grid min-w-0 gap-1 text-[0.72rem] font-medium text-[var(--v2-muted,var(--color-text-muted,#667085))]";

/**
 * Editable field group for a single task proposal row.
 */
export function TaskProposalItemFields({
  item,
  index,
  choices,
  locked,
  onUpdateItem,
}: TaskProposalItemFieldsProps) {
  const { t } = useTranslation("agent");
  const priority = item.priority ?? "Medium";

  return (
    <fieldset
      disabled={locked}
      className="@container/proposal-row m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0"
    >
      <label className={FIELD_LABEL_CLASS}>
        <span>{t("title")}</span>
        <input
          data-proposal-field="title"
          aria-label={t("taskTitle", { index: index + 1 })}
          value={item.title}
          maxLength={200}
          onChange={(e) => onUpdateItem(item.id, { title: e.target.value })}
          className={`${INPUT_CLASS} font-medium`}
        />
      </label>

      <label className={FIELD_LABEL_CLASS}>
        <span>{t("description")}</span>
        <textarea
          data-proposal-field="description"
          aria-label={t("taskDescription", { index: index + 1 })}
          value={item.description ?? ""}
          maxLength={1000}
          rows={2}
          onChange={(e) =>
            onUpdateItem(item.id, { description: e.target.value })
          }
          className={`${INPUT_CLASS} min-h-[68px] resize-y`}
        />
      </label>

      <div className="grid grid-cols-1 gap-2 @[340px]/proposal-row:grid-cols-2">
        <label className={FIELD_LABEL_CLASS}>
          <span>{t("priority")}</span>
          <CustomSelect
            data-proposal-field="priority"
            disabled={locked}
            aria-label={t("taskPriority", { index: index + 1 })}
            value={priority}
            onChange={(e) =>
              onUpdateItem(item.id, {
                priority: e.target.value as ProposalItem["priority"],
              })
            }
          >
            <option value="Low">{t("low")}</option>
            <option value="Medium">{t("medium")}</option>
            <option value="High">{t("high")}</option>
          </CustomSelect>
        </label>

        <label className={FIELD_LABEL_CLASS}>
          <span>{t("category")}</span>
          <CustomSelect
            data-proposal-field="categoryId"
            disabled={locked}
            aria-label={t("taskCategory", { index: index + 1 })}
            value={item.categoryId ?? ""}
            onChange={(e) =>
              onUpdateItem(item.id, {
                categoryId: e.target.value || undefined,
              })
            }
          >
            <option value="">{t("uncategorized")}</option>
            {item.categoryId &&
              !choices.categories.some(
                (category) => category._id === item.categoryId,
              ) && (
                <option value={item.categoryId}>{t("currentCategory")}</option>
              )}
            {choices.categories.map((category) => (
              <option key={category._id} value={category._id}>
                {category.name}
              </option>
            ))}
          </CustomSelect>
        </label>

        <label
          className={`${FIELD_LABEL_CLASS} @[340px]/proposal-row:col-span-2`}
        >
          <span>{t("project")}</span>
          <CustomSelect
            data-proposal-field="projectId"
            disabled={locked}
            aria-label={t("taskProject", { index: index + 1 })}
            value={item.projectId ?? ""}
            onChange={(e) =>
              onUpdateItem(item.id, { projectId: e.target.value || null })
            }
          >
            <option value="">{t("noProject")}</option>
            {item.projectId &&
              !choices.projects.some(
                (project) => project._id === item.projectId,
              ) && (
                <option value={item.projectId}>{t("currentProject")}</option>
              )}
            {choices.projects.map((project) => (
              <option
                key={project._id}
                value={project._id}
                disabled={project.status === "completed"}
              >
                {project.name}
                {project.status === "completed" ? t("taskCompletedSuffix") : ""}
              </option>
            ))}
          </CustomSelect>
        </label>

        {(["startDate", "dueDate"] as const).map((field) => (
          <label key={field} className={FIELD_LABEL_CLASS}>
            <span>{field === "startDate" ? t("start") : t("dueDate")}</span>
            <input
              type="datetime-local"
              data-proposal-field={field}
              aria-label={t(
                field === "startDate" ? "taskStartDate" : "taskDueDate",
                { index: index + 1 },
              )}
              value={toDateTimeLocalValue(item[field] ?? "")}
              onChange={(e) =>
                onUpdateItem(item.id, {
                  [field]: e.target.value
                    ? toISOStringLocal(e.target.value)
                    : null,
                })
              }
              className={INPUT_CLASS}
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
