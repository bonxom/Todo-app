import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { CompletionUsage } from "openai/resources/completions.js";
import type { ChatCompletionChunk } from "openai/resources/chat/completions.js";
import {
  getQuotaPort,
  getUsageWriter,
  type QuotaPort,
  type UsageGroup,
  type UsageFinish,
  type UsageStart,
} from "./usagePort.js";
import { AppError } from "../errors/AppError.js";
import { AI_QUOTA_ERROR } from "../errors/definitions/quotaErrors.js";

export function createUsageGroup(ownerId: string): UsageGroup {
  return { ownerId, groupId: randomUUID(), groupStartedAt: new Date() };
}

const quotaEnforced = (): boolean =>
  process.env.ENTITLEMENTS_ENFORCEMENT === "enforce";

const quotaUnavailable = (): AppError =>
  new AppError(AI_QUOTA_ERROR.UNAVAILABLE);

const abortError = (signal: AbortSignal): Error => {
  const reason: unknown = signal.reason;
  if (reason instanceof Error) return reason;
  const error = new Error(
    typeof reason === "string" ? reason : "The operation was aborted",
  );
  error.name = "AbortError";
  return error;
};

const releasePreDispatch = async (
  port: QuotaPort,
  group: UsageGroup,
): Promise<void> => {
  try {
    await port.releaseOperation(group);
  } catch {
    console.warn("AI quota release unavailable");
  }
};

// Reserve before entering SDK code; settle immediately before dispatch.
const gateQuota = async (call: Call): Promise<void> => {
  if (call.signal?.aborted) throw abortError(call.signal);
  const port = getQuotaPort();
  if (!port) {
    // Legacy offline unit tests run without a wired quota store. Never bypass
    // enforcement when the deployment asks for it.
    if (quotaEnforced()) throw quotaUnavailable();
    return;
  }

  let reservation: { allowed: boolean };
  try {
    reservation = await port.reserveOperation(call.group);
  } catch {
    if (quotaEnforced()) throw quotaUnavailable();
    console.warn("AI quota unavailable");
    if (call.signal?.aborted) throw abortError(call.signal);
    return;
  }
  if (!reservation.allowed) throw new AppError(AI_QUOTA_ERROR.EXCEEDED);
  if (call.signal?.aborted) {
    await releasePreDispatch(port, call.group);
    throw abortError(call.signal);
  }

  try {
    await port.settleOperation(call.group);
  } catch {
    if (quotaEnforced()) throw quotaUnavailable();
    console.warn("AI quota settlement unavailable");
    if (call.signal?.aborted) throw abortError(call.signal);
    return;
  }
  if (call.signal?.aborted) throw abortError(call.signal);
};

interface Call {
  group: UsageGroup;
  feature: UsageStart["feature"];
  model: string;
  signal?: AbortSignal;
}

function tokens(value: number | undefined) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0
    ? value
    : null;
}

// Scope only the SDK call. Its singleton client can serve many owners concurrently.
const observation = new AsyncLocalStorage<Observation>();
class Observation {
  readonly call: Call;
  private active?: { id: string; time: number; inserted: Promise<boolean> };
  private readonly writer = getUsageWriter();
  constructor(call: Call) {
    this.call = call;
  }

  start() {
    if (!this.writer) return;
    const { group, feature, model } = this.call;
    const id = randomUUID();
    const time = performance.now();
    const inserted = this.writer
      .start({
        attemptId: id,
        ownerId: group.ownerId,
        groupId: group.groupId,
        groupStartedAt: group.groupStartedAt,
        startedAt: new Date(),
        feature,
        model:
          /^[\w][\w.:/-]{0,127}$/.test(model) && !model.includes("://")
            ? model
            : "unknown",
      })
      .then(
        () => true,
        () => {
          console.warn("AI usage insert unavailable");
          return false;
        },
      );
    this.active = { id, time, inserted };
  }

  finish(outcome: UsageFinish["outcome"], usage?: CompletionUsage | null) {
    const current = this.active;
    const writer = this.writer;
    if (!current || !writer) return;
    this.active = undefined;
    const terminal = {
      attemptId: current.id,
      finishedAt: new Date(),
      latencyMs: Math.round(performance.now() - current.time),
      outcome,
      inputTokens: tokens(usage?.prompt_tokens),
      outputTokens: tokens(usage?.completion_tokens),
    };
    // Order the two writes without delaying the provider or the client on storage.
    void current.inserted
      .then((inserted) => {
        if (inserted) return writer.finish(terminal);
      })
      .catch(() => console.warn("AI usage settlement unavailable"));
  }
  fail(usage?: CompletionUsage | null) {
    const signal = this.call.signal;
    this.finish(
      signal?.aborted && signal.reason?.name !== "TimeoutError"
        ? "cancelled"
        : "error",
      usage,
    );
  }
}

// One SDK call may dispatch several times. Never inspect the request or response body here.
export const usageFetch: typeof fetch = async (input, init) => {
  const attempt = observation.getStore();
  if (!attempt || init?.signal?.aborted) return fetch(input, init);
  attempt.start();
  try {
    const response = await fetch(input, init);
    if (!response.ok) attempt.fail();
    return response;
  } catch (error) {
    attempt.fail();
    throw error;
  }
};

export async function measureCompletion<
  T extends { usage?: CompletionUsage | null },
>(call: Call, operation: () => Promise<T>): Promise<T> {
  await gateQuota(call);
  const attempt = new Observation(call);
  try {
    const result = await observation.run(attempt, operation);
    attempt.finish("success", result.usage);
    return result;
  } catch (error) {
    attempt.fail();
    throw error;
  }
}

export async function measureStream(
  call: Call,
  open: () => Promise<AsyncIterable<ChatCompletionChunk>>,
): Promise<AsyncIterable<ChatCompletionChunk>> {
  await gateQuota(call);
  const attempt = new Observation(call);
  let source: AsyncIterable<ChatCompletionChunk>;
  try {
    source = await observation.run(attempt, open);
  } catch (error) {
    attempt.fail();
    throw error;
  }

  async function* observe() {
    let usage: CompletionUsage | undefined;
    let completed = false;
    try {
      for await (const chunk of source) {
        // The last chunk may carry only usage, without a choice or text.
        if (chunk.usage) usage = chunk.usage;
        yield chunk;
      }
      completed = true;
    } finally {
      if (completed && !call.signal?.aborted) attempt.finish("success", usage);
      else attempt.fail(usage);
    }
  }
  return observe();
}
