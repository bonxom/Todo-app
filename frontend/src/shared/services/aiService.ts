import axiosInstance from "./httpClient";
import type {
  ChatPayload,
  ConversationSnapshot,
  ConversationContextResponse,
  ChatResponse,
  GenerateTasksPayload,
  GenerateTasksResponse,
} from "../types/domain";
import type {
  ProposalAction,
  ProposalEnvelope,
} from "../types/A2UI/taskProposal";

export type ConversationSummary = {
  id: string;
  title: string;
  updatedAt: string;
  projectId?: string | null;
};

export type ConversationPage = {
  items: ConversationSummary[];
  nextCursor: string | null;
  hasMore: boolean;
};

export type ListConversationsParams = {
  cursor?: string | null;
  limit?: number;
  search?: string;
  signal?: AbortSignal;
};

export const aiService = {
  async openTaskConversation(taskId: string, locale: "vi" | "en") {
    const response = await axiosInstance.post<{
      data: { conversationId: string };
    }>("/api/ai/tasks/" + taskId + "/conversation", { locale });
    return response.data.data.conversationId;
  },
  getConversationCapabilities: async (): Promise<{
    taskProposals: boolean;
    uiComposition?: boolean;
    interactiveUi?: boolean;
    uiForms?: boolean;
    blockMessages?: boolean;
    progressiveUi?: boolean;
    surfaceUpdates?: boolean;
    suggestedReplies?: boolean;
    suggestedRepliesMaxCount?: number;
    uiActions?: string[];
  }> => {
    const response = await axiosInstance.get<{
      taskProposals: boolean;
      uiComposition?: boolean;
      interactiveUi?: boolean;
      uiForms?: boolean;
      blockMessages?: boolean;
      progressiveUi?: boolean;
      surfaceUpdates?: boolean;
      suggestedReplies?: boolean;
      suggestedRepliesMaxCount?: number;
      uiActions?: string[];
    }>("/api/ai/conversations/capabilities");
    return response.data;
  },
  applyProposalAction: async (
    conversationId: string,
    proposalId: string,
    action: ProposalAction,
  ): Promise<ProposalEnvelope> => {
    const response = await axiosInstance.post<{
      success: boolean;
      data: ProposalEnvelope;
    }>(
      `/api/ai/conversations/${conversationId}/proposals/${proposalId}/actions`,
      action,
    );
    return response.data.data;
  },
  listConversations: async (): Promise<ConversationSummary[]> => {
    const response = await axiosInstance.get<{
      data: ConversationSummary[];
    }>("/api/ai/conversations");
    return response.data.data;
  },
  listConversationsPage: async (
    params: ListConversationsParams = {},
  ): Promise<ConversationPage> => {
    const query: Record<string, string | number> = {};
    if (params.cursor) query.cursor = params.cursor;
    if (typeof params.limit === "number") query.limit = params.limit;
    const trimmedSearch = params.search?.trim();
    if (trimmedSearch) query.search = trimmedSearch;

    const response = await axiosInstance.get<{
      data: ConversationSummary[];
      pageInfo?: { nextCursor?: string | null; hasMore?: boolean };
    }>("/api/ai/conversations", {
      params: Object.keys(query).length ? query : undefined,
      signal: params.signal,
    });

    const items = Array.isArray(response.data?.data) ? response.data.data : [];
    const hasMore = Boolean(response.data?.pageInfo?.hasMore);
    const nextCursor =
      typeof response.data?.pageInfo?.nextCursor === "string"
        ? response.data.pageInfo.nextCursor
        : null;

    return {
      items,
      nextCursor: hasMore ? nextCursor : null,
      hasMore,
    };
  },
  getConversation: async (
    id?: string,
    before?: number,
  ): Promise<ConversationSnapshot | null> => {
    const response = await axiosInstance.get<{
      data: ConversationSnapshot | null;
    }>(id ? `/api/ai/conversations/${id}` : "/api/ai/conversations/latest", {
      params: before ? { before } : undefined,
    });
    return response.data.data;
  },
  createConversation: async (
    conversationId: string,
    projectId?: string,
  ): Promise<string> => {
    const response = await axiosInstance.post<{ conversationId: string }>(
      "/api/ai/conversations",
      { conversationId, ...(projectId ? { projectId } : {}) },
    );
    return response.data.conversationId;
  },
  updateConversationContext: async (
    conversationId: string,
    projectId: string | null,
  ): Promise<ConversationContextResponse> => {
    const response = await axiosInstance.patch<{
      data: ConversationContextResponse;
    }>(`/api/ai/conversations/${conversationId}/context`, { projectId });
    return response.data.data;
  },
  // Generate tasks based on user requirement
  generateTasks: async (
    requirementData: GenerateTasksPayload,
  ): Promise<GenerateTasksResponse> => {
    const response = await axiosInstance.post<GenerateTasksResponse>(
      "/api/ai/generate-tasks",
      requirementData,
    );
    return response.data;
  },

  // Get AI chat response
  getChatResponse: async (userInput: ChatPayload): Promise<ChatResponse> => {
    const response = await axiosInstance.post<ChatResponse>(
      "/api/ai/chat",
      userInput,
    );
    return response.data;
  },

  // Agentic AI chat response (MCP Server)
  getAgenticChatResponse: async (
    userInput: ChatPayload,
  ): Promise<ChatResponse> => {
    let timeZone = userInput.timeZone;
    if (!timeZone) {
      try {
        timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      } catch {
        /* Older clients fall back on the backend. */
      }
    }
    const payload = { ...userInput, ...(timeZone ? { timeZone } : {}) };
    const response = await axiosInstance.post<ChatResponse>(
      "/api/ai/chat-mcp",
      payload,
    );
    return response.data;
  },
};
