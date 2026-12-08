import { z } from "zod";
import type { SuggestedReplies } from "@/shared/types/domain";

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F-\u009F\u2028\u2029]/u;

export const duplicateSuggestionKey = (text: string): string =>
  text.normalize("NFKC").replace(/\s+/gu, " ").trim().toLowerCase();

const replyTextSchema = z
  .string()
  .refine(
    (value) => !CONTROL_CHAR_REGEX.test(value),
    "Suggested reply text must not contain newlines or control characters",
  )
  .transform((value) => value.trim())
  .refine(
    (value) => value.length >= 1 && value.length <= 200,
    "Suggested reply text must be 1 to 200 characters after trimming",
  );

const suggestedRepliesSchema = z
  .object({
    version: z.literal(1),
    replies: z
      .array(
        z
          .object({
            text: replyTextSchema,
          })
          .strict(),
      )
      .min(1)
      .max(4)
      .superRefine((replies, ctx) => {
        const seen = new Set<string>();
        for (let i = 0; i < replies.length; i++) {
          const key = duplicateSuggestionKey(replies[i].text);
          if (seen.has(key)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: [i, "text"],
              message: "Suggested replies must be distinct",
            });
            return;
          }
          seen.add(key);
        }
      }),
  })
  .strict();

export function parseSuggestedReplies(
  raw: unknown,
): SuggestedReplies | undefined {
  const parsed = suggestedRepliesSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

const EDITABLE_OR_PROPOSAL_CATALOGS = new Set([
  "urn:orbit:a2ui:workspace:v1",
  "urn:orbit:a2ui:interactive:v2",
  "urn:orbit:a2ui:interactive:v3",
]);

export function hasEditableOrProposalUi(item: {
  interaction?: unknown;
  proposal?: unknown;
  surface?: { a2ui?: { catalogId?: string } };
  reply?: {
    blocks?: Array<{
      kind: string;
      proposal?: unknown;
      surface?: { a2ui?: { catalogId?: string } };
    }>;
  };
}): boolean {
  if (item.interaction || item.proposal) return true;
  if (
    item.surface?.a2ui?.catalogId &&
    EDITABLE_OR_PROPOSAL_CATALOGS.has(item.surface.a2ui.catalogId)
  ) {
    return true;
  }
  if (
    item.reply?.blocks?.some(
      (block) =>
        block.kind === "ui" &&
        (Boolean(block.proposal) ||
          Boolean(
            block.surface?.a2ui?.catalogId &&
            EDITABLE_OR_PROPOSAL_CATALOGS.has(block.surface.a2ui.catalogId),
          )),
    )
  ) {
    return true;
  }
  return false;
}
