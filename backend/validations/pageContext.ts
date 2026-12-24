import { z } from "zod";
import {
  skillContextSchema,
  type SkillContext,
} from "../src/modules/skills/index.js";

const reference = {
  revision: z.uuid(),
  id: z.string().regex(/^[a-f0-9]{24}$/i),
};
const inline = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("dashboard"), revision: z.uuid() }),
  skillContextSchema.extend({ kind: z.literal("skill") }),
  z.strictObject({ kind: z.literal("project"), ...reference }),
  z.strictObject({ kind: z.literal("task"), ...reference }),
  z
    .strictObject({
      kind: z.literal("calendar"),
      revision: z.uuid(),
      start: z.iso.datetime(),
      end: z.iso.datetime(),
    })
    .refine(({ start, end }) => {
      const span = Date.parse(end) - Date.parse(start);
      return span > 0 && span <= 43 * 86400000;
    }),
]);
export const pageContextSchema = z.union([
  inline,
  z.strictObject({
    kind: z.literal("skill"),
    revision: z.uuid(),
    draftId: z.uuid(),
    draftRevision: z.int().positive(),
  }),
]);
export type PageContext = z.infer<typeof pageContextSchema>;

// Older requests and persisted turns used the editor-specific field.
export function pageContextOf(source: {
  pageContext?: PageContext;
  skillContext?: SkillContext;
}): PageContext | undefined {
  return (
    source.pageContext ??
    (source.skillContext
      ? { ...source.skillContext, kind: "skill" }
      : undefined)
  );
}
