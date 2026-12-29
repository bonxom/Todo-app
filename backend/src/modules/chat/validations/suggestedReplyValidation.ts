import { z } from "zod";
import type { SuggestedReplies } from "../types/ISuggestedReplies.js";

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

const replyItemSchema = z.strictObject({
  text: replyTextSchema,
});

function validateUniqueReplies(
  replies: Array<{ text: string }>,
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (let i = 0; i < replies.length; i++) {
    const key = duplicateSuggestionKey(replies[i].text);
    if (seen.has(key)) {
      ctx.addIssue({
        code: "custom",
        path: [i, "text"],
        message: "Suggested replies must have distinct meanings",
      });
      return;
    }
    seen.add(key);
  }
}

export const suggestRepliesInputSchema: z.ZodType<
  Pick<SuggestedReplies, "replies">
> = z.strictObject({
  replies: z
    .array(replyItemSchema)
    .min(1, "Provide at least 1 suggested reply")
    .max(4, "Provide at most 4 suggested replies")
    .superRefine(validateUniqueReplies),
});

export const suggestedRepliesSchema: z.ZodType<SuggestedReplies> =
  z.strictObject({
    version: z.literal(1),
    replies: z
      .array(replyItemSchema)
      .min(1)
      .max(4)
      .superRefine(validateUniqueReplies),
  });

export function parseSuggestRepliesInput(
  raw: unknown,
  maxCount = 4,
): SuggestedReplies {
  const parsed = suggestRepliesInputSchema.parse(raw);
  if (parsed.replies.length > maxCount) {
    throw new Error(`Provide at most ${maxCount} suggested replies`);
  }
  return {
    version: 1,
    replies: parsed.replies.map((item) => ({ text: item.text })),
  };
}
