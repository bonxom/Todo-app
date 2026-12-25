import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import OAuthAttempt, {
  type OAuthAttemptDoc,
  type OAuthAttemptProvider,
} from "../models/oauthAttempt.model.js";

export interface CreateOAuthAttemptInput {
  stateHash: string;
  userId: mongoose.Types.ObjectId | string;
  provider: OAuthAttemptProvider;
  requestedServices: string[];
  encryptedCodeVerifier: string;
  returnPath: string;
  expiresAt: Date;
}

function toObjectId(
  value: mongoose.Types.ObjectId | string,
): mongoose.Types.ObjectId | null {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (!mongoose.Types.ObjectId.isValid(value)) return null;
  return new mongoose.Types.ObjectId(value);
}

export const oauthAttemptRepository = {
  async initIndexes(): Promise<void> {
    await OAuthAttempt.init();
  },

  async create(
    input: CreateOAuthAttemptInput,
    session?: ClientSession,
  ): Promise<OAuthAttemptDoc> {
    const owner = toObjectId(input.userId);
    if (!owner) {
      throw new Error("Invalid userId for OAuth attempt.");
    }
    const [doc] = await OAuthAttempt.create(
      [
        {
          stateHash: input.stateHash,
          userId: owner,
          provider: input.provider,
          requestedServices: input.requestedServices,
          encryptedCodeVerifier: input.encryptedCodeVerifier,
          returnPath: input.returnPath,
          expiresAt: input.expiresAt,
        },
      ],
      session ? { session } : undefined,
    );
    return doc.toObject();
  },

  async consumeAtomic(
    stateHash: string,
    provider: OAuthAttemptProvider,
    now: Date,
    session?: ClientSession,
  ): Promise<OAuthAttemptDoc | null> {
    const query = OAuthAttempt.findOneAndDelete({
      stateHash,
      provider,
      expiresAt: { $gt: now },
    });
    if (session) query.session(session);
    return query.lean<OAuthAttemptDoc>();
  },

  async deleteAllForUser(
    userId: mongoose.Types.ObjectId | string,
    session?: ClientSession,
  ): Promise<void> {
    const owner = toObjectId(userId);
    if (!owner) return;
    await OAuthAttempt.deleteMany(
      { userId: owner },
      session ? { session } : undefined,
    );
  },
};
