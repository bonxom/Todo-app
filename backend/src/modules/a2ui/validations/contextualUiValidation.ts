import { z } from "zod";
import { categoryDtoSchema } from "../../categories/index.js";
import { projectDtoSchema } from "../../projects/index.js";
import { taskDtoSchema } from "../../tasks/index.js";
import {
  UI_CONTEXTUAL_LIMITS,
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualActionBinding,
  type ContextualActionName,
  type ContextualActionResolution,
  type ContextualActionResult,
  type ContextualActionSpec,
  type ContextualActionSummary,
  type ContextualBaseline,
  type ContextualComponentNode,
  type ContextualControlType,
  type ContextualFieldRole,
  type ContextualFormDefinition,
  type ContextualFormPurpose,
  type ContextualResourceKind,
  type ContextualSurfaceSpec,
  type ContextualValue,
  type StoredContextualSurface,
} from "../types/IContextualUi.js";
import { buttonNodeSchema } from "./interactiveUiValidation.js";
import {
  compiledPresentationComponentSchemas,
  displayDataSchema,
  isValidKeyName,
  keySchema,
  presentationNodeSchemas,
  UI_SURFACE_LIMITS,
  validateDisplayBindings,
  validateSurfaceTree,
} from "./uiSurfaceValidation.js";

export const objectIdSchema = z
  .string()
  .regex(/^[a-fA-F0-9]{24}$/, "Expected 24-hex ObjectId");

export const isoOffsetDatetimeSchema = z.iso.datetime({ offset: true });

export const hexColorSchema = z
  .string()
  .regex(/^#[0-9A-Fa-f]{6}$/, "Color must be a six-digit hex color");

export const safeKeySchema = keySchema.refine(
  isValidKeyName,
  "Invalid or prototype-unsafe key name",
);

export const contextualValueSchema: z.ZodType<ContextualValue> = z.union([
  z.string().max(1000),
  z.null(),
]);

export const contextualValuesSchema = z.record(
  safeKeySchema,
  contextualValueSchema,
);

const controlLabelSchema = z.string().trim().min(1).max(120);

export const EXPECTED_ACTION_FOR_CONTEXTUAL_PURPOSE: Record<
  ContextualFormPurpose,
  ContextualActionName
> = {
  "task.edit": "task.update",
  "task.create": "task.create",
  "project.edit": "project.update",
  "project.create": "project.create",
  "category.edit": "category.update",
  "category.create": "category.create",
};

export const RESOURCE_KIND_FOR_ACTION: Record<
  ContextualActionName,
  ContextualResourceKind
> = {
  "task.create": "task",
  "task.update": "task",
  "task.delete": "task",
  "project.create": "project",
  "project.update": "project",
  "project.delete": "project",
  "category.create": "category",
  "category.update": "category",
  "category.delete": "category",
};

export const ALLOWED_CONTROLS_FOR_ROLE: Record<
  ContextualFieldRole,
  readonly ContextualControlType[]
> = {
  title: ["Input"],
  name: ["Input"],
  description: ["Textarea"],
  priority: ["Select", "RadioGroup"],
  status: ["Select", "RadioGroup"],
  categoryId: ["Select"],
  projectId: ["Select"],
  startDate: ["DateTimeInput"],
  dueDate: ["DateTimeInput"],
  color: ["ColorInput"],
};

export const ALLOWED_ROLES_FOR_PURPOSE: Record<
  ContextualFormPurpose,
  readonly ContextualFieldRole[]
> = {
  "task.edit": [
    "title",
    "description",
    "priority",
    "status",
    "categoryId",
    "projectId",
    "startDate",
    "dueDate",
  ],
  "task.create": [
    "title",
    "description",
    "priority",
    "categoryId",
    "projectId",
    "startDate",
    "dueDate",
  ],
  "project.edit": ["name", "description", "color", "status"],
  "project.create": ["name", "description", "color"],
  "category.edit": ["name", "description"],
  "category.create": ["name", "description"],
};

const taskTitleSubmitSchema = z.string().trim().min(1).max(200);
const entityNameSubmitSchema = z.string().trim().min(1).max(100);
const taskDescriptionSchema = z
  .string()
  .max(1000)
  .refine((v) => v.trim().length <= 1000, "Description is too long");
const entityDescriptionSchema = z.string().max(500);
const taskPrioritySchema = z.enum(["Low", "Medium", "High"]);
const taskMutableStatusSchema = z.enum([
  "in-progress",
  "completed",
  "given-up",
]);
const taskBaselineStatusSchema = z.enum([
  "pending",
  "in-progress",
  "completed",
  "given-up",
]);
const projectStatusSchema = z.enum(["active", "completed"]);

export function getContextualRoleValueSchema(
  purpose: ContextualFormPurpose,
  role: ContextualFieldRole,
  mode: "baseline" | "submit",
): z.ZodType<ContextualValue> {
  const isCreate = purpose.endsWith(".create");
  const isTask = purpose.startsWith("task.");

  switch (role) {
    case "title":
      return mode === "baseline" && isCreate
        ? z.string().max(200)
        : taskTitleSubmitSchema;
    case "name":
      return mode === "baseline" && isCreate
        ? z.string().max(100)
        : entityNameSubmitSchema;
    case "description":
      return isTask ? taskDescriptionSchema : entityDescriptionSchema;
    case "priority":
      return taskPrioritySchema;
    case "status":
      if (isTask) {
        return mode === "baseline"
          ? taskBaselineStatusSchema
          : taskMutableStatusSchema;
      }
      return projectStatusSchema;
    case "categoryId":
      return objectIdSchema;
    case "projectId":
      return objectIdSchema.nullable();
    case "startDate":
    case "dueDate":
      return isoOffsetDatetimeSchema.nullable();
    case "color":
      return hexColorSchema;
  }
}

export function validateContextualRoleValue(
  purpose: ContextualFormPurpose,
  role: ContextualFieldRole,
  value: unknown,
  mode: "baseline" | "submit",
): z.ZodSafeParseResult<ContextualValue> {
  return getContextualRoleValueSchema(purpose, role, mode).safeParse(value);
}

const makeControlSchema = <T extends ContextualControlType>(component: T) =>
  z.strictObject({
    id: keySchema,
    component: z.literal(component),
    label: controlLabelSchema,
    formKey: safeKeySchema,
    fieldKey: safeKeySchema,
  });

export const contextualComponentNodeSchema = z.discriminatedUnion("component", [
  buttonNodeSchema,
  makeControlSchema("Input"),
  makeControlSchema("Textarea"),
  makeControlSchema("Select"),
  makeControlSchema("RadioGroup"),
  makeControlSchema("DateTimeInput"),
  makeControlSchema("ColorInput"),
  ...presentationNodeSchemas,
]);

const nonEmptyEditFields = <T extends Record<string, unknown>>(
  fields: T,
): boolean => Object.values(fields).some((v) => v !== undefined);

const taskEditFieldsSchema = z
  .strictObject({
    title: safeKeySchema.optional(),
    description: safeKeySchema.optional(),
    priority: safeKeySchema.optional(),
    status: safeKeySchema.optional(),
    categoryId: safeKeySchema.optional(),
    projectId: safeKeySchema.optional(),
    startDate: safeKeySchema.optional(),
    dueDate: safeKeySchema.optional(),
  })
  .refine(nonEmptyEditFields, "task.edit form must declare at least one field");

const taskCreateFieldsSchema = z.strictObject({
  title: safeKeySchema,
  description: safeKeySchema.optional(),
  priority: safeKeySchema.optional(),
  categoryId: safeKeySchema.optional(),
  projectId: safeKeySchema.optional(),
  startDate: safeKeySchema.optional(),
  dueDate: safeKeySchema.optional(),
});

const projectEditFieldsSchema = z
  .strictObject({
    name: safeKeySchema.optional(),
    description: safeKeySchema.optional(),
    color: safeKeySchema.optional(),
    status: safeKeySchema.optional(),
  })
  .refine(
    nonEmptyEditFields,
    "project.edit form must declare at least one field",
  );

const projectCreateFieldsSchema = z.strictObject({
  name: safeKeySchema,
  description: safeKeySchema.optional(),
  color: safeKeySchema.optional(),
});

const categoryEditFieldsSchema = z
  .strictObject({
    name: safeKeySchema.optional(),
    description: safeKeySchema.optional(),
  })
  .refine(
    nonEmptyEditFields,
    "category.edit form must declare at least one field",
  );

const categoryCreateFieldsSchema = z.strictObject({
  name: safeKeySchema,
  description: safeKeySchema.optional(),
});

export const contextualFormDefinitionSchema = z.discriminatedUnion("purpose", [
  z.strictObject({
    purpose: z.literal("task.edit"),
    fields: taskEditFieldsSchema,
    initialValues: contextualValuesSchema.optional(),
  }),
  z.strictObject({
    purpose: z.literal("task.create"),
    fields: taskCreateFieldsSchema,
    initialValues: contextualValuesSchema.optional(),
  }),
  z.strictObject({
    purpose: z.literal("project.edit"),
    fields: projectEditFieldsSchema,
    initialValues: contextualValuesSchema.optional(),
  }),
  z.strictObject({
    purpose: z.literal("project.create"),
    fields: projectCreateFieldsSchema,
    initialValues: contextualValuesSchema.optional(),
  }),
  z.strictObject({
    purpose: z.literal("category.edit"),
    fields: categoryEditFieldsSchema,
    initialValues: contextualValuesSchema.optional(),
  }),
  z.strictObject({
    purpose: z.literal("category.create"),
    fields: categoryCreateFieldsSchema,
    initialValues: contextualValuesSchema.optional(),
  }),
]);

export const contextualTaskFixedChangesSchema = z
  .strictObject({
    title: taskTitleSubmitSchema.optional(),
    description: z.string().trim().max(1000).optional(),
    priority: taskPrioritySchema.optional(),
    status: taskMutableStatusSchema.optional(),
    categoryId: objectIdSchema.optional(),
    projectId: objectIdSchema.nullable().optional(),
    startDate: isoOffsetDatetimeSchema.nullable().optional(),
    dueDate: isoOffsetDatetimeSchema.nullable().optional(),
  })
  .refine(
    (v) => Object.keys(v).length > 0,
    "Provide at least one task field in changes.",
  );

export const contextualProjectFixedChangesSchema = z
  .strictObject({
    name: entityNameSubmitSchema.optional(),
    description: entityDescriptionSchema.optional(),
    color: hexColorSchema.optional(),
    status: projectStatusSchema.optional(),
  })
  .refine(
    (v) => Object.keys(v).length > 0,
    "Provide at least one project field in changes.",
  );

export const contextualCategoryFixedChangesSchema = z
  .strictObject({
    name: entityNameSubmitSchema.optional(),
    description: entityDescriptionSchema.optional(),
  })
  .refine(
    (v) => Object.keys(v).length > 0,
    "Provide at least one category field in changes.",
  );

export const contextualActionSpecSchema: z.ZodType<ContextualActionSpec> =
  z.union([
    z.strictObject({
      name: z.enum(["task.create", "project.create", "category.create"]),
      formKey: safeKeySchema,
    }),
    z.strictObject({
      name: z.enum(["task.update", "project.update", "category.update"]),
      id: objectIdSchema,
      formKey: safeKeySchema,
    }),
    z.strictObject({
      name: z.literal("task.update"),
      id: objectIdSchema,
      changes: contextualTaskFixedChangesSchema,
    }),
    z.strictObject({
      name: z.literal("project.update"),
      id: objectIdSchema,
      changes: contextualProjectFixedChangesSchema,
    }),
    z.strictObject({
      name: z.literal("category.update"),
      id: objectIdSchema,
      changes: contextualCategoryFixedChangesSchema,
    }),
    z.strictObject({
      name: z.enum(["task.delete", "project.delete", "category.delete"]),
      id: objectIdSchema,
    }),
  ]);

const isControlNode = (
  node: ContextualComponentNode,
): node is Extract<
  ContextualComponentNode,
  { component: ContextualControlType }
> =>
  node.component === "Input" ||
  node.component === "Textarea" ||
  node.component === "Select" ||
  node.component === "RadioGroup" ||
  node.component === "DateTimeInput" ||
  node.component === "ColorInput";

export const contextualSurfaceSpecSchema: z.ZodType<ContextualSurfaceSpec> = z
  .strictObject({
    catalogId: z.literal(UI_INTERACTIVE_V3_CATALOG_ID),
    fallbackText: z
      .string()
      .trim()
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_FALLBACK_TEXT_LENGTH),
    components: z
      .array(contextualComponentNodeSchema)
      .min(1)
      .max(UI_CONTEXTUAL_LIMITS.MAX_COMPONENTS),
    displayData: displayDataSchema,
    forms: z.record(safeKeySchema, contextualFormDefinitionSchema),
    actions: z.record(safeKeySchema, contextualActionSpecSchema),
  })
  .superRefine((spec, ctx) => {
    const payloadBytes = Buffer.byteLength(JSON.stringify(spec), "utf8");
    if (payloadBytes > UI_CONTEXTUAL_LIMITS.MAX_PAYLOAD_BYTES) {
      ctx.addIssue({
        code: "custom",
        message: "Contextual surface payload exceeds 128 KiB limit",
      });
    }

    const formEntries = Object.entries(spec.forms) as [
      string,
      ContextualFormDefinition,
    ][];
    if (formEntries.length > UI_CONTEXTUAL_LIMITS.MAX_FORMS) {
      ctx.addIssue({
        code: "custom",
        path: ["forms"],
        message: `forms may contain at most ${UI_CONTEXTUAL_LIMITS.MAX_FORMS} entries`,
      });
    }

    const actionEntries = Object.entries(spec.actions) as [
      string,
      ContextualActionSpec,
    ][];
    if (
      actionEntries.length < 1 ||
      actionEntries.length > UI_CONTEXTUAL_LIMITS.MAX_ACTIONS
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["actions"],
        message: `actions must contain between 1 and ${UI_CONTEXTUAL_LIMITS.MAX_ACTIONS} entries`,
      });
    }

    const formFieldToRole = new Map<
      string,
      Map<string, { purpose: ContextualFormPurpose; role: ContextualFieldRole }>
    >();

    for (const [formKey, formDef] of formEntries) {
      const fieldMap = new Map<
        string,
        { purpose: ContextualFormPurpose; role: ContextualFieldRole }
      >();
      const fieldEntries = Object.entries(formDef.fields).filter(
        ([, v]) => v !== undefined,
      ) as [ContextualFieldRole, string][];

      if (fieldEntries.length > UI_CONTEXTUAL_LIMITS.MAX_FIELDS_PER_FORM) {
        ctx.addIssue({
          code: "custom",
          path: ["forms", formKey, "fields"],
          message: `Form ${formKey} exceeds maximum field count of ${UI_CONTEXTUAL_LIMITS.MAX_FIELDS_PER_FORM}`,
        });
      }

      for (const [role, fieldKey] of fieldEntries) {
        if (fieldMap.has(fieldKey)) {
          ctx.addIssue({
            code: "custom",
            path: ["forms", formKey, "fields", role],
            message: `Duplicate fieldKey ${fieldKey} in form ${formKey}`,
          });
          continue;
        }
        fieldMap.set(fieldKey, { purpose: formDef.purpose, role });
      }
      formFieldToRole.set(formKey, fieldMap);

      if (formDef.initialValues !== undefined) {
        for (const [fieldKey, val] of Object.entries(formDef.initialValues)) {
          const entry = fieldMap.get(fieldKey);
          if (!entry) {
            ctx.addIssue({
              code: "custom",
              path: ["forms", formKey, "initialValues", fieldKey],
              message: `initialValues contains undeclared fieldKey ${fieldKey} in form ${formKey}`,
            });
            continue;
          }
          const check = validateContextualRoleValue(
            entry.purpose,
            entry.role,
            val,
            "submit",
          );
          if (!check.success) {
            ctx.addIssue({
              code: "custom",
              path: ["forms", formKey, "initialValues", fieldKey],
              message: `Invalid initialValues.${fieldKey} for role ${entry.role}: ${check.error.issues[0]?.message ?? "invalid value"}`,
            });
          }
        }
      }
    }

    // Each form must have exactly one matching submit action
    const actionCountByForm = new Map<string, number>();
    for (const [actionKey, actionSpec] of actionEntries) {
      if ("formKey" in actionSpec) {
        const formDef = Object.prototype.hasOwnProperty.call(
          spec.forms,
          actionSpec.formKey,
        )
          ? spec.forms[actionSpec.formKey]
          : undefined;
        if (!formDef) {
          ctx.addIssue({
            code: "custom",
            path: ["actions", actionKey, "formKey"],
            message: `Action ${actionKey} references unknown formKey ${actionSpec.formKey}`,
          });
          continue;
        }
        const expected =
          EXPECTED_ACTION_FOR_CONTEXTUAL_PURPOSE[formDef.purpose];
        if (expected !== actionSpec.name) {
          ctx.addIssue({
            code: "custom",
            path: ["actions", actionKey, "name"],
            message: `Action ${actionKey} (${actionSpec.name}) mismatches form ${actionSpec.formKey} purpose (${formDef.purpose})`,
          });
        }
        const count = (actionCountByForm.get(actionSpec.formKey) ?? 0) + 1;
        actionCountByForm.set(actionSpec.formKey, count);
        if (count > 1) {
          ctx.addIssue({
            code: "custom",
            path: ["actions", actionKey, "formKey"],
            message: `Form ${actionSpec.formKey} must have exactly one matching submit action`,
          });
        }
      }
    }

    for (const [formKey] of formEntries) {
      if ((actionCountByForm.get(formKey) ?? 0) !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["forms", formKey],
          message: `Form ${formKey} has no matching submit action`,
        });
      }
    }

    validateSurfaceTree(
      spec.components as Parameters<typeof validateSurfaceTree>[0],
      ctx,
    );
    validateDisplayBindings(
      spec.components as Parameters<typeof validateDisplayBindings>[0],
      spec.displayData,
      ctx,
    );

    const referencedActions = new Set<string>();
    const boundFormFields = new Set<string>();

    for (let i = 0; i < spec.components.length; i++) {
      const node = spec.components[i] as ContextualComponentNode;
      if (node.component === "Button") {
        if (
          !Object.prototype.hasOwnProperty.call(spec.actions, node.actionKey)
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "actionKey"],
            message: `Button ${node.id} references unknown actionKey ${node.actionKey}`,
          });
        } else {
          referencedActions.add(node.actionKey);
        }
        continue;
      }

      if (isControlNode(node)) {
        const fieldMap = formFieldToRole.get(node.formKey);
        if (!fieldMap) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "formKey"],
            message: `Control ${node.id} references unknown formKey ${node.formKey}`,
          });
          continue;
        }
        const meta = fieldMap.get(node.fieldKey);
        if (!meta) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "fieldKey"],
            message: `Control ${node.id} references undeclared fieldKey ${node.fieldKey} in form ${node.formKey}`,
          });
          continue;
        }
        const allowed = ALLOWED_CONTROLS_FOR_ROLE[meta.role];
        if (!allowed.includes(node.component)) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "component"],
            message: `Control ${node.id} (${node.component}) is invalid for role ${meta.role}; expected ${allowed.join(" or ")}`,
          });
        }
        const compound = `${node.formKey}:${node.fieldKey}`;
        if (boundFormFields.has(compound)) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i],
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
          path: ["actions", actionKey],
          message: `Action ${actionKey} has no referencing Button component`,
        });
      }
    }

    for (const [formKey, fieldMap] of formFieldToRole.entries()) {
      for (const fieldKey of fieldMap.keys()) {
        if (!boundFormFields.has(`${formKey}:${fieldKey}`)) {
          ctx.addIssue({
            code: "custom",
            path: ["forms", formKey, "fields"],
            message: `Form ${formKey} field ${fieldKey} has no matching visible control component`,
          });
        }
      }
    }
  });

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

export const contextualActionSummarySchema: z.ZodType<ContextualActionSummary> =
  z.strictObject({
    operation: contextualActionNameSchema,
    resourceKind: z.enum(["task", "project", "category"]),
    targetLabel: z.string().trim().min(1).max(200).optional(),
    fields: z.array(contextualFieldRoleSchema).max(8).optional(),
    fixedChanges: contextualValuesSchema.optional(),
    defaults: z.array(z.string().trim().min(1).max(120)).max(8).optional(),
    consequence: z
      .enum(["task.delete", "project.delete", "category.delete"])
      .optional(),
  });

export const publicContextualActionBindingSchema = z.union([
  z.strictObject({
    id: z.uuid(),
    key: safeKeySchema,
    mode: z.literal("form"),
    name: z.enum(["task.create", "project.create", "category.create"]),
    formKey: safeKeySchema,
    summary: contextualActionSummarySchema,
  }),
  z.strictObject({
    id: z.uuid(),
    key: safeKeySchema,
    mode: z.literal("form"),
    name: z.enum(["task.update", "project.update", "category.update"]),
    targetId: objectIdSchema,
    formKey: safeKeySchema,
    summary: contextualActionSummarySchema,
  }),
  z.strictObject({
    id: z.uuid(),
    key: safeKeySchema,
    mode: z.literal("fixed"),
    name: z.literal("task.update"),
    targetId: objectIdSchema,
    expectedUpdatedAt: isoOffsetDatetimeSchema,
    summary: contextualActionSummarySchema,
  }),
  z.strictObject({
    id: z.uuid(),
    key: safeKeySchema,
    mode: z.literal("fixed"),
    name: z.enum([
      "project.update",
      "category.update",
      "task.delete",
      "project.delete",
      "category.delete",
    ]),
    targetId: objectIdSchema,
    summary: contextualActionSummarySchema,
  }),
]);

export const contextualActionBindingSchema: z.ZodType<ContextualActionBinding> =
  z.union([
    z.strictObject({
      id: z.uuid(),
      key: safeKeySchema,
      mode: z.literal("form"),
      name: z.enum(["task.create", "project.create", "category.create"]),
      formKey: safeKeySchema,
      summary: contextualActionSummarySchema,
    }),
    z.strictObject({
      id: z.uuid(),
      key: safeKeySchema,
      mode: z.literal("form"),
      name: z.enum(["task.update", "project.update", "category.update"]),
      targetId: objectIdSchema,
      formKey: safeKeySchema,
      summary: contextualActionSummarySchema,
    }),
    z.strictObject({
      id: z.uuid(),
      key: safeKeySchema,
      mode: z.literal("fixed"),
      name: z.literal("task.update"),
      targetId: objectIdSchema,
      changes: contextualTaskFixedChangesSchema,
      expectedUpdatedAt: isoOffsetDatetimeSchema,
      summary: contextualActionSummarySchema,
    }),
    z.strictObject({
      id: z.uuid(),
      key: safeKeySchema,
      mode: z.literal("fixed"),
      name: z.literal("project.update"),
      targetId: objectIdSchema,
      changes: contextualProjectFixedChangesSchema,
      summary: contextualActionSummarySchema,
    }),
    z.strictObject({
      id: z.uuid(),
      key: safeKeySchema,
      mode: z.literal("fixed"),
      name: z.literal("category.update"),
      targetId: objectIdSchema,
      changes: contextualCategoryFixedChangesSchema,
      summary: contextualActionSummarySchema,
    }),
    z.strictObject({
      id: z.uuid(),
      key: safeKeySchema,
      mode: z.literal("fixed"),
      name: z.enum(["task.delete", "project.delete", "category.delete"]),
      targetId: objectIdSchema,
      summary: contextualActionSummarySchema,
    }),
  ]);

export const contextualBaselineSchema: z.ZodType<ContextualBaseline> =
  z.strictObject({
    values: contextualValuesSchema,
    baseUpdatedAt: isoOffsetDatetimeSchema.optional(),
  });

export const contextualSelectOptionSchema = z.strictObject({
  value: z.union([z.string().min(1).max(64), z.null()]),
  label: z.string().trim().min(1).max(120),
  disabled: z.boolean().optional(),
});

export const contextualFieldOptionsSchema = z.strictObject({
  options: z
    .array(contextualSelectOptionSchema)
    .max(UI_CONTEXTUAL_LIMITS.MAX_REFERENCE_OPTIONS + 1),
  truncated: z.boolean().optional(),
});

export const storedContextualSurfaceSchema: z.ZodType<StoredContextualSurface> =
  z
    .strictObject({
      catalogId: z.literal(UI_INTERACTIVE_V3_CATALOG_ID),
      surfaceId: z.uuid(),
      spec: contextualSurfaceSpecSchema,
      actionBindings: z
        .array(contextualActionBindingSchema)
        .min(1)
        .max(UI_CONTEXTUAL_LIMITS.MAX_ACTIONS),
      formBaselines: z.record(safeKeySchema, contextualBaselineSchema),
      formDrafts: z.record(safeKeySchema, contextualValuesSchema),
      formOptions: z
        .record(
          safeKeySchema,
          z.record(safeKeySchema, contextualFieldOptionsSchema),
        )
        .optional(),
    })
    .superRefine((stored, ctx) => {
      if (
        Buffer.byteLength(JSON.stringify(stored), "utf8") >
        UI_CONTEXTUAL_LIMITS.MAX_PAYLOAD_BYTES
      ) {
        ctx.addIssue({
          code: "custom",
          message: "Stored contextual surface exceeds 128 KiB limit",
        });
      }

      const specActionEntries = Object.entries(stored.spec.actions);
      if (stored.actionBindings.length !== specActionEntries.length) {
        ctx.addIssue({
          code: "custom",
          path: ["actionBindings"],
          message: "actionBindings length does not match spec.actions",
        });
      }

      const seenIds = new Set<string>();
      const seenKeys = new Set<string>();
      for (const binding of stored.actionBindings) {
        if (seenIds.has(binding.id) || seenKeys.has(binding.key)) {
          ctx.addIssue({
            code: "custom",
            path: ["actionBindings"],
            message: `Duplicate actionBinding id or key (${binding.key})`,
          });
          continue;
        }
        seenIds.add(binding.id);
        seenKeys.add(binding.key);

        const specAction = Object.prototype.hasOwnProperty.call(
          stored.spec.actions,
          binding.key,
        )
          ? stored.spec.actions[binding.key]
          : undefined;
        if (!specAction || specAction.name !== binding.name) {
          ctx.addIssue({
            code: "custom",
            path: ["actionBindings"],
            message: `actionBinding ${binding.key} mismatches spec.actions`,
          });
          continue;
        }
        if ("formKey" in specAction) {
          if (
            binding.mode !== "form" ||
            binding.formKey !== specAction.formKey
          ) {
            ctx.addIssue({
              code: "custom",
              path: ["actionBindings"],
              message: `Form actionBinding ${binding.key} mismatches formKey`,
            });
          }
          if ("id" in specAction) {
            if (
              !("targetId" in binding) ||
              binding.targetId !== specAction.id
            ) {
              ctx.addIssue({
                code: "custom",
                path: ["actionBindings"],
                message: `Form actionBinding ${binding.key} mismatches targetId`,
              });
            }
          }
        } else {
          if (binding.mode !== "fixed" || binding.targetId !== specAction.id) {
            ctx.addIssue({
              code: "custom",
              path: ["actionBindings"],
              message: `Fixed actionBinding ${binding.key} mismatches targetId`,
            });
          }
        }
      }

      // Verify baselines match forms 1:1
      const formEntries = Object.entries(stored.spec.forms) as [
        string,
        ContextualFormDefinition,
      ][];
      for (const [formKey, formDef] of formEntries) {
        const baseline = Object.prototype.hasOwnProperty.call(
          stored.formBaselines,
          formKey,
        )
          ? stored.formBaselines[formKey]
          : undefined;
        if (!baseline) {
          ctx.addIssue({
            code: "custom",
            path: ["formBaselines", formKey],
            message: `Missing formBaseline for form ${formKey}`,
          });
          continue;
        }
        if (formDef.purpose === "task.edit" && !baseline.baseUpdatedAt) {
          ctx.addIssue({
            code: "custom",
            path: ["formBaselines", formKey, "baseUpdatedAt"],
            message: `task.edit baseline ${formKey} must include baseUpdatedAt`,
          });
        }
        if (
          formDef.purpose !== "task.edit" &&
          baseline.baseUpdatedAt !== undefined
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["formBaselines", formKey, "baseUpdatedAt"],
            message: `${formDef.purpose} baseline ${formKey} must not include baseUpdatedAt`,
          });
        }

        const fieldEntries = Object.entries(formDef.fields).filter(
          ([, v]) => v !== undefined,
        ) as [ContextualFieldRole, string][];
        const declared = new Map<string, ContextualFieldRole>(
          fieldEntries.map(([role, fieldKey]) => [fieldKey, role]),
        );

        for (const [fieldKey, role] of declared.entries()) {
          if (
            !Object.prototype.hasOwnProperty.call(baseline.values, fieldKey)
          ) {
            ctx.addIssue({
              code: "custom",
              path: ["formBaselines", formKey, "values", fieldKey],
              message: `formBaseline ${formKey} is missing value for ${fieldKey}`,
            });
            continue;
          }
          const check = validateContextualRoleValue(
            formDef.purpose,
            role,
            baseline.values[fieldKey],
            "baseline",
          );
          if (!check.success) {
            ctx.addIssue({
              code: "custom",
              path: ["formBaselines", formKey, "values", fieldKey],
              message: `Invalid baseline value for ${formKey}.${fieldKey}`,
            });
          }
        }
        for (const key of Object.keys(baseline.values)) {
          if (!declared.has(key)) {
            ctx.addIssue({
              code: "custom",
              path: ["formBaselines", formKey, "values", key],
              message: `formBaseline ${formKey} contains undeclared field ${key}`,
            });
          }
        }

        const draft = Object.prototype.hasOwnProperty.call(
          stored.formDrafts,
          formKey,
        )
          ? stored.formDrafts[formKey]
          : undefined;
        if (draft) {
          for (const [fieldKey, val] of Object.entries(draft)) {
            const role = declared.get(fieldKey);
            if (!role) {
              ctx.addIssue({
                code: "custom",
                path: ["formDrafts", formKey, fieldKey],
                message: `formDraft ${formKey} contains undeclared field ${fieldKey}`,
              });
              continue;
            }
            const check = validateContextualRoleValue(
              formDef.purpose,
              role,
              val,
              "submit",
            );
            if (!check.success) {
              ctx.addIssue({
                code: "custom",
                path: ["formDrafts", formKey, fieldKey],
                message: `Invalid formDraft value for ${formKey}.${fieldKey}`,
              });
            }
          }
        }
      }

      for (const baselineKey of Object.keys(stored.formBaselines)) {
        if (
          !Object.prototype.hasOwnProperty.call(stored.spec.forms, baselineKey)
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["formBaselines", baselineKey],
            message: `formBaselines contains unknown formKey ${baselineKey}`,
          });
        }
      }
      for (const draftKey of Object.keys(stored.formDrafts)) {
        if (
          !Object.prototype.hasOwnProperty.call(stored.spec.forms, draftKey)
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["formDrafts", draftKey],
            message: `formDrafts contains unknown formKey ${draftKey}`,
          });
        }
      }
    });

const contextualStepResultSchema = z.union([
  z.strictObject({
    key: z.literal("action"),
    action: z.enum(["task.create", "task.update"]),
    resource: taskDtoSchema,
  }),
  z.strictObject({
    key: z.literal("action"),
    action: z.literal("task.delete"),
    resource: taskDtoSchema,
    deleted: z.literal(true),
  }),
  z.strictObject({
    key: z.literal("action"),
    action: z.enum(["project.create", "project.update"]),
    resource: projectDtoSchema,
  }),
  z.strictObject({
    key: z.literal("action"),
    action: z.literal("project.delete"),
    resource: projectDtoSchema,
    deleted: z.literal(true),
  }),
  z.strictObject({
    key: z.literal("action"),
    action: z.enum(["category.create", "category.update"]),
    resource: categoryDtoSchema,
  }),
  z.strictObject({
    key: z.literal("action"),
    action: z.literal("category.delete"),
    resource: categoryDtoSchema,
    deleted: z.literal(true),
  }),
]);

export const contextualActionResultSchema: z.ZodType<ContextualActionResult> = z
  .strictObject({
    requestId: z.uuid(),
    actionId: z.uuid(),
    kind: contextualActionNameSchema,
    result: z.strictObject({
      outcome: z.literal("succeeded"),
      results: z.tuple([contextualStepResultSchema]),
    }),
  })
  .superRefine((val, ctx) => {
    const step = val.result.results[0];
    if (step.action !== val.kind) {
      ctx.addIssue({
        code: "custom",
        path: ["result", "results", 0, "action"],
        message: `Step action ${step.action} does not match result kind ${val.kind}`,
      });
    }
  });

export const contextualFrozenSubmissionSchema = z.strictObject({
  requestId: z.uuid(),
  values: contextualValuesSchema.optional(),
  baseUpdatedAt: isoOffsetDatetimeSchema.optional(),
});

export const contextualActionResolutionSchema: z.ZodType<ContextualActionResolution> =
  z.discriminatedUnion("status", [
    z.strictObject({ status: z.literal("ready") }),
    z.strictObject({
      status: z.literal("applying"),
      frozen: contextualFrozenSubmissionSchema,
    }),
    z.strictObject({
      status: z.literal("uncertain"),
      frozen: contextualFrozenSubmissionSchema,
      reason: z.string().trim().min(1).max(300).optional(),
    }),
    z.strictObject({
      status: z.literal("committed"),
      result: contextualActionResultSchema,
      committedAt: isoOffsetDatetimeSchema,
    }),
    z.strictObject({
      status: z.literal("rejected"),
      requestId: z.uuid(),
      code: z.string().trim().min(1).max(64),
      message: z.string().trim().min(1).max(300),
      fieldErrors: z.record(safeKeySchema, z.string().max(300)).optional(),
      requiresBaselineRecovery: z.boolean().optional(),
    }),
  ]);

const formValuePathSchema = z
  .string()
  .regex(
    /^\/forms\/[A-Za-z][A-Za-z0-9_]{0,63}\/values\/[A-Za-z][A-Za-z0-9_]{0,63}$/,
  );

const formErrorPathSchema = z
  .string()
  .regex(
    /^\/formState\/[A-Za-z][A-Za-z0-9_]{0,63}\/errors\/[A-Za-z][A-Za-z0-9_]{0,63}$/,
  );

const actionStatePathSchema = z
  .string()
  .regex(/^\/actionState\/[A-Za-z][A-Za-z0-9_]{0,63}$/);

const actionRecoveryPathSchema = z
  .string()
  .regex(/^\/actionRecovery\/[A-Za-z][A-Za-z0-9_]{0,63}$/);

const contextualPurposeSchema = z.enum([
  "task.edit",
  "task.create",
  "project.edit",
  "project.create",
  "category.edit",
  "category.create",
]);

const compiledContextualInputSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Input"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: contextualPurposeSchema,
  fieldRole: z.enum(["title", "name"]),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  rules: z.strictObject({
    required: z.literal(true),
    minLength: z.literal(1),
    maxLength: z.union([z.literal(100), z.literal(200)]),
  }),
});

const compiledContextualTextareaSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Textarea"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: contextualPurposeSchema,
  fieldRole: z.literal("description"),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  rules: z.strictObject({
    required: z.literal(false),
    maxLength: z.union([z.literal(500), z.literal(1000)]),
  }),
});

const compiledContextualSelectSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Select"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: contextualPurposeSchema,
  fieldRole: z.enum(["priority", "status", "categoryId", "projectId"]),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  options: z
    .array(contextualSelectOptionSchema)
    .max(UI_CONTEXTUAL_LIMITS.MAX_REFERENCE_OPTIONS + 1),
  nullable: z.boolean().optional(),
  truncated: z.boolean().optional(),
});

const compiledContextualRadioGroupSchema = z.strictObject({
  id: keySchema,
  component: z.literal("RadioGroup"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: contextualPurposeSchema,
  fieldRole: z.enum(["priority", "status"]),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  options: z.array(contextualSelectOptionSchema).min(1).max(8),
});

const compiledContextualDateTimeInputSchema = z.strictObject({
  id: keySchema,
  component: z.literal("DateTimeInput"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: z.enum(["task.edit", "task.create"]),
  fieldRole: z.enum(["startDate", "dueDate"]),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  nullable: z.literal(true),
});

const compiledContextualColorInputSchema = z.strictObject({
  id: keySchema,
  component: z.literal("ColorInput"),
  label: controlLabelSchema,
  formKey: safeKeySchema,
  fieldKey: safeKeySchema,
  purpose: z.enum(["project.edit", "project.create"]),
  fieldRole: z.literal("color"),
  value: z.strictObject({ path: formValuePathSchema }),
  error: z.strictObject({ path: formErrorPathSchema }),
  rules: z.strictObject({
    required: z.literal(false),
    pattern: z.literal("^#[0-9A-Fa-f]{6}$"),
  }),
});

const compiledContextualButtonSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Button"),
  label: z.string().trim().min(1).max(80),
  action: z.strictObject({
    event: z.strictObject({
      name: z.literal("dispatch"),
      context: z.strictObject({
        actionId: z.uuid(),
        formKey: safeKeySchema.optional(),
      }),
    }),
  }),
  actionState: z.strictObject({ path: actionStatePathSchema }),
  actionRecovery: z.strictObject({ path: actionRecoveryPathSchema }),
});

const compiledContextualComponentSchema = z.discriminatedUnion("component", [
  compiledContextualButtonSchema,
  compiledContextualInputSchema,
  compiledContextualTextareaSchema,
  compiledContextualSelectSchema,
  compiledContextualRadioGroupSchema,
  compiledContextualDateTimeInputSchema,
  compiledContextualColorInputSchema,
  ...compiledPresentationComponentSchemas,
]);

const compiledContextualFormStateEntrySchema = z.strictObject({
  dirty: z.boolean(),
  errors: z.record(safeKeySchema, z.string()),
  baseline: contextualValuesSchema,
  baseUpdatedAt: isoOffsetDatetimeSchema.optional(),
  proposed: contextualValuesSchema.optional(),
  frozen: z.boolean().optional(),
  recoveryRequired: z.boolean().optional(),
});

const compiledContextualActionStateEntrySchema = z.strictObject({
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
});

const compiledContextualActionRecoveryEntrySchema = z.strictObject({
  resolutionHydrated: z.boolean(),
  resolution: contextualActionResolutionSchema,
  summary: contextualActionSummarySchema,
});

const compiledContextualDataModelSchema = z.strictObject({
  display: displayDataSchema,
  forms: z.record(
    safeKeySchema,
    z.strictObject({
      values: contextualValuesSchema,
    }),
  ),
  formState: z.record(safeKeySchema, compiledContextualFormStateEntrySchema),
  actionState: z.record(
    safeKeySchema,
    compiledContextualActionStateEntrySchema,
  ),
  actionRecovery: z.record(
    safeKeySchema,
    compiledContextualActionRecoveryEntrySchema,
  ),
});

export const contextualSurfaceEnvelopeSchema = z
  .strictObject({
    text: z
      .string()
      .trim()
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_FALLBACK_TEXT_LENGTH),
    a2ui: z.strictObject({
      protocolVersion: z.literal("v0.9"),
      catalogId: z.literal(UI_INTERACTIVE_V3_CATALOG_ID),
      surfaceId: z.uuid(),
      messages: z.tuple([
        z.strictObject({
          version: z.literal("v0.9"),
          createSurface: z.strictObject({
            surfaceId: z.uuid(),
            catalogId: z.literal(UI_INTERACTIVE_V3_CATALOG_ID),
          }),
        }),
        z.strictObject({
          version: z.literal("v0.9"),
          updateComponents: z.strictObject({
            surfaceId: z.uuid(),
            components: z.array(compiledContextualComponentSchema).min(1),
          }),
        }),
        z.strictObject({
          version: z.literal("v0.9"),
          updateDataModel: z.strictObject({
            surfaceId: z.uuid(),
            path: z.literal("/"),
            value: compiledContextualDataModelSchema,
          }),
        }),
      ]),
    }),
  })
  .refine(
    (env) =>
      Buffer.byteLength(JSON.stringify(env), "utf8") <=
      UI_CONTEXTUAL_LIMITS.MAX_PAYLOAD_BYTES,
    "Compiled contextual surface exceeds 128 KiB limit",
  );

export const parseContextualSpec = (input: unknown): ContextualSurfaceSpec => {
  if (input !== null && typeof input === "object") {
    const bytes = Buffer.byteLength(JSON.stringify(input), "utf8");
    if (bytes > UI_CONTEXTUAL_LIMITS.MAX_PAYLOAD_BYTES) {
      throw new z.ZodError([
        {
          code: "custom",
          path: [],
          message: "Contextual surface payload exceeds 128 KiB limit",
        },
      ]);
    }
  }
  return contextualSurfaceSpecSchema.parse(input);
};

export const parseStoredContextualSurface = (
  input: unknown,
): StoredContextualSurface => storedContextualSurfaceSchema.parse(input);

export const parseContextualSurfaceEnvelope = (input: unknown) =>
  contextualSurfaceEnvelopeSchema.parse(input);

export const parseContextualActionResult = (
  input: unknown,
): ContextualActionResult => contextualActionResultSchema.parse(input);

export const parseContextualActionResolution = (
  input: unknown,
): ContextualActionResolution => contextualActionResolutionSchema.parse(input);
