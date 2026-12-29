import mongoose from "mongoose";
import User from "../src/modules/users/user.model.js";
import request from "supertest";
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

beforeAll(async () => {
  await setupAdminDb();
});

afterAll(teardownAdminDb);
afterEach(() => {
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("admin HTTP security", () => {
  it("requires authentication and rejects anonymous access with private no-store", async () => {
    const response = await request(app).get("/api/admin/users").expect(401);
    expect(response.headers["cache-control"]).toMatch(/no-store/);
    expect(response.headers["cache-control"]).toContain("private");
  });

  it("rejects authenticated USER and forged local role with 403 and no-store", async () => {
    const { user } = await seedAccounts();
    const response = await api(user.token)
      .get("/api/admin/users")
      .set("x-role", "ADMIN")
      .expect(403);
    expect(response.headers["cache-control"]).toContain("private");
    expect(response.headers["cache-control"]).toContain("no-store");
    const forged = await request(app)
      .get("/api/admin/overview")
      .set("Authorization", `Bearer ${user.token}`)
      .set("x-user-role", "ADMIN")
      .expect(403);
    expect(forged.headers["cache-control"]).toContain("no-store");
  });

  it("rejects malformed filters with 400 and no-store and freezes schema limits", async () => {
    const { admin } = await seedAccounts();
    const response = await api(admin.token)
      .get("/api/admin/users?limit=101")
      .expect(400);
    expect(response.headers["cache-control"]).toBe("private, no-store");
    // Dynamic import: admin.validation.ts is created by this task; static import would break RED runs.
    const validation: unknown =
      await import("../src/modules/admin/admin.validation.js").catch(
        () => null,
      );
    expect(validation).not.toBeNull();
    const schema =
      typeof validation === "object" && validation !== null ? validation : {};
    const candidate =
      "accountFiltersSchema" in schema ? schema.accountFiltersSchema : null;
    const parse = (value: unknown): { success: boolean } =>
      candidate && typeof candidate === "object" && "safeParse" in candidate
        ? (
            candidate as {
              safeParse: (input: unknown) => { success: boolean };
            }
          ).safeParse(value)
        : { success: false };
    expect(candidate).not.toBeNull();
    expect(parse({ limit: "101" }).success).toBe(false);
    expect(parse({ limit: "100" }).success).toBe(true);
    expect(parse({ q: "x".repeat(101) }).success).toBe(false);
    expect(parse({ role: "ROOT" }).success).toBe(false);
    expect(
      parse({
        createdFrom: "2026-01-02T00:00:00.000Z",
        createdBefore: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });

  it("keeps no-store on malformed JSON and does not echo or log private sentinels", async () => {
    const { admin } = await seedAccounts();
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const sentinel = "SENTINEL-private-name@example.test";
    const malformed = await api(admin.token)
      .post(
        `/api/admin/users/${new mongoose.Types.ObjectId().toString()}/actions`,
      )
      .set("Content-Type", "application/json")
      .send(`{"action":"SUSPEND","secret":"${sentinel}"`)
      .expect(400);
    expect(malformed.headers["cache-control"]).toBe("private, no-store");
    expect(JSON.stringify(malformed.body)).not.toContain(sentinel);

    const extra = await api(admin.token)
      .post(
        `/api/admin/users/${new mongoose.Types.ObjectId().toString()}/actions`,
      )
      .send({
        action: "SUSPEND",
        reasonCode: "SECURITY",
        expectedRevision: 0,
        [sentinel]: true,
      })
      .expect(400);
    expect(extra.headers["cache-control"]).toBe("private, no-store");
    expect(JSON.stringify(extra.body)).not.toContain(sentinel);

    const query = await api(admin.token)
      .get(`/api/admin/users?q=${encodeURIComponent(sentinel)}&limit=999`)
      .expect(400);
    expect(query.headers["cache-control"]).toBe("private, no-store");
    expect(JSON.stringify(query.body)).not.toContain(sentinel);

    for (const call of errorSpy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(sentinel);
    }
    for (const call of logSpy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(sentinel);
    }
  });

  it("returns terminal AUTH_SESSION_REVOKED for invalidated sessions", async () => {
    const { admin } = await seedAccounts();
    await User.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(admin.id) },
      { $inc: { sessionVersion: 1 } },
    );
    const revoked = await api(admin.token).get("/api/admin/users").expect(401);
    expect(revoked.body.code).toBe("AUTH_SESSION_REVOKED");
    expect(revoked.headers["cache-control"]).toBe("private, no-store");
  });

  it("returns 403 for admin mutations when ADMIN_WRITES_ENABLED is off", async () => {
    const prev = process.env.ADMIN_WRITES_ENABLED;
    try {
      delete process.env.ADMIN_WRITES_ENABLED;
      const { admin, user } = await seedAccounts();
      for (const flag of [undefined, "false", "TRUE", "1"]) {
        if (flag === undefined) delete process.env.ADMIN_WRITES_ENABLED;
        else process.env.ADMIN_WRITES_ENABLED = flag;
        const response = await api(admin.token)
          .post(`/api/admin/users/${user.id}/actions`)
          .send({
            action: "SUSPEND",
            reasonCode: "SECURITY",
            expectedRevision: 0,
          });
        expect(response.status).toBe(403);
        expect(response.headers["cache-control"]).toBe("private, no-store");
      }
      const forbidden = await api(user.token)
        .post(`/api/admin/users/${admin.id}/actions`)
        .send({
          action: "SUSPEND",
          reasonCode: "SECURITY",
          expectedRevision: 0,
        });
      expect(forbidden.status).toBe(403);
    } finally {
      if (prev === undefined) delete process.env.ADMIN_WRITES_ENABLED;
      else process.env.ADMIN_WRITES_ENABLED = prev;
    }
  });

  it("rejects malformed action inputs and unknown routes with safe envelopes", async () => {
    const { admin, user } = await seedAccounts();
    const cases: Array<Record<string, unknown>> = [
      { action: "DELETE", reasonCode: "SECURITY", expectedRevision: 0 },
      { action: "SUSPEND", reasonCode: "FREE_TEXT", expectedRevision: 0 },
      { action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: -1 },
      { action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: 1.5 },
      { action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: "0" },
      { action: "SUSPEND", reasonCode: "SECURITY" },
    ];
    for (const body of cases) {
      const response = await api(admin.token)
        .post(`/api/admin/users/${user.id}/actions`)
        .send(body);
      expect(response.status).toBe(400);
      expect(response.headers["cache-control"]).toBe("private, no-store");
      expect(Object.keys(response.body).sort()).toEqual(
        expect.arrayContaining(["code", "message"]),
      );
    }
    const missing = await api(admin.token)
      .post(`/api/admin/users/not-an-id/actions`)
      .send({ action: "SUSPEND", reasonCode: "SECURITY", expectedRevision: 0 });
    expect(missing.status).toBe(400);
    const unknown = await api(admin.token).get("/api/admin/nope").expect(404);
    expect(unknown.headers["cache-control"]).toBe("private, no-store");
  });
});
