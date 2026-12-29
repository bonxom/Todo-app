import { statService } from "../src/modules/stats/index.js";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { taskWriteService } from "../src/modules/mcp/index.js";
import type { McpContext } from "../src/modules/mcp/index.js";
import { McpWriteReceipt } from "../src/modules/tasks/taskCommand.repository.js";
import Stat from "../src/modules/stats/stat.model.js";
import Task from "../src/modules/tasks/task.model.js";
import type { IUserDocument } from "../src/modules/users/index.js";
import "../src/modules/users/index.js";

const Category = mongoose.model("Category");
import {
  taskCommandService,
  type UiCommandOrigin,
} from "../src/modules/tasks/index.js";

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const dbName = `orbit_task_command_test_${process.pid}_${Date.now()}`;
const oid = () => new mongoose.Types.ObjectId();
const makeUser = () =>
  ({
    _id: oid(),
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  }) as IUserDocument;
const userA = makeUser();
const userB = makeUser();
const context = (user = userA): McpContext => ({
  user,
  scopes: ["tasks:write"],
  requestId: randomUUID(),
});
const ca = oid();
const cb = oid();

describe.skipIf(!uri)(
  "Shared taskCommandService MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri)) {
        throw new Error("Use a disposable loopback MongoDB URI ending in /");
      }
      await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
      await mongoose.connection.collection("users").insertMany(
        [userA, userB].map((u, i) => ({
          _id: u._id,
          role: u.role,
          status: u.status,
          sessionVersion: u.sessionVersion,
          name: `cmd-test-${i}`,
          email: `cmd-test-${i}@example.test`,
        })),
      );
      await Category.create([
        { _id: ca, userId: userA._id, name: "Uncategorized" },
        { _id: cb, userId: userB._id, name: "Uncategorized" },
      ]);
      await Task.init();
      await Stat.init();
      await McpWriteReceipt.init();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    afterAll(async () => {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });

    it("shares the same saved result between application and MCP adapters", async () => {
      const ctx = context();
      const input = { title: "shared command", idempotencyKey: randomUUID() };
      const direct = await taskCommandService.create(input, {
        user: ctx.user,
        requestId: ctx.requestId,
      });
      const replay = await taskWriteService.create(input, ctx);
      expect(replay).toEqual(direct);
      expect(await Task.countDocuments({ title: "shared command" })).toBe(1);
    });

    it("enforces origin matching on A2UI receipt replay and rolls back receipt failure", async () => {
      const created = await taskCommandService.create(
        { title: "origin test", idempotencyKey: randomUUID() },
        { user: userA, requestId: randomUUID() },
      );
      await taskCommandService.update(
        {
          taskId: created.task.id,
          changes: { status: "in-progress" },
          idempotencyKey: randomUUID(),
        },
        { user: userA, requestId: randomUUID() },
      );

      const origin: UiCommandOrigin = {
        channel: "a2ui",
        conversationId: randomUUID(),
        turnId: randomUUID(),
        surfaceId: randomUUID(),
        actionId: randomUUID(),
      };
      const key = `ui_${randomUUID()}`;
      const finishInput = {
        taskId: created.task.id,
        changes: { status: "completed" as const },
        idempotencyKey: key,
      };

      const done = await taskCommandService.update(finishInput, {
        user: userA,
        requestId: randomUUID(),
        origin,
      });
      expect(done.task.status).toBe("completed");

      const replay = await taskCommandService.update(finishInput, {
        user: userA,
        requestId: randomUUID(),
        origin,
      });
      expect(replay).toEqual(done);

      await expect(
        taskCommandService.update(finishInput, {
          user: userA,
          requestId: randomUUID(),
          origin: { ...origin, surfaceId: randomUUID() },
        }),
      ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });

      // Roll back on receipt creation failure
      const rollbackTask = await taskCommandService.create(
        { title: "rollback command", idempotencyKey: randomUUID() },
        { user: userA, requestId: randomUUID() },
      );
      await taskCommandService.update(
        {
          taskId: rollbackTask.task.id,
          changes: { status: "in-progress" },
          idempotencyKey: randomUUID(),
        },
        { user: userA, requestId: randomUUID() },
      );

      const statsBefore = await statService.getStats(userA);
      vi.spyOn(McpWriteReceipt, "create").mockRejectedValueOnce(
        new Error("receipt write failed"),
      );

      await expect(
        taskCommandService.update(
          {
            taskId: rollbackTask.task.id,
            changes: { status: "completed" },
            idempotencyKey: `ui_${randomUUID()}`,
          },
          { user: userA, requestId: randomUUID(), origin },
        ),
      ).rejects.toThrow("receipt write failed");

      expect((await Task.findById(rollbackTask.task.id))?.status).toBe(
        "in-progress",
      );
      expect(await statService.getStats(userA)).toEqual(statsBefore);
    });

    it("enforces expectedUpdatedAt preconditions, replays original receipt after timestamp advances, and rejects stale updates", async () => {
      const created = await taskCommandService.create(
        { title: "Versioned task", idempotencyKey: randomUUID() },
        { user: userA, requestId: randomUUID() },
      );
      const ownedTaskId = created.task.id;
      const originalUpdatedAt = created.task.updatedAt;

      const args = {
        taskId: ownedTaskId,
        changes: { title: "Revised title", priority: "High" as const },
        expectedUpdatedAt: originalUpdatedAt,
        idempotencyKey: randomUUID(),
      };
      const saved = await taskCommandService.update(args, {
        user: userA,
        requestId: randomUUID(),
      });
      expect(saved.task.title).toBe("Revised title");

      // Replaying the original command succeeds even after updatedAt changed
      expect(
        await taskCommandService.update(args, {
          user: userA,
          requestId: randomUUID(),
        }),
      ).toEqual(saved);

      // A new command with the stale originalUpdatedAt rejects with TASK_VERSION_CONFLICT and creates no receipt
      const conflictKey = randomUUID();
      await expect(
        taskCommandService.update(
          { ...args, idempotencyKey: conflictKey },
          { user: userA, requestId: randomUUID() },
        ),
      ).rejects.toMatchObject({ code: "TASK_VERSION_CONFLICT" });
      expect(
        await McpWriteReceipt.findOne({ requestId: conflictKey }).lean(),
      ).toBeNull();
    });
  },
);
