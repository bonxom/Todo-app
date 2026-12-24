import { chatStreamRepository } from "../repositories/chatStreamRepository.js";
import type {
  ReplyTransferRecord,
  StoredReply,
} from "../../types/IReplyBlock.js";
import type {
  ChatEventInput,
  ChatStreamEvent,
} from "../../types/IChatStream.js";

export interface DurableChatEventWriterOptions {
  coalesceMs?: number;
}

export interface DurableChatEventWriter {
  /** Accept provider deltas without waiting for a DB round trip. flush is the commit barrier. */
  enqueueDelta(event: DeltaEvent): Promise<void>;
  enqueue(event: ChatEventInput): Promise<void>;
  enqueueImmediate(
    events: ChatEventInput[],
    options?: {
      reply?: StoredReply;
      replyEmissions?: Record<string, string>;
      replyRevision?: number;
      replyTransfers?: Record<string, ReplyTransferRecord>;
      replyUpdateReceipts?: Record<
        string,
        import("../../types/IReplyBlock.js").ReplyUpdateReceipt
      >;
    },
  ): Promise<ChatStreamEvent[]>;
  flush(): Promise<void>;
}

type DeltaEvent = Extract<
  ChatEventInput,
  { type: "assistant.delta" | "reasoning.delta" }
>;
const MAX_PAYLOAD_BYTES = 16 * 1024;
const MAX_BUFFERED_BYTES = 256 * 1024;

const payloadBytes = (event: ChatEventInput) =>
  Buffer.byteLength(JSON.stringify(event.payload), "utf8");

const isDeltaEvent = (event: ChatEventInput): event is DeltaEvent =>
  event.type === "assistant.delta" || event.type === "reasoning.delta";

function splitDelta(event: DeltaEvent): DeltaEvent[] {
  if (payloadBytes(event) <= MAX_PAYLOAD_BYTES) return [event];
  const chars = Array.from(event.payload.text);
  const pieces: DeltaEvent[] = [];
  for (let offset = 0; offset < chars.length;) {
    let low = 1;
    let high = Math.min(chars.length - offset, MAX_PAYLOAD_BYTES);
    let size = 0;
    while (low <= high) {
      const length = Math.floor((low + high) / 2);
      const candidate = {
        ...event,
        payload: {
          ...event.payload,
          text: chars.slice(offset, offset + length).join(""),
        },
      } as DeltaEvent;
      if (payloadBytes(candidate) <= MAX_PAYLOAD_BYTES) {
        size = length;
        low = length + 1;
      } else high = length - 1;
    }
    if (!size)
      throw new Error(
        "Provider delta metadata exceeds the event payload limit",
      );
    pieces.push({
      ...event,
      payload: {
        ...event.payload,
        text: chars.slice(offset, offset + size).join(""),
      },
    } as DeltaEvent);
    offset += size;
  }
  return pieces;
}

export function coalesceChatEvents(
  events: readonly ChatEventInput[],
): ChatEventInput[] {
  const coalesced: ChatEventInput[] = [];
  for (const ev of events.flatMap<ChatEventInput>((event) =>
    isDeltaEvent(event) ? splitDelta(event) : [event],
  )) {
    const prev = coalesced[coalesced.length - 1];
    if (
      prev &&
      prev.type === "assistant.delta" &&
      ev.type === "assistant.delta" &&
      prev.payload.messageId === ev.payload.messageId
    ) {
      const combined: ChatEventInput = {
        type: "assistant.delta",
        payload: {
          messageId: prev.payload.messageId,
          text: prev.payload.text + ev.payload.text,
        },
      };
      if (payloadBytes(combined) <= MAX_PAYLOAD_BYTES) {
        coalesced[coalesced.length - 1] = combined;
        continue;
      }
    }
    if (
      prev &&
      prev.type === "reasoning.delta" &&
      ev.type === "reasoning.delta" &&
      prev.payload.blockId === ev.payload.blockId
    ) {
      const combined: ChatEventInput = {
        type: "reasoning.delta",
        payload: {
          blockId: prev.payload.blockId,
          text: prev.payload.text + ev.payload.text,
        },
      };
      if (payloadBytes(combined) <= MAX_PAYLOAD_BYTES) {
        coalesced[coalesced.length - 1] = combined;
        continue;
      }
    }
    coalesced.push(ev);
  }
  return coalesced;
}

export function createDurableChatEventWriter(
  turnId: string,
  executionToken: string,
  options?: DurableChatEventWriterOptions,
): DurableChatEventWriter {
  const coalesceMs = options?.coalesceMs ?? 0;

  let buffer: ChatEventInput[] = [];
  let bufferedBytes = 0;
  let pendingResolvers: Array<{
    resolve: () => void;
    reject: (err: unknown) => void;
  }> = [];
  let timer: NodeJS.Timeout | undefined;
  let inflight: Promise<void> | null = null;
  let failed = false;
  let failure: unknown;

  const assertHealthy = () => {
    if (failed) throw failure;
  };
  const rememberFailure = (error: unknown) => {
    failed = true;
    failure = error;
    clearTimer();
    for (const pending of pendingResolvers) pending.reject(error);
    pendingResolvers = [];
    buffer = [];
    bufferedBytes = 0;
  };

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const drain = (force = false): Promise<void> => {
    if (inflight) {
      return inflight;
    }
    if (!buffer.length) return Promise.resolve();

    inflight = (async () => {
      try {
        while (buffer.length > 0) {
          clearTimer();
          const batchRaw = buffer;
          const resolvers = pendingResolvers;
          buffer = [];
          bufferedBytes = 0;
          pendingResolvers = [];

          try {
            const batch = coalesceChatEvents(batchRaw);
            await chatStreamRepository.appendBatch(
              turnId,
              executionToken,
              batch,
            );
            for (const item of resolvers) {
              item.resolve();
            }
            if (
              !force &&
              coalesceMs > 0 &&
              buffer.length &&
              buffer.every(isDeltaEvent)
            ) {
              timer = setTimeout(() => {
                timer = undefined;
                void drain().catch(() => {});
              }, coalesceMs);
              break;
            }
          } catch (err) {
            for (const item of resolvers) {
              item.reject(err);
            }
            rememberFailure(err);
            throw err;
          }
        }
      } finally {
        inflight = null;
      }
    })();

    return inflight;
  };

  return {
    async enqueueDelta(event: DeltaEvent): Promise<void> {
      assertHealthy();
      for (const piece of splitDelta(event)) {
        if (bufferedBytes + payloadBytes(piece) > MAX_BUFFERED_BYTES) {
          await this.flush();
        }
        assertHealthy();
        // Persisted failure remains observable at the next enqueue/flush boundary.
        void this.enqueue(piece).catch(rememberFailure);
      }
    },
    enqueue(event: ChatEventInput): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        assertHealthy();
        buffer.push(event);
        bufferedBytes += payloadBytes(event);
        pendingResolvers.push({ resolve, reject });

        if (!isDeltaEvent(event) || coalesceMs <= 0) {
          clearTimer();
          void drain().catch(() => {});
          return;
        }

        if (!timer && !inflight) {
          timer = setTimeout(() => {
            timer = undefined;
            void drain().catch(() => {});
          }, coalesceMs);
        }
      });
    },

    async enqueueImmediate(
      events: ChatEventInput[],
      commitOptions?: {
        reply?: StoredReply;
        replyEmissions?: Record<string, string>;
        replyRevision?: number;
        replyTransfers?: Record<string, ReplyTransferRecord>;
        replyUpdateReceipts?: Record<
          string,
          import("../../types/IReplyBlock.js").ReplyUpdateReceipt
        >;
      },
    ): Promise<ChatStreamEvent[]> {
      assertHealthy();
      clearTimer();
      while (inflight) {
        await inflight;
      }
      clearTimer();
      assertHealthy();
      const buffered = buffer;
      const resolvers = pendingResolvers;
      buffer = [];
      bufferedBytes = 0;
      pendingResolvers = [];

      const combined = coalesceChatEvents([...buffered, ...events]);
      if (combined.length === 0 && !commitOptions) {
        return [];
      }

      const promise = chatStreamRepository.appendBatch(
        turnId,
        executionToken,
        combined,
        commitOptions,
      );
      const tracked = promise.then(
        () => undefined,
        (err) => {
          throw err;
        },
      );
      tracked.catch(() => {});
      inflight = tracked;
      try {
        const committed = await promise;
        for (const item of resolvers) {
          item.resolve();
        }
        return committed;
      } catch (err) {
        for (const item of resolvers) {
          item.reject(err);
        }
        rememberFailure(err);
        throw err;
      } finally {
        inflight = null;
        if (buffer.length > 0) {
          void drain().catch(() => {});
        }
      }
    },

    async flush(): Promise<void> {
      assertHealthy();
      clearTimer();
      while (inflight || buffer.length > 0) {
        if (inflight) {
          await inflight;
        } else {
          await drain(true);
        }
      }
      assertHealthy();
    },
  };
}
