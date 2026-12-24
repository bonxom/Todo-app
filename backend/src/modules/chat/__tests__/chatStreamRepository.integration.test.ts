import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import ChatRunSlot from "../streaming/models/ChatRunSlot.js";
import ChatTurn from "../streaming/models/ChatTurn.js";
import ChatTurnEvent from "../streaming/models/ChatTurnEvent.js";
import Conversation from "../conversations/models/conversation.model.js";
import {
  chatStreamRepository,
  _setChatStreamLimitsForTest,
} from "../streaming/repositories/chatStreamRepository.js";
import { chatTurnRepository } from "../streaming/repositories/chatTurnRepository.js";
import {
  connectChatTestMongo,
  disconnectChatTestMongo,
  createUserAndConversations,
  claimFor,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";

describe.skipIf(!hasChatTestMongo())(
  "chatStreamRepository and admission integration",
  () => {
    beforeAll(async () => {
      await connectChatTestMongo("orbit_stream_repo_test");
    });

    afterAll(async () => {
      _setChatStreamLimitsForTest();
      await disconnectChatTestMongo();
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("admits only three concurrent conversations for one user", async () => {
      const { userId, conversationIds } = await createUserAndConversations(4);
      const outcomes = await Promise.allSettled(
        conversationIds.map((id, n) => claimFor(userId, id, `request-${n}`)),
      );

      const fulfilled = outcomes.filter((r) => r.status === "fulfilled");
      const rejected = outcomes.filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(3);
      expect(rejected).toHaveLength(1);

      const rejectedReason = (rejected[0] as PromiseRejectedResult).reason;
      expect(rejectedReason).toBeInstanceOf(AppError);
      expect((rejectedReason as AppError).statusCode).toBe(429);
      expect((rejectedReason as AppError).code).toBe(
        AI_ERROR.CHAT_CONCURRENCY_LIMIT.code,
      );

      expect(await ChatRunSlot.countDocuments({ userId })).toBe(3);
    });

    it("allows a second user their own independent 3 concurrency slots", async () => {
      const user1 = await createUserAndConversations(3, 1);
      const user2 = await createUserAndConversations(3, 2);

      const claims1 = await Promise.all(
        user1.conversationIds.map((id, n) =>
          claimFor(user1.userId, id, `u1-req-${n}`),
        ),
      );
      const claims2 = await Promise.all(
        user2.conversationIds.map((id, n) =>
          claimFor(user2.userId, id, `u2-req-${n}`),
        ),
      );

      expect(claims1).toHaveLength(3);
      expect(claims2).toHaveLength(3);
      expect(await ChatRunSlot.countDocuments({ userId: user1.userId })).toBe(
        3,
      );
      expect(await ChatRunSlot.countDocuments({ userId: user2.userId })).toBe(
        3,
      );
    });

    it("rejects concurrent claims on the same conversation with CONVERSATION_BUSY", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const convId = conversationIds[0];

      const outcomes = await Promise.allSettled([
        claimFor(userId, convId, "race-req-1"),
        claimFor(userId, convId, "race-req-2"),
      ]);

      const fulfilled = outcomes.filter((r) => r.status === "fulfilled");
      const rejected = outcomes.filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      const err = (rejected[0] as PromiseRejectedResult).reason;
      expect((err as AppError).statusCode).toBe(409);
      expect((err as AppError).code).toBe(AI_ERROR.CONVERSATION_BUSY.code);
    });

    it("deduplicates requests with same requestId and payload without leaking slots", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const convId = conversationIds[0];

      const first = await claimFor(userId, convId, "idempotent-req-1", {
        userInput: "Xin chào",
      });
      expect(first.claimed).toBe(true);

      const second = await claimFor(userId, convId, "idempotent-req-1", {
        userInput: "Xin chào",
      });
      expect(second.claimed).toBe(false);
      expect(second.turn._id).toBe(first.turn._id);

      expect(await ChatRunSlot.countDocuments({ userId })).toBe(1);
    });

    it("rejects conflicting payload for same requestId with CHAT_REQUEST_CONFLICT", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const convId = conversationIds[0];

      await claimFor(userId, convId, "conflict-req-1", {
        userInput: "Original text",
      });

      await expect(
        claimFor(userId, convId, "conflict-req-1", {
          userInput: "Changed text",
        }),
      ).rejects.toThrowError();
    });

    it("enforces owner isolation on getSnapshot and readEvents", async () => {
      const user1 = await createUserAndConversations(1, 10);
      const user2 = await createUserAndConversations(1, 20);

      const claim = await claimFor(
        user1.userId,
        user1.conversationIds[0],
        "owner-test-req",
      );
      const turnId = claim.turn._id;

      // user1 can read
      const snapshot1 = await chatStreamRepository.getSnapshot(
        user1.userId,
        user1.conversationIds[0],
        turnId,
      );
      expect(snapshot1.turnId).toBe(turnId);

      // user2 cannot read
      await expect(
        chatStreamRepository.getSnapshot(
          user2.userId,
          user1.conversationIds[0],
          turnId,
        ),
      ).rejects.toThrow(AppError);

      await expect(
        chatStreamRepository.readEvents(
          user2.userId,
          user1.conversationIds[0],
          turnId,
          0,
          50,
        ),
      ).rejects.toThrow(AppError);
    });

    it("creates initial turn.started event on claim with seq 1", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const claim = await claimFor(
        userId,
        conversationIds[0],
        "start-event-req",
      );
      const turnId = claim.turn._id;

      const events = await chatStreamRepository.readEvents(
        userId,
        conversationIds[0],
        turnId,
        0,
        10,
      );
      expect(events).toHaveLength(1);
      expect(events[0].id).toBe("1");
      expect(events[0].event).toBe("turn.started");
      expect(events[0].data.seq).toBe(1);
      expect(events[0].data.payload).toHaveProperty("deadlineAt");
    });

    it("appends delta, tool progress and enforces atomic seq and snapshot", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const claim = await claimFor(
        userId,
        conversationIds[0],
        "append-flow-req",
      );
      const turnId = claim.turn._id;
      const token = claim.turn.executionToken;

      // Append text delta 1
      const ev2 = await chatStreamRepository.append(turnId, token, {
        type: "assistant.delta",
        payload: { messageId: `${turnId}:bot`, text: "Chào " },
      });
      expect(ev2.data.seq).toBe(2);

      // Append text delta 2
      const ev3 = await chatStreamRepository.append(turnId, token, {
        type: "assistant.delta",
        payload: { messageId: `${turnId}:bot`, text: "bạn!" },
      });
      expect(ev3.data.seq).toBe(3);

      // Append tool started
      const ev4 = await chatStreamRepository.append(turnId, token, {
        type: "tool.started",
        payload: { toolCallId: "call-1", label: "Đang tìm kiếm tác vụ" },
      });
      expect(ev4.data.seq).toBe(4);

      // Append tool finished
      const ev5 = await chatStreamRepository.append(turnId, token, {
        type: "tool.finished",
        payload: {
          toolCallId: "call-1",
          status: "succeeded",
          summary: "Tìm thấy 3 tác vụ",
        },
      });
      expect(ev5.data.seq).toBe(5);

      // Verify snapshot
      const snapshot = await chatStreamRepository.getSnapshot(
        userId,
        conversationIds[0],
        turnId,
      );
      expect(snapshot.lastEventSeq).toBe(5);
      expect(snapshot.partialResponse).toBe("Chào bạn!");
      expect(snapshot.toolProgress).toHaveLength(1);
      expect(snapshot.toolProgress[0]).toMatchObject({
        toolCallId: "call-1",
        label: "Đang tìm kiếm tác vụ",
        status: "succeeded",
        summary: "Tìm thấy 3 tác vụ",
        order: 4,
      });

      // Public snapshot projection must not contain executionToken or messages
      expect(
        (snapshot as unknown as Record<string, unknown>).executionToken,
      ).toBeUndefined();
      expect(
        (snapshot as unknown as Record<string, unknown>).messages,
      ).toBeUndefined();
    });

    it("enforces output limit on text, payload size and event count via test limits", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const claim = await claimFor(userId, conversationIds[0], "limits-req");
      const turnId = claim.turn._id;
      const token = claim.turn.executionToken;

      // Test payload size limit
      _setChatStreamLimitsForTest({ maxPayloadBytes: 50 });
      await expect(
        chatStreamRepository.append(turnId, token, {
          type: "assistant.delta",
          payload: {
            messageId: "m1",
            text: "A very long message payload that exceeds fifty bytes definitely",
          },
        }),
      ).rejects.toThrow(AppError);

      // Test text accumulation limit
      _setChatStreamLimitsForTest({ maxTextBytes: 20, maxPayloadBytes: 1000 });
      await chatStreamRepository.append(turnId, token, {
        type: "assistant.delta",
        payload: { messageId: "m2", text: "123456789012345" },
      });
      await expect(
        chatStreamRepository.append(turnId, token, {
          type: "assistant.delta",
          payload: { messageId: "m2", text: "1234567890" },
        }),
      ).rejects.toThrow(AppError);

      // Test event count limit
      _setChatStreamLimitsForTest({ maxEventCount: 2 });
      await expect(
        chatStreamRepository.append(turnId, token, {
          type: "tool.started",
          payload: { toolCallId: "c2", label: "Over limit" },
        }),
      ).rejects.toThrow(AppError);

      _setChatStreamLimitsForTest(); // reset
    });

    it("handles requestStop idempotently and transitions processing to stopping", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const claim = await claimFor(userId, conversationIds[0], "stop-test-req");
      const turnId = claim.turn._id;

      const stop1 = await chatStreamRepository.requestStop(
        userId,
        conversationIds[0],
        turnId,
        "user",
      );
      expect(stop1.status).toBe("stopping");

      const stop2 = await chatStreamRepository.requestStop(
        userId,
        conversationIds[0],
        turnId,
        "user",
      );
      expect(stop2.status).toBe("stopping");
      expect(stop2.lastEventSeq).toBe(stop1.lastEventSeq);

      const events = await chatStreamRepository.readEvents(
        userId,
        conversationIds[0],
        turnId,
        0,
        10,
      );
      const stopEvents = events.filter((e) => e.event === "turn.stopping");
      expect(stopEvents).toHaveLength(1);
      expect(stopEvents[0].data.payload).toEqual({ reason: "user" });
    });

    it("finishes a turn, appends terminal event, releases slot and conversation lock", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const claim = await claimFor(
        userId,
        conversationIds[0],
        "finish-test-req",
      );
      const turnId = claim.turn._id;
      const token = claim.turn.executionToken;

      expect(await ChatRunSlot.countDocuments({ userId })).toBe(1);
      expect(
        (await Conversation.findById(conversationIds[0]))?.activeTurn,
      ).toBe(turnId);

      const snapshot = await chatStreamRepository.finish(turnId, token, {
        status: "completed",
        result: {
          turnId,
          conversationId: conversationIds[0],
          status: "completed",
          mode: "auto",
          response: "Tất cả đã hoàn thành.",
        },
      });

      expect(snapshot.status).toBe("completed");
      expect(snapshot.result?.response).toBe("Tất cả đã hoàn thành.");

      // Slot released
      expect(await ChatRunSlot.countDocuments({ userId })).toBe(0);

      // Conversation unlocked
      const conv = await Conversation.findById(conversationIds[0]);
      expect(conv?.activeTurn).toBeNull();
      expect(conv?.busyUntil).toBeNull();

      // Terminal event turn.finished present
      const events = await chatStreamRepository.readEvents(
        userId,
        conversationIds[0],
        turnId,
        0,
        10,
      );
      const finishedEvents = events.filter((e) => e.event === "turn.finished");
      expect(finishedEvents).toHaveLength(1);
      expect(finishedEvents[0].data.payload).toMatchObject({
        status: "completed",
      });

      // Calling finish again is idempotent
      const rerun = await chatStreamRepository.finish(turnId, token, {
        status: "completed",
        result: {
          turnId,
          conversationId: conversationIds[0],
          status: "completed",
          mode: "auto",
          response: "Tất cả đã hoàn thành.",
        },
      });
      expect(rerun.status).toBe("completed");
      const eventsAfter = await chatStreamRepository.readEvents(
        userId,
        conversationIds[0],
        turnId,
        0,
        10,
      );
      expect(
        eventsAfter.filter((e) => e.event === "turn.finished"),
      ).toHaveLength(1);
    });

    it("keeps max-size Unicode suggestedReplies alongside resultRef under 16 KiB event payload limit", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      const { userId, conversationIds } = await createUserAndConversations(1);
      const claim = await claimFor(
        userId,
        conversationIds[0],
        "resultref-max-unicode-req",
      );
      const turnId = claim.turn._id;
      const token = claim.turn.executionToken;

      const maxUnicodeReplies = {
        version: 1 as const,
        replies: [
          { text: "Á".repeat(200) },
          { text: "Đ".repeat(200) },
          { text: "Ê".repeat(200) },
          { text: "Ô".repeat(200) },
        ],
      };
      const largeText = "Nội dung chi tiết rất dài. ".repeat(800);

      const snapshot = await chatStreamRepository.finish(turnId, token, {
        status: "completed",
        reply: {
          version: 1,
          blocks: [{ id: "big-text", kind: "text", text: largeText }],
        },
        suggestedReplies: maxUnicodeReplies,
        result: {
          turnId,
          conversationId: conversationIds[0],
          status: "completed",
          mode: "auto",
          response: largeText,
        },
      });

      expect(snapshot.result?.resultRef).toEqual({
        turnId,
        replyVersion: 1,
      });
      expect(snapshot.result?.suggestedReplies).toEqual(maxUnicodeReplies);

      const events = await chatStreamRepository.readEvents(
        userId,
        conversationIds[0],
        turnId,
        0,
        10,
      );
      const finishEvent = events.find((e) => e.event === "turn.finished");
      expect(finishEvent).toBeDefined();
      expect(
        Buffer.byteLength(JSON.stringify(finishEvent!.data.payload), "utf8"),
      ).toBeLessThanOrEqual(16 * 1024);
      expect(finishEvent!.data.payload).toMatchObject({
        status: "completed",
        resultRef: { turnId, replyVersion: 1 },
        result: {
          suggestedReplies: maxUnicodeReplies,
        },
      });

      const reloaded = await chatStreamRepository.getSnapshot(
        userId,
        conversationIds[0],
        turnId,
      );
      expect(reloaded.result?.suggestedReplies).toEqual(maxUnicodeReplies);
      expect(reloaded.result?.reply?.blocks[0]).toMatchObject({
        id: "big-text",
        kind: "text",
      });
    });

    it("atomically replaces a latest zero-side-effect failed turn on claimRetry and rejects unsafe or foreign retries", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const foreign = await createUserAndConversations(1);
      const convId = conversationIds[0];

      const initial = await chatTurnRepository.claim(
        userId,
        convId,
        "11111111-1111-4111-8111-111111111111",
        "alo",
        "auto",
      );
      // Simulate real agentService skill bootstrap checkpoint before round-0 provider error
      await chatTurnRepository.checkpoint(
        initial.turn._id,
        [
          { role: "user", content: "alo" },
          {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_seed_1",
                type: "function",
                function: {
                  name: "load_skill",
                  arguments: '{"skillId":"conversation"}',
                },
              },
            ],
          },
          { role: "tool", tool_call_id: "call_seed_1", content: "{}" },
          {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_seed_2",
                type: "function",
                function: { name: "list_skills", arguments: "{}" },
              },
            ],
          },
          { role: "tool", tool_call_id: "call_seed_2", content: "[]" },
        ],
        initial.turn.executionToken,
      );
      await chatStreamRepository.finish(
        initial.turn._id,
        initial.turn.executionToken,
        {
          status: "failed",
          terminalReason: "provider_error",
          result: {
            turnId: initial.turn._id,
            conversationId: convId,
            status: "failed",
            mode: "auto",
            response: "",
            terminalReason: "provider_error",
          },
        },
      );

      // Foreign user cannot retry another user's turn
      await expect(
        chatTurnRepository.claimRetry(
          foreign.userId,
          convId,
          initial.turn._id,
          "22222222-2222-4222-8222-222222222222",
        ),
      ).rejects.toMatchObject({ statusCode: 404 });

      // Owner retries clean failed turn -> replaces old turn without duplicating userInput
      const retryReqId = "33333333-3333-4333-8333-333333333333";
      const retried = await chatTurnRepository.claimRetry(
        userId,
        convId,
        initial.turn._id,
        retryReqId,
      );
      expect(retried.claimed).toBe(true);
      expect(retried.turn._id).not.toBe(initial.turn._id);
      expect(retried.turn.userInput).toBe("alo");
      expect(retried.turn.sequence).toBe(initial.turn.sequence);
      expect(
        await ChatTurn.countDocuments({ userId, conversationId: convId }),
      ).toBe(1);

      // Same retry requestId is idempotent
      const replay = await chatTurnRepository.claimRetry(
        userId,
        convId,
        initial.turn._id,
        retryReqId,
      );
      expect(replay.claimed).toBe(false);
      expect(replay.turn._id).toBe(retried.turn._id);

      // Finish with a tool step -> retrying must be rejected (409)
      await chatStreamRepository.append(
        retried.turn._id,
        retried.turn.executionToken,
        {
          type: "tool.started",
          payload: { toolCallId: "tc-1", label: "Creating task" },
        },
      );
      await chatStreamRepository.finish(
        retried.turn._id,
        retried.turn.executionToken,
        {
          status: "failed",
          terminalReason: "provider_error",
          result: {
            turnId: retried.turn._id,
            conversationId: convId,
            status: "failed",
            mode: "auto",
            response: "",
            terminalReason: "provider_error",
          },
        },
      );

      await expect(
        chatTurnRepository.claimRetry(
          userId,
          convId,
          retried.turn._id,
          "44444444-4444-4444-8444-444444444444",
        ),
      ).rejects.toMatchObject({ statusCode: 409 });
    });
  },
);
