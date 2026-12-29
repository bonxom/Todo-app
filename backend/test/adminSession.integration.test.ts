import jwt from "jsonwebtoken";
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

const TERMINAL_REVOKED = "AUTH_SESSION_REVOKED";
const users = () => mongoose.connection.collection("users");

const claims = (token: string) =>
  jwt.decode(token, { json: true }) as Record<string, unknown> | null;

const signAccess = (
  id: string,
  payload: Record<string, unknown> = {},
  expiresIn: jwt.SignOptions["expiresIn"] = "5m",
) =>
  jwt.sign({ id, ...payload }, process.env.JWT_SECRET!, {
    expiresIn,
  });

const signRefresh = (
  id: string,
  payload: Record<string, unknown> = {},
  expiresIn: jwt.SignOptions["expiresIn"] = "7d",
) =>
  jwt.sign({ id, ...payload }, process.env.JWT_REFRESH_SECRET!, {
    expiresIn,
    jwtid: `legacy-${Date.now()}-${Math.random()}`,
  });

const mcpGet = (token: string) =>
  request(app)
    .get("/mcp/tasks")
    .set("Host", "127.0.0.1:3011")
    .set("Authorization", `Bearer ${token}`);

describe.skipIf(!hasChatTestMongo())("versioned account sessions", () => {
  beforeAll(setupAdminDb);
  afterAll(teardownAdminDb);
  beforeEach(async () => {
    delete process.env.LEGACY_SESSION_CUTOFF;
    await seedAccounts();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.LEGACY_SESSION_CUTOFF;
  });

  it("issues sessionVersion on access and refresh tokens while keeping the token alias", async () => {
    const accounts = await seedAccounts();
    const login = await request(app)
      .post("/api/auth/login")
      .send({
        email: accounts.user.email,
        password: accounts.user.password,
      })
      .expect(200);

    expect(login.body.token).toBe(login.body.accessToken);
    expect(claims(login.body.accessToken)).toMatchObject({
      id: accounts.user.id,
      sessionVersion: 0,
    });
    expect(claims(login.body.refreshToken)).toMatchObject({
      id: accounts.user.id,
      sessionVersion: 0,
      jti: expect.any(String),
    });

    const refreshed = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: login.body.refreshToken })
      .expect(200);
    expect(refreshed.body.token).toBe(refreshed.body.accessToken);
    expect(claims(refreshed.body.accessToken)).toMatchObject({
      id: accounts.user.id,
      sessionVersion: 0,
    });
    expect(claims(refreshed.body.refreshToken)).toMatchObject({
      id: accounts.user.id,
      sessionVersion: 0,
      jti: expect.any(String),
    });
    expect(claims(refreshed.body.refreshToken)?.jti).not.toBe(
      claims(login.body.refreshToken)?.jti,
    );

    await api(refreshed.body.accessToken).get("/api/auth/me").expect(200);
    const replay = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: login.body.refreshToken })
      .expect(401);
    expect(replay.body.code).toBe(TERMINAL_REVOKED);
  });

  it("validates protected REST and MCP requests for malformed, missing and forged sessions", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;

    await request(app).get("/api/auth/me").expect(401);
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Bearer malformed.jwt.token")
      .expect(401);
    await request(app)
      .get("/api/auth/me")
      .set("Authorization", "Basic abc")
      .expect(401);

    const wrongSecret = jwt.sign(
      { id: user.id, sessionVersion: 0 },
      "a-different-secret",
      { expiresIn: "5m" },
    );
    await api(wrongSecret).get("/api/auth/me").expect(401);

    const missingId = new mongoose.Types.ObjectId().toString();
    const deleted = await api(signAccess(missingId, { sessionVersion: 0 }))
      .get("/api/auth/me")
      .expect(401);
    expect(deleted.body.code).toBe(TERMINAL_REVOKED);

    for (const version of ["0", null, -1, 1.5, true, {}]) {
      const malformed = signAccess(user.id, { sessionVersion: version });
      const response = await api(malformed).get("/api/auth/me");
      expect(response.status, JSON.stringify(version)).toBe(401);
    }

    const malformedRefresh = jwt.sign(
      { id: user.id, sessionVersion: "0" },
      process.env.JWT_REFRESH_SECRET!,
      { expiresIn: "5m", jwtid: "malformed-version" },
    );
    const malformedRefreshResponse = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: malformedRefresh });
    expect(malformedRefreshResponse.status).toBe(401);

    const valid = await api(user.token).get("/api/auth/me").expect(200);
    expect(valid.body).toMatchObject({
      email: user.email,
      name: expect.any(String),
      role: "USER",
    });
    expect(valid.body).not.toHaveProperty("password");

    const mcpValid = await mcpGet(user.token);
    expect(mcpValid.status).toBe(200);
    expect(mcpValid.body).toHaveProperty("data");

    const mcpMalformed = await mcpGet(wrongSecret);
    expect(mcpMalformed.status).toBe(401);
    expect(mcpMalformed.body.error?.code).not.toBeUndefined();
  });

  it("keeps expired access tokens refreshable and distinct from revoked sessions", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    const expiredAccess = signAccess(user.id, { sessionVersion: 0 }, -1);
    const expiredResponse = await api(expiredAccess)
      .get("/api/auth/me")
      .expect(401);
    expect(expiredResponse.body.code).toBe("AUTH_0003");
    expect(expiredResponse.body.code).not.toBe(TERMINAL_REVOKED);

    const refreshed = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(200);
    await api(refreshed.body.accessToken).get("/api/auth/me").expect(200);
  });

  it("denies unversioned legacy tokens unless an explicit UTC cutoff window is active", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    const unversionedAccess = signAccess(user.id);
    const unversionedRefresh = signRefresh(user.id);

    const unset = await api(unversionedAccess).get("/api/auth/me").expect(401);
    expect(unset.body.code).toBe(TERMINAL_REVOKED);
    const unsetRefresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: unversionedRefresh })
      .expect(401);
    expect(unsetRefresh.body.code).toBe(TERMINAL_REVOKED);

    for (const invalid of ["not-a-date", "2026-12-28", "2026-12-28T10:00:00"]) {
      process.env.LEGACY_SESSION_CUTOFF = invalid;
      const denied = await api(unversionedAccess)
        .get("/api/auth/me")
        .expect(401);
      expect(denied.body.code).toBe(TERMINAL_REVOKED);
    }

    const cutoffMs = Date.now() + 60_000;
    const cutoff = new Date(cutoffMs).toISOString();
    process.env.LEGACY_SESSION_CUTOFF = cutoff;

    await api(unversionedAccess).get("/api/auth/me").expect(200);
    const legacyRefresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: unversionedRefresh })
      .expect(200);
    const cutoffSeconds = Math.floor(cutoffMs / 1000);
    expect(claims(legacyRefresh.body.accessToken)?.exp).toBeLessThanOrEqual(
      cutoffSeconds,
    );
    expect(claims(legacyRefresh.body.refreshToken)?.exp).toBeLessThanOrEqual(
      cutoffSeconds,
    );
    expect(claims(legacyRefresh.body.accessToken)).toMatchObject({
      id: user.id,
      sessionVersion: 0,
    });

    for (const version of ["0", null, -1, 1.5]) {
      const malformed = signAccess(user.id, { sessionVersion: version });
      const response = await api(malformed).get("/api/auth/me");
      expect(response.status, JSON.stringify(version)).toBe(401);
    }

    await users().updateOne(
      { _id: new mongoose.Types.ObjectId(user.id) },
      { $inc: { sessionVersion: 1 } },
    );
    const staleAccess = await api(unversionedAccess)
      .get("/api/auth/me")
      .expect(401);
    expect(staleAccess.body.code).toBe(TERMINAL_REVOKED);
    const staleRefresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: unversionedRefresh })
      .expect(401);
    expect(staleRefresh.body.code).toBe(TERMINAL_REVOKED);

    process.env.LEGACY_SESSION_CUTOFF = new Date(
      Date.now() - 60_000,
    ).toISOString();
    const afterCutoff = await api(unversionedAccess)
      .get("/api/auth/me")
      .expect(401);
    expect(afterCutoff.body.code).toBe(TERMINAL_REVOKED);
  });

  it("rejects suspended login generically and revoked tokens terminally", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    const userId = new mongoose.Types.ObjectId(user.id);
    await users().updateOne({ _id: userId }, { $set: { status: "SUSPENDED" } });

    const wrongPassword = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: "DefinitelyWrong!123" })
      .expect(401);
    const suspendedLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: user.password })
      .expect(401);
    expect(suspendedLogin.body).toEqual(wrongPassword.body);

    const suspendedMe = await api(user.token).get("/api/auth/me").expect(401);
    expect(suspendedMe.body.code).toBe(TERMINAL_REVOKED);
    const suspendedMcp = await mcpGet(user.token);
    expect(suspendedMcp.status).toBe(401);
    expect(suspendedMcp.body.error?.code).toBe(TERMINAL_REVOKED);
    const suspendedRefresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(401);
    expect(suspendedRefresh.body.code).toBe(TERMINAL_REVOKED);

    await users().updateOne(
      { _id: userId },
      { $set: { status: "ACTIVE" }, $inc: { sessionVersion: 1 } },
    );
    const restoredOldAccess = await api(user.token)
      .get("/api/auth/me")
      .expect(401);
    expect(restoredOldAccess.body.code).toBe(TERMINAL_REVOKED);
    const restoredOldRefresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(401);
    expect(restoredOldRefresh.body.code).toBe(TERMINAL_REVOKED);

    const freshLogin = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: user.password })
      .expect(200);
    expect(claims(freshLogin.body.accessToken)).toMatchObject({
      id: user.id,
      sessionVersion: 1,
    });
    await api(freshLogin.body.accessToken).get("/api/auth/me").expect(200);
  });

  it("rejects tokens for deleted accounts with terminal revocation", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    await users().deleteOne({ _id: new mongoose.Types.ObjectId(user.id) });

    const access = await api(user.token).get("/api/auth/me").expect(401);
    expect(access.body.code).toBe(TERMINAL_REVOKED);
    const refresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(401);
    expect(refresh.body.code).toBe(TERMINAL_REVOKED);
    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: user.password })
      .expect(401);
    expect(login.body.code).toBe("AUTH_0010");
  });

  it("consumes a rotated refresh token exactly once under concurrent attempts", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    const refresh = () =>
      request(app)
        .post("/api/auth/refresh")
        .send({ refreshToken: user.refreshToken });

    const responses = await Promise.all([refresh(), refresh()]);
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 401,
    ]);
    const rejected = responses.find((response) => response.status === 401)!;
    expect(rejected.body.code).toBe(TERMINAL_REVOKED);
    const accepted = responses.find((response) => response.status === 200)!;
    expect(accepted.body.accessToken).toEqual(expect.any(String));
    expect(accepted.body.refreshToken).toEqual(expect.any(String));

    const replay = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(401);
    expect(replay.body.code).toBe(TERMINAL_REVOKED);

    const next = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: accepted.body.refreshToken });
    expect([200, 401]).toContain(next.status);
  });

  it("blacklists logged-out refresh tokens idempotently and returns terminal revocation", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: user.refreshToken })
      .expect(200);
    await request(app)
      .post("/api/auth/logout")
      .send({ refreshToken: user.refreshToken })
      .expect(200);

    const refresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(401);
    expect(refresh.body.code).toBe(TERMINAL_REVOKED);
  });

  it("invalidates access and refresh tokens immediately when the stored version changes", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    const userId = new mongoose.Types.ObjectId(user.id);

    await users().updateOne({ _id: userId }, { $inc: { sessionVersion: 1 } });
    const oldAccess = await api(user.token).get("/api/auth/me").expect(401);
    expect(oldAccess.body.code).toBe(TERMINAL_REVOKED);
    const oldMcp = await mcpGet(user.token);
    expect(oldMcp.status).toBe(401);
    expect(oldMcp.body.error?.code).toBe(TERMINAL_REVOKED);
    const oldRefresh = await request(app)
      .post("/api/auth/refresh")
      .send({ refreshToken: user.refreshToken })
      .expect(401);
    expect(oldRefresh.body.code).toBe(TERMINAL_REVOKED);

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: user.password })
      .expect(200);
    expect(claims(login.body.accessToken)?.sessionVersion).toBe(1);
    await api(login.body.accessToken).get("/api/auth/me").expect(200);
    await mcpGet(login.body.accessToken).expect(200);
  });

  it("never makes a token minted from a stale lookup current after a concurrent version change", async () => {
    const accounts = await seedAccounts();
    const user = accounts.user;
    const usersModule = (await import("../src/modules/users/index.js")) as {
      userQueries?: {
        findByEmailWithPassword?: (email: string) => Promise<unknown>;
      };
    };
    const original = usersModule.userQueries?.findByEmailWithPassword;
    expect(original).toBeTypeOf("function");
    if (!original || !usersModule.userQueries) return;

    vi.spyOn(
      usersModule.userQueries,
      "findByEmailWithPassword",
    ).mockImplementation(async (email: string) => {
      const found = await original.call(usersModule.userQueries, email);
      if (found) {
        await users().updateOne(
          { _id: new mongoose.Types.ObjectId(user.id) },
          { $inc: { sessionVersion: 1 } },
        );
      }
      return found;
    });

    const login = await request(app)
      .post("/api/auth/login")
      .send({ email: user.email, password: user.password });
    if (login.status === 200) {
      expect(claims(login.body.accessToken)?.sessionVersion).toBe(0);
      const me = await api(login.body.accessToken).get("/api/auth/me");
      expect(me.status).toBe(401);
      expect(me.body.code).toBe(TERMINAL_REVOKED);
    } else {
      expect(login.status).toBe(401);
    }
  });
});
