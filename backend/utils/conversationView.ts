import type { AgentInteraction } from "../types/IAgent.js";
import type { ChatTurn } from "../types/IChatTurn.js";
import type { ProposalView } from "../types/A2UI/ITaskProposal.js";
import type { UiSurfaceEnvelope } from "../types/A2UI/IUiSurface.js";
import type {
  UiActionBinding,
  UiActionOutcome,
} from "../types/A2UI/IUiAction.js";
import type { FormActionBinding } from "../types/A2UI/IUiForm.js";
import type { PublicReply, TerminalResultRef } from "../types/IReplyBlock.js";
import type { AgentActivity } from "../types/IAgentActivity.js";
import { interruptedReply } from "./interruptedReply.js";
import { decodeFilename } from "./attachmentFile.js";
import { publicSuggestedReplies } from "../services/agentSuggestedReplyService.js";
import type { SuggestedReplies } from "../types/ISuggestedReplies.js";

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
    actionBindings?: (UiActionBinding | FormActionBinding)[];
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
    actionBindings?: (UiActionBinding | FormActionBinding)[];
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
    ...(!turn.proposalResolution
      ? [
          {
            id: `${turn._id}:user`,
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
            ...(incomplete ? { turnStatus: turn.status } : {}),
            text:
              envelope?.text ??
              (turn.response || interruptedReply(turn.messages)),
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
            ...(incomplete ? { turnStatus: turn.status } : {}),
            text:
              envelope?.text ??
              (turn.response || interruptedReply(turn.messages)),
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
