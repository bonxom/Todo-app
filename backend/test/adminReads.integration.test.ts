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
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

const ACCOUNT_KEYS = [
  "accessRevision",
  "createdAt",
  "email",
  "id",
  "name",
  "role",
  "status",
];
const EVENT_KEYS = [
  "action",
  "actorId",
  "after",
  "before",
  "id",
  "occurredAt",
  "reasonCode",
  "requestId",
  "targetId",
];
const SNAPSHOT_KEYS = ["accessRevision", "role", "status"];

function auditDoc(overrides: Record<string, unknown>) {
  return {
    _id: new mongoose.Types.ObjectId(),
    occurredAt: new Date("2026-02-27T10:00:00.000Z"),
    actorId: new mongoose.Types.ObjectId().toString(),
    targetId: new mongoose.Types.ObjectId().toString(),
    requestId: "req-seed",
    action: "SUSPEND",
    reasonCode: "SECURITY",
    before: { role: "USER", status: "ACTIVE", accessRevision: 0 },
    after: { role: "USER", status: "SUSPENDED", accessRevision: 1 },
    ...overrides,
  };
}

let emailSequence = 0;

async function seedUser(
  name: string,
  createdAt: Date,
  extra: Record<string, unknown> = {},
) {
  const _id = new mongoose.Types.ObjectId();
  emailSequence += 1;
  const email = `${name.replace(/[^a-z0-9]/gi, "").toLowerCase()}${emailSequence}@example.test`;
  const normalizedName = name.trim().toLowerCase();
  await mongoose.connection.collection("users").insertOne({
    _id,
    name,
    email,
    password: "not-a-real-hash",
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
    accessRevision: 0,
    categories: [],
    avatarUrl: "",
    nationality: "Vietnam",
    nameKey: normalizedName,
    emailKey: email,
    createdAt,
    updatedAt: createdAt,
    ...extra,
  });
  return { id: _id.toString(), email };
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("admin account and audit reads", () => {
  it("returns overview totals and seven UTC buckets across midnight rollover", async () => {
    const asOf = new Date("2026-03-01T00:00:00.000Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(asOf);
    const { admin } = await seedAccounts();

    const start = new Date("2026-02-23T00:00:00.000Z");
    await seedUser("Boundary start", start);
    await seedUser("Before start", new Date(start.getTime() - 1));
    await seedUser("Exact asOf", asOf);
    await seedUser("After asOf", new Date(asOf.getTime() + 1));
    await seedUser("Gap day", new Date("2026-02-26T12:00:00.000Z"));
    await seedUser("Suspended admin", new Date("2026-02-28T23:59:59.999Z"), {
      role: "ADMIN",
      status: "SUSPENDED",
    });

    const response = await api(admin.token)
      .get("/api/admin/overview")
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    const overview = response.body;
    expect(Object.keys(overview).sort()).toEqual([
      "active",
      "asOf",
      "dailyRegistrations",
      "recentEvents",
      "registrations7d",
      "suspended",
      "total",
    ]);
    expect(overview.asOf).toBe(asOf.toISOString());
    expect(overview.active + overview.suspended).toBe(overview.total);
    expect(overview.dailyRegistrations).toHaveLength(7);
    expect(
      overview.dailyRegistrations.map((d: { date: string }) => d.date),
    ).toEqual([
      "2026-02-23",
      "2026-02-24",
      "2026-02-25",
      "2026-02-26",
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
    ]);
    for (const bucket of overview.dailyRegistrations) {
      expect(Object.keys(bucket).sort()).toEqual(["count", "date"]);
    }
    expect(
      overview.dailyRegistrations.reduce(
        (n: number, d: { count: number }) => n + d.count,
        0,
      ),
    ).toBe(overview.registrations7d);
    const byDate = Object.fromEntries(
      overview.dailyRegistrations.map((d: { date: string; count: number }) => [
        d.date,
        d.count,
      ]),
    );
    expect(byDate["2026-02-23"]).toBeGreaterThanOrEqual(1);
    expect(byDate["2026-02-26"]).toBeGreaterThanOrEqual(1);
    expect(byDate["2026-02-28"]).toBeGreaterThanOrEqual(1);
    expect(byDate["2026-03-01"]).toBeGreaterThanOrEqual(1);
    expect(byDate["2026-02-24"]).toBe(0);
    const expectedRegistered = await mongoose.connection
      .collection("users")
      .countDocuments({ createdAt: { $gte: start, $lte: asOf } });
    expect(overview.registrations7d).toBe(expectedRegistered);

    // Registrations grid link bound: createdFrom = window start, createdBefore = asOf + 1ms.
    const linked = await api(admin.token)
      .get(
        `/api/admin/users?createdFrom=${encodeURIComponent(start.toISOString())}&createdBefore=${encodeURIComponent(new Date(asOf.getTime() + 1).toISOString())}`,
      )
      .expect(200);
    expect(linked.body.items.length).toBeGreaterThan(0);
    expect(
      linked.body.items.some(
        (item: { name: string }) => item.name === "Exact asOf",
      ),
    ).toBe(true);
    expect(
      linked.body.items.some(
        (item: { name: string }) => item.name === "Before start",
      ),
    ).toBe(false);
    expect(
      linked.body.items.some(
        (item: { name: string }) => item.name === "After asOf",
      ),
    ).toBe(false);
  });

  it("lists accounts with literal q, combined filters and exact projections", async () => {
    expect.hasAssertions();
    const { admin } = await seedAccounts();
    const now = new Date();
    await seedUser("zzmeta[one", now);
    await seedUser("zzmetaXone", now);
    await seedUser("literal.*star", now);
    await seedUser("literalZZstar", now);
    const suspendedAdmin = await seedUser("zzrole target", now, {
      role: "ADMIN",
      status: "SUSPENDED",
    });
    await seedUser("zzrole active", now, { role: "ADMIN", status: "ACTIVE" });

    const meta = await api(admin.token)
      .get(`/api/admin/users?q=${encodeURIComponent("  zzmeta[  ")}`)
      .expect(200);
    expect(meta.body.items.map((i: { name: string }) => i.name)).toEqual([
      "zzmeta[one",
    ]);
    expect(Object.keys(meta.body).sort()).toEqual(["items", "nextCursor"]);
    expect(Object.keys(meta.body.items[0]).sort()).toEqual(ACCOUNT_KEYS);
    expect(meta.body.items[0].id).toBe(
      (await mongoose.connection
        .collection("users")
        .findOne({ name: "zzmeta[one" }))!._id.toString(),
    );

    const literal = await api(admin.token)
      .get(`/api/admin/users?q=${encodeURIComponent("literal.*")}`)
      .expect(200);
    expect(literal.body.items.map((i: { name: string }) => i.name)).toEqual([
      "literal.*star",
    ]);

    const combined = await api(admin.token)
      .get(
        `/api/admin/users?q=${encodeURIComponent("zzrole")}&role=ADMIN&status=SUSPENDED`,
      )
      .expect(200);
    expect(combined.body.items).toHaveLength(1);
    expect(combined.body.items[0]).toMatchObject({
      id: suspendedAdmin.id,
      role: "ADMIN",
      status: "SUSPENDED",
      accessRevision: 0,
    });
    expect(combined.body.items[0]).not.toHaveProperty("sessionVersion");
    expect(combined.body.items[0]).not.toHaveProperty("password");
    expect(combined.body.items[0]).not.toHaveProperty("nameKey");

    const none = await api(admin.token)
      .get("/api/admin/users?q=no-such-account-prefix")
      .expect(200);
    expect(none.body).toEqual({ items: [], nextCursor: null });

    const idSearch = await api(admin.token)
      .get(`/api/admin/users?q=${suspendedAdmin.id}`)
      .expect(200);
    expect(idSearch.body.items.map((i: { id: string }) => i.id)).toEqual([
      suspendedAdmin.id,
    ]);

    const bad = await api(admin.token)
      .get(
        `/api/admin/users?createdFrom=${encodeURIComponent("2026-02-02T00:00:00.000Z")}&createdBefore=${encodeURIComponent("2026-02-01T00:00:00.000Z")}`,
      )
      .expect(400);
    expect(JSON.stringify(bad.body)).not.toContain("2026-02");
  });

  it("paginates same-millisecond rows without duplicates and rejects bad cursors", async () => {
    expect.hasAssertions();
    const { admin } = await seedAccounts();
    const same = new Date("2026-01-05T08:00:00.123Z");
    const inserted = [];
    for (const suffix of ["a", "b", "c", "d"]) {
      inserted.push(await seedUser(`zzpage-${suffix}`, same));
    }
    const first = await api(admin.token)
      .get("/api/admin/users?q=zzpage&limit=2")
      .expect(200);
    expect(first.body.items).toHaveLength(2);
    expect(typeof first.body.nextCursor).toBe("string");
    expect(first.body.nextCursor).not.toContain("zzpage");
    const second = await api(admin.token)
      .get(
        `/api/admin/users?q=zzpage&limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .expect(200);
    expect(second.body.items).toHaveLength(2);
    expect(second.body.nextCursor).toBeNull();
    const seen = [
      ...first.body.items.map((i: { id: string }) => i.id),
      ...second.body.items.map((i: { id: string }) => i.id),
    ];
    expect(new Set(seen).size).toBe(4);
    expect(seen.sort()).toEqual(inserted.map((u) => u.id).sort());

    const mismatched = await api(admin.token)
      .get(
        `/api/admin/users?q=zzmeta&limit=2&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .expect(400);
    expect(JSON.stringify(mismatched.body)).not.toContain("zzpage");
    await api(admin.token)
      .get(
        `/api/admin/users?q=zzpage&cursor=${encodeURIComponent(`tampered-${first.body.nextCursor}`)}`,
      )
      .expect(400);
    await api(admin.token).get("/api/admin/users?limit=0").expect(400);
    await api(admin.token).get("/api/admin/users?limit=101").expect(400);
  });

  it("returns detail with independent scalar counts, mixed-parent tasks counted once and recent events", async () => {
    expect.hasAssertions();
    const { admin } = await seedAccounts();
    const target = await seedUser("zzdetail target", new Date());
    const other = await seedUser("zzdetail other", new Date());
    const targetOid = new mongoose.Types.ObjectId(target.id);
    const otherOid = new mongoose.Types.ObjectId(other.id);
    const categoryId = new mongoose.Types.ObjectId();
    const projectId = new mongoose.Types.ObjectId();
    const otherCategoryId = new mongoose.Types.ObjectId();
    const otherProjectId = new mongoose.Types.ObjectId();
    await mongoose.connection.collection("categories").insertMany([
      { _id: categoryId, userId: targetOid, name: "Own" },
      { _id: otherCategoryId, userId: otherOid, name: "Foreign" },
    ]);
    await mongoose.connection.collection("projects").insertMany([
      { _id: projectId, userId: targetOid, name: "Own project" },
      { _id: otherProjectId, userId: otherOid, name: "Foreign project" },
    ]);
    await mongoose.connection.collection("tasks").insertMany([
      {
        _id: new mongoose.Types.ObjectId(),
        title: "cat only",
        categoryId,
        projectId: null,
        userId: targetOid,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        title: "project only",
        categoryId: null,
        projectId,
        userId: targetOid,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        title: "both owned",
        categoryId,
        projectId,
        userId: targetOid,
      },
      {
        _id: new mongoose.Types.ObjectId(),
        title: "mixed parent",
        categoryId: otherCategoryId,
        projectId,
        userId: targetOid,
      },
    ]);
    const eventTarget = auditDoc({
      targetId: target.id,
      actorId: admin.id,
      occurredAt: new Date("2026-02-27T10:00:00.000Z"),
    });
    const unrelated = auditDoc({
      targetId: other.id,
      actorId: admin.id,
    });
    await mongoose.connection
      .collection("admin_audit_events")
      .insertMany([eventTarget, unrelated]);

    const detail = await api(admin.token)
      .get(`/api/admin/users/${target.id}`)
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    expect(Object.keys(detail.body).sort()).toEqual(
      [...ACCOUNT_KEYS, "counts", "recentEvents"].sort(),
    );
    expect(Object.keys(detail.body.counts).sort()).toEqual([
      "categories",
      "projects",
      "tasks",
    ]);
    expect(detail.body.counts).toEqual({
      tasks: 3,
      projects: 1,
      categories: 1,
    });
    expect(detail.body.recentEvents).toHaveLength(1);
    expect(detail.body.recentEvents[0].targetId).toBe(target.id);
    expect(Object.keys(detail.body).sort()).not.toContain("restoredAt");

    // Unavailable count stays null while other counts remain available.
    const tasksCollection = mongoose.connection.collection("tasks");
    const originalCount = tasksCollection.countDocuments.bind(tasksCollection);
    const originalAggregate = tasksCollection.aggregate.bind(tasksCollection);
    tasksCollection.countDocuments = (() =>
      Promise.reject(
        new Error("count unavailable"),
      )) as typeof tasksCollection.countDocuments;
    tasksCollection.aggregate = (() => {
      throw new Error("aggregate unavailable");
    }) as typeof tasksCollection.aggregate;
    try {
      const partial = await api(admin.token)
        .get(`/api/admin/users/${target.id}`)
        .expect(200);
      expect(partial.body.counts.tasks).toBeNull();
      expect(partial.body.counts.categories).toBe(1);
    } finally {
      tasksCollection.countDocuments = originalCount;
      tasksCollection.aggregate = originalAggregate;
    }

    const missing = await api(admin.token)
      .get(`/api/admin/users/${new mongoose.Types.ObjectId().toString()}`)
      .expect(404);
    expect(Object.keys(missing.body).sort()).toEqual(["code", "message"]);
    await api(admin.token).get("/api/admin/users/not-an-id").expect(400);
  });

  it("filters audit events with UTC bounds, keyset pagination and retains deleted targets", async () => {
    expect.hasAssertions();
    const first = await seedAccounts();
    const admin = first.admin;
    const user = first.user;
    const deletedId = new mongoose.Types.ObjectId().toString();
    const sameOccurredAt = new Date("2026-02-20T12:00:00.000Z");
    const events = [
      auditDoc({
        occurredAt: sameOccurredAt,
        actorId: admin.id,
        targetId: user.id,
        action: "SUSPEND",
        reasonCode: "SECURITY",
        before: { role: "USER", status: "ACTIVE", accessRevision: 0 },
        after: { role: "USER", status: "SUSPENDED", accessRevision: 1 },
      }),
      auditDoc({
        occurredAt: sameOccurredAt,
        actorId: admin.id,
        targetId: user.id,
        action: "RESTORE",
        reasonCode: "SUPPORT_REQUEST",
      }),
      auditDoc({
        occurredAt: new Date("2026-02-21T12:00:00.000Z"),
        actorId: admin.id,
        targetId: deletedId,
        action: "REVOKE_SESSIONS",
        reasonCode: "POLICY",
      }),
      auditDoc({
        occurredAt: new Date("2026-02-19T12:00:00.000Z"),
        actorId: deletedId,
        targetId: user.id,
        action: "PROMOTE",
        reasonCode: "STAFF_CHANGE",
      }),
      auditDoc({
        occurredAt: new Date("2026-02-25T12:00:00.000Z"),
        actorId: user.id,
        targetId: admin.id,
        action: "SUSPEND",
        reasonCode: "SECURITY",
      }),
    ];
    await mongoose.connection
      .collection("admin_audit_events")
      .insertMany(events);

    const all = await api(admin.token)
      .get("/api/admin/audit?limit=100")
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    expect(Object.keys(all.body).sort()).toEqual(["items", "nextCursor"]);
    for (const event of all.body.items) {
      expect(Object.keys(event).sort()).toEqual(EVENT_KEYS);
      expect(Object.keys(event.before).sort()).toEqual(SNAPSHOT_KEYS);
      expect(Object.keys(event.after).sort()).toEqual(SNAPSHOT_KEYS);
      expect(event).not.toHaveProperty("sessionVersion");
    }
    const times = all.body.items.map((e: { occurredAt: string }) =>
      Date.parse(e.occurredAt),
    );
    expect([...times].sort((a, b) => b - a)).toEqual(times);

    const deleted = await api(admin.token)
      .get(`/api/admin/audit?targetId=${deletedId}`)
      .expect(200);
    expect(deleted.body.items).toHaveLength(1);
    expect(deleted.body.items[0].targetId).toBe(deletedId);
    expect(deleted.body.items[0].action).toBe("REVOKE_SESSIONS");

    const actorDeleted = await api(admin.token)
      .get(`/api/admin/audit?actorId=${deletedId}`)
      .expect(200);
    expect(actorDeleted.body.items).toHaveLength(1);

    const byAction = await api(admin.token)
      .get("/api/admin/audit?action=PROMOTE")
      .expect(200);
    expect(
      byAction.body.items.map((e: { action: string }) => e.action),
    ).toEqual(["PROMOTE"]);

    const range = await api(admin.token)
      .get(
        `/api/admin/audit?from=${encodeURIComponent("2026-02-20T12:00:00.000Z")}&before=${encodeURIComponent("2026-02-21T12:00:00.000Z")}`,
      )
      .expect(200);
    expect(
      range.body.items.map((e: { occurredAt: string }) => e.occurredAt),
    ).toEqual([sameOccurredAt.toISOString(), sameOccurredAt.toISOString()]);

    const pageOne = await api(admin.token)
      .get(
        `/api/admin/audit?actorId=${admin.id}&from=${encodeURIComponent("2026-02-20T12:00:00.000Z")}&before=${encodeURIComponent("2026-02-21T12:00:00.000Z")}&limit=1`,
      )
      .expect(200);
    expect(pageOne.body.items).toHaveLength(1);
    expect(pageOne.body.nextCursor).not.toContain(admin.id);
    const pageTwo = await api(admin.token)
      .get(
        `/api/admin/audit?actorId=${admin.id}&from=${encodeURIComponent("2026-02-20T12:00:00.000Z")}&before=${encodeURIComponent("2026-02-21T12:00:00.000Z")}&limit=1&cursor=${encodeURIComponent(pageOne.body.nextCursor)}`,
      )
      .expect(200);
    expect(pageTwo.body.items).toHaveLength(1);
    expect(pageTwo.body.items[0].id).not.toBe(pageOne.body.items[0].id);

    await api(admin.token)
      .get(
        `/api/admin/audit?action=PROMOTE&cursor=${encodeURIComponent(pageOne.body.nextCursor)}&from=${encodeURIComponent("2026-02-20T12:00:00.000Z")}&before=${encodeURIComponent("2026-02-21T12:00:00.000Z")}&actorId=${admin.id}`,
      )
      .expect(400);
    await api(admin.token)
      .get(`/api/admin/audit?cursor=${encodeURIComponent("bad-cursor!!!")}`)
      .expect(400);
    await api(admin.token)
      .get(
        `/api/admin/audit?from=${encodeURIComponent("2026-02-21T12:00:00.000Z")}&before=${encodeURIComponent("2026-02-20T12:00:00.000Z")}`,
      )
      .expect(400);
    await api(admin.token).get("/api/admin/audit?actorId=nope").expect(400);
  });

  it("handles empty audit and overview partial failures independently", async () => {
    expect.hasAssertions();
    const { admin } = await seedAccounts();
    const auditCollection =
      mongoose.connection.collection("admin_audit_events");
    const usersCollection = mongoose.connection.collection("users");

    // Successful empty audit query returns [] while overview recentEvents is [] not null.
    const empty = await api(admin.token).get("/api/admin/audit").expect(200);
    expect(empty.body).toEqual({ items: [], nextCursor: null });
    const overviewEmpty = await api(admin.token)
      .get("/api/admin/overview")
      .expect(200);
    expect(overviewEmpty.body.recentEvents).toEqual([]);

    const originalFind = auditCollection.find.bind(auditCollection);
    auditCollection.find = (() => {
      throw new Error("audit unavailable");
    }) as typeof auditCollection.find;
    try {
      const partial = await api(admin.token)
        .get("/api/admin/overview")
        .expect(200);
      expect(partial.body.recentEvents).toBeNull();
      expect(partial.body.active + partial.body.suspended).toBe(
        partial.body.total,
      );
      await api(admin.token).get("/api/admin/audit?limit=5").expect(500);
    } finally {
      auditCollection.find = originalFind;
    }

    const originalUsersCount =
      usersCollection.countDocuments.bind(usersCollection);
    const originalUsersAggregate =
      usersCollection.aggregate.bind(usersCollection);
    usersCollection.countDocuments = (() =>
      Promise.reject(
        new Error("totals unavailable"),
      )) as typeof usersCollection.countDocuments;
    usersCollection.aggregate = (() => {
      throw new Error("totals unavailable");
    }) as typeof usersCollection.aggregate;
    try {
      const failed = await api(admin.token).get("/api/admin/overview");
      expect(failed.status).toBeGreaterThanOrEqual(500);
      expect(failed.headers["cache-control"]).toBe("private, no-store");
      expect(failed.body).not.toHaveProperty("total");
      expect(failed.body).not.toHaveProperty("dailyRegistrations");
      expect(Object.keys(failed.body).sort()).toEqual(["code", "message"]);
    } finally {
      usersCollection.countDocuments = originalUsersCount;
      usersCollection.aggregate = originalUsersAggregate;
    }
  });
});
