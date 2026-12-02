import { z } from "zod";
import { publicReplyBlockSchema } from "./replyValidation.js";

export const REPLY_TRANSFER_LIMITS = {
  INLINE_MAX_BYTES: 12 * 1024,
  CHUNK_CHARS: 8 * 1024,
  MAX_TRANSFER_BYTES: 160 * 1024,
  MAX_PARTS: 32,
  MAX_PART_EVENT_BYTES: 16 * 1024,
} as const;

export const sha256HexSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "Expected lowercase 64-char SHA-256 hex digest");

export const replyPartPayloadSchema = z.strictObject({
  transferId: z.uuid(),
  blockId: z.string().trim().min(1).max(200),
  revision: z.number().int().min(1),
  partIndex: z.number().int().min(0).max(31),
  totalParts: z.number().int().min(1).max(32),
  chunk: z.string().min(1).max(REPLY_TRANSFER_LIMITS.CHUNK_CHARS),
});

export const replyBlockCommittedPayloadSchema = z.strictObject({
  blockId: z.string().trim().min(1).max(200),
  kind: z.enum(["text", "ui"]),
  revision: z.number().int().min(1),
  sha256: sha256HexSchema,
  inline: z.boolean(),
  transferId: z.uuid().optional(),
  totalParts: z.number().int().min(1).max(32).optional(),
  block: publicReplyBlockSchema.optional(),
});
