import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { chatStreamBus } from "../streaming/services/chatStreamBus.js";
import TaskProposal from "../../a2ui/models/TaskProposal.js";
import ChatTurn from "../streaming/models/ChatTurn.js";
import ChatTurnEvent from "../streaming/models/ChatTurnEvent.js";
import {
  chatStreamRepository,
  _setChatStreamLimitsForTest,
} from "../streaming/repositories/chatStreamRepository.js";
import { createDurableChatEventWriter } from "../streaming/services/durableChatEventWriter.js";
import { commitReplyBlock } from "../reply/services/replyTransferService.js";
import {
  claimFor,
  connectChatTestMongo,
  createUserAndConversations,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";

describe.skipIf(!hasChatTestMongo())(
  "replyTransferService MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      await connectChatTestMongo("orbit_reply_transfer_test");
    });

    afterAll(async () => {
      await disconnectChatTestMongo();
    });

    it("rolls back canonical blocks and cursor without publication when event insertion fails", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const { turn } = await claimFor(
        userId,
        conversationIds[0],
        "failed-block-commit",
      );
      chatStreamBus.initLiveTurn(turn);
      const publish = vi.spyOn(chatStreamBus, "publishCommitted");
      const insert = vi
        .spyOn(ChatTurnEvent, "insertMany")
        .mockRejectedValueOnce(new Error("database unavailable"));
      try {
        await expect(
          commitReplyBlock({
            writer: createDurableChatEventWriter(turn._id, turn.executionToken),
            storedBlock: {
              id: "uncommitted",
              kind: "text",
              revision: 1,
              text: "never published",
            },
            currentReply: { version: 1, blocks: [] },
            currentEmissions: {},
            nextRevision: 1,
          }),
        ).rejects.toThrow("database unavailable");
        expect(publish).not.toHaveBeenCalled();
        const snapshot = await chatStreamRepository.getSnapshot(
          userId,
          conversationIds[0],
          turn._id,
        );
        expect(snapshot.lastEventSeq).toBe(1);
        expect(snapshot.reply?.blocks ?? []).toEqual([]);
      } finally {
        publish.mockRestore();
        insert.mockRestore();
        chatStreamBus.finishLiveTurn(turn._id);
      }
    });
    it("reserves the last event slot for a terminal outcome when event budget is exhausted", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const { turn } = await claimFor(
        userId,
        conversationIds[0],
        "event-budget",
      );
      _setChatStreamLimitsForTest({ maxEventCount: 3 });
      try {
        await chatStreamRepository.appendBatch(turn._id, turn.executionToken, [
          {
            type: "assistant.delta",
            payload: { messageId: "m", text: "safe" },
          },
        ]);
        await expect(
          chatStreamRepository.appendBatch(turn._id, turn.executionToken, [
            {
              type: "assistant.delta",
              payload: { messageId: "m", text: "overflow" },
            },
          ]),
        ).rejects.toThrow();
        await chatStreamRepository.requestStop(
          userId,
          conversationIds[0],
          turn._id,
          "user",
        );
        await chatStreamRepository.finish(turn._id, turn.executionToken, {
          status: "cancelled",
          result: {
            conversationId: conversationIds[0],
            status: "cancelled",
            response: "safe",
          },
        });
        expect(await ChatTurnEvent.countDocuments({ turnId: turn._id })).toBe(
          3,
        );
        expect(
          (
            await ChatTurnEvent.findOne({
              turnId: turn._id,
              type: "turn.finished",
            }).lean()
          )?.seq,
        ).toBe(3);
      } finally {
        _setChatStreamLimitsForTest();
      }
    });
    it("does not overlay a newer live cursor onto an older canonical snapshot", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const { turn } = await claimFor(
        userId,
        conversationIds[0],
        "snapshot-race",
      );
      await ChatTurn.updateOne(
        { _id: turn._id },
        { $set: { reply: { version: 1, blocks: [] } } },
      );
      chatStreamBus.initLiveTurn(turn);
      const find = vi.spyOn(TaskProposal, "find").mockReturnValueOnce({
        lean: async () => {
          await commitReplyBlock({
            writer: createDurableChatEventWriter(turn._id, turn.executionToken),
            storedBlock: {
              id: "racing-block",
              kind: "text",
              revision: 1,
              text: "committed during snapshot",
            },
            currentReply: { version: 1, blocks: [] },
            currentEmissions: {},
            nextRevision: 1,
          });
          return [];
        },
      } as never);
      try {
        const snapshot = await chatStreamRepository.getSnapshot(
          userId,
          conversationIds[0],
          turn._id,
        );
        expect(snapshot.reply?.blocks).toHaveLength(0);
        expect(snapshot.lastEventSeq).toBe(1);
        const fresh = await chatStreamRepository.getSnapshot(
          userId,
          conversationIds[0],
          turn._id,
        );
        expect(fresh.reply?.blocks).toHaveLength(1);
        expect(fresh.lastEventSeq).toBeGreaterThan(1);
      } finally {
        find.mockRestore();
        chatStreamBus.finishLiveTurn(turn._id);
      }
    });
    it("publishes the persisted cancellation when stop wins a racing completion", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const { turn } = await claimFor(
        userId,
        conversationIds[0],
        "racing-stop",
      );
      chatStreamBus.initLiveTurn(turn);
      await chatStreamRepository.requestStop(
        userId,
        conversationIds[0],
        turn._id,
        "user",
      );
      const published = vi.spyOn(chatStreamBus, "publishCommitted");
      try {
        await chatStreamRepository.finish(turn._id, turn.executionToken, {
          status: "completed",
          result: {
            conversationId: conversationIds[0],
            status: "completed",
            response: "done",
          },
        });
        const stored = await ChatTurnEvent.findOne({
          turnId: turn._id,
          type: "turn.finished",
        }).lean();
        const last = published.mock.calls.at(-1)![1];
        const event = Array.isArray(last) ? last.at(-1)! : last;
        expect(event.data.payload).toEqual(stored?.payload);
        expect(event.data.payload).toMatchObject({ status: "cancelled" });
        await chatStreamRepository.finish(turn._id, turn.executionToken, {
          status: "failed",
          result: {
            conversationId: conversationIds[0],
            status: "failed",
            response: "stale",
          },
        });
        const replay = published.mock.calls.at(-1)![1];
        expect(
          (Array.isArray(replay) ? replay.at(-1)! : replay).data.payload,
        ).toEqual(stored?.payload);
      } finally {
        published.mockRestore();
        chatStreamBus.finishLiveTurn(turn._id);
      }
    });
    it("bounds terminal events for large legacy replies while retaining the full authenticated snapshot", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const { turn } = await claimFor(
        userId,
        conversationIds[0],
        "large-legacy",
      );
      const response = "legacy 📚 ".repeat(4000);
      await chatStreamRepository.finish(turn._id, turn.executionToken, {
        status: "completed",
        result: {
          conversationId: conversationIds[0],
          status: "completed",
          response,
        },
      });
      const finished = await ChatTurnEvent.findOne({
        turnId: turn._id,
        type: "turn.finished",
      }).lean();
      expect(
        Buffer.byteLength(JSON.stringify(finished?.payload)),
      ).toBeLessThanOrEqual(16384);
      expect(finished?.payload).toMatchObject({
        resultRef: { turnId: turn._id },
      });
      const snapshot = await chatStreamRepository.getSnapshot(
        userId,
        conversationIds[0],
        turn._id,
      );
      expect(snapshot.result?.response).toBe(response);
    });
    it("rejects cumulative transfer overflow without changing the durable cursor", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const { turn } = await claimFor(
        userId,
        conversationIds[0],
        "transfer-budget",
      );
      await ChatTurn.updateOne(
        { _id: turn._id },
        { $set: { replyTransferBytes: 4 * 1024 * 1024 } },
      );
      await expect(
        chatStreamRepository.appendBatch(turn._id, turn.executionToken, [
          {
            type: "reply.part",
            payload: {
              transferId: "11111111-1111-4111-8111-111111111111",
              blockId: "b",
              revision: 1,
              partIndex: 0,
              totalParts: 1,
              chunk: "YQ==",
            },
          },
        ]),
      ).rejects.toThrow();
      const snapshot = await chatStreamRepository.getSnapshot(
        userId,
        conversationIds[0],
        turn._id,
      );
      expect(snapshot.lastEventSeq).toBe(1);
    });
    it("commits reply.part chunks and reply.block.committed atomically with ChatTurn.reply and revision", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const { turn } = await claimFor(
        userId,
        conversationId,
        "reply-transfer-req-1",
      );

      const writer = createDurableChatEventWriter(
        turn._id,
        turn.executionToken,
      );

      const largeText = "Z".repeat(22 * 1024);
      const res = await commitReplyBlock({
        writer,
        storedBlock: {
          id: "blk-chunked-1",
          kind: "text",
          text: largeText,
          sourceMessageId: `${turn._id}:bot`,
        },
        toolCallId: "emit-1",
        currentReply: { version: 1, blocks: [] },
        currentEmissions: {},
        nextRevision: 1,
      });

      expect(res.reply.blocks).toHaveLength(1);
      expect(res.revision).toBe(1);

      const turnDoc = await ChatTurn.findById(turn._id).lean();
      expect(turnDoc?.replyRevision).toBe(1);
      expect(turnDoc?.reply?.blocks).toHaveLength(1);

      const events = await ChatTurnEvent.find({ turnId: turn._id })
        .sort({ seq: 1 })
        .lean();
      const transferEvents = events.filter(
        (e) => e.type === "reply.part" || e.type === "reply.block.committed",
      );
      expect(transferEvents.length).toBeGreaterThan(2);
      expect(transferEvents.at(-1)?.type).toBe("reply.block.committed");

      const snap = await chatStreamRepository.getSnapshot(
        userId,
        conversationId,
        turn._id,
      );
      expect(snap.replyRevision).toBe(1);
    });
  },
);
