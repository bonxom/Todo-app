import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import User from "../../users/user.model.js";
import Category from "../../categories/category.model.js";
import Project from "../../projects/project.model.js";
import Task from "../../tasks/task.model.js";
import ChatTurn from "../../chat/streaming/models/ChatTurn.js";
import Conversation from "../../chat/conversations/models/conversation.model.js";
import { workspaceActionService } from "../services/workspaceActionService.js";
import { workspaceUiService } from "../services/workspaceUiService.js";
import WorkspaceAction from "../models/WorkspaceAction.js";
import type { IUserDocument } from "../../users/index.js";
import { wireModules } from "../../../bootstrap.js";
const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
describe.skipIf(!uri)("workspace user actions", () => {
  const user = {
    _id: new mongoose.Types.ObjectId(),
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  } as IUserDocument;
  const other = {
    _id: new mongoose.Types.ObjectId(),
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  } as IUserDocument;
  beforeAll(async () => {
    wireModules();
    if (!/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri!))
      throw new Error("Disposable loopback Mongo only");
    await mongoose.connect(uri!, {
      dbName: `orbit_workspace_actions_${process.pid}_${Date.now()}`,
    });
    const now = new Date();
    await User.collection.insertMany(
      [user, other].map((u, i) => ({
        _id: u._id,
        role: u.role,
        status: u.status,
        sessionVersion: u.sessionVersion,
        accessRevision: 0,
        email: `workspace-${i}@example.com`,
        name: "Workspace",
        password: "hash",
        createdAt: now,
        updatedAt: now,
      })),
    );
    await Category.create([
      { name: "Uncategorized", userId: user._id },
      { name: "Uncategorized", userId: other._id },
    ]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  async function source(input: unknown) {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    const surface = await workspaceUiService.prepare(input, user);
    const conversationId = randomUUID();
    const turnId = `workspace-${randomUUID()}`;
    await Conversation.create({
      _id: conversationId,
      userId: user._id,
      title: "Workspace",
      sequence: 1,
    });
    await ChatTurn.create({
      _id: turnId,
      userId: user._id,
      conversationId,
      requestId: randomUUID(),
      sequence: 1,
      userInput: "Manage workspace",
      status: "completed",
      mode: "ask",
      executionToken: randomUUID(),
      uiSurface: surface,
      expiresAt: new Date(Date.now() + 60000),
    });
    return { conversationId, turnId, surfaceId: surface.surfaceId };
  }
  it("Ask preview writes nothing until Apply; repeated UUIDs cannot duplicate project creation", async () => {
    const location = await source({
      resource: "changes",
      commands: [
        { key: "website", action: "project.create", data: { name: "Website" } },
      ],
    });
    expect(await Project.countDocuments({ name: "Website" })).toBe(0);
    const result = await workspaceActionService.execute(
      location,
      { action: "apply", requestId: randomUUID() },
      user,
    );
    expect(result.workspace.state).toBe("applied");
    const replay = await workspaceActionService.execute(
      location,
      { action: "apply", requestId: randomUUID() },
      user,
    );
    expect(replay).toEqual(result);
    expect(await Project.countDocuments({ name: "Website" })).toBe(1);
    await expect(
      workspaceActionService.execute(
        location,
        { action: "apply", requestId: randomUUID() },
        other,
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
  it("Cancel prevents later Apply and forged command targets are rejected", async () => {
    const location = await source({
      resource: "changes",
      commands: [
        {
          key: "category",
          action: "category.create",
          data: { name: "Review" },
        },
      ],
    });
    await expect(
      workspaceActionService.execute(
        location,
        {
          action: "apply",
          requestId: randomUUID(),
          commands: [
            {
              key: "category",
              action: "project.create",
              data: { name: "Forged" },
            },
          ],
        },
        user,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    await workspaceActionService.execute(
      location,
      { action: "cancel", requestId: randomUUID() },
      user,
    );
    await expect(
      workspaceActionService.execute(
        location,
        { action: "apply", requestId: randomUUID() },
        user,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(await Category.countDocuments({ name: "Review" })).toBe(0);
  });
  it("executes inline edits immediately in Ask, binds row membership and replays exact request after baseline changes", async () => {
    const category = await Category.findOne({ userId: user._id });
    const task = await Task.create({
      title: "Inline",
      categoryId: category!._id,
      status: "pending",
      priority: "Low",
    });
    const location = await source({ resource: "tasks" });
    const body = {
      action: "update",
      requestId: randomUUID(),
      ids: [String(task._id)],
      changes: { title: "Saved inline", priority: "High" },
    };
    const result = await workspaceActionService.execute(location, body, user);
    expect(result.result?.outcome).toBe("succeeded");
    expect((await Task.findById(task._id))?.title).toBe("Saved inline");
    expect(await workspaceActionService.execute(location, body, user)).toEqual(
      result,
    );
    await expect(
      workspaceActionService.execute(
        location,
        {
          ...body,
          requestId: randomUUID(),
          ids: [String(new mongoose.Types.ObjectId())],
        },
        user,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
  it("rejects added mutation fields not declared in the displayed preview", async () => {
    const category = await Category.findOne({ userId: user._id });
    const task = await Task.create({
      title: "Safe target",
      categoryId: category!._id,
      status: "in-progress",
      priority: "Low",
    });
    const location = await source({
      resource: "changes",
      commands: [
        {
          key: "rename",
          action: "task.update",
          id: String(task._id),
          changes: { title: "Renamed" },
        },
      ],
    });
    await expect(
      workspaceActionService.execute(
        location,
        {
          action: "apply",
          requestId: randomUUID(),
          commands: [
            {
              key: "rename",
              action: "task.update",
              id: String(task._id),
              expectedUpdatedAt: new Date(task.updatedAt).toISOString(),
              changes: { title: "Renamed", status: "completed" },
            },
          ],
        },
        user,
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect((await Task.findById(task._id))?.status).toBe("in-progress");
  });
  it("durably freezes edited intent before effects so interrupted Apply can resume after reload", async () => {
    const location = await source({
      resource: "changes",
      commands: [
        {
          key: "project",
          action: "project.create",
          data: { name: "Before interruption" },
        },
      ],
    });
    const commands = [
      {
        key: "project",
        action: "project.create",
        data: { name: "After interruption" },
      },
    ];
    vi.spyOn(WorkspaceAction, "updateOne").mockRejectedValueOnce(
      new Error("Interrupted after business commit"),
    );
    await expect(
      workspaceActionService.execute(
        location,
        { action: "apply", requestId: randomUUID(), commands },
        user,
      ),
    ).rejects.toThrow("Interrupted");
    const turn = await ChatTurn.findById(location.turnId).lean();
    expect(turn?.uiSurface?.spec).toMatchObject({
      workspace: { state: "partial", commands },
    });
    const retry = await workspaceActionService.execute(
      location,
      { action: "apply", requestId: randomUUID(), commands },
      user,
    );
    expect(retry.workspace.state).toBe("applied");
    expect(await Project.countDocuments({ name: "After interruption" })).toBe(
      1,
    );
  });
});
