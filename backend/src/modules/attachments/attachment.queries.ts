import { attachmentRepository } from "./attachment.repository.js";

export const attachmentQueries = {
  hasAttachedImage(userId: string, conversationId: string): Promise<boolean> {
    return attachmentRepository.hasAttachedImage(userId, conversationId);
  },
};
