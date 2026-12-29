import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { isUiContextualActionsEnabled } from "../config/composition.js";
import { AppError } from "../../../shared/errors/AppError.js";
import Category from "../../categories/category.model.js";
import ChatTurn from "../../chat/streaming/models/ChatTurn.js";
import Conversation from "../../chat/conversations/models/conversation.model.js";
import Project from "../../projects/project.model.js";
import Stat from "../../stats/stat.model.js";
import Task from "../../tasks/task.model.js";
import User from "../../users/user.model.js";
import WorkspaceAction from "../models/WorkspaceAction.js";
import { contextualActionRepository } from "../repositories/contextualActionRepository.js";
import { McpWriteReceipt } from "../../tasks/taskCommand.repository.js";
import type { IUserDocument } from "../../users/index.js";
import type { StoredContextualSurface } from "../types/IContextualUi.js";
import { contextualActionService } from "../services/contextualActionService.js";
import { contextualUiService } from "../services/contextualUiService.js";
import { uiActionService } from "../services/uiActionService.js";
import { workspaceCommandService } from "../../tasks/index.js";
import { wireModules } from "../../../bootstrap.js";

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const dbName = `orbit_contextual_action_test_${process.pid}_${Date.now()}`;
const oid = () => new mongoose.Types.ObjectId();
const userA = {
  _id: oid(),
  role: "USER",
  status: "ACTIVE",
  sessionVersion: 0,
} as IUserDocument;
const userB = {
  _id: oid(),
  role: "USER",
  status: "ACTIVE",
  sessionVersion: 0,
} as IUserDocument;
const adminUser = {
  _id: oid(),
  role: "ADMIN",
  status: "ACTIVE",
  sessionVersion: 0,
} as IUserDocument;
const uncatA = oid();
const workCatA = oid();
const catB = oid();

async function persistTurnWithSurface(
  owner: IUserDocument,
  stored: StoredContextualSurface,
  status:
    | "completed"
    | "processing"
    | "stopping"
    | "awaiting_user"
    | "cancelled"
    | "failed"
    | "timed_out"
    | "interrupted" = "completed",
) {
  const conversationId = randomUUID();
  const turnId = `turn-${randomUUID()}`;
  await Conversation.create({
    _id: conversationId,
    userId: owner._id,
    title: "Contextual action test",
    sequence: 1,
  });
  await ChatTurn.create({
    _id: turnId,
    userId: owner._id,
    conversationId,
    sequence: 1,
    requestId: randomUUID(),
    userInput: "Run contextual test",
    status,
    mode: "auto",
    executionToken: randomUUID(),
    interactions: [],
    response: stored.spec.fallbackText,
    uiSurface: stored as never,
    messages: [],
    activities: [],
    expiresAt: new Date(Date.now() + 60_000),
  });
  return { conversationId, turnId, surfaceId: stored.surfaceId };
}

describe("isUiContextualActionsEnabled flag gate", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("defaults on and honors explicit contextual and parent opt-outs", () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", undefined);
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", undefined);
    vi.stubEnv("A2UI_FORMS_ENABLED", undefined);
    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", undefined);
    expect(isUiContextualActionsEnabled()).toBe(true);

    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "false");
    expect(isUiContextualActionsEnabled()).toBe(false);
    vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");
    expect(isUiContextualActionsEnabled()).toBe(true);

    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    vi.stubEnv("A2UI_FORMS_ENABLED", "false");
    expect(isUiContextualActionsEnabled()).toBe(false);

    vi.stubEnv("A2UI_FORMS_ENABLED", "true");
    expect(isUiContextualActionsEnabled()).toBe(true);

    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "false");
    expect(isUiContextualActionsEnabled()).toBe(false);
  });
});

describe.skipIf(!uri)(
  "contextualActionService MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      wireModules();
      if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri)) {
        throw new Error("Use a disposable loopback MongoDB URI ending in /");
      }
      await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
      const now = new Date();
      await User.collection.insertMany(
        [userA, userB, adminUser].map((u, i) => ({
          _id: u._id,
          role: u.role,
          status: u.status,
          sessionVersion: u.sessionVersion,
          accessRevision: 0,
          name: `ctx-action-${i}`,
          email: `ctx-action-${i}@example.com`,
          password: "hash",
          createdAt: now,
          updatedAt: now,
        })),
      );
      await Category.create([
        { _id: uncatA, userId: userA._id, name: "Uncategorized" },
        { _id: workCatA, userId: userA._id, name: "Work" },
        { _id: catB, userId: userB._id, name: "Private" },
      ]);
    });

    afterAll(async () => {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });

    beforeEach(() => {
      vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
      vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
      vi.stubEnv("A2UI_FORMS_ENABLED", "true");
      vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      await Promise.all([
        Task.deleteMany({}),
        Project.deleteMany({}),
        Category.deleteMany({ _id: { $nin: [uncatA, workCatA, catB] } }),
        ChatTurn.deleteMany({}),
        Conversation.deleteMany({}),
        Stat.deleteMany({}),
        McpWriteReceipt.deleteMany({}),
        WorkspaceAction.deleteMany({}),
      ]);
    });

    it("executes dueDate-only, description+null-clear, and task create/lifecycle/delete with stats and receipts", async () => {
      // 1. task.create (one-shot, initial status pending)
      const createStored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Create task",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["t", "d", "btn"],
            },
            {
              id: "t",
              component: "Input",
              label: "Title",
              formKey: "create",
              fieldKey: "title",
            },
            {
              id: "d",
              component: "Textarea",
              label: "Description",
              formKey: "create",
              fieldKey: "desc",
            },
            {
              id: "btn",
              component: "Button",
              label: "Create",
              actionKey: "createTask",
            },
          ],
          displayData: {},
          forms: {
            create: {
              purpose: "task.create",
              fields: { title: "title", description: "desc" },
            },
          },
          actions: {
            createTask: { name: "task.create", formKey: "create" },
          },
        },
        userA,
      );
      const createLoc = await persistTurnWithSurface(userA, createStored);
      const longDesc = "L".repeat(1000);
      const createRes = await uiActionService.execute(
        createLoc,
        {
          requestId: randomUUID(),
          actionId: createStored.actionBindings[0].id,
          values: { title: "Ship A6", desc: longDesc },
        },
        userA,
      );
      expect(createRes).toMatchObject({
        kind: "task.create",
        result: {
          outcome: "succeeded",
          results: [
            {
              key: "action",
              action: "task.create",
              resource: {
                title: "Ship A6",
                description: longDesc,
                status: "pending",
                priority: "Medium",
              },
            },
          ],
        },
      });
      const createdTaskId = (
        createRes as {
          result: {
            results: [{ resource: { id: string; updatedAt: string } }];
          };
        }
      ).result.results[0].resource.id;
      const createdUpdatedAt = (
        createRes as {
          result: {
            results: [{ resource: { id: string; updatedAt: string } }];
          };
        }
      ).result.results[0].resource.updatedAt;

      // Second UUID against committed one-shot create must fail
      await expect(
        uiActionService.execute(
          createLoc,
          {
            requestId: randomUUID(),
            actionId: createStored.actionBindings[0].id,
            values: { title: "Duplicate", desc: "" },
          },
          userA,
        ),
      ).rejects.toMatchObject({ code: "UI_ACTION_0005", statusCode: 409 });
      expect(await Task.countDocuments({})).toBe(1);

      // 2. dueDate-only edit + clear description
      const editStored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Edit deadline",
          components: [
            {
              id: "root",
              component: "Card",
              title: "Deadline",
              children: ["due", "save"],
            },
            {
              id: "due",
              component: "DateTimeInput",
              label: "Due date",
              formKey: "schedule",
              fieldKey: "deadline",
            },
            {
              id: "save",
              component: "Button",
              label: "Save",
              actionKey: "saveDue",
            },
          ],
          displayData: {},
          forms: {
            schedule: {
              purpose: "task.edit",
              fields: { dueDate: "deadline" },
            },
          },
          actions: {
            saveDue: {
              name: "task.update",
              id: createdTaskId,
              formKey: "schedule",
            },
          },
        },
        userA,
      );
      const editLoc = await persistTurnWithSurface(userA, editStored);
      const deadlineDate = `${new Date().getUTCFullYear() + 1}-12-20`;
      const dueRes = await uiActionService.execute(
        editLoc,
        {
          requestId: randomUUID(),
          actionId: editStored.actionBindings[0].id,
          values: { deadline: `${deadlineDate}T15:30:00+07:00` },
          baseUpdatedAt: createdUpdatedAt,
        },
        userA,
      );
      const afterDueUpdatedAt = (
        dueRes as { result: { results: [{ resource: { updatedAt: string } }] } }
      ).result.results[0].resource.updatedAt;
      const reloadedAfterDue = await Task.findById(createdTaskId).lean();
      expect(reloadedAfterDue?.dueDate?.toISOString()).toBe(
        `${deadlineDate}T08:30:00.000Z`,
      );
      expect(reloadedAfterDue?.title).toBe("Ship A6");

      // Repeatable edit clears dueDate to null with new UUID & updated version
      await uiActionService.execute(
        editLoc,
        {
          requestId: randomUUID(),
          actionId: editStored.actionBindings[0].id,
          values: { deadline: null },
          baseUpdatedAt: afterDueUpdatedAt,
        },
        userA,
      );
      expect((await Task.findById(createdTaskId).lean())?.dueDate).toBeNull();

      // 3. Fixed task.delete (one-shot, preserves deletion receipt after deletion)
      const delStored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Delete task",
          components: [
            { id: "root", component: "Column", gap: "sm", children: ["del"] },
            {
              id: "del",
              component: "Button",
              label: "Delete",
              actionKey: "delTask",
            },
          ],
          displayData: {},
          forms: {},
          actions: { delTask: { name: "task.delete", id: createdTaskId } },
        },
        userA,
      );
      const delLoc = await persistTurnWithSurface(userA, delStored);
      const delReq = randomUUID();
      const delRes = await uiActionService.execute(
        delLoc,
        { requestId: delReq, actionId: delStored.actionBindings[0].id },
        userA,
      );
      expect(delRes).toMatchObject({
        kind: "task.delete",
        result: {
          outcome: "succeeded",
          results: [{ action: "task.delete", deleted: true }],
        },
      });
      expect(await Task.findById(createdTaskId)).toBeNull();

      // Exact replay of deletion succeeds without requiring live task
      const delReplay = await uiActionService.execute(
        delLoc,
        { requestId: delReq, actionId: delStored.actionBindings[0].id },
        userA,
      );
      expect(delReplay).toEqual(delRes);
    });

    it("executes project and category CRUD, preserves delete hooks and last-write-wins without expectedUpdatedAt", async () => {
      // Create project
      const projCreateStored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Create project",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["n", "c", "btn"],
            },
            {
              id: "n",
              component: "Input",
              label: "Name",
              formKey: "p",
              fieldKey: "name",
            },
            {
              id: "c",
              component: "ColorInput",
              label: "Color",
              formKey: "p",
              fieldKey: "color",
            },
            { id: "btn", component: "Button", label: "Create", actionKey: "a" },
          ],
          displayData: {},
          forms: {
            p: {
              purpose: "project.create",
              fields: { name: "name", color: "color" },
            },
          },
          actions: { a: { name: "project.create", formKey: "p" } },
        },
        userA,
      );
      const projCreateLoc = await persistTurnWithSurface(
        userA,
        projCreateStored,
      );
      const projRes = (await uiActionService.execute(
        projCreateLoc,
        {
          requestId: randomUUID(),
          actionId: projCreateStored.actionBindings[0].id,
          values: { name: "Orbit Alpha", color: "#10b981" },
        },
        userA,
      )) as {
        result: { results: [{ resource: { id: string; color: string } }] };
      };
      const projectId = projRes.result.results[0].resource.id;
      expect(projRes.result.results[0].resource.color).toBe("#10B981");

      // Assign task to project & category
      const customCat = await Category.create({
        userId: userA._id,
        name: "TempCat",
      });
      const task = await Task.create({
        title: "Bound task",
        status: "pending",
        categoryId: customCat._id,
        projectId,
      });

      // Project update rejects completing project with unfinished task (zero effect, claim released)
      const projEditStored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Edit project",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["s", "d", "btn"],
            },
            {
              id: "s",
              component: "Select",
              label: "Status",
              formKey: "p",
              fieldKey: "status",
            },
            {
              id: "d",
              component: "Textarea",
              label: "Desc",
              formKey: "p",
              fieldKey: "desc",
            },
            { id: "btn", component: "Button", label: "Save", actionKey: "a" },
          ],
          displayData: {},
          forms: {
            p: {
              purpose: "project.edit",
              fields: { status: "status", description: "desc" },
            },
          },
          actions: {
            a: { name: "project.update", id: projectId, formKey: "p" },
          },
        },
        userA,
      );
      const projEditLoc = await persistTurnWithSurface(userA, projEditStored);
      await expect(
        uiActionService.execute(
          projEditLoc,
          {
            requestId: randomUUID(),
            actionId: projEditStored.actionBindings[0].id,
            values: { status: "completed", desc: "Done?" },
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 422 });

      // Corrected submission succeeds (last-write-wins, no expectedUpdatedAt)
      await uiActionService.execute(
        projEditLoc,
        {
          requestId: randomUUID(),
          actionId: projEditStored.actionBindings[0].id,
          values: { status: "active", desc: "First" },
        },
        userA,
      );
      await uiActionService.execute(
        projEditLoc,
        {
          requestId: randomUUID(),
          actionId: projEditStored.actionBindings[0].id,
          values: { status: "active", desc: "Second" },
        },
        userA,
      );
      expect((await Project.findById(projectId).lean())?.description).toBe(
        "Second",
      );

      // Project delete hook sets task.projectId = null
      const projDelStored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Delete project",
          components: [
            { id: "root", component: "Column", gap: "sm", children: ["btn"] },
            { id: "btn", component: "Button", label: "Delete", actionKey: "a" },
          ],
          displayData: {},
          forms: {},
          actions: { a: { name: "project.delete", id: projectId } },
        },
        userA,
      );
      const projDelLoc = await persistTurnWithSurface(userA, projDelStored);
      await uiActionService.execute(
        projDelLoc,
        {
          requestId: randomUUID(),
          actionId: projDelStored.actionBindings[0].id,
        },
        userA,
      );
      expect(await Project.findById(projectId)).toBeNull();
      expect((await Task.findById(task._id).lean())?.projectId).toBeNull();

      // Category delete hook reassigns task to Uncategorized
      const catDelStored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Delete category",
          components: [
            { id: "root", component: "Column", gap: "sm", children: ["btn"] },
            { id: "btn", component: "Button", label: "Delete", actionKey: "a" },
          ],
          displayData: {},
          forms: {},
          actions: {
            a: { name: "category.delete", id: String(customCat._id) },
          },
        },
        userA,
      );
      const catDelLoc = await persistTurnWithSurface(userA, catDelStored);
      await uiActionService.execute(
        catDelLoc,
        {
          requestId: randomUUID(),
          actionId: catDelStored.actionBindings[0].id,
        },
        userA,
      );
      expect(await Category.findById(customCat._id)).toBeNull();
      expect(String((await Task.findById(task._id).lean())?.categoryId)).toBe(
        String(uncatA),
      );
    });

    it("enforces authorization, non-completed turns, multi-field rollback, and version conflict recovery", async () => {
      const task = await Task.create({
        title: "Pending task",
        priority: "Medium",
        status: "pending",
        categoryId: workCatA,
      });
      const baseUpdatedAt = new Date(task.updatedAt).toISOString();

      const stored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Edit task",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["t", "s", "btn"],
            },
            {
              id: "t",
              component: "Input",
              label: "Title",
              formKey: "f",
              fieldKey: "title",
            },
            {
              id: "s",
              component: "Select",
              label: "Status",
              formKey: "f",
              fieldKey: "status",
            },
            { id: "btn", component: "Button", label: "Save", actionKey: "a" },
          ],
          displayData: {},
          forms: {
            f: {
              purpose: "task.edit",
              fields: { title: "title", status: "status" },
            },
          },
          actions: {
            a: { name: "task.update", id: String(task._id), formKey: "f" },
          },
        },
        userA,
      );
      const loc = await persistTurnWithSurface(userA, stored);
      const actionId = stored.actionBindings[0].id;

      // Wrong user rejected (conversation ownership enforced with 404)
      await expect(
        uiActionService.execute(
          loc,
          {
            requestId: randomUUID(),
            actionId,
            values: { title: "Hijack", status: "in-progress" },
            baseUpdatedAt,
          },
          userB,
        ),
      ).rejects.toMatchObject({ code: "UI_ACTION_0001", statusCode: 404 });

      // Suspended account rejected before mutation
      await expect(
        uiActionService.execute(
          loc,
          {
            requestId: randomUUID(),
            actionId,
            values: { title: "Suspended", status: "in-progress" },
            baseUpdatedAt,
          },
          { ...adminUser, status: "SUSPENDED" } as IUserDocument,
        ),
      ).rejects.toMatchObject({ code: "UI_ACTION_0003", statusCode: 403 });

      // Non-completed turns rejected (every non-completed status)
      for (const badStatus of [
        "processing",
        "stopping",
        "awaiting_user",
        "cancelled",
        "failed",
        "timed_out",
        "interrupted",
      ] as const) {
        const badLoc = await persistTurnWithSurface(userA, stored, badStatus);
        await expect(
          uiActionService.execute(
            badLoc,
            {
              requestId: randomUUID(),
              actionId,
              values: { title: "Nope", status: "in-progress" },
              baseUpdatedAt,
            },
            userA,
          ),
        ).rejects.toMatchObject({ code: "UI_ACTION_0004", statusCode: 409 });
      }

      // Multi-field rollback: pending -> completed fails CANNOT_FINISH, title MUST NOT commit!
      const badTransitionReq = randomUUID();
      await expect(
        uiActionService.execute(
          loc,
          {
            requestId: badTransitionReq,
            actionId,
            values: { title: "Should rollback", status: "completed" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({ code: "TASK_0010", statusCode: 422 });
      expect((await Task.findById(task._id).lean())?.title).toBe(
        "Pending task",
      );

      // Replaying rejected UUID returns recorded rejection without re-executing
      const execSpy = vi.spyOn(workspaceCommandService, "execute");
      await expect(
        uiActionService.execute(
          loc,
          {
            requestId: badTransitionReq,
            actionId,
            values: { title: "Should rollback", status: "completed" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({ code: "TASK_0010", statusCode: 422 });
      expect(execSpy).not.toHaveBeenCalled();

      // Reusing rejected UUID with different payload conflicts
      await expect(
        uiActionService.execute(
          loc,
          {
            requestId: badTransitionReq,
            actionId,
            values: { title: "Different", status: "in-progress" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({ code: "UI_ACTION_0005", statusCode: 409 });

      // Simulate external update -> TASK_VERSION_CONFLICT records requiresBaselineRecovery
      await Task.updateOne(
        { _id: task._id },
        {
          $set: {
            title: "External edit",
            updatedAt: new Date(Date.now() + 5000),
          },
        },
      );
      const conflictReq = randomUUID();
      await expect(
        uiActionService.execute(
          loc,
          {
            requestId: conflictReq,
            actionId,
            values: { title: "My edit", status: "in-progress" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({
        code: "TASK_VERSION_CONFLICT",
        statusCode: 409,
      });

      const resolutions = await contextualActionService.resolutions(
        String(userA._id),
        [loc],
      );
      expect(resolutions.get(actionId)).toMatchObject({
        status: "rejected",
        requestId: conflictReq,
        code: "TASK_VERSION_CONFLICT",
        requiresBaselineRecovery: true,
      });

      // After reading latest version, new UUID succeeds
      const latestTask = await Task.findById(task._id).lean();
      await uiActionService.execute(
        loc,
        {
          requestId: randomUUID(),
          actionId,
          values: { title: "Recovered edit", status: "in-progress" },
          baseUpdatedAt: latestTask!.updatedAt.toISOString(),
        },
        userA,
      );
      expect((await Task.findById(task._id).lean())?.status).toBe(
        "in-progress",
      );
    });

    it("prevents duplicate one-shot creates across competing UUIDs and converges exact concurrent retries", async () => {
      const stored = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Create project",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["n", "btn"],
            },
            {
              id: "n",
              component: "Input",
              label: "Name",
              formKey: "p",
              fieldKey: "name",
            },
            { id: "btn", component: "Button", label: "Create", actionKey: "a" },
          ],
          displayData: {},
          forms: { p: { purpose: "project.create", fields: { name: "name" } } },
          actions: { a: { name: "project.create", formKey: "p" } },
        },
        userA,
      );
      const loc = await persistTurnWithSurface(userA, stored);
      const actionId = stored.actionBindings[0].id;

      // Representative different-UUID race
      const first = {
        requestId: randomUUID(),
        actionId,
        values: { name: "Launch" },
      };
      const second = { ...first, requestId: randomUUID() };
      const outcomes = await Promise.allSettled([
        uiActionService.execute(loc, first, userA),
        uiActionService.execute(loc, second, userA),
      ]);
      expect(
        await Project.countDocuments({ userId: userA._id, name: "Launch" }),
      ).toBe(1);
      expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
      expect(outcomes.filter((o) => o.status === "rejected")).toHaveLength(1);

      // Exact concurrent retry with same UUID on a fresh surface
      const stored2 = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Create category",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["n", "btn"],
            },
            {
              id: "n",
              component: "Input",
              label: "Name",
              formKey: "c",
              fieldKey: "name",
            },
            { id: "btn", component: "Button", label: "Create", actionKey: "a" },
          ],
          displayData: {},
          forms: {
            c: { purpose: "category.create", fields: { name: "name" } },
          },
          actions: { a: { name: "category.create", formKey: "c" } },
        },
        userA,
      );
      const loc2 = await persistTurnWithSurface(userA, stored2);
      const sameReq = randomUUID();
      const [r1, r2] = await Promise.all([
        uiActionService.execute(
          loc2,
          {
            requestId: sameReq,
            actionId: stored2.actionBindings[0].id,
            values: { name: "Sprint" },
          },
          userA,
        ),
        uiActionService.execute(
          loc2,
          {
            requestId: sameReq,
            actionId: stored2.actionBindings[0].id,
            values: { name: "Sprint" },
          },
          userA,
        ),
      ]);
      expect(r1).toEqual(r2);
      expect(
        await Category.countDocuments({ userId: userA._id, name: "Sprint" }),
      ).toBe(1);
    });

    it("reconciles lost projection after real DB commit, fences stale workers at beforeWrite, and keeps uncertain claims frozen", async () => {
      // 1. Response/projection loss after real DB commit -> read-only reconciliation repairs projection even with flag OFF!
      const stored1 = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Create project",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["n", "btn"],
            },
            {
              id: "n",
              component: "Input",
              label: "Name",
              formKey: "p",
              fieldKey: "name",
            },
            { id: "btn", component: "Button", label: "Create", actionKey: "a" },
          ],
          displayData: {},
          forms: { p: { purpose: "project.create", fields: { name: "name" } } },
          actions: { a: { name: "project.create", formKey: "p" } },
        },
        userA,
      );
      const loc1 = await persistTurnWithSurface(userA, stored1);
      const actionId1 = stored1.actionBindings[0].id;

      // Drop projection update after real commit
      const finishSpy = vi
        .spyOn(contextualActionRepository, "finishCommitted")
        .mockRejectedValueOnce(new Error("Simulated projection crash"));

      const req1 = randomUUID();
      const committed = await uiActionService.execute(
        loc1,
        {
          requestId: req1,
          actionId: actionId1,
          values: { name: "RecoveredProj" },
        },
        userA,
      );
      expect(finishSpy).toHaveBeenCalledTimes(1);
      finishSpy.mockRestore();

      // DB claim is still "applying", while business receipt is committed
      const claimBefore = await WorkspaceAction.findOne({
        surfaceId: loc1.surfaceId,
        contextualKind: "claim",
      }).lean();
      expect(claimBefore?.state).toBe("applying");

      // Turn execution flag OFF -> execute rejects, but read-only resolutions() reconciles from business receipt!
      vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "false");
      await expect(
        uiActionService.execute(
          loc1,
          {
            requestId: req1,
            actionId: actionId1,
            values: { name: "RecoveredProj" },
          },
          userA,
        ),
      ).rejects.toMatchObject({ code: "UI_ACTION_0002", statusCode: 409 });

      const reconciledMap = await contextualActionService.resolutions(
        String(userA._id),
        [loc1],
      );
      expect(reconciledMap.get(actionId1)).toMatchObject({
        status: "committed",
        result: committed,
      });
      const claimAfter = await WorkspaceAction.findOne({
        surfaceId: loc1.surfaceId,
        contextualKind: "claim",
      }).lean();
      expect(claimAfter?.state).toBe("applied");
      expect(
        await Project.countDocuments({
          userId: userA._id,
          name: "RecoveredProj",
        }),
      ).toBe(1);

      vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");

      // 2. Unknown commit failure (no definitive abort evidence) keeps claim frozen/uncertain
      const stored2 = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Create category",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["n", "btn"],
            },
            {
              id: "n",
              component: "Input",
              label: "Name",
              formKey: "c",
              fieldKey: "name",
            },
            { id: "btn", component: "Button", label: "Create", actionKey: "a" },
          ],
          displayData: {},
          forms: {
            c: { purpose: "category.create", fields: { name: "name" } },
          },
          actions: { a: { name: "category.create", formKey: "c" } },
        },
        userA,
      );
      const loc2 = await persistTurnWithSurface(userA, stored2);
      const actionId2 = stored2.actionBindings[0].id;
      const uncertainReq = randomUUID();

      // Simulate unknown commit result without definitive abort provenance
      const execOnceSpy = vi
        .spyOn(workspaceCommandService, "execute")
        .mockResolvedValueOnce({
          outcome: "partial",
          results: [],
          failed: {
            key: "action",
            code: "INTERNAL_ERROR",
            message: "Unknown commit acknowledgement",
          },
        });

      await expect(
        uiActionService.execute(
          loc2,
          {
            requestId: uncertainReq,
            actionId: actionId2,
            values: { name: "UncertainCat" },
          },
          userA,
        ),
      ).rejects.toMatchObject({ code: "UI_ACTION_0008", statusCode: 503 });
      execOnceSpy.mockRestore();

      // Competing UUID must be blocked while uncertain
      await expect(
        uiActionService.execute(
          loc2,
          {
            requestId: randomUUID(),
            actionId: actionId2,
            values: { name: "OtherCat" },
          },
          userA,
        ),
      ).rejects.toMatchObject({ code: "UI_ACTION_0005", statusCode: 409 });

      // Exact retry with original UUID succeeds cleanly
      const retried = await uiActionService.execute(
        loc2,
        {
          requestId: uncertainReq,
          actionId: actionId2,
          values: { name: "UncertainCat" },
        },
        userA,
      );
      expect(retried).toMatchObject({
        requestId: uncertainReq,
        kind: "category.create",
      });
      expect(
        await Category.countDocuments({
          userId: userA._id,
          name: "UncertainCat",
        }),
      ).toBe(1);

      // 3. Delayed stale worker fenced at beforeWrite after claim replaced by generation 2
      const cat = await Category.create({ userId: userA._id, name: "RaceCat" });
      const stored3 = await contextualUiService.prepare(
        {
          catalogId: "urn:orbit:a2ui:interactive:v3",
          fallbackText: "Rename category",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["n", "btn"],
            },
            {
              id: "n",
              component: "Input",
              label: "Name",
              formKey: "c",
              fieldKey: "name",
            },
            { id: "btn", component: "Button", label: "Save", actionKey: "a" },
          ],
          displayData: {},
          forms: { c: { purpose: "category.edit", fields: { name: "name" } } },
          actions: {
            a: { name: "category.update", id: String(cat._id), formKey: "c" },
          },
        },
        userA,
      );
      const loc3 = await persistTurnWithSurface(userA, stored3);
      const actionId3 = stored3.actionBindings[0].id;

      // Admit gen 1 directly via repository, then definitively reject gen 1 and admit+commit gen 2 via service
      const staleReq = randomUUID();
      const staleCmd = {
        key: "action",
        action: "category.update" as const,
        id: String(cat._id),
        changes: { name: "StaleOverwrite" },
      };
      const staleAdmit = await contextualActionRepository.admit({
        scope: { userId: String(userA._id), ...loc3, actionId: actionId3 },
        actionName: "category.update",
        oneShot: false,
        requestId: staleReq,
        fingerprint: "stale-fp",
        command: staleCmd,
        frozen: { requestId: staleReq, values: { name: "StaleOverwrite" } },
      });
      expect(staleAdmit.decision).toBe("admitted");
      if (staleAdmit.decision !== "admitted") throw new Error("unreachable");

      await contextualActionRepository.finishRejected(staleAdmit.attempt, {
        requestId: staleReq,
        code: "COMMON_0001",
        statusCode: 400,
        message: "Rejected gen 1",
      });

      // Gen 2 commits cleanly
      await uiActionService.execute(
        loc3,
        {
          requestId: randomUUID(),
          actionId: actionId3,
          values: { name: "FreshWinner" },
        },
        userA,
      );
      expect((await Category.findById(cat._id).lean())?.name).toBe(
        "FreshWinner",
      );

      // Stale worker 1 wakes up and tries to execute with its old gen-1 attempt guard
      let capturedFailure: unknown;
      const staleRes = await workspaceCommandService.execute(
        { idempotencyKey: `ui_ctx_${staleReq}`, commands: [staleCmd] },
        {
          user: userA,
          requestId: staleReq,
          origin: { channel: "a2ui", ...loc3, actionId: actionId3 },
          beforeWrite: () =>
            contextualActionRepository.assertCurrentAttempt(staleAdmit.attempt),
        },
        {
          onStepFailure: (ev) => {
            capturedFailure = ev.error;
          },
        },
      );
      expect(staleRes.outcome).toBe("partial");
      expect(capturedFailure).toBeInstanceOf(AppError);
      expect((capturedFailure as AppError).code).toBe("UI_ACTION_0005");
      // Gen 2's committed value is untouched!
      expect((await Category.findById(cat._id).lean())?.name).toBe(
        "FreshWinner",
      );
    });
  },
);
