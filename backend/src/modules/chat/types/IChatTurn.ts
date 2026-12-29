import type { SkillContext } from "../../skills/index.js";
import type { PublicChatResult } from "./IChatStream.js";
import type { AttachmentView } from "../../attachments/index.js";
import type { AgentTimeContext } from "./IAgentTimeContext.js";
import type mongoose from "mongoose";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import type { AgentInteraction, AgentMode } from "./IAgent.js";
import type { ProposalIntent, ProposalResolution } from "../../a2ui/index.js";
import type { StoredUiSurface } from "../../a2ui/index.js";
import type { ReplyTransferRecord, StoredReply } from "./IReplyBlock.js";
import type { AgentActivity } from "./IAgentActivity.js";
import type { ReasoningBlock, ToolProgress } from "./IChatStream.js";
import type { SkillActivation } from "../../skills/index.js";
import type { SuggestedReplies } from "./ISuggestedReplies.js";
import type { ReplyPolicy } from "../../../shared/libs/replyControlPort.js";

export interface DeveloperSkillUse {
  id: string;
  document: string;
  version: string;
  activation: SkillActivation;
}

export interface SkillReadMetadata {
  id: string;
  name: string;
  version: number;
}

export interface ChatTurn {
  _id: string;
  conversationId: string;
  userId: mongoose.Types.ObjectId;
  requestId: string;
  sequence: number;
  /** Session version captured when this run was claimed. */
  sessionVersion?: number;
  /** Published system skill catalog generation pinned when this run was claimed. */
  skillGeneration?: number;
  userInput: string;
  contextFingerprint?: string;
  taskOpening?: "vi" | "en";
  skillOpening?: "vi" | "en";
  pageContext?: import("../validations/pageContext.js").PageContext;
  skillContext?: SkillContext;
  attachments?: AttachmentView[];
  selection?: InteractionSelection;
  status:
    | "processing"
    | "stopping"
    | "awaiting_user"
    | "completed"
    | "failed"
    | "cancelled"
    | "timed_out"
    | "interrupted";
  mode: AgentMode;
  intent?: ProposalIntent;
  requestIntent?: ProposalIntent | null;
  proposalId?: string;
  proposalResolution?: ProposalResolution;
  uiSurface?: StoredUiSurface | null;
  reply?: StoredReply | null;
  replyEmissions?: Record<string, string>;
  replyTransferBytes?: number;
  replyUpdateReceipts?: Record<
    string,
    import("./IReplyBlock.js").ReplyUpdateReceipt
  >;
  replyRevision?: number;
  replyTransfers?: Record<string, ReplyTransferRecord>;
  contextProjectId?: mongoose.Types.ObjectId | null;
  executionToken: string;
  interactions: AgentInteraction[];
  response: string;
  finalResult?: PublicChatResult;
  partialResponse?: string;
  lastEventSeq?: number;
  deadlineAt?: Date;
  stopRequestedAt?: Date;
  stopReason?: "user" | "deadline";
  terminalReason?: string;
  runnerInstanceId?: string;
  toolProgress?: ToolProgress[];
  reasoningBlocks?: ReasoningBlock[];
  finishedAt?: Date;
  messages: ChatCompletionMessageParam[];
  activities?: AgentActivity[];
  skillsRead?: SkillReadMetadata[];
  developerSkillsUsed?: DeveloperSkillUse[];
  suggestedReplies?: SuggestedReplies | null;
  replyPolicy?: ReplyPolicy;
  timeContext?: AgentTimeContext;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
export interface InteractionSelection {
  interactionId: string;
  optionId?: string;
  customAnswer?: string;
  cancel?: boolean;
}
