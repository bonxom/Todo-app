import { projectQueries } from "../src/modules/projects/index.js";
import { conversationRepository } from "../repositories/conversationRepository.js";
import { AppError } from "../src/shared/errors/AppError.js";
import { PROJECT_ERROR } from "../src/modules/projects/index.js";

export async function requireOwnedProject(userId: string, projectId: string) {
  if (!(await projectQueries.findOwnedById(projectId, userId))) {
    throw new AppError(PROJECT_ERROR.NOT_FOUND);
  }
}

export const conversationContextService = {
  async update(
    userId: string,
    conversationId: string,
    projectId: string | null,
  ): Promise<{ conversationId: string; contextProjectId: string | null }> {
    if (projectId !== null) {
      await requireOwnedProject(userId, projectId);
    }

    const updated = await conversationRepository.updateContext(
      userId,
      conversationId,
      projectId,
    );

    return {
      conversationId: String(updated._id),
      contextProjectId: updated.contextProjectId
        ? String(updated.contextProjectId)
        : null,
    };
  },
};
