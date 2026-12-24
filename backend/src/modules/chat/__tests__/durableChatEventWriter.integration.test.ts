import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ChatTurn from "../streaming/models/ChatTurn.js";
import ChatTurnEvent from "../streaming/models/ChatTurnEvent.js";
import { chatStreamRepository } from "../streaming/repositories/chatStreamRepository.js";
import { recoverInterruptedRuns } from "../streaming/services/chatRunRecoveryService.js";
import { chatStreamBus } from "../streaming/services/chatStreamBus.js";
import { createDurableChatEventWriter } from "../streaming/services/durableChatEventWriter.js";
import {
  claimFor,
  connectChatTestMongo,
  createUserAndConversations,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";

describe.skipIf(!hasChatTestMongo())(
  "durableChatEventWriter MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      await connectChatTestMongo("orbit_durable_writer_test");
    });

    afterAll(async () => {
      await disconnectChatTestMongo();
    });

    it("commits events durably mid-turn before publishCommitted and survives SIGKILL-style recovery", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const { turn } = await claimFor(
        userId,
        conversationId,
        "durable-writer-req-1",
      );
      const turnId = turn._id;
      const executionToken = turn.executionToken;

      chatStreamBus.initLiveTurn(turn);
      const writer = createDurableChatEventWriter(turnId, executionToken, {
        coalesceMs: 0,
      });

      const wakePromise = chatStreamBus.waitForNext(turnId, 2000);
      await writer.enqueueImmediate([
        {
          type: "assistant.delta",
          payload: { messageId: `${turnId}:bot`, text: "Chunk 1 " },
        },
        {
          type: "tool.started",
          payload: { toolCallId: "tc-1", label: "Checking tasks" },
        },
      ]);
      expect(await wakePromise).toBe(true);

      // Events are already durably committed in Mongo before finish
      const committedDocs = await ChatTurnEvent.find({ turnId })
        .sort({ seq: 1 })
        .lean();
      expect(committedDocs.map((d) => [d.seq, d.type])).toEqual([
        [1, "turn.started"],
        [2, "assistant.delta"],
        [3, "tool.started"],
      ]);

      const turnDoc = await ChatTurn.findById(turnId).lean();
      expect(turnDoc?.lastEventSeq).toBe(3);
      expect(turnDoc?.partialResponse).toBe("Chunk 1 ");

      // Simulate hard restart (drop live memory before recovery)
      chatStreamBus.finishLiveTurn(turnId);

      const recovered = await recoverInterruptedRuns("restart-test-1");
      expect(recovered).toBe(1);

      const replayed = await chatStreamRepository.readEvents(
        userId,
        conversationId,
        turnId,
        0,
      );
      expect(replayed.map((e) => [e.data.seq, e.event])).toEqual([
        [1, "turn.started"],
        [2, "assistant.delta"],
        [3, "tool.started"],
        [4, "turn.finished"],
      ]);
    });

    it("rejects stale executionToken lease failures without publishing live events and recovers safely after partial transfer", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const { turn } = await claimFor(
        userId,
        conversationId,
        "durable-writer-req-lease-partial",
      );
      const turnId = turn._id;

      chatStreamBus.initLiveTurn(turn);
      const validWriter = createDurableChatEventWriter(
        turnId,
        turn.executionToken,
        { coalesceMs: 0 },
      );

      // Commit one complete block first, then emit a partial reply.part (no reply.block.committed)
      await validWriter.enqueueImmediate(
        [
          {
            type: "reply.block.committed",
            payload: {
              blockId: "blk-good-1",
              kind: "text",
              revision: 1,
              sha256: "a".repeat(64),
              inline: true,
              block: {
                id: "blk-good-1",
                kind: "text",
                text: "Committed prefix",
              },
            },
          },
          {
            type: "reply.part",
            payload: {
              transferId: "11111111-1111-4111-8111-111111111111",
              blockId: "blk-partial-2",
              revision: 2,
              partIndex: 0,
              totalParts: 2,
              chunk: "dGVzdC1wYXJ0",
            },
          },
        ],
        {
          reply: {
            version: 1,
            blocks: [
              { id: "blk-good-1", kind: "text", text: "Committed prefix" },
            ],
          },
          replyRevision: 1,
        },
      );

      // Stale executionToken lease writer must fail DB guard and NOT publish uncommitted live events
      const staleWriter = createDurableChatEventWriter(
        turnId,
        `${turn.executionToken}-stale`,
        { coalesceMs: 0 },
      );
      await expect(
        staleWriter.enqueueImmediate([
          {
            type: "assistant.delta",
            payload: { messageId: `${turnId}:bot`, text: "Uncommitted leak" },
          },
        ]),
      ).rejects.toThrow();

      // Simulate abrupt stop mid-transfer and run recovery
      chatStreamBus.finishLiveTurn(turnId);
      const recovered = await recoverInterruptedRuns("restart-test-partial");
      expect(recovered).toBe(1);

      const snap = await chatStreamRepository.getSnapshot(
        userId,
        conversationId,
        turnId,
      );
      expect(snap?.status).toBe("interrupted");
      expect(snap?.replyRevision).toBe(1);
      expect(snap?.reply?.blocks).toEqual([
        { id: "blk-good-1", kind: "text", text: "Committed prefix" },
      ]);
    });
  },
);
