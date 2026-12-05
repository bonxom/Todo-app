import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatStreamService } from "../chatStreamService";
import { useAuthStore } from "@/stores/useAuthStore";
import { hydrateReply, resetReplyHydrationCache } from "../replyService";
import type { PublicReply } from "@/shared/types/replyBlocks";
import rawReplyFixture from "@/test/fixtures/reply-blocks-v1.json";

const replyFixture = rawReplyFixture as unknown as {
  turnId: string;
  conversationId: string;
  reply: PublicReply;
};

describe("replyService.hydrateReply", () => {
  beforeEach(() => {
    resetReplyHydrationCache();
    useAuthStore.setState({ sessionRevision: 1 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    resetReplyHydrationCache();
  });

  it("fetches authenticated turn snapshot once per turn/session and deduplicates concurrent callers", async () => {
    const getTurnSpy = vi
      .spyOn(chatStreamService, "getTurn")
      .mockResolvedValue({
        turnId: replyFixture.turnId,
        conversationId: replyFixture.conversationId,
        requestId: "req-1",
        status: "completed",
        lastEventSeq: 5,
        toolProgress: [],
        deadlineAt: new Date().toISOString(),
        result: {
          success: true,
          message: "ok",
          data: "Overview",
          reply: replyFixture.reply,
        },
      });

    const [first, second] = await Promise.all([
      hydrateReply(replyFixture.turnId, replyFixture.conversationId, 1),
      hydrateReply(replyFixture.turnId, replyFixture.conversationId, 1),
    ]);

    expect(getTurnSpy).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ reply: replyFixture.reply });
    expect(second).toEqual({ reply: replyFixture.reply });

    // Subsequent call within same session uses cached result
    const third = await hydrateReply(
      replyFixture.turnId,
      replyFixture.conversationId,
      1,
    );
    expect(getTurnSpy).toHaveBeenCalledTimes(1);
    expect(third).toEqual({ reply: replyFixture.reply });
  });

  it("allows retry after a failed snapshot fetch", async () => {
    const getTurnSpy = vi
      .spyOn(chatStreamService, "getTurn")
      .mockRejectedValueOnce(new Error("Network error"))
      .mockResolvedValueOnce({
        turnId: replyFixture.turnId,
        conversationId: replyFixture.conversationId,
        requestId: "req-1",
        status: "completed",
        lastEventSeq: 5,
        toolProgress: [],
        deadlineAt: new Date().toISOString(),
        result: {
          success: true,
          message: "ok",
          data: "Overview",
          reply: replyFixture.reply,
        },
      });

    await expect(
      hydrateReply(replyFixture.turnId, replyFixture.conversationId, 1),
    ).rejects.toThrow("Network error");

    const retried = await hydrateReply(
      replyFixture.turnId,
      replyFixture.conversationId,
      1,
    );
    expect(getTurnSpy).toHaveBeenCalledTimes(2);
    expect(retried).toEqual({ reply: replyFixture.reply });
  });

  it("ignores responses when account sessionRevision changes before resolution", async () => {
    let resolveFetch!: (
      value: Awaited<ReturnType<typeof chatStreamService.getTurn>>,
    ) => void;
    vi.spyOn(chatStreamService, "getTurn").mockImplementation(
      () =>
        new Promise((resolvePromise) => {
          resolveFetch = resolvePromise;
        }),
    );

    const pending = hydrateReply(
      replyFixture.turnId,
      replyFixture.conversationId,
      1,
    );
    useAuthStore.setState({ sessionRevision: 2 });
    resolveFetch({
      turnId: replyFixture.turnId,
      conversationId: replyFixture.conversationId,
      requestId: "req-1",
      status: "completed",
      lastEventSeq: 5,
      toolProgress: [],
      deadlineAt: new Date().toISOString(),
      result: {
        success: true,
        message: "ok",
        data: "Overview",
        reply: replyFixture.reply,
      },
    });

    await expect(pending).rejects.toThrow(/session/i);
  });

  it("hydrates valid suggestedReplies alongside reply or metadata-only snapshots and omits malformed suggestions", async () => {
    const getTurnSpy = vi
      .spyOn(chatStreamService, "getTurn")
      .mockResolvedValueOnce({
        turnId: replyFixture.turnId,
        conversationId: replyFixture.conversationId,
        requestId: "req-sr-1",
        status: "completed",
        lastEventSeq: 5,
        toolProgress: [],
        deadlineAt: new Date().toISOString(),
        result: {
          success: true,
          message: "ok",
          data: "Overview",
          reply: replyFixture.reply,
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Compare Redis and MongoDB" }],
          },
        },
      })
      .mockResolvedValueOnce({
        turnId: "turn-meta-only",
        conversationId: replyFixture.conversationId,
        requestId: "req-sr-2",
        status: "completed",
        lastEventSeq: 3,
        toolProgress: [],
        deadlineAt: new Date().toISOString(),
        result: {
          success: true,
          message: "ok",
          data: "Plain text answer",
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Show an example" }],
          },
        },
      })
      .mockResolvedValueOnce({
        turnId: "turn-corrupt-sr",
        conversationId: replyFixture.conversationId,
        requestId: "req-sr-3",
        status: "completed",
        lastEventSeq: 4,
        toolProgress: [],
        deadlineAt: new Date().toISOString(),
        result: {
          success: true,
          message: "ok",
          data: "Overview",
          reply: replyFixture.reply,
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Bad\nnewline" }],
          },
        },
      });

    const withReply = await hydrateReply(
      replyFixture.turnId,
      replyFixture.conversationId,
      1,
    );
    expect(withReply).toEqual({
      reply: replyFixture.reply,
      suggestedReplies: {
        version: 1,
        replies: [{ text: "Compare Redis and MongoDB" }],
      },
    });

    const metaOnly = await hydrateReply(
      "turn-meta-only",
      replyFixture.conversationId,
      1,
    );
    expect(metaOnly).toEqual({
      suggestedReplies: {
        version: 1,
        replies: [{ text: "Show an example" }],
      },
    });

    const corruptSr = await hydrateReply(
      "turn-corrupt-sr",
      replyFixture.conversationId,
      1,
    );
    expect(corruptSr).toEqual({
      reply: replyFixture.reply,
    });
    expect(getTurnSpy).toHaveBeenCalledTimes(3);
  });
});
