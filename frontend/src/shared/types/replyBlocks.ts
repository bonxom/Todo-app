import type { ProposalView } from "./A2UI/taskProposal";
import type { UiActionOutcome } from "./A2UI/uiAction";
import type { AnyActionBinding } from "./A2UI/uiForm";
import type { UiSurfaceEnvelope } from "./A2UI/uiSurface";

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
      actionBindings?: AnyActionBinding[];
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

export type { UiActionOutcome };
