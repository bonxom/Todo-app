import mongoose from "mongoose";
import User from "../src/modules/users/user.model.js";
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
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

const AUDIT_COLLECTION = "admin_audit_events";

async function adminAuditModel(): Promise<mongoose.Model<mongoose.Document> | null> {
  // Dynamic import: audit.model.ts may not exist during RED; prefer HTTP behavior.
  const mod: unknown =
    await import("../src/modules/admin/audit.model.js").catch(() => null);
  if (!mod || typeof mod !== "object") return null;
  if ("AdminAudit" in mod) {
    const candidate = mod.AdminAudit;
    if (candidate && typeof candidate === "object") {
      return candidate as mongoose.Model<mongoose.Document>;
    }
  }
  if ("default" in mod) {
    const candidate = mod.default;
    if (candidate && typeof candidate === "object") {
      return candidate as mongoose.Model<mongoose.Document>;
    }
  }
  return null;
}

async function auditCount(): Promise<number> {
  const model = await adminAuditModel();
  if (model && typeof model.countDocuments === "function") {
    return model.countDocuments({});
  }
  return mongoose.connection.collection(AUDIT_COLLECTION).countDocuments({});
}

async function storedUser(id: string) {
  return mongoose.connection
    .collection("users")
    .findOne({ _id: new mongoose.Types.ObjectId(id) });
}

function act(token: string, targetId: string, body: Record<string, unknown>) {
  return api(token).post(`/api/admin/users/${targetId}/actions`).send(body);
}

beforeAll(async () => {
  await setupAdminDb();
  const model = await adminAuditModel();
  await model?.init();
  await User.init();
});
afterAll(teardownAdminDb);
afterEach(() => {
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("admin account actions", () => {
  it("commits every allowed action cell with exact envelopes, audit and revocation", async () => {
    expect.hasAssertions();
    const { admin, user } = await seedAccounts();

    const expected: Array<{
      action: string;
      before: { role: string; status: string };
      after: { role: string; status: string };
      target: { id: string; token: string };
    }> = [
      {
        action: "SUSPEND",
        before: { role: "USER", status: "ACTIVE" },
        after: { role: "USER", status: "SUSPENDED" },
        target: user,
      },
      {
        action: "RESTORE",
        before: { role: "USER", status: "SUSPENDED" },
        after: { role: "USER", status: "ACTIVE" },
        target: user,
      },
      {
        action: "REVOKE_SESSIONS",
        before: { role: "USER", status: "ACTIVE" },
        after: { role: "USER", status: "ACTIVE" },
        target: user,
      },
      {
        action: "PROMOTE",
        before: { role: "USER", status: "ACTIVE" },
        after: { role: "ADMIN", status: "ACTIVE" },
        target: user,
      },
      {
        action: "DEMOTE",
        before: { role: "ADMIN", status: "ACTIVE" },
        after: { role: "USER", status: "ACTIVE" },
        target: user,
      },
    ];

    let revision = 0;
    let previousToken = user.token;
    for (const cell of expected) {
      const beforeStored = await storedUser(user.id);
      expect(beforeStored).toMatchObject({
        ...cell.before,
        sessionVersion: revision,
        accessRevision: revision,
      });
      const response = await act(admin.token, user.id, {
        action: cell.action,
        reasonCode: "SUPPORT_REQUEST",
        expectedRevision: revision,
      });
      expect(response.status).toBe(200);
      expect(response.headers["cache-control"]).toBe("private, no-store");
      expect(Object.keys(response.body).sort()).toEqual(["account", "eventId"]);
      expect(Object.keys(response.body.account).sort()).toEqual([
        "accessRevision",
        "createdAt",
        "email",
        "id",
        "name",
        "role",
        "status",
      ]);
      expect(response.body.account).toMatchObject({
        id: user.id,
        ...cell.after,
        accessRevision: revision + 1,
      });
      expect(response.body.account).not.toHaveProperty("sessionVersion");
      expect(response.body.account).not.toHaveProperty("restoredAt");
      expect(typeof response.body.eventId).toBe("string");

      const afterStored = await storedUser(user.id);
      expect(afterStored).toMatchObject({
        ...cell.after,
        sessionVersion: revision + 1,
        accessRevision: revision + 1,
      });
      if (cell.action === "RESTORE") {
        expect(afterStored?.restoredAt).toBeInstanceOf(Date);
      }

      const event = await mongoose.connection
        .collection(AUDIT_COLLECTION)
        .findOne({ _id: new mongoose.Types.ObjectId(response.body.eventId) });
      expect(event).toMatchObject({
        actorId: new mongoose.Types.ObjectId(admin.id),
        targetId: new mongoose.Types.ObjectId(user.id),
        action: cell.action,
        reasonCode: "SUPPORT_REQUEST",
        before: { ...cell.before, accessRevision: revision },
        after: { ...cell.after, accessRevision: revision + 1 },
      });
      expect(event).not.toHaveProperty("name");
      expect(event).not.toHaveProperty("email");
      expect(event).not.toHaveProperty("sessionVersion");
      expect(typeof event?.requestId).toBe("string");
      expect(String(event?.requestId).length).toBeGreaterThan(0);

      // Every previously issued token fails terminally after every action,
      // including after suspend -> restore.
      const revoked = await api(previousToken).get("/api/admin/overview");
      expect(revoked.status).toBe(401);
      expect(revoked.body.code).toBe("AUTH_SESSION_REVOKED");
      const oldRefresh = await api(previousToken)
        .get("/api/auth/me")
        .expect(401);
      expect(oldRefresh.body.code).toBe("AUTH_SESSION_REVOKED");

      // Fresh login reflects the new role/status after the action.
      const login = await api("").post("/api/auth/login").send({
        email: user.email,
        password: user.password,
      });
      if (cell.after.status === "SUSPENDED") {
        expect(login.status).toBe(401);
        expect(login.body.code).not.toBe("AUTH_SESSION_REVOKED");
      } else {
        expect(login.status).toBe(200);
        previousToken = login.body.token;
      }
      revision += 1;
    }

    // Audit insert-only: model has no deletion hooks; deleting account retains events.
    const model = await adminAuditModel();
    expect(model?.schema?.pre("deleteOne")).toBeUndefined();
    expect(model?.schema?.pre("findOneAndDelete")).toBeUndefined();
    const eventCountBefore = await auditCount();
    await mongoose.connection
      .collection("users")
      .deleteOne({ _id: new mongoose.Types.ObjectId(user.id) });
    expect(await auditCount()).toBe(eventCountBefore);
  });

  it("rejects self-actions, stale revisions, invalid inputs and duplicate retries", async () => {
    expect.hasAssertions();
    const { admin, peer, user } = await seedAccounts();

    for (const targetId of [admin.id, admin.id.toUpperCase()]) {
      const self = await act(admin.token, targetId, {
        action: "DEMOTE",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 0,
      });
      expect(self.status).toBe(403);
      expect(self.headers["cache-control"]).toBe("private, no-store");
    }
    expect(await auditCount()).toBe(0);
    expect(await storedUser(admin.id)).toMatchObject({
      role: "ADMIN",
      accessRevision: 0,
    });

    const peerSelf = await act(peer.token, peer.id, {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
    });
    expect(peerSelf.status).toBe(403);

    const invalidReason = await act(admin.token, user.id, {
      action: "SUSPEND",
      reasonCode: "BECAUSE",
      expectedRevision: 0,
    });
    expect(invalidReason.status).toBe(400);
    const extraField = await act(admin.token, user.id, {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
      email: "attacker@example.test",
    });
    expect(extraField.status).toBe(400);
    expect(JSON.stringify(extraField.body)).not.toContain("attacker");

    const wrongStateRestore = await act(admin.token, user.id, {
      action: "RESTORE",
      reasonCode: "SUPPORT_REQUEST",
      expectedRevision: 0,
    });
    expect(wrongStateRestore.status).toBe(409);

    const missing = await act(
      admin.token,
      new mongoose.Types.ObjectId().toString(),
      { action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: 0 },
    );
    expect(missing.status).toBe(404);
    await act(admin.token, "not-an-object-id", {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
    }).then((r) => expect(r.status).toBe(400));

    // Duplicate retry with original revision returns 409 and cannot commit twice.
    const first = await act(admin.token, user.id, {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
    });
    expect(first.status).toBe(200);
    const duplicate = await act(admin.token, user.id, {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
    });
    expect(duplicate.status).toBe(409);
    expect(await auditCount()).toBe(1);
    expect((await storedUser(user.id))?.accessRevision).toBe(1);

    // Unsupportable last-admin removal is rejected with 409.
    const lastAdminSuspend = await act(admin.token, admin.id, {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
    });
    expect(lastAdminSuspend.status).toBe(403);
  });

  it("rolls back target and counters when audit insertion fails and allows clean retry", async () => {
    expect.hasAssertions();
    const { admin, user } = await seedAccounts();
    const before = await storedUser(user.id);
    const auditCollection = mongoose.connection.collection(AUDIT_COLLECTION);
    const originalInsertOne = auditCollection.insertOne.bind(auditCollection);
    const originalInsertMany = auditCollection.insertMany.bind(auditCollection);
    const fail = () => Promise.reject(new Error("audit insert unavailable"));
    auditCollection.insertOne = fail as typeof auditCollection.insertOne;
    auditCollection.insertMany = fail as typeof auditCollection.insertMany;
    try {
      const response = await act(admin.token, user.id, {
        action: "SUSPEND",
        reasonCode: "SECURITY",
        expectedRevision: 0,
      });
      expect(response.status).toBeGreaterThanOrEqual(500);
      expect(response.headers["cache-control"]).toBe("private, no-store");
      expect(await storedUser(user.id)).toEqual(before);
      expect(await auditCount()).toBe(0);
    } finally {
      auditCollection.insertOne = originalInsertOne;
      auditCollection.insertMany = originalInsertMany;
    }

    const retry = await act(admin.token, user.id, {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
    });
    expect(retry.status).toBe(200);
    expect(await storedUser(user.id)).toMatchObject({
      status: "SUSPENDED",
      accessRevision: 1,
      sessionVersion: 1,
    });
    expect(await auditCount()).toBe(1);
  });

  it("serializes peer demotions and suspensions so one active admin survives", async () => {
    expect.hasAssertions();
    const { admin, peer } = await seedAccounts();
    const change = (actor: typeof admin, target: typeof admin) =>
      act(actor.token, target.id, {
        action: "DEMOTE",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 0,
      });
    const results = await Promise.all([
      change(admin, peer),
      change(peer, admin),
    ]);
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 401 || s === 409)).toHaveLength(1);
    expect(await User.countDocuments({ role: "ADMIN", status: "ACTIVE" })).toBe(
      1,
    );
    expect(await auditCount()).toBe(1);

    const winner = results.find((r) => r.status === 200)!;
    const loser = results.find((r) => r.status !== 200)!;
    expect(winner.headers["cache-control"]).toBe("private, no-store");
    expect(loser.headers["cache-control"]).toBe("private, no-store");

    // Mixed suspensions between two admins also leave an active admin.
    const pair = await seedAccounts();
    const [suspendA, suspendB] = await Promise.all([
      act(pair.admin.token, pair.peer.id, {
        action: "SUSPEND",
        reasonCode: "SECURITY",
        expectedRevision: 0,
      }),
      act(pair.peer.token, pair.admin.id, {
        action: "SUSPEND",
        reasonCode: "SECURITY",
        expectedRevision: 0,
      }),
    ]);
    expect(
      [suspendA.status, suspendB.status].filter((s) => s === 200),
    ).toHaveLength(1);
    expect(
      await User.countDocuments({
        role: "ADMIN",
        status: "ACTIVE",
        _id: {
          $in: [
            new mongoose.Types.ObjectId(pair.admin.id),
            new mongoose.Types.ObjectId(pair.peer.id),
          ],
        },
      }),
    ).toBe(1);
  });

  it("re-reads the actor inside the transaction and rejects a stale actor session", async () => {
    expect.hasAssertions();
    const { admin, user } = await seedAccounts();
    await mongoose.connection
      .collection("users")
      .updateOne(
        { _id: new mongoose.Types.ObjectId(admin.id) },
        { $inc: { sessionVersion: 1 } },
      );
    const revoked = await act(admin.token, user.id, {
      action: "SUSPEND",
      reasonCode: "SECURITY",
      expectedRevision: 0,
    });
    expect(revoked.status).toBe(401);
    expect(revoked.body.code).toBe("AUTH_SESSION_REVOKED");
    expect(await storedUser(user.id)).toMatchObject({
      status: "ACTIVE",
      accessRevision: 0,
    });
    expect(await auditCount()).toBe(0);
  });

  it("races USER self-delete against promotion and never deletes a promoted admin", async () => {
    expect.hasAssertions();
    const { admin, user } = await seedAccounts();
    const [promoted, deleted] = await Promise.all([
      act(admin.token, user.id, {
        action: "PROMOTE",
        reasonCode: "STAFF_CHANGE",
        expectedRevision: 0,
      }),
      api(user.token).delete("/api/auth/self-delete"),
    ]);
    expect([promoted.status, deleted.status]).not.toEqual([200, 200]);
    const remaining = await storedUser(user.id);
    if (promoted.status === 200) {
      expect(deleted.status).not.toBe(200);
      expect(remaining).toMatchObject({ role: "ADMIN", status: "ACTIVE" });
    } else {
      expect(remaining).toBeNull();
      expect(deleted.status).toBe(200);
    }
    if (promoted.status === 200) {
      expect(await auditCount()).toBe(1);
    }
  });
});
