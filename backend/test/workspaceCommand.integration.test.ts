import { statService } from "../src/modules/stats/index.js";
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
import {
  projectTaskReadAdapter,
  taskCommandService,
  workspaceBatchSchema,
  workspaceCommandService,
} from "../src/modules/tasks/index.js";
import {
  McpWriteReceipt,
  taskCommandRepository,
} from "../src/modules/tasks/taskCommand.repository.js";
import Task from "../src/modules/tasks/task.model.js";
import Stat from "../src/modules/stats/stat.model.js";
import type { IUserDocument } from "../src/modules/users/index.js";
import { configureProjectTaskReadPort } from "../src/modules/projects/index.js";
import { AUTH_ERROR } from "../src/modules/auth/index.js";

const User = mongoose.model("User");
const Category = mongoose.model("Category");
const Project = mongoose.model("Project");

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const user = {
  _id: new mongoose.Types.ObjectId(),
  role: "USER",
  status: "ACTIVE",
  sessionVersion: 0,
  accessRevision: 0,
  restoredAt: null,
} as IUserDocument;
const admin = {
  _id: new mongoose.Types.ObjectId(),
  role: "ADMIN",
  status: "ACTIVE",
  sessionVersion: 0,
  accessRevision: 0,
  restoredAt: null,
} as IUserDocument;
const context = (actor = user) => ({ user: actor, requestId: randomUUID() });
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
    await User.collection.insertMany([
      {
        _id: user._id,
        role: "USER",
        status: "ACTIVE",
        sessionVersion: 0,
        accessRevision: 0,
        restoredAt: null,
        email: "workspace@example.test",
      },
      {
        _id: admin._id,
        role: "ADMIN",
        status: "ACTIVE",
        sessionVersion: 0,
        accessRevision: 0,
        restoredAt: null,
        email: "workspace-admin@example.test",
      },
    ]);
    await Category.create([
      { userId: user._id, name: "Uncategorized" },
      { userId: admin._id, name: "Uncategorized" },
    ]);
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
    ).toBe("PROJECT_0001");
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
    ).toBe("TASK_0001");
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

  it("rejects invalid roles, suspended accounts and stale sessions before writes", async () => {
    const blockedBatch = () =>
      batch([
        {
          key: "blocked",
          action: "project.create",
          data: { name: `Blocked ${randomUUID()}` },
        },
      ]);
    await expect(
      workspaceCommandService.execute(
        blockedBatch(),
        context(Object.assign(Object.create(user), { role: "GUEST" })),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      workspaceCommandService.execute(
        blockedBatch(),
        context(Object.assign(Object.create(user), { status: "SUSPENDED" })),
      ),
    ).rejects.toMatchObject({ code: AUTH_ERROR.SESSION_REVOKED.code });
    const stale = Object.assign(Object.create(user), { sessionVersion: 9 });
    await expect(
      workspaceCommandService.execute(
        batch([
          {
            key: "stale",
            action: "project.create",
            data: { name: `Stale ${randomUUID()}` },
          },
        ]),
        context(stale),
      ),
    ).rejects.toMatchObject({ code: AUTH_ERROR.SESSION_REVOKED.code });
    await expect(
      taskCommandService.create(
        { title: "Stale task", idempotencyKey: randomUUID() },
        context(stale),
      ),
    ).rejects.toMatchObject({ code: AUTH_ERROR.SESSION_REVOKED.code });
    expect(await Task.countDocuments({ title: "Stale task" })).toBe(0);
  });

  it("allows ADMIN workspace commands with ownership and idempotent replay", async () => {
    const input = batch([
      {
        key: "project",
        action: "project.create",
        data: { name: `Admin workflow ${randomUUID()}` },
      },
      {
        key: "task",
        action: "task.create",
        data: { title: "Admin workspace task", projectId: "$project" },
      },
    ]);
    const result = await workspaceCommandService.execute(input, context(admin));
    expect(result, JSON.stringify(result)).toMatchObject({
      outcome: "succeeded",
    });
    expect(
      await workspaceCommandService.execute(input, context(admin)),
    ).toEqual(result);
    const task = await Task.findById(String(result.results[1].resource?.id));
    expect(String(task?.projectId)).toBe(
      String(result.results[0].resource?.id),
    );
    expect(await Project.countDocuments({ userId: admin._id })).toBeGreaterThan(
      0,
    );
  });

  it("rejects mixed-parent and parentless command writes without unlinking raw parents", async () => {
    const ownCategory = await Category.create({
      userId: user._id,
      name: `Own category ${randomUUID()}`,
    });
    const ownProject = await Project.create({
      userId: user._id,
      name: `Own project ${randomUUID()}`,
    });
    const foreignCategory = await Category.create({
      userId: admin._id,
      name: `Foreign category ${randomUUID()}`,
    });
    const foreignProject = await Project.create({
      userId: admin._id,
      name: `Foreign project ${randomUUID()}`,
    });
    const cleanTask = await Task.create({
      title: "Clean command task",
      categoryId: ownCategory._id,
      projectId: ownProject._id,
    });
    const mixedByProject = await Task.create({
      title: "Mixed project command task",
      categoryId: ownCategory._id,
      projectId: foreignProject._id,
    });
    const mixedByCategory = await Task.create({
      title: "Mixed category command task",
      categoryId: foreignCategory._id,
      projectId: ownProject._id,
    });
    const projectOnly = await Task.create({
      title: "Project only command task",
      categoryId: null,
      projectId: ownProject._id,
    });
    const missingTaskId = String(new mongoose.Types.ObjectId());

    await expect(
      taskCommandService.update(
        {
          taskId: String(mixedByProject._id),
          changes: { title: "must not change" },
          idempotencyKey: randomUUID(),
        },
        context(),
      ),
    ).rejects.toMatchObject({ code: "TASK_0001" });
    expect((await Task.findById(mixedByProject._id))?.title).toBe(
      mixedByProject.title,
    );

    for (const [field, foreignId, expectedCode] of [
      ["categoryId", String(foreignCategory._id), "TASK_0005"],
      ["projectId", String(foreignProject._id), "TASK_0006"],
    ] as const) {
      await expect(
        taskCommandService.update(
          {
            taskId: String(cleanTask._id),
            changes: { [field]: foreignId },
            idempotencyKey: randomUUID(),
          },
          context(),
        ),
      ).rejects.toMatchObject({ code: expectedCode });
    }
    const cleanRaw = await Task.findById(cleanTask._id);
    expect(String(cleanRaw?.categoryId)).toBe(String(ownCategory._id));
    expect(String(cleanRaw?.projectId)).toBe(String(ownProject._id));

    await expect(
      taskCommandService.update(
        {
          taskId: String(projectOnly._id),
          changes: { projectId: null },
          idempotencyKey: randomUUID(),
        },
        context(),
      ),
    ).rejects.toMatchObject({ code: "TASK_0005" });
    expect(String((await Task.findById(projectOnly._id))?.projectId)).toBe(
      String(ownProject._id),
    );

    const mixedDelete = await workspaceCommandService.execute(
      batch([
        {
          key: "deleteMixed",
          action: "task.delete",
          id: String(mixedByProject._id),
        },
        {
          key: "deleteMissing",
          action: "task.delete",
          id: missingTaskId,
        },
      ]),
      context(),
    );
    expect(mixedDelete.outcome).toBe("partial");
    expect(mixedDelete.failed?.code).toBe("TASK_0001");
    expect(await Task.exists({ _id: mixedByProject._id })).not.toBeNull();

    const categoryDelete = await workspaceCommandService.execute(
      batch([
        {
          key: "deleteCategory",
          action: "category.delete",
          id: String(ownCategory._id),
        },
      ]),
      context(),
    );
    expect(categoryDelete.outcome).toBe("partial");
    expect(categoryDelete.failed?.code).toBeDefined();
    expect(await Category.exists({ _id: ownCategory._id })).not.toBeNull();
    expect(String((await Task.findById(mixedByProject._id))?.categoryId)).toBe(
      String(ownCategory._id),
    );

    const projectDelete = await workspaceCommandService.execute(
      batch([
        {
          key: "deleteProject",
          action: "project.delete",
          id: String(ownProject._id),
        },
      ]),
      context(),
    );
    expect(projectDelete.outcome).toBe("partial");
    expect(projectDelete.failed?.code).toBeDefined();
    expect(await Project.exists({ _id: ownProject._id })).not.toBeNull();
    expect(String((await Task.findById(mixedByCategory._id))?.projectId)).toBe(
      String(ownProject._id),
    );
  });

  it("sets deadlineChangedAt on creation and actual deadline changes, not unrelated edits", async () => {
    const due = new Date(Date.now() + 4 * 3_600_000);
    const created = await taskCommandService.create(
      {
        idempotencyKey: randomUUID(),
        title: "Deadline watermark",
        dueDate: due.toISOString(),
      },
      context(),
    );
    const taskId = created.task.id;
    const initial = await Task.findById(taskId).lean();
    expect(initial?.deadlineChangedAt).toBeInstanceOf(Date);

    const past = new Date("2020-01-01T00:00:00.000Z");
    await Task.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(taskId) },
      { $set: { deadlineChangedAt: past } },
    );

    await taskCommandService.update(
      {
        taskId,
        changes: { title: "Renamed without deadline change" },
        idempotencyKey: randomUUID(),
      },
      context(),
    );
    expect((await Task.findById(taskId).lean())?.deadlineChangedAt).toEqual(
      past,
    );

    await taskCommandService.update(
      {
        taskId,
        changes: { dueDate: due.toISOString() },
        idempotencyKey: randomUUID(),
      },
      context(),
    );
    expect((await Task.findById(taskId).lean())?.deadlineChangedAt).toEqual(
      past,
    );

    const movedDue = new Date(due.getTime() + 3_600_000);
    await taskCommandService.update(
      {
        taskId,
        changes: { dueDate: movedDue.toISOString() },
        idempotencyKey: randomUUID(),
      },
      context(),
    );
    const moved = await Task.findById(taskId).lean();
    expect(moved?.deadlineChangedAt).toBeInstanceOf(Date);
    expect((moved?.deadlineChangedAt as Date).getTime()).toBeGreaterThan(
      past.getTime(),
    );

    await Task.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(taskId) },
      { $set: { deadlineChangedAt: past } },
    );
    const directDue = new Date(movedDue.getTime() + 3_600_000);
    await Task.updateOne(
      { _id: new mongoose.Types.ObjectId(taskId) },
      { $set: { dueDate: directDue } },
    );
    const directMoved = await Task.findById(taskId).lean();
    expect((directMoved?.deadlineChangedAt as Date).getTime()).toBeGreaterThan(
      past.getTime(),
    );

    await Task.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(taskId) },
      { $set: { deadlineChangedAt: past } },
    );
    await Task.updateOne(
      { _id: new mongoose.Types.ObjectId(taskId) },
      { $set: { title: "Direct unrelated edit" } },
    );
    expect((await Task.findById(taskId).lean())?.deadlineChangedAt).toEqual(
      past,
    );
  });
});
