import type { Types } from "mongoose";
import { notificationRepository } from "./notificationRepository.js";
import { notificationTaskRepository } from "./notificationTaskRepository.js";
import { pushDispatchService } from "./pushDispatchService.js";
import { userQueries } from "../users/index.js";
import { recordScan } from "../../shared/libs/healthPort.js";
import type { NotificationType } from "./notification.types.js";

const TEN_HOURS_MS = 10 * 60 * 60 * 1000;

const reminderEligibility = (
  dueAt: Date,
  type: NotificationType,
  deadlineChangedAt: Date,
): Date => {
  const windowStart =
    type === "due_soon" ? new Date(dueAt.getTime() - TEN_HOURS_MS) : dueAt;
  return deadlineChangedAt.getTime() >= windowStart.getTime()
    ? deadlineChangedAt
    : windowStart;
};

const readAccountAccess = (
  user: object | null,
): { status?: unknown; restoredAt?: unknown } => {
  if (!user) return {};
  return {
    ...("status" in user ? { status: user.status } : {}),
    ...("restoredAt" in user ? { restoredAt: user.restoredAt } : {}),
  };
};

const readDeadlineChangedAt = (task: object): unknown =>
  "deadlineChangedAt" in task ? task.deadlineChangedAt : undefined;

const readRecipientAccess = async (
  recipientId: Types.ObjectId | string,
): Promise<{ allowed: boolean; restoredAt: Date | null }> => {
  try {
    const user = await userQueries.findById(recipientId);
    if (!user) return { allowed: false, restoredAt: null };
    const access = readAccountAccess(user);
    if (access.status !== "ACTIVE") {
      return { allowed: false, restoredAt: null };
    }
    if (access.restoredAt === null || access.restoredAt === undefined) {
      return { allowed: true, restoredAt: null };
    }
    if (
      !(access.restoredAt instanceof Date) ||
      !Number.isFinite(access.restoredAt.getTime())
    ) {
      return { allowed: false, restoredAt: null };
    }
    return { allowed: true, restoredAt: access.restoredAt };
  } catch {
    return { allowed: false, restoredAt: null };
  }
};

export const classifyDeadline = (
  status: string,
  dueAt: Date | null,
  now: Date,
): NotificationType | null => {
  if (!["pending", "in-progress"].includes(status) || !dueAt) return null;
  const remaining = dueAt.getTime() - now.getTime();
  if (!Number.isFinite(remaining)) return null;
  return remaining <= 0
    ? "overdue"
    : remaining <= 36_000_000
      ? "due_soon"
      : null;
};

export async function generateNotifications(now = new Date()) {
  let afterId: string | undefined;
  let scanned = 0;
  let inserted = 0;
  for (;;) {
    const ids = await notificationTaskRepository.findCandidateIds(now, afterId);
    if (!ids.length) break;
    for (const id of ids) {
      scanned++;
      const task = await notificationTaskRepository.findCurrentCandidate(id);
      if (!task) continue;
      const type = classifyDeadline(task.status, task.dueAt, now);
      if (!type || !task.dueAt) continue;
      const deadlineChangedAt = readDeadlineChangedAt(task);
      if (
        !(deadlineChangedAt instanceof Date) ||
        !Number.isFinite(deadlineChangedAt.getTime())
      ) {
        continue;
      }
      const eligibilityAt = reminderEligibility(
        task.dueAt,
        type,
        deadlineChangedAt,
      ).getTime();
      for (const recipientId of task.recipientIds) {
        const access = await readRecipientAccess(recipientId);
        if (!access.allowed) continue;
        if (access.restoredAt && eligibilityAt < access.restoredAt.getTime()) {
          continue;
        }
        if (
          await notificationRepository.insertOnce({
            recipientId,
            taskId: task.taskId,
            type,
            dueAt: task.dueAt,
            taskTitle: task.title,
          })
        ) {
          inserted++;
          try {
            await pushDispatchService.notifyDeadline({
              recipientId: String(recipientId),
              taskId: String(task.taskId),
              type,
              taskTitle: task.title,
            });
          } catch {
            // Best-effort push delivery must never fail deadline generation.
          }
        }
      }
    }
    afterId = ids.at(-1);
  }
  recordScan(true, scanned, inserted);
  return { scanned, inserted };
}

export const notificationGenerationService = {
  generateNotifications,
  classifyDeadline,
};
