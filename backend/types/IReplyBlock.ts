import type { ContextualActionBinding } from "./A2UI/IContextualUi.js";
import type { ProposalView } from "./A2UI/ITaskProposal.js";
import type { UiActionBinding } from "./A2UI/IUiAction.js";
import type { FormActionBinding } from "./A2UI/IUiForm.js";
import type { StoredUiSurface, UiSurfaceEnvelope } from "./A2UI/IUiSurface.js";

export type PublicContextualActionBinding =
  | {
      id: string;
      key: string;
      mode: "form";
      name: "task.create" | "project.create" | "category.create";
      formKey: string;
      summary: ContextualActionBinding["summary"];
    }
  | {
      id: string;
      key: string;
      mode: "form";
      name: "task.update" | "project.update" | "category.update";
      targetId: string;
      formKey: string;
      summary: ContextualActionBinding["summary"];
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name: "task.update";
      targetId: string;
      expectedUpdatedAt: string;
      summary: ContextualActionBinding["summary"];
    }
  | {
      id: string;
      key: string;
      mode: "fixed";
      name:
        | "project.update"
        | "category.update"
        | "task.delete"
        | "project.delete"
        | "category.delete";
      targetId: string;
      summary: ContextualActionBinding["summary"];
    };

export type PublicAnyActionBinding =
  UiActionBinding | FormActionBinding | PublicContextualActionBinding;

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
