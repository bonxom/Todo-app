import type { ClientSession } from "mongoose";
import { taskProposalRepository } from "../repositories/taskProposalRepository.js";
import type {
  ITaskProposal,
  ProposalIntent,
  ProposalResolution,
  ProposalView,
} from "../types/ITaskProposal.js";

export const taskProposalStore = {
  initIndexes: () => taskProposalRepository.initIndexes(),
  findRecentConfirmed: (userId: string, conversationId: string) =>
    taskProposalRepository.findRecentConfirmed(userId, conversationId),
  findRecentCancelled: (userId: string, conversationId: string) =>
    taskProposalRepository.findRecentCancelled(userId, conversationId),
  findByTurn: (userId: string, turnId: string, session?: ClientSession) =>
    taskProposalRepository.findByTurn(userId, turnId, session),
  findByTurnIds: (userId: string, turnIds: string[], session?: ClientSession) =>
    taskProposalRepository.findByTurnIds(userId, turnIds, session),
  findByUserAndTurn: (
    userId: string,
    turnId: string,
    session?: ClientSession,
  ) => taskProposalRepository.findByUserAndTurn(userId, turnId, session),
  create: (proposal: Partial<ITaskProposal>, session?: ClientSession) =>
    taskProposalRepository.create(proposal, session),
};
