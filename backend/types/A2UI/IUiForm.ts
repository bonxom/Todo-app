import type { PageInfo } from "../../src/shared/types/ResponsePage.js";
import type { toTaskDto } from "../../src/modules/tasks/index.js";
import type {
  DisplayDataValue,
  PresentationUiNode,
  UiSurfaceEnvelope,
} from "./IUiSurface.js";

export const UI_INTERACTIVE_V2_CATALOG_ID =
  "urn:orbit:a2ui:interactive:v2" as const;

export const UI_FORM_LIMITS = {
  MAX_FORMS: 4,
  MAX_FIELDS_PER_FORM: 8,
  MAX_ACTIONS: 10,
  MAX_PAYLOAD_BYTES: 128 * 1024,
} as const;

export type FormPurpose = "task.edit" | "tasks.preview";

export type TaskEditFieldRole = "title" | "priority";
export type TasksPreviewFieldRole = "search" | "status" | "limit";
export type FormFieldRole = TaskEditFieldRole | TasksPreviewFieldRole;

export type TaskPriorityValue = "Low" | "Medium" | "High";
export type TaskPreviewStatusFilter =
  "all" | "pending" | "in-progress" | "completed" | "given-up";

export type FormInputNode = {
  id: string;
  component: "Input";
  label: string;
  formKey: string;
  fieldKey: string;
};

export type FormSelectNode = {
  id: string;
  component: "Select";
  label: string;
  formKey: string;
  fieldKey: string;
};

export type FormSliderNode = {
  id: string;
  component: "Slider";
  label: string;
  formKey: string;
  fieldKey: string;
};

export type FormControlNode = FormInputNode | FormSelectNode | FormSliderNode;

export type FormButtonNode = {
  id: string;
  component: "Button";
  label: string;
  actionKey: string;
};

export type FormTableNode = {
  id: string;
  component: "Table";
  columns: Array<{ key: string; label: string }>;
  rowsPath: string;
};

export type FormPresentationNode =
  Exclude<PresentationUiNode, { component: "Table" }> | FormTableNode;

export type FormComponentNode =
  FormPresentationNode | FormButtonNode | FormControlNode;

export type TaskEditFormDefinition = {
  purpose: "task.edit";
  fields: {
    title: string;
    priority: string;
  };
};

export type TasksPreviewFormDefinition = {
  purpose: "tasks.preview";
  fields: {
    search: string;
    status: string;
    limit: string;
  };
};

export type FormDefinition =
  TaskEditFormDefinition | TasksPreviewFormDefinition;

export type FormTaskUpdateActionSpec = {
  name: "task.update";
  taskId: string;
  formKey: string;
};

export type FormTasksPreviewActionSpec = {
  name: "tasks.preview";
  formKey: string;
  resultKey: string;
};

export type FormActionSpec =
  FormTaskUpdateActionSpec | FormTasksPreviewActionSpec;

export type FormSurfaceSpec = {
  fallbackText: string;
  components: FormComponentNode[];
  displayData: Record<string, DisplayDataValue>;
  forms: Record<string, FormDefinition>;
  actions: Record<string, FormActionSpec>;
};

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

export type FormSeedValue = string | number;

export type FormSeed = {
  values: Record<string, FormSeedValue>;
  baseUpdatedAt?: string;
};

export type FormSeeds = Record<string, FormSeed>;

export type StoredFormSurface = {
  catalogId: typeof UI_INTERACTIVE_V2_CATALOG_ID;
  surfaceId: string;
  spec: FormSurfaceSpec;
  actionBindings: FormActionBinding[];
  formSeeds?: FormSeeds;
};

export type FormValueBinding = { path: string };

export type FormSelectOption = {
  value: string;
  label: string;
};

export type FormInputRules = {
  required?: boolean;
  minLength?: number;
  maxLength: number;
};

export type CompiledFormControlComponent =
  | {
      id: string;
      component: "Input";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: FormPurpose;
      fieldRole: "title" | "search";
      value: FormValueBinding;
      error: FormValueBinding;
      rules: FormInputRules;
    }
  | {
      id: string;
      component: "Select";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: FormPurpose;
      fieldRole: "priority" | "status";
      value: FormValueBinding;
      error: FormValueBinding;
      options: FormSelectOption[];
    }
  | {
      id: string;
      component: "Slider";
      label: string;
      formKey: string;
      fieldKey: string;
      purpose: "tasks.preview";
      fieldRole: "limit";
      value: FormValueBinding;
      error: FormValueBinding;
      min: number;
      max: number;
      step: number;
    };

export type CompiledFormButtonComponent = {
  id: string;
  component: "Button";
  label: string;
  action: {
    event: {
      name: "dispatch";
      context: {
        actionId: string;
        formKey: string;
      };
    };
  };
  actionState: {
    path: string;
  };
};

export type FormPreviewRow = {
  id: string;
  title: string;
  status: string;
  priority: string;
};

export type FormActionBody = {
  requestId: string;
  actionId: string;
  values: Record<string, string | number>;
  baseUpdatedAt?: string;
};

export type UiFormResult =
  | {
      requestId: string;
      actionId: string;
      outcome: "succeeded";
      kind: "task.update";
      task: ReturnType<typeof toTaskDto>;
      updatedAt: string;
    }
  | {
      requestId: string;
      actionId: string;
      outcome: "succeeded";
      kind: "tasks.preview";
      resultKey: string;
      rows: FormPreviewRow[];
      pageInfo: PageInfo;
    };

export type UiFormPresentationResult = UiSurfaceEnvelope;
