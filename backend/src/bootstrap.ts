import mongoose from "mongoose";
import { createDefaultCategories } from "./modules/categories/index.js";
import {
  configureProjectTaskReadPort,
  type ProjectSummary,
  type ProjectTaskReadPort,
} from "./modules/projects/index.js";
import { registerUserCreatedHook } from "./modules/users/index.js";
import { taskRepository } from "../repositories/taskRepository.js";
import { FINISHED_STATUSES } from "./shared/constants/taskStatus.js";

const addCompletionRate = (
  summary: Record<string, unknown> & { _id?: unknown },
): ProjectSummary => {
  const { _id, ...rest } = summary;
  const total = (rest.totalTasks as number) || 0;
  const finished =
    ((rest.completedTasks as number) || 0) +
    ((rest.givenUpTasks as number) || 0);
  return {
    totalTasks: total,
    finishedTasks: finished,
    pendingTasks: (rest.pendingTasks as number) || 0,
    inProgressTasks: (rest.inProgressTasks as number) || 0,
    completedTasks: (rest.completedTasks as number) || 0,
    givenUpTasks: (rest.givenUpTasks as number) || 0,
    scheduledTasks: (rest.scheduledTasks as number) || 0,
    canComplete: total > 0 && finished === total,
    completionRate:
      total > 0
        ? Math.round(((rest.completedTasks as number) / total) * 100)
        : 0,
  };
};

const projectTaskReadPort: ProjectTaskReadPort = {
  async summarizeByProjectIds(projectIds) {
    if (projectIds.length === 0) return new Map();

    const summaries: Array<Record<string, unknown>> =
      await taskRepository.aggregate([
        { $match: { projectId: { $in: projectIds } } },
        {
          $group: {
            _id: "$projectId",
            totalTasks: { $sum: 1 },
            pendingTasks: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
            inProgressTasks: {
              $sum: { $cond: [{ $eq: ["$status", "in-progress"] }, 1, 0] },
            },
            completedTasks: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
            givenUpTasks: {
              $sum: { $cond: [{ $eq: ["$status", "given-up"] }, 1, 0] },
            },
            scheduledTasks: {
              $sum: { $cond: [{ $ifNull: ["$dueDate", false] }, 1, 0] },
            },
          },
        },
      ]);

    return new Map(summaries.map((s) => [String(s._id), addCompletionRate(s)]));
  },

  async isProjectCompletionEligible(projectId: mongoose.Types.ObjectId) {
    const summary: Array<Record<string, unknown>> =
      await taskRepository.aggregate([
        { $match: { projectId } },
        {
          $group: {
            _id: "$projectId",
            totalTasks: { $sum: 1 },
            unfinishedTasks: {
              $sum: { $cond: [{ $in: ["$status", FINISHED_STATUSES] }, 0, 1] },
            },
          },
        },
      ]);

    const result = summary[0] || { totalTasks: 0, unfinishedTasks: 0 };
    return (
      (result.totalTasks as number) > 0 &&
      (result.unfinishedTasks as number) === 0
    );
  },

  findPopulatedByProjectId(projectId: mongoose.Types.ObjectId) {
    return taskRepository.findPopulated(
      { projectId },
      { sort: { dueDate: 1, createdAt: -1 } },
    );
  },
};

let wired = false;

export function wireModules(): void {
  if (wired) return;
  wired = true;
  registerUserCreatedHook(createDefaultCategories);
  configureProjectTaskReadPort(projectTaskReadPort);
}
