import { z } from "zod";
import { A2UI_CONFIG } from "../../config/A2UI/a2ui.js";
import {
  UI_COMPOSITION_CATALOG_ID,
  type DisplayDataValue,
  type DisplayScalar,
  type StoredCompositionSurface,
  type SurfaceSpec,
  type UiNode,
  type UiSurfaceEnvelope,
  type UiSurfaceMode,
} from "../../types/A2UI/IUiSurface.js";
import { proposalViewSchema } from "./a2uiValidation.js";

export const UI_SURFACE_LIMITS = {
  MAX_COMPONENTS: 100,
  MAX_DEPTH: 10,
  MAX_TABLE_COLUMNS: 12,
  MAX_TABLE_ROWS: 50,
  MAX_CHART_SERIES: 4,
  MAX_DIAGRAM_LENGTH: 4000,
  MAX_FALLBACK_TEXT_LENGTH: 8000,
  MAX_PAYLOAD_BYTES: A2UI_CONFIG.MAX_PAYLOAD_BYTES,
  MAX_MESSAGES: A2UI_CONFIG.MAX_MESSAGES_PER_ENVELOPE,
} as const;

const FORBIDDEN_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  ...Object.getOwnPropertyNames(Object.prototype),
]);

const KEY_REGEX = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const DISPLAY_PATH_REGEX = /^\/display\/([A-Za-z][A-Za-z0-9_]{0,63})$/;

export function isValidKeyName(value: string): boolean {
  return KEY_REGEX.test(value) && !FORBIDDEN_KEYS.has(value);
}

export function extractDisplayKey(path: string): string | null {
  const match = DISPLAY_PATH_REGEX.exec(path);
  if (!match) return null;
  const key = match[1];
  return isValidKeyName(key) ? key : null;
}

export const keySchema = z
  .string()
  .refine(
    isValidKeyName,
    "Invalid identifier or forbidden prototype property name",
  );

export const displayPathSchema = z
  .string()
  .refine(
    (value) => extractDisplayKey(value) !== null,
    "Display path must match /display/<key> with a valid key name",
  );

export const displayScalarSchema: z.ZodType<DisplayScalar> = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export const spacingSchema = z.enum(["none", "sm", "md", "lg"]);

export const uiToneSchema = z.enum([
  "default",
  "accent",
  "success",
  "warning",
  "danger",
]);

export const semanticRoleSchema = z.enum([
  "total",
  "pending",
  "in-progress",
  "completed",
  "given-up",
]);

export const cardToneSchema = z.enum(["default", "accent", "muted"]);

export const chartTypeSchema = z.enum(["bar", "line", "doughnut"]);

export const displayValueSchema = z.union([
  z.strictObject({
    literal: displayScalarSchema,
  }),
  z.strictObject({
    path: displayPathSchema,
  }),
]);

export const diagramValueSchema = z.union([
  z.strictObject({
    literal: z
      .string()
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_DIAGRAM_LENGTH)
      .refine((v) => v.trim().length > 0, "Diagram code must not be blank"),
  }),
  z.strictObject({
    path: displayPathSchema,
  }),
]);

export const tableColumnSchema = z.strictObject({
  key: keySchema,
  label: z.string().trim().min(1).max(200),
});

export const chartSeriesSchema = z.strictObject({
  key: keySchema,
  label: z.string().trim().min(1).max(200),
  semantic: semanticRoleSchema.optional(),
});

const columnNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Column"),
  children: z.array(keySchema).max(UI_SURFACE_LIMITS.MAX_COMPONENTS),
  gap: spacingSchema,
});

const rowNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Row"),
  children: z.array(keySchema).max(UI_SURFACE_LIMITS.MAX_COMPONENTS),
  gap: spacingSchema,
});

const cardNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Card"),
  children: z.array(keySchema).max(UI_SURFACE_LIMITS.MAX_COMPONENTS),
  title: z.string().trim().min(1).max(200).optional(),
  subtitle: z.string().trim().min(1).max(300).optional(),
  tone: cardToneSchema.optional(),
});

const textNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Text"),
  value: displayValueSchema,
  emphasis: z.enum(["normal", "muted", "heading"]),
});

const statNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Stat"),
  label: z.string().trim().min(1).max(120),
  value: displayValueSchema,
  caption: z.string().trim().min(1).max(200).optional(),
  progress: z.number().finite().min(0).max(100).optional(),
  tone: uiToneSchema.optional(),
  semantic: semanticRoleSchema.optional(),
});

const tableNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Table"),
  columns: z
    .array(tableColumnSchema)
    .min(1)
    .max(UI_SURFACE_LIMITS.MAX_TABLE_COLUMNS),
  rowsPath: displayPathSchema,
});

const chartNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Chart"),
  chartType: chartTypeSchema,
  title: z.string().trim().min(1).max(200).optional(),
  rowsPath: displayPathSchema,
  labelKey: keySchema,
  rowSemanticKey: keySchema.optional(),
  series: z
    .array(chartSeriesSchema)
    .min(1)
    .max(UI_SURFACE_LIMITS.MAX_CHART_SERIES),
});

const diagramNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("Diagram"),
  title: z.string().trim().min(1).max(200).optional(),
  value: diagramValueSchema,
});

const taskProposalFormNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("TaskProposalForm"),
});

const taskListNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("TaskList"),
});

const taskProposalActionsNodeSchema = z.strictObject({
  id: keySchema,
  component: z.literal("TaskProposalActions"),
});

export const presentationNodeSchemas = [
  columnNodeSchema,
  rowNodeSchema,
  cardNodeSchema,
  textNodeSchema,
  statNodeSchema,
  tableNodeSchema,
  chartNodeSchema,
  diagramNodeSchema,
] as const;

export const presentationUiNodeSchema = z.discriminatedUnion("component", [
  ...presentationNodeSchemas,
]);

export const uiNodeSchema = z.discriminatedUnion("component", [
  ...presentationNodeSchemas,
  taskProposalFormNodeSchema,
  taskListNodeSchema,
  taskProposalActionsNodeSchema,
]);

const displayRowRecordSchema = z
  .record(z.string(), displayScalarSchema)
  .superRefine((row, ctx) => {
    for (const key of Object.keys(row)) {
      if (!isValidKeyName(key)) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Invalid row key: ${key}`,
        });
      }
    }
  });

export const displayDataValueSchema = z.union([
  displayScalarSchema,
  z.array(displayRowRecordSchema).max(UI_SURFACE_LIMITS.MAX_TABLE_ROWS),
]);

export const displayDataSchema = z
  .record(z.string(), displayDataValueSchema)
  .superRefine((record, ctx) => {
    for (const key of Object.keys(record)) {
      if (!isValidKeyName(key)) {
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Invalid displayData key: ${key}`,
        });
      }
    }
  });

type GraphNodeLike = { id: string; component: string; children?: string[] };

function getChildrenIds(node: GraphNodeLike): string[] {
  if (
    (node.component === "Column" ||
      node.component === "Row" ||
      node.component === "Card") &&
    Array.isArray(node.children)
  ) {
    return node.children;
  }
  return [];
}

export function validateSurfaceTree(
  components: readonly GraphNodeLike[],
  ctx: z.RefinementCtx,
): void {
  const nodeById = new Map<string, { node: GraphNodeLike; index: number }>();

  for (let i = 0; i < components.length; i++) {
    const node = components[i];
    if (nodeById.has(node.id)) {
      ctx.addIssue({
        code: "custom",
        path: ["components", i, "id"],
        message: `Duplicate component ID: ${node.id}`,
      });
    } else {
      nodeById.set(node.id, { node, index: i });
    }
  }

  if (!nodeById.has("root")) {
    ctx.addIssue({
      code: "custom",
      path: ["components"],
      message: "Surface must contain a root component with id 'root'",
    });
    return;
  }

  // Validate child existence and single-parent tree constraint before traversal
  const parentByChild = new Map<string, string>();
  for (let i = 0; i < components.length; i++) {
    const node = components[i];
    const children = getChildrenIds(node);
    const seenInParent = new Set<string>();

    for (let cIdx = 0; cIdx < children.length; cIdx++) {
      const childId = children[cIdx];
      if (!nodeById.has(childId)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "children", cIdx],
          message: `Referenced child '${childId}' does not exist`,
        });
        continue;
      }
      if (childId === "root") {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "children", cIdx],
          message: "Root component cannot be referenced as a child",
        });
        continue;
      }
      if (seenInParent.has(childId) || parentByChild.has(childId)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "children", cIdx],
          message: `Component '${childId}' has multiple parents`,
        });
        continue;
      }
      seenInParent.add(childId);
      parentByChild.set(childId, node.id);
    }
  }

  // Iterative DFS from root to verify acyclic tree, max depth, and full reachability
  const visited = new Set<string>();
  const activeAncestors = new Set<string>();
  const stack: Array<{ id: string; depth: number; entering: boolean }> = [
    { id: "root", depth: 1, entering: true },
  ];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    if (!frame.entering) {
      activeAncestors.delete(frame.id);
      continue;
    }

    if (activeAncestors.has(frame.id)) {
      const entry = nodeById.get(frame.id);
      ctx.addIssue({
        code: "custom",
        path: ["components", entry?.index ?? 0],
        message: `Cycle detected involving component '${frame.id}'`,
      });
      continue;
    }

    if (visited.has(frame.id)) {
      continue;
    }

    visited.add(frame.id);
    const entry = nodeById.get(frame.id);
    if (!entry) continue;

    if (frame.depth > UI_SURFACE_LIMITS.MAX_DEPTH) {
      ctx.addIssue({
        code: "custom",
        path: ["components", entry.index],
        message: `Component tree exceeds maximum depth of ${UI_SURFACE_LIMITS.MAX_DEPTH}`,
      });
      continue;
    }

    const children = getChildrenIds(entry.node);
    if (children.length > 0) {
      activeAncestors.add(frame.id);
      stack.push({ id: frame.id, depth: frame.depth, entering: false });
      for (let i = children.length - 1; i >= 0; i--) {
        const childId = children[i];
        if (nodeById.has(childId)) {
          stack.push({
            id: childId,
            depth: frame.depth + 1,
            entering: true,
          });
        }
      }
    }
  }

  if (visited.size !== nodeById.size) {
    for (const [id, entry] of nodeById.entries()) {
      if (!visited.has(id)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", entry.index, "id"],
          message: `Component '${id}' is unreachable from root`,
        });
      }
    }
  }
}

export function validateDisplayBindings(
  components: readonly GraphNodeLike[],
  displayData: Record<string, DisplayDataValue>,
  ctx: z.RefinementCtx,
): void {
  for (let i = 0; i < components.length; i++) {
    const node = components[i] as UiNode;
    if (
      (node.component === "Text" || node.component === "Stat") &&
      "path" in node.value
    ) {
      const key = extractDisplayKey(node.value.path);
      if (!key || !Object.prototype.hasOwnProperty.call(displayData, key)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "value", "path"],
          message: `Display path '${node.value.path}' does not exist in displayData`,
        });
      } else if (Array.isArray(displayData[key])) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "value", "path"],
          message: `${node.component} component '${node.id}' must bind to a scalar display value, not an array`,
        });
      }
    } else if (node.component === "Diagram" && "path" in node.value) {
      const key = extractDisplayKey(node.value.path);
      if (!key || !Object.prototype.hasOwnProperty.call(displayData, key)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "value", "path"],
          message: `Display path '${node.value.path}' does not exist in displayData`,
        });
      } else {
        const bound = displayData[key];
        if (
          typeof bound !== "string" ||
          bound.trim().length === 0 ||
          bound.length > UI_SURFACE_LIMITS.MAX_DIAGRAM_LENGTH
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "value", "path"],
            message: `Diagram component '${node.id}' must bind to a non-empty string (max ${UI_SURFACE_LIMITS.MAX_DIAGRAM_LENGTH} chars)`,
          });
        }
      }
    } else if (node.component === "Table") {
      const colKeys = new Set<string>();
      for (let cIdx = 0; cIdx < node.columns.length; cIdx++) {
        const colKey = node.columns[cIdx].key;
        if (colKeys.has(colKey)) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "columns", cIdx, "key"],
            message: `Duplicate table column key '${colKey}'`,
          });
        }
        colKeys.add(colKey);
      }

      const key = extractDisplayKey(node.rowsPath);
      if (!key || !Object.prototype.hasOwnProperty.call(displayData, key)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "rowsPath"],
          message: `Table rowsPath '${node.rowsPath}' does not exist in displayData`,
        });
        continue;
      }

      const rows = displayData[key];
      if (!Array.isArray(rows)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "rowsPath"],
          message: `Table rowsPath '${node.rowsPath}' must bind to an array of row objects`,
        });
        continue;
      }

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        const rowKeys = Object.keys(row);
        const missingKey = [...colKeys].find(
          (colKey) => !Object.prototype.hasOwnProperty.call(row, colKey),
        );
        const extraKey = rowKeys.find((rowKey) => !colKeys.has(rowKey));
        if (missingKey || extraKey || rowKeys.length !== colKeys.size) {
          ctx.addIssue({
            code: "custom",
            path: ["displayData", key, rIdx],
            message: `Table row ${rIdx} keys must match declared table columns`,
          });
        }
      }
    } else if (node.component === "Chart") {
      if (node.chartType === "doughnut" && node.series.length !== 1) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "series"],
          message: "Doughnut chart must declare exactly 1 series",
        });
      }

      const hasSeriesSemantic = node.series.some(
        (s) => s.semantic !== undefined,
      );
      if (node.rowSemanticKey && hasSeriesSemantic) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "rowSemanticKey"],
          message:
            "Chart cannot specify both rowSemanticKey and series semantic roles",
        });
      }
      if (node.rowSemanticKey) {
        if (node.chartType === "line" || node.series.length !== 1) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "rowSemanticKey"],
            message:
              "rowSemanticKey is supported only for single-series bar or doughnut charts",
          });
        }
        if (node.rowSemanticKey === node.labelKey) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "rowSemanticKey"],
            message: "rowSemanticKey must not equal labelKey",
          });
        }
      }
      if (hasSeriesSemantic && node.chartType === "doughnut") {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "series"],
          message:
            "Doughnut chart does not support series semantic roles; use rowSemanticKey",
        });
      }

      const seriesKeys = new Set<string>();
      for (let sIdx = 0; sIdx < node.series.length; sIdx++) {
        const sKey = node.series[sIdx].key;
        if (node.rowSemanticKey && sKey === node.rowSemanticKey) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "series", sIdx, "key"],
            message: `Chart series key '${sKey}' must not equal rowSemanticKey`,
          });
        }
        if (sKey === node.labelKey) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "series", sIdx, "key"],
            message: `Chart series key '${sKey}' must not equal labelKey`,
          });
        }
        if (seriesKeys.has(sKey)) {
          ctx.addIssue({
            code: "custom",
            path: ["components", i, "series", sIdx, "key"],
            message: `Duplicate chart series key '${sKey}'`,
          });
        }
        seriesKeys.add(sKey);
      }

      const key = extractDisplayKey(node.rowsPath);
      if (!key || !Object.prototype.hasOwnProperty.call(displayData, key)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "rowsPath"],
          message: `Chart rowsPath '${node.rowsPath}' does not exist in displayData`,
        });
        continue;
      }

      const rows = displayData[key];
      if (!Array.isArray(rows)) {
        ctx.addIssue({
          code: "custom",
          path: ["components", i, "rowsPath"],
          message: `Chart rowsPath '${node.rowsPath}' must bind to an array of row objects`,
        });
        continue;
      }

      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        if (
          !Object.prototype.hasOwnProperty.call(row, node.labelKey) ||
          row[node.labelKey] === null ||
          row[node.labelKey] === undefined
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["displayData", key, rIdx, node.labelKey],
            message: `Chart row ${rIdx} is missing non-null labelKey '${node.labelKey}'`,
          });
        }
        for (const sKey of seriesKeys) {
          const val = row[sKey];
          if (typeof val !== "number" || !Number.isFinite(val)) {
            ctx.addIssue({
              code: "custom",
              path: ["displayData", key, rIdx, sKey],
              message: `Chart row ${rIdx} series '${sKey}' must be a finite number`,
            });
          } else if (node.chartType === "doughnut" && val < 0) {
            ctx.addIssue({
              code: "custom",
              path: ["displayData", key, rIdx, sKey],
              message: `Doughnut chart row ${rIdx} series '${sKey}' must be >= 0`,
            });
          }
        }
        if (node.rowSemanticKey) {
          const roleVal = row[node.rowSemanticKey];
          if (!semanticRoleSchema.safeParse(roleVal).success) {
            ctx.addIssue({
              code: "custom",
              path: ["displayData", key, rIdx, node.rowSemanticKey],
              message: `Chart row ${rIdx} '${node.rowSemanticKey}' must be a canonical semantic role`,
            });
          }
        }
      }
    }
  }
}

function validateGraphAndBindings(
  spec: SurfaceSpec,
  mode: UiSurfaceMode,
  ctx: z.RefinementCtx,
): void {
  let formCount = 0;
  let listCount = 0;
  let actionsCount = 0;

  for (const node of spec.components) {
    if (node.component === "TaskProposalForm") formCount++;
    if (node.component === "TaskList") listCount++;
    if (node.component === "TaskProposalActions") actionsCount++;
  }

  if (mode === "readonly") {
    if (formCount > 0 || listCount > 0 || actionsCount > 0) {
      ctx.addIssue({
        code: "custom",
        path: ["components"],
        message: "Read-only surfaces cannot include task proposal components",
      });
    }
  } else {
    const validSingleForm =
      formCount === 1 && listCount === 0 && actionsCount === 0;
    const validSplitProposal =
      formCount === 0 && listCount === 1 && actionsCount === 1;
    if (!validSingleForm && !validSplitProposal) {
      ctx.addIssue({
        code: "custom",
        path: ["components"],
        message:
          "Proposal surface must contain either exactly one TaskProposalForm or one TaskList and one TaskProposalActions",
      });
    }
  }

  validateSurfaceTree(spec.components, ctx);
  validateDisplayBindings(spec.components, spec.displayData, ctx);
}

export const surfaceSpecBaseSchema = z.strictObject({
  fallbackText: z
    .string()
    .min(1)
    .max(UI_SURFACE_LIMITS.MAX_FALLBACK_TEXT_LENGTH)
    .refine(
      (value) => value.trim().length > 0,
      "Fallback text must not be blank",
    ),
  components: z
    .array(uiNodeSchema)
    .min(1)
    .max(UI_SURFACE_LIMITS.MAX_COMPONENTS),
  displayData: displayDataSchema,
});

export function createSurfaceSpecSchema(
  mode: UiSurfaceMode,
): z.ZodType<SurfaceSpec> {
  return surfaceSpecBaseSchema.superRefine((spec, ctx) => {
    validateGraphAndBindings(spec, mode, ctx);
  });
}

export function parseSurfaceSpec(
  input: unknown,
  mode: UiSurfaceMode,
): SurfaceSpec {
  if (input !== null && typeof input === "object") {
    const byteLength = Buffer.byteLength(JSON.stringify(input), "utf8");
    if (byteLength > UI_SURFACE_LIMITS.MAX_PAYLOAD_BYTES) {
      throw new z.ZodError([
        {
          code: "custom",
          path: [],
          message: "Surface payload exceeds 128 KiB limit",
        },
      ]);
    }
  }
  return createSurfaceSpecSchema(mode).parse(input);
}

export const storedUiSurfaceSchema: z.ZodType<StoredCompositionSurface> =
  z.strictObject({
    catalogId: z.literal(UI_COMPOSITION_CATALOG_ID),
    surfaceId: z.uuid(),
    spec: surfaceSpecBaseSchema,
  });

const proposalBindingSchema = z.strictObject({ path: z.literal("/proposal") });
const requestIdBindingSchema = z.strictObject({
  path: z.literal("/requestId"),
});
const compiledActionSchema = (name: "save" | "confirm" | "cancel") =>
  z.strictObject({
    event: z.strictObject({
      name: z.literal(name),
      context: z.strictObject({
        proposal: proposalBindingSchema,
        requestId: requestIdBindingSchema,
      }),
    }),
  });

export const compiledPresentationComponentSchemas = [
  columnNodeSchema,
  rowNodeSchema,
  cardNodeSchema,
  z.strictObject({
    id: keySchema,
    component: z.literal("Text"),
    value: z.union([
      displayScalarSchema,
      z.strictObject({ path: displayPathSchema }),
    ]),
    emphasis: z.enum(["normal", "muted", "heading"]),
  }),
  z.strictObject({
    id: keySchema,
    component: z.literal("Stat"),
    label: z.string().trim().min(1).max(120),
    value: z.union([
      displayScalarSchema,
      z.strictObject({ path: displayPathSchema }),
    ]),
    caption: z.string().trim().min(1).max(200).optional(),
    progress: z.number().finite().min(0).max(100).optional(),
    tone: uiToneSchema.optional(),
    semantic: semanticRoleSchema.optional(),
  }),
  z.strictObject({
    id: keySchema,
    component: z.literal("Table"),
    columns: z
      .array(tableColumnSchema)
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_TABLE_COLUMNS),
    rows: z.strictObject({ path: displayPathSchema }),
  }),
  z.strictObject({
    id: keySchema,
    component: z.literal("Chart"),
    chartType: chartTypeSchema,
    title: z.string().trim().min(1).max(200).optional(),
    rows: z.strictObject({ path: displayPathSchema }),
    labelKey: keySchema,
    rowSemanticKey: keySchema.optional(),
    series: z
      .array(chartSeriesSchema)
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_CHART_SERIES),
  }),
  z.strictObject({
    id: keySchema,
    component: z.literal("Diagram"),
    title: z.string().trim().min(1).max(200).optional(),
    value: z.union([
      z.string().min(1).max(UI_SURFACE_LIMITS.MAX_DIAGRAM_LENGTH),
      z.strictObject({ path: displayPathSchema }),
    ]),
  }),
] as const;

const compiledComponentSchema = z.discriminatedUnion("component", [
  ...compiledPresentationComponentSchemas,
  z.strictObject({
    id: keySchema,
    component: z.literal("TaskProposalForm"),
    proposal: proposalBindingSchema,
    saveAction: compiledActionSchema("save"),
    confirmAction: compiledActionSchema("confirm"),
    cancelAction: compiledActionSchema("cancel"),
  }),
  z.strictObject({
    id: keySchema,
    component: z.literal("TaskList"),
    proposal: proposalBindingSchema,
  }),
  z.strictObject({
    id: keySchema,
    component: z.literal("TaskProposalActions"),
    proposal: proposalBindingSchema,
    saveAction: compiledActionSchema("save"),
    confirmAction: compiledActionSchema("confirm"),
    cancelAction: compiledActionSchema("cancel"),
  }),
]);

const compiledDataModelValueSchema = z.strictObject({
  display: displayDataSchema,
  proposal: z.lazy(() => proposalViewSchema).optional(),
});

const compiledMessageSchema = z.union([
  z.strictObject({
    version: z.literal("v0.9"),
    createSurface: z.strictObject({
      surfaceId: z.uuid(),
      catalogId: z.literal(UI_COMPOSITION_CATALOG_ID),
    }),
  }),
  z.strictObject({
    version: z.literal("v0.9"),
    updateComponents: z.strictObject({
      surfaceId: z.uuid(),
      components: z
        .array(compiledComponentSchema)
        .min(1)
        .max(UI_SURFACE_LIMITS.MAX_COMPONENTS),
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
]);

export const uiSurfaceEnvelopeSchema: z.ZodType<UiSurfaceEnvelope> = z
  .strictObject({
    text: z
      .string()
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_FALLBACK_TEXT_LENGTH)
      .refine((v) => v.trim().length > 0, "Text must not be blank"),
    a2ui: z.strictObject({
      protocolVersion: z.literal("v0.9"),
      catalogId: z.literal(UI_COMPOSITION_CATALOG_ID),
      surfaceId: z.uuid(),
      messages: z
        .array(compiledMessageSchema)
        .min(1)
        .max(UI_SURFACE_LIMITS.MAX_MESSAGES),
    }),
  })
  .superRefine((envelope, ctx) => {
    if (
      Buffer.byteLength(JSON.stringify(envelope), "utf8") >
      UI_SURFACE_LIMITS.MAX_PAYLOAD_BYTES
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Envelope payload exceeds 128 KiB limit",
      });
    }
  });

export function parseUiSurfaceEnvelope(input: unknown): UiSurfaceEnvelope {
  return uiSurfaceEnvelopeSchema.parse(input);
}
