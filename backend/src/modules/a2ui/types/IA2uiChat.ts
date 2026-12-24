import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import type { StoredUiSurface } from "./IUiSurface.js";

export type A2uiStoredReplyBlock =
  | {
      id: string;
      revision?: number;
      kind: "text";
      text: string;
      sourceMessageId?: string;
    }
  | {
      id: string;
      revision?: number;
      kind: "ui";
      surface: StoredUiSurface;
      proposalId?: string;
    };

export type A2uiStoredReply = {
  version: 1;
  blocks: A2uiStoredReplyBlock[];
};

export type A2uiPresentationTurn = {
  _id?: string;
  response?: string;
  uiSurface?: StoredUiSurface | null;
  messages?: ChatCompletionMessageParam[];
  reply?: A2uiStoredReply | null;
};

export interface A2uiChatTurn extends A2uiPresentationTurn {
  _id: string;
  conversationId: string;
  status: string;
  proposalId?: string;
}

export interface A2uiConversation {
  _id: string;
  userId: unknown;
}

export interface A2uiRunSnapshot {
  turnId: string;
  conversationId: string;
  requestId: string;
  status: string;
  partialResponse: string;
  lastEventSeq: number;
  toolProgress: unknown[];
  reasoningBlocks?: unknown[];
  deadlineAt: string;
  terminalReason?: string;
  replyRevision?: number;
  reply?: unknown;
  result?: unknown;
}

export interface A2uiProposalContinuation {
  turn: A2uiChatTurn;
  claimed: boolean;
}
