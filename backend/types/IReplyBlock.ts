import type {
  ProposalView,
  PublicAnyActionBinding,
  PublicContextualActionBinding,
  StoredUiSurface,
  UiSurfaceEnvelope,
} from "../src/modules/a2ui/index.js";

export type { PublicAnyActionBinding, PublicContextualActionBinding };

export type StoredReplyBlock =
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

export type StoredReply = {
  version: 1;
  blocks: StoredReplyBlock[];
};

export type PublicReplyBlock =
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
      surface: UiSurfaceEnvelope;
      actionBindings?: PublicAnyActionBinding[];
      proposal?: ProposalView;
    };

export type PublicReply = {
  version: 1;
  blocks: PublicReplyBlock[];
};

export type TerminalResultRef = {
  turnId: string;
  replyVersion?: 1;
};

export type ReplyTransferRecord = {
  transferId: string;
  blockId: string;
  revision: number;
  totalParts: number;
  sha256: string;
};

export type ReplyPartPayload = {
  transferId: string;
  blockId: string;
  revision: number;
  partIndex: number;
  totalParts: number;
  chunk: string;
};

export type ReplyBlockCommittedPayload = {
  blockId: string;
  kind: "text" | "ui";
  revision: number;
  sha256: string;
  inline: boolean;
  transferId?: string;
  totalParts?: number;
  block?: PublicReplyBlock;
};

export type ReplyUpdateReceipt = {
  blockId: string;
  surfaceId: string;
  revision: number;
};
