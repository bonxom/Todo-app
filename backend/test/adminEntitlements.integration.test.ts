import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import * as usageModule from "../src/modules/usage/index.js";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

const CONFIG_KEYS = [
  "ADMIN_WRITES_ENABLED",
  "AI_QUOTA_ENFORCE",
  "ENTITLEMENTS_ENFORCEMENT",
  "PLAN_FREE_AI_OPERATIONS_PER_DAY",
  "PLAN_PRO_AI_OPERATIONS_PER_DAY",
  "PLAN_FREE_STORAGE_BYTES",
  "PLAN_PRO_STORAGE_BYTES",
] as const;

type Accounts = Awaited<ReturnType<typeof seedAccounts>>;
type Group = { ownerId: string; groupId: string; groupStartedAt: Date };
type Reserve = (group: Group) => Promise<{ allowed: boolean }>;

const col = (name: string) => mongoose.connection.collection(name);
const USERS = () => col("users");
const EVENTS = () => col("account_entitlement_events");
const NOW = new Date("2026-12-29T12:00:00.000Z");
const DAY = "2026-12-29";

let accounts: Accounts;
let savedEnv: Record<string, string | undefined> = {};

function reserveOperation(): Reserve {
  const candidate = usageModule as unknown as Record<string, unknown>;
  if (typeof candidate.reserveOperation !== "function") {
    throw new Error("usage barrel must export reserveOperation");
  }
  return candidate.reserveOperation as Reserve;
}

function group(ownerId: string, id: string): Group {
  return {
    ownerId,
    groupId: `entitlement-${id}`,
    groupStartedAt: NOW,
  };
}

async function setUserPlan(
  id: string,
  fields: { plan?: string; planRevision?: number },
): Promise<void> {
  await USERS().updateOne(
    { _id: new mongoose.Types.ObjectId(id) },
    { $set: fields },
  );
}

async function seedAttachment(ownerId: string, size: number): Promise<void> {
  const attachment = {
    _id: `attachment-${ownerId}-${size}`,
    userId: new mongoose.Types.ObjectId(ownerId),
    conversationId: "conversation-fixture",
    objectKey: `private/object/${ownerId}/${size}`,
    name: "private-sentinel.pdf",
    mimeType: "application/pdf",
    size,
    state: "attached",
    createdAt: NOW,
    updatedAt: NOW,
  };
  await mongoose.connection
    .db!.collection<typeof attachment>("attachments")
    .insertOne(attachment);
}

function changePlan(
  token: string,
  targetId: string,
  body: Record<string, unknown>,
) {
  return api(token).put(`/api/admin/users/${targetId}/plan`).send(body);
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);

beforeEach(async () => {
  savedEnv = Object.fromEntries(
    CONFIG_KEYS.map((key) => [key, process.env[key]]),
  );
  for (const key of CONFIG_KEYS) delete process.env[key];
  process.env.ADMIN_WRITES_ENABLED = "true";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  for (const name of [
    "ai_quota_guards",
    "ai_quota_policies",
    "ai_quota_daily",
    "ai_quota_reservations",
    "ai_quota_audit_events",
    "attachments",
    "account_entitlement_events",
  ]) {
    await col(name).deleteMany({});
  }
  accounts = await seedAccounts();
});

afterEach(() => {
  for (const key of CONFIG_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("account entitlements", () => {
  it("projects exact owner summary with UTC usage, storage and configured limits", async () => {
    const { user, admin } = accounts;
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "10";
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "20";
    process.env.PLAN_FREE_STORAGE_BYTES = "100";
    process.env.PLAN_PRO_STORAGE_BYTES = "200";
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.AI_QUOTA_ENFORCE = "report_only";

    const free = await api(user.token)
      .get("/api/entitlements/me")
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    expect(Object.keys(free.body).sort()).toEqual([
      "limits",
      "mode",
      "plan",
      "planRevision",
      "usage",
    ]);
    expect(Object.keys(free.body.limits).sort()).toEqual([
      "aiOperationsPerDay",
      "overrideLimit",
      "planDefaultAiOperationsPerDay",
      "storageBytes",
    ]);
    expect(Object.keys(free.body.usage).sort()).toEqual([
      "aiOperationsToday",
      "aiOverLimitToday",
      "aiRemainingToday",
      "dayStart",
      "resetsAt",
      "storageBytes",
      "storageOverLimit",
    ]);
    expect(free.body).toEqual({
      plan: "FREE",
      planRevision: 0,
      mode: "enforce",
      limits: {
        planDefaultAiOperationsPerDay: 10,
        overrideLimit: null,
        aiOperationsPerDay: 10,
        storageBytes: 100,
      },
      usage: {
        aiOperationsToday: 0,
        aiRemainingToday: 10,
        aiOverLimitToday: false,
        storageBytes: 0,
        storageOverLimit: false,
        dayStart: "2026-12-29T00:00:00.000Z",
        resetsAt: "2026-12-30T00:00:00.000Z",
      },
    });

    await seedAttachment(user.id, 150);
    await setUserPlan(user.id, { plan: "PRO", planRevision: 3 });
    const pro = await api(user.token).get("/api/entitlements/me").expect(200);
    expect(pro.body).toMatchObject({
      plan: "PRO",
      planRevision: 3,
      limits: {
        planDefaultAiOperationsPerDay: 20,
        overrideLimit: null,
        aiOperationsPerDay: 20,
        storageBytes: 200,
      },
      usage: {
        storageBytes: 150,
        storageOverLimit: false,
      },
    });

    await api("invalid-token").get("/api/entitlements/me").expect(401);
    const detail = await api(admin.token)
      .get(`/api/admin/users/${user.id}/entitlements`)
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    expect(Object.keys(detail.body).sort()).toEqual([
      "account",
      "limits",
      "mode",
      "recentPlanEvents",
      "usage",
    ]);
    expect(Object.keys(detail.body.account).sort()).toEqual([
      "email",
      "id",
      "plan",
      "planRevision",
    ]);
    expect(JSON.stringify(detail.body)).not.toContain("private-sentinel");
  });

  it("applies plan defaults and overrides to daily quota across upgrade and downgrade", async () => {
    const { admin, user } = accounts;
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "2";
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "4";
    process.env.PLAN_FREE_STORAGE_BYTES = "100";
    process.env.PLAN_PRO_STORAGE_BYTES = "5000";
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    const reserve = reserveOperation();
    await seedAttachment(user.id, 150);
    const before = await USERS().findOne({
      _id: new mongoose.Types.ObjectId(user.id),
    });

    expect((await reserve(group(user.id, "one"))).allowed).toBe(true);
    expect((await reserve(group(user.id, "two"))).allowed).toBe(true);
    expect((await reserve(group(user.id, "three"))).allowed).toBe(false);

    const upgrade = await changePlan(admin.token, user.id, {
      plan: "PRO",
      expectedPlanRevision: 0,
      reasonCode: "SUPPORT_REQUEST",
    });
    expect(upgrade.status).toBe(200);
    expect(Object.keys(upgrade.body).sort()).toEqual(["account", "eventId"]);
    expect(upgrade.body.account).toMatchObject({
      id: user.id,
      email: user.email,
      plan: "PRO",
      planRevision: 1,
    });

    const owner = await api(user.token).get("/api/entitlements/me").expect(200);
    expect(owner.body).toMatchObject({
      plan: "PRO",
      limits: {
        planDefaultAiOperationsPerDay: 4,
        overrideLimit: null,
        aiOperationsPerDay: 4,
        storageBytes: 5000,
      },
      usage: {
        aiOperationsToday: 2,
        aiRemainingToday: 2,
        aiOverLimitToday: false,
        storageBytes: 150,
        storageOverLimit: false,
      },
    });
    expect((await reserve(group(user.id, "three"))).allowed).toBe(false);
    expect((await reserve(group(user.id, "four"))).allowed).toBe(true);
    const dailyQuota = mongoose.connection.db!.collection<{
      _id: string;
      used: number;
    }>("ai_quota_daily");
    const dailyKey = { _id: `${user.id}:${DAY}` };
    expect(await dailyQuota.findOne(dailyKey)).toMatchObject({ used: 3 });

    await api(admin.token)
      .put("/api/admin/quota")
      .send({
        ownerId: user.id,
        dailyLimit: 1,
        expectedRevision: 0,
        reasonCode: "SUPPORT_REQUEST",
      })
      .expect(200);
    const downgrade = await changePlan(admin.token, user.id, {
      plan: "FREE",
      expectedPlanRevision: 1,
      reasonCode: "CORRECTION",
    });
    expect(downgrade.status).toBe(200);
    expect(downgrade.body.account).toMatchObject({
      plan: "FREE",
      planRevision: 2,
    });

    const downgraded = await api(user.token)
      .get("/api/entitlements/me")
      .expect(200);
    expect(downgraded.body).toMatchObject({
      plan: "FREE",
      planRevision: 2,
      limits: {
        planDefaultAiOperationsPerDay: 2,
        overrideLimit: 1,
        aiOperationsPerDay: 1,
        storageBytes: 100,
      },
      usage: {
        aiOperationsToday: 3,
        aiRemainingToday: 0,
        aiOverLimitToday: true,
        storageBytes: 150,
        storageOverLimit: true,
      },
    });
    expect((await reserve(group(user.id, "five"))).allowed).toBe(false);
    expect(await dailyQuota.findOne(dailyKey)).toMatchObject({ used: 3 });
    expect(await col("attachments").countDocuments({})).toBe(1);
    expect(
      await col("ai_quota_policies").findOne({
        _id: new mongoose.Types.ObjectId(user.id),
      }),
    ).toMatchObject({ overrideLimit: 1, revision: 1 });

    const after = await USERS().findOne({
      _id: new mongoose.Types.ObjectId(user.id),
    });
    expect(after).toMatchObject({
      role: before?.role,
      status: before?.status,
      sessionVersion: before?.sessionVersion,
      accessRevision: before?.accessRevision,
    });
    await api(user.token).get("/api/admin/overview").expect(403);
  });

  it("loads validations, writes flag and uses one active transaction event", async () => {
    const { admin, user, other } = accounts;
    const valid = {
      plan: "PRO",
      expectedPlanRevision: 0,
      reasonCode: "SECURITY",
    };

    await changePlan(admin.token, user.id, {
      ...valid,
      unexpected: true,
    }).expect(400);
    await changePlan(admin.token, user.id, { ...valid, plan: "GOLD" }).expect(
      400,
    );
    await changePlan(admin.token, user.id, {
      ...valid,
      expectedPlanRevision: -1,
    }).expect(400);
    await changePlan(admin.token, user.id, {
      ...valid,
      reasonCode: "PILOT",
    }).expect(400);
    await changePlan(admin.token, "bad-id", valid).expect(400);
    await changePlan(
      admin.token,
      new mongoose.Types.ObjectId().toString(),
      valid,
    ).expect(404);
    await api(user.token)
      .put(`/api/admin/users/${other.id}/plan`)
      .send(valid)
      .expect(403);
    await changePlan(admin.token, admin.id, valid).expect(403);
    await api(admin.token)
      .get("/api/admin/users/bad-id/entitlements")
      .expect(400);
    await api(admin.token)
      .get(
        `/api/admin/users/${new mongoose.Types.ObjectId().toString()}/entitlements`,
      )
      .expect(404);
    await api(user.token)
      .get(`/api/admin/users/${other.id}/entitlements`)
      .expect(403);

    process.env.ADMIN_WRITES_ENABLED = "false";
    const disabled = await changePlan(admin.token, user.id, valid);
    expect(disabled.status).toBe(503);
    expect(disabled.headers["cache-control"]).toBe("private, no-store");
    expect(disabled.body.code).toBe("ADMIN_WRITES_DISABLED");
    await api(admin.token)
      .get(`/api/admin/users/${user.id}/entitlements`)
      .expect(200);
    process.env.ADMIN_WRITES_ENABLED = "true";

    const first = await changePlan(admin.token, user.id, valid);
    expect(first.status).toBe(200);
    const unchanged = await changePlan(admin.token, user.id, {
      plan: "PRO",
      expectedPlanRevision: 1,
      reasonCode: "POLICY",
    });
    expect(unchanged.status).toBe(409);
    const stale = await changePlan(admin.token, user.id, valid);
    expect(stale.status).toBe(409);

    const events = await EVENTS().find({}).toArray();
    expect(events).toHaveLength(1);
    expect(Object.keys(events[0]).sort()).toEqual(
      [
        "_id",
        "action",
        "actorId",
        "after",
        "before",
        "occurredAt",
        "reasonCode",
        "requestId",
        "targetId",
      ].sort(),
    );
    expect(events[0]).toMatchObject({
      action: "SET_PLAN",
      reasonCode: "SECURITY",
      before: { plan: "FREE", planRevision: 0 },
      after: { plan: "PRO", planRevision: 1 },
    });
    expect(String(events[0].actorId)).toBe(admin.id);
    expect(String(events[0].targetId)).toBe(user.id);
    expect(JSON.stringify(events[0])).not.toContain(user.email);
    expect(String(events[0]._id)).toBe(first.body.eventId);

    const read = await api(admin.token)
      .get(`/api/admin/users/${user.id}/entitlements`)
      .expect(200);
    expect(read.body.recentPlanEvents).toHaveLength(1);
    expect(read.body.recentPlanEvents[0]).toMatchObject({
      id: first.body.eventId,
      action: "SET_PLAN",
      reasonCode: "SECURITY",
    });
  });

  it("rolls back plan and revision when plan event insertion fails", async () => {
    const { admin, user } = accounts;
    const events = EVENTS();
    const insertOne = events.insertOne.bind(events);
    const insertMany = events.insertMany.bind(events);
    const fail = () => Promise.reject(new Error("event storage unavailable"));
    events.insertOne = fail as unknown as typeof events.insertOne;
    events.insertMany = fail as unknown as typeof events.insertMany;
    const input = {
      plan: "PRO",
      expectedPlanRevision: 0,
      reasonCode: "POLICY",
    };
    try {
      const failed = await changePlan(admin.token, user.id, input);
      expect(failed.status).toBeGreaterThanOrEqual(500);
      expect(failed.headers["cache-control"]).toBe("private, no-store");
      expect(JSON.stringify(failed.body)).not.toContain(
        "event storage unavailable",
      );
      const stored = await USERS().findOne({
        _id: new mongoose.Types.ObjectId(user.id),
      });
      expect(stored).toMatchObject({ plan: "FREE", planRevision: 0 });
      expect(await EVENTS().countDocuments({})).toBe(0);
    } finally {
      events.insertOne = insertOne;
      events.insertMany = insertMany;
    }
    const retry = await changePlan(admin.token, user.id, input).expect(200);
    expect(retry.body.account.planRevision).toBe(1);
    expect(await EVENTS().countDocuments({})).toBe(1);
    await api(admin.token).get("/api/admin/overview").expect(200);
  });
});
