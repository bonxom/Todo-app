import type { Request, Response } from "express";
import { taskProposalActionService } from "../services/taskProposalActionService.js";
import { uiPresentationService } from "../services/uiPresentationService.js";
import type { ProposalAction } from "../types/ITaskProposal.js";
import type { A2uiProposalContinuation } from "../types/IA2uiChat.js";
import { getA2uiChatPort } from "../a2ui.ports.js";
import { assertCurrentSession } from "../../users/index.js";

export const handleProposalAction = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const port = getA2uiChatPort();
  const userId = String(req.user!._id);
  const conversationId = String(req.params.conversationId);
  const proposalId = String(req.params.proposalId);
  const action = req.validatedBody as ProposalAction;
  let continuation: A2uiProposalContinuation | undefined;

  const resultView = await taskProposalActionService.apply(
    userId,
    conversationId,
    proposalId,
    action,
    async (view, session) => {
      continuation = await port.claimProposalContinuation(
        userId,
        view,
        action.requestId,
        session,
        req.user!.sessionVersion,
      );
    },
    () => assertCurrentSession(String(req.user!._id), req.user!.sessionVersion),
  );

  if (continuation?.claimed)
    port.startProposalContinuation(continuation.turn, req);
  const [envelope, run] = await Promise.all([
    uiPresentationService.forProposal(userId, resultView),
    continuation
      ? port.getRunSnapshot(userId, conversationId, continuation.turn._id)
      : undefined,
  ]);

  res.status(200).json({
    success: true,
    data: { ...envelope, ...(run ? { continuation: run } : {}) },
  });
};
