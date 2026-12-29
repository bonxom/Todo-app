import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { decodeCursor, encodeCursor } from "../users/index.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import type { StaffCapability, StaffGrant } from "./staffGrants.js";

const STAFF_EVENTS_COLLECTION = "staff_events";
const STAFF_EVENTS_CURSOR_RESOURCE = "staff-events";
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;
const RETENTION_SECONDS = 31536000;
const RETENTION_MS = RETENTION_SECONDS * 1000;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;
const SYSTEM_ACTOR_ID = "system:migration";

export type StaffReason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";

export type StaffEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  requestId: string;
  operation: "RECOVERY_BOOTSTRAP" | "GRANTS_SET" | "GRANTS_CLEARED";
  reasonCode: StaffReason | null;
  beforeCapabilities: StaffCapability[];
  afterCapabilities: StaffCapability[];
  beforeRevision: number;
  afterRevision: number;
};

export type StaffEventFilters = {
  actorId?: string;
  operation?: StaffEvent["operation"];
  from?: string;
  before?: string;
  cursor?: string;
  limit?: number;
};

type StoredId = mongoose.Types.ObjectId | string;

interface StaffEventRow {
  _id: mongoose.Types.ObjectId;
  occurredAt: Date;
  actorId: StoredId;
  targetId: StoredId;
  requestId: string;
  operation: StaffEvent["operation"];
  reasonCode: StaffReason | null;
  beforeCapabilities: StaffCapability[];
  afterCapabilities: StaffCapability[];
  beforeRevision: number;
  afterRevision: number;
}

const REASONS: Record<string, true> = {
  SUPPORT_REQUEST: true,
  SECURITY: true,
  POLICY: true,
  STAFF_CHANGE: true,
  CORRECTION: true,
};

const OPERATIONS: Record<string, true> = {
  RECOVERY_BOOTSTRAP: true,
  GRANTS_SET: true,
  GRANTS_CLEARED: true,
};

const invalid = (): AppError => new AppError(ADMIN_ERROR.INVALID);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

const normalizeActorId = (value: unknown): string => {
  if (!isNonEmptyString(value) || value.length > 200) throw invalid();
  if (value === SYSTEM_ACTOR_ID) return value;
  if (!OBJECT_ID_PATTERN.test(value)) throw invalid();
  return value.toLowerCase();
};

const normalizeTargetId = (value: unknown): string => {
  if (!isNonEmptyString(value) || !OBJECT_ID_PATTERN.test(value)) {
    throw invalid();
  }
  return value.toLowerCase();
};

const normalizeOperation = (value: unknown): StaffEvent["operation"] => {
  if (typeof value !== "string" || !Object.hasOwn(OPERATIONS, value)) {
    throw invalid();
  }
  return value as StaffEvent["operation"];
};

const normalizeReason = (
  operation: StaffEvent["operation"],
  value: unknown,
): StaffReason | null => {
  if (operation === "RECOVERY_BOOTSTRAP") {
    if (value !== null) throw invalid();
    return null;
  }
  if (typeof value !== "string" || !Object.hasOwn(REASONS, value)) {
    throw invalid();
  }
  return value as StaffReason;
};

const normalizeCapabilities = (value: unknown): StaffCapability[] => {
  if (!Array.isArray(value)) throw invalid();
  const result: StaffCapability[] = [];
  for (const capability of value) {
    if (!isNonEmptyString(capability) || capability.length > 100) {
      throw invalid();
    }
    result.push(capability as StaffCapability);
  }
  return result;
};

const normalizeRevision = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw invalid();
  }
  return value;
};

const parseDate = (value: string): Date => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw invalid();
  return parsed;
};

const normalizeLimit = (value: number | undefined): number => {
  if (value === undefined) return DEFAULT_LIMIT;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_LIMIT
  ) {
    throw invalid();
  }
  return value;
};

const idCondition = (value: string): unknown =>
  OBJECT_ID_PATTERN.test(value)
    ? { $in: [value, new mongoose.Types.ObjectId(value)] }
    : value;

const toStaffEvent = (row: StaffEventRow): StaffEvent => ({
  id: String(row._id),
  occurredAt:
    row.occurredAt instanceof Date
      ? row.occurredAt.toISOString()
      : new Date(String(row.occurredAt)).toISOString(),
  actorId: String(row.actorId),
  targetId: String(row.targetId),
  requestId: row.requestId,
  operation: row.operation,
  reasonCode: row.reasonCode,
  beforeCapabilities: [...row.beforeCapabilities],
  afterCapabilities: [...row.afterCapabilities],
  beforeRevision: row.beforeRevision,
  afterRevision: row.afterRevision,
});

export const appendStaffEvent = async (
  event: {
    actorId: string;
    targetId: string;
    requestId: string;
    operation: StaffEvent["operation"];
    reasonCode: StaffReason | null;
    before: StaffGrant;
    after: StaffGrant;
  },
  session: ClientSession,
): Promise<string> => {
  if (
    typeof event !== "object" ||
    event === null ||
    !isNonEmptyString(event.requestId) ||
    event.requestId.length > 512 ||
    typeof event.before !== "object" ||
    event.before === null ||
    typeof event.after !== "object" ||
    event.after === null
  ) {
    throw invalid();
  }
  const actorId = normalizeActorId(event.actorId);
  const targetId = normalizeTargetId(event.targetId);
  const operation = normalizeOperation(event.operation);
  const reasonCode = normalizeReason(operation, event.reasonCode);
  const beforeCapabilities = normalizeCapabilities(event.before.capabilities);
  const afterCapabilities = normalizeCapabilities(event.after.capabilities);
  const beforeRevision = normalizeRevision(event.before.revision);
  const afterRevision = normalizeRevision(event.after.revision);
  const occurredAt = new Date();
  const id = new mongoose.Types.ObjectId();

  await mongoose.connection.collection(STAFF_EVENTS_COLLECTION).insertOne(
    {
      _id: id,
      occurredAt,
      actorId,
      targetId,
      requestId: event.requestId,
      operation,
      reasonCode,
      beforeCapabilities,
      afterCapabilities,
      beforeRevision,
      afterRevision,
    },
    { session },
  );

  return String(id);
};

export const listStaffEvents = async (
  targetId: string,
  filters: StaffEventFilters,
): Promise<{ items: StaffEvent[]; nextCursor: string | null }> => {
  const normalizedTargetId = normalizeTargetId(targetId);
  const actorId =
    filters.actorId !== undefined
      ? normalizeActorId(filters.actorId)
      : undefined;
  const operation =
    filters.operation !== undefined
      ? normalizeOperation(filters.operation)
      : undefined;
  const fromDate =
    filters.from !== undefined ? parseDate(filters.from) : undefined;
  const beforeDate =
    filters.before !== undefined ? parseDate(filters.before) : undefined;
  if (fromDate && beforeDate && fromDate.getTime() >= beforeDate.getTime()) {
    throw invalid();
  }
  const limit = normalizeLimit(filters.limit);
  const fingerprint = {
    targetId: normalizedTargetId,
    actorId: actorId ?? null,
    operation: operation ?? null,
    from: fromDate ? fromDate.toISOString() : null,
    before: beforeDate ? beforeDate.toISOString() : null,
  };
  const cursor = decodeCursor(
    STAFF_EVENTS_CURSOR_RESOURCE,
    fingerprint,
    filters.cursor,
  );

  const cutoff = new Date(Date.now() - RETENTION_MS);
  const base: Record<string, unknown> = {
    targetId: idCondition(normalizedTargetId),
  };
  if (actorId !== undefined) base.actorId = idCondition(actorId);
  if (operation !== undefined) base.operation = operation;
  const occurredAt: Record<string, Date> = { $gte: cutoff };
  if (fromDate && fromDate.getTime() > cutoff.getTime()) {
    occurredAt.$gte = fromDate;
  }
  if (beforeDate) occurredAt.$lt = beforeDate;
  base.occurredAt = occurredAt;

  const conditions: Record<string, unknown>[] = [base];
  if (cursor) {
    if (!OBJECT_ID_PATTERN.test(cursor.id)) throw invalid();
    conditions.push({
      $or: [
        { occurredAt: { $lt: cursor.at } },
        {
          occurredAt: cursor.at,
          _id: { $lt: new mongoose.Types.ObjectId(cursor.id) },
        },
      ],
    });
  }
  const query: Record<string, unknown> =
    conditions.length === 1 ? conditions[0] : { $and: conditions };

  const rows = (await mongoose.connection
    .collection(STAFF_EVENTS_COLLECTION)
    .find(query)
    .sort({ occurredAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray()) as unknown as StaffEventRow[];

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor(
          STAFF_EVENTS_CURSOR_RESOURCE,
          fingerprint,
          last.occurredAt instanceof Date
            ? last.occurredAt
            : new Date(String(last.occurredAt)),
          String(last._id),
        )
      : null;

  return {
    items: pageRows.map(toStaffEvent),
    nextCursor,
  };
};

export const ensureStaffEventIndexes = async (): Promise<void> => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("database_unavailable");
  try {
    await db.createCollection(STAFF_EVENTS_COLLECTION);
  } catch (error: unknown) {
    const exists =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === 48;
    if (!exists) throw error;
  }
  const collection = mongoose.connection.collection(STAFF_EVENTS_COLLECTION);
  await Promise.all([
    collection.createIndex(
      { targetId: 1, occurredAt: -1, _id: -1 },
      { name: "staff_events_target_time" },
    ),
    collection.createIndex(
      { targetId: 1, actorId: 1, occurredAt: -1, _id: -1 },
      { name: "staff_events_target_actor_time" },
    ),
    collection.createIndex(
      { targetId: 1, operation: 1, occurredAt: -1, _id: -1 },
      { name: "staff_events_target_operation_time" },
    ),
    collection.createIndex(
      { occurredAt: 1 },
      {
        name: "staff_events_retention_365d",
        expireAfterSeconds: RETENTION_SECONDS,
      },
    ),
  ]);
};
