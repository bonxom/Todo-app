import { statService } from "../../../../services/statService.js";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import {
  beforeAll,
  afterAll,
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { taskCommandService } from "../taskCommand.service.js";
import { workspaceCommandService } from "../workspaceCommand.service.js";
import { workspaceBatchSchema } from "../workspace.validation.js";
import {
  McpWriteReceipt,
  taskCommandRepository,
} from "../taskCommand.repository.js";
import Task from "../task.model.js";
import Stat from "../../../../models/Stat.js";
import type { IUserDocument } from "../../users/index.js";
import { configureProjectTaskReadPort } from "../../projects/index.js";
import { projectTaskReadAdapter } from "../task.queries.js";

const User = mongoose.model("User");
const Category = mongoose.model("Category");
const Project = mongoose.model("Project");

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const user = {
  _id: new mongoose.Types.ObjectId(),
  role: "USER",
} as IUserDocument;
const context = () => ({ user, requestId: randomUUID() });
const batch = (commands: unknown[]) =>
  workspaceBatchSchema.parse({ idempotencyKey: randomUUID(), commands });
describe.skipIf(!uri)("workspace command replica-set execution", () => {
  beforeAll(async () => {
    configureProjectTaskReadPort(projectTaskReadAdapter);
    if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri))
      throw new Error("Use disposable loopback URI");
    await mongoose.connect(uri, {
      dbName: `orbit_workspace_${process.pid}_${Date.now()}`,
    });
    await User.collection.insertOne({
      _id: user._id,
      role: "USER",
      email: "workspace@example.test",
    });
    await Category.create({ userId: user._id, name: "Uncategorized" });
    await Promise.all([
      Task.init(),
      Stat.init(),
      Project.init(),
      McpWriteReceipt.init(),
    ]);
  });
  afterEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  it("commits a project and five referenced tasks exactly once", async () => {
    const input = batch([
      { key: "project", action: "project.create", data: { name: "Workflow" } },
      ...Array.from({ length: 5 }, (_, i) => ({
        key: `task${i}`,
        action: "task.create",
        data: { title: `Workflow ${i}`, projectId: "$project" },
      })),
    ]);
    const result = await workspaceCommandService.execute(input, context());
    expect(result, JSON.stringify(result)).toMatchObject({
      outcome: "succeeded",
    });
    expect(result.results).toHaveLength(6);
    expect(await workspaceCommandService.execute(input, context())).toEqual(
      result,
    );
    expect(
      await Task.countDocuments({
        projectId: String(result.results[0].resource?.id),
      }),
    ).toBe(5);
    expect(await Project.countDocuments({ name: "Workflow" })).toBe(1);
    expect((await statService.getStats(user))?.totalTasks).toBe(5);
  });

  it("stops on failure, replays committed steps, resumes, and binds the original batch", async () => {
    const input = batch([
      { key: "project", action: "project.create", data: { name: "Resumable" } },
      {
        key: "task",
        action: "task.create",
        data: { title: "Resumed task", projectId: "$project" },
      },
      { key: "last", action: "category.create", data: { name: "Last step" } },
    ]);
    let calls = 0;
    const first = await workspaceCommandService.execute(input, {
      ...context(),
      beforeWrite: async () => {
        if (++calls === 2) throw new Error("temporary guard failure");
      },
    });
    expect(first.outcome).toBe("partial");
    expect(first.results).toHaveLength(1);
    expect(first.failed?.key).toBe("task");
    expect(await Category.countDocuments({ name: "Last step" })).toBe(0);
    const retry = await workspaceCommandService.execute(input, context());
    expect(retry.outcome).toBe("succeeded");
    expect(await Project.countDocuments({ name: "Resumable" })).toBe(1);
    expect(await Task.countDocuments({ title: "Resumed task" })).toBe(1);
    await expect(
      workspaceCommandService.execute(
        { ...input, commands: input.commands.slice(0, 1) },
        context(),
      ),
    ).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("replays a workflow that creates then deletes a task without weakening task ownership replay", async () => {
    const input = batch([
      { key: "task", action: "task.create", data: { title: "Ephemeral" } },
      { key: "remove", action: "task.delete", id: "$task" },
    ]);
    const result = await workspaceCommandService.execute(input, context());
    expect(result.outcome).toBe("succeeded");
    expect(await workspaceCommandService.execute(input, context())).toEqual(
      result,
    );
    expect(await Task.countDocuments({ title: "Ephemeral" })).toBe(0);
  });

  it("serializes concurrent identical workflows without duplicate resources or receipts", async () => {
    const input = batch([
      {
        key: "project",
        action: "project.create",
        data: { name: "Concurrent workspace" },
      },
      {
        key: "category",
        action: "category.create",
        data: { name: "Concurrent workspace" },
      },
    ]);
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        workspaceCommandService.execute(input, context()),
      ),
    );
    expect(results.every((result) => result.outcome === "succeeded")).toBe(
      true,
    );
    expect(
      results.every(
        (result) => JSON.stringify(result) === JSON.stringify(results[0]),
      ),
    ).toBe(true);
    expect(await Project.countDocuments({ name: "Concurrent workspace" })).toBe(
      1,
    );
    expect(
      await Category.countDocuments({ name: "Concurrent workspace" }),
    ).toBe(1);
    expect(
      await McpWriteReceipt.countDocuments({
        resourceId: String(results[0].results[0].resource?.id),
      }),
    ).toBe(1);
  });

  it("rolls back entity, user membership and stats when its receipt cannot persist", async () => {
    const beforeUser = await User.findById(user._id).lean();
    const beforeStats = await statService.getStats(user);
    const save = taskCommandRepository.saveResourceReceipt;
    vi.spyOn(taskCommandRepository, "saveResourceReceipt").mockImplementation(
      async (receipt) => {
        if (receipt.operation === "category.create")
          throw new Error("receipt unavailable");
        return save(receipt);
      },
    );
    const input = batch([
      {
        key: "category",
        action: "category.create",
        data: { name: "Rollback category" },
      },
    ]);
    expect(
      (await workspaceCommandService.execute(input, context())).outcome,
    ).toBe("partial");
    expect(await Category.countDocuments({ name: "Rollback category" })).toBe(
      0,
    );
    expect(await User.findById(user._id).lean()).toEqual(beforeUser);
    expect(await statService.getStats(user)).toEqual(beforeStats);
    vi.restoreAllMocks();
    expect(
      (await workspaceCommandService.execute(input, context())).outcome,
    ).toBe("succeeded");
  });

  it("does not replay entity or task receipts after current ownership is lost", async () => {
    const input = batch([
      {
        key: "project",
        action: "project.create",
        data: { name: "Ownership replay" },
      },
    ]);
    const created = await workspaceCommandService.execute(input, context());
    await Project.updateOne(
      { _id: String(created.results[0].resource?.id) },
      { $set: { userId: new mongoose.Types.ObjectId() } },
    );
    expect(
      (await workspaceCommandService.execute(input, context())).failed?.code,
    ).toBe("PROJECT_0003");
    const taskInput = batch([
      {
        key: "task",
        action: "task.create",
        data: { title: "Ownership replay" },
      },
    ]);
    const task = await workspaceCommandService.execute(taskInput, context());
    const otherCategory = await Category.create({
      name: "Foreign",
      userId: new mongoose.Types.ObjectId(),
    });
    await Task.updateOne(
      { _id: String(task.results[0].resource?.id) },
      { $set: { categoryId: otherCategory._id } },
    );
    expect(
      (await workspaceCommandService.execute(taskInput, context())).failed
        ?.code,
    ).toBe("TASK_0002");
  });

  it("protects defaults and preserves deletion hooks for category and project", async () => {
    const input = batch([
      {
        key: "category",
        action: "category.create",
        data: { name: "Temporary" },
      },
      { key: "project", action: "project.create", data: { name: "Temporary" } },
      {
        key: "task",
        action: "task.create",
        data: {
          title: "Reassigned",
          categoryId: "$category",
          projectId: "$project",
        },
      },
      { key: "removeCategory", action: "category.delete", id: "$category" },
      { key: "removeProject", action: "project.delete", id: "$project" },
    ]);
    const result = await workspaceCommandService.execute(input, context());
    expect(result, JSON.stringify(result)).toMatchObject({
      outcome: "succeeded",
    });
    const task = await Task.findById(result.results[2].resource?.id);
    const uncategorized = await Category.findOne({
      userId: user._id,
      name: "Uncategorized",
    });
    expect(String(task?.categoryId)).toBe(String(uncategorized?._id));
    expect(task?.projectId).toBeNull();
    expect(await workspaceCommandService.execute(input, context())).toEqual(
      result,
    );
    const protectedResult = await workspaceCommandService.execute(
      batch([
        {
          key: "protected",
          action: "category.delete",
          id: String(uncategorized?._id),
        },
      ]),
      context(),
    );
    expect(protectedResult.outcome).toBe("partial");
    expect(await Category.findById(uncategorized?._id)).not.toBeNull();
  });
  it("chains create, start and complete references with replayed versions and no repeated effects", async () => {
    const input = batch([
      {
        key: "task",
        action: "task.create",
        data: { title: "Chained reference" },
      },
      {
        key: "start",
        action: "task.update",
        id: "$task",
        changes: { status: "in-progress" },
      },
      {
        key: "complete",
        action: "task.update",
        id: "$task",
        changes: { status: "completed" },
      },
    ]);
    const result = await workspaceCommandService.execute(input, context());
    expect(result.outcome).toBe("succeeded");
    expect(result.results.map((step) => step.resource?.status)).toEqual([
      "pending",
      "in-progress",
      "completed",
    ]);
    const stats = await statService.getStats(user);
    expect(await workspaceCommandService.execute(input, context())).toEqual(
      result,
    );
    expect(await Task.countDocuments({ title: "Chained reference" })).toBe(1);
    expect(await statService.getStats(user)).toEqual(stats);
  });

  it("chains literal task IDs after a caller-versioned content and start update", async () => {
    const created = await taskCommandService.create(
      { idempotencyKey: randomUUID(), title: "Chained literal" },
      context(),
    );
    const input = batch([
      {
        key: "start",
        action: "task.update",
        id: created.task.id,
        expectedUpdatedAt: created.task.updatedAt,
        changes: { title: "Edited and started", status: "in-progress" },
      },
      {
        key: "complete",
        action: "task.update",
        id: created.task.id,
        changes: { status: "completed" },
      },
    ]);
    const result = await workspaceCommandService.execute(input, context());
    expect(result.outcome).toBe("succeeded");
    expect(result.results[1].resource).toMatchObject({
      title: "Edited and started",
      status: "completed",
    });
    const stats = await statService.getStats(user);
    expect(await workspaceCommandService.execute(input, context())).toEqual(
      result,
    );
    expect(await statService.getStats(user)).toEqual(stats);
  });

  it.each(["reference", "literal"])(
    "rejects an intervening external edit after an earlier committed %s task result",
    async (target) => {
      const created = await taskCommandService.create(
        { idempotencyKey: randomUUID(), title: `Concurrent edit ${target}` },
        context(),
      );
      const input = batch([
        {
          key: "start",
          action: "task.update",
          id: created.task.id,
          expectedUpdatedAt: created.task.updatedAt,
          changes: { status: "in-progress" },
        },
        {
          key: "complete",
          action: "task.update",
          id: target === "reference" ? "$start" : created.task.id,
          changes: { status: "completed" },
        },
      ]);
      let calls = 0;
      const result = await workspaceCommandService.execute(input, {
        ...context(),
        beforeWrite: async () => {
          if (++calls === 2) {
            // A genuine independent write between business steps. Use the native
            // collection to avoid joining the command's Mongoose transaction.
            await Task.collection.updateOne(
              { _id: new mongoose.Types.ObjectId(created.task.id) },
              {
                $set: {
                  priority: "High",
                  updatedAt: new Date(Date.now() + 1000),
                },
              },
            );
          }
        },
      });
      expect(result).toMatchObject({
        outcome: "partial",
        results: [{ key: "start" }],
        failed: { key: "complete", code: "TASK_VERSION_CONFLICT" },
      });
      expect(await Task.findById(created.task.id)).toMatchObject({
        status: "in-progress",
        priority: "High",
      });
    },
  );

  it("preserves a caller's explicit task version rather than replacing it with an earlier result", async () => {
    const created = await taskCommandService.create(
      { idempotencyKey: randomUUID(), title: "Explicit version" },
      context(),
    );
    const input = batch([
      {
        key: "start",
        action: "task.update",
        id: created.task.id,
        changes: { status: "in-progress" },
      },
      {
        key: "complete",
        action: "task.update",
        id: "$start",
        expectedUpdatedAt: "2000-01-01T00:00:00.000Z",
        changes: { status: "completed" },
      },
    ]);
    const result = await workspaceCommandService.execute(input, context());
    expect(result).toMatchObject({
      outcome: "partial",
      failed: { key: "complete", code: "TASK_VERSION_CONFLICT" },
    });
  });
});
