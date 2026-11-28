import i18n from "@/shared/i18n";
import type { ValidationIssueDetail } from "@/shared/services/apiError";
import type { TaskDto } from "@/shared/types/A2UI/uiAction";
import type { FormValues } from "@/shared/types/A2UI/uiForm";

export type FieldMetadata = {
  formKey: string;
  fieldKey: string;
  fieldRole?: string;
  min?: number;
  max?: number;
  options?: string[];
  maxLength?: number;
};

const VALID_PRIORITIES = new Set(["Low", "Medium", "High"]);
const VALID_STATUSES = new Set([
  "all",
  "pending",
  "in-progress",
  "completed",
  "given-up",
]);

export function validateFormValues(
  values: FormValues,
  fields: FieldMetadata[],
  formKey: string,
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (field.formKey !== formKey) continue;
    const value = values[field.fieldKey];
    let valid = true;

    if (field.fieldRole === "title") {
      const maxLen = field.maxLength ?? 200;
      valid =
        typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= maxLen;
    } else if (field.fieldRole === "search") {
      const maxLen = field.maxLength ?? 200;
      valid = typeof value === "string" && value.trim().length <= maxLen;
    } else if (field.fieldRole === "priority") {
      const allowed = field.options?.length
        ? new Set(field.options)
        : VALID_PRIORITIES;
      valid = typeof value === "string" && allowed.has(value);
    } else if (field.fieldRole === "status") {
      const allowed = field.options?.length
        ? new Set(field.options)
        : VALID_STATUSES;
      valid = typeof value === "string" && allowed.has(value);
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
      errors[field.fieldKey] = i18n.t(
        field.fieldRole === "title" && String(value ?? "").trim() === ""
          ? "agent:uiFormTitleRequired"
          : "agent:uiFormFieldInvalid",
      );
    }
  }
  return errors;
}

export function extractDeclaredFieldErrors(
  details: readonly ValidationIssueDetail[],
  fields: readonly FieldMetadata[],
  formKey: string,
  submittedValues: FormValues,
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
  currentBaseline: FormValues,
  fields: readonly FieldMetadata[],
  formKey: string,
  task: Pick<TaskDto, "title" | "priority">,
): FormValues {
  const next: FormValues = { ...currentBaseline };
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
