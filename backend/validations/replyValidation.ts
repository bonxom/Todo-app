import { z } from "zod";
import { storedWorkspaceSurfaceSchema } from "./A2UI/workspaceUiValidation.js";
import type {
  PublicReply,
  PublicReplyBlock,
  StoredReply,
  StoredReplyBlock,
} from "../types/IReplyBlock.js";
import { UI_INTERACTIVE_CATALOG_ID } from "../types/A2UI/IUiAction.js";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "../types/A2UI/IUiForm.js";
import { UI_INTERACTIVE_V3_CATALOG_ID } from "../types/A2UI/IContextualUi.js";
import { UI_COMPOSITION_CATALOG_ID } from "../types/A2UI/IUiSurface.js";
import { proposalViewSchema } from "./A2UI/a2uiValidation.js";
import {
  publicContextualActionBindingSchema,
  storedContextualSurfaceSchema,
} from "./A2UI/contextualUiValidation.js";
import {
  formActionBindingSchema,
  storedFormSurfaceSchema,
} from "./A2UI/formUiValidation.js";
import {
  storedInteractiveSurfaceSchema,
  uiActionBindingSchema,
} from "./A2UI/interactiveUiValidation.js";
import {
  UI_SURFACE_LIMITS,
  createSurfaceSpecSchema,
  isValidKeyName,
  surfaceSpecBaseSchema,
} from "./A2UI/uiSurfaceValidation.js";

export const REPLY_LIMITS = {
  MAX_BLOCKS: 16,
  MAX_SURFACES: 8,
  MAX_PROPOSALS: 1,
  MAX_REPLY_BYTES: 512 * 1024,
  MAX_AGGREGATE_TEXT_BYTES: 64 * 1024,
  MAX_BLOCK_ID_LENGTH: 200,
} as const;

const FORBIDDEN_IDS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  ...Object.getOwnPropertyNames(Object.prototype),
]);

const blockIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(REPLY_LIMITS.MAX_BLOCK_ID_LENGTH)
  .refine(
    (value) => !FORBIDDEN_IDS.has(value),
    "Block ID cannot be a prototype property name",
  );

const storedTextBlockSchema = z.strictObject({
  id: blockIdSchema,
  revision: z.number().int().min(1).max(16).optional(),
  kind: z.literal("text"),
  text: z
    .string()
    .min(1)
    .refine((value) => value.trim().length > 0, "Text block must not be blank"),
  sourceMessageId: z.string().trim().min(1).max(200).optional(),
});

const storedCompositionSurfaceWithModeSchema = z
  .strictObject({
    catalogId: z.literal(UI_COMPOSITION_CATALOG_ID),
    surfaceId: z.uuid(),
    spec: surfaceSpecBaseSchema,
  })
  .superRefine((surface, ctx) => {
    const hasProposalNodes = surface.spec.components.some(
      (node) =>
        node.component === "TaskProposalForm" ||
        node.component === "TaskList" ||
        node.component === "TaskProposalActions",
    );
    const mode = hasProposalNodes ? "proposal" : "readonly";
    const parsed = createSurfaceSpecSchema(mode).safeParse(surface.spec);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          ...issue,
          path: ["spec", ...issue.path],
        });
      }
    }
  });

const storedUiSurfaceUnionSchema: z.ZodType<
  import("../types/A2UI/IUiSurface.js").StoredUiSurface
> = z.union([
  storedCompositionSurfaceWithModeSchema,
  storedInteractiveSurfaceSchema,
  storedFormSurfaceSchema,
  storedContextualSurfaceSchema,
  storedWorkspaceSurfaceSchema,
]);

const storedUiBlockSchema = z
  .strictObject({
    id: blockIdSchema,
    revision: z.number().int().min(1).max(16).optional(),
    kind: z.literal("ui"),
    surface: storedUiSurfaceUnionSchema,
    proposalId: z.uuid().optional(),
  })
  .superRefine((block, ctx) => {
    if (
      block.surface.catalogId === UI_INTERACTIVE_CATALOG_ID ||
      block.surface.catalogId === UI_INTERACTIVE_V2_CATALOG_ID ||
      block.surface.catalogId === UI_INTERACTIVE_V3_CATALOG_ID
    ) {
      if (block.proposalId) {
        ctx.addIssue({
          code: "custom",
          path: ["proposalId"],
          message: "Interactive surfaces cannot reference a proposalId",
        });
      }
      return;
    }

    const hasProposalNodes = block.surface.spec.components.some(
      (node) =>
        node.component === "TaskProposalForm" ||
        node.component === "TaskList" ||
        node.component === "TaskProposalActions",
    );
    if (block.proposalId && !hasProposalNodes) {
      ctx.addIssue({
        code: "custom",
        path: ["proposalId"],
        message: "proposalId requires a proposal composition surface",
      });
    }
    if (!block.proposalId && hasProposalNodes) {
      ctx.addIssue({
        code: "custom",
        path: ["proposalId"],
        message: "Proposal composition surface requires a proposalId",
      });
    }
  });

export const storedReplyBlockSchema: z.ZodType<StoredReplyBlock> =
  z.discriminatedUnion("kind", [storedTextBlockSchema, storedUiBlockSchema]);

export const storedReplySchema: z.ZodType<StoredReply> = z
  .strictObject({
    version: z.literal(1),
    blocks: z.array(storedReplyBlockSchema).max(REPLY_LIMITS.MAX_BLOCKS),
  })
  .superRefine((reply, ctx) => {
    const seenBlockIds = new Set<string>();
    const seenSurfaceIds = new Set<string>();
    let surfaceCount = 0;
    let proposalCount = 0;
    let textBytes = 0;

    for (let i = 0; i < reply.blocks.length; i++) {
      const block = reply.blocks[i];
      if (seenBlockIds.has(block.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["blocks", i, "id"],
          message: `Duplicate block ID '${block.id}'`,
        });
      }
      seenBlockIds.add(block.id);

      if (block.kind === "text") {
        textBytes += Buffer.byteLength(block.text, "utf8");
      } else {
        surfaceCount++;
        if (seenSurfaceIds.has(block.surface.surfaceId)) {
          ctx.addIssue({
            code: "custom",
            path: ["blocks", i, "surface", "surfaceId"],
            message: `Duplicate surface ID '${block.surface.surfaceId}'`,
          });
        }
        seenSurfaceIds.add(block.surface.surfaceId);
        if (block.proposalId) {
          proposalCount++;
        }
      }
    }

    if (surfaceCount > REPLY_LIMITS.MAX_SURFACES) {
      ctx.addIssue({
        code: "custom",
        path: ["blocks"],
        message: `Reply may contain at most ${REPLY_LIMITS.MAX_SURFACES} UI surfaces`,
      });
    }
    if (proposalCount > REPLY_LIMITS.MAX_PROPOSALS) {
      ctx.addIssue({
        code: "custom",
        path: ["blocks"],
        message: `Reply may contain at most ${REPLY_LIMITS.MAX_PROPOSALS} Task Proposal`,
      });
    }
    if (textBytes > REPLY_LIMITS.MAX_AGGREGATE_TEXT_BYTES) {
      ctx.addIssue({
        code: "custom",
        path: ["blocks"],
        message: "Aggregate reply text exceeds 64 KiB UTF-8 limit",
      });
    }
  });

export function parseStoredReply(input: unknown): StoredReply {
  if (input !== null && typeof input === "object") {
    const serializedBytes = Buffer.byteLength(JSON.stringify(input), "utf8");
    if (serializedBytes > REPLY_LIMITS.MAX_REPLY_BYTES) {
      throw new z.ZodError([
        {
          code: "custom",
          path: [],
          message: "Serialized stored reply exceeds 512 KiB limit",
        },
      ]);
    }
  }
  return storedReplySchema.parse(input);
}

const publicTextBlockSchema = z.strictObject({
  id: blockIdSchema,
  revision: z.number().int().min(1).max(16).optional(),
  kind: z.literal("text"),
  text: z
    .string()
    .min(1)
    .refine((value) => value.trim().length > 0, "Text block must not be blank"),
  sourceMessageId: z.string().trim().min(1).max(200).optional(),
});

const publicSurfaceEnvelopeSchema = z.strictObject({
  text: z
    .string()
    .min(1)
    .max(UI_SURFACE_LIMITS.MAX_FALLBACK_TEXT_LENGTH)
    .refine((value) => value.trim().length > 0, "Text must not be blank"),
  a2ui: z.strictObject({
    protocolVersion: z.literal("v0.9"),
    catalogId: z.string().min(1).max(200),
    surfaceId: z.uuid(),
    messages: z
      .array(z.record(z.string(), z.unknown()))
      .min(1)
      .max(UI_SURFACE_LIMITS.MAX_MESSAGES),
  }),
});

const publicUiBlockSchema = z.strictObject({
  id: blockIdSchema,
  revision: z.number().int().min(1).max(16).optional(),
  kind: z.literal("ui"),
  surface: publicSurfaceEnvelopeSchema,
  actionBindings: z
    .array(
      z.union([
        uiActionBindingSchema,
        formActionBindingSchema,
        publicContextualActionBindingSchema,
      ]),
    )
    .optional(),
  proposal: proposalViewSchema.optional(),
});

export const publicReplyBlockSchema: z.ZodType<PublicReplyBlock> =
  z.discriminatedUnion("kind", [publicTextBlockSchema, publicUiBlockSchema]);

export function parsePublicReplyBlock(input: unknown): PublicReplyBlock {
  return publicReplyBlockSchema.parse(input);
}

export const publicReplySchema: z.ZodType<PublicReply> = z
  .strictObject({
    version: z.literal(1),
    blocks: z.array(publicReplyBlockSchema).max(REPLY_LIMITS.MAX_BLOCKS),
  })
  .superRefine((reply, ctx) => {
    const seenBlockIds = new Set<string>();
    const seenSurfaceIds = new Set<string>();
    let surfaceCount = 0;
    let proposalCount = 0;
    let textBytes = 0;

    for (let i = 0; i < reply.blocks.length; i++) {
      const block = reply.blocks[i];
      if (seenBlockIds.has(block.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["blocks", i, "id"],
          message: `Duplicate block ID '${block.id}'`,
        });
      }
      seenBlockIds.add(block.id);

      if (block.kind === "text") {
        textBytes += Buffer.byteLength(block.text, "utf8");
      } else {
        surfaceCount++;
        if (seenSurfaceIds.has(block.surface.a2ui.surfaceId)) {
          ctx.addIssue({
            code: "custom",
            path: ["blocks", i, "surface", "a2ui", "surfaceId"],
            message: `Duplicate surface ID '${block.surface.a2ui.surfaceId}'`,
          });
        }
        seenSurfaceIds.add(block.surface.a2ui.surfaceId);
        if (block.proposal) {
          proposalCount++;
        }
      }
    }

    if (surfaceCount > REPLY_LIMITS.MAX_SURFACES) {
      ctx.addIssue({
        code: "custom",
        path: ["blocks"],
        message: `Reply may contain at most ${REPLY_LIMITS.MAX_SURFACES} UI surfaces`,
      });
    }
    if (proposalCount > REPLY_LIMITS.MAX_PROPOSALS) {
      ctx.addIssue({
        code: "custom",
        path: ["blocks"],
        message: `Reply may contain at most ${REPLY_LIMITS.MAX_PROPOSALS} Task Proposal`,
      });
    }
    if (textBytes > REPLY_LIMITS.MAX_AGGREGATE_TEXT_BYTES) {
      ctx.addIssue({
        code: "custom",
        path: ["blocks"],
        message: "Aggregate reply text exceeds 64 KiB UTF-8 limit",
      });
    }
  });

export function parsePublicReply(input: unknown): PublicReply {
  if (input !== null && typeof input === "object") {
    const serializedBytes = Buffer.byteLength(JSON.stringify(input), "utf8");
    if (serializedBytes > REPLY_LIMITS.MAX_REPLY_BYTES) {
      throw new z.ZodError([
        {
          code: "custom",
          path: [],
          message: "Serialized public reply exceeds 512 KiB limit",
        },
      ]);
    }
  }
  return publicReplySchema.parse(input);
}

export { isValidKeyName };
