import { z } from "zod";
import type { ProposalView } from "../types/A2UI/ITaskProposal.js";
import {
  UI_INTERACTIVE_CATALOG_ID,
  type StoredInteractiveSurface,
} from "../types/A2UI/IUiAction.js";
import {
  UI_INTERACTIVE_V2_CATALOG_ID,
  type StoredFormSurface,
} from "../types/A2UI/IUiForm.js";
import {
  UI_INTERACTIVE_V3_CATALOG_ID,
  type StoredContextualSurface,
} from "../types/A2UI/IContextualUi.js";
import {
  UI_COMPOSITION_CATALOG_ID,
  type DisplayDataValue,
  type PresentationUiNode,
  type StoredCompositionSurface,
} from "../types/A2UI/IUiSurface.js";
import type {
  PublicReplyBlock,
  StoredReply,
  StoredReplyBlock,
} from "../types/IReplyBlock.js";
import {
  parseContextualSpec,
  storedContextualSurfaceSchema,
} from "../validations/A2UI/contextualUiValidation.js";
import {
  parseFormSpec,
  storedFormSurfaceSchema,
} from "../validations/A2UI/formUiValidation.js";
import {
  parseInteractiveSpec,
  storedInteractiveSurfaceSchema,
} from "../validations/A2UI/interactiveUiValidation.js";
import {
  displayDataSchema,
  parseSurfaceSpec,
  presentationUiNodeSchema,
  storedUiSurfaceSchema,
  UI_SURFACE_LIMITS,
} from "../validations/A2UI/uiSurfaceValidation.js";
import { parseStoredReply } from "../validations/replyValidation.js";
import type { DurableChatEventWriter } from "./durableChatEventWriter.js";
import { presentReplyBlock, projectReply } from "./replyPresentationService.js";
import { encodeReplyTransfer } from "./replyTransferService.js";

export const MAX_SURFACE_UPDATES_PER_TURN = 16;

const PRESENTATION_COMPONENT_TYPES = new Set<string>([
  "Column",
  "Row",
  "Card",
  "Text",
  "Stat",
  "Table",
  "Chart",
  "Diagram",
]);

export type SurfaceUpdateInput = {
  surfaceId: string;
  baseRevision: number;
  components?: PresentationUiNode[];
  displayData?: Record<string, DisplayDataValue>;
};

export const surfaceUpdateInputSchema = z
  .strictObject({
    surfaceId: z.string().trim().min(1).max(200),
    baseRevision: z.number().int().min(1),
    components: z
      .array(presentationUiNodeSchema)
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_COMPONENTS)
      .optional(),
    displayData: displayDataSchema.optional(),
  })
  .refine(
    (value) =>
      value.components !== undefined || value.displayData !== undefined,
    "At least one of components or displayData must be provided",
  );

function mergeComponents(
  existing: readonly { id: string; component: string }[],
  upserts: readonly PresentationUiNode[],
) {
  const upsertById = new Map<string, PresentationUiNode>();
  for (const node of upserts) {
    if (upsertById.has(node.id)) {
      throw new Error(
        `Duplicate component ID '${node.id}' in update_reply_surface`,
      );
    }
    upsertById.set(node.id, node);
  }

  const remaining = new Map(upsertById);
  const nonPresentationIdsBefore = new Set<string>();
  const merged = existing.map((node) => {
    const isPresentation = PRESENTATION_COMPONENT_TYPES.has(node.component);
    if (!isPresentation) {
      nonPresentationIdsBefore.add(node.id);
    }
    const replacement = remaining.get(node.id);
    if (!replacement) {
      return structuredClone(node);
    }
    if (!isPresentation) {
      throw new Error(
        `Cannot mutate non-presentation component '${node.id}' (${node.component})`,
      );
    }
    remaining.delete(node.id);
    return structuredClone(replacement);
  });

  const combined = [
    ...merged,
    ...Array.from(remaining.values()).map((n) => structuredClone(n)),
  ];

  for (const preservedId of nonPresentationIdsBefore) {
    if (!combined.some((n) => n.id === preservedId)) {
      throw new Error(
        `Non-presentation component '${preservedId}' must remain intact`,
      );
    }
  }

  return combined;
}

const FORBIDDEN_RECORD_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

function assertNoForbiddenOwnKeys(value: unknown): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoForbiddenOwnKeys(item);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_RECORD_KEYS.has(key)) {
      throw new Error(`Forbidden object key '${key}' in surface update`);
    }
    assertNoForbiddenOwnKeys(obj[key]);
  }
}

export function parseSurfaceUpdateInput(input: unknown): SurfaceUpdateInput {
  assertNoForbiddenOwnKeys(input);
  return surfaceUpdateInputSchema.parse(input);
}

export const replySurfaceUpdateService = {
  prepare(
    current: StoredReplyBlock,
    rawInput: SurfaceUpdateInput,
    options?: { currentRevision?: number },
  ): Extract<StoredReplyBlock, { kind: "ui" }> {
    if (current.kind !== "ui") {
      throw new Error("Surface updates only apply to UI reply blocks");
    }

    const parsed = parseSurfaceUpdateInput(rawInput);

    if (current.surface.surfaceId !== parsed.surfaceId) {
      throw new Error(
        `Surface ID mismatch: expected '${current.surface.surfaceId}', got '${parsed.surfaceId}'`,
      );
    }

    if (
      parsed.baseRevision !==
      (current.revision ?? options?.currentRevision ?? 1)
    ) {
      throw new Error(
        `Stale surface revision: expected ${current.revision ?? options?.currentRevision ?? 1}, got ${parsed.baseRevision}`,
      );
    }

    if (parsed.baseRevision >= 16)
      throw new Error("Surface revision limit exceeded");

    const existingComponents = current.surface.spec.components as readonly {
      id: string;
      component: string;
    }[];
    const nextComponents = parsed.components
      ? mergeComponents(existingComponents, parsed.components)
      : structuredClone(current.surface.spec.components);

    const nextDisplayData: Record<string, DisplayDataValue> = {
      ...current.surface.spec.displayData,
      ...(parsed.displayData ?? {}),
    };

    let nextSurface:
      | StoredCompositionSurface
      | StoredInteractiveSurface
      | StoredFormSurface
      | StoredContextualSurface;

    if (current.surface.catalogId === UI_COMPOSITION_CATALOG_ID) {
      const mode = current.proposalId ? "proposal" : "readonly";
      const validatedSpec = parseSurfaceSpec(
        {
          fallbackText: current.surface.spec.fallbackText,
          components: nextComponents,
          displayData: nextDisplayData,
        },
        mode,
      );
      nextSurface = storedUiSurfaceSchema.parse({
        catalogId: UI_COMPOSITION_CATALOG_ID,
        surfaceId: current.surface.surfaceId,
        spec: validatedSpec,
      });
    } else if (current.surface.catalogId === UI_INTERACTIVE_CATALOG_ID) {
      const validatedSpec = parseInteractiveSpec({
        fallbackText: current.surface.spec.fallbackText,
        components: nextComponents,
        displayData: nextDisplayData,
        actions: current.surface.spec.actions,
      });
      nextSurface = storedInteractiveSurfaceSchema.parse({
        catalogId: UI_INTERACTIVE_CATALOG_ID,
        surfaceId: current.surface.surfaceId,
        spec: validatedSpec,
        actionBindings: current.surface.actionBindings,
      });
    } else if (current.surface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID) {
      const validatedSpec = parseFormSpec({
        fallbackText: current.surface.spec.fallbackText,
        components: nextComponents,
        displayData: nextDisplayData,
        forms: current.surface.spec.forms,
        actions: current.surface.spec.actions,
      });
      nextSurface = storedFormSurfaceSchema.parse({
        catalogId: UI_INTERACTIVE_V2_CATALOG_ID,
        surfaceId: current.surface.surfaceId,
        spec: validatedSpec,
        actionBindings: current.surface.actionBindings,
        ...(current.surface.formSeeds
          ? { formSeeds: current.surface.formSeeds }
          : {}),
      });
    } else if (current.surface.catalogId === UI_INTERACTIVE_V3_CATALOG_ID) {
      const validatedSpec = parseContextualSpec({
        catalogId: UI_INTERACTIVE_V3_CATALOG_ID,
        fallbackText: current.surface.spec.fallbackText,
        components: nextComponents,
        displayData: nextDisplayData,
        forms: current.surface.spec.forms,
        actions: current.surface.spec.actions,
      });
      nextSurface = storedContextualSurfaceSchema.parse({
        catalogId: UI_INTERACTIVE_V3_CATALOG_ID,
        surfaceId: current.surface.surfaceId,
        spec: validatedSpec,
        actionBindings: current.surface.actionBindings,
        formBaselines: current.surface.formBaselines,
        formDrafts: current.surface.formDrafts,
        ...(current.surface.formOptions
          ? { formOptions: current.surface.formOptions }
          : {}),
      });
    } else {
      throw new Error("Unsupported catalog ID for surface update");
    }

    const candidateBlock: Extract<StoredReplyBlock, { kind: "ui" }> = {
      id: current.id,
      revision: parsed.baseRevision + 1,
      kind: "ui",
      surface: nextSurface,
      ...(current.proposalId ? { proposalId: current.proposalId } : {}),
    };

    // Enforce compiled payload byte limits & envelope validity before committing.
    presentReplyBlock(candidateBlock);
    return candidateBlock;
  },
};

export async function commitSurfaceUpdate(input: {
  writer: DurableChatEventWriter;
  updatedBlock: Extract<StoredReplyBlock, { kind: "ui" }>;
  toolCallId: string;
  currentReply: StoredReply;
  currentEmissions: Record<string, string>;
  currentReceipts?: Record<
    string,
    import("../types/IReplyBlock.js").ReplyUpdateReceipt
  >;
  baseRevision: number;
  nextRevision: number;
  proposals?: Map<string, ProposalView>;
}): Promise<{
  reply: StoredReply;
  emissions: Record<string, string>;
  revision: number;
  publicBlock: PublicReplyBlock;
}> {
  const receipt = input.currentReceipts?.[input.toolCallId];
  if (receipt) {
    if (
      receipt.blockId !== input.updatedBlock.id ||
      receipt.surfaceId !== input.updatedBlock.surface.surfaceId
    )
      throw new Error("Retry surface identity changed");
    return {
      reply: input.currentReply,
      emissions: input.currentEmissions,
      revision: receipt.revision,
      publicBlock: presentReplyBlock(input.updatedBlock, input.proposals),
    };
  }
  if (input.nextRevision > MAX_SURFACE_UPDATES_PER_TURN) {
    throw new Error(
      `Surface update revision limit (${MAX_SURFACE_UPDATES_PER_TURN}) exceeded`,
    );
  }
  if (input.nextRevision !== input.baseRevision + 1) {
    throw new Error("nextRevision must exceed baseRevision");
  }
  if (
    Object.prototype.hasOwnProperty.call(
      input.currentEmissions,
      input.toolCallId,
    )
  ) {
    throw new Error(`Duplicate emission for tool call '${input.toolCallId}'`);
  }

  const targetIdx = input.currentReply.blocks.findIndex(
    (block) => block.id === input.updatedBlock.id,
  );
  if (targetIdx < 0) {
    throw new Error(`Reply block '${input.updatedBlock.id}' not found`);
  }

  const nextReply = parseStoredReply({
    version: 1,
    blocks: input.currentReply.blocks.map((block, index) =>
      index === targetIdx ? input.updatedBlock : block,
    ),
  });
  const nextEmissions = {
    ...input.currentEmissions,
    [input.toolCallId]: input.updatedBlock.id,
  };

  projectReply(nextReply, input.proposals ?? new Map());
  const publicBlock = presentReplyBlock(input.updatedBlock, input.proposals);
  const encoded = encodeReplyTransfer({
    block: publicBlock,
    revision: input.nextRevision,
  });

  const surfaceUpdatedEvent = {
    type: "surface.updated" as const,
    payload: {
      blockId: input.updatedBlock.id,
      surfaceId: input.updatedBlock.surface.surfaceId,
      revision: input.nextRevision,
      baseRevision: input.baseRevision,
    },
  };

  await input.writer.enqueueImmediate(
    [...encoded.events, surfaceUpdatedEvent],
    {
      reply: nextReply,
      replyEmissions: nextEmissions,
      replyRevision: input.nextRevision,
      replyUpdateReceipts: {
        ...input.currentReceipts,
        [input.toolCallId]: {
          blockId: input.updatedBlock.id,
          surfaceId: input.updatedBlock.surface.surfaceId,
          revision: input.nextRevision,
        },
      },
      ...(encoded.transferRecord
        ? {
            replyTransfers: {
              [encoded.transferRecord.transferId]: encoded.transferRecord,
            },
          }
        : {}),
    },
  );

  return {
    reply: nextReply,
    emissions: nextEmissions,
    revision: input.nextRevision,
    publicBlock,
  };
}
