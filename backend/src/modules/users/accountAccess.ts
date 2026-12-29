import mongoose, { Schema } from "mongoose";
import User from "./user.model.js";
import type { IUserDocument } from "./user.types.js";
import { normalizeAccountKey } from "./accountKeys.js";
import { AppError } from "../../shared/errors/AppError.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { ACCOUNT_ACCESS_GUARD_UNAVAILABLE } from "./user.errors.js";
import type { AccountSummary, Role, Status } from "./accountReads.js";

export const ACCESS_GUARD_ID = "account-access";

interface GuardDocument {
  _id: string;
  lockVersion?: number;
}

const guardSchema = new Schema<GuardDocument>(
  {
    _id: { type: String, required: true },
    lockVersion: { type: Number, default: 0 },
  },
  {
    collection: "account_access_guards",
    versionKey: false,
    timestamps: false,
  },
);

const AccountAccessGuard =
  (mongoose.models.AccountAccessGuard as mongoose.Model<GuardDocument>) ??
  mongoose.model<GuardDocument>("AccountAccessGuard", guardSchema);

interface AccessRow {
  _id: mongoose.Types.ObjectId;
  name: string;
  email: string;
  role: Role;
  status: Status;
  createdAt: Date;
  accessRevision: number;
  sessionVersion?: number;
}

const ACCESS_SELECT =
  "name email role status createdAt accessRevision sessionVersion";

const toAccountSummary = (row: AccessRow): AccountSummary => ({
  id: String(row._id),
  name: row.name,
  email: row.email,
  role: row.role,
  status: row.status,
  createdAt: row.createdAt.toISOString(),
  accessRevision: row.accessRevision,
});

export async function assertCurrentSession(
  id: string,
  sessionVersion: number,
): Promise<void> {
  if (
    !mongoose.isObjectIdOrHexString(id) ||
    !Number.isInteger(sessionVersion) ||
    sessionVersion < 0
  ) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
  const row = (await User.findById(id)
    .select("status sessionVersion")
    .lean()) as unknown as {
    status?: string;
    sessionVersion?: unknown;
  } | null;
  if (
    !row ||
    row.status !== "ACTIVE" ||
    typeof row.sessionVersion !== "number" ||
    row.sessionVersion !== sessionVersion
  ) {
    throw new AppError(AUTH_ERROR.SESSION_REVOKED);
  }
}

export async function lockAccess(
  session: mongoose.ClientSession,
): Promise<void> {
  const result = await AccountAccessGuard.updateOne(
    { _id: ACCESS_GUARD_ID },
    { $inc: { lockVersion: 1 } },
    { session },
  );
  if (result.matchedCount === 0) {
    throw new AppError(ACCOUNT_ACCESS_GUARD_UNAVAILABLE);
  }
}

export async function readAccess(
  id: string,
  session: mongoose.ClientSession,
): Promise<(AccountSummary & { sessionVersion: number }) | null> {
  if (!mongoose.isObjectIdOrHexString(id)) return null;
  const row = (await User.findById(id)
    .select(ACCESS_SELECT)
    .session(session)
    .lean()) as unknown as AccessRow | null;
  if (!row) return null;
  return {
    ...toAccountSummary(row),
    sessionVersion:
      typeof row.sessionVersion === "number" ? row.sessionVersion : 0,
  };
}

export async function countActiveAdmins(
  session: mongoose.ClientSession,
): Promise<number> {
  return User.countDocuments({ role: "ADMIN", status: "ACTIVE" }).session(
    session,
  );
}

export async function applyAccess(
  id: string,
  expectedRevision: number,
  next: { role: Role; status: Status; restoredAt?: Date },
  session: mongoose.ClientSession,
): Promise<AccountSummary | null> {
  if (!mongoose.isObjectIdOrHexString(id)) return null;
  const set: Record<string, unknown> = {
    role: next.role,
    status: next.status,
  };
  if (next.restoredAt !== undefined) {
    set.restoredAt = next.restoredAt;
  }
  const row = (await User.findOneAndUpdate(
    { _id: id, accessRevision: expectedRevision },
    { $set: set, $inc: { sessionVersion: 1, accessRevision: 1 } },
    { new: true, runValidators: true, session },
  )
    .select(ACCESS_SELECT)
    .lean()) as unknown as AccessRow | null;
  return row ? toAccountSummary(row) : null;
}

export async function deleteOwnAccount(
  id: string,
  sessionVersion: number,
): Promise<IUserDocument | null> {
  if (!mongoose.isObjectIdOrHexString(id)) return null;
  return mongoose.connection.transaction(async (session) => {
    return User.findOneAndDelete(
      {
        _id: id,
        role: "USER",
        status: "ACTIVE",
        sessionVersion,
      },
      { session },
    );
  });
}

const BACKFILL_BATCH_SIZE = 200;

interface RawUserDocument {
  _id: mongoose.Types.ObjectId;
  name?: string;
  email?: string;
  [key: string]: unknown;
}

export async function migrateAdminAccess(): Promise<void> {
  await AccountAccessGuard.createCollection();
  await mongoose.connection.transaction(async (session) => {
    await AccountAccessGuard.updateOne(
      { _id: ACCESS_GUARD_ID },
      { $setOnInsert: { lockVersion: 0 } },
      { upsert: true, session },
    );
  });

  const users = User.collection;
  const filter = {
    $or: [
      { status: { $exists: false } },
      { sessionVersion: { $exists: false } },
      { accessRevision: { $exists: false } },
      { nameKey: { $exists: false } },
      { emailKey: { $exists: false } },
    ],
  };

  let lastId: mongoose.Types.ObjectId | undefined;
  for (;;) {
    const batch = (await users
      .find({
        ...filter,
        ...(lastId ? { _id: { $gt: lastId } } : {}),
      })
      .sort({ _id: 1 })
      .limit(BACKFILL_BATCH_SIZE)
      .toArray()) as RawUserDocument[];
    if (batch.length === 0) break;

    await mongoose.connection.transaction(async (session) => {
      for (const doc of batch) {
        const set: Record<string, unknown> = {};
        const conditions: Array<Record<string, unknown>> = [{ _id: doc._id }];

        if (!("status" in doc)) {
          set.status = "ACTIVE";
          conditions.push({ status: { $exists: false } });
        }
        if (!("sessionVersion" in doc)) {
          set.sessionVersion = 0;
          conditions.push({ sessionVersion: { $exists: false } });
        }
        if (!("accessRevision" in doc)) {
          set.accessRevision = 0;
          conditions.push({ accessRevision: { $exists: false } });
        }
        if (!("nameKey" in doc)) {
          set.nameKey = normalizeAccountKey(
            typeof doc.name === "string" ? doc.name : "",
          );
          conditions.push({ nameKey: { $exists: false } });
          if ("name" in doc) conditions.push({ name: doc.name });
        }
        if (!("emailKey" in doc)) {
          set.emailKey = normalizeAccountKey(
            typeof doc.email === "string" ? doc.email : "",
          );
          conditions.push({ emailKey: { $exists: false } });
          if ("email" in doc) conditions.push({ email: doc.email });
        }

        if (Object.keys(set).length === 0) continue;
        await users.updateOne({ $and: conditions }, { $set: set }, { session });
      }
    });

    lastId = batch[batch.length - 1]._id;
  }

  await User.createIndexes();
  await AccountAccessGuard.init();
}
