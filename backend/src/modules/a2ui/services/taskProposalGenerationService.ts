import { AppError } from "../../../shared/errors/AppError.js";
import { TASK_PROPOSAL_ERROR } from "../../../shared/errors/definitions/A2UI/taskProposalErrors.js";
import { CATEGORY_ERROR } from "../../categories/index.js";
import { randomUUID } from "node:crypto";
import type { IUserDocument } from "../../users/index.js";
import { categoryQueries } from "../../categories/index.js";
import { projectQueries } from "../../projects/index.js";
import { proposalItemsSchema } from "../validations/taskProposalValidation.js";
import type {
  ITaskProposal,
  ProposalItem,
  ProposalView,
} from "../types/ITaskProposal.js";
import { normalizeTaskDateInput } from "../../../shared/utils/dateTime.js";

export function toProposalView(proposal: ITaskProposal): ProposalView {
  return {
    id: proposal.proposalId,
    conversationId: proposal.conversationId,
    turnId: proposal.turnId,
    revision: proposal.revision,
    status: proposal.status,
    protocolVersion: proposal.protocolVersion,
    catalogId: proposal.catalogId,
    items: proposal.items,
    selectedItemIds:
      proposal.selectedItemIds ?? proposal.items.map((i) => i.id),
    createdTasks: proposal.createdTasks ?? [],
  };
}

export const taskProposalGenerationService = {
  async prepare(
    rawItems: Omit<ProposalItem, "id">[],
    context: { user: IUserDocument },
  ): Promise<ProposalItem[]> {
    // Validate original values before date normalization can roll calendar overflow.
    const parsed = proposalItemsSchema.parse(
      rawItems.map((item) => ({ ...item, id: randomUUID() })),
    );
    const userId = String(context.user._id);
    const categories = await categoryQueries.findByUserId(userId);
    const uncategorized = categories.find(
      (category) => category.name === "Uncategorized",
    );
    const result: ProposalItem[] = [];
    for (const item of parsed) {
      if (
        item.categoryId &&
        !categories.some((category) => String(category._id) === item.categoryId)
      )
        throw new AppError(TASK_PROPOSAL_ERROR.INVALID_REFERENCE);
      if (!item.categoryId && !uncategorized)
        throw new AppError(CATEGORY_ERROR.DEFAULT_CATEGORY_UNAVAILABLE);
      if (item.projectId) {
        const project = await projectQueries.findById(item.projectId);
        if (
          !project ||
          String(project.userId) !== userId ||
          project.status === "completed"
        )
          throw new AppError(TASK_PROPOSAL_ERROR.INVALID_REFERENCE);
      }
      result.push({
        ...item,
        categoryId: item.categoryId ?? String(uncategorized!._id),
        projectId: item.projectId ?? null,
        startDate:
          normalizeTaskDateInput(item.startDate).value?.toISOString() ?? null,
        dueDate:
          normalizeTaskDateInput(item.dueDate).value?.toISOString() ?? null,
      });
    }
    return result;
  },
};
