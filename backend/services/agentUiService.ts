import { z } from "zod";
import type { ChatCompletionTool } from "openai/resources/chat/completions.js";
import { A2UI_CONFIG } from "../config/A2UI/a2ui.js";
import {
  UI_SKILL_IDS,
  isBlockMessagesEnabled,
  isSurfaceUpdatesEnabled,
  isUiCompositionEnabled,
  isUiContextualActionsEnabled,
  isUiFormsEnabled,
  isUiInteractiveEnabled,
} from "../config/A2UI/composition.js";
import type { RequiredSkillDocument } from "../skills/policy.js";
import { SkillError, type SkillRegistry } from "../skills/types.js";
import type { InteractiveSurfaceSpec } from "../types/A2UI/IUiAction.js";
import type { FormSurfaceSpec } from "../types/A2UI/IUiForm.js";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type ContextualSurfaceSpec,
} from "../types/A2UI/IContextualUi.js";
import type { SurfaceSpec, UiSurfaceMode } from "../types/A2UI/IUiSurface.js";
import {
  contextualSurfaceSpecSchema,
  parseContextualSpec,
} from "../validations/A2UI/contextualUiValidation.js";
import {
  formSurfaceSpecSchema,
  parseFormSpec,
} from "../validations/A2UI/formUiValidation.js";
import {
  interactiveSurfaceSpecBaseSchema,
  parseInteractiveSpec,
} from "../validations/A2UI/interactiveUiValidation.js";
import {
  parseSurfaceSpec,
  surfaceSpecBaseSchema,
} from "../validations/A2UI/uiSurfaceValidation.js";
import {
  parseSurfaceUpdateInput,
  surfaceUpdateInputSchema,
  type SurfaceUpdateInput,
} from "./replySurfaceUpdateService.js";

export const MAX_UI_TOOL_ARGUMENT_BYTES = A2UI_CONFIG.MAX_PAYLOAD_BYTES;

export type UiCapability = Readonly<{
  enabled: boolean;
  skillIds: readonly string[];
}>;

const DISABLED_CAPABILITY: UiCapability = Object.freeze({
  enabled: false,
  skillIds: Object.freeze([]),
});

export function resolveUiCapability(registry: SkillRegistry): UiCapability {
  if (!isUiCompositionEnabled()) {
    return DISABLED_CAPABILITY;
  }

  for (const skillId of UI_SKILL_IDS) {
    try {
      registry.read(skillId);
    } catch (error) {
      console.warn({
        event: "ui_capability_disabled_missing_skill",
        skillId,
        code: error instanceof SkillError ? error.code : "SKILL_NOT_FOUND",
      });
      return DISABLED_CAPABILITY;
    }
  }

  return Object.freeze({
    enabled: true,
    skillIds: Object.freeze([...UI_SKILL_IDS]),
  });
}

export function buildUiSkillRequirements(
  registry: SkillRegistry,
  capability: UiCapability,
): ReadonlyMap<string, readonly RequiredSkillDocument[]> {
  if (!capability.enabled || capability.skillIds.length === 0) {
    return new Map();
  }

  const requiredDocs = Object.freeze(
    capability.skillIds.map((skillId) =>
      Object.freeze({
        skillId,
        document: registry.read(skillId).document,
      }),
    ),
  );

  return new Map<string, readonly RequiredSkillDocument[]>([
    ["present_ui", requiredDocs],
    ["present_interactive_ui", requiredDocs],
    ["propose_tasks_presentation", requiredDocs],
    ["emit_reply_block_readonly", requiredDocs],
    ["emit_reply_block_interactive", requiredDocs],
    ["update_reply_surface", requiredDocs],
  ]);
}

export function formatDeveloperUiSkillContext(
  registry: SkillRegistry,
  capability: UiCapability,
): string {
  if (!capability.enabled || capability.skillIds.length === 0) {
    return "";
  }
  const byId = new Map(registry.list().map((s) => [s.id, s]));
  const summaries = capability.skillIds
    .map((id) => byId.get(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => ({ id: s.id, description: s.description }));

  const interactiveGuidance = isUiInteractiveEnabled()
    ? `\nInteractive task action surfaces (present_interactive_ui) are enabled for existing owned tasks (currently action "task.complete"). Resolve task IDs first via read tools, load ui-composition, and never use present_interactive_ui during task proposals or proposal continuations.`
    : "";

  const formGuidance =
    isUiInteractiveEnabled() && isUiFormsEnabled()
      ? `\nInteractive v2 form surfaces (catalog "urn:orbit:a2ui:interactive:v2" via present_interactive_ui or emit_reply_block) are enabled: use bounded Input and Select controls with Button action "task.update" (purpose "task.edit" for existing owned tasks). Search/filter forms have been removed; use read tools and natural text or Markdown tables. Never invent options, validators, or endpoints.`
      : "";

  const contextualGuidance = isUiContextualActionsEnabled()
    ? `\nContextual interactive v3 surfaces (explicit catalogId "urn:orbit:a2ui:interactive:v3" via present_interactive_ui or emit_reply_block) are enabled: compose focused single-resource forms (task/project/category create or edit with only the requested fields) using Input, Textarea, Select, RadioGroup, DateTimeInput, or ColorInput, or finite fixed update/delete Button actions across the nine workspace operations. Read owned target IDs first, treat initialValues as unsaved drafts, never invent options/validators/endpoints, and never use contextual UI to bypass Auto direct writes, Ask previews, or task proposals.`
    : "";

  const blockGuidance = isBlockMessagesEnabled()
    ? `\nMulti-block replies (emit_reply_block) are enabled for ordered text, readonly, and interactive UI blocks. Load ui-composition before emitting readonly or interactive blocks.`
    : "";

  const surfaceUpdateGuidance = isSurfaceUpdatesEnabled()
    ? `\nCoherent surface updates (update_reply_surface) are enabled to update presentation nodes or /display values on an emitted surface using surfaceId and baseRevision without mutating forms, controls, or actions.`
    : "";

  return `Developer UI composition capability is enabled (${JSON.stringify(summaries)}). Call load_skill for ui-composition before calling present_ui or passing presentation to propose_tasks. Gather required real data first, never invent numbers, never mutate tasks just to render UI, and write the concise user-facing takeaway in companionText.${interactiveGuidance}${formGuidance}${contextualGuidance}${blockGuidance}${surfaceUpdateGuidance}`;
}

const uiCompanionTextSchema = z
  .string()
  .trim()
  .min(1)
  .max(600)
  .describe(
    "One or two natural sentences in the user's language. Answer their question or explain why these tasks fit their request. This appears as chat text above the component. Leave table rows, task lists, and raw dates to the component.",
  );

export const uiCompanionTextParameter = z.toJSONSchema(uiCompanionTextSchema, {
  target: "openapi-3.0",
});

export function readUiCompanionText(input: unknown): string | undefined {
  const parsed = uiCompanionTextSchema.safeParse(input);
  return parsed.success ? parsed.data : undefined;
}

const surfaceSpecJsonSchema = z.toJSONSchema(surfaceSpecBaseSchema) as Record<
  string,
  unknown
>;

export const presentUiTool: ChatCompletionTool = {
  type: "function",
  function: {
    name: "present_ui",
    description:
      "Answer in companionText, then present a validated read-only A2UI surface that supports the answer. Ends the turn.",
    parameters: z.toJSONSchema(
      surfaceSpecBaseSchema.extend({ companionText: uiCompanionTextSchema }),
    ),
  },
};

export const presentInteractiveUiTool: ChatCompletionTool = {
  type: "function",
  function: {
    name: "present_interactive_ui",
    description:
      "Answer in companionText, then present a validated interactive A2UI surface with bounded task.complete Button controls for existing owned tasks. Does not mutate tasks during generation; ends the turn.",
    parameters: z.toJSONSchema(
      interactiveSurfaceSpecBaseSchema.extend({
        companionText: uiCompanionTextSchema,
      }),
      { unrepresentable: "any" },
    ),
  },
};

const presentFormUiTool: Extract<ChatCompletionTool, { type: "function" }> = {
  type: "function",
  function: {
    name: "present_interactive_ui",
    description:
      "Answer in companionText, then present a validated interactive v1 action card (task.complete) or v2 edit surface (Input/Select with task.update; no search/filter forms). Does not mutate tasks during generation; ends the turn.",
    parameters: z.toJSONSchema(
      z.union([
        interactiveSurfaceSpecBaseSchema.extend({
          companionText: uiCompanionTextSchema,
        }),
        z.strictObject({
          companionText: uiCompanionTextSchema,
          fallbackText: z.string().trim().min(1).max(8000),
          components: z
            .array(z.record(z.string(), z.unknown()))
            .min(1)
            .max(100),
          displayData: z.record(z.string(), z.unknown()),
          forms: z.record(z.string(), z.unknown()),
          actions: z.record(z.string(), z.unknown()),
        }),
      ]),
      { unrepresentable: "any" },
    ),
  },
};

const v2FormSurfaceProperties = {
  fallbackText: { type: "string", minLength: 1, maxLength: 8000 },
  components: {
    type: "array",
    description:
      "Layout nodes (Column, Row, Card, Text, Stat, Table, Chart, Diagram), Button ({ id, component: 'Button', label, actionKey }), and form controls ({ id, component: 'Input' | 'Select' | 'Slider', label, formKey, fieldKey }). Control nodes accept ONLY id, component, label, formKey, fieldKey (never pass options, value, min, max, or placeholder—the server injects them). Do not create search/filter forms. Read tools return data for natural text or Markdown tables.",
    items: { type: "object" },
  },
  displayData: { type: "object" },
  forms: {
    type: "object",
    description:
      "Map of formKey -> { purpose, fields }. For purpose 'task.edit': fields MUST include BOTH { title: '<titleFieldKey>', priority: '<priorityFieldKey>' } with an Input for title and Select for priority (even if only editing priority). Search/filter forms are removed.",
    additionalProperties: {
      type: "object",
      required: ["purpose", "fields"],
      properties: {
        purpose: { type: "string", enum: ["task.edit"] },
        fields: {
          type: "object",
          description:
            "task.edit requires { title, priority }. Read queries must not create forms.",
        },
      },
    },
  },
  actions: {
    type: "object",
    description:
      "Map of actionKey -> { name: 'task.update', taskId, formKey }. No read/filter action forms.",
    additionalProperties: { type: "object" },
  },
} as const;

const v3ContextualSurfaceProperties = {
  catalogId: {
    const: UI_INTERACTIVE_V3_CATALOG_ID,
    description:
      "Required explicit discriminator 'urn:orbit:a2ui:interactive:v3' for contextual forms and finite workspace actions.",
  },
  fallbackText: { type: "string", minLength: 1, maxLength: 8000 },
  components: {
    type: "array",
    description:
      "Layout nodes (Column, Row, Card, Text, Stat, Table, Chart, Diagram), Button ({ id, component: 'Button', label, actionKey }), and bounded controls ({ id, component: 'Input' | 'Textarea' | 'Select' | 'RadioGroup' | 'DateTimeInput' | 'ColorInput', label, formKey, fieldKey }). Never pass options, values, min/max, or validators on controls—the server injects them.",
    items: { type: "object" },
  },
  displayData: { type: "object" },
  forms: {
    type: "object",
    description:
      "Map of formKey -> { purpose, fields, initialValues? }. Purposes: task.edit, task.create, project.edit, project.create, category.edit, category.create. Include only relevant roles; create forms require title/name; edit forms require >=1 role; may be {} for fixed-action-only surfaces.",
    additionalProperties: {
      type: "object",
      required: ["purpose", "fields"],
      properties: {
        purpose: {
          type: "string",
          enum: [
            "task.edit",
            "task.create",
            "project.edit",
            "project.create",
            "category.edit",
            "category.create",
          ],
        },
        fields: { type: "object" },
        initialValues: { type: "object" },
      },
    },
  },
  actions: {
    type: "object",
    description:
      "Map of actionKey -> finite workspace action ({ name, formKey } for create; { name, id, formKey } for form edit; { name, id, changes } for fixed update; { name, id } for fixed delete) across task/project/category create/update/delete.",
    additionalProperties: { type: "object" },
  },
} as const;

export function buildPresentInteractiveUiTool(
  includeForms: boolean,
  includeContextual = false,
): ChatCompletionTool {
  if (!includeForms) {
    return presentInteractiveUiTool;
  }
  const v1Schema = z.toJSONSchema(
    interactiveSurfaceSpecBaseSchema.extend({
      companionText: uiCompanionTextSchema,
    }),
    { unrepresentable: "any" },
  );
  const v2Schema = {
    type: "object",
    additionalProperties: false,
    required: [
      "companionText",
      "fallbackText",
      "components",
      "displayData",
      "forms",
      "actions",
    ],
    properties: {
      companionText: uiCompanionTextParameter,
      ...v2FormSurfaceProperties,
    },
  };
  const v3Schema = {
    type: "object",
    additionalProperties: false,
    required: [
      "companionText",
      "catalogId",
      "fallbackText",
      "components",
      "displayData",
      "forms",
      "actions",
    ],
    properties: {
      companionText: uiCompanionTextParameter,
      ...v3ContextualSurfaceProperties,
    },
  };
  return {
    type: "function",
    function: {
      ...presentFormUiTool.function,
      description: includeContextual
        ? "Answer in companionText, then present a validated interactive v1/v2 surface or explicitly tagged contextual v3 surface (catalogId 'urn:orbit:a2ui:interactive:v3') with focused task/project/category forms or finite actions. Does not mutate data during generation; ends the turn."
        : presentFormUiTool.function.description,
      parameters: {
        anyOf: includeContextual
          ? [v1Schema, v2Schema, v3Schema]
          : [v1Schema, v2Schema],
      },
    },
  };
}

export const emitReplyBlockInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("text"),
    text: z
      .string()
      .trim()
      .min(1)
      .max(16000)
      .refine((v) => v.trim().length > 0, "Text block must not be blank"),
  }),
  z.strictObject({
    kind: z.literal("readonly"),
    spec: surfaceSpecBaseSchema,
  }),
  z.strictObject({
    kind: z.literal("interactive"),
    spec: interactiveSurfaceSpecBaseSchema,
  }),
]);

export const emitReplyBlockFormOnlyInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("text"),
    text: z
      .string()
      .trim()
      .min(1)
      .max(16000)
      .refine((v) => v.trim().length > 0, "Text block must not be blank"),
  }),
  z.strictObject({
    kind: z.literal("readonly"),
    spec: surfaceSpecBaseSchema,
  }),
  z.strictObject({
    kind: z.literal("interactive"),
    spec: formSurfaceSpecSchema,
  }),
]);

export const emitReplyBlockWithFormsInputSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("text"),
    text: z
      .string()
      .trim()
      .min(1)
      .max(16000)
      .refine((v) => v.trim().length > 0, "Text block must not be blank"),
  }),
  z.strictObject({
    kind: z.literal("readonly"),
    spec: surfaceSpecBaseSchema,
  }),
  z.strictObject({
    kind: z.literal("interactive"),
    spec: z.union([interactiveSurfaceSpecBaseSchema, formSurfaceSpecSchema]),
  }),
]);

export const emitReplyBlockContextualOnlyInputSchema = z.discriminatedUnion(
  "kind",
  [
    z.strictObject({
      kind: z.literal("text"),
      text: z
        .string()
        .trim()
        .min(1)
        .max(16000)
        .refine((v) => v.trim().length > 0, "Text block must not be blank"),
    }),
    z.strictObject({
      kind: z.literal("readonly"),
      spec: surfaceSpecBaseSchema,
    }),
    z.strictObject({
      kind: z.literal("interactive"),
      spec: contextualSurfaceSpecSchema,
    }),
  ],
);

export type EmitReplyBlockInput =
  | z.infer<typeof emitReplyBlockInputSchema>
  | z.infer<typeof emitReplyBlockWithFormsInputSchema>
  | z.infer<typeof emitReplyBlockContextualOnlyInputSchema>;

const emitReplyBlockReadonlySchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("text"),
    text: z.string().trim().min(1).max(16000),
  }),
  z.strictObject({
    kind: z.literal("readonly"),
    spec: surfaceSpecBaseSchema,
  }),
]);

export function buildEmitReplyBlockTool(
  includeInteractive: boolean,
  includeForms = false,
  includeContextual = false,
): ChatCompletionTool {
  if (!includeInteractive) {
    return {
      type: "function",
      function: {
        name: "emit_reply_block",
        description:
          "Emit one validated text or readonly UI block into the current reply and continue generating further text or blocks.",
        parameters: z.toJSONSchema(emitReplyBlockReadonlySchema, {
          unrepresentable: "any",
        }),
      },
    };
  }
  if (!includeForms) {
    return {
      type: "function",
      function: {
        name: "emit_reply_block",
        description:
          "Emit one validated text, readonly UI, or (when enabled) interactive UI block into the current reply and continue generating further text or blocks.",
        parameters: z.toJSONSchema(emitReplyBlockInputSchema, {
          unrepresentable: "any",
        }),
      },
    };
  }
  const baseParams = z.toJSONSchema(emitReplyBlockInputSchema, {
    unrepresentable: "any",
  }) as { anyOf?: unknown[] };
  const formBlockParams = {
    type: "object",
    additionalProperties: false,
    required: ["kind", "spec"],
    properties: {
      kind: { const: "interactive" },
      spec: {
        type: "object",
        description:
          "Interactive v2 edit spec supporting Input, Select and task.update. Search/filter forms are removed. Control nodes take ONLY { id, component, label, formKey, fieldKey }.",
        required: [
          "fallbackText",
          "components",
          "displayData",
          "forms",
          "actions",
        ],
        properties: v2FormSurfaceProperties,
      },
    },
  };
  const contextualBlockParams = {
    type: "object",
    additionalProperties: false,
    required: ["kind", "spec"],
    properties: {
      kind: { const: "interactive" },
      spec: {
        type: "object",
        additionalProperties: false,
        description:
          "Contextual v3 spec (explicit catalogId 'urn:orbit:a2ui:interactive:v3') supporting focused task/project/category forms and finite fixed update/delete actions.",
        required: [
          "catalogId",
          "fallbackText",
          "components",
          "displayData",
          "forms",
          "actions",
        ],
        properties: v3ContextualSurfaceProperties,
      },
    },
  };
  const extraBranches = includeContextual
    ? [formBlockParams, contextualBlockParams]
    : [formBlockParams];
  return {
    type: "function",
    function: {
      name: "emit_reply_block",
      description: includeContextual
        ? "Emit one validated text, readonly UI, or interactive v1/v2/contextual v3 UI block into the current reply and continue generating further text or blocks."
        : "Emit one validated text, readonly UI, or interactive v1/v2 form UI block into the current reply and continue generating further text or blocks.",
      parameters: baseParams.anyOf
        ? { anyOf: [...baseParams.anyOf, ...extraBranches] }
        : { anyOf: [baseParams, ...extraBranches] },
    },
  };
}

export function parseEmitReplyBlockInput(
  input: unknown,
  includeForms = false,
  includeContextual = false,
): EmitReplyBlockInput {
  if (
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    "kind" in input &&
    input.kind === "interactive" &&
    "spec" in input &&
    input.spec !== null &&
    typeof input.spec === "object" &&
    !Array.isArray(input.spec) &&
    "catalogId" in input.spec
  ) {
    const catalogId = (input.spec as { catalogId?: unknown }).catalogId;
    if (catalogId === UI_INTERACTIVE_V3_CATALOG_ID) {
      if (includeForms && includeContextual) {
        return emitReplyBlockContextualOnlyInputSchema.parse(input);
      }
      throw new Error("Contextual interactive v3 surfaces are disabled");
    }
    throw new Error(`Unsupported interactive catalogId: ${String(catalogId)}`);
  }

  if (!includeForms) {
    return emitReplyBlockInputSchema.parse(input);
  }
  if (
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    "kind" in input &&
    input.kind === "interactive" &&
    "spec" in input &&
    isFormSurfaceSpecInput(input.spec)
  ) {
    return emitReplyBlockFormOnlyInputSchema.parse(input);
  }
  return emitReplyBlockInputSchema.parse(input);
}

export function buildUpdateReplySurfaceTool(): ChatCompletionTool {
  return {
    type: "function",
    function: {
      name: "update_reply_surface",
      description:
        "Coherently update presentation nodes or displayData entries on an already emitted reply UI surface using surfaceId and current baseRevision, leaving forms, controls, and actions immutable.",
      parameters: z.toJSONSchema(surfaceUpdateInputSchema, {
        unrepresentable: "any",
      }),
    },
  };
}

export function parseUpdateReplySurfaceInput(
  input: unknown,
): SurfaceUpdateInput {
  return parseSurfaceUpdateInput(input);
}

export function buildProposeTasksTool(
  baseTool: ChatCompletionTool,
  includePresentation: boolean,
): ChatCompletionTool {
  if (!includePresentation || baseTool.type !== "function") {
    return baseTool;
  }
  const baseParams = (baseTool.function.parameters ?? {}) as {
    type?: string;
    properties?: Record<string, unknown>;
    required?: string[];
  };
  return {
    type: "function",
    function: {
      ...baseTool.function,
      parameters: {
        ...baseParams,
        properties: {
          ...(baseParams.properties ?? {}),
          presentation: {
            ...surfaceSpecJsonSchema,
            description:
              "Optional composable A2UI presentation layout containing either TaskProposalForm or TaskList + TaskProposalActions.",
          },
        },
      },
    },
  };
}

export function parseUiToolInput(
  input: unknown,
  mode: UiSurfaceMode,
): SurfaceSpec {
  return parseSurfaceSpec(input, mode);
}

export function parseInteractiveUiToolInput(
  input: unknown,
): InteractiveSurfaceSpec {
  return parseInteractiveSpec(input);
}

export function isContextualSurfaceSpecInput(input: unknown): boolean {
  return (
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    "catalogId" in input &&
    (input as { catalogId?: unknown }).catalogId ===
      UI_INTERACTIVE_V3_CATALOG_ID
  );
}

export function isFormSurfaceSpecInput(input: unknown): boolean {
  return (
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    "forms" in input
  );
}

export function parseInteractiveOrFormUiToolInput(
  input: unknown,
  includeForms: boolean,
): InteractiveSurfaceSpec | FormSurfaceSpec;
export function parseInteractiveOrFormUiToolInput(
  input: unknown,
  includeForms: boolean,
  includeContextual: boolean,
): InteractiveSurfaceSpec | FormSurfaceSpec | ContextualSurfaceSpec;
export function parseInteractiveOrFormUiToolInput(
  input: unknown,
  includeForms: boolean,
  includeContextual = false,
): InteractiveSurfaceSpec | FormSurfaceSpec | ContextualSurfaceSpec {
  if (
    input !== null &&
    typeof input === "object" &&
    !Array.isArray(input) &&
    "catalogId" in input
  ) {
    const catalogId = (input as { catalogId?: unknown }).catalogId;
    if (catalogId === UI_INTERACTIVE_V3_CATALOG_ID) {
      if (includeForms && includeContextual) {
        return parseContextualSpec(input);
      }
      throw new Error("Contextual interactive v3 surfaces are disabled");
    }
    throw new Error(`Unsupported interactive catalogId: ${String(catalogId)}`);
  }

  if (includeForms && isFormSurfaceSpecInput(input)) {
    const forms = (input as { forms?: Record<string, { purpose?: string }> })
      .forms;
    if (
      forms &&
      Object.values(forms).some((form) => form?.purpose === "tasks.preview")
    ) {
      throw new Error(
        "Search filter form has been removed. Read tasks with tools and return text or a Markdown table.",
      );
    }
    return parseFormSpec(input);
  }
  return parseInteractiveSpec(input);
}

function collectZodIssues(
  issues: readonly z.core.$ZodIssue[],
  out: { path: string; message: string }[],
): void {
  for (const issue of issues) {
    if (out.length >= 10) break;
    if (
      issue.code === "invalid_union" &&
      "errors" in issue &&
      Array.isArray(issue.errors) &&
      issue.errors.length > 0
    ) {
      const nestedIssues = (
        issue.errors as readonly (readonly z.core.$ZodIssue[])[]
      ).flat();
      if (nestedIssues.length > 0) {
        collectZodIssues(nestedIssues, out);
        continue;
      }
    }
    out.push({
      path: issue.path.join("."),
      message: issue.message,
    });
  }
}

export function formatUiValidationIssues(
  error: unknown,
): { path: string; message: string }[] {
  if (error instanceof z.ZodError) {
    const formatted: { path: string; message: string }[] = [];
    collectZodIssues(error.issues, formatted);
    return formatted;
  }
  return [
    {
      path: "",
      message:
        error instanceof Error ? error.message : "Invalid UI specification",
    },
  ];
}
