import type { SkillChatPort } from "../skills/index.js";
import { createMcpContext } from "../../../mcp/context.js";
import { conversationService } from "./conversations/services/conversationService.js";
import ChatTurn from "./streaming/models/ChatTurn.js";

export const skillChatAdapter: SkillChatPort = {
  openDraftConversation: (input) =>
    conversationService.openSkillDraft(
      input.draftId,
      input.expectedHeadRevision,
      input.locale,
      createMcpContext(input.req),
    ),
  hasActiveTurnPinningDraft: async (userId, draftId, session) =>
    Boolean(
      await ChatTurn.exists({
        userId,
        "pageContext.draftId": draftId,
        status: { $in: ["processing", "stopping", "awaiting_user"] },
      }).session(session),
    ),
};
