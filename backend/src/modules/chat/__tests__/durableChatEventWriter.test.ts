import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDurableChatEventWriter } from "../streaming/services/durableChatEventWriter.js";
import { chatStreamRepository } from "../streaming/repositories/chatStreamRepository.js";
import { chatStreamBus } from "../streaming/services/chatStreamBus.js";
import type { ChatStreamEvent } from "../types/IChatStream.js";
import { readAiStream } from "../../../shared/libs/aiStream.js";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("durableChatEventWriter", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  beforeEach(() => {
    chatStreamBus.initLiveTurn({
      _id: "turn-dw-1",
      userId: "user-1",
      conversationId: "conv-1",
      lastEventSeq: 0,
    });
  });

  it("serializes appendBatch commits and coalesces contiguous text/reasoning deltas", async () => {
    const order: string[] = [];
    const gate = deferred<ChatStreamEvent[]>();

    const appendBatchSpy = vi
      .spyOn(chatStreamRepository, "appendBatch")
      .mockImplementationOnce(async (_turnId, _tok, events) => {
        order.push(`batch1:${events.length}`);
        return gate.promise;
      })
      .mockImplementationOnce(async (_turnId, _tok, events) => {
        order.push(
          `batch2:${events.length}:${events.map((e) => e.type).join(",")}`,
        );
        return events.map((e, i) => ({
          id: String(i + 2),
          event: e.type,
          data: {
            version: 1,
            turnId: "turn-dw-1",
            seq: i + 2,
            occurredAt: new Date().toISOString(),
            payload: e.payload,
          },
        })) as ChatStreamEvent[];
      });

    const publishSpy = vi.spyOn(chatStreamBus, "publishCommitted");

    const writer = createDurableChatEventWriter("turn-dw-1", "tok-1");
    const p1 = writer.enqueue({
      type: "assistant.delta",
      payload: { messageId: "m1", text: "Hello " },
    });
    const p2 = writer.enqueue({
      type: "assistant.delta",
      payload: { messageId: "m1", text: "world" },
    });
    const p3 = writer.enqueue({
      type: "tool.started",
      payload: { toolCallId: "t1", label: "Running" },
    });

    // Wait a tick for first batch to start without resolving
    await Promise.resolve();
    expect(appendBatchSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).not.toHaveBeenCalled();

    gate.resolve([
      {
        id: "1",
        event: "assistant.delta",
        data: {
          version: 1,
          turnId: "turn-dw-1",
          seq: 1,
          occurredAt: new Date().toISOString(),
          payload: { messageId: "m1", text: "Hello " },
        },
      },
    ]);

    await Promise.all([p1, p2, p3]);
    expect(appendBatchSpy).toHaveBeenCalledTimes(2);
    expect(order[0]).toBe("batch1:1");
  });

  it("coalesces buffered deltas into one event before flushing tool events", async () => {
    const batches: Array<{ type: string; text?: string }[]> = [];
    vi.spyOn(chatStreamRepository, "appendBatch").mockImplementation(
      async (_turnId, _tok, events) => {
        batches.push(
          events.map((e) => ({
            type: e.type,
            text:
              e.type === "assistant.delta" || e.type === "reasoning.delta"
                ? e.payload.text
                : undefined,
          })),
        );
        return events.map((e, i) => ({
          id: String(i + 1),
          event: e.type,
          data: {
            version: 1,
            turnId: "turn-dw-1",
            seq: i + 1,
            occurredAt: new Date().toISOString(),
            payload: e.payload,
          },
        })) as ChatStreamEvent[];
      },
    );

    const writer = createDurableChatEventWriter("turn-dw-1", "tok-1", {
      coalesceMs: 50,
    });
    void writer.enqueue({
      type: "assistant.delta",
      payload: { messageId: "m1", text: "A" },
    });
    void writer.enqueue({
      type: "assistant.delta",
      payload: { messageId: "m1", text: "B" },
    });
    await writer.enqueueImmediate([
      { type: "tool.started", payload: { toolCallId: "c1", label: "Read" } },
    ]);

    expect(batches).toEqual([
      [
        { type: "assistant.delta", text: "AB" },
        { type: "tool.started", text: undefined },
      ],
    ]);
  });
});

describe("provider streaming regression", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("reads sequential provider chunks while a durable batch is still committing", async () => {
    vi.useFakeTimers();
    const gate = deferred<ChatStreamEvent[]>();
    const append = vi
      .spyOn(chatStreamRepository, "appendBatch")
      .mockReturnValue(gate.promise);
    const writer = createDurableChatEventWriter("buffered", "token", {
      coalesceMs: 15,
    });
    let providerFinished = false;
    async function* chunks() {
      for (const text of ["Hello", " ", "world"]) {
        yield {
          id: "response",
          object: "chat.completion.chunk" as const,
          created: 0,
          model: "test",
          choices: [
            {
              index: 0,
              delta: { content: text },
              finish_reason: null,
              logprobs: null,
            },
          ],
        };
      }
      providerFinished = true;
    }
    const reading = readAiStream(chunks(), {
      signal: new AbortController().signal,
      onText: (text) =>
        writer.enqueueDelta({
          type: "assistant.delta",
          payload: { messageId: "m1", text },
        }),
    });
    void reading.catch(() => {});
    await vi.advanceTimersByTimeAsync(15);
    expect(providerFinished).toBe(true);
    expect(append).toHaveBeenCalledTimes(1);
    expect(append.mock.calls[0][2]).toEqual([
      {
        type: "assistant.delta",
        payload: { messageId: "m1", text: "Hello world" },
      },
    ]);
    let flushed = false;
    const flushing = writer.flush().then(() => {
      flushed = true;
    });
    await Promise.resolve();
    expect(flushed).toBe(false);
    gate.resolve([]);
    await flushing;
    expect((await reading).content).toBe("Hello world");
  });

  it("retains background commit errors for flush and subsequent producer calls", async () => {
    vi.useFakeTimers();
    const failure = new Error("commit failed");
    vi.spyOn(chatStreamRepository, "appendBatch").mockRejectedValue(failure);
    const writer = createDurableChatEventWriter("failure", "token", {
      coalesceMs: 15,
    });
    await writer.enqueueDelta({
      type: "assistant.delta",
      payload: { messageId: "m", text: "Hello" },
    });
    await vi.advanceTimersByTimeAsync(15);
    await expect(writer.flush()).rejects.toBe(failure);
    await expect(
      writer.enqueueDelta({
        type: "assistant.delta",
        payload: { messageId: "m", text: "Later" },
      }),
    ).rejects.toBe(failure);
  });

  it("splits escaped Unicode text into bounded payloads without losing characters", async () => {
    const batches: Parameters<typeof chatStreamRepository.appendBatch>[2][] =
      [];
    vi.spyOn(chatStreamRepository, "appendBatch").mockImplementation(
      async (_id, _token, events) => {
        batches.push(events);
        return [];
      },
    );
    const writer = createDurableChatEventWriter("unicode", "token", {
      coalesceMs: 15,
    });
    const text = '📚日本語\n"\\\u0000'.repeat(4000);
    await writer.enqueueDelta({
      type: "assistant.delta",
      payload: { messageId: "m", text },
    });
    await writer.flush();
    const events = batches.flat();
    expect(events.length).toBeGreaterThan(1);
    expect(
      events
        .map((event) =>
          event.type === "assistant.delta" ? event.payload.text : "",
        )
        .join(""),
    ).toBe(text);
    for (const event of events) {
      expect(
        Buffer.byteLength(JSON.stringify(event.payload), "utf8"),
      ).toBeLessThanOrEqual(16 * 1024);
    }
  });

  it("serializes two immediate commits waiting behind the same in-flight write", async () => {
    const firstGate = deferred<ChatStreamEvent[]>();
    const secondGate = deferred<ChatStreamEvent[]>();
    const append = vi
      .spyOn(chatStreamRepository, "appendBatch")
      .mockReturnValueOnce(firstGate.promise)
      .mockReturnValueOnce(secondGate.promise)
      .mockResolvedValue([]);
    const writer = createDurableChatEventWriter("ordering", "token");
    const event = (label: string) => ({
      type: "tool.started" as const,
      payload: { toolCallId: label, label },
    });
    const first = writer.enqueueImmediate([event("first")]);
    const second = writer.enqueueImmediate([event("second")]);
    const third = writer.enqueueImmediate([event("third")]);
    firstGate.resolve([]);
    await first;
    await Promise.resolve();
    expect(append.mock.calls.map((call) => call[2][0])).toEqual([
      event("first"),
      event("second"),
    ]);
    secondGate.resolve([]);
    await Promise.all([second, third]);
    expect(append.mock.calls.map((call) => call[2][0])).toEqual([
      event("first"),
      event("second"),
      event("third"),
    ]);
  });
});

it("keeps a coalescing window for deltas received during an active commit", async () => {
  vi.useFakeTimers();
  const gate = deferred<ChatStreamEvent[]>();
  const append = vi
    .spyOn(chatStreamRepository, "appendBatch")
    .mockReturnValueOnce(gate.promise)
    .mockResolvedValue([]);
  try {
    const writer = createDurableChatEventWriter("window", "token", {
      coalesceMs: 15,
    });
    await writer.enqueueDelta({
      type: "assistant.delta",
      payload: { messageId: "m", text: "A" },
    });
    await vi.advanceTimersByTimeAsync(15);
    await writer.enqueueDelta({
      type: "assistant.delta",
      payload: { messageId: "m", text: "B" },
    });
    await writer.enqueueDelta({
      type: "assistant.delta",
      payload: { messageId: "m", text: "C" },
    });
    gate.resolve([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(append).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(15);
    expect(append.mock.calls[1][2]).toEqual([
      { type: "assistant.delta", payload: { messageId: "m", text: "BC" } },
    ]);
    await writer.flush();
  } finally {
    vi.restoreAllMocks();
    vi.useRealTimers();
  }
});

it("rejects delta validation errors instead of leaving commit waiters pending", async () => {
  vi.useFakeTimers();
  try {
    const writer = createDurableChatEventWriter("invalid", "token");
    let failure: unknown;
    void writer
      .enqueue({
        type: "assistant.delta",
        payload: { messageId: "m".repeat(16 * 1024), text: "A" },
      })
      .catch((error: unknown) => {
        failure = error;
      });
    await vi.advanceTimersByTimeAsync(0);
    expect(failure).toBeInstanceOf(Error);
    await expect(writer.flush()).rejects.toBe(failure);
  } finally {
    vi.useRealTimers();
  }
});
