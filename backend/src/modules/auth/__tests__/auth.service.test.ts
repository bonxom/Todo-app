import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "../../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../auth.errors.js";
import { errorHandler } from "../../../shared/errors/errorHandler.js";
import { requestContext } from "../../../shared/errors/requestContext.js";
import { protect, authorize } from "../auth.middleware.js";
import { invalidatedTokenRepository } from "../invalidatedToken.repository.js";
import { userQueries } from "../../users/index.js";
import type { IInvalidatedTokenDocument } from "../auth.types.js";
import type { IUserDocument } from "../../users/index.js";
import { authService } from "../auth.service.js";

const ACCESS_SECRET = "test-access-secret";
const REFRESH_SECRET = "test-refresh-secret";
const USER_ID = "507f1f77bcf86cd799439011";

const activeUser = (sessionVersion = 0): IUserDocument =>
  ({
    _id: USER_ID,
    role: "USER",
    status: "ACTIVE",
    sessionVersion,
  }) as unknown as IUserDocument;

const createAuthApp = (): express.Express => {
  const app = express();
  app.use(requestContext);
  app.get("/protected", protect, (_req, res) => res.json({ ok: true }));
  app.get(
    "/admin",
    (req, _res, next) => {
      req.user = { role: "USER" } as IUserDocument;
      next();
    },
    authorize("ADMIN"),
    (_req, res) => res.json({ ok: true }),
  );
  app.use(errorHandler);
  return app;
};

describe("access-token authentication", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = ACCESS_SECRET;
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.LEGACY_SESSION_CUTOFF;
  });

  it("distinguishes a missing Authorization header", async () => {
    const response = await request(createAuthApp()).get("/protected");

    expect(response.status).toBe(401);
    expect(response.body.code).toBe(AUTH_ERROR.TOKEN_MISSING.code);
  });

  it.each(["Bearer", "Bearer ", "Basic token", "Bearer token extra"])(
    "rejects malformed Bearer header %s",
    async (authorization) => {
      const response = await request(createAuthApp())
        .get("/protected")
        .set("Authorization", authorization);

      expect(response.status).toBe(401);
      expect(response.body.code).toBe(AUTH_ERROR.TOKEN_INVALID.code);
    },
  );

  it("distinguishes an invalid access token", async () => {
    const response = await request(createAuthApp())
      .get("/protected")
      .set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
    expect(response.body.code).toBe(AUTH_ERROR.TOKEN_INVALID.code);
  });

  it("distinguishes an expired access token", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, ACCESS_SECRET, {
      expiresIn: -1,
    });
    const response = await request(createAuthApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(401);
    expect(response.body.code).toBe(AUTH_ERROR.TOKEN_EXPIRED.code);
  });

  it("revokes sessions when the token user no longer exists", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, ACCESS_SECRET, {
      expiresIn: "5m",
    });
    vi.spyOn(userQueries, "findUserByIdForAuth").mockResolvedValue(null);

    const response = await request(createAuthApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(401);
    expect(response.body.code).toBe(AUTH_ERROR.SESSION_REVOKED.code);
  });

  it("authenticates an active matching session", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, ACCESS_SECRET, {
      expiresIn: "5m",
    });
    vi.spyOn(userQueries, "findUserByIdForAuth").mockResolvedValue(
      activeUser(0),
    );

    const response = await request(createAuthApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it("does not misclassify a user lookup database failure as token invalid", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, ACCESS_SECRET, {
      expiresIn: "5m",
    });
    const databaseError = new mongoose.mongo.MongoServerError({
      message: "private database details",
      code: 123,
    });
    vi.spyOn(userQueries, "findUserByIdForAuth").mockRejectedValue(
      databaseError,
    );

    const response = await request(createAuthApp())
      .get("/protected")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(500);
    expect(response.body.code).toBe("COMMON_0008");
    expect(JSON.stringify(response.body)).not.toContain("private database");
  });

  it("returns forbidden when the authenticated role is not allowed", async () => {
    const response = await request(createAuthApp()).get("/admin");

    expect(response.status).toBe(403);
    expect(response.body.code).toBe(AUTH_ERROR.FORBIDDEN.code);
  });
});

describe("refresh-token service", () => {
  beforeEach(() => {
    process.env.JWT_SECRET = ACCESS_SECRET;
    process.env.JWT_REFRESH_SECRET = REFRESH_SECRET;
    process.env.JWT_ACCESS_EXPIRES_IN = "15m";
    process.env.JWT_REFRESH_EXPIRES_IN = "7d";
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.LEGACY_SESSION_CUTOFF;
  });

  it("rotates to a unique refresh token even within the same second", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, REFRESH_SECRET, {
      expiresIn: "7d",
    });
    vi.spyOn(invalidatedTokenRepository, "findByToken").mockResolvedValue(null);
    vi.spyOn(userQueries, "findById").mockResolvedValue(activeUser(0));
    vi.spyOn(invalidatedTokenRepository, "create").mockResolvedValue(
      {} as IInvalidatedTokenDocument,
    );
    const first = await authService.refreshToken(token);
    const second = await authService.refreshToken(first.refreshToken);
    expect(first.refreshToken).not.toBe(token);
    expect(second.refreshToken).not.toBe(first.refreshToken);
    expect(jwt.verify(second.refreshToken, REFRESH_SECRET)).toMatchObject({
      id: USER_ID,
      sessionVersion: 0,
      jti: expect.any(String),
    });
  });

  it("distinguishes a missing refresh token", async () => {
    await expect(authService.refreshToken()).rejects.toMatchObject({
      code: AUTH_ERROR.REFRESH_TOKEN_MISSING.code,
    });
  });

  it("distinguishes an invalid refresh token", async () => {
    await expect(authService.refreshToken("invalid")).rejects.toMatchObject({
      code: AUTH_ERROR.REFRESH_TOKEN_INVALID.code,
    });
  });

  it("distinguishes an expired refresh token", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, REFRESH_SECRET, {
      expiresIn: -1,
    });

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      code: AUTH_ERROR.REFRESH_TOKEN_EXPIRED.code,
    });
  });

  it("rejects a revoked refresh token as a terminated session", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, REFRESH_SECRET, {
      expiresIn: "5m",
    });
    vi.spyOn(invalidatedTokenRepository, "findByToken").mockResolvedValue(
      {} as IInvalidatedTokenDocument,
    );

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      code: AUTH_ERROR.SESSION_REVOKED.code,
    });
  });

  it("does not swallow a database error while checking revocation", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, REFRESH_SECRET, {
      expiresIn: "5m",
    });
    const databaseError = new Error("database unavailable");
    vi.spyOn(invalidatedTokenRepository, "findByToken").mockRejectedValue(
      databaseError,
    );

    await expect(authService.refreshToken(token)).rejects.toBe(databaseError);
  });

  it("rejects a refresh token whose user no longer exists", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, REFRESH_SECRET, {
      expiresIn: "5m",
    });
    vi.spyOn(invalidatedTokenRepository, "findByToken").mockResolvedValue(null);
    vi.spyOn(userQueries, "findById").mockResolvedValue(null);

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      code: AUTH_ERROR.SESSION_REVOKED.code,
    });
  });

  it("treats a duplicate refresh-token insert as a revoked rotation race", async () => {
    const token = jwt.sign({ id: USER_ID, sessionVersion: 0 }, REFRESH_SECRET, {
      expiresIn: "5m",
    });
    vi.spyOn(invalidatedTokenRepository, "findByToken").mockResolvedValue(null);
    vi.spyOn(userQueries, "findById").mockResolvedValue(activeUser(0));
    vi.spyOn(invalidatedTokenRepository, "create").mockRejectedValue({
      code: 11000,
    });

    await expect(authService.refreshToken(token)).rejects.toMatchObject({
      code: AUTH_ERROR.SESSION_REVOKED.code,
    });
  });

  it("keeps logout blacklisting idempotent for duplicate-key errors", async () => {
    vi.spyOn(invalidatedTokenRepository, "create").mockRejectedValue({
      code: 11000,
    });

    await expect(authService.logout("opaque-refresh-token")).resolves.toBe(
      undefined,
    );
  });

  it("does not swallow other blacklist database errors", async () => {
    const databaseError = new Error("database unavailable");
    vi.spyOn(invalidatedTokenRepository, "create").mockRejectedValue(
      databaseError,
    );

    await expect(authService.logout("opaque-refresh-token")).rejects.toBe(
      databaseError,
    );
  });

  it("uses AppError instances for refresh failures", async () => {
    await expect(authService.refreshToken("invalid")).rejects.toBeInstanceOf(
      AppError,
    );
  });
});
