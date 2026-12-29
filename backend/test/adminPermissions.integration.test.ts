import mongoose from "mongoose";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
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
type Capability = (typeof CAPABILITIES)[number];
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
type Method = "get" | "post" | "put";

interface RouteCase {
  capability: Capability;
  method: Method;
  path: string;
  body?: Record<string, unknown>;
}

const STAFF_ACCESS = "admin_staff_access";
const STAFF_EVENTS = "staff_events";
const STAFF_KEYS = [
  "capabilities",
  "email",
  "id",
  "name",
  "recovery",
  "revision",
  "role",
  "status",
].sort();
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

async function clearStaffState(): Promise<void> {
  await Promise.all([
    staffAccess().deleteMany({}),
    staffEvents().deleteMany({}),
  ]);
}

async function seedGrant(
  id: string,
  options: {
    capabilities?: readonly string[];
    recovery?: boolean;
    revision?: number;
  } = {},
): Promise<void> {
  const now = new Date();
  await staffAccess().updateOne(
    { accountId: oid(id) },
    {
      $set: {
        accountId: oid(id),
        recovery: options.recovery ?? false,
        capabilities: options.recovery
          ? [...CAPABILITIES]
          : [...(options.capabilities ?? [])],
        revision: options.revision ?? 0,
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true },
  );
}

async function promoteToAdmin(id: string): Promise<void> {
  await users().updateOne({ _id: oid(id) }, { $set: { role: "ADMIN" } });
}

async function login(account: {
  email: string;
  password: string;
}): Promise<string> {
  const response = await request(app)
    .post("/api/auth/login")
    .send({ email: account.email, password: account.password });
  expect(response.status).toBe(200);
  return response.body.token as string;
}

function callRoute(token: string, route: RouteCase) {
  const client = api(token);
  if (route.method === "get") return client.get(route.path);
  if (route.method === "post") {
    return client.post(route.path).send(route.body ?? {});
  }
  return client.put(route.path).send(route.body ?? {});
}

function action(
  token: string,
  targetId: string,
  body: Record<string, unknown>,
) {
  return api(token).post(`/api/admin/users/${targetId}/actions`).send(body);
}

function makeRoutes(accounts: Accounts, extraAdminId: string): RouteCase[] {
  const missing = new mongoose.Types.ObjectId().toString();
  const userPath = `/api/admin/users/${accounts.user.id}`;
  return [
    { capability: "overview.read", method: "get", path: "/api/admin/overview" },
    { capability: "accounts.read", method: "get", path: "/api/admin/users" },
    { capability: "accounts.read", method: "get", path: userPath },
    {
      capability: "accounts.manage",
      method: "post",
      path: `/api/admin/users/${missing}/actions`,
      body: { action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: 0 },
    },
    { capability: "audit.read", method: "get", path: "/api/admin/audit" },
    { capability: "usage.read", method: "get", path: "/api/admin/usage" },
    { capability: "quotas.read", method: "get", path: "/api/admin/quota" },
    {
      capability: "quotas.manage",
      method: "put",
      path: "/api/admin/quota",
      body: {
        ownerId: accounts.user.id,
        dailyLimit: 3,
        expectedRevision: 0,
        reasonCode: "SECURITY",
      },
    },
    { capability: "health.read", method: "get", path: "/api/admin/health" },
    {
      capability: "announcements.read",
      method: "get",
      path: "/api/admin/announcements",
    },
    {
      capability: "announcements.manage",
      method: "post",
      path: "/api/admin/announcements",
      body: {
        title: "Permission matrix announcement",
        body: "Authorization matrix announcement",
        audience: "ALL",
        startsAt: "2030-01-01T00:00:00.000Z",
        endsAt: "2030-01-02T00:00:00.000Z",
      },
    },
    { capability: "controls.read", method: "get", path: "/api/admin/controls" },
    {
      capability: "controls.manage",
      method: "post",
      path: "/api/admin/controls",
      body: {
        action: "SET",
        key: "suggestedReplies.enabled",
        expectedRevision: 0,
        value: false,
        rollout: { mode: "ALL" },
      },
    },
    {
      capability: "skills.read",
      method: "get",
      path: "/api/admin/system-skills",
    },
    {
      capability: "skills.manage",
      method: "get",
      path: "/api/admin/system-skills/missing-skill",
    },
    { capability: "staff.read", method: "get", path: "/api/admin/staff" },
    {
      capability: "staff.read",
      method: "get",
      path: `/api/admin/staff/${accounts.admin.id}`,
    },
    {
      capability: "staff.read",
      method: "get",
      path: `/api/admin/staff/${accounts.admin.id}/events`,
    },
    {
      capability: "staff.manage",
      method: "post",
      path: `/api/admin/staff/${extraAdminId}/grants`,
      body: {
        capabilities: [],
        expectedRevision: 0,
        reasonCode: "STAFF_CHANGE",
      },
    },
    {
      capability: "accounts.readPlans",
      method: "get",
      path: `${userPath}/entitlements`,
    },
    {
      capability: "accounts.managePlans",
      method: "put",
      path: `${userPath}/plan`,
      body: {
        plan: "PRO",
        expectedPlanRevision: 0,
        reasonCode: "SUPPORT_REQUEST",
      },
    },
    {
      capability: "support.read",
      method: "get",
      path: "/api/admin/support/consents",
    },
  ];
}

let accounts: Accounts;
beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
beforeEach(async () => {
  process.env.ADMIN_WRITES_ENABLED = "true";
  accounts = await seedAccounts({ staff: false });
  await clearStaffState();
});

describe.skipIf(!hasChatTestMongo())(
  "admin scoped staff permissions (T24)",
  () => {
    it("denies by default and enforces the full annotated capability matrix", async () => {
      expect.hasAssertions();
      const previousSkills = process.env.SYSTEM_SKILLS_CATALOG_ENABLED;
      const previousSupport = process.env.SUPPORT_DIAGNOSTICS_ENABLED;
      process.env.SYSTEM_SKILLS_CATALOG_ENABLED = "true";
      process.env.SUPPORT_DIAGNOSTICS_ENABLED = "true";
      try {
        await promoteToAdmin(accounts.other.id);
        const routes = makeRoutes(accounts, accounts.other.id);
        const { admin, peer, user } = accounts;

        expect((await request(app).get("/api/admin/overview")).status).toBe(
          401,
        );
        for (const route of routes) {
          const response = await callRoute(user.token, route);
          expect(
            response.status,
            `USER allowed ${route.method} ${route.path}`,
          ).toBe(403);
        }

        const empty = await api(admin.token).get("/api/admin/capabilities");
        expect(empty.status).toBe(200);
        expect(empty.headers["cache-control"]).toBe("private, no-store");
        expect(empty.body).toEqual({ capabilities: [], recovery: false });
        for (const route of routes) {
          const response = await callRoute(admin.token, route);
          expect(
            response.status,
            `zero-grant allowed ${route.method} ${route.path}`,
          ).toBe(403);
          expect(response.headers["cache-control"]).toBe("private, no-store");
        }

        for (const capability of CAPABILITIES) {
          await seedGrant(peer.id, { capabilities: [capability] });
          const own = await api(peer.token).get("/api/admin/capabilities");
          expect(own.status).toBe(200);
          expect(own.body).toEqual({
            capabilities: [capability],
            recovery: false,
          });
          for (const route of routes) {
            const response = await callRoute(peer.token, route);
            const label = `${capability} -> ${route.method} ${route.path}`;
            if (route.capability === capability) {
              expect(response.status, label).not.toBe(401);
              expect(response.status, label).not.toBe(403);
            } else {
              expect(response.status, label).toBe(403);
            }
          }
        }

        await seedGrant(admin.id, { recovery: true });
        const recovery = await api(admin.token).get("/api/admin/capabilities");
        expect(recovery.status).toBe(200);
        expect(recovery.body).toEqual({
          capabilities: [...CAPABILITIES],
          recovery: true,
        });
        for (const route of routes) {
          const response = await callRoute(admin.token, route);
          const label = `recovery -> ${route.method} ${route.path}`;
          expect(response.status, label).not.toBe(401);
          expect(response.status, label).not.toBe(403);
        }
      } finally {
        if (previousSkills === undefined)
          delete process.env.SYSTEM_SKILLS_CATALOG_ENABLED;
        else process.env.SYSTEM_SKILLS_CATALOG_ENABLED = previousSkills;
        if (previousSupport === undefined)
          delete process.env.SUPPORT_DIAGNOSTICS_ENABLED;
        else process.env.SUPPORT_DIAGNOSTICS_ENABLED = previousSupport;
      }
    });

    it("applies fresh grants and revocation immediately with staff summaries and events", async () => {
      expect.hasAssertions();
      const { admin, peer, user } = accounts;
      await seedGrant(admin.id, { recovery: true });
      const created = await api(admin.token)
        .post(`/api/admin/staff/${peer.id}/grants`)
        .send({
          capabilities: ["overview.read"],
          expectedRevision: 0,
          reasonCode: "STAFF_CHANGE",
        })
        .expect(200);
      expect(created.headers["cache-control"]).toBe("private, no-store");
      expect(Object.keys(created.body).sort()).toEqual(["eventId", "staff"]);
      expect(Object.keys(created.body.staff).sort()).toEqual(STAFF_KEYS);
      expect(created.body.staff).toMatchObject({
        id: peer.id,
        email: peer.email,
        role: "ADMIN",
        status: "ACTIVE",
        recovery: false,
        capabilities: ["overview.read"],
        revision: 1,
      });
      expect(typeof created.body.eventId).toBe("string");

      const granted = await api(peer.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(granted.body).toEqual({
        capabilities: ["overview.read"],
        recovery: false,
      });
      await api(peer.token).get("/api/admin/overview").expect(200);
      await api(peer.token).get("/api/admin/users").expect(403);

      const history = await api(admin.token)
        .get(`/api/admin/staff/${peer.id}/events`)
        .expect(200);
      expect(Object.keys(history.body).sort()).toEqual(["items", "nextCursor"]);
      const event = history.body.items.find(
        (item: { id: string }) => item.id === created.body.eventId,
      );
      expect(event).toBeDefined();
      expect(Object.keys(event).sort()).toEqual(EVENT_KEYS);
      expect(event).toMatchObject({
        id: created.body.eventId,
        actorId: admin.id,
        targetId: peer.id,
        operation: "GRANTS_SET",
        reasonCode: "STAFF_CHANGE",
        beforeCapabilities: [],
        afterCapabilities: ["overview.read"],
        beforeRevision: 0,
        afterRevision: 1,
      });
      expect(event.requestId.length).toBeGreaterThan(0);
      expect(new Date(event.occurredAt).toISOString()).toBe(event.occurredAt);

      const detail = await api(admin.token)
        .get(`/api/admin/staff/${peer.id}`)
        .expect(200);
      expect(
        detail.body.recentEvents.some(
          (item: { id: string }) => item.id === event.id,
        ),
      ).toBe(true);
      const page = await api(admin.token).get("/api/admin/staff").expect(200);
      expect(Object.keys(page.body).sort()).toEqual(["items", "nextCursor"]);
      expect(
        page.body.items.some((item: { id: string }) => item.id === peer.id),
      ).toBe(true);
      expect(
        page.body.items.every((item: { id: string }) => item.id !== user.id),
      ).toBe(true);
      expect(
        page.body.items.every(
          (item: { role: string }) => item.role === "ADMIN",
        ),
      ).toBe(true);
      await api(admin.token).get(`/api/admin/staff/${user.id}`).expect(404);

      await api(admin.token)
        .post(`/api/admin/staff/${peer.id}/grants`)
        .send({
          capabilities: ["audit.read"],
          expectedRevision: 0,
          reasonCode: "SECURITY",
        })
        .expect(409);
      expect(await staffEvents().countDocuments({})).toBe(1);

      const revoked = await api(admin.token)
        .post(`/api/admin/staff/${peer.id}/grants`)
        .send({
          capabilities: [],
          expectedRevision: 1,
          reasonCode: "SECURITY",
        })
        .expect(200);
      expect(revoked.body.staff).toMatchObject({
        capabilities: [],
        recovery: false,
        revision: 2,
      });
      await api(peer.token).get("/api/admin/overview").expect(403);
      const empty = await api(peer.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(empty.body).toEqual({ capabilities: [], recovery: false });
      expect(await staffEvents().countDocuments({})).toBe(2);
    });

    it("rejects unknown keys, invalid grants, forged bodies and corrupt stored grants", async () => {
      expect.hasAssertions();
      const { admin, peer, user } = accounts;
      await seedGrant(admin.id, { recovery: true });
      const invalidBodies: Array<Record<string, unknown>> = [
        {
          capabilities: ["unknown.read"],
          expectedRevision: 0,
          reasonCode: "STAFF_CHANGE",
        },
        {
          capabilities: ["overview.read", "overview.read"],
          expectedRevision: 0,
          reasonCode: "STAFF_CHANGE",
        },
        {
          capabilities: [],
          expectedRevision: 0,
          reasonCode: "STAFF_CHANGE",
          recovery: true,
        },
        {
          capabilities: [],
          expectedRevision: 0,
          reasonCode: "STAFF_CHANGE",
          actorId: admin.id,
        },
        {
          capabilities: [],
          expectedRevision: 0,
          reasonCode: "STAFF_CHANGE",
          role: "ADMIN",
        },
        {
          capabilities: ["overview.read"],
          expectedRevision: 0,
          reasonCode: "FREE_TEXT",
        },
      ];
      for (const body of invalidBodies) {
        await api(admin.token)
          .post(`/api/admin/staff/${peer.id}/grants`)
          .send(body)
          .expect(400);
      }
      expect(
        await staffAccess().countDocuments({ accountId: oid(peer.id) }),
      ).toBe(0);
      expect(await staffEvents().countDocuments({})).toBe(0);

      await api(admin.token)
        .post(`/api/admin/users/${user.id}/actions`)
        .send({
          action: "SUSPEND",
          reasonCode: "SECURITY",
          expectedRevision: 0,
          recovery: true,
          capabilities: [...CAPABILITIES],
          actorId: admin.id,
        })
        .expect(400);
      expect(await users().findOne({ _id: oid(user.id) })).toMatchObject({
        role: "USER",
        status: "ACTIVE",
      });

      await seedGrant(peer.id, {
        capabilities: ["overview.read", "unknown.key"],
        revision: 3,
      });
      const corrupt = await api(peer.token)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(corrupt.body).toEqual({ capabilities: [], recovery: false });
      await api(peer.token).get("/api/admin/overview").expect(403);
    });

    it("blocks self edits, lower-privileged peer edits, escalation and stale revisions", async () => {
      expect.hasAssertions();
      const { admin, peer, other } = accounts;
      await seedGrant(admin.id, { recovery: true });
      await promoteToAdmin(other.id);
      const grant = (
        token: string,
        targetId: string,
        body: Record<string, unknown>,
      ) => api(token).post(`/api/admin/staff/${targetId}/grants`).send(body);

      await grant(admin.token, admin.id, {
        capabilities: [],
        expectedRevision: 0,
        reasonCode: "STAFF_CHANGE",
      }).expect(403);

      await seedGrant(peer.id, {
        capabilities: ["staff.manage", "overview.read"],
      });
      await seedGrant(other.id, { capabilities: ["audit.read"] });
      await grant(peer.token, other.id, {
        capabilities: [],
        expectedRevision: 0,
        reasonCode: "STAFF_CHANGE",
      }).expect(403);

      await seedGrant(other.id, { capabilities: ["overview.read"] });
      await grant(peer.token, other.id, {
        capabilities: ["staff.manage"],
        expectedRevision: 0,
        reasonCode: "STAFF_CHANGE",
      }).expect(403);

      await seedGrant(other.id, { capabilities: ["staff.manage"] });
      await grant(peer.token, other.id, {
        capabilities: [],
        expectedRevision: 0,
        reasonCode: "STAFF_CHANGE",
      }).expect(403);

      const recoveryGrant = await grant(admin.token, peer.id, {
        capabilities: ["staff.manage"],
        expectedRevision: 0,
        reasonCode: "STAFF_CHANGE",
      }).expect(200);
      expect(recoveryGrant.body.staff).toMatchObject({
        capabilities: ["staff.manage"],
        recovery: false,
        revision: 1,
      });

      await seedGrant(other.id, {
        capabilities: ["overview.read"],
        revision: 2,
      });
      await grant(admin.token, other.id, {
        capabilities: [],
        expectedRevision: 1,
        reasonCode: "SECURITY",
      }).expect(409);
      const current = await grant(admin.token, other.id, {
        capabilities: [],
        expectedRevision: 2,
        reasonCode: "SECURITY",
      }).expect(200);
      expect(current.body.staff).toMatchObject({
        capabilities: [],
        revision: 3,
      });

      await seedGrant(peer.id, { recovery: true });
      await grant(admin.token, peer.id, {
        capabilities: [],
        expectedRevision: 0,
        reasonCode: "SECURITY",
      }).expect(403);
    });

    it("preserves recovery grants across suspension and restoration", async () => {
      expect.hasAssertions();
      const { admin, peer } = accounts;
      await seedGrant(admin.id, { recovery: true });
      await seedGrant(peer.id, { recovery: true });
      await action(admin.token, peer.id, {
        action: "SUSPEND",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 0,
      }).expect(200);
      expect(await users().findOne({ _id: oid(peer.id) })).toMatchObject({
        status: "SUSPENDED",
      });
      expect(
        await staffAccess().findOne({ accountId: oid(peer.id) }),
      ).toMatchObject({
        recovery: true,
        capabilities: [...CAPABILITIES],
        revision: 0,
      });
      const suspended = await api(peer.token).get("/api/admin/capabilities");
      expect(suspended.status).toBe(401);
      expect(suspended.body.code).toBe("AUTH_SESSION_REVOKED");

      await action(admin.token, peer.id, {
        action: "RESTORE",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 1,
      }).expect(200);
      const freshToken = await login(peer);
      const restored = await api(freshToken)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(restored.body).toEqual({
        capabilities: [...CAPABILITIES],
        recovery: true,
      });
    });

    it("requires recovery authority to demote recovery, clears grants and re-promotes with zero", async () => {
      expect.hasAssertions();
      const { admin, peer } = accounts;
      await seedGrant(admin.id, { capabilities: ["accounts.manage"] });
      await seedGrant(peer.id, { recovery: true });
      await action(admin.token, peer.id, {
        action: "DEMOTE",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 0,
      }).expect(403);

      await seedGrant(admin.id, { recovery: true });
      await action(admin.token, peer.id, {
        action: "DEMOTE",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 0,
      }).expect(200);
      expect(
        await staffAccess().findOne({ accountId: oid(peer.id) }),
      ).toMatchObject({
        recovery: false,
        capabilities: [],
        revision: 1,
      });
      await action(admin.token, peer.id, {
        action: "PROMOTE",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 1,
      }).expect(200);
      const freshToken = await login(peer);
      const caps = await api(freshToken)
        .get("/api/admin/capabilities")
        .expect(200);
      expect(caps.body).toEqual({ capabilities: [], recovery: false });
      await api(freshToken).get("/api/admin/overview").expect(403);

      const events = await api(admin.token)
        .get(`/api/admin/staff/${peer.id}/events`)
        .expect(200);
      const cleared = events.body.items.find(
        (item: { operation: string }) => item.operation === "GRANTS_CLEARED",
      );
      expect(cleared).toBeDefined();
      expect(cleared).toMatchObject({
        actorId: admin.id,
        targetId: peer.id,
        reasonCode: "STAFF_CHANGE",
        beforeCapabilities: [...CAPABILITIES],
        afterCapabilities: [],
        beforeRevision: 0,
        afterRevision: 1,
      });
      expect(JSON.stringify(events.body)).not.toContain(peer.email);
    });

    it("serializes concurrent recovery suspend and demote without losing all recovery admins", async () => {
      expect.hasAssertions();
      const { admin, peer } = accounts;
      await seedGrant(admin.id, { recovery: true });
      await seedGrant(peer.id, { recovery: true });
      const [suspendResult, demoteResult] = await Promise.all([
        action(admin.token, peer.id, {
          action: "SUSPEND",
          reasonCode: "SECURITY",
          expectedRevision: 0,
        }),
        action(peer.token, admin.id, {
          action: "DEMOTE",
          reasonCode: "SECURITY",
          expectedRevision: 0,
        }),
      ]);
      const results = [suspendResult, demoteResult];
      expect(results.filter((result) => result.status === 200)).toHaveLength(1);
      const loser = results.find((result) => result.status !== 200)!;
      expect(loser.status).toBeGreaterThanOrEqual(400);
      expect(loser.status).toBeLessThan(500);
      if (suspendResult.status === 200) {
        expect(
          await staffAccess().findOne({ accountId: oid(peer.id) }),
        ).toMatchObject({
          recovery: true,
          capabilities: [...CAPABILITIES],
        });
        expect(
          await staffEvents().countDocuments({ operation: "GRANTS_CLEARED" }),
        ).toBe(0);
      }
      if (demoteResult.status === 200) {
        expect(
          await staffAccess().findOne({ accountId: oid(admin.id) }),
        ).toMatchObject({
          recovery: false,
          capabilities: [],
          revision: 1,
        });
        expect(
          await staffEvents().countDocuments({ operation: "GRANTS_CLEARED" }),
        ).toBe(1);
      }
      const recoveryDocs = await staffAccess()
        .find({ recovery: true })
        .toArray();
      const activeRecovery = await users().countDocuments({
        _id: { $in: recoveryDocs.map((doc) => doc.accountId) },
        role: "ADMIN",
        status: "ACTIVE",
      });
      expect(activeRecovery).toBeGreaterThanOrEqual(1);
    });

    it("keeps reads available but blocks staff mutations when admin writes are disabled", async () => {
      expect.hasAssertions();
      const previous = process.env.ADMIN_WRITES_ENABLED;
      try {
        delete process.env.ADMIN_WRITES_ENABLED;
        const { admin, peer, user } = accounts;
        await seedGrant(admin.id, { recovery: true });
        await seedGrant(peer.id, { capabilities: ["overview.read"] });
        await api(admin.token).get("/api/admin/capabilities").expect(200);
        await api(admin.token).get("/api/admin/staff").expect(200);
        await api(admin.token).get("/api/admin/overview").expect(200);

        const blocked = await api(admin.token)
          .post(`/api/admin/staff/${peer.id}/grants`)
          .send({
            capabilities: [],
            expectedRevision: 0,
            reasonCode: "STAFF_CHANGE",
          });
        expect(blocked.status).toBe(503);
        expect(blocked.body).toMatchObject({
          code: "ADMIN_WRITES_DISABLED",
        });
        expect(blocked.headers["cache-control"]).toBe("private, no-store");
        expect(
          await staffAccess().findOne({ accountId: oid(peer.id) }),
        ).toMatchObject({
          capabilities: ["overview.read"],
          revision: 0,
        });

        const actionBlocked = await action(admin.token, user.id, {
          action: "SUSPEND",
          reasonCode: "SECURITY",
          expectedRevision: 0,
        });
        expect(actionBlocked.status).toBe(403);
        expect(await users().findOne({ _id: oid(user.id) })).toMatchObject({
          status: "ACTIVE",
        });
      } finally {
        if (previous === undefined) delete process.env.ADMIN_WRITES_ENABLED;
        else process.env.ADMIN_WRITES_ENABLED = previous;
      }
    });
  },
);
