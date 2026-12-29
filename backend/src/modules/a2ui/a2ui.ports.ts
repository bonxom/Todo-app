import type { Request } from "express";
import type { ClientSession } from "mongoose";
import type { StoredUiSurface } from "./types/IUiSurface.js";
import type {
  A2uiChatTurn,
  A2uiConversation,
  A2uiPresentationTurn,
  A2uiProposalContinuation,
  A2uiRunSnapshot,
} from "./types/IA2uiChat.js";
import type { ProposalView } from "./types/ITaskProposal.js";
import type { UiActionLocation } from "./types/IUiAction.js";
import type { WorkspaceView } from "./validations/workspaceUiValidation.js";

export interface A2uiChatPort {
  getConversation(
    userId: string,
    conversationId: string,
  ): Promise<A2uiConversation | null>;
  findActiveTurn(
    userId: string,
    conversationId: string,
    turnId: string | null | undefined,
  ): Promise<A2uiChatTurn | null>;
  findTurnByProposal(
    userId: string,
    conversationId: string,
    proposalId: string,
  ): Promise<A2uiChatTurn | null>;
  findReplySurface(
    turn: Pick<A2uiPresentationTurn, "reply" | "uiSurface">,
    surfaceId: string,
  ): StoredUiSurface | undefined;
  persistWorkspaceView(
    location: UiActionLocation,
    userId: string,
    workspace: WorkspaceView,
  ): Promise<void>;
  claimProposalContinuation(
    userId: string,
    view: ProposalView,
    actionRequestId: string,
    session: ClientSession,
    pinnedVersion: number,
  ): Promise<A2uiProposalContinuation | undefined>;
  startProposalContinuation(turn: A2uiChatTurn, req: Request): void;
  getRunSnapshot(
    userId: string,
    conversationId: string,
    turnId: string,
  ): Promise<A2uiRunSnapshot>;
}

let configuredPort: A2uiChatPort | undefined;

export function configureA2uiChatPort(port: A2uiChatPort): void {
  configuredPort = port;
}

export function getA2uiChatPort(): A2uiChatPort {
  if (!configuredPort) {
    throw new Error(
      "A2uiChatPort has not been configured. Call wireModules() during application startup.",
    );
  }
  return configuredPort;
}
