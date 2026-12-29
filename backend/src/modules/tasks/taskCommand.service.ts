import { createHash } from "node:crypto";
import type { ZodType } from "zod";
import { AppError } from "../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import { TASK_ERROR } from "./task.errors.js";
import { taskCommandRepository } from "./taskCommand.repository.js";
import type { ITaskDocument } from "./task.types.js";
import type {
  TaskCommandContext,
  TaskCommandOperation,
  TaskCommandOutput,
  UiCommandOrigin,
} from "./taskCommand.types.js";
import { getStartOfToday } from "../../shared/utils/dateTime.js";
import { toTaskDto } from "./taskDto.utils.js";
import {
  createTaskInputSchema,
  deleteTaskInputSchema,
  updateTaskInputSchema,
} from "./taskCommand.validation.js";
import { taskService } from "./task.service.js";
import { assertCurrentSession } from "../users/index.js";
import { AUTH_ERROR } from "../auth/index.js";

export class TaskCommandError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const WriteError = TaskCommandError;
export type WriteOperation = TaskCommandOperation;

const canonical = (value: unknown): string => {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
};

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const checkDates = (start: unknown, due: unknown) => {
  if (
    start &&
    due &&
    new Date(start as string).getTime() > new Date(due as string).getTime()
  ) {
    throw new AppError(COMMON_ERROR.INVALID_PAYLOAD);
  }
};

const sameOrigin = (
  a?: UiCommandOrigin | null,
  b?: UiCommandOrigin | null,
): boolean => {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    a.channel === b.channel &&
    a.conversationId === b.conversationId &&
    a.turnId === b.turnId &&
    a.surfaceId === b.surfaceId &&
    a.actionId === b.actionId
  );
};

export const assertActiveCommandActor = (
  user: TaskCommandContext["user"],
): void => {
  const candidate = user as { role?: unknown; status?: unknown };
  if (candidate.role !== "USER" && candidate.role !== "ADMIN") {
    throw new TaskCommandError(
      "FORBIDDEN",
      "Task commands are available to USER and ADMIN accounts only.",
    );
  }
  if (candidate.status !== "ACTIVE") {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
};

async function executeWrite<T extends { idempotencyKey: string }>(
  operation: TaskCommandOperation,
  raw: unknown,
  schema: ZodType<T>,
  context: TaskCommandContext,
  mutate: (input: T) => Promise<ITaskDocument | null>,
): Promise<TaskCommandOutput> {
  assertActiveCommandActor(context.user);
  const input = schema.parse(raw);
  const userId = String(context.user._id);
  const receiptId = hash(`${userId}:${input.idempotencyKey}`);
  const fingerprint = hash(canonical({ operation, input }));

  return taskCommandRepository.transaction(userId, async () => {
    const previous = await taskCommandRepository.findReceipt(receiptId);
    if (previous) {
      if (
        previous.fingerprint !== fingerprint ||
        !sameOrigin(context.origin, previous.origin)
      ) {
        throw new TaskCommandError(
          "IDEMPOTENCY_CONFLICT",
          "This key was already used for different arguments. Use the original arguments for a retry.",
        );
      }
      // A committed deletion receipt is the owned result: the task no longer exists.
      if (operation !== "delete") {
        await taskService.getById(previous.taskId, context.user);
      }
      return previous.output;
    }

    await context.beforeWrite?.();
    await assertCurrentSession(userId, context.user.sessionVersion);
    const task = await mutate(input);
    if (!task) throw new AppError(TASK_ERROR.NOT_FOUND);

    const output: TaskCommandOutput = {
      task: toTaskDto(task),
      ...(operation === "delete" ? { deleted: true as const } : {}),
    };

    await taskCommandRepository.saveReceipt({
      _id: receiptId,
      userId,
      operation,
      fingerprint,
      requestId: context.requestId,
      taskId: String(task._id),
      output,
      ...(context.origin ? { origin: context.origin } : {}),
    });

    return output;
  });
}

export const taskCommandService = {
  delete(
    raw: unknown,
    context: TaskCommandContext,
  ): Promise<TaskCommandOutput> {
    return executeWrite(
      "delete",
      raw,
      deleteTaskInputSchema,
      context,
      async ({ taskId }) => {
        const task = await taskService.getById(taskId, context.user);
        await taskService.delete(taskId, context.user);
        return task;
      },
    );
  },

  create(
    raw: unknown,
    context: TaskCommandContext,
  ): Promise<TaskCommandOutput> {
    return executeWrite(
      "create",
      raw,
      createTaskInputSchema,
      context,
      async (input) => {
        const { idempotencyKey: _key, ...data } = input;
        checkDates(
          data.startDate === undefined ? getStartOfToday() : data.startDate,
          data.dueDate,
        );
        return taskService.create(data, context.user._id, "pending");
      },
    );
  },

  update(
    raw: unknown,
    context: TaskCommandContext,
  ): Promise<TaskCommandOutput> {
    return executeWrite(
      "update",
      raw,
      updateTaskInputSchema,
      context,
      async ({ taskId, expectedUpdatedAt, changes }) => {
        let task = await taskService.getById(taskId, context.user);
        if (expectedUpdatedAt !== undefined) {
          const actualMs = task.updatedAt
            ? new Date(task.updatedAt).getTime()
            : NaN;
          const expectedMs = new Date(expectedUpdatedAt).getTime();
          if (!Number.isFinite(actualMs) || actualMs !== expectedMs) {
            throw new AppError(TASK_ERROR.VERSION_CONFLICT);
          }
        }
        const { status, ...fields } = changes;
        if (Object.keys(fields).length > 0) {
          checkDates(
            fields.startDate === undefined ? task.startDate : fields.startDate,
            fields.dueDate === undefined ? task.dueDate : fields.dueDate,
          );
          const updated = await taskService.update(
            taskId,
            fields,
            context.user,
          );
          if (!updated) throw new AppError(TASK_ERROR.NOT_FOUND);
          task = updated;
        }
        // Use lifecycle services so guards and timestamps remain correct.
        // Both metadata and status changes are covered by executeWrite's transaction.
        if (!status || task.status === status) return task;
        switch (status) {
          case "in-progress":
            return taskService.start(taskId, context.user);
          case "completed":
            return taskService.finish(taskId, context.user);
          case "given-up":
            return taskService.giveUp(taskId, context.user);
        }
      },
    );
  },
};
