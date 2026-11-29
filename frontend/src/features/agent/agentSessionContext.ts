import type {
  ProposalAction,
  ProposalEnvelope,
} from "@/shared/types/A2UI/taskProposal";
import type {
  UiActionInput,
  UiActionState,
} from "@/shared/types/A2UI/uiAction";
import type { FormPreviewRow, FormPageInfo } from "@/shared/types/A2UI/uiForm";
import type { UiFormSession } from "@/features/tasks/hooks/A2UI/uiFormSession";
import { createContext, useContext } from "react";
import type { ConversationChat } from "@/features/tasks/hooks/useConversationChat";

export type AgentDraft = {
  text: string;
  files: File[];
  proposalDrafts: Record<string, unknown>;
};

export type AgentSessionOptions = {
  initialConversationId?: string;
  skipInitialLoad?: boolean;
};

export type ProposalSessionState = {
  saved?: ProposalEnvelope;
  pendingAction: ProposalAction | null;
  dirty: boolean;
};

export type UiActionSessionState = {
  states: Record<string, UiActionState>;
  frozenRequests: Map<string, UiActionInput>;
  statusMessage: string | null;
  errorMessage: string | null;
};

export type UiFormSessionState = {
  forms: Record<string, UiFormSession>;
  actionStates: Record<string, UiActionState>;
  results: Record<string, FormPreviewRow[]>;
  previewMeta: Record<string, { pageInfo: FormPageInfo } | undefined>;
  statusMessage: string | null;
  errorMessage: string | null;
  lastPendingFormKey?: string;
};

export interface AgentSessionContextValue {
  proposalSessions: Map<string, ProposalSessionState>;
  uiActionSessions?: Map<string, UiActionSessionState>;
  uiFormSessions?: Map<string, UiFormSessionState>;
  chat: ConversationChat;
  draft: AgentDraft;
  setDraft: (
    updater: AgentDraft | ((previous: AgentDraft) => AgentDraft),
  ) => void;
  setProposalDraft: (proposalId: string, draft: unknown) => void;
  clearDraft: (conversationId?: string) => void;
}

export const AgentSessionContext =
  createContext<AgentSessionContextValue | null>(null);

export function useAgentSession(): AgentSessionContextValue {
  const context = useContext(AgentSessionContext);
  if (!context)
    throw new Error(
      "useAgentSession must be used within an AgentSessionProvider",
    );
  return context;
}
