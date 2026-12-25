import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { describe, expect, it, vi } from "vitest";
import { decryptSecret } from "../crypto/tokenVault.js";
import type {
  ExternalConnectionDoc,
  ExternalServiceKey,
  ExternalServiceState,
} from "../models/externalConnection.model.js";
import type {
  OAuthAttemptDoc,
  OAuthAttemptProvider,
} from "../models/oauthAttempt.model.js";
import {
  createOAuthService,
  type OAuthExternalConnectionRepository,
} from "../oauth/oauthService.js";
import { readIntegrationsConfig } from "../integrations.config.js";

const FRONTEND_URL = "http://localhost:5000";

const makeConfig = () =>
  readIntegrationsConfig({
    INTEGRATIONS_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
    INTEGRATIONS_PUBLIC_API_URL: "http://localhost:3001",
    INTEGRATIONS_FRONTEND_URL: FRONTEND_URL,
    GOOGLE_OAUTH_CLIENT_ID: "google-client",
    GOOGLE_OAUTH_CLIENT_SECRET: "google-secret",
    MICROSOFT_OAUTH_CLIENT_ID: "ms-client",
    MICROSOFT_OAUTH_CLIENT_SECRET: "ms-secret",
  });

const sha256Hex = (value: string) =>
  createHash("sha256").update(value).digest("hex");

const makeJwt = (payload: Record<string, unknown>): string =>
  [
    Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(JSON.stringify(payload)).toString("base64url"),
    "signature",
  ].join(".");

function createFakeAttemptRepo() {
  const attempts = new Map<string, OAuthAttemptDoc>();
  return {
    attempts,
    async create(input: {
      stateHash: string;
      userId: mongoose.Types.ObjectId | string;
      provider: OAuthAttemptProvider;
      requestedServices: string[];
      encryptedCodeVerifier: string;
      returnPath: string;
      expiresAt: Date;
    }): Promise<OAuthAttemptDoc> {
      const now = new Date();
      const doc = {
        _id: new mongoose.Types.ObjectId(),
        stateHash: input.stateHash,
        userId: input.userId as unknown as mongoose.Types.ObjectId,
        provider: input.provider,
        requestedServices: input.requestedServices,
        encryptedCodeVerifier: input.encryptedCodeVerifier,
        returnPath: input.returnPath,
        expiresAt: input.expiresAt,
        createdAt: now,
        updatedAt: now,
      } as OAuthAttemptDoc;
      attempts.set(input.stateHash, doc);
      return doc;
    },
    async consumeAtomic(
      stateHash: string,
      provider: OAuthAttemptProvider,
      now: Date,
    ): Promise<OAuthAttemptDoc | null> {
      const doc = attempts.get(stateHash);
      if (!doc) return null;
      if (doc.provider !== provider) return null;
      if (doc.expiresAt.getTime() <= now.getTime()) return null;
      attempts.delete(stateHash);
      return doc;
    },
  };
}

interface ConnectionSeed {
  userId: string;
  provider: "google" | "microsoft";
  services?: Partial<Record<ExternalServiceKey, ExternalServiceState>>;
  encryptedRefreshToken?: string | null;
}

function createFakeConnectionRepo() {
  const docs = new Map<string, ExternalConnectionDoc>();

  const repo: OAuthExternalConnectionRepository = {
    async findByUser(userId) {
      return [...docs.values()].filter((doc) => String(doc.userId) === userId);
    },
    async findByIdForUser(connectionId, userId) {
      const doc = docs.get(connectionId);
      if (!doc || String(doc.userId) !== userId) return null;
      return doc;
    },
    async findByUserAndProvider(userId, provider) {
      return (
        [...docs.values()].find(
          (doc) => String(doc.userId) === userId && doc.provider === provider,
        ) ?? null
      );
    },
    async upsertBuiltinOAuth(input) {
      const userId = String(input.userId);
      const existing = [...docs.values()].find(
        (doc) =>
          String(doc.userId) === userId && doc.provider === input.provider,
      );
      const now = new Date();
      if (existing) {
        Object.assign(existing, {
          externalAccountId: input.externalAccountId,
          accountEmail: input.accountEmail,
          accountDisplayName: input.accountDisplayName,
          accountType: input.accountType,
          tenantId: input.tenantId,
          status: input.status,
          services: input.services,
          grantedScopes: input.grantedScopes,
          encryptedAccessToken: input.encryptedAccessToken,
          encryptedRefreshToken: input.encryptedRefreshToken,
          tokenExpiresAt: input.tokenExpiresAt,
          keyVersion: input.keyVersion ?? 1,
          lastErrorCode: null,
          refreshNonce: existing.refreshNonce + 1,
          updatedAt: now,
        });
        return existing;
      }
      const created = {
        _id: new mongoose.Types.ObjectId(),
        userId: input.userId as unknown as mongoose.Types.ObjectId,
        provider: input.provider,
        transport: "builtin_oauth" as const,
        externalAccountId: input.externalAccountId,
        accountEmail: input.accountEmail,
        accountDisplayName: input.accountDisplayName,
        accountType: input.accountType,
        tenantId: input.tenantId,
        status: input.status,
        services: input.services,
        grantedScopes: input.grantedScopes,
        encryptedAccessToken: input.encryptedAccessToken,
        encryptedRefreshToken: input.encryptedRefreshToken,
        tokenExpiresAt: input.tokenExpiresAt,
        keyVersion: input.keyVersion ?? 1,
        refreshNonce: 1,
        lastUsedAt: null,
        lastTestedAt: null,
        lastErrorCode: null,
        createdAt: now,
        updatedAt: now,
      } as ExternalConnectionDoc;
      docs.set(String(created._id), created);
      return created;
    },
    async updateServices(connectionId, userId, patch) {
      const doc = docs.get(connectionId);
      if (!doc || String(doc.userId) !== userId) return null;
      for (const key of Object.keys(patch) as ExternalServiceKey[]) {
        const entry = patch[key];
        if (!entry) continue;
        const current = doc.services[key];
        if (!current) continue;
        doc.services = {
          ...doc.services,
          [key]: {
            enabled: entry.enabled ?? current.enabled,
            status: entry.status ?? current.status,
            reasonCode:
              entry.reasonCode !== undefined
                ? entry.reasonCode
                : current.reasonCode,
          },
        };
      }
      doc.updatedAt = new Date();
      return doc;
    },
    async markStatus(connectionId, userId, status, errorCode = null) {
      const doc = docs.get(connectionId);
      if (!doc || String(doc.userId) !== userId) return null;
      doc.status = status;
      doc.lastErrorCode = errorCode;
      doc.updatedAt = new Date();
      return doc;
    },
    async updateTokensOptimistic(connectionId, userId, expectedNonce, patch) {
      const doc = docs.get(connectionId);
      if (
        !doc ||
        String(doc.userId) !== userId ||
        doc.refreshNonce !== expectedNonce
      ) {
        return null;
      }
      if (patch.encryptedAccessToken !== undefined) {
        doc.encryptedAccessToken = patch.encryptedAccessToken;
      }
      if (patch.encryptedRefreshToken !== undefined) {
        doc.encryptedRefreshToken = patch.encryptedRefreshToken;
      }
      if (patch.tokenExpiresAt !== undefined) {
        doc.tokenExpiresAt = patch.tokenExpiresAt;
      }
      if (patch.grantedScopes !== undefined) {
        doc.grantedScopes = patch.grantedScopes;
      }
      if (patch.status !== undefined) doc.status = patch.status;
      if (patch.lastErrorCode !== undefined) {
        doc.lastErrorCode = patch.lastErrorCode;
      }
      doc.refreshNonce += 1;
      doc.updatedAt = new Date();
      return doc;
    },
    async deleteByIdForUser(connectionId, userId) {
      const doc = docs.get(connectionId);
      if (!doc || String(doc.userId) !== userId) return null;
      docs.delete(connectionId);
      return doc;
    },
  };

  const seed = (input: ConnectionSeed): ExternalConnectionDoc => {
    const now = new Date();
    const doc = {
      _id: new mongoose.Types.ObjectId(),
      userId: input.userId as unknown as mongoose.Types.ObjectId,
      provider: input.provider,
      transport: "builtin_oauth" as const,
      externalAccountId: "ext-account",
      accountEmail: "user@example.com",
      accountDisplayName: "Example User",
      accountType: "personal" as const,
      tenantId: null,
      status: "connected" as const,
      services: input.services ?? {},
      grantedScopes: [],
      encryptedAccessToken: "v1:a:b:c",
      encryptedRefreshToken: input.encryptedRefreshToken ?? null,
      tokenExpiresAt: new Date(now.getTime() + 3_600_000),
      keyVersion: 1,
      refreshNonce: 0,
      lastUsedAt: null,
      lastTestedAt: null,
      lastErrorCode: null,
      createdAt: now,
      updatedAt: now,
    } as ExternalConnectionDoc;
    docs.set(String(doc._id), doc);
    return doc;
  };

  return { repo, docs, seed };
}

function setup() {
  const config = makeConfig();
  const attempts = createFakeAttemptRepo();
  const connections = createFakeConnectionRepo();
  const fetchImpl = vi.fn();
  const service = createOAuthService({
    fetchImpl: fetchImpl as unknown as typeof globalThis.fetch,
    config: () => config,
    repos: {
      externalConnections: connections.repo,
      oauthAttempts: attempts,
    },
  });
  return { config, attempts, connections, fetchImpl, service };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const expectAppError = (promise: Promise<unknown>, code: string) =>
  expect(promise).rejects.toMatchObject({ code });

describe("oauthService.startConnect", () => {
  it.each(["https://evil.com", "//evil.com", "/settings?x=1"])(
    "rejects open redirect returnPath %s with INT_0003",
    async (returnPath) => {
      const { service, attempts } = setup();
      await expectAppError(
        service.startConnect({
          userId: "user-1",
          provider: "google",
          returnPath,
        }),
        "INT_0003",
      );
      expect(attempts.attempts.size).toBe(0);
    },
  );

  it("stores a SHA-256 stateHash and S256 PKCE challenge", async () => {
    const { service, attempts, config } = setup();
    const { authorizationUrl } = await service.startConnect({
      userId: "user-1",
      provider: "google",
    });

    const url = new URL(authorizationUrl);
    const state = url.searchParams.get("state")!;
    const codeChallenge = url.searchParams.get("code_challenge")!;
    expect(url.origin + url.pathname).toBe(
      "https://accounts.google.com/o/oauth2/v2/auth",
    );
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("scope")).toContain(
      "https://www.googleapis.com/auth/gmail.readonly",
    );

    const stored = [...attempts.attempts.values()][0];
    expect(stored.stateHash).toBe(sha256Hex(state));
    expect(stored.stateHash).not.toBe(state);
    expect(stored.returnPath).toBe("/v2/settings?section=integrations");

    const verifier = decryptSecret(
      stored.encryptedCodeVerifier,
      { userId: "user-1", provider: "google", purpose: "oauth_attempt" },
      config.encryptionKey!,
    );
    const derivedChallenge = createHash("sha256")
      .update(verifier)
      .digest("base64url");
    expect(derivedChallenge).toBe(codeChallenge);
  });
});

describe("oauthService.handleCallback", () => {
  it("redirects to cancelled when the provider returns access_denied", async () => {
    const { service, attempts } = setup();
    const { authorizationUrl } = await service.startConnect({
      userId: "user-1",
      provider: "google",
    });
    const state = new URL(authorizationUrl).searchParams.get("state")!;

    const { redirectUrl } = await service.handleCallback({
      provider: "google",
      state,
      error: "access_denied",
    });

    const url = new URL(redirectUrl);
    expect(url.origin).toBe(FRONTEND_URL);
    expect(url.pathname).toBe("/v2/settings");
    expect(url.searchParams.get("integrationStatus")).toBe("cancelled");
    expect(url.searchParams.get("provider")).toBe("google");
    expect(attempts.attempts.size).toBe(0);
  });

  it("redirects invalid_state when state is missing or unknown", async () => {
    const { service } = setup();
    const { redirectUrl } = await service.handleCallback({
      provider: "google",
      state: "unknown-state",
      code: "auth-code",
    });
    const url = new URL(redirectUrl);
    expect(url.searchParams.get("integrationStatus")).toBe("error");
    expect(url.searchParams.get("reason")).toBe("invalid_state");
    expect(url.searchParams.get("provider")).toBe("google");
  });

  it("marks Microsoft Teams unsupported for personal accounts (tid 9188040d)", async () => {
    const { service, connections, fetchImpl } = setup();
    const idToken = makeJwt({
      tid: "9188040d-6c67-4c5b-b112-36a304b66dad",
      oid: "personal-user",
    });
    fetchImpl.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/token")) {
        return jsonResponse({
          access_token: "ms-access",
          refresh_token: "ms-refresh",
          expires_in: 3600,
          scope:
            "openid profile email offline_access User.Read Mail.Read Chat.Read Team.ReadBasic.All Channel.ReadBasic.All ChannelMessage.Read.All",
          id_token: idToken,
        });
      }
      if (url.includes("graph.microsoft.com")) {
        return jsonResponse({
          id: "personal-user",
          mail: "personal@outlook.com",
          displayName: "Personal User",
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const { authorizationUrl } = await service.startConnect({
      userId: "user-1",
      provider: "microsoft",
      requestedServices: ["outlook", "teams"],
    });
    const authUrl = new URL(authorizationUrl);
    expect(authUrl.searchParams.get("scope")).toContain("Chat.Read");
    const state = authUrl.searchParams.get("state")!;

    const { redirectUrl } = await service.handleCallback({
      provider: "microsoft",
      state,
      code: "auth-code",
    });

    const redirect = new URL(redirectUrl);
    expect(redirect.searchParams.get("integrationStatus")).toBe("connected");
    expect(redirect.searchParams.get("provider")).toBe("microsoft");

    const doc = [...connections.docs.values()][0];
    expect(doc.accountType).toBe("personal");
    expect(doc.tenantId).toBe("9188040d-6c67-4c5b-b112-36a304b66dad");
    expect(doc.services.outlook).toEqual({
      enabled: true,
      status: "active",
      reasonCode: null,
    });
    expect(doc.services.teams).toEqual({
      enabled: false,
      status: "unsupported",
      reasonCode: "MICROSOFT_PERSONAL_ACCOUNT_UNSUPPORTED",
    });
  });

  it("activates both outlook and teams for Microsoft work/school accounts", async () => {
    const { service, connections, fetchImpl } = setup();
    const idToken = makeJwt({ tid: "11111111-2222-3333-4444-555555555555" });
    fetchImpl.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/token")) {
        return jsonResponse({
          access_token: "ms-access",
          refresh_token: "ms-refresh",
          expires_in: 3600,
          scope:
            "openid profile email offline_access User.Read Mail.Read Chat.Read Team.ReadBasic.All Channel.ReadBasic.All ChannelMessage.Read.All",
          id_token: idToken,
        });
      }
      if (url.includes("graph.microsoft.com")) {
        return jsonResponse({
          id: "org-user",
          userPrincipalName: "user@contoso.com",
          displayName: "Work User",
        });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });

    const { authorizationUrl } = await service.startConnect({
      userId: "user-1",
      provider: "microsoft",
      requestedServices: ["outlook", "teams"],
    });
    const state = new URL(authorizationUrl).searchParams.get("state")!;

    const { redirectUrl } = await service.handleCallback({
      provider: "microsoft",
      state,
      code: "auth-code",
    });
    expect(new URL(redirectUrl).searchParams.get("integrationStatus")).toBe(
      "connected",
    );

    const doc = [...connections.docs.values()][0];
    expect(doc.accountType).toBe("work_school");
    expect(doc.services.outlook?.status).toBe("active");
    expect(doc.services.outlook?.enabled).toBe(true);
    expect(doc.services.teams?.status).toBe("active");
    expect(doc.services.teams?.enabled).toBe(true);
  });
});

describe("oauthService.updateServices", () => {
  it("rejects enabling unsupported or missing_scope services with INT_0005", async () => {
    const { service, connections } = setup();
    const doc = connections.seed({
      userId: "user-1",
      provider: "microsoft",
      services: {
        outlook: { enabled: true, status: "active", reasonCode: null },
        teams: {
          enabled: false,
          status: "unsupported",
          reasonCode: "MICROSOFT_PERSONAL_ACCOUNT_UNSUPPORTED",
        },
        gmail: {
          enabled: false,
          status: "missing_scope",
          reasonCode: "GMAIL_SCOPE_NOT_GRANTED",
        },
      },
    });
    const connectionId = String(doc._id);

    await expectAppError(
      service.updateServices({
        userId: "user-1",
        connectionId,
        services: { teams: { enabled: true } },
      }),
      "INT_0005",
    );
    await expectAppError(
      service.updateServices({
        userId: "user-1",
        connectionId,
        services: { gmail: { enabled: true } },
      }),
      "INT_0005",
    );

    const updated = await service.updateServices({
      userId: "user-1",
      connectionId,
      services: { outlook: { enabled: false } },
    });
    expect(updated.services.outlook?.enabled).toBe(false);
  });

  it("throws CONNECTION_NOT_FOUND for another user's connection", async () => {
    const { service, connections } = setup();
    const doc = connections.seed({
      userId: "user-1",
      provider: "google",
      services: {
        gmail: { enabled: true, status: "active", reasonCode: null },
      },
    });
    await expectAppError(
      service.updateServices({
        userId: "user-2",
        connectionId: String(doc._id),
        services: { gmail: { enabled: false } },
      }),
      "INT_0004",
    );
  });
});
