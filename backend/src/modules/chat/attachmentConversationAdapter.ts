import type { AttachmentConversationPort } from "../attachments/index.js";
import { conversationRepository } from "./conversations/repositories/conversationRepository.js";

export const attachmentConversationAdapter: AttachmentConversationPort = {
  get: (userId, conversationId) =>
    conversationRepository.get(userId, conversationId),
};
