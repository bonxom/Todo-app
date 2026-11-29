import { z } from "zod";
import { UI_COMPOSITION_CATALOG_ID } from "../../types/A2UI/IUiSurface.js";
import {
  UI_FORM_LIMITS,
  UI_INTERACTIVE_V2_CATALOG_ID,
  type FormActionBinding,
  type FormActionSpec,
  type FormComponentNode,
  type FormDefinition,
  type FormFieldRole,
  type FormPurpose,
  type FormSeeds,
  type FormSurfaceSpec,
  type StoredFormSurface,
} from "../../types/A2UI/IUiForm.js";
import { buttonNodeSchema } from "./interactiveUiValidation.js";
import {
  compiledPresentationComponentSchemas,
  displayDataSchema,
  displayPathSchema,
  isValidKeyName,
  keySchema,
  presentationNodeSchemas,
  tableColumnSchema,
  UI_SURFACE_LIMITS,
  validateSurfaceTree,
} from "./uiSurfaceValidation.js";

const objectIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, "Expected 24-hex ObjectId");

const isoUtcDatetimeSchema = z.iso.datetime({ offset: true });

export const safeKeySchema = keySchema.refine(
  isValidKeyName,
  "Invalid or prototype-unsafe key name",
);

export const resultsPathSchema = z
  .string()
  .regex(
    /^\/results\/[A-Za-z][A-Za-z0-9_-]{0,63}$/,
    "Expected /results/<key> binding path",
  )
  .refine((path) => isValidKeyName(path.slice("/results/".length)), {
    message: "Invalid /results/<key> name",
  });

const v2TableRowsPathSchema = z.union([displayPathSchema, resultsPathSchema]);

const v2TableNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Table"),
  columns: z.array(tableColumnSchema).min(1).max(6),
  rowsPath: v2TableRowsPathSchema,
});

const controlLabelSchema = z.string().trim().min(1).max(120);

const formInputNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Input"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
});

const formSelectNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Select"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
});

const formSliderNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Slider"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
});

const presentationNodesWithoutTable = presentationNodeSchemas.filter(
  (schema) => schema.shape.component.value !== "Table",
);

export const formComponentNodeSchema = z.discriminatedUnion("component", [
  v2TableNodeSchema,
  buttonNodeSchema,
  formInputNodeSchema,
  formSelectNodeSchema,
  formSliderNodeSchema,
  ...presentationNodesWithoutTable,
]);

const taskEditFieldsSchema = z.strictObject({
  title: safeKeySchema,
  priority: safeKeySchema,
});

const tasksPreviewFieldsSchema = z.strictObject({
  search: safeKeySchema,
  status: safeKeySchema,
  limit: safeKeySchema,
});

export const formDefinitionSchema = z.discriminatedUnion("purpose", [
  z.strictObject({
    purpose: z.literal("task.edit"),
    fields: taskEditFieldsSchema,
  }),
  z.strictObject({
    purpose: z.literal("tasks.preview"),
    fields: tasksPreviewFieldsSchema,
  }),
]);

export const formActionSpecSchema = z.discriminatedUnion("name", [
  z.strictObject({
    name: z.literal("task.update"),
    taskId: objectIdSchema,
    formKey: safeKeySchema,
  }),
  z.strictObject({
    name: z.literal("tasks.preview"),
    formKey: safeKeySchema,
    resultKey: safeKeySchema,
  }),
]);

export const formActionBindingSchema = z.discriminatedUnion("name", [
  z.strictObject({
    id: z.uuid(),
    key: safeKeySchema,
    name: z.literal("task.update"),
    taskId: objectIdSchema,
    formKey: safeKeySchema,
  }),
  z.strictObject({
    id: z.uuid(),
    key: safeKeySchema,
    name: z.literal("tasks.preview"),
    formKey: safeKeySchema,
    resultKey: safeKeySchema,
  }),
]);

export const formSeedValueSchema = z.union([
  z.string().max(200),
  z.number().int().min(1).max(50),
]);

export const formSeedSchema = z.strictObject({
  values: z.record(safeKeySchema, formSeedValueSchema),
  baseUpdatedAt: isoUtcDatetimeSchema.optional(),
});

export const formSeedsSchema = z.record(safeKeySchema, formSeedSchema);

const EXPECTED_ACTION_FOR_PURPOSE: Record<FormPurpose, FormActionSpec["name"]> =
  {
    "task.edit": "task.update",
    "tasks.preview": "tasks.preview",
  };

const EXPECTED_COMPONENT_FOR_ROLE: Record<
  FormFieldRole,
  "Input" | "Select" | "Slider"
> = {
  title: "Input",
  priority: "Select",
  search: "Input",
  status: "Select",
  limit: "Slider",
};

const isRecord = (val: unknown): val is Record<string, unknown> =>
  typeof val === "object" && val !== null && !Array.isArray(val);

const validateResultsDisplayPaths = (
  value: unknown,
  allowedResultKeys: Set<string>,
  ctx: z.RefinementCtx,
): void => {
  if (Array.isArray(value)) {
    value.forEach((item) =>
      validateResultsDisplayPaths(item, allowedResultKeys, ctx),
    );
    return;
  }
  if (!isRecord(value)) return;
  if (typeof value.path === "string") {
    const path = value.path;
    if (path.startsWith("/results/")) {
      const key = path.slice("/results/".length);
      if (!allowedResultKeys.has(key)) {
        ctx.addIssue({
          code: "custom",
          message: `Missing preview action resultKey for binding path ${path}`,
        });
      }
      return;
    }
  }
  Object.values(value).forEach((nested) =>
    validateResultsDisplayPaths(nested, allowedResultKeys, ctx),
  );
};

const validateFormDisplayBindings = (
  components: FormComponentNode[],
  displayData: FormSurfaceSpec["displayData"],
  allowedResultKeys: Set<string>,
  ctx: z.RefinementCtx,
): void => {
  const hasDisplayKey = (key: string): boolean =>
    Object.prototype.hasOwnProperty.call(displayData, key);

  const inspectDisplayPaths = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(inspectDisplayPaths);
      return;
    }
    if (!isRecord(value)) return;
    if (typeof value.path === "string") {
      if (value.path.startsWith("/display/")) {
        const key = value.path.slice("/display/".length);
        if (!hasDisplayKey(key)) {
          ctx.addIssue({
            code: "custom",
            message: `Missing displayData key for binding path ${value.path}`,
          });
        }
      }
      return;
    }
    Object.values(value).forEach(inspectDisplayPaths);
  };

  const tableResultKeys = new Set<string>();
  for (const node of components) {
    if (node.component === "Table" && node.rowsPath.startsWith("/results/")) {
      const resultKey = node.rowsPath.slice("/results/".length);
      if (!allowedResultKeys.has(resultKey)) {
        ctx.addIssue({
          code: "custom",
          message: `Missing preview action resultKey for table rowsPath ${node.rowsPath}`,
        });
      } else {
        tableResultKeys.add(resultKey);
      }
      continue;
    }
    if (node.component === "Table") {
      const key = node.rowsPath.slice("/display/".length);
      if (!hasDisplayKey(key)) {
        ctx.addIssue({
          code: "custom",
          message: `Missing displayData key for table rowsPath ${node.rowsPath}`,
        });
      }
      continue;
    }
    inspectDisplayPaths(node);
  }
  for (const resultKey of allowedResultKeys) {
    if (!tableResultKeys.has(resultKey)) {
      ctx.addIssue({
        code: "custom",
        message: `Preview action resultKey ${resultKey} must identify a Table in the same surface`,
      });
    }
  }
  validateResultsDisplayPaths(components, allowedResultKeys, ctx);
};

export const formSurfaceSpecSchema: z.ZodType<FormSurfaceSpec> = z
  .strictObject({
    fallbackText: z
      .string()
      .trim()
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_FALLBACK_TEXT_LENGTH),
    components: z
      .array(formComponentNodeSchema)
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_COMPONENTS),
    displayData: displayDataSchema,
    forms: z.record(safeKeySchema, formDefinitionSchema),
    actions: z.record(safeKeySchema, formActionSpecSchema),
  })
  .superRefine((spec, ctx) => {
    const payloadBytes = Buffer.byteLength(JSON.stringify(spec), "utf8");
    if (payloadBytes > UI_FORM_LIMITS.MAX_PAYLOAD_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: "Form surface payload exceeds maximum size",
      });
    }

    const formEntries = Object.entries(spec.forms) as [
      string,
      FormDefinition,
    ][];
    if (
      formEntries.length < 1 ||
      formEntries.length > UI_FORM_LIMITS.MAX_FORMS
    ) {
      ctx.addIssue({
        code: "custom",
        message: `forms must contain between 1 and ${UI_FORM_LIMITS.MAX_FORMS} entries`,
      });
    }

    const actionEntries = Object.entries(spec.actions);
    if (
      actionEntries.length < 1 ||
      actionEntries.length > UI_FORM_LIMITS.MAX_ACTIONS
    ) {
      ctx.addIssue({
        code: "custom",
        message: `actions must contain between 1 and ${UI_FORM_LIMITS.MAX_ACTIONS} entries`,
      });
    }

    // Build role lookup per form and verify unique fieldKeys within each form
    const formFieldToRole = new Map<string, Map<string, FormFieldRole>>();
    for (const [formKey, formDef] of formEntries) {
      if (!isValidKeyName(formKey)) {
        ctx.addIssue({
          code: "custom",
          message: `Invalid formKey ${formKey}`,
        });
      }
      const fieldMap = new Map<string, FormFieldRole>();
      const fieldEntries = Object.entries(formDef.fields) as [
        FormFieldRole,
        string | undefined,
      ][];
      if (fieldEntries.length > UI_FORM_LIMITS.MAX_FIELDS_PER_FORM) {
        ctx.addIssue({
          code: "custom",
          message: `Form ${formKey} exceeds maximum field count`,
        });
      }
      for (const [role, fieldKey] of fieldEntries) {
        if (!fieldKey) continue;
        if (fieldMap.has(fieldKey)) {
          ctx.addIssue({
            code: "custom",
            message: `Duplicate fieldKey ${fieldKey} in form ${formKey}`,
          });
          continue;
        }
        fieldMap.set(fieldKey, role);
      }
      formFieldToRole.set(formKey, fieldMap);
    }

    // Validate actions against forms & check duplicate resultKeys
    const allowedResultKeys = new Set<string>();
    const formsReferencedByAction = new Set<string>();
    for (const [actionKey, actionSpec] of actionEntries) {
      const formDef = Object.prototype.hasOwnProperty.call(
        spec.forms,
        actionSpec.formKey,
      )
        ? spec.forms[actionSpec.formKey]
        : undefined;
      if (!formDef) {
        ctx.addIssue({
          code: "custom",
          message: `Action ${actionKey} references unknown formKey ${actionSpec.formKey}`,
        });
        continue;
      }
      if (EXPECTED_ACTION_FOR_PURPOSE[formDef.purpose] !== actionSpec.name) {
        ctx.addIssue({
          code: "custom",
          message: `Action ${actionKey} (${actionSpec.name}) mismatches form ${actionSpec.formKey} purpose (${formDef.purpose})`,
        });
      }
      formsReferencedByAction.add(actionSpec.formKey);
      if (actionSpec.name === "tasks.preview") {
        if (allowedResultKeys.has(actionSpec.resultKey)) {
          ctx.addIssue({
            code: "custom",
            message: `Duplicate preview resultKey ${actionSpec.resultKey}`,
          });
        }
        allowedResultKeys.add(actionSpec.resultKey);
      }
    }

    for (const [formKey] of formEntries) {
      if (!formsReferencedByAction.has(formKey)) {
        ctx.addIssue({
          code: "custom",
          message: `Form ${formKey} has no matching action`,
        });
      }
    }

    // Validate tree & bindings
    validateSurfaceTree(
      spec.components as Parameters<typeof validateSurfaceTree>[0],
      ctx,
    );
    validateFormDisplayBindings(
      spec.components,
      spec.displayData,
      allowedResultKeys,
      ctx,
    );

    // Validate Button and FormControl nodes against forms & actions
    const referencedActions = new Set<string>();
    const boundFormFields = new Set<string>();
    for (const node of spec.components) {
      if (node.component === "Button") {
        if (
          !Object.prototype.hasOwnProperty.call(spec.actions, node.actionKey)
        ) {
          ctx.addIssue({
            code: "custom",
            message: `Button ${node.id} references unknown actionKey ${node.actionKey}`,
          });
        } else {
          referencedActions.add(node.actionKey);
        }
        continue;
      }

      if (
        node.component === "Input" ||
        node.component === "Select" ||
        node.component === "Slider"
      ) {
        const fieldMap = formFieldToRole.get(node.formKey);
        if (!fieldMap) {
          ctx.addIssue({
            code: "custom",
            message: `Control ${node.id} references unknown formKey ${node.formKey}`,
          });
          continue;
        }
        const role = fieldMap.get(node.fieldKey);
        if (!role) {
          ctx.addIssue({
            code: "custom",
            message: `Control ${node.id} references undeclared fieldKey ${node.fieldKey} in form ${node.formKey}`,
          });
          continue;
        }
        const expectedComponent = EXPECTED_COMPONENT_FOR_ROLE[role];
        if (node.component !== expectedComponent) {
          ctx.addIssue({
            code: "custom",
            message: `Control ${node.id} (${node.component}) is invalid for role ${role}; expected ${expectedComponent}`,
          });
        }
        const compound = `${node.formKey}:${node.fieldKey}`;
        if (boundFormFields.has(compound)) {
          ctx.addIssue({
            code: "custom",
            message: `Duplicate control binding for ${compound}`,
          });
        }
        boundFormFields.add(compound);
      }
    }

    for (const [actionKey] of actionEntries) {
      if (!referencedActions.has(actionKey)) {
        ctx.addIssue({
          code: "custom",
          message: `Action ${actionKey} has no referencing Button component`,
        });
      }
    }

    for (const [formKey, fieldMap] of formFieldToRole.entries()) {
      for (const fieldKey of fieldMap.keys()) {
        if (!boundFormFields.has(`${formKey}:${fieldKey}`)) {
          ctx.addIssue({
            code: "custom",
            message: `Form ${formKey} field ${fieldKey} has no matching control component`,
          });
        }
      }
    }
  });

const validateFormActionBindings = (
  spec: FormSurfaceSpec,
  actionBindings: FormActionBinding[],
  formSeeds: FormSeeds | undefined,
  ctx: z.RefinementCtx,
): void => {
  const expectedEntries = Object.entries(spec.actions);
  if (actionBindings.length !== expectedEntries.length) {
    ctx.addIssue({
      code: "custom",
      message: "actionBindings length does not match spec.actions",
    });
    return;
  }

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  for (const binding of actionBindings) {
    if (seenIds.has(binding.id) || seenKeys.has(binding.key)) {
      ctx.addIssue({
        code: "custom",
        message: `Duplicate actionBinding id or key (${binding.key})`,
      });
      continue;
    }
    seenIds.add(binding.id);
    seenKeys.add(binding.key);

    const specAction = Object.prototype.hasOwnProperty.call(
      spec.actions,
      binding.key,
    )
      ? spec.actions[binding.key]
      : undefined;
    if (
      !specAction ||
      specAction.name !== binding.name ||
      specAction.formKey !== binding.formKey
    ) {
      ctx.addIssue({
        code: "custom",
        message: `actionBinding ${binding.key} mismatches spec.actions`,
      });
      continue;
    }
    if (
      binding.name === "task.update" &&
      specAction.name === "task.update" &&
      binding.taskId !== specAction.taskId
    ) {
      ctx.addIssue({
        code: "custom",
        message: `actionBinding ${binding.key} taskId mismatches spec.actions`,
      });
    }
    if (
      binding.name === "tasks.preview" &&
      specAction.name === "tasks.preview" &&
      binding.resultKey !== specAction.resultKey
    ) {
      ctx.addIssue({
        code: "custom",
        message: `actionBinding ${binding.key} resultKey mismatches spec.actions`,
      });
    }
  }

  if (formSeeds) {
    for (const [formKey, seed] of Object.entries(formSeeds)) {
      const formDef = Object.prototype.hasOwnProperty.call(spec.forms, formKey)
        ? spec.forms[formKey]
        : undefined;
      if (!formDef) {
        ctx.addIssue({
          code: "custom",
          message: `formSeeds contains unknown formKey ${formKey}`,
        });
        continue;
      }
      if (formDef.purpose === "task.edit" && !seed.baseUpdatedAt) {
        ctx.addIssue({
          code: "custom",
          message: `task.edit formSeed ${formKey} must include baseUpdatedAt`,
        });
      }
      if (
        formDef.purpose === "tasks.preview" &&
        seed.baseUpdatedAt !== undefined
      ) {
        ctx.addIssue({
          code: "custom",
          message: `tasks.preview formSeed ${formKey} must not include baseUpdatedAt`,
        });
      }
      const declaredFieldKeys = new Set(Object.values(formDef.fields));
      for (const fieldKey of declaredFieldKeys) {
        if (!Object.prototype.hasOwnProperty.call(seed.values, fieldKey)) {
          ctx.addIssue({
            code: "custom",
            message: `formSeed ${formKey} is missing value for field ${fieldKey}`,
          });
        }
      }
      for (const seedKey of Object.keys(seed.values)) {
        if (!declaredFieldKeys.has(seedKey)) {
          ctx.addIssue({
            code: "custom",
            message: `formSeed ${formKey} contains undeclared field ${seedKey}`,
          });
        }
      }
    }
  }
};

export const storedFormSurfaceSchema: z.ZodType<StoredFormSurface> = z
  .strictObject({
    catalogId: z.literal(UI_INTERACTIVE_V2_CATALOG_ID),
    surfaceId: z.uuid(),
    spec: formSurfaceSpecSchema,
    actionBindings: z
      .array(formActionBindingSchema)
      .min(1)
      .max(UI_FORM_LIMITS.MAX_ACTIONS),
    formSeeds: formSeedsSchema.optional(),
  })
  .superRefine((stored, ctx) => {
    validateFormActionBindings(
      stored.spec,
      stored.actionBindings,
      stored.formSeeds,
      ctx,
    );
  });

const formValuePathSchema = z
  .string()
  .regex(
    /^\/forms\/[A-Za-z][A-Za-z0-9_-]{0,63}\/values\/[A-Za-z][A-Za-z0-9_-]{0,63}$/,
  );

const formErrorPathSchema = z
  .string()
  .regex(
    /^\/formState\/[A-Za-z][A-Za-z0-9_-]{0,63}\/errors\/[A-Za-z][A-Za-z0-9_-]{0,63}$/,
  );

const compiledFormInputSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Input"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: z.enum(["task.edit", "tasks.preview"]),
  fieldRole: z.enum(["title", "search"]),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  rules: z.strictObject({
    required: z.boolean().optional(),
    minLength: z.number().int().min(0).optional(),
    maxLength: z.number().int().min(1).max(500),
  }),
});

const compiledFormSelectOptionSchema = z.strictObject({
  value: z.string().min(1).max(64),
  label: z.string().min(1).max(64),
});

const compiledFormSelectSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Select"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: z.enum(["task.edit", "tasks.preview"]),
  fieldRole: z.enum(["priority", "status"]),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  options: z.array(compiledFormSelectOptionSchema).min(1).max(16),
});

const compiledFormSliderSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Slider"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: z.literal("tasks.preview"),
  fieldRole: z.literal("limit"),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  min: z.number().int().min(1),
  max: z.number().int().min(1),
  step: z.number().int().min(1),
});

const compiledFormButtonSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Button"),
  label: z.string().trim().min(1).max(80),
  action: z.strictObject({
    event: z.strictObject({
      name: z.literal("dispatch"),
      context: z.strictObject({
        actionId: z.uuid(),
        formKey: safeKeySchema,
      }),
    }),
  }),
  actionState: z.strictObject({
    path: z.string().regex(/^\/actionState\/[A-Za-z][A-Za-z0-9_-]{0,63}$/),
  }),
});

const compiledV2TableSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Table"),
  columns: z.array(tableColumnSchema).min(1).max(6),
  rows: z.strictObject({ path: v2TableRowsPathSchema }),
});

const compiledPresentationWithoutTable =
  compiledPresentationComponentSchemas.filter(
    (schema) => schema.shape.component.value !== "Table",
  );

const compiledFormComponentSchema = z.discriminatedUnion("component", [
  compiledV2TableSchema,
  compiledFormButtonSchema,
  compiledFormInputSchema,
  compiledFormSelectSchema,
  compiledFormSliderSchema,
  ...compiledPresentationWithoutTable,
]);

const compiledFormStateEntrySchema = z.strictObject({
  dirty: z.boolean(),
  errors: z.record(safeKeySchema, z.string()),
  baseUpdatedAt: isoUtcDatetimeSchema.optional(),
});

const compiledActionStateMapSchema = z.record(
  safeKeySchema,
  z.strictObject({
    status: z.enum([
      "loading",
      "ready",
      "submitting",
      "committed",
      "conflict",
      "failed",
    ]),
    disabled: z.boolean(),
  }),
);

const compiledDataModelValueSchema = z.strictObject({
  display: displayDataSchema,
  forms: z.record(
    safeKeySchema,
    z.strictObject({
      values: z.record(safeKeySchema, formSeedValueSchema),
    }),
  ),
  formState: z.record(safeKeySchema, compiledFormStateEntrySchema),
  actionState: compiledActionStateMapSchema,
  results: z.record(
    safeKeySchema,
    z.array(
      z.strictObject({
        id: z.string(),
        title: z.string(),
        status: z.string(),
        priority: z.string(),
      }),
    ),
  ),
});

export const formSurfaceEnvelopeSchema = z.strictObject({
  text: z
    .string()
    .trim()
    .min(1)
    .max(UI_SURFACE_LIMITS.MAX_FALLBACK_TEXT_LENGTH),
  a2ui: z.strictObject({
    protocolVersion: z.literal("v0.9"),
    catalogId: z.literal(UI_INTERACTIVE_V2_CATALOG_ID),
    surfaceId: z.uuid(),
    messages: z.tuple([
      z.strictObject({
        version: z.literal("v0.9"),
        createSurface: z.strictObject({
          surfaceId: z.uuid(),
          catalogId: z.literal(UI_INTERACTIVE_V2_CATALOG_ID),
        }),
      }),
      z.strictObject({
        version: z.literal("v0.9"),
        updateComponents: z.strictObject({
          surfaceId: z.uuid(),
          components: z.array(compiledFormComponentSchema).min(1),
        }),
      }),
      z.strictObject({
        version: z.literal("v0.9"),
        updateDataModel: z.strictObject({
          surfaceId: z.uuid(),
          path: z.literal("/"),
          value: compiledDataModelValueSchema,
        }),
      }),
    ]),
  }),
});

export const parseFormSpec = (input: unknown): FormSurfaceSpec =>
  formSurfaceSpecSchema.parse(input);

export const parseFormSurfaceEnvelope = (input: unknown) =>
  formSurfaceEnvelopeSchema.parse(input);

export const ALLOWED_CATALOG_IDS = [
  UI_COMPOSITION_CATALOG_ID,
  UI_INTERACTIVE_V2_CATALOG_ID,
] as const;
