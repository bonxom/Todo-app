import { z } from "zod";
import { MAX_DOCUMENT_CHARS } from "./types.js";
import { isReservedSystemSkillId } from "./policy.js";

export { isReservedSystemSkillId };

const skillIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const descriptionSchema = z.string().trim().min(1).max(500);

const instructionsSchema = z.string().trim().min(1).max(MAX_DOCUMENT_CHARS);

const activationSchema = z.enum(["always", "on_demand"]);

const expectedRevisionSchema = z.number().int().min(0);

const versionSchema = z.string().regex(/^[a-f0-9]{64}$/);

export const createSkillInputSchema = z.strictObject({
  id: skillIdSchema,
  description: descriptionSchema,
  instructions: instructionsSchema,
  activation: activationSchema.default("on_demand"),
});

export const saveSkillDraftSchema = z.strictObject({
  expectedRevision: expectedRevisionSchema,
  description: descriptionSchema,
  instructions: instructionsSchema,
  activation: activationSchema,
});

export const skillActionSchema = z.union([
  z.strictObject({
    action: z.enum([
      "PUBLISH",
      "ENABLE",
      "DISABLE",
      "ARCHIVE",
      "RESTORE",
      "DISCARD_DRAFT",
    ]),
    expectedRevision: expectedRevisionSchema,
  }),
  z.strictObject({
    action: z.literal("ROLLBACK"),
    expectedRevision: expectedRevisionSchema,
    version: versionSchema,
  }),
]);

export type CreateSkillInput = z.infer<typeof createSkillInputSchema>;
export type SaveSkillDraftInput = z.infer<typeof saveSkillDraftSchema>;
export type SkillActionInput = z.infer<typeof skillActionSchema>;
