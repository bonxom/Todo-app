import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import { setupAdminDb, teardownAdminDb } from "./helpers/adminFixture.js";
import { migrateAccountEntitlements } from "../src/modules/entitlements/accountPlan.js";

const users = () => mongoose.connection.collection("users");
const events = () =>
  mongoose.connection.collection("account_entitlement_events");
const quota = (name: string) => mongoose.connection.collection(name);

describe.skipIf(!hasChatTestMongo())("account entitlements migration", () => {
  beforeAll(setupAdminDb);
  afterAll(teardownAdminDb);
  beforeEach(async () => {
    await users().deleteMany({});
    await events().deleteMany({});
    for (const name of [
      "ai_quota_guards",
      "ai_quota_policies",
      "ai_quota_daily",
      "ai_quota_reservations",
      "ai_quota_audit_events",
      "admin_staff_access",
    ]) {
      await quota(name).deleteMany({});
    }
  });

  it("backfills missing fields once, preserves values, reports unknown without repair, and leaves unrelated state untouched", async () => {
    const at = new Date("2026-01-02T03:04:05.006Z");
    const legacyId = new mongoose.Types.ObjectId();
    const existingId = new mongoose.Types.ObjectId();
    const unknownId = new mongoose.Types.ObjectId();
    const rawLegacy = {
      _id: legacyId,
      name: "Legacy User",
      email: "legacy@example.test",
      role: "ADMIN",
      status: "SUSPENDED",
      sessionVersion: 4,
      accessRevision: 9,
      createdAt: at,
      updatedAt: at,
    };
    const rawExisting = {
      _id: existingId,
      name: "Existing Pro",
      email: "existing@example.test",
      role: "USER",
      status: "ACTIVE",
      plan: "PRO",
      planRevision: 3,
      sessionVersion: 2,
      accessRevision: 5,
      createdAt: at,
      updatedAt: at,
    };
    const rawUnknown = {
      _id: unknownId,
      name: "Corrupt Plan",
      email: "corrupt@example.test",
      role: "USER",
      status: "ACTIVE",
      plan: "ENTERPRISE",
      planRevision: -1,
      sessionVersion: 1,
      accessRevision: 1,
      createdAt: at,
      updatedAt: at,
    };
    await users().insertMany([rawLegacy, rawExisting, rawUnknown]);

    const guardId = new mongoose.Types.ObjectId(existingId);
    const quotaBefore = {
      guard: { _id: guardId, serial: 7 },
    };
    await quota("ai_quota_guards").insertOne(quotaBefore.guard);
    await quota("ai_quota_policies").insertOne({
      _id: guardId,
      overrideLimit: 5,
      revision: 4,
      updatedAt: at,
    });
    const daily = {
      _id: `${existingId}:2026-01-02`,
      ownerId: guardId,
      day: "2026-01-02",
      used: 2,
      wouldDeny: 0,
      updatedAt: at,
      expiresAt: new Date(Date.now() + 90 * 86_400_000),
    };
    const dailyQuota =
      mongoose.connection.db!.collection<typeof daily>("ai_quota_daily");
    await dailyQuota.insertOne(daily);
    await quota("admin_staff_access").insertOne({
      accountId: guardId,
      recovery: true,
      capabilities: ["accounts.managePlans"],
      revision: 1,
      createdAt: at,
      updatedAt: at,
    });
    const p2bBefore = {
      guard: await quota("ai_quota_guards").findOne({ _id: guardId }),
      policy: await quota("ai_quota_policies").findOne({ _id: guardId }),
      daily: await dailyQuota.findOne({ _id: daily._id }),
      grants: await quota("admin_staff_access").findOne({ accountId: guardId }),
    };

    const first = await migrateAccountEntitlements();
    expect(first.plans).toBeGreaterThanOrEqual(1);
    expect(first.revisions).toBeGreaterThanOrEqual(1);
    expect(first.unknown).toBe(1);

    expect(await users().findOne({ _id: legacyId })).toMatchObject({
      plan: "FREE",
      planRevision: 0,
      role: "ADMIN",
      status: "SUSPENDED",
      sessionVersion: 4,
      accessRevision: 9,
      createdAt: at,
      updatedAt: at,
    });
    expect(await users().findOne({ _id: existingId })).toMatchObject({
      plan: "PRO",
      planRevision: 3,
      sessionVersion: 2,
      accessRevision: 5,
    });
    expect(await users().findOne({ _id: unknownId })).toMatchObject({
      plan: "ENTERPRISE",
      planRevision: -1,
    });
    expect(p2bBefore).toEqual({
      guard: await quota("ai_quota_guards").findOne({ _id: guardId }),
      policy: await quota("ai_quota_policies").findOne({ _id: guardId }),
      daily: await dailyQuota.findOne({ _id: daily._id }),
      grants: await quota("admin_staff_access").findOne({ accountId: guardId }),
    });

    const indexes = await events().indexes();
    expect(indexes).toContainEqual(
      expect.objectContaining({
        name: "plan_events_retention_365d",
        expireAfterSeconds: 365 * 24 * 60 * 60,
        key: { occurredAt: 1 },
      }),
    );
    expect(indexes).toContainEqual(
      expect.objectContaining({
        name: "plan_events_target_time",
        key: { targetId: 1, occurredAt: -1, _id: -1 },
      }),
    );

    const snapshot = await Promise.all(
      [legacyId, existingId, unknownId].map((id) =>
        users().findOne({ _id: id }),
      ),
    );
    const second = await migrateAccountEntitlements();
    expect(second).toEqual({ plans: 0, revisions: 0, unknown: 1 });
    const after = await Promise.all(
      [legacyId, existingId, unknownId].map((id) =>
        users().findOne({ _id: id }),
      ),
    );
    expect(after).toEqual(snapshot);
  });
});
