import {
  workspaceActionResultSchema,
  type WorkspaceActionInput,
} from "../types/A2UI/workspace";
import axiosInstance from "./httpClient";
export const workspaceActionService = {
  async submit(
    location: { conversationId: string; turnId: string; surfaceId: string },
    input: WorkspaceActionInput,
  ) {
    const response = await axiosInstance.post(
      `/api/ai/conversations/${location.conversationId}/turns/${location.turnId}/surfaces/${location.surfaceId}/workspace-actions`,
      input,
    );
    return workspaceActionResultSchema.parse(response.data);
  },
};
