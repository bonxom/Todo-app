import mongoose from "mongoose";
import { Temporal } from "@js-temporal/polyfill";
import { dayRange } from "../src/shared/utils/dateTime.js";
import type { IDailyStat } from "../types/IStat.js";
import { statRepository } from "../repositories/statRepository.js";
import { DATE_KEY_PATTERN } from "../src/shared/constants/datePatterns.js";
import { AppError } from "../src/shared/errors/AppError.js";
import { COMMON_ERROR } from "../src/shared/errors/commonErrors.js";
import type { ITaskDocument } from "../src/modules/tasks/index.js";
import { IUserDocument } from "../src/modules/users/index.js";

interface EntityPayload {
  _id: mongoose.Types.ObjectId;
  name: string;
}

interface SerializedCompletedTask {
  _id: mongoose.Types.ObjectId;
  title: string;
  description: string | undefined;
  completedAt: Date | null;
  completionDate: Date;
  dueDate: Date | null;
  priority: string;
  status: string;
  project: EntityPayload | null;
  category: EntityPayload | null;
}

interface PopulatedCategory {
  _id: mongoose.Types.ObjectId;
  name: string;
}

interface PopulatedProject {
  _id: mongoose.Types.ObjectId;
  name: string;
}

const getTaskCompletionDate = (task: ITaskDocument): Date =>
  task.completedAt || task.updatedAt || task.createdAt;

const getEntityPayload = (
  entity: PopulatedProject | PopulatedCategory | null,
): EntityPayload | null => {
  if (!entity) return null;
  return { _id: entity._id, name: entity.name };
};

const serializeCompletedTask = (
  task: ITaskDocument,
): SerializedCompletedTask => ({
  _id: task._id,
  title: task.title,
  description: task.description,
  completedAt: task.completedAt || null,
  completionDate: getTaskCompletionDate(task),
  dueDate: task.dueDate || null,
  priority: task.priority,
  status: task.status,
  project: getEntityPayload(
    task.projectId as unknown as PopulatedProject | null,
  ),
  category: getEntityPayload(
    task.categoryId as unknown as PopulatedCategory | null,
  ),
});

const counter = {
  completed: "completedTasks",
  "given-up": "givenUpTasks",
  pending: "pendingTasks",
  "in-progress": "inProgressTasks",
} as const;
export const statService = {
  async getStats(user: IUserDocument, timeZone = "UTC") {
    const groups = await statRepository.groups(user, timeZone, new Date());
    const totals = {
      totalTasks: 0,
      completedTasks: 0,
      givenUpTasks: 0,
      pendingTasks: 0,
      inProgressTasks: 0,
      overdueCount: 0,
      tomorrowCount: 0,
      noDeadlineCount: 0,
      staleCount: 0,
      highPriorityCount: 0,
    };
    const days = new Map<string, IDailyStat>();
    for (const {
      _id: { status, day, categoryId },
      count,
      high,
      overdue,
      tomorrow,
      noDeadline,
      stale,
      categoryName,
    } of groups) {
      totals.totalTasks += count;
      totals[counter[status]] += count;
      totals.overdueCount += overdue;
      totals.tomorrowCount += tomorrow;
      totals.noDeadlineCount += noDeadline;
      totals.staleCount += stale;
      totals.highPriorityCount += high;
      if (!day || (status !== "completed" && status !== "given-up")) continue;
      // The date encodes a local calendar key using the existing UTC-midnight wire format.
      const daily: IDailyStat = days.get(day) ?? {
        date: new Date(day + "T00:00:00Z"),
        completedTasks: 0,
        givenUpTasks: 0,
        completedOfEachCategory: [],
        givenUpOfEachCategory: [],
      };
      daily[counter[status]] += count;
      if (categoryId) {
        const items =
          status === "completed"
            ? daily.completedOfEachCategory
            : daily.givenUpOfEachCategory;
        items.push({
          categoryId,
          categoryName: categoryName ?? "Uncategorized",
          count,
        });
      }
      days.set(day, daily);
    }
    return {
      userId: user._id,
      ...totals,
      dailyStats: [...days.values()].sort(
        (a, b) => a.date.getTime() - b.date.getTime(),
      ),
    };
  },
  async getCompletedTasksByDate(
    user: IUserDocument,
    date: string,
    timeZone = "UTC",
  ): Promise<SerializedCompletedTask[]> {
    if (!DATE_KEY_PATTERN.test(date))
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    let range;
    try {
      range = dayRange(Temporal.PlainDate.from(date), timeZone);
    } catch {
      throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
    }
    const tasks = await statRepository.completed(user, range);
    return tasks
      .sort(
        (a, b) =>
          getTaskCompletionDate(a).getTime() -
          getTaskCompletionDate(b).getTime(),
      )
      .map(serializeCompletedTask);
  },
};
