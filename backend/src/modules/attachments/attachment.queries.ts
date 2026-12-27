import { attachmentRepository } from "./attachment.repository.js";
import type { AttachmentView } from "./attachment.types.js";

export const attachmentQueries = {
  hasAttachedImage(userId: string, conversationId: string): Promise<boolean> {
    return attachmentRepository.hasAttachedImage(userId, conversationId);
  },
  recentDocuments(
    userId: string,
    conversationId: string,
    excludeIds: string[],
    limit: number,
  ): Promise<AttachmentView[]> {
    return attachmentRepository.recentDocuments(
      userId,
      conversationId,
      excludeIds,
      limit,
    );
  },
};
