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
import Category from "../../models/Category.js";
import ChatTurn from "../../models/ChatTurn.js";
import Conversation from "../../models/Conversation.js";
import Task from "../../models/Task.js";
import User from "../../models/User.js";
import { McpWriteReceipt } from "../../repositories/taskCommandRepository.js";
import type { IUserDocument } from "../../types/IUser.js";
import { formUiService } from "../A2UI/formUiService.js";
import { interactiveUiService } from "../A2UI/interactiveUiService.js";
import { uiActionService } from "../A2UI/uiActionService.js";
import { taskCommandService } from "../taskCommandService.js";

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const dbName = `orbit_form_action_test_${process.pid}_${Date.now()}`;
const oid = () => new mongoose.Types.ObjectId();
const userA = { _id: oid(), role: "USER" } as IUserDocument;
const userB = { _id: oid(), role: "USER" } as IUserDocument;
const catA = oid();
const catB = oid();

describe.skipIf(!uri)(
  "formActionService MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri)) {
        throw new Error("Use a disposable loopback MongoDB URI ending in /");
      }
      await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
      await User.collection.insertMany(
        [userA, userB].map((u, i) => ({
          _id: u._id,
          role: u.role,
          name: `form-action-${i}`,
          email: `form-action-${i}@example.com`,
          password: "hash",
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
  },
);
