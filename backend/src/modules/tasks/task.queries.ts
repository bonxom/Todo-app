import { Temporal } from "@js-temporal/polyfill";
import mongoose from "mongoose";
import Task from "./task.model.js";
import { taskRepository } from "./task.repository.js";
import type { ITask, ITaskDocument } from "./task.types.js";
import { categoryQueries } from "../categories/index.js";
import { projectQueries } from "../projects/index.js";
import type { ProjectSummary, ProjectTaskReadPort } from "../projects/index.js";
import type { IUserDocument } from "../users/index.js";
import {
  ACTIVE_STATUSES,
  FINISHED_STATUSES,
} from "../../shared/constants/taskStatus.js";
import { dayRange } from "../../shared/utils/dateTime.js";
import { ownedTaskFilter } from "./taskOwnership.js";

export interface TaskStatsGroup {
  _id: {
    status: ITask["status"];
    day: string | null;
    categoryId: mongoose.Types.ObjectId | null;
  };
  count: number;
  overdue: number;
  high: number;
  tomorrow: number;
  noDeadline: number;
  stale: number;
  categoryName?: string;
}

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

async function buildTaskAccessQuery(
  user: IUserDocument,
): Promise<Record<string, unknown>> {
  return ownedTaskFilter(user._id.toString());
}

async function buildStatsScope(
  user: IUserDocument,
): Promise<Record<string, unknown>> {
  return ownedTaskFilter(user._id.toString());
}

const eventDate = (field: string) => ({
  $ifNull: [field, "$updatedAt", "$createdAt"],
});
const completedDate = eventDate("$completedAt");
const active = { $in: ["$status", ACTIVE_STATUSES] };
const finished = { $in: ["$status", FINISHED_STATUSES] };

export const taskQueries = {
  findById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<ITaskDocument | null> {
    return taskRepository.findById(id);
  },

  findByIdPopulated(
    id: mongoose.Types.ObjectId | string,
  ): Promise<ITaskDocument | null> {
    return taskRepository.findByIdPopulated(id);
  },

  findByIdLean(id: mongoose.Types.ObjectId | string) {
    return Task.findById(id).lean();
  },

  find(
    query: Record<string, unknown> = {},
    options: { sort?: Record<string, 1 | -1> } = {},
  ): Promise<ITaskDocument[]> {
    return taskRepository.find(query, options);
  },

  findPopulated(
    query: Record<string, unknown> = {},
    options: { sort?: Record<string, 1 | -1> } = {},
  ): Promise<ITaskDocument[]> {
    return taskRepository.findPopulated(query, options);
  },

  create(data: Record<string, unknown>): Promise<ITaskDocument> {
    return taskRepository.create(data);
  },

  updateById(
    id: mongoose.Types.ObjectId | string,
    update: Record<string, unknown>,
  ): Promise<ITaskDocument | null> {
    return taskRepository.updateById(id, update);
  },

  updateByIdPopulated(
    id: mongoose.Types.ObjectId | string,
    update: Record<string, unknown>,
  ): Promise<ITaskDocument | null> {
    return taskRepository.updateByIdPopulated(id, update);
  },

  deleteById(
    id: mongoose.Types.ObjectId | string,
  ): Promise<ITaskDocument | null> {
    return taskRepository.deleteById(id);
  },

  findPaginated(
    query: Record<string, unknown>,
    paging: { skip: number; limit: number; sort: Record<string, 1 | -1> },
  ): Promise<{ data: ITaskDocument[]; totalCount: number }> {
    return taskRepository.findPaginated(query, paging);
  },

  countAndListTasks(
    query: Record<string, unknown>,
    paging: { skip: number; limit: number; sort: Record<string, 1 | -1> },
  ): Promise<{ data: ITaskDocument[]; totalCount: number }> {
    return taskRepository.findPaginated(query, paging);
  },

  findTasksByIds(
    ids: readonly (mongoose.Types.ObjectId | string)[],
  ): Promise<ITaskDocument[]> {
    return Task.find({ _id: { $in: [...ids] } });
  },

  aggregate(
    pipeline: mongoose.PipelineStage[],
  ): Promise<Array<Record<string, unknown>>> {
    return taskRepository.aggregate(pipeline);
  },

  getReadableTaskScope(user: IUserDocument): Promise<Record<string, unknown>> {
    return buildTaskAccessQuery(user);
  },

  async aggregateStatsSummary(
    user: IUserDocument,
    timeZone: string,
    now: Date,
  ): Promise<TaskStatsGroup[]> {
    const tomorrow = dayRange(
      Temporal.Instant.fromEpochMilliseconds(now.getTime())
        .toZonedDateTimeISO(timeZone)
        .toPlainDate()
        .add({ days: 1 }),
      timeZone,
    );
    const weekAgo = new Date(now.getTime() - 7 * 86400000);
    return Task.aggregate<TaskStatsGroup>([
      { $match: await buildStatsScope(user) },
      {
        $group: {
          _id: {
            status: "$status",
            categoryId: { $cond: [finished, "$categoryId", null] },
            day: {
              $cond: [
                finished,
                {
                  $dateToString: {
                    format: "%Y-%m-%d",
                    timezone: timeZone,
                    date: {
                      $cond: [
                        { $eq: ["$status", "completed"] },
                        completedDate,
                        eventDate("$givenUpAt"),
                      ],
                    },
                  },
                },
                null,
              ],
            },
          },
          count: { $sum: 1 },
          overdue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    active,
                    { $eq: [{ $type: "$dueDate" }, "date"] },
                    { $lt: ["$dueDate", now] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          tomorrow: {
            $sum: {
              $cond: [
                {
                  $and: [
                    active,
                    { $gte: ["$dueDate", tomorrow.$gte] },
                    { $lt: ["$dueDate", tomorrow.$lt] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          noDeadline: {
            $sum: {
              $cond: [
                {
                  $and: [
                    active,
                    { $eq: [{ $ifNull: ["$dueDate", null] }, null] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          stale: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "in-progress"] },
                    { $lte: ["$updatedAt", weekAgo] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          high: {
            $sum: {
              $cond: [{ $and: [active, { $eq: ["$priority", "High"] }] }, 1, 0],
            },
          },
        },
      },
      {
        $lookup: {
          from: categoryQueries.collectionName(),
          localField: "_id.categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      {
        $project: {
          count: 1,
          overdue: 1,
          high: 1,
          tomorrow: 1,
          noDeadline: 1,
          stale: 1,
          categoryName: { $first: "$category.name" },
        },
      },
    ]);
  },

  async findCompletedTasksForRange(
    user: IUserDocument,
    range: { $gte: Date; $lt: Date },
  ) {
    return Task.find({
      $and: [
        await buildStatsScope(user),
        {
          status: "completed",
          $expr: {
            $and: [
              { $gte: [completedDate, range.$gte] },
              { $lt: [completedDate, range.$lt] },
            ],
          },
        },
      ],
    })
      .populate({ path: "categoryId", select: "name", ordered: true })
      .populate({ path: "projectId", select: "name", ordered: true });
  },

  findTasksForNotificationWindow(now: Date, afterId?: string) {
    return Task.find({
      status: { $in: ["pending", "in-progress"] },
      dueDate: { $ne: null, $lte: new Date(now.getTime() + 36_000_000) },
      ...(afterId ? { _id: { $gt: afterId } } : {}),
    })
      .select("_id")
      .sort({ _id: 1 })
      .limit(200)
      .lean();
  },

  async findNotificationCandidateById(id: string) {
    const task = await Task.findById(id).lean();
    if (!task) return null;
    const [category, project] = await Promise.all([
      task.categoryId ? categoryQueries.findByIdLean(task.categoryId) : null,
      task.projectId ? projectQueries.findByIdLean(task.projectId) : null,
    ]);
    if (task.categoryId && !category) {
      return {
        taskId: task._id,
        status: task.status,
        dueAt: task.dueDate ?? null,
        title: task.title,
        recipientIds: [],
        deadlineChangedAt: task.deadlineChangedAt ?? task.createdAt,
      };
    }
    if (task.projectId && !project) {
      return {
        taskId: task._id,
        status: task.status,
        dueAt: task.dueDate ?? null,
        title: task.title,
        recipientIds: [],
        deadlineChangedAt: task.deadlineChangedAt ?? task.createdAt,
      };
    }
    if (
      (task.categoryId === null || task.categoryId === undefined) &&
      (task.projectId === null || task.projectId === undefined)
    ) {
      return {
        taskId: task._id,
        status: task.status,
        dueAt: task.dueDate ?? null,
        title: task.title,
        recipientIds: [],
        deadlineChangedAt: task.deadlineChangedAt ?? task.createdAt,
      };
    }
    const owners = new Map<string, mongoose.Types.ObjectId>();
    for (const owner of [category?.userId, project?.userId])
      if (owner) owners.set(String(owner), owner);
    return {
      taskId: task._id,
      status: task.status,
      dueAt: task.dueDate ?? null,
      title: task.title,
      recipientIds: owners.size === 1 ? [...owners.values()] : [],
      deadlineChangedAt: task.deadlineChangedAt ?? task.createdAt,
    };
  },

  collectionName(): string {
    return Task.collection.name;
  },
};

export async function countOwnedTasks(ownerId: string): Promise<number> {
  return taskRepository.count(await ownedTaskFilter(ownerId));
}

export const projectTaskReadAdapter: ProjectTaskReadPort = {
  async summarizeByProjectIds(projectIds, ownerId) {
    if (projectIds.length === 0) return new Map();

    const summaries: Array<Record<string, unknown>> =
      await taskRepository.aggregate([
        {
          $match: {
            $and: [
              await ownedTaskFilter(ownerId),
              { projectId: { $in: projectIds } },
            ],
          },
        },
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

  async isProjectCompletionEligible(
    projectId: mongoose.Types.ObjectId,
    ownerId: string,
  ) {
    const summary: Array<Record<string, unknown>> =
      await taskRepository.aggregate([
        {
          $match: {
            $and: [await ownedTaskFilter(ownerId), { projectId }],
          },
        },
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

  async findPopulatedByProjectId(
    projectId: mongoose.Types.ObjectId,
    ownerId: string,
  ) {
    return taskRepository.findPopulated(
      {
        $and: [await ownedTaskFilter(ownerId), { projectId }],
      },
      { sort: { dueDate: 1, createdAt: -1 } },
    );
  },
};
