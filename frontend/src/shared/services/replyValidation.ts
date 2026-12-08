import { z } from "zod";
import { contextualActionSummarySchema } from "@/shared/A2UI/contextualSchema";
import { UI_ACTION_NAMES } from "@/shared/types/A2UI/uiAction";
import type { PublicReply, PublicReplyBlock } from "@/shared/types/replyBlocks";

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

const utf8Bytes = (value: string) => new TextEncoder().encode(value).length;

const blockIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(REPLY_LIMITS.MAX_BLOCK_ID_LENGTH)
  .refine(
    (value) => !FORBIDDEN_IDS.has(value),
    "Block ID cannot be a prototype property name",
  );

const publicTextBlockSchema = z
  .object({
    id: blockIdSchema,
    revision: z.number().int().min(1).max(16).optional(),
    kind: z.literal("text"),
    text: z
      .string()
      .min(1)
      .refine(
        (value) => value.trim().length > 0,
        "Text block must not be blank",
      ),
    sourceMessageId: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

const publicSurfaceEnvelopeSchema = z
  .object({
    text: z
      .string()
      .min(1)
      .max(8000)
      .refine((value) => value.trim().length > 0, "Text must not be blank"),
    a2ui: z
      .object({
        protocolVersion: z.literal("v0.9"),
        catalogId: z.string().min(1).max(200),
        surfaceId: z.string().uuid(),
        messages: z.array(z.record(z.string(), z.unknown())).min(1).max(16),
      })
      .strict(),
  })
  .strict();

const objectIdSchema = z.string().regex(/^[a-fA-F0-9]{24}$/);

const actionBindingSchema = z.union([
  z
    .object({
      id: z.string().uuid(),
      key: z.string().min(1).max(64),
      name: z.enum(UI_ACTION_NAMES),
      taskId: objectIdSchema,
    })
    .strict(),
  z
    .object({
      id: z.string().uuid(),
      key: z.string().min(1).max(64),
      name: z.literal("task.update"),
      taskId: objectIdSchema,
      formKey: z.string().min(1).max(64),
    })
    .strict(),
  z
    .object({
      id: z.string().uuid(),
      key: z.string().min(1).max(64),
      name: z.literal("tasks.preview"),
      formKey: z.string().min(1).max(64),
      resultKey: z.string().min(1).max(64),
    })
    .strict(),
  z
    .object({
      id: z.string().uuid(),
      key: z.string().min(1).max(64),
      mode: z.literal("form"),
      name: z.enum(["task.create", "project.create", "category.create"]),
      formKey: z.string().min(1).max(64),
      summary: contextualActionSummarySchema,
    })
    .strict(),
  z
    .object({
      id: z.string().uuid(),
      key: z.string().min(1).max(64),
      mode: z.literal("form"),
      name: z.enum(["task.update", "project.update", "category.update"]),
      targetId: objectIdSchema,
      formKey: z.string().min(1).max(64),
      summary: contextualActionSummarySchema,
    })
    .strict(),
  z
    .object({
      id: z.string().uuid(),
      key: z.string().min(1).max(64),
      mode: z.literal("fixed"),
      name: z.literal("task.update"),
      targetId: objectIdSchema,
      expectedUpdatedAt: z.string().datetime({ offset: true }),
      summary: contextualActionSummarySchema,
    })
    .strict(),
  z
    .object({
      id: z.string().uuid(),
      key: z.string().min(1).max(64),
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
    })
    .strict(),
]);

const publicUiBlockSchema = z
  .object({
    id: blockIdSchema,
    revision: z.number().int().min(1).max(16).optional(),
    kind: z.literal("ui"),
    surface: publicSurfaceEnvelopeSchema,
    actionBindings: z.array(actionBindingSchema).optional(),
    proposal: z
      .custom<Extract<PublicReplyBlock, { kind: "ui" }>["proposal"]>(
        (val) =>
          val === undefined ||
          (typeof val === "object" &&
            val !== null &&
            typeof (val as { id?: unknown }).id === "string"),
      )
      .optional(),
  })
  .strict();

export const publicReplyBlockSchema: z.ZodType<PublicReplyBlock> =
  z.discriminatedUnion("kind", [publicTextBlockSchema, publicUiBlockSchema]);

export const publicReplySchema: z.ZodType<PublicReply> = z
  .object({
    version: z.literal(1),
    blocks: z.array(publicReplyBlockSchema).max(REPLY_LIMITS.MAX_BLOCKS),
  })
  .strict()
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
        textBytes += utf8Bytes(block.text);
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
    if (utf8Bytes(JSON.stringify(input)) > REPLY_LIMITS.MAX_REPLY_BYTES) {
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
