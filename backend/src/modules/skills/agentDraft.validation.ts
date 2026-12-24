import { z } from "zod";
import { skillContextSchema } from "./skill.validation.js";
export const draftForm = skillContextSchema
  .omit({ revision: true })
  .extend({ enabled: z.boolean() });
export type DraftForm = z.infer<typeof draftForm>;
const version = z.int().positive();
const requestId = z.uuid();
export const draftActions = {
  create: z
    .strictObject({
      requestId,
      form: draftForm,
      targetSkillId: z.uuid().optional(),
      baseVersion: version.optional(),
    })
    .refine((x) => Boolean(x.targetSkillId) === Boolean(x.baseVersion)),
  append: z.strictObject({
    requestId,
    expectedHeadRevision: version,
    form: draftForm,
  }),
  save: z.strictObject({ requestId, expectedHeadRevision: version }),
  discard: z.strictObject({ requestId, expectedHeadRevision: version }),
  restore: z.strictObject({
    requestId,
    expectedHeadRevision: version,
    draftRevision: version,
  }),
};
export type DraftRef = {
  draftId: string;
  draftRevision: number;
  revision?: string;
};
