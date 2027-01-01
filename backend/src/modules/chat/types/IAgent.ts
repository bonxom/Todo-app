import type { PageContext } from "../validations/pageContext.js";
import type { AgentBudget } from "../utils/agentBudget.js";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import type { ProposalIntent, ProposalResolution } from "../../a2ui/index.js";
import type { AgentTimeContext } from "./IAgentTimeContext.js";

export type AgentMode = "auto" | "ask";
export type AgentInteraction = {
  id: string;
  kind: "clarification" | "confirmation";
  question: string;
  options: { id: string; label: string; description?: string }[];
  allowCustomAnswer: boolean;
  status: "pending" | "answered" | "cancelled";
  toolCallId: string;
  details?: { label: string; value: string }[];
  answer?: { optionId?: string; customAnswer?: string };
  answerRequestId?: string;
  answerAction?: "answer" | "cancel";
  approval?: {
    toolName: string;
    args: Record<string, unknown>;
    fingerprint: string;
    previewFingerprint: string;
  };
};

import type { AgentActivity } from "./IAgentActivity.js";
import type { UiActionOutcome } from "../../a2ui/index.js";
import type { DeveloperSkillUse, SkillReadMetadata } from "./IChatTurn.js";
import type { SuggestedReplies } from "./ISuggestedReplies.js";
import type { PersonalSkillSnapshot } from "../../skills/index.js";
import type { ChatEventInput } from "./IChatStream.js";
import type { StoredReply } from "./IReplyBlock.js";
import type { DurableChatEventWriter } from "../streaming/services/durableChatEventWriter.js";
import type { ConversationContextSummary } from "../conversations/models/conversation.model.js";
import type { PreparedTurn } from "../utils/agentMessages.js";

export type AgentStreamHooks = {
  signal: AbortSignal;
  emit(event: ChatEventInput): Promise<void>;
  writer?: DurableChatEventWriter;
};

export interface ConfirmedProposalTask {
  taskId: string;
  title: string;
}

export interface ConfirmedProposalContext {
  proposalId: string;
  confirmedAt: string;
  createdTasks: ConfirmedProposalTask[];
}

export interface CancelledProposalContext {
  proposalId: string;
  cancelledAt?: string;
}

export interface AgentMemory {
  turnId?: string;
  conversationId?: string;
  hasConversationImages?: boolean;
  attachmentContext?: string;
  documentAttachmentIds?: string[];
  budget?: AgentBudget;
  mode?: AgentMode;
  intent?: ProposalIntent;
  taskOpening?: {
    locale: "vi" | "en";
    title: string;
    status: string;
    priority: string;
    dueDate?: Date | null;
  };
  skillOpening?: "vi" | "en";
  pageContext?: PageContext;
  onSkillDraft?: (draft: import("../../skills/index.js").SkillDraft) => void;
  approvedInteraction?: AgentInteraction;
  answeredClarification?: AgentInteraction;
  projectContext?: { id: string; name: string } | null;
  timeContext?: AgentTimeContext;
  confirmedProposals?: ConfirmedProposalContext[];
  cancelledProposals?: CancelledProposalContext[];
  uiActionOutcomes?: UiActionOutcome[];
  proposalResolution?: ProposalResolution;
  documentProposalGuard?: boolean;
  replyUpdateReceipts?: Record<
    string,
    import("./IReplyBlock.js").ReplyUpdateReceipt
  >;
  replyRevision?: number;
  history?: ChatCompletionMessageParam[];
  contextHistory?: {
    summary: ConversationContextSummary | null;
    turns: AsyncIterable<PreparedTurn>;
    save: (
      expectedCursor: number,
      next: ConversationContextSummary,
    ) => Promise<boolean>;
  };
  personalSnapshot?: PersonalSkillSnapshot;
  stream?: AgentStreamHooks;
  onSkillsRead?: (skills: SkillReadMetadata[]) => void;
  checkpoint?: (
    messages: ChatCompletionMessageParam[],
    activities?: AgentActivity[],
    skillsRead?: SkillReadMetadata[],
    reply?: StoredReply | null,
    replyEmissions?: Record<string, string>,
    developerSkillsUsed?: DeveloperSkillUse[],
    suggestedReplies?: SuggestedReplies | null,
  ) => Promise<void>;
}
