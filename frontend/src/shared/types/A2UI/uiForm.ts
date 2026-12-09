import type { ContextualActionBinding } from "./contextualUi";
import type { TaskDto } from "./uiAction";

export const UI_INTERACTIVE_V2_CATALOG_ID =
  "urn:orbit:a2ui:interactive:v2" as const;

export const UI_FORM_ACTION_NAMES = ["task.update", "tasks.preview"] as const;
export type UiFormActionName = (typeof UI_FORM_ACTION_NAMES)[number];

export type FormPurpose = "task.edit" | "tasks.preview";

export type FormValue = string | number;
export type FormValues = Record<string, FormValue>;

export type FormActionBinding =
  | {
      id: string;
      key: string;
      name: "task.update";
      taskId: string;
      formKey: string;
    }
  | {
      id: string;
      key: string;
      name: "tasks.preview";
      formKey: string;
      resultKey: string;
    };

export type AnyActionBinding =
  | {
      id: string;
      key: string;
      name: "task.complete";
      taskId: string;
    }
  | FormActionBinding
  | ContextualActionBinding;

export interface FormSubmitInput {
  requestId: string;
  actionId: string;
  values: FormValues;
  baseUpdatedAt?: string;
}

export interface FormPreviewRow {
  id: string;
  title: string;
  status: string;
  priority: string;
}

export interface FormPageInfo {
  pageNo: number;
  pageSize: number;
  totalCount: number;
  totalPage: number;
}

export type UiFormResult =
  | {
      requestId: string;
      actionId: string;
      outcome: "succeeded";
      kind: "task.update";
      task: TaskDto;
      updatedAt: string;
    }
  | {
      requestId: string;
      actionId: string;
      outcome: "succeeded";
      kind: "tasks.preview";
      resultKey: string;
      rows: FormPreviewRow[];
      pageInfo: FormPageInfo;
    };
