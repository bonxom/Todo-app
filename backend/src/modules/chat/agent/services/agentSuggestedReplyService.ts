import type { ChatCompletionTool } from "openai/resources/chat/completions.js";
import { isSuggestedRepliesEnabled } from "../config/suggestedReplies.js";
import type { ChatTurn } from "../../types/IChatTurn.js";
import type { SuggestedReplies } from "../../types/ISuggestedReplies.js";
import type { PublicReply, StoredReply } from "../../types/IReplyBlock.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../../a2ui/index.js";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "../../../a2ui/index.js";
import { UI_WORKSPACE_CATALOG_ID } from "../../../a2ui/index.js";
import { suggestedRepliesSchema } from "../../validations/suggestedReplyValidation.js";

export type SuggestionTurn = Pick<ChatTurn, "status"> &
  Partial<
    Pick<
      ChatTurn,
      | "response"
      | "suggestedReplies"
      | "intent"
      | "proposalId"
      | "proposalResolution"
      | "interactions"
      | "uiSurface"
      | "reply"
      | "replyPolicy"
    >
  >;

export type SuggestionEnvelope = {
  reply?: PublicReply;
  surface?: { a2ui?: { catalogId?: string }; text?: string };
  proposal?: unknown;
  text?: string;
  companionText?: string;
  interaction?: unknown;
};

const PROPOSAL_COMPONENT_NAMES = new Set([
  "TaskProposalForm",
  "TaskList",
  "TaskProposalActions",
]);

function isEditableOrProposalSurface(surface: unknown): boolean {
  if (!surface || typeof surface !== "object") return false;
  const record = surface as {
    catalogId?: string;
    a2ui?: { catalogId?: string };
    spec?: { components?: Array<{ component?: string }> };
  };
  const catalogId = record.catalogId ?? record.a2ui?.catalogId;
  if (
    catalogId === UI_WORKSPACE_CATALOG_ID ||
    catalogId === UI_INTERACTIVE_V2_CATALOG_ID
  ) {
    return true;
  }
  if (
    catalogId === UI_COMPOSITION_CATALOG_ID &&
    Array.isArray(record.spec?.components) &&
    record.spec.components.some(
      (node) =>
        typeof node?.component === "string" &&
        PROPOSAL_COMPONENT_NAMES.has(node.component),
    )
  ) {
    return true;
  }
  return false;
}

function hasEditableOrProposalBlock(
  reply: StoredReply | PublicReply | null | undefined,
): boolean {
  if (!reply || !Array.isArray(reply.blocks)) return false;
  return reply.blocks.some((block) => {
    if (block.kind !== "ui") return false;
    if ("proposalId" in block && Boolean(block.proposalId)) return true;
    if ("proposal" in block && Boolean(block.proposal)) return true;
    return isEditableOrProposalSurface(block.surface);
  });
}

function replyHasAnswerContent(
  reply: StoredReply | PublicReply | null | undefined,
): boolean {
  if (!reply || !Array.isArray(reply.blocks)) return false;
  return reply.blocks.some((block) => {
    if (block.kind === "text") {
      return typeof block.text === "string" && block.text.trim().length > 0;
    }
    const surface = block.surface as {
      text?: string;
      spec?: { fallbackText?: string };
    };
    const text = surface?.spec?.fallbackText ?? surface?.text;
    return typeof text === "string" && text.trim().length > 0;
  });
}

export const suggestRepliesTool = buildSuggestRepliesTool(4);

export function buildSuggestRepliesTool(maxCount: number): ChatCompletionTool {
  return {
    type: "function",
    function: {
      name: "suggest_replies",
      description: `Optional best-effort tool to propose 1 to ${maxCount} concise, grammatical follow-up messages written strictly from the user's point of view (what the user might send next), in the user's language. Never repeat, list, or announce these suggestions in your prose answer, never use assistant persona ('tại hạ', 'thí chủ'), assistant-to-user questions, generic filler ('Continue', 'Learn more'), or simulated confirmations ('Confirm'). Batch alongside read tools or call once before your final answer (never emit a duplicate closing outro afterward), never retry after rejection, and omit if no distinct follow-up adds value. Does not mutate data or pause the turn.`,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          replies: {
            type: "array",
            minItems: 1,
            maxItems: maxCount,
            items: {
              type: "object",
              additionalProperties: false,
              properties: {
                text: {
                  type: "string",
                  minLength: 1,
                  maxLength: 200,
                  description:
                    "Complete everyday user prompt (1-200 chars, single line) matching the language of the user's latest message, sent verbatim if clicked. Write strictly in ordinary user voice ('mình'/'tôi' or pronoun-free in Vietnamese; 'I'/'me' or imperative in English); never use assistant persona ('tại hạ', 'thí chủ', 'ní hảo').",
                },
              },
              required: ["text"],
            },
          },
        },
        required: ["replies"],
      },
    },
  };
}

export type SuggestionSuppressionReason =
  | "no_candidate"
  | "disabled"
  | "incomplete"
  | "proposal"
  | "clarification"
  | "editable_ui"
  | "empty_answer"
  | "invalid_metadata";

export type SuggestionPublication = {
  suggestedReplies?: SuggestedReplies;
  suppressionReason?: SuggestionSuppressionReason;
};

export function suggestedReplyPublication(
  turn: SuggestionTurn,
  envelope?: SuggestionEnvelope,
): SuggestionPublication {
  if (turn.suggestedReplies == null)
    return { suppressionReason: "no_candidate" };
  const enabled = turn.replyPolicy
    ? turn.replyPolicy.enabled
    : isSuggestedRepliesEnabled();
  if (!enabled) return { suppressionReason: "disabled" };
  if (turn.status !== "completed") return { suppressionReason: "incomplete" };
  if (
    turn.intent === "task_proposal" ||
    Boolean(turn.proposalId) ||
    Boolean(turn.proposalResolution) ||
    Boolean(envelope?.proposal)
  ) {
    return { suppressionReason: "proposal" };
  }
  if (
    turn.interactions?.some((item) => item.status === "pending") ||
    Boolean(envelope?.interaction)
  ) {
    return { suppressionReason: "clarification" };
  }
  if (
    isEditableOrProposalSurface(turn.uiSurface) ||
    isEditableOrProposalSurface(envelope?.surface) ||
    hasEditableOrProposalBlock(turn.reply) ||
    hasEditableOrProposalBlock(envelope?.reply)
  ) {
    return { suppressionReason: "editable_ui" };
  }

  const hasAnswer = Boolean(
    turn.response?.trim() ||
    envelope?.text?.trim() ||
    envelope?.companionText?.trim() ||
    turn.uiSurface?.spec?.fallbackText?.trim() ||
    envelope?.surface?.text?.trim() ||
    replyHasAnswerContent(turn.reply) ||
    replyHasAnswerContent(envelope?.reply),
  );
  if (!hasAnswer) return { suppressionReason: "empty_answer" };

  const rawSuggested =
    turn.suggestedReplies &&
    typeof turn.suggestedReplies === "object" &&
    "toObject" in turn.suggestedReplies &&
    typeof (turn.suggestedReplies as { toObject?: unknown }).toObject ===
      "function"
      ? (turn.suggestedReplies as { toObject: () => unknown }).toObject()
      : turn.suggestedReplies;
  const parsed = suggestedRepliesSchema.safeParse(rawSuggested);
  if (!parsed.success) return { suppressionReason: "invalid_metadata" };
  if (
    turn.replyPolicy &&
    parsed.data.replies.length > turn.replyPolicy.maxCount
  ) {
    return { suppressionReason: "invalid_metadata" };
  }
  return { suggestedReplies: parsed.data };
}

export function publicSuggestedReplies(
  turn: SuggestionTurn,
  envelope?: SuggestionEnvelope,
): SuggestedReplies | undefined {
  return suggestedReplyPublication(turn, envelope).suggestedReplies;
}

// Called after terminal commit only; projections must remain side-effect free.
export function recordSuggestionPublication(
  decision: SuggestionPublication,
): void {
  if (decision.suppressionReason === "no_candidate") return;
  console.info({
    event: "suggested_reply_publication_metrics",
    suggestion_published_count: decision.suggestedReplies ? 1 : 0,
    suggestion_suppressed_count: decision.suggestedReplies ? 0 : 1,
    ...(decision.suppressionReason
      ? { suggestion_suppression_reason: decision.suppressionReason }
      : {}),
  });
}
