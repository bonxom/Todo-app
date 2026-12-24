import { createDefaultCategories } from "./modules/categories/index.js";
import { configureProjectTaskReadPort } from "./modules/projects/index.js";
import { projectTaskReadAdapter } from "./modules/tasks/index.js";
import {
  registerUserCreatedHook,
  registerUserDeletedHook,
} from "./modules/users/index.js";
import {
  configureSkillChatPort,
  cleanupAgentDraftsForUser,
} from "./modules/skills/index.js";
import { configureAttachmentConversationPort } from "./modules/attachments/index.js";
import { conversationRepository } from "../repositories/conversationRepository.js";
import { conversationService } from "../services/conversationService.js";
import { createMcpContext } from "../mcp/context.js";
import ChatTurn from "../models/ChatTurn.js";

let wired = false;

export function wireModules(): void {
  if (wired) return;
  wired = true;
  registerUserCreatedHook(createDefaultCategories);
  registerUserDeletedHook(cleanupAgentDraftsForUser);
  configureProjectTaskReadPort(projectTaskReadAdapter);
  configureAttachmentConversationPort({
    get: (userId, conversationId) =>
      conversationRepository.get(userId, conversationId),
  });
  configureSkillChatPort({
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
  });
}
