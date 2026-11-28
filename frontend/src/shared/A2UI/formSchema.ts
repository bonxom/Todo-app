import { z } from "zod";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "@/shared/types/A2UI/uiForm";
import type { SurfacePayload } from "./catalogRegistry";
import {
  UI_COMPOSITION_LIMITS,
  compiledPresentationComponentSchemas,
  displayDataSchema,
  isValidKeyName,
  keySchema,
  tableColumnSchema,
  validateDisplayBindings,
  validateSurfaceTree,
} from "./compositionSchema";
import {
  UI_INTERACTIVE_LIMITS,
  actionStatePathSchema,
  extractActionStateKey,
} from "./interactiveSchema";

const safeKeySchema = keySchema;
const FORM_KEY_REGEX = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const safeFormKeySchema = z
  .string()
  .refine(
    (v) => FORM_KEY_REGEX.test(v) && isValidKeyName(v),
    "Invalid form or field key name",
  );

const RESULTS_PATH_REGEX = /^\/results\/([A-Za-z][A-Za-z0-9_-]{0,63})$/;
const FORM_VALUE_PATH_REGEX =
  /^\/forms\/([A-Za-z][A-Za-z0-9_-]{0,63})\/values\/([A-Za-z][A-Za-z0-9_-]{0,63})$/;
const FORM_ERROR_PATH_REGEX =
  /^\/formState\/([A-Za-z][A-Za-z0-9_-]{0,63})\/errors\/([A-Za-z][A-Za-z0-9_-]{0,63})$/;

export function extractResultsKey(path: string): string | null {
  const m = RESULTS_PATH_REGEX.exec(path);
  if (!m) return null;
  return isValidKeyName(m[1]) ? m[1] : null;
}

export const resultsPathSchema = z
  .string()
  .refine(
    (v) => extractResultsKey(v) !== null,
    "Results path must match /results/<key>",
  );

export const formValuePathSchema = z.string().refine((v) => {
  const m = FORM_VALUE_PATH_REGEX.exec(v);
  return Boolean(m && isValidKeyName(m[1]) && isValidKeyName(m[2]));
}, "Form value path must match /forms/<formKey>/values/<fieldKey>");

export const formErrorPathSchema = z.string().refine((v) => {
  const m = FORM_ERROR_PATH_REGEX.exec(v);
  return Boolean(m && isValidKeyName(m[1]) && isValidKeyName(m[2]));
}, "Form error path must match /formState/<formKey>/errors/<fieldKey>");

export const formButtonActionSchema = z
  .object({
    event: z
      .object({
        name: z.literal("dispatch"),
        context: z
          .object({
            actionId: z.string().uuid(),
            formKey: safeFormKeySchema,
          })
          .strict(),
      })
      .strict(),
  })
  .strict();

export const compiledFormButtonPropertiesSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1)
      .max(120)
      .refine((v) => v.trim().length > 0, "Button label must not be blank"),
    action: formButtonActionSchema,
    actionState: z
      .object({
        path: actionStatePathSchema,
      })
      .strict(),
  })
  .strict();

const controlLabelSchema = z.string().trim().min(1).max(120);

export const compiledFormInputPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeFormKeySchema,
    fieldKey: safeFormKeySchema,
    purpose: z.enum(["task.edit", "tasks.preview"]),
    fieldRole: z.enum(["title", "search"]),
    value: z.object({ path: formValuePathSchema }).strict(),
    error: z.object({ path: formErrorPathSchema }).strict(),
    rules: z
      .object({
        required: z.boolean().optional(),
        minLength: z.number().int().min(0).optional(),
        maxLength: z.number().int().min(1).max(500),
      })
      .strict(),
  })
  .strict();

export const compiledFormSelectPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeFormKeySchema,
    fieldKey: safeFormKeySchema,
    purpose: z.enum(["task.edit", "tasks.preview"]),
    fieldRole: z.enum(["priority", "status"]),
    value: z.object({ path: formValuePathSchema }).strict(),
    error: z.object({ path: formErrorPathSchema }).strict(),
    options: z
      .array(
        z
          .object({
            value: z.string().min(1).max(64),
            label: z.string().min(1).max(64),
          })
          .strict(),
      )
      .min(1)
      .max(16),
  })
  .strict();

export const compiledFormSliderPropertiesSchema = z
  .object({
    label: controlLabelSchema,
    formKey: safeFormKeySchema,
    fieldKey: safeFormKeySchema,
    purpose: z.literal("tasks.preview"),
    fieldRole: z.literal("limit"),
    value: z.object({ path: formValuePathSchema }).strict(),
    error: z.object({ path: formErrorPathSchema }).strict(),
    min: z.number().int().min(1),
    max: z.number().int().min(1),
    step: z.number().int().min(1),
  })
  .strict();

const v2TableRowsPathSchema = z.union([
  z.string().regex(/^\/display\/[A-Za-z][A-Za-z0-9_]{0,63}$/),
  resultsPathSchema,
]);

const compiledV2TableSchema = z
  .object({
    id: safeKeySchema,
    component: z.literal("Table"),
    columns: z
      .array(tableColumnSchema)
      .min(1)
      .max(UI_COMPOSITION_LIMITS.MAX_TABLE_COLUMNS),
    rows: z.object({ path: v2TableRowsPathSchema }).strict(),
  })
  .strict();

const compiledPresentationWithoutTable =
  compiledPresentationComponentSchemas.filter(
    (s) => s.shape.component.value !== "Table",
  );

const compiledFormComponentSchema = z.discriminatedUnion("component", [
  compiledV2TableSchema,
  compiledFormButtonPropertiesSchema.extend({
    id: safeKeySchema,
    component: z.literal("Button"),
  }),
  compiledFormInputPropertiesSchema.extend({
    id: safeKeySchema,
    component: z.literal("Input"),
  }),
  compiledFormSelectPropertiesSchema.extend({
    id: safeKeySchema,
    component: z.literal("Select"),
  }),
  compiledFormSliderPropertiesSchema.extend({
    id: safeKeySchema,
    component: z.literal("Slider"),
  }),
  ...compiledPresentationWithoutTable,
]);

export const formActionStateEntrySchema = z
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

export const formDataModelSchema = z
  .object({
    display: displayDataSchema,
    forms: z.record(
      safeFormKeySchema,
      z
        .object({
          values: z.record(
            safeFormKeySchema,
            z.union([z.string().max(500), z.number().finite()]),
          ),
        })
        .strict(),
    ),
    formState: z.record(
      safeFormKeySchema,
      z
        .object({
          dirty: z.boolean(),
          errors: z.record(safeFormKeySchema, z.string()),
          baseUpdatedAt: z.string().optional(),
          frozen: z.boolean().optional(),
        })
        .strict(),
    ),
    actionState: z.record(safeFormKeySchema, formActionStateEntrySchema),
    results: z.record(
      safeFormKeySchema,
      z.array(
        z.record(
          z.string(),
          z.union([z.string(), z.number(), z.boolean(), z.null()]),
        ),
      ),
    ),
  })
  .strict();

export function validateFormPayload(payload: SurfacePayload): void {
  if (payload.catalogId !== UI_INTERACTIVE_V2_CATALOG_ID) {
    throw new Error("Unexpected catalogId for interactive v2 form surface");
  }
  const [createMsg, componentsMsg, dataMsg, ...extra] = payload.messages;
  if (!createMsg || !componentsMsg || !dataMsg || extra.length > 0) {
    throw new Error(
      "Form surface requires createSurface, updateComponents, updateDataModel",
    );
  }
  if (
    !("createSurface" in createMsg) ||
    !("updateComponents" in componentsMsg) ||
    !("updateDataModel" in dataMsg)
  ) {
    throw new Error("Invalid form surface message sequence");
  }

  const rawComponents = (
    componentsMsg.updateComponents as { components?: unknown }
  )?.components;
  if (!Array.isArray(rawComponents)) {
    throw new Error("Missing updateComponents.components array");
  }

  const parsedComponents = rawComponents.map((comp) =>
    compiledFormComponentSchema.parse(comp),
  );
  if (parsedComponents.length > UI_COMPOSITION_LIMITS.MAX_COMPONENTS) {
    throw new Error("Component count exceeds limit");
  }

  validateSurfaceTree(
    parsedComponents as unknown as Parameters<typeof validateSurfaceTree>[0],
  );

  const dataValue = (dataMsg.updateDataModel as { value?: unknown })?.value;
  const parsedData = formDataModelSchema.parse(dataValue);

  const presentationForDisplayCheck = parsedComponents.filter(
    (c) => c.component !== "Table" || c.rows.path.startsWith("/display/"),
  );
  validateDisplayBindings(
    presentationForDisplayCheck as unknown as Parameters<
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

  for (const node of parsedComponents) {
    if (node.component === "Button") {
      const actionKey = extractActionStateKey(node.actionState.path);
      if (
        !actionKey ||
        !Object.prototype.hasOwnProperty.call(parsedData.actionState, actionKey)
      ) {
        throw new Error(`Missing actionState key for button ${node.id}`);
      }
      if (
        !Object.prototype.hasOwnProperty.call(
          parsedData.forms,
          node.action.event.context.formKey,
        )
      ) {
        throw new Error(`Button ${node.id} references unknown formKey`);
      }
    } else if (
      node.component === "Input" ||
      node.component === "Select" ||
      node.component === "Slider"
    ) {
      const formEntry = parsedData.forms[node.formKey];
      if (
        !formEntry ||
        !Object.prototype.hasOwnProperty.call(formEntry.values, node.fieldKey)
      ) {
        throw new Error(
          `Missing form value seed for ${node.formKey}.${node.fieldKey}`,
        );
      }
      if (
        !Object.prototype.hasOwnProperty.call(
          parsedData.formState,
          node.formKey,
        )
      ) {
        throw new Error(`Missing formState for ${node.formKey}`);
      }
    } else if (
      node.component === "Table" &&
      node.rows.path.startsWith("/results/")
    ) {
      const resultKey = extractResultsKey(node.rows.path);
      if (
        !resultKey ||
        !Object.prototype.hasOwnProperty.call(parsedData.results, resultKey)
      ) {
        throw new Error(`Missing results key for table ${node.id}`);
      }
    }
  }
}
