import i18n from "@/shared/i18n";
import type { ValidationIssueDetail } from "@/shared/services/apiError";
import type {
  ContextualStepResult,
  ContextualValues,
} from "@/shared/types/A2UI/contextualUi";
import type { TaskDto } from "@/shared/types/A2UI/uiAction";
import type { Task } from "@/shared/types/domain";
import type { UiFormSessionValues } from "./uiFormSession";

export type FieldMetadata = {
  formKey: string;
  fieldKey: string;
  fieldRole?: string;
  purpose?: string;
  min?: number;
  max?: number;
  options?: Array<string | null>;
  disabledOptions?: Array<string | null>;
  maxLength?: number;
  nullable?: boolean;
};

const VALID_PRIORITIES = new Set(["Low", "Medium", "High"]);
const VALID_V2_STATUSES = new Set([
  "all",
  "pending",
  "in-progress",
  "completed",
  "given-up",
]);
const VALID_V3_TASK_STATUSES = new Set([
  "in-progress",
  "completed",
  "given-up",
]);
const VALID_PROJECT_STATUSES = new Set(["active", "completed"]);
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
const ISO_OFFSET_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function validateFormValues(
  values: UiFormSessionValues,
  fields: FieldMetadata[],
  formKey: string,
  invalidFields?: Record<string, boolean>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (field.formKey !== formKey) continue;
    const value = values[field.fieldKey];

    if (invalidFields?.[field.fieldKey]) {
      errors[field.fieldKey] = i18n.t(
        field.fieldRole === "startDate" || field.fieldRole === "dueDate"
          ? "agent:contextualInvalidDate"
          : field.fieldRole === "color"
            ? "agent:contextualInvalidColor"
            : "agent:uiFormFieldInvalid",
      );
      continue;
    }

    let valid = true;
    let errorKey = "agent:uiFormFieldInvalid";

    if (field.fieldRole === "title") {
      const maxLen = field.maxLength ?? 200;
      valid =
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= maxLen;
      if (!valid && String(value ?? "").trim() === "") {
        errorKey = "agent:uiFormTitleRequired";
      }
    } else if (field.fieldRole === "name") {
      const maxLen = field.maxLength ?? 100;
      valid =
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= maxLen;
    } else if (field.fieldRole === "description") {
      const maxLen =
        field.maxLength ?? (field.purpose?.startsWith("task.") ? 1000 : 500);
      valid =
        value === null ||
        value === undefined ||
        (typeof value === "string" && value.length <= maxLen);
    } else if (field.fieldRole === "search") {
      const maxLen = field.maxLength ?? 200;
      valid = typeof value === "string" && value.trim().length <= maxLen;
    } else if (field.fieldRole === "priority") {
      const allowed = field.options?.length
        ? new Set(field.options)
        : VALID_PRIORITIES;
      valid = typeof value === "string" && allowed.has(value);
    } else if (field.fieldRole === "status") {
      const disabledSet = new Set(field.disabledOptions ?? []);
      const allowed = field.options?.length
        ? new Set(field.options.filter((o) => !disabledSet.has(o)))
        : field.purpose?.startsWith("project.")
          ? VALID_PROJECT_STATUSES
          : field.purpose?.startsWith("task.")
            ? VALID_V3_TASK_STATUSES
            : VALID_V2_STATUSES;
      valid = typeof value === "string" && allowed.has(value);
    } else if (field.fieldRole === "categoryId") {
      const disabledSet = new Set(field.disabledOptions ?? []);
      const selectable = (field.options ?? []).filter(
        (o): o is string => typeof o === "string" && !disabledSet.has(o),
      );
      valid = typeof value === "string" && selectable.includes(value);
    } else if (field.fieldRole === "projectId") {
      const disabledSet = new Set(field.disabledOptions ?? []);
      const selectable = (field.options ?? []).filter(
        (o) => !disabledSet.has(o),
      );
      if (value === null) {
        valid = Boolean(field.nullable) || selectable.includes(null);
      } else {
        valid = typeof value === "string" && selectable.includes(value);
      }
    } else if (
      field.fieldRole === "startDate" ||
      field.fieldRole === "dueDate"
    ) {
      if (value === null) {
        valid = true;
      } else {
        valid =
          typeof value === "string" &&
          ISO_OFFSET_REGEX.test(value) &&
          !Number.isNaN(new Date(value).getTime());
        if (!valid) errorKey = "agent:contextualInvalidDate";
      }
    } else if (field.fieldRole === "color") {
      if (value === null || value === "") {
        valid = true;
      } else {
        valid = typeof value === "string" && HEX_COLOR_REGEX.test(value);
        if (!valid) errorKey = "agent:contextualInvalidColor";
      }
    } else if (field.fieldRole === "limit") {
      const min = field.min ?? 1;
      const max = field.max ?? 50;
      valid =
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= min &&
        value <= max;
    }

    if (!valid) {
      errors[field.fieldKey] = i18n.t(errorKey);
    }
  }
  return errors;
}

export function extractDeclaredFieldErrors(
  details: readonly ValidationIssueDetail[],
  fields: readonly FieldMetadata[],
  formKey: string,
  submittedValues: UiFormSessionValues,
): Record<string, string> {
  const declaredKeys = new Set(
    fields.filter((f) => f.formKey === formKey).map((f) => f.fieldKey),
  );
  const nextErrors: Record<string, string> = {};
  for (const detail of details) {
    if (!detail.fieldName.startsWith("values.")) continue;
    const fieldKey = detail.fieldName.slice("values.".length);
    if (
      !Object.hasOwn(submittedValues, fieldKey) ||
      (declaredKeys.size > 0 && !declaredKeys.has(fieldKey))
    ) {
      continue;
    }
    nextErrors[fieldKey] = detail.message;
  }
  return nextErrors;
}

export function findFirstInvalidFieldKey(
  fields: readonly FieldMetadata[],
  formKey: string,
  errors: Record<string, string>,
): string | undefined {
  for (const field of fields) {
    if (field.formKey === formKey && Object.hasOwn(errors, field.fieldKey)) {
      return field.fieldKey;
    }
  }
  return Object.keys(errors)[0];
}

export function buildBaselineFromTask(
  currentBaseline: UiFormSessionValues,
  fields: readonly FieldMetadata[],
  formKey: string,
  task: Pick<TaskDto, "title" | "priority">,
): UiFormSessionValues {
  const next: UiFormSessionValues = { ...currentBaseline };
  for (const field of fields) {
    if (field.formKey !== formKey) continue;
    if (field.fieldRole === "title") {
      next[field.fieldKey] = task.title;
    } else if (field.fieldRole === "priority") {
      next[field.fieldKey] = task.priority;
    }
  }
  return next;
}

const extractRefId = (ref: unknown): string | null => {
  if (!ref) return null;
  if (typeof ref === "string") return ref;
  if (typeof ref === "object" && ref !== null) {
    const rec = ref as { id?: unknown; _id?: unknown };
    if (typeof rec.id === "string") return rec.id;
    if (typeof rec._id === "string") return rec._id;
  }
  return null;
};

export function buildContextualBaselineFromTask(
  currentBaseline: UiFormSessionValues,
  fields: readonly FieldMetadata[],
  formKey: string,
  task: Task | TaskDto,
): ContextualValues {
  const next: ContextualValues = {};
  for (const [key, val] of Object.entries(currentBaseline)) {
    next[key] = typeof val === "string" || val === null ? val : String(val);
  }
  const t = task as Task & Partial<TaskDto>;
  for (const field of fields) {
    if (field.formKey !== formKey) continue;
    switch (field.fieldRole) {
      case "title":
        next[field.fieldKey] = t.title ?? "";
        break;
      case "description":
        next[field.fieldKey] = t.description ?? "";
        break;
      case "priority":
        next[field.fieldKey] = t.priority ?? "Medium";
        break;
      case "status":
        next[field.fieldKey] = t.status ?? "pending";
        break;
      case "categoryId":
        next[field.fieldKey] = extractRefId(t.categoryId);
        break;
      case "projectId":
        next[field.fieldKey] = extractRefId(t.projectId);
        break;
      case "startDate":
        next[field.fieldKey] = t.startDate ?? null;
        break;
      case "dueDate":
        next[field.fieldKey] = t.dueDate ?? null;
        break;
    }
  }
  return next;
}

export function buildContextualBaselineFromStepResult(
  currentBaseline: UiFormSessionValues,
  fields: readonly FieldMetadata[],
  formKey: string,
  step: ContextualStepResult,
): { baseline: ContextualValues; baseUpdatedAt?: string } {
  if (step.action === "task.create" || step.action === "task.update") {
    return {
      baseline: buildContextualBaselineFromTask(
        currentBaseline,
        fields,
        formKey,
        step.resource,
      ),
      baseUpdatedAt: step.resource.updatedAt,
    };
  }

  const next: ContextualValues = {};
  for (const [key, val] of Object.entries(currentBaseline)) {
    next[key] = typeof val === "string" || val === null ? val : String(val);
  }

  if (step.action === "project.create" || step.action === "project.update") {
    for (const field of fields) {
      if (field.formKey !== formKey) continue;
      switch (field.fieldRole) {
        case "name":
          next[field.fieldKey] = step.resource.name;
          break;
        case "description":
          next[field.fieldKey] = step.resource.description ?? "";
          break;
        case "color":
          next[field.fieldKey] = step.resource.color;
          break;
        case "status":
          next[field.fieldKey] = step.resource.status;
          break;
      }
    }
    return { baseline: next };
  }

  if (step.action === "category.create" || step.action === "category.update") {
    for (const field of fields) {
      if (field.formKey !== formKey) continue;
      switch (field.fieldRole) {
        case "name":
          next[field.fieldKey] = step.resource.name;
          break;
        case "description":
          next[field.fieldKey] = step.resource.description ?? "";
          break;
      }
    }
    return { baseline: next };
  }

  return { baseline: next };
}
