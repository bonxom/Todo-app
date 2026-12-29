import type { A2uiChatPort } from "../a2ui/index.js";
import { createMcpContext } from "../mcp/index.js";
import { conversationRepository } from "./conversations/repositories/conversationRepository.js";
import { conversationService } from "./conversations/services/conversationService.js";
import ChatTurn from "./streaming/models/ChatTurn.js";
import { chatTurnRepository } from "./streaming/repositories/chatTurnRepository.js";
import { chatStreamRepository } from "./streaming/repositories/chatStreamRepository.js";
import { chatRunService } from "./streaming/services/chatRunService.js";
import { findReplySurface } from "./reply/services/replyPresentationService.js";

export const a2uiChatAdapter: A2uiChatPort = {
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
      if (block.kind === "ui" && block.surface.surfaceId === location.surfaceId)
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
  claimProposalContinuation: (
    userId,
    view,
    actionRequestId,
    session,
    pinnedVersion,
  ) =>
    conversationService.claimProposalContinuation(
      userId,
      view,
      actionRequestId,
      session,
      pinnedVersion,
    ),
  startProposalContinuation: (turn, req) => {
    const context = createMcpContext(req, ["tasks:write"]);
    const pinned = (turn as { sessionVersion?: number }).sessionVersion;
    chatRunService.start(
      (pinned === undefined
        ? { ...turn, sessionVersion: context.user.sessionVersion }
        : turn) as never,
      context,
    );
  },
  getRunSnapshot: (userId, conversationId, turnId) =>
    chatStreamRepository.getSnapshot(userId, conversationId, turnId) as never,
};
