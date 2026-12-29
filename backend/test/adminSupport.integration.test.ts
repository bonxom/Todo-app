import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";
import request from "supertest";

const CONSENT_KEYS = [
  "createdAt",
  "expiresAt",
  "id",
  "ownerId",
  "revokedAt",
  "scope",
  "staffEmail",
  "staffId",
  "state",
];
const DIAGNOSTIC_KEYS = [
  "asOf",
  "connections",
  "consentId",
  "expiresAt",
  "overall",
  "ownerId",
  "scope",
  "staffId",
];
const CONNECTION_KEYS = [
  "lastAttemptAt",
  "lastErrorCode",
  "lastSuccessAt",
  "service",
  "status",
];

const supportEnabled = (enabled: boolean): void => {
  if (enabled) process.env.SUPPORT_DIAGNOSTICS_ENABLED = "true";
  else delete process.env.SUPPORT_DIAGNOSTICS_ENABLED;
};

const grantBody = (
  staffEmail: string,
  extra: Record<string, unknown> = {},
) => ({
  staffEmail,
  scope: "SYNC_DIAGNOSTICS",
  ...extra,
});

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
afterEach(() => {
  supportEnabled(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())(
  "consent-based support diagnostics",
  () => {
    it("denies by default while owner listing remains authenticated", async () => {
      const { admin, user } = await seedAccounts();
      await request(app).get("/api/support/consents").expect(401);
      await request(app).get("/api/admin/support/consents").expect(401);

      const ownerList = await api(user.token)
        .get("/api/support/consents")
        .expect("Cache-Control", "private, no-store")
        .expect(200);
      expect(Object.keys(ownerList.body)).toEqual(["items"]);
      expect(ownerList.body.items).toEqual([]);

      const grant = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(403);
      expect(grant.body.code).toBe("SUPPORT_DISABLED");
      expect(Object.keys(grant.body).sort()).toEqual(["code", "message"]);

      const staffList = await api(admin.token)
        .get("/api/admin/support/consents")
        .expect("Cache-Control", "private, no-store")
        .expect(403);
      expect(staffList.body.code).toBe("SUPPORT_DISABLED");
    });

    it("allows only the owner to grant one named eligible staff member", async () => {
      supportEnabled(true);
      const { admin, user, other } = await seedAccounts();

      const granted = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect("Cache-Control", "private, no-store")
        .expect(201);
      const consent = granted.body.consent;
      expect(Object.keys(granted.body)).toEqual(["consent"]);
      expect(Object.keys(consent).sort()).toEqual(CONSENT_KEYS.slice().sort());
      expect(consent).toMatchObject({
        ownerId: user.id,
        staffId: admin.id,
        staffEmail: admin.email,
        scope: "SYNC_DIAGNOSTICS",
        revokedAt: null,
        state: "ACTIVE",
      });
      expect(
        new Date(consent.expiresAt).getTime() -
          new Date(consent.createdAt).getTime(),
      ).toBe(900000);

      for (const forbiddenBody of [
        grantBody(user.email),
        grantBody(admin.email, { ownerId: other.id }),
        grantBody(admin.email, { staffId: admin.id }),
        grantBody(admin.email, { expiresAt: new Date().toISOString() }),
      ]) {
        const rejected = await api(user.token)
          .post("/api/support/consents")
          .send(forbiddenBody);
        expect([400, 403]).toContain(rejected.status);
        expect(JSON.stringify(rejected.body)).not.toContain(other.id);
      }

      for (const email of [user.email, other.email, "nobody@example.test"]) {
        const ineligible = await api(user.token)
          .post("/api/support/consents")
          .send(grantBody(email))
          .expect(400);
        expect(ineligible.body).toMatchObject({
          code: "SUPPORT_STAFF_UNAVAILABLE",
        });
        expect(JSON.stringify(ineligible.body)).not.toContain(email);
      }

      const self = await api(admin.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(403);
      expect(self.body.code).toBe("SUPPORT_SELF_CONSENT");

      const userAdminRoute = await api(user.token)
        .get("/api/admin/support/consents")
        .expect(403);
      expect(JSON.stringify(userAdminRoute.body)).not.toContain(admin.email);
    });

    it("replaces the active consent, enforces owner-only idempotent revoke", async () => {
      supportEnabled(true);
      const { admin, user, other } = await seedAccounts();
      const first = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(201);
      const firstId = first.body.consent.id as string;
      const second = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email.toUpperCase()))
        .expect(201);
      const secondId = second.body.consent.id as string;
      expect(secondId).not.toBe(firstId);

      const list = await api(user.token)
        .get("/api/support/consents")
        .expect(200);
      expect(list.body.items.map((c: { id: string }) => c.id)).toEqual([
        secondId,
        firstId,
      ]);
      expect(list.body.items[0].state).toBe("ACTIVE");
      expect(list.body.items[1].state).toBe("REVOKED");

      const foreign = await api(other.token)
        .post(`/api/support/consents/${secondId}/revoke`)
        .expect(404);
      expect(JSON.stringify(foreign.body)).not.toContain(secondId);

      const revoked = await api(user.token)
        .post(`/api/support/consents/${secondId}/revoke`)
        .expect("Cache-Control", "private, no-store")
        .expect(200);
      expect(Object.keys(revoked.body.consent).sort()).toEqual(
        CONSENT_KEYS.slice().sort(),
      );
      expect(revoked.body.consent.state).toBe("REVOKED");
      expect(revoked.body.consent.revokedAt).toEqual(expect.any(String));

      const again = await api(user.token)
        .post(`/api/support/consents/${secondId}/revoke`)
        .expect(200);
      expect(again.body.consent.revokedAt).toBe(revoked.body.consent.revokedAt);

      const stored = await mongoose.connection
        .collection("support_consents")
        .findOne({ _id: new mongoose.Types.ObjectId(secondId) });
      expect(stored?.revision).toBe(1);
      const events = await mongoose.connection
        .collection("support_events")
        .countDocuments({
          consentId: new mongoose.Types.ObjectId(secondId),
          operation: "CONSENT_REVOKED",
        });
      expect(events).toBe(1);
    });

    it("returns exact allowlisted diagnostics without private content", async () => {
      supportEnabled(true);
      const { admin, user, other } = await seedAccounts();
      const sentinel = "SENTINEL-private-support@example.test";
      const attempt = new Date("2026-12-29T09:00:00.000Z");
      const earlier = new Date("2026-12-29T08:00:00.000Z");
      await mongoose.connection.collection("external_connections").insertOne({
        _id: new mongoose.Types.ObjectId(),
        userId: new mongoose.Types.ObjectId(user.id),
        provider: "google",
        transport: "builtin_oauth",
        externalAccountId: sentinel,
        accountEmail: sentinel,
        accountDisplayName: sentinel,
        accountType: "personal",
        tenantId: sentinel,
        status: "needs_reauth",
        services: {
          gmail: { enabled: true, status: "active", reasonCode: null },
          outlook: { enabled: false, status: "active", reasonCode: null },
        },
        grantedScopes: [sentinel],
        encryptedAccessToken: sentinel,
        encryptedRefreshToken: sentinel,
        tokenExpiresAt: attempt,
        keyVersion: 1,
        refreshNonce: 0,
        lastUsedAt: attempt,
        lastTestedAt: earlier,
        lastErrorCode: "CONNECTOR_REAUTH_REQUIRED",
        createdAt: earlier,
        updatedAt: attempt,
      });

      const granted = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(201);
      const consentId = granted.body.consent.id as string;

      const staffList = await api(admin.token)
        .get("/api/admin/support/consents")
        .expect("Cache-Control", "private, no-store")
        .expect(200);
      expect(Object.keys(staffList.body).sort()).toEqual([
        "items",
        "nextCursor",
      ]);
      expect(staffList.body.items).toHaveLength(1);
      expect(staffList.body.items[0].id).toBe(consentId);
      expect(staffList.body.items[0].ownerId).toBe(user.id);

      const diagnostics = await api(admin.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect("Cache-Control", "private, no-store")
        .expect(200);
      expect(Object.keys(diagnostics.body).sort()).toEqual(
        DIAGNOSTIC_KEYS.slice().sort(),
      );
      expect(diagnostics.body).toMatchObject({
        consentId,
        ownerId: user.id,
        staffId: admin.id,
        scope: "SYNC_DIAGNOSTICS",
        expiresAt: granted.body.consent.expiresAt,
        overall: "NEEDS_REAUTH",
      });
      expect(diagnostics.body.connections).toHaveLength(3);
      expect(
        diagnostics.body.connections.map((c: { service: string }) => c.service),
      ).toEqual(["gmail", "outlook", "teams"]);
      for (const connection of diagnostics.body.connections) {
        expect(Object.keys(connection).sort()).toEqual(
          CONNECTION_KEYS.slice().sort(),
        );
      }
      expect(diagnostics.body.connections[0]).toMatchObject({
        service: "gmail",
        status: "NEEDS_REAUTH",
        lastAttemptAt: attempt.toISOString(),
        lastSuccessAt: null,
        lastErrorCode: "REAUTH_REQUIRED",
      });
      expect(diagnostics.body.connections[1]).toMatchObject({
        service: "outlook",
        status: "NOT_CONNECTED",
        lastErrorCode: null,
      });
      expect(JSON.stringify(diagnostics.body)).not.toContain(sentinel);

      const eventSpy = await api(admin.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect(200);
      const events = await mongoose.connection
        .collection("support_events")
        .find({})
        .toArray();
      expect(events.length).toBeGreaterThanOrEqual(2);
      expect(JSON.stringify(events)).not.toContain(sentinel);
      expect(events.every((e) => !("diagnostics" in e))).toBe(true);
      expect(eventSpy.body).not.toHaveProperty("token");

      const peerAttempt = await api(other.token).get(
        `/api/admin/support/consents/${consentId}/diagnostics`,
      );
      expect([403, 404]).toContain(peerAttempt.status);
      expect(JSON.stringify(peerAttempt.body)).not.toContain(user.id);
    });

    it("immediately denies after revocation or expiry and keeps revoke available when disabled", async () => {
      supportEnabled(true);
      const { admin, user } = await seedAccounts();
      const first = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(201);
      const firstId = first.body.consent.id as string;
      await api(admin.token)
        .get(`/api/admin/support/consents/${firstId}/diagnostics`)
        .expect(200);
      await api(user.token)
        .post(`/api/support/consents/${firstId}/revoke`)
        .expect(200);
      const denied = await api(admin.token)
        .get(`/api/admin/support/consents/${firstId}/diagnostics`)
        .expect(403);
      expect(denied.body.code).toBe("SUPPORT_CONSENT_NOT_ACTIVE");
      expect(JSON.stringify(denied.body)).not.toContain("connections");

      const second = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(201);
      const secondId = second.body.consent.id as string;
      await mongoose.connection
        .collection("support_consents")
        .updateOne(
          { _id: new mongoose.Types.ObjectId(secondId) },
          { $set: { expiresAt: new Date(Date.now() - 1) } },
        );
      const expired = await api(admin.token)
        .get(`/api/admin/support/consents/${secondId}/diagnostics`)
        .expect(403);
      expect(expired.body.code).toBe("SUPPORT_CONSENT_NOT_ACTIVE");

      const third = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(201);
      const thirdId = third.body.consent.id as string;
      supportEnabled(false);
      const disabledDiagnostics = await api(admin.token)
        .get(`/api/admin/support/consents/${thirdId}/diagnostics`)
        .expect(403);
      expect(disabledDiagnostics.body.code).toBe("SUPPORT_DISABLED");
      const ownerList = await api(user.token)
        .get("/api/support/consents")
        .expect(200);
      expect(
        ownerList.body.items.some((c: { id: string }) => c.id === thirdId),
      ).toBe(true);
      const revokedWhileDisabled = await api(user.token)
        .post(`/api/support/consents/${thirdId}/revoke`)
        .expect(200);
      expect(revokedWhileDisabled.body.consent.state).toBe("REVOKED");
    });

    it("denies diagnostics after capability loss and suspends target eligibility", async () => {
      supportEnabled(true);
      const { admin, peer, user } = await seedAccounts();
      const staffAccess = mongoose.connection.db!.collection<{
        accountId: mongoose.Types.ObjectId;
        recovery: boolean;
        capabilities: string[];
        revision: number;
        createdAt: Date;
        updatedAt: Date;
      }>("admin_staff_access");
      await staffAccess.updateOne(
        { accountId: new mongoose.Types.ObjectId(peer.id) },
        {
          $set: {
            accountId: new mongoose.Types.ObjectId(peer.id),
            recovery: false,
            capabilities: ["support.read"],
            updatedAt: new Date(),
          },
          $setOnInsert: {
            revision: 0,
            createdAt: new Date(),
          },
        },
        { upsert: true },
      );
      const granted = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(peer.email))
        .expect(201);
      const consentId = granted.body.consent.id as string;
      await api(peer.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect(200);

      await staffAccess.updateOne(
        { accountId: new mongoose.Types.ObjectId(peer.id) },
        { $pull: { capabilities: "support.read" } },
      );
      const deniedRead = await api(peer.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect(403);
      expect(deniedRead.body.code).toBe("SUPPORT_CONSENT_NOT_ACTIVE");
      const deniedList = await api(peer.token)
        .get("/api/admin/support/consents")
        .expect(403);
      expect(JSON.stringify(deniedList.body)).not.toContain(user.id);

      await staffAccess.updateOne(
        { accountId: new mongoose.Types.ObjectId(peer.id) },
        { $addToSet: { capabilities: "support.read" } },
      );
      await api(peer.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect(200);
      await mongoose.connection
        .collection("users")
        .updateOne(
          { _id: new mongoose.Types.ObjectId(user.id) },
          { $set: { status: "SUSPENDED" } },
        );
      const suspendedOwner = await api(peer.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect(403);
      expect(suspendedOwner.body.code).toBe("SUPPORT_CONSENT_NOT_ACTIVE");
      expect(JSON.stringify(suspendedOwner.body)).not.toContain(user.id);
      expect(JSON.stringify(suspendedOwner.body)).not.toContain("connections");

      await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(401);
      await mongoose.connection
        .collection("users")
        .updateOne(
          { _id: new mongoose.Types.ObjectId(user.id) },
          { $set: { status: "ACTIVE" } },
        );

      await staffAccess.updateOne(
        { accountId: new mongoose.Types.ObjectId(admin.id) },
        {
          $set: {
            accountId: new mongoose.Types.ObjectId(admin.id),
            recovery: false,
            capabilities: ["support.read"],
            updatedAt: new Date(),
          },
          $setOnInsert: {
            revision: 0,
            createdAt: new Date(),
          },
        },
        { upsert: true },
      );
      await mongoose.connection
        .collection("users")
        .updateOne(
          { _id: new mongoose.Types.ObjectId(admin.id) },
          { $set: { status: "SUSPENDED" } },
        );
      const ineligible = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(400);
      expect(ineligible.body.code).toBe("SUPPORT_STAFF_UNAVAILABLE");
    });

    it("fails closed when audit insert fails and cleans owner consents on deletion", async () => {
      supportEnabled(true);
      const { admin, user } = await seedAccounts();
      const granted = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(201);
      const consentId = granted.body.consent.id as string;

      const collection = mongoose.connection.collection("support_events");
      await mongoose.connection.db!.command({
        collMod: collection.collectionName,
        validator: { $jsonSchema: { required: ["__rejectUpdate__"] } },
        validationLevel: "strict",
      });
      try {
        const failed = await api(admin.token).get(
          `/api/admin/support/consents/${consentId}/diagnostics`,
        );
        expect(failed.status).toBeGreaterThanOrEqual(500);
        expect(failed.body).not.toHaveProperty("connections");
        expect(failed.body).not.toHaveProperty("overall");
        expect(JSON.stringify(failed.body)).not.toContain(user.id);
      } finally {
        await mongoose.connection.db!.command({
          collMod: collection.collectionName,
          validator: {},
          validationLevel: "off",
        });
      }
      const next = await api(admin.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect(200);
      expect(next.body).not.toHaveProperty("token");

      const revokeAndRead = await Promise.all([
        api(user.token).post(`/api/support/consents/${consentId}/revoke`),
        api(admin.token).get(
          `/api/admin/support/consents/${consentId}/diagnostics`,
        ),
      ]);
      expect(revokeAndRead[0].status).toBe(200);
      expect([200, 403]).toContain(revokeAndRead[1].status);
      await api(admin.token)
        .get(`/api/admin/support/consents/${consentId}/diagnostics`)
        .expect(403);

      const fresh = await api(user.token)
        .post("/api/support/consents")
        .send(grantBody(admin.email))
        .expect(201);
      expect(fresh.body.consent.id).not.toBe(consentId);
      await api(user.token).delete("/api/auth/self-delete").expect(200);
      expect(
        await mongoose.connection
          .collection("support_consents")
          .countDocuments({ ownerId: new mongoose.Types.ObjectId(user.id) }),
      ).toBe(0);
      expect(
        await mongoose.connection.collection("support_events").countDocuments({
          consentId: new mongoose.Types.ObjectId(fresh.body.consent.id),
        }),
      ).toBeGreaterThan(0);
    });

    it("canSupport accepts only an exact live scope match and exclusive expiry", async () => {
      // Dynamic lookup so the pending admin export yields a focused RED, not a broken import.
      const adminBarrel: unknown =
        await import("../src/modules/admin/index.js").catch(() => null);
      expect(adminBarrel).not.toBeNull();
      const candidate =
        typeof adminBarrel === "object" &&
        adminBarrel !== null &&
        "canSupport" in adminBarrel
          ? adminBarrel.canSupport
          : undefined;
      expect(typeof candidate).toBe("function");
      if (typeof candidate !== "function") return;
      const canSupport = (
        grant: Record<string, unknown>,
        staffId: string,
        targetId: string,
        now: Date,
      ): boolean =>
        typeof candidate === "function"
          ? (Reflect.apply(candidate, undefined, [
              grant,
              staffId,
              targetId,
              now,
            ]) as boolean)
          : false;
      const createdAt = new Date("2026-12-29T10:00:00.000Z");
      const expiresAt = new Date(createdAt.getTime() + 900000);
      const grant = {
        ownerId: "owner-1",
        staffId: "staff-1",
        scope: "SYNC_DIAGNOSTICS",
        createdAt,
        expiresAt,
        revokedAt: null,
      };
      expect(canSupport(grant, "staff-1", "owner-1", createdAt)).toBe(true);
      expect(canSupport(grant, "staff-1", "owner-1", expiresAt)).toBe(false);
      expect(
        canSupport(
          grant,
          "staff-1",
          "owner-1",
          new Date(expiresAt.getTime() - 1),
        ),
      ).toBe(true);
      expect(
        canSupport(
          { ...grant, revokedAt: createdAt },
          "staff-1",
          "owner-1",
          createdAt,
        ),
      ).toBe(false);
      expect(canSupport(grant, "staff-2", "owner-1", createdAt)).toBe(false);
      expect(canSupport(grant, "staff-1", "owner-2", createdAt)).toBe(false);
      expect(
        canSupport(
          { ...grant, scope: "CONTENT" },
          "staff-1",
          "owner-1",
          createdAt,
        ),
      ).toBe(false);
    });
  },
);
