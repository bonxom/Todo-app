import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import Conversation from "../conversations/models/conversation.model.js";
import ChatTurn from "../streaming/models/ChatTurn.js";
import { chatTurnRepository } from "../streaming/repositories/chatTurnRepository.js";
import { chatStreamRepository } from "../streaming/repositories/chatStreamRepository.js";
import { conversationRepository } from "../conversations/repositories/conversationRepository.js";
import { conversationService } from "../conversations/services/conversationService.js";
import {
  claimFor,
  connectChatTestMongo,
  createUserAndConversations,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";

interface SummaryFixture {
  goals: string[];
  constraints: string[];
  decisions: string[];
  pendingQuestions: string[];
  narrative: string;
  confirmedActions: never[];
  uncertainActions: never[];
  references: never[];
  upToSequence: number;
  sourceTurnCount: number;
  estimatedTokens: number;
  updatedAt: Date;
}

const makeSummary = (
  upToSequence: number,
  overrides: { narrative?: string; sourceTurnCount?: number } = {},
): SummaryFixture => ({
  goals: [`goal-${upToSequence}`],
  constraints: ["keep-existing-tasks"],
  decisions: [],
  pendingQuestions: [],
  narrative: overrides.narrative ?? `summary-${upToSequence}`,
  confirmedActions: [],
  uncertainActions: [],
  references: [],
  upToSequence,
  sourceTurnCount: overrides.sourceTurnCount ?? upToSequence,
  estimatedTokens: 64,
  updatedAt: new Date("2027-01-01T00:00:00.000Z"),
});

let userIndex = 0;

async function seedTurns(
  conversationId: string,
  count: number,
  options: { failedAt?: number; summaryCursor?: number } = {},
) {
  const now = new Date();
  const ownerId = (await Conversation.findById(conversationId)
    .select("+contextSummary")
    .lean())!.userId;
  const docs = Array.from({ length: count }, (_, index) => {
    const sequence = index + 1;
    const failed = options.failedAt === sequence;
    return {
      _id: `turn-${conversationId}-${sequence}`,
      conversationId,
      userId: ownerId,
      requestId: `seed-${conversationId}-${sequence}`,
      sequence,
      userInput: `User message ${sequence}`,
      status: failed ? "failed" : "completed",
      response: failed ? "" : `Assistant message ${sequence}`,
      partialResponse: "",
      messages: [{ role: "user", content: `User message ${sequence}` }],
      toolProgress: [],
      activities: [],
      executionToken: "",
      expiresAt: new Date(now.getTime() + 60 * 60_000),
      createdAt: now,
      updatedAt: now,
    };
  });
  await ChatTurn.insertMany(docs);
  await Conversation.updateOne(
    { _id: conversationId },
    { $set: { sequence: count } },
  );
  if (options.summaryCursor !== undefined) {
    await Conversation.updateOne(
      { _id: conversationId },
      { $set: { contextSummary: makeSummary(options.summaryCursor) } },
    );
  }
}

async function seededConversation(
  count: number,
  options: { failedAt?: number; summaryCursor?: number } = {},
) {
  const { userId, conversationIds } = await createUserAndConversations(
    1,
    ++userIndex,
  );
  const conversationId = conversationIds[0];
  await seedTurns(conversationId, count, options);
  return { userId, conversationId };
}

describe.skipIf(!hasChatTestMongo())(
  "context cursor and summary persistence integration",
  () => {
    beforeAll(async () => {
      await connectChatTestMongo("orbit_context_cursor_test");
    });

    afterAll(async () => {
      await disconnectChatTestMongo();
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("pages 500 turns in ascending owner-scoped keyset pages", async () => {
      const { userId, conversationId } = await seededConversation(500);
      const other = await createUserAndConversations(1, ++userIndex);

      const pages: Array<Array<{ sequence: number }>> = [];
      let after = 0;
      while (pages.length < 4) {
        const page = await chatTurnRepository.historyPage(
          userId,
          conversationId,
          after,
          501,
        );
        pages.push(page);
        if (page.length < 200) break;
        after = page[page.length - 1].sequence;
      }

      expect(pages.map((page) => page.length)).toEqual([200, 200, 100]);
      expect(pages.flat().map((turn) => turn.sequence)).toEqual(
        Array.from({ length: 500 }, (_, index) => index + 1),
      );
      const foreign = await chatTurnRepository.historyPage(
        other.userId,
        conversationId,
        0,
        501,
      );
      expect(foreign).toEqual([]);
    });

    it("keeps the persisted cursor at the last contiguous page when page two fails", async () => {
      const { userId, conversationId } = await seededConversation(500);
      const { turn } = await claimFor(userId, conversationId, "live-cursor");
      expect(turn.sequence).toBe(501);

      const first = await chatTurnRepository.historyPage(
        userId,
        conversationId,
        0,
        501,
      );
      expect(first.map((item) => item.sequence)).toEqual(
        Array.from({ length: 200 }, (_, index) => index + 1),
      );
      expect(
        await chatTurnRepository.saveContextSummary(
          userId,
          conversationId,
          turn._id,
          turn.executionToken,
          0,
          makeSummary(200),
        ),
      ).toBe(true);

      const findSpy = vi.spyOn(ChatTurn, "find").mockImplementationOnce(() => {
        throw new Error("page two unavailable");
      });
      await expect(
        (async () =>
          chatTurnRepository.historyPage(userId, conversationId, 200, 501))(),
      ).rejects.toThrow("page two unavailable");
      findSpy.mockRestore();

      const afterFailure = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(afterFailure?.contextSummary?.upToSequence).toBe(200);

      const second = await chatTurnRepository.historyPage(
        userId,
        conversationId,
        200,
        501,
      );
      const third = await chatTurnRepository.historyPage(
        userId,
        conversationId,
        400,
        501,
      );
      expect(second.map((item) => item.sequence)).toEqual(
        Array.from({ length: 200 }, (_, index) => index + 201),
      );
      expect(third.map((item) => item.sequence)).toEqual(
        Array.from({ length: 100 }, (_, index) => index + 401),
      );
      expect(
        await chatTurnRepository.saveContextSummary(
          userId,
          conversationId,
          turn._id,
          turn.executionToken,
          200,
          makeSummary(400),
        ),
      ).toBe(true);
      expect(
        await chatTurnRepository.saveContextSummary(
          userId,
          conversationId,
          turn._id,
          turn.executionToken,
          400,
          makeSummary(500),
        ),
      ).toBe(true);
      const advanced = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(advanced?.contextSummary?.upToSequence).toBe(500);
    });

    it("fences summary saves by owner, live token, unexpired leases, exact cursor and active sequence", async () => {
      const { userId, conversationId } = await seededConversation(10);
      const other = await createUserAndConversations(1, ++userIndex);
      const { turn } = await claimFor(userId, conversationId, "fence-live");
      expect(turn.sequence).toBe(11);
      const save = (
        token: string,
        expectedCursor: number,
        next: SummaryFixture,
        actor = userId,
      ) =>
        chatTurnRepository.saveContextSummary(
          actor,
          conversationId,
          turn._id,
          token,
          expectedCursor,
          next,
        );

      expect(
        await save(turn.executionToken, 0, makeSummary(3), other.userId),
      ).toBe(false);
      expect(await save("stale-token", 0, makeSummary(3))).toBe(false);

      await ChatTurn.updateOne(
        { _id: turn._id },
        { $set: { expiresAt: new Date(Date.now() - 1_000) } },
      );
      expect(await save(turn.executionToken, 0, makeSummary(3))).toBe(false);
      await ChatTurn.updateOne(
        { _id: turn._id },
        { $set: { expiresAt: turn.expiresAt } },
      );

      await Conversation.updateOne(
        { _id: conversationId },
        { $set: { busyUntil: new Date(Date.now() - 1_000) } },
      );
      expect(await save(turn.executionToken, 0, makeSummary(3))).toBe(false);
      const liveConversation = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(liveConversation?.contextSummary ?? null).toBeNull();

      await Conversation.updateOne(
        { _id: conversationId },
        {
          $set: {
            activeTurn: turn._id,
            busyUntil: turn.expiresAt,
          },
        },
      );
      expect(await save(turn.executionToken, 0, makeSummary(3))).toBe(true);
      const first = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(first?.contextSummary).toMatchObject({
        narrative: "summary-3",
        upToSequence: 3,
        sourceTurnCount: 3,
        estimatedTokens: 64,
      });
      expect(first?.contextSummary?.updatedAt).toBeInstanceOf(Date);

      expect(await save(turn.executionToken, 0, makeSummary(6))).toBe(false);
      expect(await save(turn.executionToken, 3, makeSummary(3))).toBe(false);
      expect(await save(turn.executionToken, 3, makeSummary(11))).toBe(false);
      const unchanged = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(unchanged?.contextSummary?.upToSequence).toBe(3);
      expect(unchanged?.contextSummary?.narrative).toBe("summary-3");

      expect(await save(turn.executionToken, 3, makeSummary(6))).toBe(true);
      await chatStreamRepository.requestStop(
        userId,
        conversationId,
        turn._id,
        "user",
      );
      expect(await save(turn.executionToken, 6, makeSummary(10))).toBe(false);
      const cancelled = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(cancelled?.contextSummary?.upToSequence).toBe(6);
    });

    it("allows exactly one of competing saves with the same expected cursor", async () => {
      const { userId, conversationId } = await seededConversation(5);
      const { turn } = await claimFor(userId, conversationId, "competing");
      expect(turn.sequence).toBe(6);
      const [left, right] = await Promise.all([
        chatTurnRepository.saveContextSummary(
          userId,
          conversationId,
          turn._id,
          turn.executionToken,
          0,
          makeSummary(2, { narrative: "writer-a" }),
        ),
        chatTurnRepository.saveContextSummary(
          userId,
          conversationId,
          turn._id,
          turn.executionToken,
          0,
          makeSummary(2, { narrative: "writer-b" }),
        ),
      ]);
      expect([left, right].filter(Boolean)).toHaveLength(1);
      const stored = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(stored?.contextSummary).toMatchObject({
        upToSequence: 2,
        narrative: left ? "writer-a" : "writer-b",
      });
    });

    it("clears summary when editing turn 5 of 500 at the cursor and re-reads only turns 1-4", async () => {
      const { userId, conversationId } = await seededConversation(500, {
        summaryCursor: 5,
      });
      const result = await chatTurnRepository.claimEdit(
        userId,
        conversationId,
        `turn-${conversationId}-5`,
        { requestId: "edit-five", userInput: "Edited turn five" },
      );
      expect(result.claimed).toBe(true);
      const conversation = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(conversation?.contextSummary ?? null).toBeNull();
      const validBefore = await chatTurnRepository.historyPage(
        userId,
        conversationId,
        0,
        5,
      );
      expect(validBefore.map((turn) => turn.sequence)).toEqual([1, 2, 3, 4]);
    });

    it("retains summary when editing a turn after the cursor", async () => {
      const { userId, conversationId } = await seededConversation(10, {
        summaryCursor: 2,
      });
      const result = await chatTurnRepository.claimEdit(
        userId,
        conversationId,
        `turn-${conversationId}-6`,
        { requestId: "edit-after-cursor", userInput: "Edited later turn" },
      );
      expect(result.claimed).toBe(true);
      const conversation = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(conversation?.contextSummary?.upToSequence).toBe(2);
      expect(conversation?.contextSummary?.narrative).toBe("summary-2");
    });

    it("clears summary when retrying the failed turn at or before the cursor", async () => {
      const { userId, conversationId } = await seededConversation(4, {
        failedAt: 4,
        summaryCursor: 4,
      });
      const result = await chatTurnRepository.claimRetry(
        userId,
        conversationId,
        `turn-${conversationId}-4`,
        "retry-covered",
      );
      expect(result.claimed).toBe(true);
      const conversation = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(conversation?.contextSummary ?? null).toBeNull();
    });

    it("retains summary when retrying a failed turn after the cursor", async () => {
      const { userId, conversationId } = await seededConversation(4, {
        failedAt: 4,
        summaryCursor: 2,
      });
      const result = await chatTurnRepository.claimRetry(
        userId,
        conversationId,
        `turn-${conversationId}-4`,
        "retry-after-cursor",
      );
      expect(result.claimed).toBe(true);
      const conversation = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(conversation?.contextSummary?.upToSequence).toBe(2);
      expect(conversation?.contextSummary?.narrative).toBe("summary-2");
    });

    it("omits the stored summary from public list and detail projections", async () => {
      const { userId, conversationId } = await seededConversation(3);
      const { turn } = await claimFor(userId, conversationId, "hidden-summary");
      const sentinel = "PRIVATE_SUMMARY_SENTINEL";
      expect(
        await chatTurnRepository.saveContextSummary(
          userId,
          conversationId,
          turn._id,
          turn.executionToken,
          0,
          makeSummary(3, { narrative: sentinel }),
        ),
      ).toBe(true);

      const raw = await Conversation.findById(conversationId)
        .select("+contextSummary")
        .lean();
      expect(raw?.contextSummary?.narrative).toBe(sentinel);

      const list = await conversationRepository.list(userId, { limit: 20 });
      const listed = list.items.find(
        (item) => String(item._id) === conversationId,
      );
      expect(listed).toBeDefined();
      expect(listed).not.toHaveProperty("contextSummary");
      expect(JSON.stringify(list)).not.toContain(sentinel);

      const detail = await conversationService.get(userId, conversationId);
      expect(detail).not.toBeNull();
      expect(detail).not.toHaveProperty("contextSummary");
      expect(JSON.stringify(detail)).not.toContain(sentinel);

      const latest = await conversationService.get(userId);
      expect(latest).not.toBeNull();
      expect(latest).not.toHaveProperty("contextSummary");
      expect(JSON.stringify(latest)).not.toContain(sentinel);
    });
  },
);
