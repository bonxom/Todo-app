import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { QuotaGuard } from "./quota.model.js";

const QUOTA_TRANSACTION_TIMEOUT_MS = 2_000;
const MAX_GUARD_ATTEMPTS = 4;

type QuotaTransactionOptions = NonNullable<
  Parameters<ClientSession["withTransaction"]>[1]
>;

const transactionOptions: QuotaTransactionOptions = {
  readPreference: "primary",
  writeConcern: { w: "majority" },
  maxCommitTimeMS: QUOTA_TRANSACTION_TIMEOUT_MS,
  timeoutMS: QUOTA_TRANSACTION_TIMEOUT_MS,
};

function isDuplicateKeyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    code?: unknown;
    writeErrors?: Array<{ code?: unknown }>;
    cause?: unknown;
  };
  if (candidate.code === 11000) return true;
  if (candidate.writeErrors?.some((item) => item.code === 11000)) return true;
  return candidate.cause ? isDuplicateKeyError(candidate.cause) : false;
}

export async function lockQuotaGuard(
  ownerId: string,
  session: ClientSession,
): Promise<void> {
  await QuotaGuard.updateOne(
    { _id: new mongoose.Types.ObjectId(ownerId) },
    { $inc: { serial: 1 } },
    { upsert: true, session },
  );
}

export async function withQuotaGuard<T>(
  ownerId: string,
  fn: (session: ClientSession) => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const session = await mongoose.startSession();
    let guardDuplicate = false;
    try {
      let value: T | undefined;
      let completed = false;
      await session.withTransaction(async () => {
        guardDuplicate = false;
        try {
          await lockQuotaGuard(ownerId, session);
        } catch (error) {
          guardDuplicate = isDuplicateKeyError(error);
          throw error;
        }
        value = await fn(session);
        completed = true;
      }, transactionOptions);
      if (!completed) {
        throw new Error("Quota transaction did not complete");
      }
      return value as T;
    } catch (error) {
      // A concurrent first-use guard upsert can raise a duplicate key with no
      // transient label; retry on a fresh session/snapshot a bounded number of times.
      if (guardDuplicate && attempt < MAX_GUARD_ATTEMPTS) continue;
      throw error;
    } finally {
      await session.endSession();
    }
  }
}
