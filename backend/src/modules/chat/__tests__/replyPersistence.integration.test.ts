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
import { wireModules } from "../../../bootstrap.js";
import Category from "../../categories/category.model.js";
import ChatTurn from "../streaming/models/ChatTurn.js";
import Conversation from "../conversations/models/conversation.model.js";
import Stat from "../../stats/stat.model.js";
import Task from "../../tasks/task.model.js";
import User from "../../users/user.model.js";
import { chatStreamRepository } from "../streaming/repositories/chatStreamRepository.js";
import { chatTurnRepository } from "../streaming/repositories/chatTurnRepository.js";
import { McpWriteReceipt } from "../../tasks/taskCommand.repository.js";
import type { IUserDocument } from "../../users/index.js";
import type { StoredReply } from "../types/IReplyBlock.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../a2ui/index.js";
import { interactiveUiService } from "../../a2ui/index.js";
import { uiActionService } from "../../a2ui/index.js";
import { conversationService } from "../conversations/services/conversationService.js";

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const dbName = `orbit_reply_persist_test_${process.pid}_${Date.now()}`;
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
  "replyPersistence MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      wireModules();
      if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri)) {
        throw new Error("Use a disposable loopback MongoDB URI ending in /");
      }
      await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 5000 });
      const now = new Date();
      await User.collection.insertMany(
        [userA, userB].map((u, i) => ({
          _id: u._id,
          role: u.role,
          status: "ACTIVE",
          sessionVersion: 0,
          accessRevision: 0,
          name: `reply-persist-${i}`,
          email: `reply-persist-${i}@example.test`,
          createdAt: now,
          updatedAt: now,
        })),
      );
      await Category.create([
        { _id: catA, userId: userA._id, name: "Uncategorized" },
        { _id: catB, userId: userB._id, name: "Uncategorized" },
      ]);
      await Promise.all([
        Task.init(),
        Stat.init(),
        Conversation.init(),
        ChatTurn.init(),
        McpWriteReceipt.init(),
      ]);
    });

    beforeEach(() => {
      vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
      vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
      vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
      vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "true");
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    afterAll(async () => {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });

    it("persists a text/two-surface reply via checkpoint & finish, projects it identically in history and snapshot, and dispatches actions on the second surface", async () => {
      const task1 = await Task.create({
        title: "First task",
        categoryId: catA,
        status: "in-progress",
      });
      const task2 = await Task.create({
        title: "Second task",
        categoryId: catA,
        status: "in-progress",
      });

      const surface1 = await interactiveUiService.prepare(
        {
          fallbackText: "Complete first task",
          components: [
            {
              id: "root",
              component: "Button",
              label: "Complete first",
              actionKey: "completeFirst",
            },
          ],
          displayData: {},
          actions: {
            completeFirst: { name: "task.complete", taskId: String(task1._id) },
          },
        },
        userA,
      );

      const surface2 = await interactiveUiService.prepare(
        {
          fallbackText: "Complete second task",
          components: [
            {
              id: "root",
              component: "Button",
              label: "Complete second",
              actionKey: "completeSecond",
            },
          ],
          displayData: {},
          actions: {
            completeSecond: {
              name: "task.complete",
              taskId: String(task2._id),
            },
          },
        },
        userA,
      );

      const conversationId = randomUUID();
      await Conversation.create({
        _id: conversationId,
        userId: userA._id,
        title: "Multi-surface reply",
        sequence: 0,
      });

      const requestId = randomUUID();
      const { turn } = await chatTurnRepository.claim(
        String(userA._id),
        conversationId,
        requestId,
        "Show two interactive blocks",
        "auto",
      );

      const storedReply: StoredReply = {
        version: 1,
        blocks: [
          { id: "blk-1", kind: "text", text: "Overview" },
          { id: "blk-2", kind: "ui", surface: surface1 },
          { id: "blk-3", kind: "text", text: "Second section" },
          { id: "blk-4", kind: "ui", surface: surface2 },
          { id: "blk-5", kind: "text", text: "Closing" },
        ],
      };
      const replyEmissions = {
        "round-1": "blk-1",
        "call-1": "blk-2",
        "round-2": "blk-3",
        "call-2": "blk-4",
        "round-3": "blk-5",
      };

      await chatTurnRepository.checkpoint(
        turn._id,
        [{ role: "user", content: "Show two interactive blocks" }],
        turn.executionToken,
        [],
        [],
        storedReply,
        replyEmissions,
      );

      await chatTurnRepository.finish(
        turn._id,
        "Overview\n\nClosing",
        "completed",
        turn.executionToken,
        undefined,
        [],
        null,
        storedReply,
        replyEmissions,
      );

      const history = await conversationService.get(
        String(userA._id),
        conversationId,
      );
      const botMsg = history?.messages.find(
        (m) => m.id === `${turn._id}:bot`,
      ) as
        | {
            id: string;
            turnStatus?: string;
            reply?: { blocks: Array<{ id: string }> };
            surface?: unknown;
          }
        | undefined;
      expect(botMsg?.reply?.blocks.map((b) => b.id)).toEqual([
        "blk-1",
        "blk-2",
        "blk-3",
        "blk-4",
        "blk-5",
      ]);
      expect(botMsg?.surface).toBeUndefined();

      const snapshot = await chatStreamRepository.getSnapshot(
        String(userA._id),
        conversationId,
        turn._id,
      );
      expect(snapshot.result?.reply).toEqual(botMsg?.reply);

      const binding2 = surface2.actionBindings[0];
      const outcome = await uiActionService.execute(
        {
          conversationId,
          turnId: turn._id,
          surfaceId: surface2.surfaceId,
        },
        { requestId: randomUUID(), actionId: binding2.id },
        userA,
      );
      expect(outcome.task.id).toBe(String(task2._id));
      expect(outcome.task.status).toBe("completed");

      // Wrong surfaceId or foreign user rejected
      await expect(
        uiActionService.execute(
          {
            conversationId,
            turnId: turn._id,
            surfaceId: randomUUID(),
          },
          { requestId: randomUUID(), actionId: binding2.id },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 404 });

      await expect(
        uiActionService.execute(
          {
            conversationId,
            turnId: turn._id,
            surfaceId: surface2.surfaceId,
          },
          { requestId: randomUUID(), actionId: binding2.id },
          userB,
        ),
      ).rejects.toMatchObject({ statusCode: 404 });
    });

    it("retains valid block prefix on interrupted finalization while blocking action execution", async () => {
      const task = await Task.create({
        title: "Interrupted task",
        categoryId: catA,
        status: "in-progress",
      });
      const surface = await interactiveUiService.prepare(
        {
          fallbackText: "Complete interrupted task",
          components: [
            {
              id: "root",
              component: "Button",
              label: "Complete",
              actionKey: "finish",
            },
          ],
          displayData: {},
          actions: {
            finish: { name: "task.complete", taskId: String(task._id) },
          },
        },
        userA,
      );

      const conversationId = randomUUID();
      await Conversation.create({
        _id: conversationId,
        userId: userA._id,
        title: "Interrupted reply",
        sequence: 0,
      });
      const { turn } = await chatTurnRepository.claim(
        String(userA._id),
        conversationId,
        randomUUID(),
        "Interrupt mid-reply",
        "auto",
      );

      const prefixReply: StoredReply = {
        version: 1,
        blocks: [
          { id: "blk-1", kind: "text", text: "Valid prefix" },
          { id: "blk-2", kind: "ui", surface },
        ],
      };

      await chatTurnRepository.checkpoint(
        turn._id,
        [{ role: "user", content: "Interrupt mid-reply" }],
        turn.executionToken,
        [],
        [],
        prefixReply,
        { r1: "blk-1", c1: "blk-2" },
      );

      await chatStreamRepository.finish(turn._id, turn.executionToken, {
        status: "interrupted",
        terminalReason: "process_shutdown",
        result: {
          turnId: turn._id,
          conversationId,
          status: "interrupted",
          response: "Valid prefix",
          terminalReason: "process_shutdown",
        },
      });

      const history = await conversationService.get(
        String(userA._id),
        conversationId,
      );
      const botMsg = history?.messages.find(
        (m) => m.id === `${turn._id}:bot`,
      ) as
        | {
            id: string;
            turnStatus?: string;
            reply?: { blocks: Array<{ id: string }> };
          }
        | undefined;
      expect(botMsg?.turnStatus).toBe("interrupted");
      expect(botMsg?.reply?.blocks).toHaveLength(2);

      // Action execution remains blocked because turn is not completed
      await expect(
        uiActionService.execute(
          {
            conversationId,
            turnId: turn._id,
            surfaceId: surface.surfaceId,
          },
          { requestId: randomUUID(), actionId: surface.actionBindings[0].id },
          userA,
        ),
      ).rejects.toMatchObject({ statusCode: 409 });

      // Even a readonly block + missing proposal in DB preserves siblings
      const readonlyReply: StoredReply = {
        version: 1,
        blocks: [
          {
            id: "ro-1",
            kind: "ui",
            surface: {
              catalogId: UI_COMPOSITION_CATALOG_ID,
              surfaceId: randomUUID(),
              spec: {
                fallbackText: "Readonly card",
                components: [
                  {
                    id: "root",
                    component: "Text",
                    value: { literal: "Hello" },
                    emphasis: "normal",
                  },
                ],
                displayData: {},
              },
            },
          },
        ],
      };
      await ChatTurn.updateOne(
        { _id: turn._id },
        { $set: { reply: readonlyReply } },
      );
      const snapshot = await chatStreamRepository.getSnapshot(
        String(userA._id),
        conversationId,
        turn._id,
      );
      expect(snapshot.result?.reply?.blocks).toHaveLength(1);
    });
  },
);
