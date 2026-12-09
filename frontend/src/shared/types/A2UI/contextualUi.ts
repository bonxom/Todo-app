import type { TaskDto } from "./uiAction";

export const UI_INTERACTIVE_V3_CATALOG_ID =
  "urn:orbit:a2ui:interactive:v3" as const;

export type ContextualValue = string | null;
export type ContextualValues = Record<string, ContextualValue>;

export type ContextualResourceKind = "task" | "project" | "category";

export type ContextualFormPurpose =
  | "task.edit"
  | "task.create"
  | "project.edit"
  | "project.create"
  | "category.edit"
  | "category.create";

export type ContextualActionName =
  | "task.create"
  | "task.update"
  | "task.delete"
  | "project.create"
  | "project.update"
  | "project.delete"
  | "category.create"
  | "category.update"
  | "category.delete";

export type ContextualFieldRole =
  | "title"
  | "name"
  | "description"
  | "priority"
  | "status"
  | "categoryId"
  | "projectId"
  | "startDate"
  | "dueDate"
  | "color";

export interface ContextualBaseline {
  values: ContextualValues;
  baseUpdatedAt?: string;
}

export interface ContextualSelectOption {
  value: string | null;
  label: string;
  disabled?: boolean;
}

export interface ContextualActionSummary {
  operation: ContextualActionName;
  resourceKind: ContextualResourceKind;
  targetLabel?: string;
  fields?: ContextualFieldRole[];
  fixedChanges?: Record<string, ContextualValue>;
  defaults?: string[];
  consequence?: "task.delete" | "project.delete" | "category.delete";
}

export interface ContextualActionLocation {
  conversationId: string;
  turnId: string;
  surfaceId: string;
}

export interface ContextualSubmitInput {
  requestId: string;
  actionId: string;
  values?: ContextualValues;
  baseUpdatedAt?: string;
}

export interface ContextualProjectDto {
  id: string;
  name: string;
  description: string | null;
  color: string;
  status: "active" | "completed";
}

export interface ContextualCategoryDto {
  id: string;
  name: string;
  description: string | null;
}

export type ContextualStepResult =
  | {
      key: "action";
      action: "task.create" | "task.update";
      resource: TaskDto;
    }
  | {
      key: "action";
      action: "task.delete";
      resource: TaskDto;
      deleted: true;
    }
  | {
      key: "action";
      action: "project.create" | "project.update";
      resource: ContextualProjectDto;
    }
  | {
      key: "action";
      action: "project.delete";
      resource: ContextualProjectDto;
      deleted: true;
    }
  | {
      key: "action";
      action: "category.create" | "category.update";
      resource: ContextualCategoryDto;
    }
  | {
      key: "action";
      action: "category.delete";
      resource: ContextualCategoryDto;
      deleted: true;
    };

export interface ContextualActionResult {
  requestId: string;
  actionId: string;
  kind: ContextualActionName;
  result: {
    outcome: "succeeded";
    results: [ContextualStepResult];
  };
}

export interface ContextualFrozenSubmission {
  requestId: string;
  values?: ContextualValues;
  baseUpdatedAt?: string;
}

export type ContextualActionResolution =
  | {
      status: "ready";
    }
  | {
      status: "applying";
      frozen: ContextualFrozenSubmission;
    }
  | {
      status: "uncertain";
      frozen: ContextualFrozenSubmission;
      reason?: string;
    }
  | {
      status: "committed";
      result: ContextualActionResult;
      committedAt: string;
    }
  | {
      status: "rejected";
      requestId: string;
      code: string;
      message: string;
      fieldErrors?: Record<string, string>;
      requiresBaselineRecovery?: boolean;
    };

export interface ContextualActionRecoveryEntry {
  resolutionHydrated: boolean;
  resolution: ContextualActionResolution;
  summary: ContextualActionSummary;
}

export type ContextualActionBinding =
  | {
      id: string;
      key: string;
      mode: "form";
      name: "task.create" | "project.create" | "category.create";
      formKey: string;
      summary: ContextualActionSummary;
    }
  | {
      id: string;
      key: string;
      mode: "form";
      name: "task.update" | "project.update" | "category.update";
      targetId: string;
      formKey: string;
      summary: ContextualActionSummary;
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name: "task.update";
      targetId: string;
      expectedUpdatedAt: string;
      summary: ContextualActionSummary;
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name:
        | "project.update"
        | "category.update"
        | "task.delete"
        | "project.delete"
        | "category.delete";
      targetId: string;
      summary: ContextualActionSummary;
    };
