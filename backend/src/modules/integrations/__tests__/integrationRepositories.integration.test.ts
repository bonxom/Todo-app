import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connectChatTestMongo,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";
import ExternalConnection from "../models/externalConnection.model.js";
import OAuthAttempt from "../models/oauthAttempt.model.js";
import { externalConnectionRepository } from "../repositories/externalConnection.repository.js";
import { oauthAttemptRepository } from "../repositories/oauthAttempt.repository.js";
import { cleanupIntegrationsForUser } from "../cleanup.js";
import { wireModules } from "../../../bootstrap.js";
import { runUserDeletedHooks } from "../../users/index.js";

const connectionInput = (userId: mongoose.Types.ObjectId) => ({
  userId,
  provider: "google" as const,
  externalAccountId: "sub-a",
  accountEmail: "a@gmail.com",
  accountDisplayName: "User A",
  accountType: "personal" as const,
  tenantId: null,
  status: "connected" as const,
  services: {
    gmail: { enabled: true, status: "active" as const, reasonCode: null },
  },
  grantedScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
  encryptedAccessToken: "v1:a:b:c",
  encryptedRefreshToken: "v1:d:e:f",
  tokenExpiresAt: new Date(Date.now() + 3600_000),
  keyVersion: 1,
});

describe.skipIf(!hasChatTestMongo())("integration repositories", () => {
  beforeAll(async () => {
    await connectChatTestMongo("orbit_integrations_test");
    await externalConnectionRepository.initIndexes();
    await oauthAttemptRepository.initIndexes();
  });

  afterAll(async () => {
    await disconnectChatTestMongo();
  });

  it("consumes OAuthAttempt atomically once and rejects replay or expired state", async () => {
    const userId = new mongoose.Types.ObjectId();
    const now = new Date();
    await oauthAttemptRepository.create({
      stateHash: "hash-1",
      userId,
      provider: "google",
      requestedServices: ["gmail"],
      encryptedCodeVerifier: "v1:iv:tag:cipher",
      returnPath: "/v2/settings?section=integrations",
      expiresAt: new Date(now.getTime() + 60_000),
    });

    const first = await oauthAttemptRepository.consumeAtomic(
      "hash-1",
      "google",
      now,
    );
    const second = await oauthAttemptRepository.consumeAtomic(
      "hash-1",
      "google",
      now,
    );
    expect(first?.userId.toString()).toBe(userId.toString());
    expect(second).toBeNull();
  });

  it("rejects expired OAuthAttempt and enforces unique stateHash", async () => {
    const userId = new mongoose.Types.ObjectId();
    const now = new Date();
    await oauthAttemptRepository.create({
      stateHash: "hash-expired",
      userId,
      provider: "microsoft",
      requestedServices: ["outlook"],
      encryptedCodeVerifier: "v1:iv:tag:cipher",
      returnPath: "/v2/settings?section=integrations",
      expiresAt: new Date(now.getTime() - 1_000),
    });
    expect(
      await oauthAttemptRepository.consumeAtomic(
        "hash-expired",
        "microsoft",
        now,
      ),
    ).toBeNull();
    expect(
      await oauthAttemptRepository.consumeAtomic(
        "hash-expired",
        "google",
        now,
      ),
    ).toBeNull();

    await oauthAttemptRepository.create({
      stateHash: "hash-unique",
      userId,
      provider: "google",
      requestedServices: ["gmail"],
      encryptedCodeVerifier: "v1:iv:tag:cipher",
      returnPath: "/v2/settings?section=integrations",
      expiresAt: new Date(now.getTime() + 60_000),
    });
    await expect(
      oauthAttemptRepository.create({
        stateHash: "hash-unique",
        userId,
        provider: "google",
        requestedServices: ["gmail"],
        encryptedCodeVerifier: "v1:iv:tag:cipher",
        returnPath: "/v2/settings?section=integrations",
        expiresAt: new Date(now.getTime() + 60_000),
      }),
    ).rejects.toThrow();
  });

  it("enforces ownership on lookup/update and deletes all records on user cleanup", async () => {
    const userA = new mongoose.Types.ObjectId();
    const userB = new mongoose.Types.ObjectId();
    const conn = await externalConnectionRepository.upsertBuiltinOAuth(
      connectionInput(userA),
    );

    expect(
      await externalConnectionRepository.findByIdForUser(
        conn._id.toString(),
        userB.toString(),
      ),
    ).toBeNull();
    await cleanupIntegrationsForUser(userA);
    expect(
      await externalConnectionRepository.findByUser(userA.toString()),
    ).toHaveLength(0);
  });

  it("enforces per-user ownership on every repository mutation", async () => {
    const userA = new mongoose.Types.ObjectId();
    const userB = new mongoose.Types.ObjectId();
    const oauth = await oauthAttemptRepository.create({
      stateHash: "hash-owned",
      userId: userA,
      provider: "google",
      requestedServices: ["gmail"],
      encryptedCodeVerifier: "v1:iv:tag:cipher",
      returnPath: "/v2/settings?section=integrations",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const conn = await externalConnectionRepository.upsertBuiltinOAuth(
      connectionInput(userA),
    );
    const id = conn._id.toString();
    const nonce = conn.refreshNonce;

    expect(
      await externalConnectionRepository.updateServices(id, userB.toString(), {
        gmail: { enabled: false },
      }),
    ).toBeNull();
    expect(
      await externalConnectionRepository.updateTokensOptimistic(
        id,
        userB.toString(),
        nonce,
        { encryptedAccessToken: "v1:stolen:b:c" },
      ),
    ).toBeNull();
    expect(
      await externalConnectionRepository.markStatus(
        id,
        userB.toString(),
        "error",
        "STOLEN",
      ),
    ).toBeNull();
    expect(
      await externalConnectionRepository.deleteByIdForUser(
        id,
        userB.toString(),
      ),
    ).toBeNull();
    await externalConnectionRepository.touchLastUsed(id, userB.toString());
    await cleanupIntegrationsForUser(userB);

    const stillOwned = await externalConnectionRepository.findByIdForUser(
      id,
      userA.toString(),
    );
    expect(stillOwned?.status).toBe("connected");
    expect(stillOwned?.lastUsedAt).toBeNull();
    expect(await OAuthAttempt.exists({ _id: oauth._id })).not.toBeNull();

    const updated = await externalConnectionRepository.updateServices(
      id,
      userA.toString(),
      { gmail: { enabled: false, reasonCode: "PAUSED" } },
    );
    expect(updated?.services.gmail).toMatchObject({
      enabled: false,
      status: "active",
      reasonCode: "PAUSED",
    });

    expect(
      await externalConnectionRepository.deleteByIdForUser(
        id,
        userA.toString(),
      ),
    ).not.toBeNull();
    expect(
      await externalConnectionRepository.findByIdForUser(
        id,
        userA.toString(),
      ),
    ).toBeNull();
  });

  it("upserts one connection per user/provider and increments refreshNonce", async () => {
    const userId = new mongoose.Types.ObjectId();
    const first = await externalConnectionRepository.upsertBuiltinOAuth(
      connectionInput(userId),
    );
    const second = await externalConnectionRepository.upsertBuiltinOAuth({
      ...connectionInput(userId),
      externalAccountId: "sub-reconnected",
      encryptedAccessToken: "v1:new:b:c",
    });
    expect(second._id.toString()).toBe(first._id.toString());
    expect(second.externalAccountId).toBe("sub-reconnected");
    expect(second.encryptedAccessToken).toBe("v1:new:b:c");
    expect(second.refreshNonce).toBe(first.refreshNonce + 1);
    expect(await ExternalConnection.countDocuments({ userId })).toBe(1);
  });

  it("persists tokens only with the expected refreshNonce", async () => {
    const userId = new mongoose.Types.ObjectId();
    const conn = await externalConnectionRepository.upsertBuiltinOAuth(
      connectionInput(userId),
    );
    const id = conn._id.toString();
    const startedNonce = conn.refreshNonce;
    const expiresAt = new Date(Date.now() + 7200_000);

    const updated = await externalConnectionRepository.updateTokensOptimistic(
      id,
      userId.toString(),
      startedNonce,
      {
        encryptedAccessToken: "v1:rotated:b:c",
        encryptedRefreshToken: "v1:rotated-refresh:b:c",
        tokenExpiresAt: expiresAt,
        grantedScopes: ["scope-a", "scope-b"],
      },
    );
    expect(updated).not.toBeNull();
    expect(updated?.refreshNonce).toBe(startedNonce + 1);
    expect(updated?.encryptedAccessToken).toBe("v1:rotated:b:c");
    expect(updated?.encryptedRefreshToken).toBe("v1:rotated-refresh:b:c");
    expect(updated?.tokenExpiresAt?.toISOString()).toBe(
      expiresAt.toISOString(),
    );
    expect(updated?.grantedScopes).toEqual(["scope-a", "scope-b"]);

    expect(
      await externalConnectionRepository.updateTokensOptimistic(
        id,
        userId.toString(),
        startedNonce,
        { encryptedAccessToken: "v1:stale:b:c" },
      ),
    ).toBeNull();
    const persisted = await externalConnectionRepository.findByIdForUser(
      id,
      userId.toString(),
    );
    expect(persisted?.refreshNonce).toBe(startedNonce + 1);
    expect(persisted?.encryptedAccessToken).toBe("v1:rotated:b:c");
  });

  it("deletes connections and oauth attempts through the user deletion hook", async () => {
    wireModules();
    const userId = new mongoose.Types.ObjectId();
    await externalConnectionRepository.upsertBuiltinOAuth(
      connectionInput(userId),
    );
    await oauthAttemptRepository.create({
      stateHash: "hash-hook",
      userId,
      provider: "google",
      requestedServices: ["gmail"],
      encryptedCodeVerifier: "v1:iv:tag:cipher",
      returnPath: "/v2/settings?section=integrations",
      expiresAt: new Date(Date.now() + 60_000),
    });

    await runUserDeletedHooks(userId);

    expect(await ExternalConnection.countDocuments({ userId })).toBe(0);
    expect(await OAuthAttempt.countDocuments({ userId })).toBe(0);
  });
});
