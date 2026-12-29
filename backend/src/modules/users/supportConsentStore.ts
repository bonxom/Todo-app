import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import {
  SUPPORT_CONSENTS_COLLECTION,
  SUPPORT_GUARD_ID,
  SUPPORT_RETENTION_MS,
  SupportConsent,
  SupportEvent,
  SupportGuard,
  type SupportConsentDocument,
  type SupportScope,
} from "./support.model.js";

export class SupportGuardUnavailableError extends Error {
  constructor() {
    super("Support guard is unavailable");
    this.name = "SupportGuardUnavailableError";
  }
}

export interface SupportConsentRow {
  _id: mongoose.Types.ObjectId;
  ownerId: mongoose.Types.ObjectId;
  staffId: mongoose.Types.ObjectId;
  staffEmail: string;
  scope: string;
  createdAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revision: number;
}

const consents = () =>
  mongoose.connection.collection<SupportConsentDocument>(
    SUPPORT_CONSENTS_COLLECTION,
  );

const toDate = (value: unknown): Date | null => {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  return null;
};

const parseRow = (
  doc: SupportConsentDocument | null | undefined,
): SupportConsentRow | null => {
  if (!doc) return null;
  const id =
    doc._id instanceof mongoose.Types.ObjectId
      ? doc._id
      : mongoose.isObjectIdOrHexString(String(doc._id))
        ? new mongoose.Types.ObjectId(String(doc._id))
        : null;
  if (!id) return null;
  if (
    !(doc.ownerId instanceof mongoose.Types.ObjectId) ||
    !(doc.staffId instanceof mongoose.Types.ObjectId)
  ) {
    return null;
  }
  const createdAt = toDate(doc.createdAt);
  const expiresAt = toDate(doc.expiresAt);
  if (!createdAt || !expiresAt) return null;
  const revokedAt =
    doc.revokedAt === null || doc.revokedAt === undefined
      ? null
      : toDate(doc.revokedAt);
  if (doc.revokedAt !== null && doc.revokedAt !== undefined && !revokedAt) {
    return null;
  }
  const revision =
    typeof doc.revision === "number" &&
    Number.isInteger(doc.revision) &&
    doc.revision >= 0
      ? doc.revision
      : 0;
  return {
    _id: id,
    ownerId: doc.ownerId,
    staffId: doc.staffId,
    staffEmail: typeof doc.staffEmail === "string" ? doc.staffEmail : "",
    scope: typeof doc.scope === "string" ? doc.scope : "",
    createdAt,
    expiresAt,
    revokedAt,
    revision,
  };
};

export async function lockSupportGuard(session: ClientSession): Promise<void> {
  const result = await SupportGuard.updateOne(
    { _id: SUPPORT_GUARD_ID },
    { $inc: { lockVersion: 1 } },
    { session },
  );
  if (result.matchedCount === 0) {
    throw new SupportGuardUnavailableError();
  }
}

export async function initializeSupportGuard(
  session: ClientSession,
): Promise<void> {
  await SupportGuard.updateOne(
    { _id: SUPPORT_GUARD_ID },
    { $setOnInsert: { lockVersion: 0 } },
    { upsert: true, session },
  );
}

export async function findSupportConsentById(
  id: string | mongoose.Types.ObjectId,
  session?: ClientSession,
): Promise<SupportConsentRow | null> {
  const objectId =
    id instanceof mongoose.Types.ObjectId
      ? id
      : mongoose.isObjectIdOrHexString(id)
        ? new mongoose.Types.ObjectId(id)
        : null;
  if (!objectId) return null;
  const doc = await consents().findOne(
    { _id: objectId },
    session ? { session } : {},
  );
  return parseRow(doc);
}

export async function findActiveSupportConsents(
  ownerId: mongoose.Types.ObjectId,
  staffId: mongoose.Types.ObjectId,
  scope: SupportScope,
  now: Date,
  session: ClientSession,
): Promise<SupportConsentRow[]> {
  const docs = await consents()
    .find(
      {
        ownerId,
        staffId,
        scope,
        revokedAt: null,
        expiresAt: { $gt: now },
      },
      { session },
    )
    .sort({ createdAt: -1, _id: -1 })
    .toArray();
  return docs
    .map((doc) => parseRow(doc))
    .filter((row): row is SupportConsentRow => row !== null);
}

export async function insertSupportConsent(
  row: SupportConsentRow,
  session: ClientSession,
): Promise<void> {
  await consents().insertOne(
    {
      _id: row._id,
      ownerId: row.ownerId,
      staffId: row.staffId,
      staffEmail: row.staffEmail,
      scope: row.scope as SupportScope,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      revokedAt: row.revokedAt,
      revision: row.revision,
    },
    { session },
  );
}

export async function markConsentRevoked(
  consentId: mongoose.Types.ObjectId,
  now: Date,
  session?: ClientSession,
): Promise<{ row: SupportConsentRow | null; changed: boolean }> {
  const result = await consents().updateOne(
    { _id: consentId, revokedAt: null },
    { $set: { revokedAt: now }, $inc: { revision: 1 } },
    session ? { session } : {},
  );
  const row = await findSupportConsentById(consentId, session);
  return { row, changed: result.modifiedCount === 1 };
}

const retentionCutoff = (now: Date): Date =>
  new Date(now.getTime() - SUPPORT_RETENTION_MS);

const retainedFilter = (now: Date): Record<string, unknown> => {
  const cutoff = retentionCutoff(now);
  return {
    expiresAt: { $gte: cutoff },
    $or: [{ revokedAt: null }, { revokedAt: { $gte: cutoff } }],
  };
};

export async function listOwnerConsentRows(
  ownerId: mongoose.Types.ObjectId,
  now: Date,
  limit: number,
): Promise<SupportConsentRow[]> {
  const docs = await consents()
    .find({ ownerId, ...retainedFilter(now) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .toArray();
  return docs
    .map((doc) => parseRow(doc))
    .filter((row): row is SupportConsentRow => row !== null);
}

export async function listStaffConsentPage(options: {
  staffId: mongoose.Types.ObjectId;
  now: Date;
  limit: number;
  after: { at: Date; id: mongoose.Types.ObjectId } | null;
  session: ClientSession;
}): Promise<SupportConsentRow[]> {
  const base = {
    staffId: options.staffId,
    ...retainedFilter(options.now),
  };
  const query = options.after
    ? {
        $and: [
          base,
          {
            $or: [
              { createdAt: { $lt: options.after.at } },
              {
                createdAt: options.after.at,
                _id: { $lt: options.after.id },
              },
            ],
          },
        ],
      }
    : base;
  const docs = await consents()
    .find(query, { session: options.session })
    .sort({ createdAt: -1, _id: -1 })
    .limit(options.limit + 1)
    .toArray();
  return docs
    .map((doc) => parseRow(doc))
    .filter((row): row is SupportConsentRow => row !== null);
}

export async function deleteSupportConsentsForOwner(
  ownerId: mongoose.Types.ObjectId,
  session?: ClientSession,
): Promise<void> {
  await consents().deleteMany({ ownerId }, session ? { session } : {});
}

const createCollectionIgnoringExisting = async (
  create: () => Promise<unknown>,
): Promise<void> => {
  try {
    await create();
  } catch (error) {
    if (
      typeof error !== "object" ||
      error === null ||
      !("code" in error) ||
      error.code !== 48
    ) {
      throw error;
    }
  }
};

export async function createSupportCollections(): Promise<void> {
  await createCollectionIgnoringExisting(() =>
    SupportConsent.createCollection(),
  );
  await createCollectionIgnoringExisting(() => SupportGuard.createCollection());
  await createCollectionIgnoringExisting(() => SupportEvent.createCollection());
}

export async function ensureSupportIndexes(): Promise<void> {
  await SupportConsent.createIndexes();
}
