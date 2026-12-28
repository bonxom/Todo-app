import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import {
  connectChatTestMongo,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "./helpers/chatMongo.js";
import { Usage } from "../src/modules/usage/usage.model.js";
import {
  usageWriter,
  cleanupUsageForUser,
  recoverUsage,
} from "../src/modules/usage/index.js";

function attempt(startedAt = new Date()) {
  return {
    attemptId: randomUUID(),
    ownerId: new mongoose.Types.ObjectId().toString(),
    groupId: randomUUID(),
    groupStartedAt: startedAt,
    startedAt,
    feature: "agent" as const,
    model: "test-model",
  };
}

describe.skipIf(!hasChatTestMongo())("AI usage ledger", () => {
  beforeAll(async () => {
    await connectChatTestMongo("orbit_usage_test");
    await Usage.init();
  });
  afterAll(disconnectChatTestMongo);
  it("settles once, projects only allowed fields and does not resurrect deleted accounts on late completion", async () => {
    const event = { ...attempt(), prompt: "secret" };
    const result = {
      attemptId: event.attemptId,
      outcome: "success" as const,
      finishedAt: new Date(),
      latencyMs: 23,
      inputTokens: 0,
      outputTokens: null,
      raw: "secret",
    };
    await Promise.all([usageWriter.start(event), usageWriter.start(event)]);
    await Promise.all([usageWriter.finish(result), usageWriter.finish(result)]);
    await usageWriter.start(event);
    await usageWriter.finish({ ...result, outcome: "error", inputTokens: 52 });
    expect(await Usage.countDocuments({ _id: event.attemptId })).toBe(1);
    expect(await Usage.findById(event.attemptId).lean()).toEqual({
      _id: event.attemptId,
      groupId: event.groupId,
      groupStartedAt: event.groupStartedAt,
      startedAt: event.startedAt,
      ownerId: new mongoose.Types.ObjectId(event.ownerId),
      model: event.model,
      feature: event.feature,
      outcome: "success",
      finishedAt: result.finishedAt,
      latencyMs: 23,
      inputTokens: 0,
      outputTokens: null,
    });
    const other = attempt();
    await usageWriter.start(other);
    await mongoose.connection.transaction(async (session) =>
      cleanupUsageForUser(event.ownerId, session),
    );
    await usageWriter.finish(result);
    expect(await Usage.findById(event.attemptId)).toBeNull();
    expect(await Usage.findById(other.attemptId)).not.toBeNull();
  });
  it("recovers only abandoned attempts as unknown and expires data after 90 days", async () => {
    const expired = attempt(new Date(Date.now() - 3601000));
    const recent = attempt();
    await usageWriter.start(expired);
    await usageWriter.start(recent);
    await recoverUsage();
    expect(await Usage.findById(expired.attemptId)).toMatchObject({
      outcome: "unknown",
      inputTokens: null,
      outputTokens: null,
      latencyMs: null,
      finishedAt: null,
    });
    expect(await Usage.findById(recent.attemptId)).toMatchObject({
      outcome: "pending",
    });
    expect(await Usage.collection.indexes()).toContainEqual(
      expect.objectContaining({
        key: { startedAt: 1 },
        expireAfterSeconds: 7776000,
      }),
    );
  });
});
