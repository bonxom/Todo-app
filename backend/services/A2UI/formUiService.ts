import { randomUUID } from "node:crypto";
import {
  isUiCompositionEnabled,
  isUiFormsEnabled,
  isUiInteractiveEnabled,
} from "../../config/A2UI/composition.js";
import type { IUserDocument } from "../../src/modules/users/index.js";
import {
  UI_INTERACTIVE_V2_CATALOG_ID,
  type CompiledFormButtonComponent,
  type CompiledFormControlComponent,
  type FormActionBinding,
  type FormComponentNode,
  type FormFieldRole,
  type FormPreviewRow,
  type FormSeed,
  type FormSeedValue,
  type FormSeeds,
  type FormSelectOption,
  type FormSurfaceSpec,
  type StoredFormSurface,
  type UiFormPresentationResult,
} from "../../types/A2UI/IUiForm.js";
import {
  parseFormSpec,
  parseFormSurfaceEnvelope,
} from "../../validations/A2UI/formUiValidation.js";
import { taskService } from "../../src/modules/tasks/index.js";
import { compilePresentationNode } from "./uiSurfaceService.js";
import type { PresentationUiNode } from "../../types/A2UI/IUiSurface.js";

const PRIORITY_OPTIONS: FormSelectOption[] = [
  { value: "Low", label: "Low" },
  { value: "Medium", label: "Medium" },
  { value: "High", label: "High" },
];

const STATUS_FILTER_OPTIONS: FormSelectOption[] = [
  { value: "all", label: "All" },
  { value: "pending", label: "Pending" },
  { value: "in-progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "given-up", label: "Given up" },
];

const isFormsRuntimeEnabled = (): boolean =>
  isUiCompositionEnabled() && isUiInteractiveEnabled() && isUiFormsEnabled();

const buildFieldRoleLookup = (
  spec: FormSurfaceSpec,
): Map<
  string,
  Map<string, { purpose: "task.edit" | "tasks.preview"; role: FormFieldRole }>
> => {
  const lookup = new Map<
    string,
    Map<string, { purpose: "task.edit" | "tasks.preview"; role: FormFieldRole }>
  >();
  for (const [formKey, formDef] of Object.entries(spec.forms)) {
    const fieldMap = new Map<
      string,
      { purpose: "task.edit" | "tasks.preview"; role: FormFieldRole }
    >();
    for (const [role, fieldKey] of Object.entries(formDef.fields) as [
      FormFieldRole,
      string | undefined,
    ][]) {
      if (fieldKey) {
        fieldMap.set(fieldKey, { purpose: formDef.purpose, role });
      }
    }
    lookup.set(formKey, fieldMap);
  }
  return lookup;
};

const compileControlNode = (
  node: Extract<
    FormComponentNode,
    { component: "Input" | "Select" | "Slider" }
  >,
  purpose: "task.edit" | "tasks.preview",
  role: FormFieldRole,
): CompiledFormControlComponent => {
  const value = { path: `/forms/${node.formKey}/values/${node.fieldKey}` };
  const error = { path: `/formState/${node.formKey}/errors/${node.fieldKey}` };

  if (node.component === "Input") {
    return {
      id: node.id,
      component: "Input",
      label: node.label,
      formKey: node.formKey,
      fieldKey: node.fieldKey,
      purpose,
      fieldRole: role === "title" ? "title" : "search",
      value,
      error,
      rules:
        role === "title"
          ? { required: true, minLength: 1, maxLength: 200 }
          : { required: false, maxLength: 200 },
    };
  }

  if (node.component === "Select") {
    return {
      id: node.id,
      component: "Select",
      label: node.label,
      formKey: node.formKey,
      fieldKey: node.fieldKey,
      purpose,
      fieldRole: role === "priority" ? "priority" : "status",
      value,
      error,
      options: role === "priority" ? PRIORITY_OPTIONS : STATUS_FILTER_OPTIONS,
    };
  }

  return {
    id: node.id,
    component: "Slider",
    label: node.label,
    formKey: node.formKey,
    fieldKey: node.fieldKey,
    purpose: "tasks.preview",
    fieldRole: "limit",
    value,
    error,
    min: 1,
    max: 50,
    step: 1,
  };
};

const compileComponent = (
  node: FormComponentNode,
  bindingsByKey: Map<string, FormActionBinding>,
  fieldLookup: ReturnType<typeof buildFieldRoleLookup>,
): Record<string, unknown> => {
  if (node.component === "Button") {
    const binding = bindingsByKey.get(node.actionKey);
    if (!binding) {
      throw new Error(`Missing form action binding for key ${node.actionKey}`);
    }
    const compiled: CompiledFormButtonComponent = {
      id: node.id,
      component: "Button",
      label: node.label,
      action: {
        event: {
          name: "dispatch",
          context: {
            actionId: binding.id,
            formKey: binding.formKey,
          },
        },
      },
      actionState: {
        path: `/actionState/${node.actionKey}`,
      },
    };
    return compiled;
  }

  if (
    node.component === "Input" ||
    node.component === "Select" ||
    node.component === "Slider"
  ) {
    const meta = fieldLookup.get(node.formKey)?.get(node.fieldKey);
    if (!meta) {
      throw new Error(
        `Missing form metadata for ${node.formKey}.${node.fieldKey}`,
      );
    }
    return compileControlNode(node, meta.purpose, meta.role);
  }

  return compilePresentationNode(node as PresentationUiNode);
};

const seedTaskEditForm = async (
  taskId: string,
  fields: Partial<Record<"title" | "priority", string>>,
  user: IUserDocument,
): Promise<FormSeed> => {
  const task = await taskService.getReadableById(taskId, user);
  const values: Record<string, FormSeedValue> = {};
  if (fields.title) {
    values[fields.title] = String(task.title ?? "");
  }
  if (fields.priority) {
    values[fields.priority] =
      task.priority === "Low" ||
      task.priority === "Medium" ||
      task.priority === "High"
        ? task.priority
        : "Medium";
  }
  const baseUpdatedAt =
    task.updatedAt instanceof Date
      ? task.updatedAt.toISOString()
      : new Date(String(task.updatedAt)).toISOString();

  return {
    values,
    baseUpdatedAt,
  };
};

const seedTasksPreviewForm = (
  fields: Partial<Record<"search" | "status" | "limit", string>>,
): FormSeed => {
  const values: Record<string, FormSeedValue> = {};
  if (fields.search) {
    values[fields.search] = "";
  }
  if (fields.status) {
    values[fields.status] = "all";
  }
  if (fields.limit) {
    values[fields.limit] = 10;
  }
  return { values };
};

export const formUiService = {
  async prepare(
    specInput: unknown,
    user: IUserDocument,
    surfaceId = randomUUID(),
  ): Promise<StoredFormSurface> {
    if (!isFormsRuntimeEnabled()) {
      throw new Error("A2UI forms are disabled");
    }

    const spec = parseFormSpec(specInput);

    const actionBindings: FormActionBinding[] = Object.entries(
      spec.actions,
    ).map(([key, action]) =>
      action.name === "task.update"
        ? {
            id: randomUUID(),
            key,
            name: "task.update",
            taskId: action.taskId,
            formKey: action.formKey,
          }
        : {
            id: randomUUID(),
            key,
            name: "tasks.preview",
            formKey: action.formKey,
            resultKey: action.resultKey,
          },
    );

    // Map each task.edit formKey to the taskId referenced by its task.update action
    const taskIdsByForm = new Map<string, string>();
    for (const action of Object.values(spec.actions)) {
      if (action.name === "task.update") {
        taskIdsByForm.set(action.formKey, action.taskId);
      }
    }

    const formSeeds: FormSeeds = {};
    for (const [formKey, formDef] of Object.entries(spec.forms)) {
      if (formDef.purpose === "task.edit") {
        const taskId = taskIdsByForm.get(formKey);
        if (!taskId) {
          throw new Error(`Missing taskId for task.edit form ${formKey}`);
        }
        formSeeds[formKey] = await seedTaskEditForm(
          taskId,
          formDef.fields,
          user,
        );
      } else {
        formSeeds[formKey] = seedTasksPreviewForm(formDef.fields);
      }
    }

    return {
      catalogId: UI_INTERACTIVE_V2_CATALOG_ID,
      surfaceId,
      spec,
      actionBindings,
      formSeeds,
    };
  },

  compile(surface: StoredFormSurface): UiFormPresentationResult {
    const { spec, surfaceId, actionBindings, formSeeds = {} } = surface;
    const bindingsByKey = new Map<string, FormActionBinding>(
      actionBindings.map((binding) => [binding.key, binding]),
    );
    const fieldLookup = buildFieldRoleLookup(spec);

    const compiledComponents = spec.components.map((node) =>
      compileComponent(node, bindingsByKey, fieldLookup),
    );

    const formsModel: Record<
      string,
      { values: Record<string, FormSeedValue> }
    > = {};
    const formStateModel: Record<
      string,
      { dirty: boolean; errors: Record<string, string>; baseUpdatedAt?: string }
    > = {};

    for (const [formKey, formDef] of Object.entries(spec.forms)) {
      const seed =
        formSeeds[formKey] ??
        (formDef.purpose === "tasks.preview"
          ? seedTasksPreviewForm(formDef.fields)
          : { values: {} });
      formsModel[formKey] = {
        values: { ...seed.values },
      };
      formStateModel[formKey] = {
        dirty: false,
        errors: {},
        ...(seed.baseUpdatedAt ? { baseUpdatedAt: seed.baseUpdatedAt } : {}),
      };
    }

    const actionState: Record<string, { status: string; disabled: boolean }> =
      {};
    const results: Record<string, FormPreviewRow[]> = {};

    for (const binding of actionBindings) {
      if (binding.name === "task.update") {
        actionState[binding.key] = {
          status: "loading",
          disabled: true,
        };
      } else {
        actionState[binding.key] = {
          status: "ready",
          disabled: false,
        };
        results[binding.resultKey] = [];
      }
    }

    const envelope = {
      text: spec.fallbackText,
      a2ui: {
        protocolVersion: "v0.9",
        catalogId: UI_INTERACTIVE_V2_CATALOG_ID,
        surfaceId,
        messages: [
          {
            version: "v0.9",
            createSurface: {
              surfaceId,
              catalogId: UI_INTERACTIVE_V2_CATALOG_ID,
            },
          },
          {
            version: "v0.9",
            updateComponents: {
              surfaceId,
              components: compiledComponents,
            },
          },
          {
            version: "v0.9",
            updateDataModel: {
              surfaceId,
              path: "/",
              value: {
                display: spec.displayData,
                forms: formsModel,
                formState: formStateModel,
                actionState,
                results,
              },
            },
          },
        ],
      },
    };

    return parseFormSurfaceEnvelope(envelope) as UiFormPresentationResult;
  },
};
