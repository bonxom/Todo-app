import { Types } from "mongoose";
import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listConnections: vi.fn(),
  startConnect: vi.fn(),
  handleCallback: vi.fn(),
  updateServices: vi.fn(),
  testConnection: vi.fn(),
  disconnect: vi.fn(),
}));

vi.mock("../oauth/oauthService.js", () => ({ oauthService: mocks }));

vi.mock("../../../shared/config/db.js", () => ({
  connectDB: vi.fn().mockResolvedValue({}),
}));

import app from "../../../app.js";
import User from "../../users/user.model.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { INTEGRATION_ERROR } from "../integrations.errors.js";

const JWT_SECRET = "integrations-http-test-secret";
const userId = new Types.ObjectId();
const foreignConnectionId = new Types.ObjectId().toHexString();
const authHeader = (): string =>
  `Bearer ${jwt.sign({ id: userId.toHexString(), sessionVersion: 0 }, JWT_SECRET, { expiresIn: "5m" })}`;

beforeAll(() => {
  process.env.MONGO_URI = "mongodb://test.invalid/todo";
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.JWT_REFRESH_SECRET = "integrations-http-refresh-secret";
  process.env.JWT_ACCESS_EXPIRES_IN = "15m";
  process.env.JWT_REFRESH_EXPIRES_IN = "7d";
  process.env.SALT_ROUNDS = "10";
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(User, "findById").mockReturnValue({
    select: vi.fn().mockResolvedValue({
      _id: userId,
      role: "USER",
      status: "ACTIVE",
      sessionVersion: 0,
    }),
  } as never);
});

describe("/api/integrations HTTP routes", () => {
  it("requires authentication for GET /api/integrations", async () => {
    const response = await request(app).get("/api/integrations");
    expect(response.status).toBe(401);
  });

  it("returns provider flags with Cache-Control: no-store for authenticated list", async () => {
    mocks.listConnections.mockResolvedValue({
      providers: {
        google: { configured: false },
        microsoft: { configured: false },
      },
      connections: [],
    });

    const response = await request(app)
      .get("/api/integrations")
      .set("Authorization", authHeader());

    expect(response.status).toBe(200);
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.body).toEqual({
      providers: {
        google: { configured: false },
        microsoft: { configured: false },
      },
      connections: [],
    });
    expect(mocks.listConnections).toHaveBeenCalledWith(userId.toHexString());
  });

  it("rejects an open-redirect returnPath with INT_0003", async () => {
    mocks.startConnect.mockRejectedValue(
      new AppError(INTEGRATION_ERROR.INVALID_RETURN_PATH),
    );

    const response = await request(app)
      .post("/api/integrations/google/connect")
      .set("Authorization", authHeader())
      .send({ returnPath: "https://evil.com" });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe("INT_0003");
    expect(mocks.startConnect).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: userId.toHexString(),
        provider: "google",
        returnPath: "https://evil.com",
      }),
    );
  });

  it("returns 404 INT_0004 when targeting a foreign connection for PATCH and DELETE", async () => {
    const notFound = new AppError(INTEGRATION_ERROR.CONNECTION_NOT_FOUND);
    mocks.updateServices.mockRejectedValue(notFound);
    mocks.disconnect.mockRejectedValue(notFound);

    const patchResponse = await request(app)
      .patch(`/api/integrations/${foreignConnectionId}/services`)
      .set("Authorization", authHeader())
      .send({ services: { gmail: { enabled: true } } });
    expect(patchResponse.status).toBe(404);
    expect(patchResponse.body.code).toBe("INT_0004");

    const deleteResponse = await request(app)
      .delete(`/api/integrations/${foreignConnectionId}`)
      .set("Authorization", authHeader());
    expect(deleteResponse.status).toBe(404);
    expect(deleteResponse.body.code).toBe("INT_0004");
  });

  it("redirects the public callback with an integration error status", async () => {
    const redirectUrl =
      "http://localhost:5000/v2/settings?section=integrations&integrationStatus=error&provider=google&reason=invalid_state";
    mocks.handleCallback.mockResolvedValue({ redirectUrl });

    const response = await request(app).get(
      "/api/integrations/google/callback?state=invalid",
    );

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(redirectUrl);
    expect(response.headers.location).toContain("integrationStatus=error");
    expect(response.headers.location).toContain("provider=google");
    expect(response.headers.location).toContain("reason=invalid_state");
  });
});
