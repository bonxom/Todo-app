export type AiReasoningEffort =
  "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

const VALID_AI_REASONING_EFFORTS = new Set<AiReasoningEffort>([
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]);

/**
 * Reads optional AI_REASONING_EFFORT without inventing a default so cloud providers
 * keep their native behavior when unset while local OpenAI-compatible servers can opt out.
 */
export const getAiReasoningEffort = (): AiReasoningEffort | undefined => {
  const raw = process.env.AI_REASONING_EFFORT?.trim().toLowerCase();
  if (!raw) return undefined;
  if (VALID_AI_REASONING_EFFORTS.has(raw as AiReasoningEffort)) {
    return raw as AiReasoningEffort;
  }
  throw new Error(
    `Invalid AI_REASONING_EFFORT "${raw}". Expected one of: ${Array.from(VALID_AI_REASONING_EFFORTS).join(", ")}`,
  );
};
