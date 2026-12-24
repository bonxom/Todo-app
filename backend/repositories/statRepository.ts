import type { IUserDocument } from "../src/modules/users/index.js";
import {
  taskQueries,
  type TaskStatsGroup,
} from "../src/modules/tasks/index.js";

export type StatGroup = TaskStatsGroup;

export const statRepository = {
  groups(user: IUserDocument, timeZone: string, now: Date) {
    return taskQueries.aggregateStatsSummary(user, timeZone, now);
  },
  completed(user: IUserDocument, range: { $gte: Date; $lt: Date }) {
    return taskQueries.findCompletedTasksForRange(user, range);
  },
};
