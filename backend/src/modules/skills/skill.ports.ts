import type { Request } from "express";
import type { ClientSession } from "mongoose";

export interface OpenSkillDraftConversationInput {
  draftId: string;
  expectedHeadRevision: number;
  locale: "vi" | "en";
  req: Request;
}

export interface SkillChatPort {
  openDraftConversation(
    input: OpenSkillDraftConversationInput,
  ): Promise<{ conversationId: string }>;
  hasActiveTurnPinningDraft(
    userId: string,
    draftId: string,
    session: ClientSession,
  ): Promise<boolean>;
}

let configuredPort: SkillChatPort | undefined;

export function configureSkillChatPort(port: SkillChatPort): void {
  configuredPort = port;
}

export function getSkillChatPort(): SkillChatPort {
  if (!configuredPort) {
    throw new Error(
      "SkillChatPort has not been configured. Call wireModules() during application startup.",
    );
  }
  return configuredPort;
}
