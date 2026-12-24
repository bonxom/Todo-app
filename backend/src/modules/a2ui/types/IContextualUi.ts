import type { CategoryDto } from "../../categories/index.js";
import type { ProjectDto } from "../../projects/index.js";
import type { TaskDto } from "../../tasks/index.js";
import type {
  DisplayDataValue,
  PresentationUiNode,
  UiSurfaceEnvelope,
} from "./IUiSurface.js";
import type { ButtonNode } from "./IUiAction.js";

export const UI_INTERACTIVE_V3_CATALOG_ID =
  "urn:orbit:a2ui:interactive:v3" as const;

export const UI_CONTEXTUAL_LIMITS = {
  MAX_FORMS: 4,
  MAX_FIELDS_PER_FORM: 8,
  MAX_ACTIONS: 10,
  MAX_COMPONENTS: 100,
  MAX_DEPTH: 10,
  MAX_PAYLOAD_BYTES: 128 * 1024,
  MAX_REFERENCE_OPTIONS: 1000,
  MAX_ACTION_BODY_BYTES: 16 * 1024,
} as const;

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

export type ContextualCreateActionName =
  "task.create" | "project.create" | "category.create";

export type ContextualUpdateActionName =
  "task.update" | "project.update" | "category.update";

export type ContextualDeleteActionName =
  "task.delete" | "project.delete" | "category.delete";

export type ContextualActionName =
  | ContextualCreateActionName
  | ContextualUpdateActionName
  | ContextualDeleteActionName;

export type TaskEditRole =
  | "title"
  | "description"
  | "priority"
  | "status"
  | "categoryId"
  | "projectId"
  | "startDate"
  | "dueDate";

export type TaskCreateRole =
  | "title"
  | "description"
  | "priority"
  | "categoryId"
  | "projectId"
  | "startDate"
  | "dueDate";

export type ProjectEditRole = "name" | "description" | "color" | "status";
export type ProjectCreateRole = "name" | "description" | "color";
export type CategoryEditRole = "name" | "description";
export type CategoryCreateRole = "name" | "description";

export type ContextualFieldRole =
  TaskEditRole | ProjectEditRole | CategoryEditRole;

export type ContextualControlType =
  | "Input"
  | "Textarea"
  | "Select"
  | "RadioGroup"
  | "DateTimeInput"
  | "ColorInput";

export type ContextualControlNode = {
  id: string;
  component: ContextualControlType;
  label: string;
  formKey: string;
  fieldKey: string;
};

export type ContextualComponentNode =
  PresentationUiNode | ButtonNode | ContextualControlNode;

export type ContextualFormDefinition =
  | {
      purpose: "task.edit";
      fields: Partial<Record<TaskEditRole, string>>;
      initialValues?: ContextualValues;
    }
  | {
      purpose: "task.create";
      fields: { title: string } & Partial<
        Record<Exclude<TaskCreateRole, "title">, string>
      >;
      initialValues?: ContextualValues;
    }
  | {
      purpose: "project.edit";
      fields: Partial<Record<ProjectEditRole, string>>;
      initialValues?: ContextualValues;
    }
  | {
      purpose: "project.create";
      fields: { name: string } & Partial<
        Record<Exclude<ProjectCreateRole, "name">, string>
      >;
      initialValues?: ContextualValues;
    }
  | {
      purpose: "category.edit";
      fields: Partial<Record<CategoryEditRole, string>>;
      initialValues?: ContextualValues;
    }
  | {
      purpose: "category.create";
      fields: { name: string } & Partial<
        Record<Exclude<CategoryCreateRole, "name">, string>
      >;
      initialValues?: ContextualValues;
    };

export type ContextualTaskFixedChanges = {
  title?: string;
  description?: string;
  priority?: "Low" | "Medium" | "High";
  status?: "in-progress" | "completed" | "given-up";
  categoryId?: string;
  projectId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
};

export type ContextualProjectFixedChanges = {
  name?: string;
  description?: string;
  color?: string;
  status?: "active" | "completed";
};

export type ContextualCategoryFixedChanges = {
  name?: string;
  description?: string;
};

export type ContextualFixedChanges =
  | ContextualTaskFixedChanges
  | ContextualProjectFixedChanges
  | ContextualCategoryFixedChanges;

export type ContextualActionSpec =
  | {
      name: ContextualCreateActionName;
      formKey: string;
    }
  | {
      name: ContextualUpdateActionName;
      id: string;
      formKey: string;
    }
  | {
      name: "task.update";
      id: string;
      changes: ContextualTaskFixedChanges;
    }
  | {
      name: "project.update";
      id: string;
      changes: ContextualProjectFixedChanges;
    }
  | {
      name: "category.update";
      id: string;
      changes: ContextualCategoryFixedChanges;
    }
  | {
      name: ContextualDeleteActionName;
      id: string;
    };

export type ContextualSurfaceSpec = {
  catalogId: typeof UI_INTERACTIVE_V3_CATALOG_ID;
  fallbackText: string;
  components: ContextualComponentNode[];
  displayData: Record<string, DisplayDataValue>;
  forms: Record<string, ContextualFormDefinition>;
  actions: Record<string, ContextualActionSpec>;
};

export type ContextualBaseline = {
  values: ContextualValues;
  baseUpdatedAt?: string;
};

export type ContextualSelectOption = {
  value: string | null;
  label: string;
  disabled?: boolean;
};

export type ContextualFieldOptions = {
  options: ContextualSelectOption[];
  truncated?: boolean;
};

export type ContextualActionSummary = {
  operation: ContextualActionName;
  resourceKind: ContextualResourceKind;
  targetLabel?: string;
  fields?: ContextualFieldRole[];
  fixedChanges?: Record<string, ContextualValue>;
  defaults?: string[];
  consequence?: ContextualDeleteActionName;
};

export type ContextualActionBinding =
  | {
      id: string;
      key: string;
      mode: "form";
      name: ContextualCreateActionName;
      formKey: string;
      summary: ContextualActionSummary;
    }
  | {
      id: string;
      key: string;
      mode: "form";
      name: ContextualUpdateActionName;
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
      changes: ContextualTaskFixedChanges;
      expectedUpdatedAt: string;
      summary: ContextualActionSummary;
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name: "project.update";
      targetId: string;
      changes: ContextualProjectFixedChanges;
      summary: ContextualActionSummary;
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name: "category.update";
      targetId: string;
      changes: ContextualCategoryFixedChanges;
      summary: ContextualActionSummary;
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name: ContextualDeleteActionName;
      targetId: string;
      summary: ContextualActionSummary;
    };

export type StoredContextualSurface = {
  catalogId: typeof UI_INTERACTIVE_V3_CATALOG_ID;
  surfaceId: string;
  spec: ContextualSurfaceSpec;
  actionBindings: ContextualActionBinding[];
  formBaselines: Record<string, ContextualBaseline>;
  formDrafts: Record<string, ContextualValues>;
  formOptions?: Record<string, Record<string, ContextualFieldOptions>>;
};

export type ContextualActionLocation = {
  conversationId: string;
  turnId: string;
  surfaceId: string;
};

export type ContextualSubmitInput = {
  requestId: string;
  actionId: string;
  values?: ContextualValues;
  baseUpdatedAt?: string;
};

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
      resource: ProjectDto;
    }
  | {
      key: "action";
      action: "project.delete";
      resource: ProjectDto;
      deleted: true;
    }
  | {
      key: "action";
      action: "category.create" | "category.update";
      resource: CategoryDto;
    }
  | {
      key: "action";
      action: "category.delete";
      resource: CategoryDto;
      deleted: true;
    };

export type ContextualActionResult = {
  requestId: string;
  actionId: string;
  kind: ContextualActionName;
  result: {
    outcome: "succeeded";
    results: [ContextualStepResult];
  };
};

export type ContextualFrozenSubmission = {
  requestId: string;
  values?: ContextualValues;
  baseUpdatedAt?: string;
};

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

export type ContextualControlRules = {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  nullable?: boolean;
  pattern?: string;
};

export type CompiledContextualControlComponent =
  | {
      id: string;
      component: "Input";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: ContextualFormPurpose;
      fieldRole: "title" | "name";
      value: { path: string };
      error: { path: string };
      rules: {
        required: true;
        minLength: 1;
        maxLength: 100 | 200;
      };
    }
  | {
      id: string;
      component: "Textarea";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: ContextualFormPurpose;
      fieldRole: "description";
      value: { path: string };
      error: { path: string };
      rules: {
        required: false;
        maxLength: 500 | 1000;
      };
    }
  | {
      id: string;
      component: "Select";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: ContextualFormPurpose;
      fieldRole: "priority" | "status" | "categoryId" | "projectId";
      value: { path: string };
      error: { path: string };
      options: ContextualSelectOption[];
      nullable?: boolean;
      truncated?: boolean;
    }
  | {
      id: string;
      component: "RadioGroup";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: ContextualFormPurpose;
      fieldRole: "priority" | "status";
      value: { path: string };
      error: { path: string };
      options: ContextualSelectOption[];
    }
  | {
      id: string;
      component: "DateTimeInput";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: "task.edit" | "task.create";
      fieldRole: "startDate" | "dueDate";
      value: { path: string };
      error: { path: string };
      nullable: true;
    }
  | {
      id: string;
      component: "ColorInput";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: "project.edit" | "project.create";
      fieldRole: "color";
      value: { path: string };
      error: { path: string };
      rules: {
        required: false;
        pattern: "^#[0-9A-Fa-f]{6}$";
      };
    };

export type CompiledContextualButtonComponent = {
  id: string;
  component: "Button";
  label: string;
  action: {
    event: {
      name: "dispatch";
      context: {
        actionId: string;
        formKey?: string;
      };
    };
  };
  actionState: {
    path: string;
  };
  actionRecovery: {
    path: string;
  };
};

export type ContextualSurfaceEnvelope = UiSurfaceEnvelope;
