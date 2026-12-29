import type { ClientSession } from "mongoose";
import { AppError } from "../../shared/errors/AppError.js";
import type { ErrorDefinition } from "../../shared/errors/ErrorDefinition.js";
import { getPlanAccount, type PlanAccount } from "../users/index.js";
import {
  getDefaultDailyLimit,
  getDefaultStorageLimit,
  getOwnerQuota,
  getQuotaMode,
} from "../usage/index.js";
import { sumAttachmentBytes } from "../attachments/index.js";
import {
  listPlanEvents,
  type AccountPlan,
  type PlanEvent,
} from "./accountPlan.js";

export type { AccountPlan, PlanEvent } from "./accountPlan.js";

export type EntitlementMode = "report_only" | "enforce";

export type Limits = {
  planDefaultAiOperationsPerDay: number;
  overrideLimit: number | null;
  aiOperationsPerDay: number;
  storageBytes: number;
};

export type Usage = {
  aiOperationsToday: number;
  aiRemainingToday: number;
  aiOverLimitToday: boolean;
  storageBytes: number;
  storageOverLimit: boolean;
  dayStart: string;
  resetsAt: string;
};

export type EntitlementSummary = {
  plan: AccountPlan;
  planRevision: number;
  mode: EntitlementMode;
  limits: Limits;
  usage: Usage;
};

export type AdminEntitlements = {
  account: {
    id: string;
    email: string;
    plan: AccountPlan;
    planRevision: number;
  };
  mode: EntitlementMode;
  limits: Limits;
  usage: Usage;
  recentPlanEvents: PlanEvent[];
};

const ENTITLEMENTS_UNAVAILABLE: ErrorDefinition = {
  code: "ENTITLEMENTS_UNAVAILABLE",
  message: "Entitlements are temporarily unavailable",
  statusCode: 503,
};

const toUnavailable = (error: unknown): AppError => {
  if (error instanceof AppError && error.statusCode >= 500) return error;
  return new AppError(ENTITLEMENTS_UNAVAILABLE, { cause: error });
};

const utcBoundaries = (now: Date): { dayStart: string; resetsAt: string } => {
  const start = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  return {
    dayStart: new Date(start).toISOString(),
    resetsAt: new Date(start + 86_400_000).toISOString(),
  };
};

const buildSummary = async (
  account: PlanAccount,
  now: Date,
): Promise<EntitlementSummary> => {
  const [quota, storageBytes] = await Promise.all([
    getOwnerQuota(account.id, now),
    sumAttachmentBytes(account.id),
  ]);
  const planDefaultAiOperationsPerDay = getDefaultDailyLimit(account.plan);
  const overrideLimit =
    typeof quota.overrideLimit === "number" ? quota.overrideLimit : null;
  const aiOperationsPerDay = overrideLimit ?? planDefaultAiOperationsPerDay;
  const storageLimit = getDefaultStorageLimit(account.plan);
  const aiOperationsToday =
    typeof quota.today.used === "number" ? quota.today.used : 0;
  const { dayStart, resetsAt } = utcBoundaries(now);
  return {
    plan: account.plan,
    planRevision: account.planRevision,
    mode: getQuotaMode(),
    limits: {
      planDefaultAiOperationsPerDay,
      overrideLimit,
      aiOperationsPerDay,
      storageBytes: storageLimit,
    },
    usage: {
      aiOperationsToday,
      aiRemainingToday: Math.max(0, aiOperationsPerDay - aiOperationsToday),
      aiOverLimitToday: aiOperationsToday > aiOperationsPerDay,
      storageBytes,
      storageOverLimit: storageBytes > storageLimit,
      dayStart,
      resetsAt,
    },
  };
};

export type StorageLimit = {
  plan: AccountPlan;
  limitBytes: number;
};

export async function resolveStorageLimit(
  id: string,
  session: ClientSession,
): Promise<StorageLimit> {
  const account = await getPlanAccount(id, session);
  if (!account) throw new AppError(ENTITLEMENTS_UNAVAILABLE);
  const plan: AccountPlan = account.plan === "PRO" ? "PRO" : "FREE";
  return { plan, limitBytes: getDefaultStorageLimit(plan) };
}

export async function getOwnerEntitlements(
  id: string,
): Promise<EntitlementSummary> {
  try {
    const account = await getPlanAccount(id);
    if (!account) throw new AppError(ENTITLEMENTS_UNAVAILABLE);
    return await buildSummary(account, new Date());
  } catch (error) {
    throw toUnavailable(error);
  }
}

export async function getAdminEntitlements(
  id: string,
): Promise<AdminEntitlements | null> {
  try {
    const account = await getPlanAccount(id);
    if (!account) return null;
    const now = new Date();
    const [summary, recentPlanEvents] = await Promise.all([
      buildSummary(account, now),
      listPlanEvents(account.id),
    ]);
    return {
      account: {
        id: account.id,
        email: account.email,
        plan: account.plan,
        planRevision: account.planRevision,
      },
      mode: summary.mode,
      limits: summary.limits,
      usage: summary.usage,
      recentPlanEvents,
    };
  } catch (error) {
    throw toUnavailable(error);
  }
}
