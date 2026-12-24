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
import { configureA2uiChatPort } from "./modules/a2ui/index.js";
import { conversationRepository } from "../repositories/conversationRepository.js";
import { conversationService } from "../services/conversationService.js";
import { createMcpContext } from "../mcp/context.js";
import ChatTurn from "../models/ChatTurn.js";
import { chatTurnRepository } from "../repositories/chatTurnRepository.js";
import { chatStreamRepository } from "../repositories/chatStreamRepository.js";
import { chatRunService } from "../services/chatRunService.js";
import { findReplySurface } from "../services/replyPresentationService.js";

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
  configureA2uiChatPort({
    getConversation: async (userId, conversationId) => {
      try {
        const conversation = await conversationRepository.get(
          userId,
          conversationId,
        );
        return conversation
          ? { _id: String(conversation._id), userId: conversation.userId }
          : null;
      } catch {
        return null;
      }
    },
    findActiveTurn: (userId, conversationId, turnId) =>
      chatTurnRepository.active(userId, conversationId, turnId),
    findTurnByProposal: (userId, conversationId, proposalId) =>
      chatTurnRepository.findByProposal(userId, conversationId, proposalId),
    findReplySurface: (turn, surfaceId) =>
      findReplySurface(turn as never, surfaceId),
    persistWorkspaceView: async (location, userId, workspace) => {
      const turn = await chatTurnRepository.active(
        userId,
        location.conversationId,
        location.turnId,
      );
      if (!turn) return;
      const set: Record<string, unknown> = {};
      if (turn.uiSurface?.surfaceId === location.surfaceId)
        set["uiSurface.spec.workspace"] = workspace;
      turn.reply?.blocks.forEach((block, i) => {
        if (
          block.kind === "ui" &&
          block.surface.surfaceId === location.surfaceId
        )
          set[`reply.blocks.${i}.surface.spec.workspace`] = workspace;
      });
      if (Object.keys(set).length)
        await ChatTurn.updateOne(
          {
            _id: location.turnId,
            userId,
            conversationId: location.conversationId,
          },
          { $set: set },
        );
    },
    claimProposalContinuation: (userId, view, actionRequestId, session) =>
      conversationService.claimProposalContinuation(
        userId,
        view,
        actionRequestId,
        session,
      ),
    startProposalContinuation: (turn, req) =>
      chatRunService.start(
        turn as never,
        createMcpContext(req, ["tasks:write"]),
      ),
    getRunSnapshot: (userId, conversationId, turnId) =>
      chatStreamRepository.getSnapshot(userId, conversationId, turnId) as never,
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
