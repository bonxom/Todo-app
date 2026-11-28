import type { ChatResponse } from "./domain";
import type { PublicReply, PublicReplyBlock } from "./replyBlocks";

export type TurnStatus =
  | "processing"
  | "stopping"
  | "completed"
  | "failed"
  | "cancelled"
  | "timed_out"
  | "interrupted";

export type ToolProgressStatus = "started" | "succeeded" | "failed" | "unknown";

export interface ToolProgress {
  toolCallId: string;
  toolName?: string;
  label?: string;
  status: ToolProgressStatus;
  summary?: string;
  order?: number;
}

export interface ReasoningBlock {
  blockId: string;
  text: string;
  order?: number;
}

export interface TurnSnapshot {
  turnId: string;
  conversationId: string;
  requestId: string;
  status: TurnStatus;
  partialResponse?: string;
  lastEventSeq: number;
  toolProgress: ToolProgress[];
  reasoningBlocks?: ReasoningBlock[];
  deadlineAt: string;
  terminalReason?: string;
  replyRevision?: number;
  reply?: PublicReply;
  result?: ChatResponse;
}

export interface ReplyPartPayload {
  transferId: string;
  blockId: string;
  revision: number;
  partIndex: number;
  totalParts: number;
  chunk: string;
}

export interface ReplyBlockCommittedPayload {
  blockId: string;
  kind: "text" | "ui";
  revision: number;
  sha256: string;
  inline: boolean;
  transferId?: string;
  totalParts?: number;
  block?: PublicReplyBlock;
}

export interface ChatStreamEventData {
  version: 1;
  turnId: string;
  seq: number;
  occurredAt: string;
  payload: unknown;
}

export interface ChatStreamEvent {
  id: string;
  event: string;
  data: ChatStreamEventData;
}
