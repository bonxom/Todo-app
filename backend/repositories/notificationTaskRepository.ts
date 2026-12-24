import { taskQueries } from "../src/modules/tasks/index.js";

export const notificationTaskRepository = {
  async findCandidateIds(now: Date, afterId?: string): Promise<string[]> {
    const tasks = await taskQueries.findTasksForNotificationWindow(
      now,
      afterId,
    );
    return tasks.map((t) => String(t._id));
  },
  findCurrentCandidate(id: string) {
    return taskQueries.findNotificationCandidateById(id);
  },
};
