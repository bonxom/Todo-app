import { z } from "zod";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionResolution,
  type ContextualActionResult,
} from "@/shared/types/A2UI/contextualUi";
import type { SurfacePayload } from "./catalogRegistry";
import {
  UI_COMPOSITION_LIMITS,
  compiledPresentationComponentSchemas,
  displayDataSchema,
  isValidKeyName,
  keySchema,
  validateDisplayBindings,
  validateSurfaceTree,
} from "./compositionSchema";
import {
  UI_INTERACTIVE_LIMITS,
  actionStatePathSchema,
  extractActionStateKey,
} from "./interactiveSchema";

export const UI_CONTEXTUAL_LIMITS = {
  MAX_FORMS: 4,
  MAX_FIELDS_PER_FORM: 8,
  MAX_ACTIONS: 10,
  MAX_COMPONENTS: 100,
  MAX_PAYLOAD_BYTES: 128 * 1024,
  MAX_REFERENCE_OPTIONS: 1000,
} as const;

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const objectIdSchema = z.string().regex(OBJECT_ID_REGEX);
const isoDatetimeSchema = z.string().datetime({ offset: true });
const isoUtcDatetimeSchema = z.string().datetime();

const safeKeySchema = keySchema;

const CONTEXTUAL_VALUE_PATH_REGEX =
  /^\/forms\/([A-Za-z][A-Za-z0-9_]{0,63})\/values\/([A-Za-z][A-Za-z0-9_]{0,63})$/;
const CONTEXTUAL_ERROR_PATH_REGEX =
  /^\/formState\/([A-Za-z][A-Za-z0-9_]{0,63})\/errors\/([A-Za-z][A-Za-z0-9_]{0,63})$/;
const ACTION_RECOVERY_PATH_REGEX =
  /^\/actionRecovery\/([A-Za-z][A-Za-z0-9_]{0,63})$/;

export function extractActionRecoveryKey(path: string): string | null {
  const m = ACTION_RECOVERY_PATH_REGEX.exec(path);
  if (!m) return null;
  return isValidKeyName(m[1]) ? m[1] : null;
}

export const contextualValuePathSchema = z.string().refine((v) => {
  const m = CONTEXTUAL_VALUE_PATH_REGEX.exec(v);
  return Boolean(m && isValidKeyName(m[1]) && isValidKeyName(m[2]));
}, "Form value path must match /forms/<formKey>/values/<fieldKey>");

export const contextualErrorPathSchema = z.string().refine((v) => {
  const m = CONTEXTUAL_ERROR_PATH_REGEX.exec(v);
  return Boolean(m && isValidKeyName(m[1]) && isValidKeyName(m[2]));
}, "Form error path must match /formState/<formKey>/errors/<fieldKey>");

export const actionRecoveryPathSchema = z
  .string()
  .refine(
    (v) => extractActionRecoveryKey(v) !== null,
    "Action recovery path must match /actionRecovery/<key>",
  );

export const contextualValueSchema = z.union([z.string().max(1000), z.null()]);
export const contextualValuesSchema = z.record(
  safeKeySchema,
  contextualValueSchema,
);

export const contextualActionNameSchema = z.enum([
  "task.create",
  "task.update",
  "task.delete",
  "project.create",
  "project.update",
  "project.delete",
  "category.create",
  "category.update",
  "category.delete",
]);

export const contextualFieldRoleSchema = z.enum([
  "title",
  "name",
  "description",
  "priority",
  "status",
  "categoryId",
  "projectId",
  "startDate",
  "dueDate",
  "color",
]);

export const contextualPurposeSchema = z.enum([
  "task.edit",
  "task.create",
  "project.edit",
  "project.create",
  "category.edit",
  "category.create",
]);

export const contextualSelectOptionSchema = z
  .object({
    value: z.union([z.string().min(1).max(64), z.null()]),
    label: z.string().trim().min(1).max(120),
    disabled: z.boolean().optional(),
  })
  .strict();

export const contextualActionSummarySchema = z
  .object({
    operation: contextualActionNameSchema,
    resourceKind: z.enum(["task", "project", "category"]),
    targetLabel: z.string().trim().min(1).max(200).optional(),
    fields: z.array(contextualFieldRoleSchema).max(8).optional(),
    fixedChanges: contextualValuesSchema.optional(),
    defaults: z.array(z.string().trim().min(1).max(120)).max(8).optional(),
    consequence: z
      .enum(["task.delete", "project.delete", "category.delete"])
      .optional(),
  })
  .strict();

export const contextualTaskDtoSchema = z
  .object({
    id: objectIdSchema,
    title: z.string(),
    description: z.string().nullable(),
    status: z.enum(["pending", "in-progress", "completed", "given-up"]),
    priority: z.enum(["Low", "Medium", "High"]),
    categoryId: objectIdSchema.nullable(),
    projectId: objectIdSchema.nullable(),
    startDate: isoUtcDatetimeSchema.nullable(),
    dueDate: isoUtcDatetimeSchema.nullable(),
    completedAt: isoUtcDatetimeSchema.nullable(),
    createdAt: isoUtcDatetimeSchema,
    updatedAt: isoUtcDatetimeSchema,
  })
  .strict();

export const contextualProjectDtoSchema = z
  .object({
    id: objectIdSchema,
    name: z.string(),
    description: z.string().nullable(),
    color: z.string(),
    status: z.enum(["active", "completed"]),
  })
  .strict();

export const contextualCategoryDtoSchema = z
  .object({
    id: objectIdSchema,
    name: z.string(),
    description: z.string().nullable(),
  })
  .strict();

const contextualStepResultSchema = z.union([
  z
    .object({
      key: z.literal("action"),
      action: z.enum(["task.create", "task.update"]),
      resource: contextualTaskDtoSchema,
    })
    .strict(),
  z
    .object({
      key: z.literal("action"),
      action: z.literal("task.delete"),
      resource: contextualTaskDtoSchema,
      deleted: z.literal(true),
    })
    .strict(),
  z
    .object({
      key: z.literal("action"),
      action: z.enum(["project.create", "project.update"]),
      resource: contextualProjectDtoSchema,
    })
    .strict(),
  z
    .object({
      key: z.literal("action"),
      action: z.literal("project.delete"),
      resource: contextualProjectDtoSchema,
      deleted: z.literal(true),
    })
    .strict(),
  z
    .object({
      key: z.literal("action"),
      action: z.enum(["category.create", "category.update"]),
      resource: contextualCategoryDtoSchema,
    })
    .strict(),
  z
    .object({
      key: z.literal("action"),
      action: z.literal("category.delete"),
      resource: contextualCategoryDtoSchema,
      deleted: z.literal(true),
    })
    .strict(),
]);

export const contextualActionResultSchema: z.ZodType<ContextualActionResult> = z
  .object({
    requestId: z.string().uuid(),
    actionId: z.string().uuid(),
    kind: contextualActionNameSchema,
    result: z
      .object({
        outcome: z.literal("succeeded"),
        results: z.tuple([contextualStepResultSchema]),
      })
      .strict(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (val.result.results[0].action !== val.kind) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["result", "results", 0, "action"],
        message: "Result step action does not match kind",
      });
    }
  });

export const contextualFrozenSubmissionSchema = z
  .object({
    requestId: z.string().uuid(),
    values: contextualValuesSchema.optional(),
    baseUpdatedAt: isoDatetimeSchema.optional(),
  })
  .strict();

export const contextualActionResolutionSchema: z.ZodType<ContextualActionResolution> =
  z.discriminatedUnion("status", [
    z.object({ status: z.literal("ready") }).strict(),
    z
      .object({
        status: z.literal("applying"),
        frozen: contextualFrozenSubmissionSchema,
      })
      .strict(),
    z
      .object({
        status: z.literal("uncertain"),
        frozen: contextualFrozenSubmissionSchema,
        reason: z.string().trim().min(1).max(300).optional(),
      })
      .strict(),
    z
      .object({
        status: z.literal("committed"),
        result: contextualActionResultSchema,
        committedAt: isoDatetimeSchema,
      })
      .strict(),
    z
      .object({
        status: z.literal("rejected"),
        requestId: z.string().uuid(),
        code: z.string().trim().min(1).max(64),
        message: z.string().trim().min(1).max(300),
        fieldErrors: z.record(safeKeySchema, z.string().max(300)).optional(),
        requiresBaselineRecovery: z.boolean().optional(),
      })
      .strict(),
  ]);

const controlLabelSchema = z.string().trim().min(1).max(120);

export const compiledContextualButtonPropertiesSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .refine((v) => v.trim().length > 0, "Button label must not be blank"),
    action: z
      .object({
        event: z
          .object({
            name: z.literal("dispatch"),
            context: z
              .object({
                actionId: z.string().uuid(),
                formKey: safeKeySchema.optional(),
              })
              .strict(),
          })
          .strict(),
      })
      .strict(),
    actionState: z.object({ path: actionStatePathSchema }).strict(),
    actionRecovery: z.object({ path: actionRecoveryPathSchema }).strict(),
  })
  .strict();

export const compiledContextualInputPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeKeySchema,
    fieldKey: safeKeySchema,
    purpose: contextualPurposeSchema,
    fieldRole: z.enum(["title", "name"]),
    value: z.object({ path: contextualValuePathSchema }).strict(),
    error: z.object({ path: contextualErrorPathSchema }).strict(),
    rules: z
      .object({
        required: z.literal(true),
        minLength: z.literal(1),
        maxLength: z.union([z.literal(100), z.literal(200)]),
      })
      .strict(),
  })
  .strict();

export const compiledContextualTextareaPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeKeySchema,
    fieldKey: safeKeySchema,
    purpose: contextualPurposeSchema,
    fieldRole: z.literal("description"),
    value: z.object({ path: contextualValuePathSchema }).strict(),
    error: z.object({ path: contextualErrorPathSchema }).strict(),
    rules: z
      .object({
        required: z.literal(false),
        maxLength: z.union([z.literal(500), z.literal(1000)]),
      })
      .strict(),
  })
  .strict();

export const compiledContextualSelectPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeKeySchema,
    fieldKey: safeKeySchema,
    purpose: contextualPurposeSchema,
    fieldRole: z.enum(["priority", "status", "categoryId", "projectId"]),
    value: z.object({ path: contextualValuePathSchema }).strict(),
    error: z.object({ path: contextualErrorPathSchema }).strict(),
    options: z
      .array(contextualSelectOptionSchema)
      .max(UI_CONTEXTUAL_LIMITS.MAX_REFERENCE_OPTIONS + 1),
    nullable: z.boolean().optional(),
    truncated: z.boolean().optional(),
  })
  .strict();

export const compiledContextualRadioGroupPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeKeySchema,
    fieldKey: safeKeySchema,
    purpose: contextualPurposeSchema,
    fieldRole: z.enum(["priority", "status"]),
    value: z.object({ path: contextualValuePathSchema }).strict(),
    error: z.object({ path: contextualErrorPathSchema }).strict(),
    options: z.array(contextualSelectOptionSchema).min(1).max(8),
  })
  .strict();

export const compiledContextualDateTimeInputPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeKeySchema,
    fieldKey: safeKeySchema,
    purpose: z.enum(["task.edit", "task.create"]),
    fieldRole: z.enum(["startDate", "dueDate"]),
    value: z.object({ path: contextualValuePathSchema }).strict(),
    error: z.object({ path: contextualErrorPathSchema }).strict(),
    nullable: z.literal(true),
  })
  .strict();

export const compiledContextualColorInputPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeKeySchema,
    fieldKey: safeKeySchema,
    purpose: z.enum(["project.edit", "project.create"]),
    fieldRole: z.literal("color"),
    value: z.object({ path: contextualValuePathSchema }).strict(),
    error: z.object({ path: contextualErrorPathSchema }).strict(),
    rules: z
      .object({
        required: z.literal(false),
        pattern: z.literal("^#[0-9A-Fa-f]{6}$"),
      })
      .strict(),
  })
  .strict();

export const compiledContextualComponentSchema = z.discriminatedUnion(
  "component",
  [
    compiledContextualButtonPropertiesSchema.extend({
      id: safeKeySchema,
      component: z.literal("Button"),
    }),
    compiledContextualInputPropertiesSchema.extend({
      id: safeKeySchema,
      component: z.literal("Input"),
    }),
    compiledContextualTextareaPropertiesSchema.extend({
      id: safeKeySchema,
      component: z.literal("Textarea"),
    }),
    compiledContextualSelectPropertiesSchema.extend({
      id: safeKeySchema,
      component: z.literal("Select"),
    }),
    compiledContextualRadioGroupPropertiesSchema.extend({
      id: safeKeySchema,
      component: z.literal("RadioGroup"),
    }),
    compiledContextualDateTimeInputPropertiesSchema.extend({
      id: safeKeySchema,
      component: z.literal("DateTimeInput"),
    }),
    compiledContextualColorInputPropertiesSchema.extend({
      id: safeKeySchema,
      component: z.literal("ColorInput"),
    }),
    ...compiledPresentationComponentSchemas,
  ],
);

export const contextualActionStateEntrySchema = z
  .object({
    status: z.enum([
      "loading",
      "ready",
      "pending",
      "uncertain",
      "succeeded",
      "unavailable",
      "conflict",
    ]),
    disabled: z.boolean(),
    reason: z.string().optional(),
  })
  .strict();

export const contextualActionRecoveryEntrySchema = z
  .object({
    resolutionHydrated: z.boolean(),
    resolution: contextualActionResolutionSchema,
    summary: contextualActionSummarySchema,
  })
  .strict();

export const contextualDataModelSchema = z
  .object({
    display: displayDataSchema,
    forms: z.record(
      safeKeySchema,
      z
        .object({
          values: contextualValuesSchema,
        })
        .strict(),
    ),
    formState: z.record(
      safeKeySchema,
      z
        .object({
          dirty: z.boolean(),
          errors: z.record(safeKeySchema, z.string()),
          baseline: contextualValuesSchema,
          baseUpdatedAt: isoDatetimeSchema.optional(),
          proposed: contextualValuesSchema.optional(),
          frozen: z.boolean().optional(),
          recoveryRequired: z.boolean().optional(),
        })
        .strict(),
    ),
    actionState: z.record(safeKeySchema, contextualActionStateEntrySchema),
    actionRecovery: z.record(
      safeKeySchema,
      contextualActionRecoveryEntrySchema,
    ),
  })
  .strict();

export function parseContextualActionResult(
  input: unknown,
): ContextualActionResult {
  return contextualActionResultSchema.parse(input);
}

export function parseContextualActionResolution(
  input: unknown,
): ContextualActionResolution {
  return contextualActionResolutionSchema.parse(input);
}

export function validateContextualPayload(payload: SurfacePayload): void {
  if (payload.catalogId !== UI_INTERACTIVE_V3_CATALOG_ID) {
    throw new Error(
      "Unexpected catalogId for interactive v3 contextual surface",
    );
  }
  const [createMsg, componentsMsg, dataMsg, ...extra] = payload.messages;
  if (!createMsg || !componentsMsg || !dataMsg || extra.length > 0) {
    throw new Error(
      "Contextual surface requires createSurface, updateComponents, updateDataModel",
    );
  }
  if (
    !("createSurface" in createMsg) ||
    !("updateComponents" in componentsMsg) ||
    !("updateDataModel" in dataMsg)
  ) {
    throw new Error("Invalid contextual surface message sequence");
  }

  const rawComponents = (
    componentsMsg.updateComponents as { components?: unknown }
  )?.components;
  if (!Array.isArray(rawComponents)) {
    throw new Error("Missing updateComponents.components array");
  }

  const parsedComponents = rawComponents.map((comp) =>
    compiledContextualComponentSchema.parse(comp),
  );
  if (parsedComponents.length > UI_COMPOSITION_LIMITS.MAX_COMPONENTS) {
    throw new Error("Component count exceeds limit");
  }

  validateSurfaceTree(
    parsedComponents as unknown as Parameters<typeof validateSurfaceTree>[0],
  );

  const dataValue = (dataMsg.updateDataModel as { value?: unknown })?.value;
  const parsedData = contextualDataModelSchema.parse(dataValue);

  validateDisplayBindings(
    parsedComponents as unknown as Parameters<
      typeof validateDisplayBindings
    >[0],
    parsedData.display,
  );

  const actionKeys = Object.keys(parsedData.actionState);
  if (
    actionKeys.length === 0 ||
    actionKeys.length > UI_INTERACTIVE_LIMITS.MAX_ACTIONS
  ) {
    throw new Error("Invalid actionState count");
  }
  if (Object.keys(parsedData.forms).length > UI_CONTEXTUAL_LIMITS.MAX_FORMS) {
    throw new Error("Form count exceeds limit");
  }

  for (const node of parsedComponents) {
    if (node.component === "Button") {
      const actionKey = extractActionStateKey(node.actionState.path);
      const recoveryKey = extractActionRecoveryKey(node.actionRecovery.path);
      if (
        !actionKey ||
        !recoveryKey ||
        actionKey !== recoveryKey ||
        !Object.prototype.hasOwnProperty.call(
          parsedData.actionState,
          actionKey,
        ) ||
        !Object.prototype.hasOwnProperty.call(
          parsedData.actionRecovery,
          recoveryKey,
        )
      ) {
        throw new Error(
          `Missing or mismatched actionState/actionRecovery for button ${node.id}`,
        );
      }
      if (
        node.action.event.context.formKey !== undefined &&
        !Object.prototype.hasOwnProperty.call(
          parsedData.forms,
          node.action.event.context.formKey,
        )
      ) {
        throw new Error(`Button ${node.id} references unknown formKey`);
      }
    } else if (
      node.component === "Input" ||
      node.component === "Textarea" ||
      node.component === "Select" ||
      node.component === "RadioGroup" ||
      node.component === "DateTimeInput" ||
      node.component === "ColorInput"
    ) {
      const formEntry = parsedData.forms[node.formKey];
      const stateEntry = parsedData.formState[node.formKey];
      if (
        !formEntry ||
        !Object.prototype.hasOwnProperty.call(formEntry.values, node.fieldKey)
      ) {
        throw new Error(
          `Missing form value for ${node.formKey}.${node.fieldKey}`,
        );
      }
      if (
        !stateEntry ||
        !Object.prototype.hasOwnProperty.call(
          stateEntry.baseline,
          node.fieldKey,
        )
      ) {
        throw new Error(
          `Missing formState baseline for ${node.formKey}.${node.fieldKey}`,
        );
      }
    }
  }
}
