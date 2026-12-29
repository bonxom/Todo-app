import mongoose from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { decodeCursor, encodeCursor } from "../users/index.js";
import { ADMIN_ERROR } from "./admin.errors.js";
import type {
  AuditEvent,
  AuditFilters,
  Page,
  Snapshot,
} from "./admin.types.js";

const AUDIT_COLLECTION = "admin_audit_events";
const AUDIT_CURSOR_RESOURCE = "audit";
const DEFAULT_LIMIT = 25;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

type StoredId = mongoose.Types.ObjectId | string;

interface AuditRow {
  _id: mongoose.Types.ObjectId;
  occurredAt: Date;
  actorId: StoredId;
  targetId: StoredId;
  requestId: string;
  action: AuditEvent["action"];
  reasonCode: AuditEvent["reasonCode"];
  before: Snapshot;
  after: Snapshot;
}

const parseDate = (value: string): Date => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  return parsed;
};

const normalizeId = (value: string): string => {
  if (!OBJECT_ID_PATTERN.test(value)) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  return value.toLowerCase();
};

const idCondition = (value: string): unknown => {
  const normalized = normalizeId(value);
  return { $in: [new mongoose.Types.ObjectId(normalized), normalized] };
};

const filterFingerprint = (filters: AuditFilters) => ({
  actorId: filters.actorId !== undefined ? normalizeId(filters.actorId) : null,
  targetId:
    filters.targetId !== undefined ? normalizeId(filters.targetId) : null,
  action: filters.action ?? null,
  from:
    filters.from !== undefined ? parseDate(filters.from).toISOString() : null,
  before:
    filters.before !== undefined
      ? parseDate(filters.before).toISOString()
      : null,
});

export const toAuditEvent = (row: AuditRow): AuditEvent => ({
  id: String(row._id),
  occurredAt: row.occurredAt.toISOString(),
  actorId: String(row.actorId),
  targetId: String(row.targetId),
  requestId: row.requestId,
  action: row.action,
  reasonCode: row.reasonCode,
  before: {
    role: row.before.role,
    status: row.before.status,
    accessRevision: row.before.accessRevision,
  },
  after: {
    role: row.after.role,
    status: row.after.status,
    accessRevision: row.after.accessRevision,
  },
});

export const listAuditEvents = async (
  filters: AuditFilters,
): Promise<Page<AuditEvent>> => {
  const limit = filters.limit ?? DEFAULT_LIMIT;
  const fingerprint = filterFingerprint(filters);
  const cursor = decodeCursor(
    AUDIT_CURSOR_RESOURCE,
    fingerprint,
    filters.cursor,
  );

  const base: Record<string, unknown> = {};
  if (filters.actorId !== undefined) {
    base.actorId = idCondition(filters.actorId);
  }
  if (filters.targetId !== undefined) {
    base.targetId = idCondition(filters.targetId);
  }
  if (filters.action !== undefined) {
    base.action = filters.action;
  }
  const fromDate =
    filters.from !== undefined ? parseDate(filters.from) : undefined;
  const beforeDate =
    filters.before !== undefined ? parseDate(filters.before) : undefined;
  if (fromDate && beforeDate && fromDate.getTime() >= beforeDate.getTime()) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  const occurredAt: Record<string, Date> = {};
  if (fromDate) occurredAt.$gte = fromDate;
  if (beforeDate) occurredAt.$lt = beforeDate;
  if (Object.keys(occurredAt).length > 0) {
    base.occurredAt = occurredAt;
  }

  const conditions: Record<string, unknown>[] = [];
  if (Object.keys(base).length > 0) {
    conditions.push(base);
  }
  if (cursor) {
    const cursorId = new mongoose.Types.ObjectId(normalizeId(cursor.id));
    conditions.push({
      $or: [
        { occurredAt: { $lt: cursor.at } },
        { occurredAt: cursor.at, _id: { $lt: cursorId } },
      ],
    });
  }
  const query: Record<string, unknown> =
    conditions.length === 0
      ? {}
      : conditions.length === 1
        ? conditions[0]
        : { $and: conditions };

  const rows = (await mongoose.connection
    .collection(AUDIT_COLLECTION)
    .find(query)
    .sort({ occurredAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray()) as unknown as AuditRow[];

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor(
          AUDIT_CURSOR_RESOURCE,
          fingerprint,
          last.occurredAt,
          String(last._id),
        )
      : null;

  return {
    items: pageRows.map(toAuditEvent),
    nextCursor,
  };
};

export const recentAuditEvents = async (
  limit: number,
  targetId?: string,
): Promise<AuditEvent[]> => {
  const query: Record<string, unknown> = {};
  if (targetId !== undefined) {
    query.targetId = idCondition(targetId);
  }
  const rows = (await mongoose.connection
    .collection(AUDIT_COLLECTION)
    .find(query)
    .sort({ occurredAt: -1, _id: -1 })
    .limit(limit)
    .toArray()) as unknown as AuditRow[];
  return rows.map(toAuditEvent);
};
