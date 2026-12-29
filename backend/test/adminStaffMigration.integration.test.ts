import mongoose from "mongoose";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

const CAPABILITIES = [
  "overview.read",
  "accounts.read",
  "accounts.manage",
  "audit.read",
  "usage.read",
  "quotas.read",
  "quotas.manage",
  "health.read",
  "announcements.read",
  "announcements.manage",
  "controls.read",
  "controls.manage",
  "skills.read",
  "skills.manage",
  "staff.read",
  "staff.manage",
  "accounts.readPlans",
  "accounts.managePlans",
  "support.read",
] as const;
interface AccountSession {
  id: string;
  token: string;
  refreshToken: string;
  email: string;
  password: string;
}
interface Accounts {
  admin: AccountSession;
  peer: AccountSession;
  user: AccountSession;
  other: AccountSession;
}
type MigrateStaffAccess = (options: {
  recoveryIds: string[];
  apply: boolean;
}) => Promise<unknown>;
const STAFF_ACCESS = "admin_staff_access";
const STAFF_EVENTS = "staff_events";
const EVENT_KEYS = [
  "actorId",
  "afterCapabilities",
  "afterRevision",
  "beforeCapabilities",
  "beforeRevision",
  "id",
  "occurredAt",
  "operation",
  "reasonCode",
  "requestId",
  "targetId",
].sort();

const oid = (id: string) => new mongoose.Types.ObjectId(id);
const users = () => mongoose.connection.collection("users");
const staffAccess = () => mongoose.connection.collection(STAFF_ACCESS);
const staffEvents = () => mongoose.connection.collection(STAFF_EVENTS);

async function migrateStaffAccess(): Promise<MigrateStaffAccess> {
  // Dynamic lookup keeps RED a behavior failure until the admin barrel exports it.
  const module = (await import("../src/modules/admin/index.js")) as Record<
    string,
    unknown
  >;
  const candidate = module.migrateStaffAccess;
  expect(typeof candidate, "admin barrel exports migrateStaffAccess").toBe(
    "function",
  );
  if (typeof candidate !== "function") {
    throw new Error("Missing migrateStaffAccess export");
  }
  return candidate as MigrateStaffAccess;
}

async function clearStaffState(): Promise<void> {
  await Promise.all([
    staffAccess().deleteMany({}),
    staffEvents().deleteMany({}),
  ]);
}

async function seedGrant(
  id: string,
  capabilities: string[],
  revision: number,
): Promise<void> {
  const now = new Date();
  await staffAccess().updateOne(
    { accountId: oid(id) },
    {
      $set: {
        accountId: oid(id),
        recovery: false,
        capabilities,
        revision,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
}

async function snapshot(): Promise<{ access: string[]; events: string[] }> {
  const [access, events] = await Promise.all([
    staffAccess().find({}).toArray(),
    staffEvents().find({}).toArray(),
  ]);
  const canonical = (docs: unknown[]): string[] =>
    docs.map((doc) => JSON.stringify(doc)).sort();
  return { access: canonical(access), events: canonical(events) };
}

let accounts: Accounts;
beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
beforeEach(async () => {
  accounts = await seedAccounts({ staff: false });
  await clearStaffState();
});

describe.skipIf(!hasChatTestMongo())(
  "admin staff recovery migration (T24)",
  () => {
    it("dry-runs, applies only explicit recovery accounts and is idempotent", async () => {
      expect.hasAssertions();
      const migrate = await migrateStaffAccess();
      const { admin, peer } = accounts;
      const before = await snapshot();
      await migrate({ recoveryIds: [admin.id], apply: false });
      expect(await snapshot()).toEqual(before);
      const dryCaps = await api(admin.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(dryCaps.body).toEqual({ capabilities: [], recovery: false });

      await migrate({ recoveryIds: [admin.id], apply: true });
      const applied = await snapshot();
      expect(applied.access).toHaveLength(1);
      expect(applied.events).toHaveLength(1);
      const adminRecord = await staffAccess().findOne({
        accountId: oid(admin.id),
      });
      expect(adminRecord).toMatchObject({ recovery: true, revision: 0 });
      expect(adminRecord?.capabilities).toHaveLength(CAPABILITIES.length);
      expect([...(adminRecord?.capabilities as string[])].sort()).toEqual(
        [...CAPABILITIES].sort(),
      );
      expect(
        await staffAccess().findOne({ accountId: oid(peer.id) }),
      ).toBeNull();

      const capabilities = await api(admin.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(capabilities.body).toEqual({
        capabilities: [...CAPABILITIES],
        recovery: true,
      });
      const peerCaps = await api(peer.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(peerCaps.body).toEqual({ capabilities: [], recovery: false });
      await api(peer.token).get("/api/admin/overview").expect(403);

      const history = await api(admin.token)
        .get(`/api/admin/staff/${admin.id}/events`)
        .expect(200);
      expect(Object.keys(history.body).sort()).toEqual(["items", "nextCursor"]);
      const event = history.body.items.find(
        (item: { operation: string }) =>
          item.operation === "RECOVERY_BOOTSTRAP",
      );
      expect(event).toBeDefined();
      expect(Object.keys(event).sort()).toEqual(EVENT_KEYS);
      expect(event).toMatchObject({
        actorId: "system:migration",
        targetId: admin.id,
        operation: "RECOVERY_BOOTSTRAP",
        reasonCode: null,
        beforeCapabilities: [],
        afterCapabilities: [...CAPABILITIES],
        beforeRevision: 0,
        afterRevision: 0,
      });
      expect(event.requestId).toMatch(/^migration:/);
      expect(new Date(event.occurredAt).toISOString()).toBe(event.occurredAt);

      await migrate({ recoveryIds: [admin.id], apply: true });
      expect(await snapshot()).toEqual(applied);
    });

    it("leaves existing grants of non-named admins untouched", async () => {
      expect.hasAssertions();
      const migrate = await migrateStaffAccess();
      const { admin, peer } = accounts;
      await seedGrant(peer.id, ["overview.read"], 4);
      const peerBefore = await staffAccess().findOne({
        accountId: oid(peer.id),
      });
      await migrate({ recoveryIds: [admin.id], apply: true });
      expect(await staffAccess().findOne({ accountId: oid(peer.id) })).toEqual(
        peerBefore,
      );
      const peerCaps = await api(peer.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(peerCaps.body).toEqual({
        capabilities: ["overview.read"],
        recovery: false,
      });
      const adminCaps = await api(admin.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(adminCaps.body).toEqual({
        capabilities: [...CAPABILITIES],
        recovery: true,
      });
      expect(await staffEvents().countDocuments({})).toBe(1);
    });

    it("aborts without writes for empty, invalid, non-admin, suspended or partial ids", async () => {
      expect.hasAssertions();
      const migrate = await migrateStaffAccess();
      interface AbortCase {
        label: string;
        ids: (current: Accounts) => string[];
        setup?: (current: Accounts) => Promise<void>;
      }
      const cases: AbortCase[] = [
        { label: "no explicit accounts", ids: () => [] },
        { label: "invalid id", ids: () => ["not-an-object-id"] },
        { label: "non-admin account", ids: (current) => [current.user.id] },
        {
          label: "suspended admin",
          ids: (current) => [current.peer.id],
          setup: async (current) => {
            await users().updateOne(
              { _id: oid(current.peer.id) },
              { $set: { status: "SUSPENDED" } },
            );
          },
        },
        {
          label: "partial valid and invalid ids",
          ids: (current) => [current.admin.id, current.user.id],
        },
      ];
      for (const testCase of cases) {
        const current = await seedAccounts({ staff: false });
        await clearStaffState();
        await testCase.setup?.(current);
        const before = await snapshot();
        await expect(
          migrate({ recoveryIds: testCase.ids(current), apply: true }),
          testCase.label,
        ).rejects.toThrow();
        expect(await snapshot(), testCase.label).toEqual(before);
        expect(await staffAccess().countDocuments({}), testCase.label).toBe(0);
        expect(await staffEvents().countDocuments({}), testCase.label).toBe(0);
      }
    });
  },
);
