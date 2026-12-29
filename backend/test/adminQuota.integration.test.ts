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

type AccountKey = "admin" | "peer" | "user" | "other";
type Accounts = Record<
  AccountKey,
  {
    id: string;
    token: string;
    refreshToken: string;
    email: string;
    password: string;
  }
>;
type UsageGroup = {
  ownerId: string;
  groupId: string;
  groupStartedAt: Date;
};
type QuotaOps = {
  reserveOperation(group: UsageGroup): Promise<{ allowed: boolean }>;
  settleOperation(group: UsageGroup): Promise<unknown>;
  releaseOperation(group: UsageGroup): Promise<unknown>;
};

const CONFIG_KEYS = [
  "ADMIN_WRITES_ENABLED",
  "ENTITLEMENTS_ENFORCEMENT",
  "PLAN_FREE_AI_OPERATIONS_PER_DAY",
  "PLAN_PRO_AI_OPERATIONS_PER_DAY",
];
const QUOTA_COLLECTIONS = [
  "ai_quota_guards",
  "ai_quota_policies",
  "ai_quota_daily",
  "ai_quota_reservations",
];
type RawDoc = {
  _id: string | mongoose.Types.ObjectId;
  [key: string]: unknown;
};
const col = (name: string) => mongoose.connection.collection<RawDoc>(name);
const dayOf = (date: Date) => date.toISOString().slice(0, 10);

let accounts: Accounts;
let savedEnv: Record<string, string | undefined> = {};

function quotaOps(): QuotaOps {
  const candidate = usageModule as unknown as Record<string, unknown>;
  for (const key of [
    "reserveOperation",
    "settleOperation",
    "releaseOperation",
  ]) {
    if (typeof candidate[key] !== "function") {
      throw new Error(`usage barrel must export ${key}`);
    }
  }
  return candidate as unknown as QuotaOps;
}

function group(ownerId: string, id: string, groupStartedAt: Date): UsageGroup {
  return { ownerId, groupId: `quota-${id}`, groupStartedAt };
}

async function docsForOwner(collectionName: string, ownerId: string) {
  const docs = await col(collectionName).find({}).toArray();
  return docs.filter(
    (doc) =>
      String(doc._id) === ownerId ||
      String(doc._id).startsWith(`${ownerId}:`) ||
      String(doc.ownerId) === ownerId,
  );
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);

beforeEach(async () => {
  savedEnv = Object.fromEntries(
    CONFIG_KEYS.map((key) => [key, process.env[key]]),
  );
  process.env.ADMIN_WRITES_ENABLED = "true";
  delete process.env.ENTITLEMENTS_ENFORCEMENT;
  delete process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY;
  delete process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY;
  accounts = await seedAccounts();
  for (const name of [
    ...QUOTA_COLLECTIONS,
    "ai_quota_audit_events",
    "ai_usage_attempts",
  ]) {
    await col(name).deleteMany({});
  }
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

describe.skipIf(!hasChatTestMongo())("admin quota operations", () => {
  it("reads quota metadata and owner detail with validated private envelopes", async () => {
    const { admin, user } = accounts;
    process.env.ADMIN_WRITES_ENABLED = "false";
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "7";
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "9";

    const list = await api(admin.token)
      .get("/api/admin/quota")
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    expect(Object.keys(list.body).sort()).toEqual([
      "asOf",
      "items",
      "mode",
      "nextCursor",
      "planDefaults",
      "writesEnabled",
    ]);
    expect(list.body).toMatchObject({
      mode: "enforce",
      writesEnabled: false,
      planDefaults: { FREE: 7, PRO: 9 },
      items: [],
      nextCursor: null,
    });

    const detail = await api(admin.token)
      .get(`/api/admin/quota?ownerId=${user.id}`)
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    expect(Object.keys(detail.body).sort()).toEqual([
      "asOf",
      "mode",
      "planDefaults",
      "policy",
      "writesEnabled",
    ]);
    expect(Object.keys(detail.body.policy).sort()).toEqual([
      "effectiveDailyLimit",
      "overrideLimit",
      "ownerId",
      "plan",
      "planDefaultLimit",
      "revision",
      "today",
      "updatedAt",
    ]);
    expect(Object.keys(detail.body.policy.today).sort()).toEqual([
      "date",
      "overLimit",
      "remaining",
      "used",
      "wouldDeny",
    ]);
    expect(detail.body.policy).toMatchObject({
      ownerId: user.id,
      plan: "FREE",
      planDefaultLimit: 7,
      overrideLimit: null,
      effectiveDailyLimit: 7,
      revision: 0,
      updatedAt: null,
      today: { used: 0, wouldDeny: 0, remaining: 7, overLimit: false },
    });
    expect(detail.body.policy.today.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    await api(admin.token).get("/api/admin/quota?ownerId=bad").expect(400);
    await api(admin.token)
      .get(`/api/admin/quota?ownerId=${user.id}&mode=enforce`)
      .expect(400);
    await api(admin.token)
      .get(
        `/api/admin/quota?ownerId=${new mongoose.Types.ObjectId().toString()}`,
      )
      .expect(404);
    await api(user.token).get("/api/admin/quota").expect(403);
    await api("not-a-session").get("/api/admin/quota").expect(401);
  });

  it("sets and clears overrides once, audits metadata and rejects stale revisions", async () => {
    const { admin, user } = accounts;
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "4";
    process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "5";
    const input = {
      ownerId: user.id,
      dailyLimit: 3,
      expectedRevision: 0,
      reasonCode: "SUPPORT_REQUEST",
    };

    process.env.ADMIN_WRITES_ENABLED = "false";
    const disabled = await api(admin.token).put("/api/admin/quota").send(input);
    expect(disabled.status).toBe(403);
    expect(disabled.headers["cache-control"]).toBe("private, no-store");
    process.env.ADMIN_WRITES_ENABLED = "true";
    await api(user.token).put("/api/admin/quota").send(input).expect(403);

    const sentinel = "private-sentinel@example.test";
    const invalid = await api(admin.token)
      .put("/api/admin/quota")
      .send({ ...input, [sentinel]: true });
    expect(invalid.status).toBe(400);
    expect(JSON.stringify(invalid.body)).not.toContain(sentinel);
    for (const dailyLimit of [-1, 1.5, 1_000_001, "2"]) {
      await api(admin.token)
        .put("/api/admin/quota")
        .send({ ...input, dailyLimit })
        .expect(400);
    }

    const put = await api(admin.token)
      .put("/api/admin/quota")
      .send(input)
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    expect(Object.keys(put.body).sort()).toEqual(["eventId", "policy"]);
    expect(put.body.policy).toMatchObject({
      ownerId: user.id,
      overrideLimit: 3,
      effectiveDailyLimit: 3,
      planDefaultLimit: 4,
      revision: 1,
    });
    expect(put.body.eventId).toEqual(expect.any(String));
    const policies = await docsForOwner("ai_quota_policies", user.id);
    expect(policies).toHaveLength(1);
    expect(policies[0]).toMatchObject({ overrideLimit: 3, revision: 1 });

    let events = await col("ai_quota_audit_events").find({}).toArray();
    expect(events).toHaveLength(1);
    expect(String(events[0].actorId)).toBe(admin.id);
    expect(String(events[0].targetId)).toBe(user.id);
    expect(events[0]).toMatchObject({
      action: "SET_OVERRIDE",
      reasonCode: "SUPPORT_REQUEST",
      revision: 1,
      before: { overrideLimit: null },
      after: { overrideLimit: 3 },
      requestId: expect.any(String),
    });

    const stale = await api(admin.token).put("/api/admin/quota").send(input);
    expect(stale.status).toBe(409);
    expect(await col("ai_quota_audit_events").countDocuments({})).toBe(1);
    const listed = await api(admin.token).get("/api/admin/quota").expect(200);
    expect(
      listed.body.items.map((item: { ownerId: string }) => item.ownerId),
    ).toEqual([user.id]);

    const clear = await api(admin.token)
      .put("/api/admin/quota")
      .send({
        ownerId: user.id,
        dailyLimit: null,
        expectedRevision: 1,
        reasonCode: "CORRECTION",
      })
      .expect(200);
    expect(clear.body.policy).toMatchObject({
      overrideLimit: null,
      effectiveDailyLimit: 4,
      revision: 2,
    });
    events = await col("ai_quota_audit_events").find({}).toArray();
    expect(events).toHaveLength(2);
    expect(
      events.find((event) => event.action === "CLEAR_OVERRIDE"),
    ).toMatchObject({
      reasonCode: "CORRECTION",
      revision: 2,
      before: { overrideLimit: 3 },
      after: { overrideLimit: null },
    });
    const afterClear = await api(admin.token)
      .get("/api/admin/quota")
      .expect(200);
    expect(afterClear.body.items).toEqual([]);
    const detail = await api(admin.token)
      .get(`/api/admin/quota?ownerId=${user.id}`)
      .expect(200);
    expect(detail.body.policy).toMatchObject({
      overrideLimit: null,
      revision: 2,
      effectiveDailyLimit: 4,
    });
  });

  it("serializes concurrent override writes so one revision wins with one audit event", async () => {
    const { admin, user } = accounts;
    const write = (dailyLimit: number) =>
      api(admin.token).put("/api/admin/quota").send({
        ownerId: user.id,
        dailyLimit,
        expectedRevision: 0,
        reasonCode: "POLICY",
      });
    const responses = await Promise.all([write(2), write(3)]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ]);
    expect(await col("ai_quota_audit_events").countDocuments({})).toBe(1);
    const winner = responses.find((response) => response.status === 200)!;
    const policy = await docsForOwner("ai_quota_policies", user.id);
    expect(policy).toHaveLength(1);
    expect(policy[0]).toMatchObject({
      overrideLimit: winner.body.policy.overrideLimit,
      revision: 1,
    });
  });

  it("rolls back an override when audit insertion fails and permits clean retry", async () => {
    const { admin, user } = accounts;
    const input = {
      ownerId: user.id,
      dailyLimit: 5,
      expectedRevision: 0,
      reasonCode: "SECURITY",
    };
    const audit = col("ai_quota_audit_events");
    const insertOne = audit.insertOne.bind(audit);
    const insertMany = audit.insertMany.bind(audit);
    const fail = () => Promise.reject(new Error("audit unavailable"));
    audit.insertOne = fail as unknown as typeof audit.insertOne;
    audit.insertMany = fail as unknown as typeof audit.insertMany;
    try {
      const failed = await api(admin.token).put("/api/admin/quota").send(input);
      expect(failed.status).toBeGreaterThanOrEqual(500);
      expect(failed.headers["cache-control"]).toBe("private, no-store");
      expect(JSON.stringify(failed.body)).not.toContain("audit unavailable");
      expect(await docsForOwner("ai_quota_policies", user.id)).toEqual([]);
      expect(await col("ai_quota_audit_events").countDocuments({})).toBe(0);
    } finally {
      audit.insertOne = insertOne;
      audit.insertMany = insertMany;
    }
    const retry = await api(admin.token)
      .put("/api/admin/quota")
      .send(input)
      .expect(200);
    expect(retry.body.policy).toMatchObject({
      overrideLimit: 5,
      revision: 1,
    });
    expect(await col("ai_quota_audit_events").countDocuments({})).toBe(1);
  });

  it("enforces one remaining operation across concurrent distinct groups and stores no usage attempt", async () => {
    const { user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "1";
    const ops = quotaOps();
    const at = new Date("2026-12-29T10:00:00.000Z");
    const first = group(user.id, "concurrent-a", at);
    const second = group(user.id, "concurrent-b", at);
    const results = await Promise.all([
      ops.reserveOperation(first),
      ops.reserveOperation(second),
    ]);
    expect(results.filter((result) => result.allowed)).toHaveLength(1);
    expect(results.filter((result) => !result.allowed)).toHaveLength(1);
    const daily = await col("ai_quota_daily").findOne({
      _id: `${user.id}:${dayOf(at)}`,
    });
    expect(daily).toMatchObject({ used: 1, wouldDeny: 0 });
    const claims = await docsForOwner("ai_quota_reservations", user.id);
    expect(claims.map((claim) => claim.status).sort()).toEqual([
      "denied",
      "reserved",
    ]);
    expect(await col("ai_usage_attempts").countDocuments({})).toBe(0);
  });

  it("allows concurrent duplicates of one group once near the limit", async () => {
    const { user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "1";
    const ops = quotaOps();
    const at = new Date("2026-12-29T10:30:00.000Z");
    const duplicate = group(user.id, "same-concurrent", at);
    const results = await Promise.all([
      ops.reserveOperation(duplicate),
      ops.reserveOperation(duplicate),
      ops.reserveOperation(duplicate),
    ]);
    expect(results.map((result) => result.allowed)).toEqual([true, true, true]);
    expect(
      await col("ai_quota_daily").findOne({
        _id: `${user.id}:${dayOf(at)}`,
      }),
    ).toMatchObject({ used: 1, wouldDeny: 0 });
    expect(await docsForOwner("ai_quota_reservations", user.id)).toHaveLength(
      1,
    );
  });

  it("reports over-limit admissions and reopens denied claims in report_only", async () => {
    const { admin, user } = accounts;
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "2";
    const ops = quotaOps();
    const now = new Date();
    const at = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12),
    );
    const day = dayOf(at);
    for (const id of ["one", "two", "three"]) {
      const result = await ops.reserveOperation(group(user.id, id, at));
      expect(result.allowed).toBe(true);
    }
    const dailyId = `${user.id}:${day}`;
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 3,
        wouldDeny: 1,
      },
    );
    const detail = await api(admin.token)
      .get(`/api/admin/quota?ownerId=${user.id}`)
      .expect(200);
    expect(detail.body.policy.today).toMatchObject({
      date: day,
      used: 3,
      wouldDeny: 1,
      remaining: 0,
      overLimit: true,
    });

    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    const deniedGroup = group(user.id, "four", at);
    expect((await ops.reserveOperation(deniedGroup)).allowed).toBe(false);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 3,
      },
    );
    delete process.env.ENTITLEMENTS_ENFORCEMENT;
    expect((await ops.reserveOperation(deniedGroup)).allowed).toBe(true);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 4,
        wouldDeny: 1,
      },
    );
    expect(
      await col("ai_quota_reservations").findOne({
        _id: `${user.id}:${deniedGroup.groupId}`,
      }),
    ).toMatchObject({ status: "reserved" });
  });

  it("uses an owner override before the plan default and falls back after clearing", async () => {
    const { admin, user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "5";
    await api(admin.token)
      .put("/api/admin/quota")
      .send({
        ownerId: user.id,
        dailyLimit: 1,
        expectedRevision: 0,
        reasonCode: "SUPPORT_REQUEST",
      })
      .expect(200);
    const ops = quotaOps();
    const at = new Date("2026-12-29T11:00:00.000Z");
    expect((await ops.reserveOperation(group(user.id, "a", at))).allowed).toBe(
      true,
    );
    expect((await ops.reserveOperation(group(user.id, "b", at))).allowed).toBe(
      false,
    );
    await api(admin.token)
      .put("/api/admin/quota")
      .send({
        ownerId: user.id,
        dailyLimit: null,
        expectedRevision: 1,
        reasonCode: "CORRECTION",
      })
      .expect(200);
    expect((await ops.reserveOperation(group(user.id, "c", at))).allowed).toBe(
      true,
    );
    expect(
      await col("ai_quota_daily").findOne({
        _id: `${user.id}:${dayOf(at)}`,
      }),
    ).toMatchObject({ used: 2 });
  });

  it("settles and releases exactly once, ignores duplicates and keeps stale claims counted", async () => {
    const { user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "2";
    const ops = quotaOps();
    const at = new Date("2026-12-29T12:00:00.000Z");
    const dailyId = `${user.id}:${dayOf(at)}`;
    const first = group(user.id, "settle", at);
    const second = group(user.id, "release", at);
    const third = group(user.id, "stale-next", at);

    expect((await ops.reserveOperation(first)).allowed).toBe(true);
    await ops.settleOperation(first);
    await ops.settleOperation(first);
    expect((await ops.reserveOperation(first)).allowed).toBe(true);
    expect(
      await col("ai_quota_reservations").findOne({
        _id: `${user.id}:${first.groupId}`,
      }),
    ).toMatchObject({ status: "consumed" });
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 1,
      },
    );
    await ops.releaseOperation(first);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 1,
      },
    );

    expect((await ops.reserveOperation(second)).allowed).toBe(true);
    expect((await ops.reserveOperation(second)).allowed).toBe(true);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 2,
      },
    );
    const old = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await col("ai_quota_reservations").updateOne(
      { _id: `${user.id}:${second.groupId}` },
      { $set: { createdAt: old, updatedAt: old } },
    );
    expect((await ops.reserveOperation(third)).allowed).toBe(false);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 2,
      },
    );
    await ops.releaseOperation(third);
    expect(
      await col("ai_quota_reservations").findOne({
        _id: `${user.id}:${third.groupId}`,
      }),
    ).toMatchObject({ status: "denied" });

    await ops.releaseOperation(second);
    await ops.releaseOperation(second);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 1,
      },
    );
    expect(
      await col("ai_quota_reservations").findOne({
        _id: `${user.id}:${second.groupId}`,
      }),
    ).toMatchObject({ status: "released" });
    expect((await ops.reserveOperation(second)).allowed).toBe(true);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 2,
      },
    );
    await ops.settleOperation(second);
    await ops.releaseOperation(second);
    expect(await col("ai_quota_daily").findOne({ _id: dailyId })).toMatchObject(
      {
        used: 2,
      },
    );
  });

  it("keys reservations and daily counters by groupStartedAt across UTC midnight", async () => {
    const { user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "1";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-30T00:05:00.000Z"));
    const ops = quotaOps();
    const previousDay = group(
      user.id,
      "before-midnight",
      new Date("2026-12-29T23:59:59.999Z"),
    );
    const nextDay = group(
      user.id,
      "at-midnight",
      new Date("2026-12-30T00:00:00.000Z"),
    );
    expect((await ops.reserveOperation(previousDay)).allowed).toBe(true);
    expect((await ops.reserveOperation(nextDay)).allowed).toBe(true);
    const daily29 = `${user.id}:2026-12-29`;
    const daily30 = `${user.id}:2026-12-30`;
    expect(await col("ai_quota_daily").findOne({ _id: daily29 })).toMatchObject(
      {
        used: 1,
      },
    );
    expect(await col("ai_quota_daily").findOne({ _id: daily30 })).toMatchObject(
      {
        used: 1,
      },
    );
    expect(
      await col("ai_quota_reservations").findOne({
        _id: `${user.id}:${previousDay.groupId}`,
      }),
    ).toMatchObject({ day: "2026-12-29", status: "reserved" });
    const lateNewGroup = group(
      user.id,
      "late-new-group",
      new Date("2026-12-29T23:59:59.999Z"),
    );
    expect((await ops.reserveOperation(lateNewGroup)).allowed).toBe(false);
    expect((await ops.reserveOperation(previousDay)).allowed).toBe(true);
    await ops.settleOperation(previousDay);
    expect((await ops.reserveOperation(previousDay)).allowed).toBe(true);
    expect(await col("ai_quota_daily").findOne({ _id: daily29 })).toMatchObject(
      {
        used: 1,
      },
    );
  });

  it("fails closed in enforce and continues in report_only when quota storage is unavailable", async () => {
    const { admin, user } = accounts;
    const ops = quotaOps();
    const at = new Date("2026-12-29T14:00:00.000Z");
    const blockedGroup = group(user.id, "unavailable", at);
    const failStore = () =>
      vi
        .spyOn(col("ai_quota_guards"), "updateOne")
        .mockImplementation((() =>
          Promise.reject(new Error("private store failure"))) as never);

    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    const enforceSpy = failStore();
    await expect(ops.reserveOperation(blockedGroup)).rejects.toMatchObject({
      statusCode: 503,
      code: "AI_QUOTA_UNAVAILABLE",
    });
    expect(await col("ai_usage_attempts").countDocuments({})).toBe(0);
    enforceSpy.mockRestore();

    delete process.env.ENTITLEMENTS_ENFORCEMENT;
    const reportSpy = failStore();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(ops.reserveOperation(blockedGroup)).resolves.toEqual(
      expect.objectContaining({ allowed: true }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      "private store failure",
    );
    expect(await col("ai_usage_attempts").countDocuments({})).toBe(0);
    reportSpy.mockRestore();

    const readSpy = vi
      .spyOn(col("ai_quota_policies"), "findOne")
      .mockImplementation((() =>
        Promise.reject(new Error("private store failure"))) as never);
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    const denied = await api(admin.token).get(
      `/api/admin/quota?ownerId=${user.id}`,
    );
    expect(denied.status).toBe(503);
    expect(denied.headers["cache-control"]).toBe("private, no-store");
    expect(JSON.stringify(denied.body)).not.toContain("private store failure");
    readSpy.mockRestore();
  });

  it("deletes quota state with the account and never resurrects it on late settle or release", async () => {
    const { admin, user, other } = accounts;
    process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "5";
    await api(admin.token)
      .put("/api/admin/quota")
      .send({
        ownerId: user.id,
        dailyLimit: 2,
        expectedRevision: 0,
        reasonCode: "POLICY",
      })
      .expect(200);
    const ops = quotaOps();
    const at = new Date("2026-12-29T13:00:00.000Z");
    const targetGroup = group(user.id, "delete-me", at);
    const otherGroup = group(other.id, "keep-me", at);
    expect((await ops.reserveOperation(targetGroup)).allowed).toBe(true);
    expect((await ops.reserveOperation(otherGroup)).allowed).toBe(true);
    for (const name of QUOTA_COLLECTIONS) {
      expect((await docsForOwner(name, user.id)).length).toBeGreaterThan(0);
    }
    const auditBefore = await col("ai_quota_audit_events").countDocuments({});
    expect(await col("ai_quota_audit_events").countDocuments({})).toBe(1);

    await api(user.token).delete("/api/auth/self-delete").expect(200);
    for (const name of QUOTA_COLLECTIONS) {
      expect(await docsForOwner(name, user.id)).toEqual([]);
    }
    expect(await col("ai_quota_audit_events").countDocuments({})).toBe(
      auditBefore,
    );
    expect(await docsForOwner("ai_quota_reservations", other.id)).toHaveLength(
      1,
    );

    await ops.settleOperation(targetGroup);
    await ops.releaseOperation(targetGroup);
    for (const name of QUOTA_COLLECTIONS) {
      expect(await docsForOwner(name, user.id)).toEqual([]);
    }
  });
});
