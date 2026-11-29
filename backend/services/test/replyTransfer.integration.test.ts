import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ChatTurn from "../../models/ChatTurn.js";
import ChatTurnEvent from "../../models/ChatTurnEvent.js";
import { chatStreamRepository } from "../../repositories/chatStreamRepository.js";
import { createDurableChatEventWriter } from "../durableChatEventWriter.js";
import { commitReplyBlock } from "../replyTransferService.js";
import {
  claimFor,
  connectChatTestMongo,
  createUserAndConversations,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "../../test/helpers/chatMongo.js";

describe.skipIf(!hasChatTestMongo())(
  "replyTransferService MongoDB replica-set integration",
  () => {
    beforeAll(async () => {
      await connectChatTestMongo("orbit_reply_transfer_test");
    });

    afterAll(async () => {
      await disconnectChatTestMongo();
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
