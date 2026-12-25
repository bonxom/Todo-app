import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "../../../shared/errors/AppError.js";
import { encryptSecret } from "../crypto/tokenVault.js";
import type { ExternalConnectionDoc } from "../models/externalConnection.model.js";
import type { ExternalTokenPatch } from "../repositories/externalConnection.repository.js";
import { createTokenRefreshService } from "../oauth/tokenRefreshService.js";
import { readIntegrationsConfig } from "../integrations.config.js";

const makeConfig = () => {
  const env = {
    INTEGRATIONS_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    INTEGRATIONS_PUBLIC_API_URL: "http://localhost:3001",
    INTEGRATIONS_FRONTEND_URL: "http://localhost:5000",
    GOOGLE_OAUTH_CLIENT_ID: "google-client",
    GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
    MICROSOFT_OAUTH_CLIENT_ID: "ms-client",
    MICROSOFT_OAUTH_CLIENT_SECRET: "ms-secret",
  };
  return {
    key: Buffer.from(env.INTEGRATIONS_ENCRYPTION_KEY, "base64"),
    config: readIntegrationsConfig(env),
  };
};

function createFakeRepo(doc: ExternalConnectionDoc) {
  let current = doc;
  const markStatus = vi.fn(
    async (
      _connectionId: string,
      _userId: string,
      status: ExternalConnectionDoc["status"],
      errorCode: string | null = null,
    ) => {
      current = { ...current, status, lastErrorCode: errorCode };
      return current;
    },
  );
  const updateTokensOptimistic = vi.fn(
    async (
      _connectionId: string,
      _userId: string,
      expectedNonce: number,
      patch: ExternalTokenPatch,
    ) => {
      if (current.refreshNonce !== expectedNonce) return null;
      current = {
        ...current,
        encryptedAccessToken:
          patch.encryptedAccessToken ?? current.encryptedAccessToken,
        encryptedRefreshToken:
          patch.encryptedRefreshToken !== undefined
            ? patch.encryptedRefreshToken
            : current.encryptedRefreshToken,
        tokenExpiresAt:
          patch.tokenExpiresAt !== undefined
            ? patch.tokenExpiresAt
            : current.tokenExpiresAt,
        grantedScopes: patch.grantedScopes ?? current.grantedScopes,
        status: patch.status ?? current.status,
        lastErrorCode:
          patch.lastErrorCode !== undefined
            ? patch.lastErrorCode
            : current.lastErrorCode,
        refreshNonce: current.refreshNonce + 1,
      };
      return current;
    },
  );
  const findByIdForUser = vi.fn(
    async (_connectionId: string, _userId: string) => current,
  );
  return {
    repo: { findByIdForUser, markStatus, updateTokensOptimistic },
    get current() {
      return current;
    },
    markStatus,
    updateTokensOptimistic,
  };
}

function makeConnection(
  key: Buffer,
  overrides: Partial<ExternalConnectionDoc> = {},
): ExternalConnectionDoc {
  const userId = "user-1";
  const provider = "google";
  const now = new Date();
  return {
    _id: new mongoose.Types.ObjectId(),
    userId: userId as unknown as mongoose.Types.ObjectId,
    provider,
    transport: "builtin_oauth",
    externalAccountId: "sub-1",
    accountEmail: "user@example.com",
    accountDisplayName: "User",
    accountType: "personal",
    tenantId: null,
    status: "connected",
    services: { gmail: { enabled: true, status: "active", reasonCode: null } },
    grantedScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
    encryptedAccessToken: encryptSecret(
      "old-access-token",
      { userId, provider, purpose: "access_token" },
      key,
    ),
    encryptedRefreshToken: encryptSecret(
      "old-refresh-token",
      { userId, provider, purpose: "refresh_token" },
      key,
    ),
    tokenExpiresAt: new Date(now.getTime() + 30_000),
    keyVersion: 1,
    refreshNonce: 0,
    lastUsedAt: null,
    lastTestedAt: null,
    lastErrorCode: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("tokenRefreshService.getValidAccessToken", () => {
  it("deduplicates 5 concurrent refreshes into exactly one upstream POST and increments refreshNonce", async () => {
    const { key, config } = makeConfig();
    const connection = makeConnection(key);
    const fake = createFakeRepo(connection);
    const gate = Promise.withResolvers<void>();
    const fetchImpl = vi.fn(async () => {
      await gate.promise;
      return jsonResponse({
        access_token: "fresh-access-token",
        refresh_token: "rotated-refresh-token",
        expires_in: 3600,
        scope: "https://www.googleapis.com/auth/gmail.readonly",
      });
    });
    const service = createTokenRefreshService({
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      config: () => config,
      repos: { externalConnections: fake.repo },
    });

    const pending = Array.from({ length: 5 }, () =>
      service.getValidAccessToken(String(connection._id), "user-1"),
    );
    gate.resolve();
    const results = await Promise.all(pending);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://oauth2.googleapis.com/token");
    expect(init.method).toBe("POST");
    expect(String(init.body)).toContain("grant_type=refresh_token");

    for (const result of results) {
      expect(result.accessToken).toBe("fresh-access-token");
      expect(result.provider).toBe("google");
    }
    expect(fake.updateTokensOptimistic).toHaveBeenCalledTimes(1);
    expect(fake.current.refreshNonce).toBe(1);
    expect(fake.current.status).toBe("connected");
  });

  it("marks needs_reauth and throws REAUTH_REQUIRED on invalid_grant", async () => {
    const { key, config } = makeConfig();
    const connection = makeConnection(key);
    const fake = createFakeRepo(connection);
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ error: "invalid_grant" }, 400),
    );
    const service = createTokenRefreshService({
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      config: () => config,
      repos: { externalConnections: fake.repo },
    });

    let caught: unknown;
    await service
      .getValidAccessToken(String(connection._id), "user-1")
      .catch((error: unknown) => {
        caught = error;
      });

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe("INT_0008");
    expect(fake.markStatus).toHaveBeenCalledWith(
      String(connection._id),
      "user-1",
      "needs_reauth",
      "TOKEN_REVOKED_OR_EXPIRED",
    );
    expect(fake.current.status).toBe("needs_reauth");
    expect(fake.current.lastErrorCode).toBe("TOKEN_REVOKED_OR_EXPIRED");
  });

  it("returns the decrypted token without fetching when it is not expiring", async () => {
    const { key, config } = makeConfig();
    const connection = makeConnection(key, {
      tokenExpiresAt: new Date(Date.now() + 3_600_000),
    });
    const fake = createFakeRepo(connection);
    const fetchImpl = vi.fn();
    const service = createTokenRefreshService({
      fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
      config: () => config,
      repos: { externalConnections: fake.repo },
    });

    const result = await service.getValidAccessToken(
      String(connection._id),
      "user-1",
    );
    expect(result.accessToken).toBe("old-access-token");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(fake.current.refreshNonce).toBe(0);
  });
});
