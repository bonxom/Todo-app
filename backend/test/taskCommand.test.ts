import { randomUUID } from "node:crypto";
import { Types } from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../src/shared/errors/AppError.js";
import {
  TASK_ERROR,
  taskCommandService,
  taskService,
  type ITaskDocument,
  type TaskCommandContext,
  type UiCommandOrigin,
} from "../src/modules/tasks/index.js";
import { taskCommandRepository } from "../src/modules/tasks/taskCommand.repository.js";
import * as usersModule from "../src/modules/users/index.js";
import type { IUserDocument } from "../src/modules/users/index.js";
import { statService } from "../src/modules/stats/index.js";

vi.mock("../src/modules/users/index.js", async (importOriginal) => {
  const actual = await importOriginal<typeof usersModule>();
  return { ...actual, assertCurrentSession: vi.fn(async () => {}) };
});

describe("taskCommandService", () => {
  const userId = new Types.ObjectId();
  const categoryId = new Types.ObjectId();
  const taskId = new Types.ObjectId();

  const makeUser = (role: "USER" | "ADMIN" = "USER"): IUserDocument =>
    ({
      _id: userId,
      role,
      status: "ACTIVE",
      sessionVersion: 0,
      accessRevision: 0,
      restoredAt: null,
    }) as IUserDocument;

  const makeTask = (
    status:
      "pending" | "in-progress" | "completed" | "given-up" = "in-progress",
  ): ITaskDocument =>
    ({
      _id: taskId,
      title: "Shared command task",
      description: null,
      status,
      priority: "Medium",
      categoryId,
      projectId: null,
      startDate: null,
      dueDate: null,
      completedAt:
        status === "completed" ? new Date("2026-11-20T10:00:00Z") : null,
      createdAt: new Date("2026-11-20T09:00:00Z"),
      updatedAt: new Date("2026-11-20T09:30:00Z"),
    }) as unknown as ITaskDocument;

  const makeContext = (
    overrides: Partial<TaskCommandContext> = {},
  ): TaskCommandContext => ({
    user: makeUser(),
    requestId: randomUUID(),
    ...overrides,
  });

  beforeEach(() => {
    vi.mocked(usersModule.assertCurrentSession).mockImplementation(
      async () => {},
    );
    vi.spyOn(taskCommandRepository, "transaction").mockImplementation(
      async (_userId, run) => run({} as never),
    );
    vi.spyOn(taskCommandRepository, "findReceipt").mockResolvedValue(null);
    vi.spyOn(taskCommandRepository, "saveReceipt").mockResolvedValue(
      {} as never,
    );
    vi.spyOn(statService, "getStats").mockResolvedValue({} as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("wraps mutation and receipt save inside transaction", async () => {
    const order: string[] = [];
    vi.mocked(taskCommandRepository.transaction).mockImplementation(
      async (_uid, run) => {
        order.push("tx:start");
        const result = await run({} as never);
        order.push("tx:end");
        return result;
      },
    );
    vi.mocked(taskCommandRepository.findReceipt).mockImplementation(
      async () => {
        order.push("findReceipt");
        return null;
      },
    );
    vi.spyOn(taskService, "getById").mockImplementation(async () => {
      order.push("getById");
      return makeTask("in-progress");
    });
    vi.spyOn(taskService, "finish").mockImplementation(async () => {
      order.push("finish");
      return makeTask("completed");
    });

    vi.mocked(taskCommandRepository.saveReceipt).mockImplementation(
      async () => {
        order.push("saveReceipt");
        return {} as never;
      },
    );

    vi.mocked(usersModule.assertCurrentSession).mockImplementation(async () => {
      order.push("assertCurrentSession");
    });
    const ctx = makeContext({
      beforeWrite: async () => {
        order.push("beforeWrite");
      },
    });
    const output = await taskCommandService.update(
      {
        taskId: String(taskId),
        changes: { status: "completed" },
        idempotencyKey: `ui_${randomUUID()}`,
      },
      ctx,
    );

    expect(output.task.status).toBe("completed");
    expect(statService.getStats).not.toHaveBeenCalled();
    expect(order).toEqual([
      "tx:start",
      "findReceipt",
      "beforeWrite",
      "assertCurrentSession",
      "getById",
      "finish",
      "saveReceipt",
      "tx:end",
    ]);
  });

  it("prevents all mutation if beforeWrite rejects", async () => {
    const createSpy = vi.spyOn(taskService, "create");
    const updateSpy = vi.spyOn(taskService, "update");
    const finishSpy = vi.spyOn(taskService, "finish");

    await expect(
      taskCommandService.create(
        { title: "Blocked", idempotencyKey: randomUUID() },
        makeContext({
          beforeWrite: async () => {
            throw new Error("turn expired");
          },
        }),
      ),
    ).rejects.toThrow("turn expired");

    expect(createSpy).not.toHaveBeenCalled();
    expect(updateSpy).not.toHaveBeenCalled();
    expect(finishSpy).not.toHaveBeenCalled();
    expect(statService.getStats).not.toHaveBeenCalled();
    expect(taskCommandRepository.saveReceipt).not.toHaveBeenCalled();
    expect(usersModule.assertCurrentSession).not.toHaveBeenCalled();
  });

  it("rejects invalid roles and suspended accounts before touching a transaction", async () => {
    await expect(
      taskCommandService.create(
        { title: "Blocked", idempotencyKey: randomUUID() },
        makeContext({
          user: Object.assign(makeUser(), { role: "GUEST" }),
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      taskCommandService.create(
        { title: "Blocked", idempotencyKey: randomUUID() },
        makeContext({
          user: Object.assign(makeUser(), { status: "SUSPENDED" }),
        }),
      ),
    ).rejects.toMatchObject({ code: "AUTH_SESSION_REVOKED" });
    expect(taskCommandRepository.transaction).not.toHaveBeenCalled();
    expect(taskCommandRepository.saveReceipt).not.toHaveBeenCalled();
  });

  it("checks the captured session version before a mutation and aborts on revocation", async () => {
    const createSpy = vi.spyOn(taskService, "create");
    vi.mocked(usersModule.assertCurrentSession).mockRejectedValueOnce(
      new Error("session revoked"),
    );
    const admin = makeUser("ADMIN");

    await expect(
      taskCommandService.create(
        { title: "Revoked", idempotencyKey: randomUUID() },
        makeContext({ user: admin }),
      ),
    ).rejects.toThrow("session revoked");

    expect(usersModule.assertCurrentSession).toHaveBeenCalledWith(
      String(userId),
      0,
    );
    expect(createSpy).not.toHaveBeenCalled();
    expect(taskCommandRepository.saveReceipt).not.toHaveBeenCalled();
  });

  it("treats completing an already completed task as a safe no-op", async () => {
    const completedTask = makeTask("completed");
    vi.spyOn(taskService, "getById").mockResolvedValue(completedTask);
    const finishSpy = vi.spyOn(taskService, "finish");

    const output = await taskCommandService.update(
      {
        taskId: String(taskId),
        changes: { status: "completed" },
        idempotencyKey: `ui_${randomUUID()}`,
      },
      makeContext(),
    );

    expect(finishSpy).not.toHaveBeenCalled();
    expect(output.task.status).toBe("completed");
    expect(taskCommandRepository.saveReceipt).toHaveBeenCalledOnce();
  });

  it.each(["pending", "given-up"] as const)(
    "rejects completing a %s task via taskService.finish",
    async (status) => {
      vi.spyOn(taskService, "getById").mockResolvedValue(makeTask(status));
      vi.spyOn(taskService, "finish").mockRejectedValue(
        new AppError(TASK_ERROR.CANNOT_FINISH),
      );

      await expect(
        taskCommandService.update(
          {
            taskId: String(taskId),
            changes: { status: "completed" },
            idempotencyKey: `ui_${randomUUID()}`,
          },
          makeContext(),
        ),
      ).rejects.toMatchObject({
        code: TASK_ERROR.CANNOT_FINISH.code,
        statusCode: 422,
      });

      expect(taskCommandRepository.saveReceipt).not.toHaveBeenCalled();
    },
  );

  it("enforces matching origin on receipt replay and rejects missing or mismatched origin", async () => {
    const origin: UiCommandOrigin = {
      channel: "a2ui",
      conversationId: randomUUID(),
      turnId: randomUUID(),
      surfaceId: randomUUID(),
      actionId: randomUUID(),
    };
    const input = {
      taskId: String(taskId),
      changes: { status: "completed" as const },
      idempotencyKey: `ui_${randomUUID()}`,
    };

    vi.spyOn(taskService, "getById").mockResolvedValue(makeTask("in-progress"));
    vi.spyOn(taskService, "finish").mockResolvedValue(makeTask("completed"));

    const first = await taskCommandService.update(
      input,
      makeContext({ origin }),
    );
    const saved = vi.mocked(taskCommandRepository.saveReceipt).mock
      .calls[0]![0];
    expect(saved.origin).toEqual(origin);

    vi.mocked(taskCommandRepository.findReceipt).mockResolvedValue(
      saved as never,
    );
    vi.spyOn(taskService, "getById").mockResolvedValue(makeTask("completed"));

    const replay = await taskCommandService.update(
      input,
      makeContext({ origin: { ...origin } }),
    );
    expect(replay).toEqual(first);
    expect(taskService.finish).toHaveBeenCalledTimes(1);

    await expect(
      taskCommandService.update(
        input,
        makeContext({ origin: { ...origin, surfaceId: randomUUID() } }),
      ),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });

    await expect(
      taskCommandService.update(input, makeContext({ origin: undefined })),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("rejects stale expectedUpdatedAt before mutation and preserves historical fingerprints when omitted", async () => {
    const task = makeTask("in-progress");
    vi.spyOn(taskService, "getById").mockResolvedValue(task);
    const updateSpy = vi.spyOn(taskService, "update");

    // Stale expectedUpdatedAt rejects with TASK_VERSION_CONFLICT before any mutation
    await expect(
      taskCommandService.update(
        {
          taskId: String(taskId),
          changes: { title: "Stale edit" },
          expectedUpdatedAt: "2026-11-20T09:00:00.000Z",
          idempotencyKey: randomUUID(),
        },
        makeContext(),
      ),
    ).rejects.toMatchObject({ code: "TASK_VERSION_CONFLICT", statusCode: 409 });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(taskCommandRepository.saveReceipt).not.toHaveBeenCalled();

    // Omitting expectedUpdatedAt vs undefined produces identical fingerprint
    vi.spyOn(taskService, "update").mockResolvedValue(task);
    const key = randomUUID();
    await taskCommandService.update(
      {
        taskId: String(taskId),
        changes: { title: "No pre" },
        idempotencyKey: key,
      },
      makeContext(),
    );
    const fpWithout = vi.mocked(taskCommandRepository.saveReceipt).mock
      .calls[0]![0].fingerprint;
    vi.mocked(taskCommandRepository.saveReceipt).mockClear();
    await taskCommandService.update(
      {
        taskId: String(taskId),
        changes: { title: "No pre" },
        expectedUpdatedAt: undefined,
        idempotencyKey: key,
      },
      makeContext(),
    );
    const fpUndefined = vi.mocked(taskCommandRepository.saveReceipt).mock
      .calls[0]![0].fingerprint;
    expect(fpUndefined).toBe(fpWithout);
  });

  it("allows ADMIN accounts with the same beforeWrite check, ownership and receipts", async () => {
    vi.spyOn(taskService, "getById").mockResolvedValue(makeTask("in-progress"));
    const finishSpy = vi
      .spyOn(taskService, "finish")
      .mockResolvedValue(makeTask("completed"));
    const beforeWrite = vi.fn(async () => {});
    const admin = makeUser("ADMIN");

    const output = await taskCommandService.update(
      {
        taskId: String(taskId),
        changes: { status: "completed" },
        idempotencyKey: `ui_${randomUUID()}`,
      },
      makeContext({ user: admin, beforeWrite }),
    );

    expect(output.task.status).toBe("completed");
    expect(finishSpy).toHaveBeenCalledWith(String(taskId), admin);
    expect(beforeWrite).toHaveBeenCalledOnce();
    expect(usersModule.assertCurrentSession).toHaveBeenCalledWith(
      String(userId),
      0,
    );
    expect(taskCommandRepository.saveReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ userId: String(userId), operation: "update" }),
    );
  });

  it("allows ADMIN create and delete while preserving ownership checks", async () => {
    const admin = makeUser("ADMIN");
    const createSpy = vi
      .spyOn(taskService, "create")
      .mockResolvedValue(makeTask("pending"));
    const created = await taskCommandService.create(
      { title: "Admin personal task", idempotencyKey: randomUUID() },
      makeContext({ user: admin }),
    );
    expect(created.task.status).toBe("pending");
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Admin personal task" }),
      userId,
      "pending",
    );

    vi.spyOn(taskService, "getById").mockResolvedValue(makeTask("pending"));
    const deleteSpy = vi.spyOn(taskService, "delete").mockResolvedValue();
    const deleted = await taskCommandService.delete(
      { taskId: String(taskId), idempotencyKey: randomUUID() },
      makeContext({ user: admin }),
    );
    expect(deleted.deleted).toBe(true);
    expect(deleteSpy).toHaveBeenCalledWith(String(taskId), admin);
  });
});
