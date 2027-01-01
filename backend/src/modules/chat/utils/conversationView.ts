import type { AgentInteraction } from "../types/IAgent.js";
import type { ChatTurn } from "../types/IChatTurn.js";
import type { ProposalView } from "../../a2ui/index.js";
import type { UiSurfaceEnvelope } from "../../a2ui/index.js";
import type { UiActionOutcome } from "../../a2ui/index.js";
import type {
  PublicAnyActionBinding,
  PublicReply,
  TerminalResultRef,
} from "../types/IReplyBlock.js";
import type { AgentActivity } from "../types/IAgentActivity.js";
import { interruptedReply } from "./interruptedReply.js";
import { decodeFilename } from "../../attachments/index.js";
import { publicSuggestedReplies } from "../agent/services/agentSuggestedReplyService.js";
import type { SuggestedReplies } from "../types/ISuggestedReplies.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";
import { isContextLengthExceededError } from "../../../shared/libs/aiProvider.js";
import { AI_QUOTA_ERROR } from "../../../shared/errors/definitions/quotaErrors.js";

const SAFE_TERMINAL_REASONS = new Set([
  "deadline_exceeded",
  "process_shutdown",
  "process_restarted",
  "session_revoked",
  "user_cancelled",
  "provider_timeout",
  "provider_error",
  "response_invalid",
  "empty_response",
  "stream_unsupported",
  "output_limit_exceeded",
  "config_missing",
  "AI_QUOTA_EXCEEDED",
  "AI_QUOTA_UNAVAILABLE",
  "context_length_exceeded",
  "unknown_error",
]);

export function sanitizeTerminalReason(reason?: string): string | undefined {
  if (!reason || typeof reason !== "string") return undefined;
  const trimmed = reason.trim();
  if (!trimmed) return undefined;
  return SAFE_TERMINAL_REASONS.has(trimmed) ? trimmed : "unknown_error";
}

export function terminalReasonFromError(err: unknown): string {
  if (isContextLengthExceededError(err)) return "context_length_exceeded";
  if (err instanceof AppError) {
    switch (err.code) {
      case AI_ERROR.PROVIDER_TIMEOUT.code:
        return "provider_timeout";
      case AI_ERROR.PROVIDER_ERROR.code:
        return "provider_error";
      case AI_ERROR.RESPONSE_INVALID.code:
        return "response_invalid";
      case AI_ERROR.EMPTY_RESPONSE.code:
        return "empty_response";
      case AI_ERROR.CHAT_STREAM_UNSUPPORTED.code:
        return "stream_unsupported";
      case AI_ERROR.CHAT_OUTPUT_LIMIT.code:
        return "output_limit_exceeded";
      case AI_ERROR.CONFIG_MISSING.code:
        return "config_missing";
      case AI_QUOTA_ERROR.EXCEEDED.code:
        return AI_QUOTA_ERROR.EXCEEDED.code;
      case AI_QUOTA_ERROR.UNAVAILABLE.code:
        return AI_QUOTA_ERROR.UNAVAILABLE.code;
      default:
        return "provider_error";
    }
  }
  return "unknown_error";
}

const READONLY_SKILL_LOADER_TOOLS = new Set([
  "load_skill",
  "read_skill_document",
  "list_skills",
  "read_skill",
]);

function hasTurnToolCalls(
  turn: Pick<ChatTurn, "messages" | "toolProgress" | "activities">,
): boolean {
  if (
    (turn.toolProgress?.length ?? 0) > 0 ||
    (turn.activities?.length ?? 0) > 0
  ) {
    return true;
  }
  return (turn.messages ?? []).some(
    (msg) =>
      msg.role === "assistant" &&
      Array.isArray(msg.tool_calls) &&
      msg.tool_calls.some(
        (call) =>
          call.type !== "function" ||
          !READONLY_SKILL_LOADER_TOOLS.has(call.function.name),
      ),
  );
}

function fallbackIncompleteText(
  turn: Pick<ChatTurn, "response" | "messages" | "toolProgress" | "activities">,
  expired: boolean,
): string {
  if (turn.response) return turn.response;
  if (!expired && !hasTurnToolCalls(turn)) return "";
  return interruptedReply(turn.messages);
}

export function publicInteraction(i: AgentInteraction) {
  const {
    id,
    kind,
    question,
    options,
    allowCustomAnswer,
    status,
    details,
    answer,
  } = i;
  return {
    id,
    kind,
    question,
    options,
    allowCustomAnswer,
    status,
    details,
    answer,
  };
}
export function resultFor(
  turn: Pick<
    ChatTurn,
    | "conversationId"
    | "requestId"
    | "status"
    | "response"
    | "interactions"
    | "expiresAt"
  > & {
    _id?: string;
    messages?: ChatTurn["messages"];
    activities?: AgentActivity[];
    skillsRead?: ChatTurn["skillsRead"];
    suggestedReplies?: SuggestedReplies | null;
    terminalReason?: string;
    intent?: ChatTurn["intent"];
    proposalId?: ChatTurn["proposalId"];
    proposalResolution?: ChatTurn["proposalResolution"];
    uiSurface?: ChatTurn["uiSurface"];
    reply?: ChatTurn["reply"];
  },
  envelope?: {
    reply?: PublicReply;
    resultRef?: TerminalResultRef;
    surface?: UiSurfaceEnvelope;
    actionBindings?: PublicAnyActionBinding[];
    uiActionOutcomes?: UiActionOutcome[];
    proposal?: ProposalView;
    a2ui?: unknown;
    text?: string;
    companionText?: string;
  },
) {
  const expired =
    turn.status === "processing" && turn.expiresAt.getTime() <= Date.now();
  const interaction = turn.interactions?.find((i) => i.status === "pending");
  const hasCanonicalReply = envelope?.reply !== undefined;
  const effectiveStatus = expired
    ? ("failed" as const)
    : turn.status === "awaiting_user"
      ? ("completed" as const)
      : turn.status;
  const safeReason =
    effectiveStatus !== "completed" &&
    effectiveStatus !== "processing" &&
    effectiveStatus !== "stopping"
      ? sanitizeTerminalReason(
          expired ? "deadline_exceeded" : turn.terminalReason,
        )
      : undefined;
  const publishedSuggestions = publicSuggestedReplies(
    {
      ...turn,
      status: effectiveStatus,
      ...(interaction ? {} : {}),
    },
    envelope,
  );
  return {
    ...(turn._id ? { turnId: turn._id } : {}),
    data: expired
      ? interruptedReply(turn.messages)
      : (envelope?.text ?? turn.response),
    ...(!hasCanonicalReply && envelope?.companionText
      ? { companionText: envelope.companionText }
      : {}),
    conversationId: turn.conversationId,
    requestId: turn.requestId,
    status: effectiveStatus,
    ...(safeReason ? { terminalReason: safeReason } : {}),
    activities: turn.activities ?? [],
    skillsRead: turn.skillsRead ?? [],
    ...(publishedSuggestions ? { suggestedReplies: publishedSuggestions } : {}),
    ...((turn.status === "completed" || turn.status === "awaiting_user") &&
    interaction
      ? { interaction: publicInteraction(interaction) }
      : {}),
    ...(hasCanonicalReply ? { reply: envelope.reply } : {}),
    ...(envelope?.resultRef ? { resultRef: envelope.resultRef } : {}),
    ...(!hasCanonicalReply && envelope?.surface
      ? { surface: envelope.surface }
      : {}),
    ...(!hasCanonicalReply && envelope?.actionBindings
      ? { actionBindings: envelope.actionBindings }
      : {}),
    ...(envelope?.uiActionOutcomes?.length
      ? { uiActionOutcomes: envelope.uiActionOutcomes }
      : {}),
    ...(!hasCanonicalReply && envelope?.proposal
      ? { proposal: envelope.proposal }
      : {}),
    ...(!hasCanonicalReply && envelope?.a2ui ? { a2ui: envelope.a2ui } : {}),
  };
}

export function turnMessages(
  turn: ChatTurn,
  envelope?: {
    reply?: PublicReply;
    surface?: UiSurfaceEnvelope;
    actionBindings?: PublicAnyActionBinding[];
    uiActionOutcomes?: UiActionOutcome[];
    proposal?: ProposalView;
    a2ui?: unknown;
    text?: string;
    companionText?: string;
  },
) {
  const incomplete = [
    "failed",
    "cancelled",
    "timed_out",
    "interrupted",
  ].includes(turn.status);
  const expired =
    turn.status === "processing" && turn.expiresAt.getTime() < Date.now();
  const effectiveTurnStatus = expired
    ? ("failed" as const)
    : turn.status === "awaiting_user"
      ? ("completed" as const)
      : turn.status;
  const projectedTurnStatus = [
    "completed",
    "failed",
    "cancelled",
    "timed_out",
    "interrupted",
  ].includes(effectiveTurnStatus)
    ? effectiveTurnStatus
    : undefined;
  const safeTerminalReason =
    incomplete || expired
      ? (sanitizeTerminalReason(
          expired ? "deadline_exceeded" : turn.terminalReason,
        ) ?? "unknown_error")
      : undefined;
  const turnActivities = turn.activities?.length ? turn.activities : undefined;
  const hasCanonicalReply = envelope?.reply !== undefined;
  const hasReplyBlocks = Boolean(envelope?.reply?.blocks.length);
  const emitBotMessage =
    hasReplyBlocks ||
    (turn.response && !turn.interactions?.length) ||
    incomplete ||
    expired;
  const interactions = turn.interactions ?? [];
  const publishedSuggestions =
    emitBotMessage && interactions.length === 0 && !expired && !incomplete
      ? publicSuggestedReplies(turn, envelope)
      : undefined;

  return [
    ...(!turn.taskOpening && !turn.skillOpening && !turn.proposalResolution
      ? [
          {
            id: `${turn._id}:user`,
            turnId: turn._id,
            sender: "user",
            ...(turn.selection
              ? { replyToInteractionId: turn.selection.interactionId }
              : {}),
            text: turn.userInput,
            ...(turn.attachments?.length
              ? {
                  attachments: turn.attachments.map((file) => ({
                    ...file,
                    name: decodeFilename(file.name),
                  })),
                }
              : {}),
            timestamp: turn.createdAt.toISOString(),
          },
        ]
      : []),
    ...(emitBotMessage && interactions.length > 0
      ? [
          {
            id: `${turn._id}:bot`,
            turnId: turn._id,
            sender: "bot",
            ...(turn.status === "completed" && turn.finalResult?.skillDraftRef
              ? { skillDraftRef: turn.finalResult.skillDraftRef }
              : {}),
            ...(turn.status === "completed" && turn.finalResult?.skillDraft
              ? { skillDraft: turn.finalResult.skillDraft }
              : {}),
            ...(projectedTurnStatus ? { turnStatus: projectedTurnStatus } : {}),
            ...(safeTerminalReason
              ? { terminalReason: safeTerminalReason }
              : {}),
            ...(turnActivities ? { activities: turnActivities } : {}),
            text: envelope?.text ?? fallbackIncompleteText(turn, expired),
            timestamp: turn.updatedAt.toISOString(),
            skillsRead: turn.skillsRead ?? [],
            ...(turn.toolProgress?.length
              ? { toolProgress: turn.toolProgress }
              : {}),
            ...(turn.reasoningBlocks?.length
              ? { reasoningBlocks: turn.reasoningBlocks }
              : {}),
            ...(hasCanonicalReply ? { reply: envelope.reply } : {}),
            ...(envelope?.uiActionOutcomes?.length
              ? { uiActionOutcomes: envelope.uiActionOutcomes }
              : {}),
          },
        ]
      : []),
    ...interactions.map((i) => ({
      id: `${turn._id}:${i.id}`,
      turnId: turn._id,
      sender: "bot",
      ...(projectedTurnStatus ? { turnStatus: projectedTurnStatus } : {}),
      ...(safeTerminalReason && !emitBotMessage
        ? { terminalReason: safeTerminalReason }
        : {}),
      ...(turnActivities && !emitBotMessage
        ? { activities: turnActivities }
        : {}),
      text: i.question,
      timestamp: turn.updatedAt.toISOString(),
      interaction: publicInteraction(i),
      skillsRead: emitBotMessage ? [] : (turn.skillsRead ?? []),
      ...(!emitBotMessage && turn.toolProgress?.length
        ? { toolProgress: turn.toolProgress }
        : {}),
      ...(!emitBotMessage && turn.reasoningBlocks?.length
        ? { reasoningBlocks: turn.reasoningBlocks }
        : {}),
    })),
    ...(emitBotMessage && interactions.length === 0
      ? [
          {
            id: `${turn._id}:bot`,
            turnId: turn._id,
            sender: "bot",
            ...(turn.status === "completed" && turn.finalResult?.skillDraftRef
              ? { skillDraftRef: turn.finalResult.skillDraftRef }
              : {}),
            ...(turn.status === "completed" && turn.finalResult?.skillDraft
              ? { skillDraft: turn.finalResult.skillDraft }
              : {}),
            ...(projectedTurnStatus ? { turnStatus: projectedTurnStatus } : {}),
            ...(safeTerminalReason
              ? { terminalReason: safeTerminalReason }
              : {}),
            ...(turnActivities ? { activities: turnActivities } : {}),
            text: envelope?.text ?? fallbackIncompleteText(turn, expired),
            timestamp: turn.updatedAt.toISOString(),
            skillsRead: turn.skillsRead ?? [],
            ...(turn.toolProgress?.length
              ? { toolProgress: turn.toolProgress }
              : {}),
            ...(turn.reasoningBlocks?.length
              ? { reasoningBlocks: turn.reasoningBlocks }
              : {}),
            ...(hasCanonicalReply ? { reply: envelope.reply } : {}),
            ...(!hasCanonicalReply && envelope?.surface
              ? { surface: envelope.surface }
              : {}),
            ...(!hasCanonicalReply && envelope?.actionBindings
              ? { actionBindings: envelope.actionBindings }
              : {}),
            ...(envelope?.uiActionOutcomes?.length
              ? { uiActionOutcomes: envelope.uiActionOutcomes }
              : {}),
            ...(!hasCanonicalReply && envelope?.proposal
              ? { proposal: envelope.proposal }
              : {}),
            ...(!hasCanonicalReply && envelope?.a2ui
              ? { a2ui: envelope.a2ui }
              : {}),
            ...(!hasCanonicalReply && envelope?.companionText
              ? { companionText: envelope.companionText }
              : {}),
            ...(publishedSuggestions
              ? { suggestedReplies: publishedSuggestions }
              : {}),
          },
        ]
      : []),
  ];
}
