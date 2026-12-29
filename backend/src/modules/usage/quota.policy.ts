import { randomUUID } from "node:crypto";
import type { ClientSession } from "mongoose";
import mongoose from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "../../shared/errors/definitions/adminErrors.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { assertStaffAccess } from "../../shared/libs/staffPort.js";
import {
  decodeCursor,
  encodeCursor,
  getAccount,
  lockAccess,
  readAccess,
} from "../users/index.js";
import {
  getDefaultDailyLimit,
  getQuotaMode,
  resolveQuotaPlan,
} from "./quota.config.js";
import { withQuotaGuard } from "./quotaGuard.js";
import {
  QuotaAudit as QuotaAuditModel,
  QuotaDaily as QuotaDailyModel,
  QuotaPolicy as QuotaPolicyModel,
} from "./quota.model.js";

export type QuotaPlan = "FREE" | "PRO";
export type QuotaMode = "report_only" | "enforce";
export type QuotaReason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";

export type QuotaPolicy = {
  ownerId: string;
  plan: QuotaPlan;
  planDefaultLimit: number;
  overrideLimit: number | null;
  effectiveDailyLimit: number;
  revision: number;
  updatedAt: string | null;
  today: {
    date: string;
    used: number;
    wouldDeny: number;
    remaining: number;
    overLimit: boolean;
  };
};

export type QuotaMeta = {
  asOf: string;
  mode: QuotaMode;
  writesEnabled: boolean;
  planDefaults: { FREE: number; PRO: number };
};

export type QuotaList = QuotaMeta & {
  items: QuotaPolicy[];
  nextCursor: string | null;
};

export type QuotaDetail = QuotaMeta & { policy: QuotaPolicy };

export type QuotaInput = {
  ownerId: string;
  dailyLimit: number | null;
  expectedRevision: number;
  reasonCode: QuotaReason;
};

export type QuotaResult = { policy: QuotaPolicy; eventId: string };

export type QuotaActor = {
  actorId: string;
  sessionVersion: number;
  requestId: string;
};

interface PolicyRow {
  _id: mongoose.Types.ObjectId | string;
  overrideLimit?: number | null;
  revision?: number;
  updatedAt?: Date | string | null;
}

interface DailyRow {
  _id: string;
  used?: number;
  wouldDeny?: number;
}

const QUOTA_CURSOR_RESOURCE = "quota";
const DEFAULT_LIMIT = 25;
const OBJECT_ID_PATTERN = /^[0-9a-fA-F]{24}$/;

const toReadError = (error: unknown): AppError => {
  if (error instanceof AppError) return error;
  return new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
};

const toOwnerObjectId = (ownerId: string): mongoose.Types.ObjectId => {
  if (!OBJECT_ID_PATTERN.test(ownerId)) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  return new mongoose.Types.ObjectId(ownerId);
};

const toDay = (date: Date): string => date.toISOString().slice(0, 10);

const readMeta = (
  asOf: Date,
): {
  asOf: string;
  mode: QuotaMode;
  writesEnabled: boolean;
  planDefaults: { FREE: number; PRO: number };
} => ({
  asOf: asOf.toISOString(),
  mode: getQuotaMode(),
  writesEnabled: process.env.ADMIN_WRITES_ENABLED === "true",
  planDefaults: {
    FREE: getDefaultDailyLimit("FREE"),
    PRO: getDefaultDailyLimit("PRO"),
  },
});

const findPolicy = async (
  ownerObjectId: mongoose.Types.ObjectId,
  session?: ClientSession,
): Promise<PolicyRow | null> => {
  const query = QuotaPolicyModel.findById(ownerObjectId);
  if (session) query.session(session);
  return (await query.lean()) as unknown as PolicyRow | null;
};

const findDaily = async (
  ownerId: string,
  day: string,
  session?: ClientSession,
): Promise<DailyRow | null> => {
  const query = QuotaDailyModel.findOne({ _id: `${ownerId}:${day}` });
  if (session) query.session(session);
  return (await query.lean()) as unknown as DailyRow | null;
};

const buildPolicy = (
  ownerId: string,
  plan: QuotaPlan,
  row: PolicyRow | null,
  daily: DailyRow | null,
  asOf: Date,
): QuotaPolicy => {
  const overrideLimit =
    typeof row?.overrideLimit === "number" ? row.overrideLimit : null;
  const revision =
    typeof row?.revision === "number" && row.revision >= 0
      ? Math.trunc(row.revision)
      : 0;
  const updatedAt =
    row?.updatedAt instanceof Date
      ? row.updatedAt.toISOString()
      : typeof row?.updatedAt === "string"
        ? row.updatedAt
        : null;
  const planDefaultLimit = getDefaultDailyLimit(plan);
  const effectiveDailyLimit = overrideLimit ?? planDefaultLimit;
  const used = typeof daily?.used === "number" ? daily.used : 0;
  const wouldDeny = typeof daily?.wouldDeny === "number" ? daily.wouldDeny : 0;
  return {
    ownerId,
    plan,
    planDefaultLimit,
    overrideLimit,
    effectiveDailyLimit,
    revision,
    updatedAt,
    today: {
      date: toDay(asOf),
      used,
      wouldDeny,
      remaining: Math.max(0, effectiveDailyLimit - used),
      overLimit: used > effectiveDailyLimit,
    },
  };
};

export async function getOwnerQuota(
  ownerId: string,
  now: Date = new Date(),
  session?: ClientSession,
): Promise<QuotaPolicy> {
  const normalizedOwnerId = ownerId.toLowerCase();
  const ownerObjectId = toOwnerObjectId(normalizedOwnerId);
  const plan = (await resolveQuotaPlan(
    normalizedOwnerId,
    session,
  )) as QuotaPlan;
  // Keep session operations sequential inside quota transactions.
  const policyRow = await findPolicy(ownerObjectId, session);
  const dailyRow = await findDaily(normalizedOwnerId, toDay(now), session);
  return buildPolicy(normalizedOwnerId, plan, policyRow, dailyRow, now);
}

export async function listQuota(
  options: { cursor?: string; limit?: number } = {},
  now: Date = new Date(),
): Promise<QuotaList> {
  try {
    const limit = options.limit ?? DEFAULT_LIMIT;
    const fingerprint = {};
    const cursor = decodeCursor(
      QUOTA_CURSOR_RESOURCE,
      fingerprint,
      options.cursor,
    );
    const conditions: Record<string, unknown>[] = [
      { overrideLimit: { $exists: true, $ne: null } },
    ];
    if (cursor) {
      if (!OBJECT_ID_PATTERN.test(cursor.id)) {
        throw new AppError(ADMIN_ERROR.INVALID);
      }
      conditions.push({
        $or: [
          { updatedAt: { $lt: cursor.at } },
          {
            updatedAt: cursor.at,
            _id: { $lt: new mongoose.Types.ObjectId(cursor.id) },
          },
        ],
      });
    }
    const query: Record<string, unknown> =
      conditions.length === 1 ? conditions[0] : { $and: conditions };
    const rows = (await QuotaPolicyModel.find(query)
      .sort({ updatedAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean()) as unknown as PolicyRow[];

    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor(
            QUOTA_CURSOR_RESOURCE,
            fingerprint,
            last.updatedAt instanceof Date ? last.updatedAt : new Date(0),
            String(last._id),
          )
        : null;

    const day = toDay(now);
    const ownerIds = pageRows.map((row) => String(row._id));
    const dailyQuery = QuotaDailyModel.find({
      _id: { $in: ownerIds.map((ownerId) => `${ownerId}:${day}`) },
    });
    const dailyRows = (await dailyQuery.lean()) as unknown as DailyRow[];
    const dailyByOwner = new Map(
      dailyRows.map((row) => [String(row._id).split(":")[0], row]),
    );
    const items = await Promise.all(
      pageRows.map(async (row) => {
        const ownerId = String(row._id);
        const plan = (await resolveQuotaPlan(ownerId)) as QuotaPlan;
        return buildPolicy(
          ownerId,
          plan,
          row,
          dailyByOwner.get(ownerId) ?? null,
          now,
        );
      }),
    );
    return {
      ...readMeta(now),
      items,
      nextCursor,
    };
  } catch (error) {
    throw toReadError(error);
  }
}

export async function getQuotaDetail(
  ownerId: string,
  now: Date = new Date(),
): Promise<QuotaDetail> {
  try {
    const account = await getAccount(ownerId);
    if (!account) throw new AppError(ADMIN_ERROR.NOT_FOUND);
    const policy = await getOwnerQuota(account.id, now);
    return { ...readMeta(now), policy };
  } catch (error) {
    throw toReadError(error);
  }
}

export async function setQuotaOverride(
  input: QuotaInput,
  actor: QuotaActor,
): Promise<QuotaResult> {
  if (process.env.ADMIN_WRITES_ENABLED !== "true") {
    throw new AppError(ADMIN_ERROR.FORBIDDEN);
  }
  const ownerId = input.ownerId.toLowerCase();
  try {
    return await withQuotaGuard(ownerId, async (session) => {
      await lockAccess(session);
      const currentActor = await readAccess(actor.actorId, session);
      if (
        !currentActor ||
        currentActor.sessionVersion !== actor.sessionVersion ||
        currentActor.status !== "ACTIVE" ||
        currentActor.role !== "ADMIN"
      ) {
        throw new AppError(AUTH_ERROR.SESSION_REVOKED);
      }
      await assertStaffAccess(actor.actorId, "quotas.manage", session);
      if (actor.actorId.toLowerCase() === ownerId) {
        throw new AppError(ADMIN_ERROR.FORBIDDEN);
      }
      const target = await readAccess(ownerId, session);
      if (!target) throw new AppError(ADMIN_ERROR.NOT_FOUND);
      await resolveQuotaPlan(ownerId, session);

      const ownerObjectId = toOwnerObjectId(ownerId);
      const existing = await findPolicy(ownerObjectId, session);
      const currentRevision =
        typeof existing?.revision === "number" ? existing.revision : 0;
      if (currentRevision !== input.expectedRevision) {
        throw new AppError(ADMIN_ERROR.CONFLICT);
      }
      const beforeLimit =
        typeof existing?.overrideLimit === "number"
          ? existing.overrideLimit
          : null;
      const now = new Date();
      const nextRevision = currentRevision + 1;

      if (existing) {
        const updated = await QuotaPolicyModel.updateOne(
          { _id: ownerObjectId, revision: currentRevision },
          {
            $set: { overrideLimit: input.dailyLimit, updatedAt: now },
            $inc: { revision: 1 },
          },
          { session },
        );
        if (updated.matchedCount !== 1) {
          throw new AppError(ADMIN_ERROR.CONFLICT);
        }
      } else {
        await QuotaPolicyModel.create(
          [
            {
              _id: ownerObjectId,
              overrideLimit: input.dailyLimit,
              revision: nextRevision,
              updatedAt: now,
            },
          ],
          { session },
        );
      }

      const event = await QuotaAuditModel.create(
        [
          {
            _id: randomUUID(),
            occurredAt: now,
            actorId: new mongoose.Types.ObjectId(actor.actorId),
            targetId: ownerObjectId,
            requestId: actor.requestId,
            action:
              input.dailyLimit === null ? "CLEAR_OVERRIDE" : "SET_OVERRIDE",
            reasonCode: input.reasonCode,
            revision: nextRevision,
            before: { overrideLimit: beforeLimit },
            after: { overrideLimit: input.dailyLimit },
          },
        ],
        { session },
      );
      const eventId = String(event[0]._id);
      const policy = await getOwnerQuota(ownerId, now, session);
      return { policy, eventId };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
  }
}
