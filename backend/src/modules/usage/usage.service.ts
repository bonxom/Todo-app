import type { ClientSession, Types } from "mongoose";
import type { UsageWriter } from "../../shared/libs/usagePort.js";
import { Usage } from "./usage.model.js";

const writeOptions = { timeoutMS: 2000 };
let nextSweep = 0;

export async function recoverUsage(): Promise<void> {
  const now = Date.now();
  nextSweep = now + 15 * 60_000;
  await Usage.updateMany(
    { outcome: "pending", startedAt: { $lt: new Date(now - 3_600_000) } },
    { $set: { outcome: "unknown" } },
    writeOptions,
  );
}

export function scheduleUsageRecovery(): void {
  if (Date.now() < nextSweep || Usage.db.readyState !== 1) return;
  void recoverUsage().catch(() =>
    console.warn("AI usage recovery unavailable"),
  );
}

export const usageWriter: UsageWriter = {
  async start({
    attemptId,
    ownerId,
    groupId,
    groupStartedAt,
    model,
    feature,
    startedAt,
  }) {
    scheduleUsageRecovery();
    await Usage.updateOne(
      { _id: attemptId },
      {
        $setOnInsert: {
          ownerId,
          groupId,
          groupStartedAt,
          model,
          feature,
          startedAt,
        },
      },
      { ...writeOptions, upsert: true },
    );
  },
  async finish({
    attemptId,
    outcome,
    finishedAt,
    latencyMs,
    inputTokens,
    outputTokens,
  }) {
    // A duplicate or late terminal callback must not alter a settled or deleted row.
    await Usage.updateOne(
      { _id: attemptId, outcome: "pending" },
      { $set: { outcome, finishedAt, latencyMs, inputTokens, outputTokens } },
      writeOptions,
    );
  },
};

export async function cleanupUsageForUser(
  ownerId: Types.ObjectId | string,
  session?: ClientSession,
): Promise<void> {
  await Usage.deleteMany({ ownerId }, { session });
}
