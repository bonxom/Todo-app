import mongoose from "mongoose";
import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import { ADMIN_ERROR } from "../../shared/errors/definitions/adminErrors.js";
import { AUTH_ERROR } from "../../shared/errors/definitions/authErrors.js";
import { assertStaffAccess } from "../../shared/libs/staffPort.js";
import {
  backfillAccountPlans,
  getPlanAccount,
  lockAccess,
  readAccess,
  updateAccountPlan,
  type PlanAccount,
} from "../users/index.js";
import { lockQuotaGuard } from "../usage/index.js";
import {
  appendPlanEvent,
  ensurePlanEventIndexes,
  listPlanEvents,
  type PlanEvent,
  type PlanReason,
} from "./events.js";

export type AccountPlan = "FREE" | "PRO";
export type { PlanEvent, PlanReason } from "./events.js";

export type PlanActor = {
  actorId: string;
  sessionVersion: number;
  requestId: string;
};

export type PlanInput = {
  plan: AccountPlan;
  expectedPlanRevision: number;
  reasonCode: PlanReason;
};

export type PlanResult = { account: PlanAccount; eventId: string };

const MAX_GUARD_ATTEMPTS = 4;
const transactionOptions = {
  readPreference: "primary" as const,
  writeConcern: { w: "majority" as const },
  maxCommitTimeMS: 2_000,
  timeoutMS: 5_000,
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

export async function resolveAccountPlan(
  id: string,
  session?: ClientSession,
): Promise<AccountPlan> {
  const account = await getPlanAccount(id, session);
  return account?.plan === "PRO" ? "PRO" : "FREE";
}

export async function setAccountPlan(
  actor: PlanActor,
  id: string,
  input: PlanInput,
): Promise<PlanResult> {
  if (process.env.ADMIN_WRITES_ENABLED !== "true") {
    throw new AppError(ADMIN_ERROR.WRITES_DISABLED);
  }
  const normalizedTargetId = id.toLowerCase();
  if (
    !mongoose.isObjectIdOrHexString(normalizedTargetId) ||
    (input.plan !== "FREE" && input.plan !== "PRO") ||
    !Number.isSafeInteger(input.expectedPlanRevision) ||
    input.expectedPlanRevision < 0
  ) {
    throw new AppError(ADMIN_ERROR.INVALID);
  }
  if (actor.actorId.toLowerCase() === normalizedTargetId) {
    throw new AppError(ADMIN_ERROR.FORBIDDEN);
  }

  for (let attempt = 1; ; attempt += 1) {
    const session = await mongoose.startSession();
    let guardDuplicate = false;
    try {
      let result: PlanResult | undefined;
      let completed = false;
      await session.withTransaction(async () => {
        guardDuplicate = false;
        await lockAccess(session);
        try {
          await lockQuotaGuard(normalizedTargetId, session);
        } catch (error) {
          guardDuplicate = isDuplicateKeyError(error);
          throw error;
        }
        const currentActor = await readAccess(actor.actorId, session);
        if (
          !currentActor ||
          currentActor.sessionVersion !== actor.sessionVersion ||
          currentActor.status !== "ACTIVE" ||
          currentActor.role !== "ADMIN"
        ) {
          throw new AppError(AUTH_ERROR.SESSION_REVOKED);
        }
        await assertStaffAccess(actor.actorId, "accounts.managePlans", session);

        const target = await getPlanAccount(normalizedTargetId, session);
        if (!target) throw new AppError(ADMIN_ERROR.NOT_FOUND);
        if (target.planRevision !== input.expectedPlanRevision) {
          throw new AppError(ADMIN_ERROR.CONFLICT);
        }
        if (target.plan === input.plan) {
          throw new AppError(ADMIN_ERROR.CONFLICT);
        }
        const updated = await updateAccountPlan(
          normalizedTargetId,
          input.plan,
          input.expectedPlanRevision,
          session,
        );
        if (!updated) throw new AppError(ADMIN_ERROR.CONFLICT);

        const occurredAt = new Date();
        const eventId = await appendPlanEvent(
          {
            occurredAt,
            actorId: actor.actorId,
            targetId: normalizedTargetId,
            requestId: actor.requestId,
            reasonCode: input.reasonCode,
            before: {
              plan: target.plan,
              planRevision: target.planRevision,
            },
            after: {
              plan: updated.plan,
              planRevision: updated.planRevision,
            },
          },
          session,
        );
        result = { account: updated, eventId };
        completed = true;
      }, transactionOptions);
      if (!completed || !result) {
        throw new Error("Plan transaction did not complete");
      }
      return result;
    } catch (error) {
      if (guardDuplicate && attempt < MAX_GUARD_ATTEMPTS) continue;
      if (error instanceof AppError) throw error;
      throw new AppError(ADMIN_ERROR.UNAVAILABLE, { cause: error });
    } finally {
      await session.endSession();
    }
  }
}

export { listPlanEvents };

export async function migrateAccountEntitlements(): Promise<{
  plans: number;
  revisions: number;
  unknown: number;
}> {
  await ensurePlanEventIndexes();
  return backfillAccountPlans();
}

export type { PlanAccount };
