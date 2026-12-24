import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "../../src/shared/errors/AppError.js";
import { CATEGORY_ERROR } from "../../src/modules/categories/index.js";
import { COMMON_ERROR } from "../../src/shared/errors/commonErrors.js";
import { PROJECT_ERROR } from "../../src/modules/projects/index.js";
import { UI_ACTION_ERROR } from "../../error/definitions/A2UI/uiActionErrors.js";
import type { ICategoryDocument } from "../../src/modules/categories/index.js";
import type { PublicContextualActionBinding } from "../../types/IReplyBlock.js";
import type { IUserDocument } from "../../src/modules/users/index.js";
import type { PresentationUiNode } from "../../types/A2UI/IUiSurface.js";
import {
  UI_CONTEXTUAL_LIMITS,
  UI_INTERACTIVE_V3_CATALOG_ID,
  type CompiledContextualButtonComponent,
  type CompiledContextualControlComponent,
  type ContextualActionBinding,
  type ContextualActionResolution,
  type ContextualActionSummary,
  type ContextualBaseline,
  type ContextualComponentNode,
  type ContextualFieldOptions,
  type ContextualFieldRole,
  type ContextualFormDefinition,
  type ContextualFormPurpose,
  type ContextualSelectOption,
  type ContextualSubmitInput,
  type ContextualSurfaceEnvelope,
  type ContextualSurfaceSpec,
  type ContextualValue,
  type ContextualValues,
  type StoredContextualSurface,
} from "../../types/A2UI/IContextualUi.js";
import { referenceId } from "../../src/shared/utils/entitySerialization.js";
import {
  isoOffsetDatetimeSchema,
  parseContextualSpec,
  parseContextualSurfaceEnvelope,
  parseStoredContextualSurface,
  RESOURCE_KIND_FOR_ACTION,
  validateContextualRoleValue,
} from "../../validations/A2UI/contextualUiValidation.js";
import {
  workspaceCommandSchema,
  type WorkspaceCommand,
} from "../../validations/workspaceValidation.js";
import { categoryService } from "../../src/modules/categories/index.js";
import { projectService } from "../../src/modules/projects/index.js";
import { taskService } from "../taskService.js";
import { compilePresentationNode } from "./uiSurfaceService.js";

const DEFAULT_PROJECT_COLOR = "#E5E7EB";

const PRIORITY_OPTIONS: ContextualSelectOption[] = [
  { value: "Low", label: "Low" },
  { value: "Medium", label: "Medium" },
  { value: "High", label: "High" },
];

const TASK_MUTABLE_STATUS_OPTIONS: ContextualSelectOption[] = [
  { value: "in-progress", label: "In progress" },
  { value: "completed", label: "Completed" },
  { value: "given-up", label: "Given up" },
];

const PROJECT_STATUS_OPTIONS: ContextualSelectOption[] = [
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
];

const toIsoTimestamp = (value: unknown): string => {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      message: "Invalid resource timestamp",
    });
  }
  return parsed.toISOString();
};

const toNullableIsoTimestamp = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  return toIsoTimestamp(value);
};

const normalizeDescription = (value: unknown): string =>
  typeof value === "string" ? value : "";

const isControlNode = (
  node: ContextualComponentNode,
): node is Extract<
  ContextualComponentNode,
  {
    component:
      | "Input"
      | "Textarea"
      | "Select"
      | "RadioGroup"
      | "DateTimeInput"
      | "ColorInput";
  }
> =>
  node.component === "Input" ||
  node.component === "Textarea" ||
  node.component === "Select" ||
  node.component === "RadioGroup" ||
  node.component === "DateTimeInput" ||
  node.component === "ColorInput";

type ProjectRecord = Awaited<ReturnType<typeof projectService.getById>>;
type TaskRecord = Awaited<ReturnType<typeof taskService.getReadableById>>;

const buildFieldRoleLookup = (
  spec: ContextualSurfaceSpec,
): Map<
  string,
  Map<string, { purpose: ContextualFormPurpose; role: ContextualFieldRole }>
> => {
  const lookup = new Map<
    string,
    Map<string, { purpose: ContextualFormPurpose; role: ContextualFieldRole }>
  >();
  for (const [formKey, formDef] of Object.entries(spec.forms)) {
    const fieldMap = new Map<
      string,
      { purpose: ContextualFormPurpose; role: ContextualFieldRole }
    >();
    for (const [role, fieldKey] of Object.entries(formDef.fields) as [
      ContextualFieldRole,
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

const buildBoundedReferenceOptions = (
  items: ContextualSelectOption[],
  includeNullLabel: string | null,
  pinnedIds: ReadonlySet<string>,
  maxEntities: number = UI_CONTEXTUAL_LIMITS.MAX_REFERENCE_OPTIONS,
): ContextualFieldOptions => {
  const truncated = items.length > maxEntities;
  let selected = items.slice(0, maxEntities);

  if (truncated && pinnedIds.size > 0) {
    const present = new Set(
      selected
        .map((item) => item.value)
        .filter((v): v is string => typeof v === "string"),
    );
    const missing = items.filter(
      (item) =>
        typeof item.value === "string" &&
        pinnedIds.has(item.value) &&
        !present.has(item.value),
    );
    if (missing.length > 0 && selected.length > 0) {
      const keepCount = Math.max(0, maxEntities - missing.length);
      selected = [...selected.slice(0, keepCount), ...missing];
    }
  }

  const options: ContextualSelectOption[] = includeNullLabel
    ? [{ value: null, label: includeNullLabel }, ...selected]
    : selected;

  return truncated ? { options, truncated: true } : { options };
};

const summarizeCreateDefaults = (
  formDef: ContextualFormDefinition,
): string[] => {
  const fields = formDef.fields as Record<string, string | undefined>;
  if (formDef.purpose === "task.create") {
    const defaults: string[] = ["status:pending"];
    if (!fields.priority) defaults.push("priority:Medium");
    if (!fields.categoryId) defaults.push("category:Uncategorized");
    if (!fields.projectId) defaults.push("project:none");
    if (!fields.startDate) defaults.push("startDate:today");
    return defaults;
  }
  if (formDef.purpose === "project.create") {
    const defaults: string[] = ["status:active"];
    if (!fields.color) defaults.push(`color:${DEFAULT_PROJECT_COLOR}`);
    return defaults;
  }
  return [];
};

const buildFixedChangesSummary = (
  changes: Record<string, unknown>,
): Record<string, ContextualValue> => {
  const out: Record<string, ContextualValue> = {};
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined) continue;
    if (typeof v === "string" || v === null) {
      out[k] = v;
    }
  }
  return out;
};

const trimOptionsToFitPayloadLimit = (
  stored: StoredContextualSurface,
): StoredContextualSurface => {
  if (
    Buffer.byteLength(JSON.stringify(stored), "utf8") <=
    UI_CONTEXTUAL_LIMITS.MAX_PAYLOAD_BYTES
  ) {
    return stored;
  }
  if (!stored.formOptions) {
    return stored;
  }

  // Progressively trim reference select options while preserving null + baseline/draft values
  const cloned: StoredContextualSurface = structuredClone(stored);
  for (const cap of [500, 200, 100, 50, 20, 5]) {
    for (const [formKey, fieldMap] of Object.entries(
      cloned.formOptions ?? {},
    )) {
      const baseline = cloned.formBaselines[formKey]?.values ?? {};
      const draft = cloned.formDrafts[formKey] ?? {};
      for (const [fieldKey, optGroup] of Object.entries(fieldMap)) {
        if (optGroup.options.length <= cap + 1) continue;
        const nullOpt = optGroup.options.find((o) => o.value === null);
        const nonNull = optGroup.options.filter((o) => o.value !== null);
        const pinned = new Set<string>();
        const bVal = baseline[fieldKey];
        const dVal = draft[fieldKey];
        if (typeof bVal === "string") pinned.add(bVal);
        if (typeof dVal === "string") pinned.add(dVal);
        const rebuilt = buildBoundedReferenceOptions(
          nonNull,
          nullOpt ? nullOpt.label : null,
          pinned,
          cap,
        );
        fieldMap[fieldKey] = { ...rebuilt, truncated: true };
      }
    }
    if (
      Buffer.byteLength(JSON.stringify(cloned), "utf8") <=
      UI_CONTEXTUAL_LIMITS.MAX_PAYLOAD_BYTES
    ) {
      return cloned;
    }
  }
  return cloned;
};

const compileControlNode = (
  node: Extract<
    ContextualComponentNode,
    {
      component:
        | "Input"
        | "Textarea"
        | "Select"
        | "RadioGroup"
        | "DateTimeInput"
        | "ColorInput";
    }
  >,
  purpose: ContextualFormPurpose,
  role: ContextualFieldRole,
  fieldOptions?: ContextualFieldOptions,
): CompiledContextualControlComponent => {
  const value = { path: `/forms/${node.formKey}/values/${node.fieldKey}` };
  const error = { path: `/formState/${node.formKey}/errors/${node.fieldKey}` };
  const isTask = purpose.startsWith("task.");

  switch (node.component) {
    case "Input":
      return {
        id: node.id,
        component: "Input",
        label: node.label,
        formKey: node.formKey,
        fieldKey: node.fieldKey,
        purpose,
        fieldRole: role === "title" ? "title" : "name",
        value,
        error,
        rules: {
          required: true,
          minLength: 1,
          maxLength: role === "title" ? 200 : 100,
        },
      };
    case "Textarea":
      return {
        id: node.id,
        component: "Textarea",
        label: node.label,
        formKey: node.formKey,
        fieldKey: node.fieldKey,
        purpose,
        fieldRole: "description",
        value,
        error,
        rules: {
          required: false,
          maxLength: isTask ? 1000 : 500,
        },
      };
    case "Select": {
      const options =
        fieldOptions?.options ??
        (role === "priority"
          ? PRIORITY_OPTIONS
          : role === "status"
            ? isTask
              ? TASK_MUTABLE_STATUS_OPTIONS
              : PROJECT_STATUS_OPTIONS
            : []);
      return {
        id: node.id,
        component: "Select",
        label: node.label,
        formKey: node.formKey,
        fieldKey: node.fieldKey,
        purpose,
        fieldRole: role as "priority" | "status" | "categoryId" | "projectId",
        value,
        error,
        options,
        ...(role === "projectId" ? { nullable: true } : {}),
        ...(fieldOptions?.truncated ? { truncated: true } : {}),
      };
    }
    case "RadioGroup": {
      const options =
        fieldOptions?.options ??
        (role === "priority"
          ? PRIORITY_OPTIONS
          : isTask
            ? TASK_MUTABLE_STATUS_OPTIONS
            : PROJECT_STATUS_OPTIONS);
      return {
        id: node.id,
        component: "RadioGroup",
        label: node.label,
        formKey: node.formKey,
        fieldKey: node.fieldKey,
        purpose,
        fieldRole: role as "priority" | "status",
        value,
        error,
        options,
      };
    }
    case "DateTimeInput":
      return {
        id: node.id,
        component: "DateTimeInput",
        label: node.label,
        formKey: node.formKey,
        fieldKey: node.fieldKey,
        purpose: purpose as "task.edit" | "task.create",
        fieldRole: role as "startDate" | "dueDate",
        value,
        error,
        nullable: true,
      };
    case "ColorInput":
      return {
        id: node.id,
        component: "ColorInput",
        label: node.label,
        formKey: node.formKey,
        fieldKey: node.fieldKey,
        purpose: purpose as "project.edit" | "project.create",
        fieldRole: "color",
        value,
        error,
        rules: {
          required: false,
          pattern: "^#[0-9A-Fa-f]{6}$",
        },
      };
  }
};

const hasEmptyRequiredReferenceSelect = (
  formKey: string,
  formDef: ContextualFormDefinition,
  formOptions?: Record<string, Record<string, ContextualFieldOptions>>,
): boolean => {
  const fields = formDef.fields as Record<string, string | undefined>;
  const categoryKey = fields.categoryId;
  if (categoryKey) {
    const opts = formOptions?.[formKey]?.[categoryKey]?.options ?? [];
    if (opts.length === 0) return true;
  }
  return false;
};

const valuesDiffer = (a: ContextualValues, b: ContextualValues): boolean => {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if (a[key] !== b[key]) return true;
  }
  return false;
};

export function mapContextualSubmission(
  stored: StoredContextualSurface,
  binding: ContextualActionBinding,
  rawInput: ContextualSubmitInput,
): WorkspaceCommand {
  if (rawInput.actionId !== binding.id) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      message: "Action identifier does not match bound action",
    });
  }
  const uuidCheck = z.uuid().safeParse(rawInput.requestId);
  if (!uuidCheck.success) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      details: [{ fieldName: "requestId", message: "Invalid requestId" }],
    });
  }

  if (binding.mode === "fixed") {
    if (rawInput.values !== undefined || rawInput.baseUpdatedAt !== undefined) {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
        message:
          "Fixed contextual actions do not accept form values or versions",
      });
    }
    let command: WorkspaceCommand;
    switch (binding.name) {
      case "task.update":
        command = {
          key: "action",
          action: "task.update",
          id: binding.targetId,
          changes: binding.changes,
          expectedUpdatedAt: binding.expectedUpdatedAt,
        };
        break;
      case "project.update":
        command = {
          key: "action",
          action: "project.update",
          id: binding.targetId,
          changes: binding.changes,
        };
        break;
      case "category.update":
        command = {
          key: "action",
          action: "category.update",
          id: binding.targetId,
          changes: binding.changes,
        };
        break;
      case "task.delete":
      case "project.delete":
      case "category.delete":
        command = {
          key: "action",
          action: binding.name,
          id: binding.targetId,
        };
        break;
    }
    return workspaceCommandSchema.parse(command);
  }

  // Form-bound submission
  const formDef = Object.prototype.hasOwnProperty.call(
    stored.spec.forms,
    binding.formKey,
  )
    ? stored.spec.forms[binding.formKey]
    : undefined;
  if (!formDef) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      message: `Missing form definition for ${binding.formKey}`,
    });
  }

  if (
    !rawInput.values ||
    typeof rawInput.values !== "object" ||
    Array.isArray(rawInput.values)
  ) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      details: [{ fieldName: "values", message: "Form values are required" }],
    });
  }

  if (formDef.purpose === "task.edit") {
    const versionCheck = isoOffsetDatetimeSchema.safeParse(
      rawInput.baseUpdatedAt,
    );
    if (!versionCheck.success) {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
        details: [
          {
            fieldName: "baseUpdatedAt",
            message: "baseUpdatedAt is required for task edits",
          },
        ],
      });
    }
  } else if (rawInput.baseUpdatedAt !== undefined) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      details: [
        {
          fieldName: "baseUpdatedAt",
          message: `baseUpdatedAt is not supported for ${formDef.purpose}`,
        },
      ],
    });
  }

  const declaredEntries = Object.entries(formDef.fields).filter(
    ([, v]) => v !== undefined,
  ) as [ContextualFieldRole, string][];
  const declaredFieldKeys = new Set(declaredEntries.map(([, fk]) => fk));

  const details: Array<{ fieldName: string; message: string }> = [];

  for (const submittedKey of Object.keys(rawInput.values)) {
    if (!declaredFieldKeys.has(submittedKey)) {
      details.push({
        fieldName: `values.${submittedKey}`,
        message: `Undeclared field ${submittedKey}`,
      });
    }
  }

  const mappedRoleValues: Record<string, ContextualValue> = {};

  for (const [role, fieldKey] of declaredEntries) {
    if (!Object.prototype.hasOwnProperty.call(rawInput.values, fieldKey)) {
      details.push({
        fieldName: `values.${fieldKey}`,
        message: `Missing required field ${fieldKey}`,
      });
      continue;
    }
    const rawVal = rawInput.values[fieldKey];
    const check = validateContextualRoleValue(
      formDef.purpose,
      role,
      rawVal,
      "submit",
    );
    if (!check.success) {
      details.push({
        fieldName: `values.${fieldKey}`,
        message: check.error.issues[0]?.message ?? "Invalid field value",
      });
      continue;
    }
    mappedRoleValues[role] = check.data;
  }

  if (details.length > 0) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, { details });
  }

  let command: WorkspaceCommand;
  switch (binding.name) {
    case "task.create":
      command = {
        key: "action",
        action: "task.create",
        data: mappedRoleValues as Extract<
          WorkspaceCommand,
          { action: "task.create" }
        >["data"],
      };
      break;
    case "task.update":
      command = {
        key: "action",
        action: "task.update",
        id: binding.targetId,
        expectedUpdatedAt: rawInput.baseUpdatedAt,
        changes: mappedRoleValues as Extract<
          WorkspaceCommand,
          { action: "task.update" }
        >["changes"],
      };
      break;
    case "project.create":
      command = {
        key: "action",
        action: "project.create",
        data: mappedRoleValues as Extract<
          WorkspaceCommand,
          { action: "project.create" }
        >["data"],
      };
      break;
    case "project.update":
      command = {
        key: "action",
        action: "project.update",
        id: binding.targetId,
        changes: mappedRoleValues as Extract<
          WorkspaceCommand,
          { action: "project.update" }
        >["changes"],
      };
      break;
    case "category.create":
      command = {
        key: "action",
        action: "category.create",
        data: mappedRoleValues as Extract<
          WorkspaceCommand,
          { action: "category.create" }
        >["data"],
      };
      break;
    case "category.update":
      command = {
        key: "action",
        action: "category.update",
        id: binding.targetId,
        changes: mappedRoleValues as Extract<
          WorkspaceCommand,
          { action: "category.update" }
        >["changes"],
      };
      break;
  }

  const parsed = workspaceCommandSchema.safeParse(command);
  if (!parsed.success) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
      details: parsed.error.issues.map((issue) => ({
        fieldName: issue.path.join(".") || "values",
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

export function toPublicContextualActionBindings(
  bindings: readonly ContextualActionBinding[],
): PublicContextualActionBinding[] {
  return bindings.map((binding): PublicContextualActionBinding => {
    if (binding.mode === "form") {
      if ("targetId" in binding) {
        return {
          id: binding.id,
          key: binding.key,
          mode: "form",
          name: binding.name,
          targetId: binding.targetId,
          formKey: binding.formKey,
          summary: binding.summary,
        };
      }
      return {
        id: binding.id,
        key: binding.key,
        mode: "form",
        name: binding.name,
        formKey: binding.formKey,
        summary: binding.summary,
      };
    }
    if (binding.name === "task.update") {
      return {
        id: binding.id,
        key: binding.key,
        mode: "fixed",
        name: "task.update",
        targetId: binding.targetId,
        expectedUpdatedAt: binding.expectedUpdatedAt,
        summary: binding.summary,
      };
    }
    return {
      id: binding.id,
      key: binding.key,
      mode: "fixed",
      name: binding.name,
      targetId: binding.targetId,
      summary: binding.summary,
    };
  });
}

export const contextualUiService = {
  async prepare(
    specInput: unknown,
    user: IUserDocument,
    surfaceId = randomUUID(),
  ): Promise<StoredContextualSurface> {
    if (user.role !== "USER") {
      throw new AppError(UI_ACTION_ERROR.USER_ACCOUNT_ONLY);
    }

    const spec = parseContextualSpec(specInput);

    const taskCache = new Map<string, TaskRecord>();
    const projectCache = new Map<string, ProjectRecord>();
    const categoryCache = new Map<string, ICategoryDocument>();

    const loadTask = async (id: string): Promise<TaskRecord> => {
      const cached = taskCache.get(id);
      if (cached) return cached;
      const task = await taskService.getReadableById(id, user);
      taskCache.set(id, task);
      return task;
    };

    const loadProject = async (id: string): Promise<ProjectRecord> => {
      const cached = projectCache.get(id);
      if (cached) return cached;
      const project = await projectService.getById(id, user);
      projectCache.set(id, project);
      return project;
    };

    const loadCategory = async (id: string): Promise<ICategoryDocument> => {
      const cached = categoryCache.get(id);
      if (cached) return cached;
      const category = await categoryService.getById(id, user);
      categoryCache.set(id, category);
      return category;
    };

    let ownedProjectsPromise: Promise<ProjectRecord[]> | null = null;
    const getOwnedProjects = (): Promise<ProjectRecord[]> => {
      if (!ownedProjectsPromise) {
        ownedProjectsPromise = projectService.getAll(user);
      }
      return ownedProjectsPromise;
    };

    let ownedCategoriesPromise: Promise<ICategoryDocument[]> | null = null;
    const getOwnedCategories = (): Promise<ICategoryDocument[]> => {
      if (!ownedCategoriesPromise) {
        ownedCategoriesPromise = categoryService.getAll(user);
      }
      return ownedCategoriesPromise;
    };

    const validateOwnedCategoryId = async (
      categoryId: string,
    ): Promise<void> => {
      const categories = await getOwnedCategories();
      const found = categories.some((c) => referenceId(c._id) === categoryId);
      if (!found) {
        throw new AppError(CATEGORY_ERROR.NOT_FOUND, {
          message: `Category ${categoryId} is not accessible`,
        });
      }
    };

    const validateOwnedProjectId = async (
      projectId: string,
      currentAssignedProjectId: string | null,
    ): Promise<void> => {
      const projects = await getOwnedProjects();
      const project = projects.find((p) => referenceId(p._id) === projectId);
      if (!project) {
        throw new AppError(PROJECT_ERROR.NOT_FOUND, {
          message: `Project ${projectId} is not accessible`,
        });
      }
      if (
        project.status === "completed" &&
        currentAssignedProjectId !== projectId
      ) {
        throw new AppError(COMMON_ERROR.INVALID_PAYLOAD, {
          message: "Cannot assign a task to a completed project",
        });
      }
    };

    const resolveDefaultCategoryId = async (): Promise<string> => {
      const categories = await getOwnedCategories();
      const uncategorized = categories.find((c) => c.name === "Uncategorized");
      const id = uncategorized ? referenceId(uncategorized._id) : null;
      if (!id) {
        throw new AppError(CATEGORY_ERROR.NOT_FOUND, {
          message:
            "Default Uncategorized category is missing and must exist before creating a task with category selection.",
        });
      }
      return id;
    };

    // Map formKey -> targetId for edit forms
    const targetIdByForm = new Map<string, string>();
    const actionBindings: ContextualActionBinding[] = [];

    for (const [key, action] of Object.entries(spec.actions)) {
      const resourceKind = RESOURCE_KIND_FOR_ACTION[action.name];

      if ("formKey" in action) {
        const formDef = spec.forms[action.formKey];
        const declaredRoles = Object.entries(formDef.fields)
          .filter(([, v]) => v !== undefined)
          .map(([role]) => role as ContextualFieldRole);

        if ("id" in action) {
          targetIdByForm.set(action.formKey, action.id);
          let targetLabel: string;
          if (action.name === "task.update") {
            const task = await loadTask(action.id);
            targetLabel = String(task.title ?? "");
          } else if (action.name === "project.update") {
            const project = await loadProject(action.id);
            targetLabel = String(project.name ?? "");
          } else {
            const category = await loadCategory(action.id);
            if (category.name === "Uncategorized") {
              throw new AppError(
                CATEGORY_ERROR.UNCATEGORIZED_CATEGORY_IMMUTABLE,
              );
            }
            targetLabel = String(category.name ?? "");
          }

          const summary: ContextualActionSummary = {
            operation: action.name,
            resourceKind,
            targetLabel,
            fields: declaredRoles,
          };
          actionBindings.push({
            id: randomUUID(),
            key,
            mode: "form",
            name: action.name,
            targetId: action.id,
            formKey: action.formKey,
            summary,
          });
        } else {
          const defaults = summarizeCreateDefaults(formDef);
          const summary: ContextualActionSummary = {
            operation: action.name,
            resourceKind,
            fields: declaredRoles,
            ...(defaults.length > 0 ? { defaults } : {}),
          };
          actionBindings.push({
            id: randomUUID(),
            key,
            mode: "form",
            name: action.name,
            formKey: action.formKey,
            summary,
          });
        }
        continue;
      }

      if ("changes" in action) {
        if (action.name === "task.update") {
          const task = await loadTask(action.id);
          const currentProjectId = referenceId(task.projectId) ?? null;
          if (action.changes.categoryId !== undefined) {
            await validateOwnedCategoryId(action.changes.categoryId);
          }
          if (
            action.changes.projectId !== undefined &&
            action.changes.projectId !== null
          ) {
            await validateOwnedProjectId(
              action.changes.projectId,
              currentProjectId,
            );
          }
          const summary: ContextualActionSummary = {
            operation: "task.update",
            resourceKind: "task",
            targetLabel: String(task.title ?? ""),
            fixedChanges: buildFixedChangesSummary(action.changes),
          };
          actionBindings.push({
            id: randomUUID(),
            key,
            mode: "fixed",
            name: "task.update",
            targetId: action.id,
            changes: action.changes,
            expectedUpdatedAt: toIsoTimestamp(task.updatedAt),
            summary,
          });
        } else if (action.name === "project.update") {
          const project = await loadProject(action.id);
          const summary: ContextualActionSummary = {
            operation: "project.update",
            resourceKind: "project",
            targetLabel: String(project.name ?? ""),
            fixedChanges: buildFixedChangesSummary(action.changes),
          };
          actionBindings.push({
            id: randomUUID(),
            key,
            mode: "fixed",
            name: "project.update",
            targetId: action.id,
            changes: action.changes,
            summary,
          });
        } else {
          const category = await loadCategory(action.id);
          if (category.name === "Uncategorized") {
            throw new AppError(CATEGORY_ERROR.UNCATEGORIZED_CATEGORY_IMMUTABLE);
          }
          const summary: ContextualActionSummary = {
            operation: "category.update",
            resourceKind: "category",
            targetLabel: String(category.name ?? ""),
            fixedChanges: buildFixedChangesSummary(action.changes),
          };
          actionBindings.push({
            id: randomUUID(),
            key,
            mode: "fixed",
            name: "category.update",
            targetId: action.id,
            changes: action.changes,
            summary,
          });
        }
        continue;
      }

      // Fixed delete action
      let targetLabel: string;
      if (action.name === "task.delete") {
        const task = await loadTask(action.id);
        targetLabel = String(task.title ?? "");
      } else if (action.name === "project.delete") {
        const project = await loadProject(action.id);
        targetLabel = String(project.name ?? "");
      } else {
        const category = await loadCategory(action.id);
        if (category.name === "Uncategorized") {
          throw new AppError(CATEGORY_ERROR.UNCATEGORIZED_CATEGORY_IMMUTABLE);
        }
        targetLabel = String(category.name ?? "");
      }

      const summary: ContextualActionSummary = {
        operation: action.name,
        resourceKind,
        targetLabel,
        consequence: action.name,
      };
      actionBindings.push({
        id: randomUUID(),
        key,
        mode: "fixed",
        name: action.name,
        targetId: action.id,
        summary,
      });
    }

    const formBaselines: Record<string, ContextualBaseline> = {};
    const formDrafts: Record<string, ContextualValues> = {};
    const formOptions: Record<
      string,
      Record<string, ContextualFieldOptions>
    > = {};

    for (const [formKey, formDef] of Object.entries(spec.forms)) {
      const fields = formDef.fields as Record<string, string | undefined>;
      const baselineValues: ContextualValues = {};
      const fieldOptionMap: Record<string, ContextualFieldOptions> = {};
      let baseUpdatedAt: string | undefined;
      let currentAssignedProjectId: string | null = null;

      if (formDef.purpose === "task.edit") {
        const taskId = targetIdByForm.get(formKey);
        if (!taskId) {
          throw new Error(`Missing targetId for task.edit form ${formKey}`);
        }
        const task = await loadTask(taskId);
        baseUpdatedAt = toIsoTimestamp(task.updatedAt);
        currentAssignedProjectId = referenceId(task.projectId) ?? null;

        if (fields.title)
          baselineValues[fields.title] = String(task.title ?? "");
        if (fields.description) {
          baselineValues[fields.description] = normalizeDescription(
            task.description,
          );
        }
        if (fields.priority) {
          baselineValues[fields.priority] =
            task.priority === "Low" ||
            task.priority === "Medium" ||
            task.priority === "High"
              ? task.priority
              : "Medium";
          fieldOptionMap[fields.priority] = { options: PRIORITY_OPTIONS };
        }
        if (fields.status) {
          const status =
            task.status === "pending" ||
            task.status === "in-progress" ||
            task.status === "completed" ||
            task.status === "given-up"
              ? task.status
              : "pending";
          baselineValues[fields.status] = status;
          fieldOptionMap[fields.status] = {
            options:
              status === "pending"
                ? [
                    { value: "pending", label: "Pending", disabled: true },
                    ...TASK_MUTABLE_STATUS_OPTIONS,
                  ]
                : TASK_MUTABLE_STATUS_OPTIONS,
          };
        }
        if (fields.categoryId) {
          const catId =
            referenceId(task.categoryId) ?? (await resolveDefaultCategoryId());
          baselineValues[fields.categoryId] = catId;
        }
        if (fields.projectId) {
          baselineValues[fields.projectId] = currentAssignedProjectId;
        }
        if (fields.startDate) {
          baselineValues[fields.startDate] = toNullableIsoTimestamp(
            task.startDate,
          );
        }
        if (fields.dueDate) {
          baselineValues[fields.dueDate] = toNullableIsoTimestamp(task.dueDate);
        }
      } else if (formDef.purpose === "task.create") {
        baselineValues[fields.title!] = "";
        if (fields.description) baselineValues[fields.description] = "";
        if (fields.priority) {
          baselineValues[fields.priority] = "Medium";
          fieldOptionMap[fields.priority] = { options: PRIORITY_OPTIONS };
        }
        if (fields.categoryId) {
          baselineValues[fields.categoryId] = await resolveDefaultCategoryId();
        }
        if (fields.projectId) {
          baselineValues[fields.projectId] = null;
        }
        if (fields.startDate) baselineValues[fields.startDate] = null;
        if (fields.dueDate) baselineValues[fields.dueDate] = null;
      } else if (formDef.purpose === "project.edit") {
        const projectId = targetIdByForm.get(formKey);
        if (!projectId) {
          throw new Error(`Missing targetId for project.edit form ${formKey}`);
        }
        const project = await loadProject(projectId);
        if (fields.name) {
          baselineValues[fields.name] = String(project.name ?? "");
        }
        if (fields.description) {
          baselineValues[fields.description] = normalizeDescription(
            project.description,
          );
        }
        if (fields.color) {
          baselineValues[fields.color] =
            typeof project.color === "string"
              ? project.color.toUpperCase()
              : DEFAULT_PROJECT_COLOR;
        }
        if (fields.status) {
          baselineValues[fields.status] =
            project.status === "completed" ? "completed" : "active";
          fieldOptionMap[fields.status] = { options: PROJECT_STATUS_OPTIONS };
        }
      } else if (formDef.purpose === "project.create") {
        baselineValues[fields.name!] = "";
        if (fields.description) baselineValues[fields.description] = "";
        if (fields.color) baselineValues[fields.color] = DEFAULT_PROJECT_COLOR;
      } else if (formDef.purpose === "category.edit") {
        const categoryId = targetIdByForm.get(formKey);
        if (!categoryId) {
          throw new Error(`Missing targetId for category.edit form ${formKey}`);
        }
        const category = await loadCategory(categoryId);
        if (fields.name) {
          baselineValues[fields.name] = String(category.name ?? "");
        }
        if (fields.description) {
          baselineValues[fields.description] = normalizeDescription(
            category.description,
          );
        }
      } else {
        // category.create
        baselineValues[fields.name!] = "";
        if (fields.description) baselineValues[fields.description] = "";
      }

      // Validate ownership of reference initialValues before storing drafts
      if (
        formDef.initialValues &&
        Object.keys(formDef.initialValues).length > 0
      ) {
        if (
          fields.categoryId &&
          Object.prototype.hasOwnProperty.call(
            formDef.initialValues,
            fields.categoryId,
          )
        ) {
          const proposedCatId = formDef.initialValues[fields.categoryId];
          if (typeof proposedCatId === "string") {
            await validateOwnedCategoryId(proposedCatId);
          }
        }
        if (
          fields.projectId &&
          Object.prototype.hasOwnProperty.call(
            formDef.initialValues,
            fields.projectId,
          )
        ) {
          const proposedProjId = formDef.initialValues[fields.projectId];
          if (typeof proposedProjId === "string") {
            await validateOwnedProjectId(
              proposedProjId,
              currentAssignedProjectId,
            );
          }
        }
        formDrafts[formKey] = { ...formDef.initialValues };
      }

      // Prepare bounded owned reference options
      if (fields.categoryId) {
        const categories = await getOwnedCategories();
        const pinned = new Set<string>();
        const baseCat = baselineValues[fields.categoryId];
        const draftCat = formDrafts[formKey]?.[fields.categoryId];
        if (typeof baseCat === "string") pinned.add(baseCat);
        if (typeof draftCat === "string") pinned.add(draftCat);

        const items: ContextualSelectOption[] = categories
          .map((c) => ({
            value: referenceId(c._id),
            label: String(c.name ?? ""),
          }))
          .filter(
            (o): o is { value: string; label: string } =>
              typeof o.value === "string" && o.label.length > 0,
          );
        fieldOptionMap[fields.categoryId] = buildBoundedReferenceOptions(
          items,
          null,
          pinned,
        );
      }

      if (fields.projectId) {
        const projects = await getOwnedProjects();
        const pinned = new Set<string>();
        const baseProj = baselineValues[fields.projectId];
        const draftProj = formDrafts[formKey]?.[fields.projectId];
        if (typeof baseProj === "string") pinned.add(baseProj);
        if (typeof draftProj === "string") pinned.add(draftProj);

        const eligible = projects.filter((p) => {
          const pid = referenceId(p._id);
          if (!pid) return false;
          if (p.status === "completed") {
            return (
              formDef.purpose === "task.edit" &&
              currentAssignedProjectId === pid
            );
          }
          return true;
        });

        const items: ContextualSelectOption[] = eligible
          .map((p) => ({
            value: referenceId(p._id),
            label: String(p.name ?? ""),
          }))
          .filter(
            (o): o is { value: string; label: string } =>
              typeof o.value === "string" && o.label.length > 0,
          );

        fieldOptionMap[fields.projectId] = buildBoundedReferenceOptions(
          items,
          "No project",
          pinned,
        );
      }

      formBaselines[formKey] = {
        values: baselineValues,
        ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
      };

      if (Object.keys(fieldOptionMap).length > 0) {
        formOptions[formKey] = fieldOptionMap;
      }
    }

    const candidate: StoredContextualSurface = {
      catalogId: UI_INTERACTIVE_V3_CATALOG_ID,
      surfaceId,
      spec,
      actionBindings,
      formBaselines,
      formDrafts,
      ...(Object.keys(formOptions).length > 0 ? { formOptions } : {}),
    };

    const bounded = trimOptionsToFitPayloadLimit(candidate);
    return parseStoredContextualSurface(bounded);
  },

  compile(
    storedInput: StoredContextualSurface,
    resolutions?: ReadonlyMap<string, ContextualActionResolution>,
    options?: { executionDisabled?: boolean },
  ): ContextualSurfaceEnvelope {
    const stored = parseStoredContextualSurface(storedInput);
    const {
      spec,
      surfaceId,
      actionBindings,
      formBaselines,
      formDrafts,
      formOptions,
    } = stored;
    const resolutionHydrated = resolutions !== undefined;
    const executionDisabled = Boolean(options?.executionDisabled);

    const bindingsByKey = new Map<string, ContextualActionBinding>(
      actionBindings.map((b) => [b.key, b]),
    );
    const bindingByFormKey = new Map<string, ContextualActionBinding>();
    for (const binding of actionBindings) {
      if (binding.mode === "form") {
        bindingByFormKey.set(binding.formKey, binding);
      }
    }

    const fieldLookup = buildFieldRoleLookup(spec);

    const compiledComponents = spec.components.map((node) => {
      if (node.component === "Button") {
        const binding = bindingsByKey.get(node.actionKey);
        if (!binding) {
          throw new Error(
            `Missing contextual action binding for key ${node.actionKey}`,
          );
        }
        const compiled: CompiledContextualButtonComponent = {
          id: node.id,
          component: "Button",
          label: node.label,
          action: {
            event: {
              name: "dispatch",
              context: {
                actionId: binding.id,
                ...(binding.mode === "form"
                  ? { formKey: binding.formKey }
                  : {}),
              },
            },
          },
          actionState: {
            path: `/actionState/${node.actionKey}`,
          },
          actionRecovery: {
            path: `/actionRecovery/${node.actionKey}`,
          },
        };
        return compiled;
      }

      if (isControlNode(node)) {
        const meta = fieldLookup.get(node.formKey)?.get(node.fieldKey);
        if (!meta) {
          throw new Error(
            `Missing contextual form metadata for ${node.formKey}.${node.fieldKey}`,
          );
        }
        return compileControlNode(
          node,
          meta.purpose,
          meta.role,
          formOptions?.[node.formKey]?.[node.fieldKey],
        );
      }

      return compilePresentationNode(node as PresentationUiNode);
    });

    const formsModel: Record<string, { values: ContextualValues }> = {};
    const formStateModel: Record<
      string,
      {
        dirty: boolean;
        errors: Record<string, string>;
        baseline: ContextualValues;
        baseUpdatedAt?: string;
        proposed?: ContextualValues;
        frozen?: boolean;
        recoveryRequired?: boolean;
      }
    > = {};

    for (const formKey of Object.keys(spec.forms)) {
      const baseline = formBaselines[formKey];
      const proposed = formDrafts[formKey];
      const hasProposed = proposed && Object.keys(proposed).length > 0;

      const binding = bindingByFormKey.get(formKey);
      const resolution: ContextualActionResolution =
        resolutionHydrated && binding
          ? (resolutions.get(binding.id) ?? { status: "ready" })
          : { status: "ready" };

      const baseValues: ContextualValues = { ...baseline.values };
      let activeValues: ContextualValues = hasProposed
        ? { ...baseValues, ...proposed }
        : { ...baseValues };
      let frozen = false;
      let recoveryRequired = false;
      let errors: Record<string, string> = {};

      if (
        (resolution.status === "applying" ||
          resolution.status === "uncertain") &&
        resolution.frozen.values
      ) {
        activeValues = { ...baseValues, ...resolution.frozen.values };
        frozen = true;
      } else if (resolution.status === "rejected") {
        if (resolution.fieldErrors) errors = { ...resolution.fieldErrors };
        if (resolution.requiresBaselineRecovery) recoveryRequired = true;
      }

      const dirty = valuesDiffer(activeValues, baseValues);

      formsModel[formKey] = { values: activeValues };
      formStateModel[formKey] = {
        dirty,
        errors,
        baseline: baseValues,
        ...(baseline.baseUpdatedAt
          ? { baseUpdatedAt: baseline.baseUpdatedAt }
          : {}),
        ...(hasProposed ? { proposed: { ...proposed } } : {}),
        ...(frozen ? { frozen: true } : {}),
        ...(recoveryRequired ? { recoveryRequired: true } : {}),
      };
    }

    const actionState: Record<
      string,
      { status: string; disabled: boolean; reason?: string }
    > = {};
    const actionRecovery: Record<
      string,
      {
        resolutionHydrated: boolean;
        resolution: ContextualActionResolution;
        summary: ContextualActionSummary;
      }
    > = {};

    for (const binding of actionBindings) {
      const resolution: ContextualActionResolution = resolutionHydrated
        ? (resolutions.get(binding.id) ?? { status: "ready" })
        : { status: "ready" };

      actionRecovery[binding.key] = {
        resolutionHydrated,
        resolution,
        summary: binding.summary,
      };

      if (!resolutionHydrated) {
        actionState[binding.key] = {
          status: "unavailable",
          disabled: true,
        };
        continue;
      }

      if (executionDisabled && resolution.status !== "committed") {
        actionState[binding.key] = {
          status:
            resolution.status === "uncertain"
              ? "uncertain"
              : resolution.status === "applying"
                ? "pending"
                : "unavailable",
          disabled: true,
          reason: "Contextual actions are currently disabled.",
        };
        continue;
      }

      switch (resolution.status) {
        case "applying":
          actionState[binding.key] = {
            status: "pending",
            disabled: true,
          };
          break;
        case "uncertain":
          actionState[binding.key] = {
            status: "uncertain",
            disabled: true,
            ...(resolution.reason ? { reason: resolution.reason } : {}),
          };
          break;
        case "committed":
          actionState[binding.key] = {
            status: "succeeded",
            disabled: true,
          };
          break;
        case "rejected":
          actionState[binding.key] = {
            status: resolution.requiresBaselineRecovery ? "conflict" : "ready",
            disabled: Boolean(resolution.requiresBaselineRecovery),
            reason: resolution.message,
          };
          break;
        case "ready": {
          if (binding.mode === "form") {
            const formDef = spec.forms[binding.formKey];
            const missingOptions = hasEmptyRequiredReferenceSelect(
              binding.formKey,
              formDef,
              formOptions,
            );
            const isCreate = formDef.purpose.endsWith(".create");
            const isDirty = formStateModel[binding.formKey]?.dirty ?? false;
            actionState[binding.key] = {
              status: missingOptions ? "unavailable" : "ready",
              disabled: missingOptions || (!isCreate && !isDirty),
              ...(missingOptions
                ? { reason: "No valid options available" }
                : {}),
            };
          } else {
            actionState[binding.key] = {
              status: "ready",
              disabled: false,
            };
          }
          break;
        }
      }
    }

    const envelope = {
      text: spec.fallbackText,
      a2ui: {
        protocolVersion: "v0.9" as const,
        catalogId: UI_INTERACTIVE_V3_CATALOG_ID,
        surfaceId,
        messages: [
          {
            version: "v0.9" as const,
            createSurface: {
              surfaceId,
              catalogId: UI_INTERACTIVE_V3_CATALOG_ID,
            },
          },
          {
            version: "v0.9" as const,
            updateComponents: {
              surfaceId,
              components: compiledComponents,
            },
          },
          {
            version: "v0.9" as const,
            updateDataModel: {
              surfaceId,
              path: "/" as const,
              value: {
                display: spec.displayData,
                forms: formsModel,
                formState: formStateModel,
                actionState,
                actionRecovery,
              },
            },
          },
        ],
      },
    };

    return parseContextualSurfaceEnvelope(
      envelope,
    ) as ContextualSurfaceEnvelope;
  },
};
