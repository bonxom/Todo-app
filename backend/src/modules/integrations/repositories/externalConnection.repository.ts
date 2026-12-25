import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import ExternalConnection, {
  type ExternalAccountType,
  type ExternalConnectionDoc,
  type ExternalConnectionStatus,
  type ExternalServiceKey,
  type ExternalServiceState,
  type ExternalServiceStatus,
  type IntegrationProvider,
} from "../models/externalConnection.model.js";

export interface UpsertBuiltinOAuthInput {
  userId: mongoose.Types.ObjectId | string;
  provider: "google" | "microsoft";
  externalAccountId: string;
  accountEmail: string | null;
  accountDisplayName: string | null;
  accountType: ExternalAccountType;
  tenantId: string | null;
  status: ExternalConnectionStatus;
  services: Partial<Record<ExternalServiceKey, ExternalServiceState>>;
  grantedScopes: string[];
  encryptedAccessToken: string;
  encryptedRefreshToken: string | null;
  tokenExpiresAt: Date | null;
  keyVersion?: number;
}

export type ExternalServicePatch = Partial<
  Record<
    ExternalServiceKey,
    {
      enabled?: boolean;
      status?: ExternalServiceStatus;
      reasonCode?: string | null;
    }
  >
>;

export interface ExternalTokenPatch {
  encryptedAccessToken?: string;
  encryptedRefreshToken?: string | null;
  tokenExpiresAt?: Date | null;
  grantedScopes?: string[];
  keyVersion?: number;
  status?: ExternalConnectionStatus;
  lastErrorCode?: string | null;
}

function toObjectId(
  value: mongoose.Types.ObjectId | string,
): mongoose.Types.ObjectId | null {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (!mongoose.Types.ObjectId.isValid(value)) return null;
  return new mongoose.Types.ObjectId(value);
}

function buildServiceSetPatch(
  patch: ExternalServicePatch,
): Record<string, unknown> | null {
  const set: Record<string, unknown> = {};
  for (const service of Object.keys(patch) as ExternalServiceKey[]) {
    const entry = patch[service];
    if (!entry) continue;
    if (entry.enabled !== undefined) {
      set[`services.${service}.enabled`] = entry.enabled;
    }
    if (entry.status !== undefined) {
      set[`services.${service}.status`] = entry.status;
    }
    if (entry.reasonCode !== undefined) {
      set[`services.${service}.reasonCode`] = entry.reasonCode;
    }
  }
  return Object.keys(set).length > 0 ? set : null;
}

export const externalConnectionRepository = {
  async initIndexes(): Promise<void> {
    await ExternalConnection.init();
  },

  async findByUser(
    userId: mongoose.Types.ObjectId | string,
  ): Promise<ExternalConnectionDoc[]> {
    const owner = toObjectId(userId);
    if (!owner) return [];
    return ExternalConnection.find({ userId: owner })
      .sort({ updatedAt: -1 })
      .lean<ExternalConnectionDoc[]>();
  },

  async findByIdForUser(
    connectionId: mongoose.Types.ObjectId | string,
    userId: mongoose.Types.ObjectId | string,
  ): Promise<ExternalConnectionDoc | null> {
    const id = toObjectId(connectionId);
    const owner = toObjectId(userId);
    if (!id || !owner) return null;
    return ExternalConnection.findOne({
      _id: id,
      userId: owner,
    }).lean<ExternalConnectionDoc>();
  },

  async findByUserAndProvider(
    userId: mongoose.Types.ObjectId | string,
    provider: IntegrationProvider,
  ): Promise<ExternalConnectionDoc | null> {
    const owner = toObjectId(userId);
    if (!owner) return null;
    return ExternalConnection.findOne({
      userId: owner,
      provider,
    }).lean<ExternalConnectionDoc>();
  },

  async upsertBuiltinOAuth(
    input: UpsertBuiltinOAuthInput,
    session?: ClientSession,
  ): Promise<ExternalConnectionDoc> {
    const owner = toObjectId(input.userId);
    if (!owner) {
      throw new Error("Invalid userId for integration connection.");
    }
    const update: Record<string, unknown> = {
      $set: {
        userId: owner,
        provider: input.provider,
        transport: "builtin_oauth",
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
      },
      $inc: { refreshNonce: 1 },
    };
    const query = ExternalConnection.findOneAndUpdate(
      { userId: owner, provider: input.provider, transport: "builtin_oauth" },
      update,
      { upsert: true, new: true, runValidators: true },
    );
    if (session) query.session(session);
    const doc = await query.lean<ExternalConnectionDoc>();
    if (!doc) {
      throw new Error("Failed to persist integration connection.");
    }
    return doc;
  },

  async updateServices(
    connectionId: mongoose.Types.ObjectId | string,
    userId: mongoose.Types.ObjectId | string,
    patch: ExternalServicePatch,
    session?: ClientSession,
  ): Promise<ExternalConnectionDoc | null> {
    const id = toObjectId(connectionId);
    const owner = toObjectId(userId);
    if (!id || !owner) return null;
    const set = buildServiceSetPatch(patch);
    if (!set) {
      return externalConnectionRepository.findByIdForUser(id, owner);
    }
    const query = ExternalConnection.findOneAndUpdate(
      { _id: id, userId: owner },
      { $set: set },
      { new: true, runValidators: true },
    );
    if (session) query.session(session);
    return query.lean<ExternalConnectionDoc>();
  },

  async updateTokensOptimistic(
    connectionId: mongoose.Types.ObjectId | string,
    userId: mongoose.Types.ObjectId | string,
    expectedNonce: number,
    patch: ExternalTokenPatch,
    session?: ClientSession,
  ): Promise<ExternalConnectionDoc | null> {
    const id = toObjectId(connectionId);
    const owner = toObjectId(userId);
    if (!id || !owner) return null;
    const set: Record<string, unknown> = {};
    if (patch.encryptedAccessToken !== undefined) {
      set.encryptedAccessToken = patch.encryptedAccessToken;
    }
    if (patch.encryptedRefreshToken !== undefined) {
      set.encryptedRefreshToken = patch.encryptedRefreshToken;
    }
    if (patch.tokenExpiresAt !== undefined) {
      set.tokenExpiresAt = patch.tokenExpiresAt;
    }
    if (patch.grantedScopes !== undefined) {
      set.grantedScopes = patch.grantedScopes;
    }
    if (patch.keyVersion !== undefined) {
      set.keyVersion = patch.keyVersion;
    }
    if (patch.status !== undefined) {
      set.status = patch.status;
    }
    if (patch.lastErrorCode !== undefined) {
      set.lastErrorCode = patch.lastErrorCode;
    }
    const update =
      Object.keys(set).length > 0
        ? { $set: set, $inc: { refreshNonce: 1 } }
        : { $inc: { refreshNonce: 1 } };
    const query = ExternalConnection.findOneAndUpdate(
      { _id: id, userId: owner, refreshNonce: expectedNonce },
      update,
      { new: true, runValidators: true },
    );
    if (session) query.session(session);
    return query.lean<ExternalConnectionDoc>();
  },

  async markStatus(
    connectionId: mongoose.Types.ObjectId | string,
    userId: mongoose.Types.ObjectId | string,
    status: ExternalConnectionStatus,
    errorCode: string | null = null,
    session?: ClientSession,
  ): Promise<ExternalConnectionDoc | null> {
    const id = toObjectId(connectionId);
    const owner = toObjectId(userId);
    if (!id || !owner) return null;
    const query = ExternalConnection.findOneAndUpdate(
      { _id: id, userId: owner },
      { $set: { status, lastErrorCode: errorCode } },
      { new: true, runValidators: true },
    );
    if (session) query.session(session);
    return query.lean<ExternalConnectionDoc>();
  },

  async touchLastUsed(
    connectionId: mongoose.Types.ObjectId | string,
    userId: mongoose.Types.ObjectId | string,
  ): Promise<void> {
    const id = toObjectId(connectionId);
    const owner = toObjectId(userId);
    if (!id || !owner) return;
    await ExternalConnection.updateOne(
      { _id: id, userId: owner },
      { $set: { lastUsedAt: new Date() } },
    );
  },

  async deleteByIdForUser(
    connectionId: mongoose.Types.ObjectId | string,
    userId: mongoose.Types.ObjectId | string,
    session?: ClientSession,
  ): Promise<ExternalConnectionDoc | null> {
    const id = toObjectId(connectionId);
    const owner = toObjectId(userId);
    if (!id || !owner) return null;
    const query = ExternalConnection.findOneAndDelete({
      _id: id,
      userId: owner,
    });
    if (session) query.session(session);
    return query.lean<ExternalConnectionDoc>();
  },

  async deleteAllForUser(
    userId: mongoose.Types.ObjectId | string,
    session?: ClientSession,
  ): Promise<void> {
    const owner = toObjectId(userId);
    if (!owner) return;
    await ExternalConnection.deleteMany(
      { userId: owner },
      session ? { session } : undefined,
    );
  },
};
