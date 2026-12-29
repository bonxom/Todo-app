import { createHmac, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { COMMON_ERROR } from "../../shared/errors/commonErrors.js";
import { normalizeAccountKey } from "./accountKeys.js";
import User from "./user.model.js";

export type Role = "USER" | "ADMIN";
export type Status = "ACTIVE" | "SUSPENDED";

export type AccountSummary = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: Status;
  createdAt: string;
  accessRevision: number;
};

export type Snapshot = Pick<
  AccountSummary,
  "role" | "status" | "accessRevision"
>;

export type Page<P> = { items: P[]; nextCursor: string | null };

export type Paging = { cursor?: string; limit?: number };

export type AccountFilters = Paging & {
  q?: string;
  role?: Role;
  status?: Status;
  createdFrom?: string;
  createdBefore?: string;
};

export type RegistrationStats = {
  asOf: string;
  total: number;
  active: number;
  suspended: number;
  registrations7d: number;
  dailyRegistrations: { date: string; count: number }[];
};

const DEFAULT_LIMIT = 25;
const USERS_CURSOR_RESOURCE = "users";
const CURSOR_VERSION = "v1";
const DAY_MS = 24 * 60 * 60 * 1000;
const SIX_DAYS_MS = 6 * DAY_MS;

const ACCOUNT_PROJECTION: Record<string, 0 | 1> = {
  _id: 1,
  name: 1,
  email: 1,
  role: 1,
  status: 1,
  createdAt: 1,
  accessRevision: 1,
};

interface RawAccountRow {
  _id: mongoose.Types.ObjectId | string;
  name?: unknown;
  email?: unknown;
  role?: unknown;
  status?: unknown;
  createdAt?: Date | string;
  accessRevision?: unknown;
}

interface DailyAggregateRow {
  _id: string;
  count: number;
}

interface StatusTotalsRow {
  _id: string | null;
  count: number;
}

interface StatsFacetRow {
  totals: StatusTotalsRow[];
  daily: DailyAggregateRow[];
}

const invalid = (): AppError => new AppError(COMMON_ERROR.INVALID_PAYLOAD);

const canonicalize = (value: unknown): unknown => {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
    const result: Record<string, unknown> = {};
    for (const [key, item] of entries) {
      result[key] = canonicalize(item);
    }
    return result;
  }
  return value;
};

const filtersFingerprint = (filters: object): Record<string, unknown> => {
  const source: Record<string, unknown> =
    filters && typeof filters === "object"
      ? (filters as Record<string, unknown>)
      : {};
  const filtered: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === "cursor" || key === "limit") continue;
    filtered[key] = value;
  }
  return canonicalize(filtered) as Record<string, unknown>;
};

const signatureFor = (
  resource: string,
  filters: object,
  payload: string,
): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET is required for admin cursors");
  }
  const context = JSON.stringify([
    CURSOR_VERSION,
    resource,
    filtersFingerprint(filters),
    payload,
  ]);
  return createHmac("sha256", secret).update(context).digest("base64url");
};

export const encodeCursor = (
  resource: string,
  filters: object,
  at: Date,
  id: string,
): string => {
  if (
    typeof resource !== "string" ||
    resource.length === 0 ||
    !(at instanceof Date) ||
    Number.isNaN(at.getTime()) ||
    typeof id !== "string" ||
    id.length === 0
  ) {
    throw invalid();
  }
  const payload = JSON.stringify({ at: at.toISOString(), id });
  const encoded = Buffer.from(payload, "utf8").toString("base64url");
  return `${encoded}.${signatureFor(resource, filters, payload)}`;
};

export const decodeCursor = (
  resource: string,
  filters: object,
  cursor?: string,
): { at: Date; id: string } | null => {
  if (cursor === undefined) return null;
  if (typeof cursor !== "string" || cursor.length === 0) {
    throw invalid();
  }
  const parts = cursor.split(".");
  if (parts.length !== 2 || parts[0].length === 0 || parts[1].length === 0) {
    throw invalid();
  }
  const [encodedPayload, encodedSignature] = parts;
  let payload: string;
  try {
    payload = Buffer.from(encodedPayload, "base64url").toString("utf8");
  } catch {
    throw invalid();
  }
  if (Buffer.from(payload, "utf8").toString("base64url") !== encodedPayload) {
    throw invalid();
  }
  const expected = signatureFor(resource, filters, payload);
  const providedBuffer = Buffer.from(encodedSignature, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    throw invalid();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(payload);
  } catch {
    throw invalid();
  }
  if (!parsed || typeof parsed !== "object") throw invalid();
  const record = parsed as Record<string, unknown>;
  const atText = record.at;
  const id = record.id;
  if (typeof atText !== "string" || typeof id !== "string" || id.length === 0) {
    throw invalid();
  }
  const at = new Date(atText);
  if (Number.isNaN(at.getTime()) || at.toISOString() !== atText) {
    throw invalid();
  }
  return { at, id };
};

const toAccountSummary = (row: RawAccountRow): AccountSummary => ({
  id: String(row._id),
  name: typeof row.name === "string" ? row.name : "",
  email: typeof row.email === "string" ? row.email : "",
  role: row.role === "ADMIN" ? "ADMIN" : "USER",
  status: row.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
  createdAt:
    row.createdAt instanceof Date
      ? row.createdAt.toISOString()
      : new Date(String(row.createdAt)).toISOString(),
  accessRevision:
    typeof row.accessRevision === "number" ? row.accessRevision : 0,
});

const parseFilterDate = (value: string): Date => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw invalid();
  return parsed;
};

export const listAccounts = async (
  filters: AccountFilters,
): Promise<Page<AccountSummary>> => {
  const limit = filters.limit ?? DEFAULT_LIMIT;

  let normalizedQuery: string | null = null;
  const trimmedQuery = filters.q?.trim() ?? "";
  if (trimmedQuery.length > 0) {
    normalizedQuery = normalizeAccountKey(trimmedQuery);
  }

  const from =
    filters.createdFrom !== undefined
      ? parseFilterDate(filters.createdFrom)
      : undefined;
  const before =
    filters.createdBefore !== undefined
      ? parseFilterDate(filters.createdBefore)
      : undefined;

  const fingerprint = {
    q: normalizedQuery,
    role: filters.role ?? null,
    status: filters.status ?? null,
    createdFrom: from ? from.toISOString() : null,
    createdBefore: before ? before.toISOString() : null,
  };
  const cursor = decodeCursor(
    USERS_CURSOR_RESOURCE,
    fingerprint,
    filters.cursor,
  );

  const base: Record<string, unknown> = {};
  if (normalizedQuery) {
    if (mongoose.isObjectIdOrHexString(trimmedQuery)) {
      base._id = new mongoose.Types.ObjectId(trimmedQuery);
    } else {
      const escaped = normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const prefix = new RegExp(`^${escaped}`);
      base.$or = [{ nameKey: prefix }, { emailKey: prefix }];
    }
  }
  if (filters.role !== undefined) base.role = filters.role;
  if (filters.status !== undefined) base.status = filters.status;
  if (from || before) {
    const createdAt: Record<string, Date> = {};
    if (from) createdAt.$gte = from;
    if (before) createdAt.$lt = before;
    base.createdAt = createdAt;
  }

  const conditions: Record<string, unknown>[] = [];
  if (Object.keys(base).length > 0) conditions.push(base);
  if (cursor) {
    if (!mongoose.isObjectIdOrHexString(cursor.id)) throw invalid();
    conditions.push({
      $or: [
        { createdAt: { $lt: cursor.at } },
        {
          createdAt: cursor.at,
          _id: { $lt: new mongoose.Types.ObjectId(cursor.id) },
        },
      ],
    });
  }
  const query: Record<string, unknown> =
    conditions.length === 0
      ? {}
      : conditions.length === 1
        ? conditions[0]
        : { $and: conditions };

  const rows = await User.collection
    .find<RawAccountRow>(query)
    .project<RawAccountRow>(ACCOUNT_PROJECTION)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .toArray();

  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const last = pageRows[pageRows.length - 1];
  const nextCursor =
    hasMore && last
      ? encodeCursor(
          USERS_CURSOR_RESOURCE,
          fingerprint,
          last.createdAt instanceof Date
            ? last.createdAt
            : new Date(String(last.createdAt)),
          String(last._id),
        )
      : null;

  return {
    items: pageRows.map(toAccountSummary),
    nextCursor,
  };
};

export const getAccount = async (
  id: string,
): Promise<AccountSummary | null> => {
  if (!mongoose.isObjectIdOrHexString(id)) return null;
  const row = await User.collection.findOne<RawAccountRow>(
    { _id: new mongoose.Types.ObjectId(id) },
    { projection: ACCOUNT_PROJECTION },
  );
  return row ? toAccountSummary(row) : null;
};

export const registrationStats = async (
  asOf: Date,
): Promise<RegistrationStats> => {
  if (!(asOf instanceof Date) || Number.isNaN(asOf.getTime())) {
    throw invalid();
  }
  const snapshotDayStart = new Date(
    Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), asOf.getUTCDate()),
  );
  const windowStart = new Date(snapshotDayStart.getTime() - SIX_DAYS_MS);

  const facetRows = await User.collection
    .aggregate<StatsFacetRow>([
      {
        $match: {
          createdAt: { $lte: asOf },
        },
      },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: "$status",
                count: { $sum: 1 },
              },
            },
          ],
          daily: [
            {
              $match: {
                createdAt: { $gte: windowStart, $lte: asOf },
              },
            },
            {
              $group: {
                _id: {
                  $dateToString: {
                    format: "%Y-%m-%d",
                    date: "$createdAt",
                    timezone: "UTC",
                  },
                },
                count: { $sum: 1 },
              },
            },
          ],
        },
      },
    ])
    .toArray();

  const facet = facetRows[0] ?? { totals: [], daily: [] };
  let active = 0;
  let suspended = 0;
  for (const bucket of facet.totals) {
    if (bucket._id === "ACTIVE") active += bucket.count;
    if (bucket._id === "SUSPENDED") suspended += bucket.count;
  }
  const total = active + suspended;

  const counts = new Map<string, number>();
  for (const row of facet.daily) {
    if (typeof row._id === "string" && typeof row.count === "number") {
      counts.set(row._id, row.count);
    }
  }

  const dailyRegistrations: { date: string; count: number }[] = [];
  for (let index = 0; index < 7; index += 1) {
    const day = new Date(windowStart.getTime() + index * DAY_MS);
    const date = day.toISOString().slice(0, 10);
    dailyRegistrations.push({ date, count: counts.get(date) ?? 0 });
  }
  const registrations7d = dailyRegistrations.reduce(
    (sum, bucket) => sum + bucket.count,
    0,
  );

  return {
    asOf: asOf.toISOString(),
    total,
    active,
    suspended,
    registrations7d,
    dailyRegistrations,
  };
};
