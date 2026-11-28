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
    expect(first).toEqual(replyFixture.reply);
    expect(second).toEqual(replyFixture.reply);

    // Subsequent call within same session uses cached result
    const third = await hydrateReply(
      replyFixture.turnId,
      replyFixture.conversationId,
      1,
    );
    expect(getTurnSpy).toHaveBeenCalledTimes(1);
    expect(third).toEqual(replyFixture.reply);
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
    expect(retried).toEqual(replyFixture.reply);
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
});
