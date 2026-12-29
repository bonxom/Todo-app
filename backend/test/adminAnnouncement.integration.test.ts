import mongoose from "mongoose";
import request from "supertest";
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
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

interface Seeded {
  id: string;
  token: string;
}
type Accounts = {
  admin: Seeded;
  peer: Seeded;
  user: Seeded;
  other: Seeded;
};

const ANNOUNCEMENT_KEYS = [
  "audience",
  "body",
  "createdAt",
  "endsAt",
  "id",
  "publishedAt",
  "revision",
  "startsAt",
  "status",
  "title",
  "updatedAt",
  "withdrawnAt",
];
const PUBLIC_KEYS = [
  "body",
  "endsAt",
  "id",
  "publishedAt",
  "revision",
  "startsAt",
  "title",
];
const EVENT_KEYS = [
  "_id",
  "actorId",
  "entityId",
  "entityType",
  "occurredAt",
  "operation",
  "previousRevision",
  "requestId",
  "revision",
];

let accounts: Accounts;
let clock = Date.UTC(2030, 0, 2, 10);

// Dynamic lookup keeps RED runs loadable before the platform barrel exists.
async function platformFn(
  name: string,
): Promise<(...args: unknown[]) => unknown> {
  const mod: unknown = await import("../src/modules/platform/index.js").catch(
    () => null,
  );
  expect(mod, "platform module barrel must exist").not.toBeNull();
  const fn = (mod as Record<string, unknown>)[name];
  expect(typeof fn, `platform barrel must export ${name}`).toBe("function");
  return fn as (...args: unknown[]) => unknown;
}

async function migratePlatform(): Promise<void> {
  await (
    await platformFn("migratePlatform")
  )();
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    title: "Scheduled maintenance",
    body: "The service restarts at 02:00 UTC.\nNo action needed.",
    audience: "ALL",
    startsAt: new Date(clock + 60_000).toISOString(),
    endsAt: new Date(clock + 3_600_000).toISOString(),
    ...overrides,
  };
}

async function createDraft(
  token: string,
  overrides: Record<string, unknown> = {},
) {
  const response = await api(token)
    .post("/api/admin/announcements")
    .send(payload(overrides));
  expect(response.status).toBe(201);
  return response.body.announcement as Record<string, unknown>;
}

async function publish(token: string, id: string, expectedRevision: number) {
  return api(token)
    .post(`/api/admin/announcements/${id}/actions`)
    .send({ action: "PUBLISH", expectedRevision });
}

async function activate(
  token: string,
  overrides: Record<string, unknown> = {},
) {
  const announcement = await createDraft(token, {
    startsAt: new Date(clock - 60_000).toISOString(),
    endsAt: new Date(clock + 3_600_000).toISOString(),
    ...overrides,
  });
  const published = await publish(token, String(announcement.id), 1);
  expect(published.status).toBe(200);
  return published.body.announcement as Record<string, unknown>;
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);

describe.skipIf(!hasChatTestMongo())("admin targeted announcements", () => {
  beforeEach(async () => {
    clock += 10_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(clock);
    accounts = (await seedAccounts()) as Accounts;
    await migratePlatform();
    const configure = await platformFn("configurePlanResolver");
    configure(async () => "FREE");
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  it("validates drafts strictly with trimmed plain text and exact envelopes", async () => {
    expect.hasAssertions();
    const created = await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send(payload({ title: "  Window  ", body: "  Line one\nLine two  " }));
    expect(created.status).toBe(201);
    expect(created.headers["cache-control"]).toBe("private, no-store");
    expect(Object.keys(created.body).sort()).toEqual([
      "announcement",
      "eventId",
    ]);
    expect(typeof created.body.eventId).toBe("string");
    const announcement = created.body.announcement;
    expect(Object.keys(announcement).sort()).toEqual(ANNOUNCEMENT_KEYS);
    expect(announcement).toMatchObject({
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      revision: 1,
      status: "DRAFT",
      title: "Window",
      body: "Line one\nLine two",
      audience: "ALL",
      startsAt: payload().startsAt,
      endsAt: payload().endsAt,
      publishedAt: null,
      withdrawnAt: null,
    });

    const personal = await api(accounts.user.token)
      .get("/api/announcements")
      .expect(200);
    expect(personal.headers["cache-control"]).toBe("private, no-store");
    expect(personal.body).toEqual({
      items: [],
      asOf: new Date(clock).toISOString(),
    });

    const updated = await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send({
        id: announcement.id,
        expectedRevision: 1,
        ...payload({ title: "Updated" }),
      });
    expect(updated.status).toBe(200);
    expect(updated.body.announcement).toMatchObject({
      id: announcement.id,
      revision: 2,
      title: "Updated",
    });
    await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send({ id: announcement.id, expectedRevision: 1, ...payload() })
      .expect(409);
    await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send({
        id: new mongoose.Types.ObjectId().toString(),
        expectedRevision: 1,
        ...payload(),
      })
      .expect(404);

    const invalid: Array<Record<string, unknown>> = [
      { title: "<b>Markup</b>" },
      { body: "Use <script>" },
      { title: "Bad\u0007bell" },
      { body: "Bad\u0001control" },
      { title: "x".repeat(121) },
      { title: "Line one\nLine two" },
      { body: "x".repeat(2001) },
      { title: "   " },
      { body: "  " },
      { audience: "PRO_ONLY" },
      { startsAt: "2030-01-02T10:01:00+07:00" },
      {
        startsAt: new Date(clock + 5_000).toISOString(),
        endsAt: new Date(clock + 5_000).toISOString(),
      },
      { extra: true },
    ];
    for (const overrides of invalid) {
      const response = await api(accounts.admin.token)
        .post("/api/admin/announcements")
        .send(payload(overrides));
      expect(response.status, JSON.stringify(overrides)).toBe(400);
      expect(response.headers["cache-control"]).toBe("private, no-store");
    }

    const max = await createDraft(accounts.admin.token, {
      title: "a".repeat(120),
      body: "b".repeat(2000),
    });
    expect(max.title).toHaveLength(120);
    expect(max.body).toHaveLength(2000);
    await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send({
        id: announcement.id,
        expectedRevision: 2,
        ...payload(),
        status: "DRAFT",
      })
      .expect(400);
    await api(accounts.admin.token)
      .post(`/api/admin/announcements/${announcement.id}/actions`)
      .send({ action: "PUBLISH", expectedRevision: 2, extra: true })
      .expect(400);
  });

  it("resolves audiences, UTC boundaries, resolver failures, expiry and withdrawal", async () => {
    expect.hasAssertions();
    const all = await activate(accounts.admin.token, {
      title: "All",
      audience: "ALL",
    });
    const free = await activate(accounts.admin.token, {
      title: "Free",
      audience: "FREE",
    });
    const pro = await activate(accounts.admin.token, {
      title: "Pro",
      audience: "PRO",
    });

    const visibleTo = (await platformFn("visibleTo")) as (
      item: unknown,
      account: { id: string; plan: "FREE" | "PRO" },
      now: Date,
    ) => boolean;
    const freeDoc = {
      ...free,
      startsAt: new Date(String(free.startsAt)),
      endsAt: new Date(String(free.endsAt)),
    };
    const freeAccount = { id: accounts.user.id, plan: "FREE" as const };
    expect(visibleTo(freeDoc, freeAccount, freeDoc.startsAt)).toBe(true);
    expect(visibleTo(freeDoc, freeAccount, freeDoc.endsAt)).toBe(false);
    expect(
      visibleTo(freeDoc, { ...freeAccount, plan: "PRO" }, freeDoc.startsAt),
    ).toBe(false);

    const configure = await platformFn("configurePlanResolver");
    const ids = async (token: string) =>
      (await api(token).get("/api/announcements").expect(200)).body.items.map(
        (item: { id: string }) => item.id,
      );

    expect((await ids(accounts.user.token)).sort()).toEqual(
      [all.id, free.id].sort(),
    );
    const personal = await api(accounts.user.token)
      .get("/api/announcements")
      .expect(200);
    for (const item of personal.body.items) {
      expect(Object.keys(item).sort()).toEqual(PUBLIC_KEYS);
      expect(item).not.toHaveProperty("audience");
    }
    configure(async () => "PRO");
    expect((await ids(accounts.user.token)).sort()).toEqual(
      [all.id, pro.id].sort(),
    );
    configure(async () => "FREE");

    const logSpies = [
      vi.spyOn(console, "error").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "info").mockImplementation(() => {}),
    ];
    configure(async () => {
      throw new Error("private-plan-detail");
    });
    expect(await ids(accounts.user.token)).toEqual([all.id]);
    for (const spy of logSpies) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain("private-plan-detail");
      }
    }
    configure(async () => "FREE");

    const boundary = await activate(accounts.admin.token, {
      title: "Boundary",
      startsAt: new Date(clock + 1_000).toISOString(),
      endsAt: new Date(clock + 5_000).toISOString(),
    });
    expect(await ids(accounts.user.token)).not.toContain(boundary.id);
    vi.setSystemTime(clock + 1_000);
    expect(await ids(accounts.user.token)).toContain(boundary.id);
    vi.setSystemTime(clock + 4_999);
    expect(await ids(accounts.user.token)).toContain(boundary.id);
    vi.setSystemTime(clock + 5_000);
    expect(await ids(accounts.user.token)).not.toContain(boundary.id);
    vi.setSystemTime(clock);

    const expiredDraft = await createDraft(accounts.admin.token, {
      title: "Expired",
      startsAt: new Date(clock + 100).toISOString(),
      endsAt: new Date(clock + 500).toISOString(),
    });
    vi.setSystemTime(clock + 500);
    expect(
      (await publish(accounts.admin.token, String(expiredDraft.id), 1)).status,
    ).toBe(409);
    vi.setSystemTime(clock);

    const withdrawn = await api(accounts.admin.token)
      .post(`/api/admin/announcements/${all.id}/actions`)
      .send({ action: "WITHDRAW", expectedRevision: 2 });
    expect(withdrawn.status).toBe(200);
    expect(withdrawn.body.announcement).toMatchObject({
      status: "WITHDRAWN",
      revision: 3,
      withdrawnAt: expect.any(String),
    });
    expect(await ids(accounts.other.token)).not.toContain(all.id);
    await api(accounts.admin.token)
      .post(`/api/admin/announcements/${all.id}/actions`)
      .send({ action: "WITHDRAW", expectedRevision: 3 })
      .expect(409);
    await api(accounts.admin.token)
      .post(`/api/admin/announcements/${all.id}/actions`)
      .send({ action: "PUBLISH", expectedRevision: 3 })
      .expect(409);
    await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send({
        id: all.id,
        expectedRevision: 3,
        ...payload({ title: "Revive" }),
      })
      .expect(409);
    await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send({
        id: free.id,
        expectedRevision: 2,
        ...payload({ title: "Edit published" }),
      })
      .expect(409);
    await api(accounts.admin.token)
      .post(`/api/admin/announcements/${expiredDraft.id}/actions`)
      .send({ action: "WITHDRAW", expectedRevision: 1 })
      .expect(409);
  });

  it("serializes competing edits and withdrawal disappears on the next refetch", async () => {
    expect.hasAssertions();
    const draft = await createDraft(accounts.admin.token);
    const id = String(draft.id);
    const edit = (title: string) =>
      api(accounts.admin.token)
        .post("/api/admin/announcements")
        .send({
          id,
          expectedRevision: 1,
          ...payload({
            title,
            startsAt: new Date(clock - 1_000).toISOString(),
          }),
        });
    const [first, second] = await Promise.all([edit("Edit A"), edit("Edit B")]);
    expect([first.status, second.status].sort()).toEqual([200, 409]);
    const winner =
      first.status === 200 ? first.body.announcement : second.body.announcement;
    expect(winner.revision).toBe(2);

    const published = await publish(accounts.admin.token, id, 2);
    expect(published.status).toBe(200);
    expect(published.body.announcement).toMatchObject({
      status: "PUBLISHED",
      revision: 3,
      withdrawnAt: null,
      publishedAt: expect.any(String),
    });
    const visible = await api(accounts.user.token)
      .get("/api/announcements")
      .expect(200);
    expect(visible.body.items.map((item: { id: string }) => item.id)).toContain(
      id,
    );

    await api(accounts.admin.token)
      .post(`/api/admin/announcements/${id}/actions`)
      .send({ action: "WITHDRAW", expectedRevision: 3 })
      .expect(200);
    const gone = await api(accounts.other.token)
      .get("/api/announcements")
      .expect(200);
    expect(
      gone.body.items.map((item: { id: string }) => item.id),
    ).not.toContain(id);
  });

  it("stores metadata-only events, rolls back audit failures and fails closed without guard", async () => {
    expect.hasAssertions();
    const logs = [
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "info").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];
    const titleSentinel = "PRIVATE_TITLE_SENTINEL";
    const bodySentinel = "PRIVATE_BODY_SENTINEL";
    const created = await createDraft(accounts.admin.token, {
      title: titleSentinel,
      body: bodySentinel,
    });
    const id = String(created.id);
    await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send({
        id,
        expectedRevision: 1,
        ...payload({ title: `${titleSentinel} v2` }),
      })
      .expect(200);
    await publish(accounts.admin.token, id, 2);
    await api(accounts.admin.token)
      .post(`/api/admin/announcements/${id}/actions`)
      .send({ action: "WITHDRAW", expectedRevision: 3 })
      .expect(200);

    const events = mongoose.connection.collection("platform_events");
    const rows = await events.find({}).sort({ occurredAt: 1 }).toArray();
    expect(rows).toHaveLength(4);
    expect(rows.map((row) => [row.revision, row.previousRevision])).toEqual([
      [1, null],
      [2, 1],
      [3, 2],
      [4, 3],
    ]);
    for (const row of rows) {
      for (const key of EVENT_KEYS) expect(row).toHaveProperty(key);
      expect(row).not.toHaveProperty("title");
      expect(row).not.toHaveProperty("body");
      expect(row).not.toHaveProperty("value");
      expect(String(row.entityId)).toBe(id);
      expect(String(row.actorId)).toBe(accounts.admin.id);
      expect(row.entityType).toBe("ANNOUNCEMENT");
      expect(row.occurredAt).toBeInstanceOf(Date);
      expect(typeof row.operation).toBe("string");
      expect(String(row.requestId).length).toBeGreaterThan(0);
    }
    expect(JSON.stringify(rows)).not.toContain(titleSentinel);
    expect(JSON.stringify(rows)).not.toContain(bodySentinel);
    expect(await events.indexes()).toContainEqual(
      expect.objectContaining({ expireAfterSeconds: 31536000 }),
    );

    const announcements = mongoose.connection.collection(
      "platform_announcements",
    );
    const draft = await createDraft(accounts.admin.token, {
      title: "Rollback base",
    });
    const draftId = String(draft.id);
    const originalInsertOne = events.insertOne.bind(events);
    const originalInsertMany = events.insertMany.bind(events);
    events.insertOne = (() =>
      Promise.reject(
        new Error("audit unavailable"),
      )) as typeof events.insertOne;
    events.insertMany = (() =>
      Promise.reject(
        new Error("audit unavailable"),
      )) as typeof events.insertMany;
    try {
      const failedCreate = await api(accounts.admin.token)
        .post("/api/admin/announcements")
        .send(payload({ title: "Must not persist" }));
      expect(failedCreate.status).toBeGreaterThanOrEqual(500);
      const failedUpdate = await api(accounts.admin.token)
        .post("/api/admin/announcements")
        .send({
          id: draftId,
          expectedRevision: 1,
          ...payload({ title: "Changed" }),
        });
      expect(failedUpdate.status).toBeGreaterThanOrEqual(500);
    } finally {
      events.insertOne = originalInsertOne;
      events.insertMany = originalInsertMany;
    }
    const stored = await announcements.findOne({
      _id: new mongoose.Types.ObjectId(draftId),
    });
    expect(stored).toMatchObject({ revision: 1, title: "Rollback base" });
    expect(
      await announcements.countDocuments({ title: "Must not persist" }),
    ).toBe(0);

    const countBefore = await announcements.countDocuments({});
    for (const name of ["platform_guard", "platform_guards"]) {
      await mongoose.connection
        .collection<{ _id: string }>(name)
        .deleteOne({ _id: "platform" });
    }
    const noGuard = await api(accounts.admin.token)
      .post("/api/admin/announcements")
      .send(payload({ title: "No guard" }));
    expect(noGuard.status).toBeGreaterThanOrEqual(500);
    expect(await announcements.countDocuments({})).toBe(countBefore);
    await migratePlatform();

    for (const spy of logs) {
      for (const call of spy.mock.calls) {
        expect(JSON.stringify(call)).not.toContain(titleSentinel);
        expect(JSON.stringify(call)).not.toContain(bodySentinel);
      }
    }
  });

  it("paginates newest-first ties on the admin endpoint and caps personal items at 20", async () => {
    expect.hasAssertions();
    const ids: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      ids.push(
        String(
          (await activate(accounts.admin.token, { title: `Tie ${index}` })).id,
        ),
      );
    }
    const all = await api(accounts.admin.token)
      .get("/api/admin/announcements?limit=10")
      .expect(200);
    expect(Object.keys(all.body).sort()).toEqual(["items", "nextCursor"]);
    for (const item of all.body.items) {
      expect(Object.keys(item).sort()).toEqual(ANNOUNCEMENT_KEYS);
    }
    const expected = [...ids].sort().reverse();
    expect(all.body.items.map((item: { id: string }) => item.id)).toEqual(
      expected,
    );
    const pageOne = await api(accounts.admin.token)
      .get("/api/admin/announcements?limit=2")
      .expect(200);
    expect(pageOne.body.items.map((item: { id: string }) => item.id)).toEqual(
      expected.slice(0, 2),
    );
    const pageTwo = await api(accounts.admin.token)
      .get(
        `/api/admin/announcements?limit=2&cursor=${encodeURIComponent(pageOne.body.nextCursor)}`,
      )
      .expect(200);
    expect(pageTwo.body.items.map((item: { id: string }) => item.id)).toEqual(
      expected.slice(2),
    );
    expect(pageTwo.body.nextCursor).toBeNull();
    await api(accounts.admin.token)
      .get("/api/admin/announcements?cursor=bad-cursor!!!")
      .expect(400);

    for (let index = 3; index < 21; index += 1) {
      await activate(accounts.admin.token, { title: `Bulk ${index}` });
    }
    const personal = await api(accounts.user.token)
      .get("/api/announcements")
      .expect(200);
    expect(personal.body.items).toHaveLength(20);
    expect(
      new Set(personal.body.items.map((item: { id: string }) => item.id)).size,
    ).toBe(20);
    expect(personal.headers["cache-control"]).toBe("private, no-store");
  }, 30_000);

  it("requires active actors, admin gates and writes enabled", async () => {
    expect.hasAssertions();
    await request(app).get("/api/announcements").expect(401);
    const guestAdmin = await request(app)
      .get("/api/admin/announcements")
      .expect(401);
    expect(guestAdmin.headers["cache-control"]).toMatch(/no-store/);
    await api(accounts.user.token).get("/api/admin/announcements").expect(403);
    await api(accounts.user.token)
      .post("/api/admin/announcements")
      .send(payload())
      .expect(403);

    const draft = await createDraft(accounts.admin.token);
    const id = String(draft.id);
    const previous = process.env.ADMIN_WRITES_ENABLED;
    try {
      for (const flag of [undefined, "false", "TRUE", "1"]) {
        if (flag === undefined) delete process.env.ADMIN_WRITES_ENABLED;
        else process.env.ADMIN_WRITES_ENABLED = flag;
        for (const response of [
          await api(accounts.admin.token)
            .post("/api/admin/announcements")
            .send(payload()),
          await publish(accounts.admin.token, id, 1),
        ]) {
          expect(response.status).toBe(503);
          expect(response.body.code).toBe("ADMIN_WRITES_DISABLED");
          expect(response.headers["cache-control"]).toBe("private, no-store");
        }
        await api(accounts.admin.token)
          .get("/api/admin/announcements")
          .expect(200);
        await api(accounts.user.token).get("/api/announcements").expect(200);
      }
    } finally {
      if (previous === undefined) delete process.env.ADMIN_WRITES_ENABLED;
      else process.env.ADMIN_WRITES_ENABLED = previous;
    }

    await api(accounts.admin.token)
      .post(`/api/admin/users/${accounts.peer.id}/actions`)
      .send({ action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: 0 })
      .expect(200);
    const revoked = await api(accounts.peer.token)
      .get("/api/admin/announcements")
      .expect(401);
    expect(revoked.headers["cache-control"]).toBe("private, no-store");
    await api(accounts.admin.token)
      .post(`/api/admin/users/${accounts.user.id}/actions`)
      .send({ action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: 0 })
      .expect(200);
    const suspended = await api(accounts.user.token)
      .get("/api/announcements")
      .expect(401);
    expect(suspended.headers["cache-control"]).toBe("private, no-store");
  });
});
