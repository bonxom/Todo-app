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
import Category from "../../categories/category.model.js";
import ChatTurn from "../../chat/streaming/models/ChatTurn.js";
import Conversation from "../../chat/conversations/models/conversation.model.js";
import Stat from "../../stats/stat.model.js";
import Task from "../../tasks/task.model.js";
import User from "../../users/user.model.js";
import { McpWriteReceipt } from "../../tasks/taskCommand.repository.js";
import type { IUserDocument } from "../../users/index.js";
import { formUiService } from "../services/formUiService.js";
import { interactiveUiService } from "../services/interactiveUiService.js";
import { uiActionService } from "../services/uiActionService.js";
import { statService } from "../../stats/index.js";
import { taskCommandService } from "../../tasks/index.js";
import { wireModules } from "../../../bootstrap.js";

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const dbName = `orbit_form_action_test_${process.pid}_${Date.now()}`;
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
const catA = oid();
const catB = oid();

describe.skipIf(!uri)(
  "formActionService MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri)) {
        throw new Error("Use a disposable loopback MongoDB URI ending in /");
      }
      wireModules();
      await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
      const now = new Date();
      await User.collection.insertMany(
        [userA, userB].map((u, i) => ({
          _id: u._id,
          role: u.role,
          status: u.status,
          sessionVersion: u.sessionVersion,
          accessRevision: 0,
          name: `form-action-${i}`,
          email: `form-action-${i}@example.com`,
          password: "hash",
          createdAt: now,
          updatedAt: now,
        })),
      );
      await Category.create([
        { _id: catA, userId: userA._id, name: "Work" },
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
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      await Promise.all([
        Task.deleteMany({}),
        ChatTurn.deleteMany({}),
        Conversation.deleteMany({}),
        Stat.deleteMany({}),
        McpWriteReceipt.deleteMany({}),
      ]);
    });

    it("executes task.update with version check, idempotent replay, and 409 stale conflict", async () => {
      const task = await Task.create({
        title: "Initial task",
        priority: "Low",
        status: "pending",
        categoryId: catA,
      });
      const baseUpdatedAt = new Date(task.updatedAt).toISOString();

      const conversationId = randomUUID();
      const turnId = `turn-${randomUUID()}`;
      await Conversation.create({
        _id: conversationId,
        userId: userA._id,
        title: "Form edit test",
        sequence: 1,
      });

      const storedForm = await formUiService.prepare(
        {
          fallbackText: "Edit task",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["t", "p", "btn"],
            },
            {
              id: "t",
              component: "Input",
              label: "Title",
              formKey: "edit",
              fieldKey: "taskTitle",
            },
            {
              id: "p",
              component: "Select",
              label: "Priority",
              formKey: "edit",
              fieldKey: "taskPriority",
            },
            {
              id: "btn",
              component: "Button",
              label: "Save",
              actionKey: "saveEdit",
            },
          ],
          displayData: {},
          forms: {
            edit: {
              purpose: "task.edit",
              fields: { title: "taskTitle", priority: "taskPriority" },
            },
          },
          actions: {
            saveEdit: {
              name: "task.update",
              taskId: String(task._id),
              formKey: "edit",
            },
          },
        },
        userA,
      );

      await ChatTurn.create({
        _id: turnId,
        userId: userA._id,
        conversationId,
        requestId: randomUUID(),
        sequence: 1,
        userInput: "Edit task",
        status: "completed",
        mode: "auto",
        executionToken: randomUUID(),
        interactions: [],
        response: storedForm.spec.fallbackText,
        reply: {
          version: 1,
          blocks: [{ id: "b1", kind: "ui", surface: storedForm }],
        },
        messages: [],
        activities: [],
        expiresAt: new Date(Date.now() + 60_000),
      });

      const location = {
        conversationId,
        turnId,
        surfaceId: storedForm.surfaceId,
      };
      const actionId = storedForm.actionBindings[0].id;
      const req1 = randomUUID();

      // Cross-user attempt rejected
      await expect(
        uiActionService.execute(
          location,
          {
            requestId: req1,
            actionId,
            values: { taskTitle: "Hijacked", taskPriority: "High" },
            baseUpdatedAt,
          },
          userB,
        ),
      ).rejects.toMatchObject({ statusCode: 404 });

      // Missing baseUpdatedAt or extra field rejected strictly
      await expect(
        uiActionService.execute(
          location,
          {
            requestId: req1,
            actionId,
            values: { taskTitle: "No version", taskPriority: "High" },
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 400 });

      // Valid commit succeeds
      const res1 = await uiActionService.execute(
        location,
        {
          requestId: req1,
          actionId,
          values: { taskTitle: "Updated task", taskPriority: "High" },
          baseUpdatedAt,
        },
        userA,
      );
      expect(res1).toMatchObject({
        requestId: req1,
        actionId,
        outcome: "succeeded",
        kind: "task.update",
        task: {
          id: String(task._id),
          title: "Updated task",
          priority: "High",
        },
      });

      // Idempotent replay succeeds with identical payload
      const replay = await uiActionService.execute(
        location,
        {
          requestId: req1,
          actionId,
          values: { taskTitle: "Updated task", taskPriority: "High" },
          baseUpdatedAt,
        },
        userA,
      );
      expect(replay).toEqual(res1);

      // Same requestId with different payload -> 409 REQUEST_CONFLICT
      await expect(
        uiActionService.execute(
          location,
          {
            requestId: req1,
            actionId,
            values: { taskTitle: "Other title", taskPriority: "High" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 409, code: "UI_ACTION_0005" });

      // New requestId with stale baseUpdatedAt -> 409 TASK_VERSION_CONFLICT
      const req2 = randomUUID();
      await expect(
        uiActionService.execute(
          location,
          {
            requestId: req2,
            actionId,
            values: { taskTitle: "Stale write", taskPriority: "Low" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({
        statusCode: 409,
        code: "TASK_VERSION_CONFLICT",
      });
    });

    it("executes tasks.preview read-only for owning user and enforces strict schema before execution", async () => {
      await Task.create([
        {
          title: "Alpha urgent",
          priority: "High",
          status: "pending",
          categoryId: catA,
        },
        {
          title: "Alpha done",
          priority: "Low",
          status: "completed",
          categoryId: catA,
        },
        {
          title: "Alpha foreign",
          priority: "High",
          status: "pending",
          categoryId: catB,
        },
      ]);

      const conversationId = randomUUID();
      const turnId = `turn-${randomUUID()}`;
      await Conversation.create({
        _id: conversationId,
        userId: userA._id,
        title: "Preview test",
        sequence: 1,
      });

      const storedPreview = await formUiService.prepare(
        {
          fallbackText: "Preview",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["q", "st", "lim", "btn", "tbl"],
            },
            {
              id: "q",
              component: "Input",
              label: "Search",
              formKey: "find",
              fieldKey: "q",
            },
            {
              id: "st",
              component: "Select",
              label: "Status",
              formKey: "find",
              fieldKey: "st",
            },
            {
              id: "lim",
              component: "Slider",
              label: "Limit",
              formKey: "find",
              fieldKey: "lim",
            },
            {
              id: "btn",
              component: "Button",
              label: "Find",
              actionKey: "runFind",
            },
            {
              id: "tbl",
              component: "Table",
              columns: [
                { key: "title", label: "Title" },
                { key: "status", label: "Status" },
                { key: "priority", label: "Priority" },
              ],
              rowsPath: "/results/matches",
            },
          ],
          displayData: {},
          forms: {
            find: {
              purpose: "tasks.preview",
              fields: { search: "q", status: "st", limit: "lim" },
            },
          },
          actions: {
            runFind: {
              name: "tasks.preview",
              formKey: "find",
              resultKey: "matches",
            },
          },
        },
        userA,
      );

      const taskForV1 = await Task.create({
        title: "V1 task",
        priority: "Medium",
        status: "pending",
        categoryId: catA,
      });
      const v1Surface = await interactiveUiService.prepare(
        {
          fallbackText: "Complete",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["doneBtn"],
            },
            {
              id: "doneBtn",
              component: "Button",
              label: "Complete",
              actionKey: "completeTask",
            },
          ],
          displayData: {},
          actions: {
            completeTask: {
              name: "task.complete",
              taskId: String(taskForV1._id),
            },
          },
        },
        userA,
      );

      await ChatTurn.create({
        _id: turnId,
        userId: userA._id,
        conversationId,
        requestId: randomUUID(),
        sequence: 1,
        userInput: "Preview",
        status: "completed",
        mode: "auto",
        executionToken: randomUUID(),
        interactions: [],
        response: storedPreview.spec.fallbackText,
        reply: {
          version: 1,
          blocks: [
            { id: "b-preview", kind: "ui", surface: storedPreview },
            { id: "b-v1", kind: "ui", surface: v1Surface },
          ],
        },
        messages: [],
        activities: [],
        expiresAt: new Date(Date.now() + 60_000),
      });

      const commandUpdateSpy = vi.spyOn(taskCommandService, "update");
      const previewRes = await uiActionService.execute(
        { conversationId, turnId, surfaceId: storedPreview.surfaceId },
        {
          requestId: randomUUID(),
          actionId: storedPreview.actionBindings[0].id,
          values: { q: "Alpha", st: "pending", lim: 5 },
        },
        userA,
      );

      expect(previewRes).toMatchObject({
        outcome: "succeeded",
        kind: "tasks.preview",
        resultKey: "matches",
        rows: [
          {
            title: "Alpha urgent",
            status: "pending",
            priority: "High",
          },
        ],
        pageInfo: {
          pageNo: 1,
          pageSize: 5,
          totalCount: 1,
          totalPage: 1,
        },
      });
      expect(commandUpdateSpy).not.toHaveBeenCalled();
      expect(await McpWriteReceipt.countDocuments()).toBe(0);

      // Rejects baseUpdatedAt on tasks.preview
      await expect(
        uiActionService.execute(
          { conversationId, turnId, surfaceId: storedPreview.surfaceId },
          {
            requestId: randomUUID(),
            actionId: storedPreview.actionBindings[0].id,
            values: { q: "Alpha", st: "pending", lim: 5 },
            baseUpdatedAt: "2026-11-28T01:00:00.000Z",
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 400 });

      // Rejects v2 values payload on v1 task.complete surface
      await expect(
        uiActionService.execute(
          { conversationId, turnId, surfaceId: v1Surface.surfaceId },
          {
            requestId: randomUUID(),
            actionId: v1Surface.actionBindings[0].id,
            values: { q: "Forbidden" },
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("rejects suspended accounts, foreign/deleted targets, unfinished turns, unknown actions, and invalid values while leaving DB state untouched", async () => {
      const ownedTask = await Task.create({
        title: "Protected task",
        priority: "Medium",
        status: "pending",
        categoryId: catA,
      });
      const foreignTask = await Task.create({
        title: "Foreign task",
        priority: "Low",
        status: "pending",
        categoryId: catB,
      });
      const baseUpdatedAt = new Date(ownedTask.updatedAt).toISOString();

      const conversationId = randomUUID();
      const completedTurnId = `turn-${randomUUID()}`;
      const processingTurnId = `turn-${randomUUID()}`;
      await Conversation.create({
        _id: conversationId,
        userId: userA._id,
        title: "Auth & validation matrix",
        sequence: 2,
      });

      const editSpecFor = (taskId: string) => ({
        fallbackText: "Edit task",
        components: [
          {
            id: "root",
            component: "Column" as const,
            gap: "sm" as const,
            children: ["t", "p", "btn"],
          },
          {
            id: "t",
            component: "Input" as const,
            label: "Title",
            formKey: "edit",
            fieldKey: "taskTitle",
          },
          {
            id: "p",
            component: "Select" as const,
            label: "Priority",
            formKey: "edit",
            fieldKey: "taskPriority",
          },
          {
            id: "btn",
            component: "Button" as const,
            label: "Save",
            actionKey: "saveEdit",
          },
        ],
        displayData: {},
        forms: {
          edit: {
            purpose: "task.edit" as const,
            fields: { title: "taskTitle", priority: "taskPriority" },
          },
        },
        actions: {
          saveEdit: {
            name: "task.update" as const,
            taskId,
            formKey: "edit",
          },
        },
      });

      const storedEdit = await formUiService.prepare(
        editSpecFor(String(ownedTask._id)),
        userA,
      );
      const processingEdit = await formUiService.prepare(
        editSpecFor(String(ownedTask._id)),
        userA,
      );

      // Simulate a stored surface whose taskId was forged to foreignTask
      const forgedForeignActionId = randomUUID();
      const forgedForeignSurface = {
        ...structuredClone(storedEdit),
        surfaceId: randomUUID(),
        spec: editSpecFor(String(foreignTask._id)),
        actionBindings: [
          {
            id: forgedForeignActionId,
            key: "saveEdit",
            name: "task.update" as const,
            taskId: String(foreignTask._id),
            formKey: "edit",
          },
        ],
      };

      await ChatTurn.create([
        {
          _id: completedTurnId,
          userId: userA._id,
          conversationId,
          requestId: randomUUID(),
          sequence: 1,
          userInput: "Edit",
          status: "completed",
          mode: "auto",
          executionToken: randomUUID(),
          interactions: [],
          response: "Edit",
          reply: {
            version: 1,
            blocks: [
              { id: "b1", kind: "ui", surface: storedEdit },
              { id: "b2", kind: "ui", surface: forgedForeignSurface },
            ],
          },
          messages: [],
          activities: [],
          expiresAt: new Date(Date.now() + 60_000),
        },
        {
          _id: processingTurnId,
          userId: userA._id,
          conversationId,
          requestId: randomUUID(),
          sequence: 2,
          userInput: "Pending turn",
          status: "processing",
          mode: "auto",
          executionToken: randomUUID(),
          interactions: [],
          response: "Processing",
          reply: {
            version: 1,
            blocks: [{ id: "b3", kind: "ui", surface: processingEdit }],
          },
          messages: [],
          activities: [],
          expiresAt: new Date(Date.now() + 60_000),
        },
      ]);

      const statsBefore = await statService.getStats(userA);
      const location = {
        conversationId,
        turnId: completedTurnId,
        surfaceId: storedEdit.surfaceId,
      };
      const actionId = storedEdit.actionBindings[0].id;

      // Suspended account rejected before mutation
      await expect(
        uiActionService.execute(
          location,
          {
            requestId: randomUUID(),
            actionId,
            values: { taskTitle: "Suspended write", taskPriority: "High" },
            baseUpdatedAt,
          },
          { ...userA, role: "ADMIN", status: "SUSPENDED" } as IUserDocument,
        ),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect((await Task.findById(ownedTask._id))?.title).toBe(
        "Protected task",
      );

      // Unfinished turn rejected
      await expect(
        uiActionService.execute(
          {
            conversationId,
            turnId: processingTurnId,
            surfaceId: processingEdit.surfaceId,
          },
          {
            requestId: randomUUID(),
            actionId: processingEdit.actionBindings[0].id,
            values: { taskTitle: "Early", taskPriority: "High" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 409, code: "UI_ACTION_0004" });

      // Unknown actionId rejected
      await expect(
        uiActionService.execute(
          location,
          {
            requestId: randomUUID(),
            actionId: randomUUID(),
            values: { taskTitle: "Unknown", taskPriority: "High" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 404 });

      // Incomplete, extra, and invalid values rejected with 400
      for (const badValues of [
        { taskTitle: "Only title" },
        { taskTitle: "Good", taskPriority: "High", extra: "bad" },
        { taskTitle: "   ", taskPriority: "High" },
        { taskTitle: "x".repeat(201), taskPriority: "High" },
        { taskTitle: "Good", taskPriority: "Urgent" },
        { taskTitle: 123, taskPriority: "High" },
      ]) {
        await expect(
          uiActionService.execute(
            location,
            {
              requestId: randomUUID(),
              actionId,
              values: badValues as Record<string, string | number>,
              baseUpdatedAt,
            },
            userA,
          ),
        ).rejects.toMatchObject({ statusCode: 400 });
      }

      // Forged foreign task rejected with uniform 404
      await expect(
        uiActionService.execute(
          {
            conversationId,
            turnId: completedTurnId,
            surfaceId: forgedForeignSurface.surfaceId,
          },
          {
            requestId: randomUUID(),
            actionId: forgedForeignActionId,
            values: { taskTitle: "Steal", taskPriority: "High" },
            baseUpdatedAt: new Date(foreignTask.updatedAt).toISOString(),
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 404 });

      // Assert zero receipts, unchanged foreign task, unchanged stats before delete
      expect(await McpWriteReceipt.countDocuments()).toBe(0);
      expect((await Task.findById(foreignTask._id))?.title).toBe(
        "Foreign task",
      );
      const statsBeforeDelete = await statService.getStats(userA);
      expect(statsBeforeDelete.completedTasks).toBe(statsBefore.completedTasks);
      expect(statsBeforeDelete.pendingTasks).toBe(statsBefore.pendingTasks);

      // Deleted target task rejected with 404
      await Task.deleteOne({ _id: ownedTask._id });
      await expect(
        uiActionService.execute(
          location,
          {
            requestId: randomUUID(),
            actionId,
            values: { taskTitle: "Ghost", taskPriority: "High" },
            baseUpdatedAt,
          },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 404 });

      // Still zero receipts and unchanged foreign task after deleted-target rejection
      expect(await McpWriteReceipt.countDocuments()).toBe(0);
      expect((await Task.findById(foreignTask._id))?.title).toBe(
        "Foreign task",
      );
    });

    it("includes saved task.update edits in recentOutcomes while excluding tasks.preview and verifying real DB filter/limit", async () => {
      const t1 = await Task.create({
        title: "Match pending",
        priority: "High",
        status: "pending",
        categoryId: catA,
      });
      const t2 = await Task.create({
        title: "Match given-up",
        priority: "Low",
        status: "given-up",
        categoryId: catA,
      });
      await Task.create({
        title: "Match foreign",
        priority: "High",
        status: "given-up",
        categoryId: catB,
      });

      const conversationId = randomUUID();
      const turnId = `turn-${randomUUID()}`;
      await Conversation.create({
        _id: conversationId,
        userId: userA._id,
        title: "Outcomes & preview query",
        sequence: 1,
      });

      const editSurface = await formUiService.prepare(
        {
          fallbackText: "Edit",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["t", "p", "btn"],
            },
            {
              id: "t",
              component: "Input",
              label: "Title",
              formKey: "edit",
              fieldKey: "taskTitle",
            },
            {
              id: "p",
              component: "Select",
              label: "Priority",
              formKey: "edit",
              fieldKey: "taskPriority",
            },
            {
              id: "btn",
              component: "Button",
              label: "Save",
              actionKey: "saveEdit",
            },
          ],
          displayData: {},
          forms: {
            edit: {
              purpose: "task.edit",
              fields: { title: "taskTitle", priority: "taskPriority" },
            },
          },
          actions: {
            saveEdit: {
              name: "task.update",
              taskId: String(t1._id),
              formKey: "edit",
            },
          },
        },
        userA,
      );

      const previewSurface = await formUiService.prepare(
        {
          fallbackText: "Preview",
          components: [
            {
              id: "root",
              component: "Column",
              gap: "sm",
              children: ["q", "st", "lim", "btn", "tbl"],
            },
            {
              id: "q",
              component: "Input",
              label: "Search",
              formKey: "find",
              fieldKey: "q",
            },
            {
              id: "st",
              component: "Select",
              label: "Status",
              formKey: "find",
              fieldKey: "st",
            },
            {
              id: "lim",
              component: "Slider",
              label: "Limit",
              formKey: "find",
              fieldKey: "lim",
            },
            {
              id: "btn",
              component: "Button",
              label: "Find",
              actionKey: "runFind",
            },
            {
              id: "tbl",
              component: "Table",
              columns: [{ key: "title", label: "Title" }],
              rowsPath: "/results/matches",
            },
          ],
          displayData: {},
          forms: {
            find: {
              purpose: "tasks.preview",
              fields: { search: "q", status: "st", limit: "lim" },
            },
          },
          actions: {
            runFind: {
              name: "tasks.preview",
              formKey: "find",
              resultKey: "matches",
            },
          },
        },
        userA,
      );

      await ChatTurn.create({
        _id: turnId,
        userId: userA._id,
        conversationId,
        requestId: randomUUID(),
        sequence: 1,
        userInput: "Both",
        status: "completed",
        mode: "auto",
        executionToken: randomUUID(),
        interactions: [],
        response: "Both",
        reply: {
          version: 1,
          blocks: [
            { id: "b1", kind: "ui", surface: editSurface },
            { id: "b2", kind: "ui", surface: previewSurface },
          ],
        },
        messages: [],
        activities: [],
        expiresAt: new Date(Date.now() + 60_000),
      });

      const editReqId = randomUUID();
      await uiActionService.execute(
        { conversationId, turnId, surfaceId: editSurface.surfaceId },
        {
          requestId: editReqId,
          actionId: editSurface.actionBindings[0].id,
          values: { taskTitle: "Match edited", taskPriority: "Low" },
          baseUpdatedAt: new Date(t1.updatedAt).toISOString(),
        },
        userA,
      );

      // status: "all" omits status filter -> returns both owned tasks capped by limit
      const allPreview = await uiActionService.execute(
        { conversationId, turnId, surfaceId: previewSurface.surfaceId },
        {
          requestId: randomUUID(),
          actionId: previewSurface.actionBindings[0].id,
          values: { q: "  Match  ", st: "all", lim: 1 },
        },
        userA,
      );
      expect(allPreview).toMatchObject({
        kind: "tasks.preview",
        pageInfo: { pageNo: 1, pageSize: 1, totalCount: 2, totalPage: 2 },
      });
      if ("kind" in allPreview && allPreview.kind === "tasks.preview") {
        expect(allPreview.rows).toHaveLength(1);
      }

      // status: "given-up" returns only userA's given-up task (excludes userB's)
      const givenUpPreview = await uiActionService.execute(
        { conversationId, turnId, surfaceId: previewSurface.surfaceId },
        {
          requestId: randomUUID(),
          actionId: previewSurface.actionBindings[0].id,
          values: { q: "Match", st: "given-up", lim: 10 },
        },
        userA,
      );
      expect(givenUpPreview).toMatchObject({
        kind: "tasks.preview",
        rows: [
          { id: String(t2._id), title: "Match given-up", status: "given-up" },
        ],
        pageInfo: { pageNo: 1, pageSize: 10, totalCount: 1, totalPage: 1 },
      });

      // Invalid preview payloads rejected (missing field, wrong enum, non-int/out-of-range limit)
      for (const badPreview of [
        { q: "", st: "all" },
        { q: "", st: "todo", lim: 10 },
        { q: "", st: "all", lim: 0 },
        { q: "", st: "all", lim: 51 },
        { q: "", st: "all", lim: 2.5 },
      ]) {
        await expect(
          uiActionService.execute(
            { conversationId, turnId, surfaceId: previewSurface.surfaceId },
            {
              requestId: randomUUID(),
              actionId: previewSurface.actionBindings[0].id,
              values: badPreview as Record<string, string | number>,
            },
            userA,
          ),
        ).rejects.toMatchObject({ statusCode: 400 });
      }

      // Only the 1 saved edit produced a receipt and recentOutcome; preview produced none
      expect(await McpWriteReceipt.countDocuments()).toBe(1);
      const outcomes = await uiActionService.recentOutcomes(
        String(userA._id),
        conversationId,
      );
      expect(outcomes).toHaveLength(1);
      expect(outcomes[0]).toMatchObject({
        requestId: editReqId,
        actionId: editSurface.actionBindings[0].id,
        task: { id: String(t1._id), title: "Match edited", priority: "Low" },
      });
    });
  },
);
