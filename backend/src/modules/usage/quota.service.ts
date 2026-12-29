import mongoose from "mongoose";
import type { UsageGroup } from "../../shared/libs/usagePort.js";
import { AppError } from "../../shared/errors/AppError.js";
import { AI_QUOTA_ERROR } from "../../shared/errors/definitions/quotaErrors.js";
import {
  getDefaultDailyLimit,
  getQuotaMode,
  resolveQuotaPlan,
} from "./quota.config.js";
import { withQuotaGuard } from "./quotaGuard.js";
import {
  QuotaGuard,
  QuotaPolicy,
  QuotaDaily,
  QuotaReservation,
} from "./quota.model.js";

const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

type QuotaMode = "report_only" | "enforce";
type ReservationStatus = "reserved" | "consumed" | "released" | "denied";

class MissingClaimError extends Error {}

function currentMode(): QuotaMode {
  try {
    return getQuotaMode();
  } catch {
    throw new AppError(AI_QUOTA_ERROR.UNAVAILABLE);
  }
}

function ownerObjectId(ownerId: string): mongoose.Types.ObjectId {
  return new mongoose.Types.ObjectId(ownerId);
}

function claimKey(ownerId: string, groupId: string): string {
  return `${ownerId}:${groupId}`;
}

function dailyKey(ownerId: string, day: string): string {
  return `${ownerId}:${day}`;
}

async function updateDaily(
  ownerId: string,
  day: string,
  now: Date,
  session: mongoose.ClientSession,
  changes: { used: number; wouldDeny: number },
): Promise<void> {
  const [year, month, date] = day.split("-").map(Number);
  const expiresAt = new Date(Date.UTC(year, month - 1, date) + RETENTION_MS);
  await QuotaDaily.updateOne(
    { _id: dailyKey(ownerId, day) },
    {
      $inc: changes,
      $set: { updatedAt: now, expiresAt },
      $setOnInsert: { ownerId: ownerObjectId(ownerId), day },
    },
    { upsert: true, session },
  );
}

async function writeClaim(
  ownerId: string,
  groupId: string,
  day: string,
  status: ReservationStatus,
  now: Date,
  session: mongoose.ClientSession,
): Promise<void> {
  await QuotaReservation.updateOne(
    { _id: claimKey(ownerId, groupId) },
    {
      $set: {
        ownerId: ownerObjectId(ownerId),
        groupId,
        day,
        status,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + RETENTION_MS),
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true, session },
  );
}

export async function reserveOperation(
  group: UsageGroup,
): Promise<{ allowed: boolean }> {
  const mode = currentMode();
  try {
    const ownerId = ownerObjectId(group.ownerId).toHexString();
    const { groupId } = group;
    const day = group.groupStartedAt.toISOString().slice(0, 10);
    const claimId = claimKey(ownerId, groupId);

    return await withQuotaGuard(ownerId, async (session) => {
      const now = new Date();
      const policy = await QuotaPolicy.findOne({
        _id: ownerObjectId(ownerId),
      })
        .session(session)
        .lean();
      const claim = await QuotaReservation.findOne({ _id: claimId })
        .session(session)
        .lean();
      const daily = await QuotaDaily.findOne({
        _id: dailyKey(ownerId, day),
      })
        .session(session)
        .lean();

      const existingStatus = claim?.status as ReservationStatus | undefined;
      if (existingStatus === "reserved" || existingStatus === "consumed") {
        return { allowed: true };
      }
      if (existingStatus === "denied") {
        if (mode === "enforce") return { allowed: false };
        await updateDaily(ownerId, day, now, session, {
          used: 1,
          wouldDeny: 0,
        });
        await writeClaim(ownerId, groupId, day, "reserved", now, session);
        return { allowed: true };
      }

      const plan = await resolveQuotaPlan(ownerId, session);
      const planDefault = getDefaultDailyLimit(plan);
      const override = policy?.overrideLimit;
      const limit =
        (typeof override === "number" &&
        Number.isSafeInteger(override) &&
        override >= 0
          ? override
          : null) ?? planDefault;
      const used = daily?.used ?? 0;

      if (mode === "enforce" && used >= limit) {
        const [year, month, date] = day.split("-").map(Number);
        await QuotaDaily.updateOne(
          { _id: dailyKey(ownerId, day) },
          {
            $setOnInsert: {
              ownerId: ownerObjectId(ownerId),
              day,
              used: 0,
              wouldDeny: 0,
              updatedAt: now,
              expiresAt: new Date(
                Date.UTC(year, month - 1, date) + RETENTION_MS,
              ),
            },
          },
          { upsert: true, session },
        );
        await writeClaim(ownerId, groupId, day, "denied", now, session);
        return { allowed: false };
      }

      const wouldDeny = mode === "report_only" && used >= limit ? 1 : 0;
      await updateDaily(ownerId, day, now, session, {
        used: 1,
        wouldDeny,
      });
      await writeClaim(ownerId, groupId, day, "reserved", now, session);
      return { allowed: true };
    });
  } catch {
    if (mode === "enforce") {
      throw new AppError(AI_QUOTA_ERROR.UNAVAILABLE);
    }
    console.warn("AI quota reservation unavailable");
    return { allowed: true };
  }
}

export async function settleOperation(group: UsageGroup): Promise<void> {
  const mode = currentMode();
  try {
    const ownerId = ownerObjectId(group.ownerId).toHexString();
    const claimId = claimKey(ownerId, group.groupId);

    const [guard, existing] = await Promise.all([
      QuotaGuard.exists({ _id: ownerObjectId(ownerId) }),
      QuotaReservation.exists({ _id: claimId }),
    ]);
    if (!guard || !existing) throw new MissingClaimError();

    await withQuotaGuard(ownerId, async (session) => {
      const claim = await QuotaReservation.findOne({ _id: claimId })
        .session(session)
        .lean();
      if (!claim) throw new MissingClaimError();
      if (claim.status === "consumed") return;
      if (claim.status !== "reserved") throw new MissingClaimError();
      const now = new Date();
      const result = await QuotaReservation.updateOne(
        { _id: claimId, status: "reserved" },
        {
          $set: {
            status: "consumed",
            updatedAt: now,
            expiresAt: new Date(now.getTime() + RETENTION_MS),
          },
        },
        { session },
      );
      if (result.matchedCount !== 1) throw new MissingClaimError();
    });
  } catch (error) {
    if (error instanceof MissingClaimError && mode !== "enforce") {
      console.warn("AI quota settlement unavailable");
      return;
    }
    if (mode === "enforce") {
      throw new AppError(AI_QUOTA_ERROR.UNAVAILABLE);
    }
    console.warn("AI quota settlement unavailable");
  }
}

export async function releaseOperation(group: UsageGroup): Promise<void> {
  const mode = currentMode();
  try {
    const ownerId = ownerObjectId(group.ownerId).toHexString();
    const claimId = claimKey(ownerId, group.groupId);

    const [guard, existing] = await Promise.all([
      QuotaGuard.exists({ _id: ownerObjectId(ownerId) }),
      QuotaReservation.exists({ _id: claimId }),
    ]);
    if (!guard || !existing) return;

    await withQuotaGuard(ownerId, async (session) => {
      const claim = await QuotaReservation.findOne({ _id: claimId })
        .session(session)
        .lean();
      if (!claim) throw new MissingClaimError();
      if (claim.status !== "reserved") return;
      const now = new Date();
      const result = await QuotaReservation.updateOne(
        { _id: claimId, status: "reserved" },
        { $set: { status: "released", updatedAt: now } },
        { session },
      );
      if (result.matchedCount !== 1) throw new MissingClaimError();
      await QuotaDaily.updateOne(
        { _id: dailyKey(ownerId, claim.day), used: { $gt: 0 } },
        { $inc: { used: -1 }, $set: { updatedAt: now } },
        { session },
      );
    });
  } catch (error) {
    if (error instanceof MissingClaimError) return;
    if (mode === "enforce") {
      throw new AppError(AI_QUOTA_ERROR.UNAVAILABLE);
    }
    console.warn("AI quota release unavailable");
  }
}
