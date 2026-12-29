import type { ClientSession } from "mongoose";
import {
  parseEntitlementMode,
  readPlanLimits,
  type EntitlementMode,
  type EntitlementPlan,
} from "../../shared/config/planLimits.js";

type QuotaPlan = EntitlementPlan;
type QuotaPlanResolver = (
  ownerId: string,
  session?: ClientSession,
) => Promise<QuotaPlan>;

const resolveFreePlan: QuotaPlanResolver = async () => "FREE";
let quotaPlanResolver: QuotaPlanResolver = resolveFreePlan;

export function getQuotaMode(): EntitlementMode {
  return parseEntitlementMode();
}

export function getDefaultDailyLimit(plan: QuotaPlan): number {
  const limits = readPlanLimits();
  return plan === "PRO"
    ? limits.aiOperationsPerDay.PRO
    : limits.aiOperationsPerDay.FREE;
}

export function getDefaultStorageLimit(plan: QuotaPlan): number {
  const limits = readPlanLimits();
  return plan === "PRO" ? limits.storageBytes.PRO : limits.storageBytes.FREE;
}

export function validateQuotaConfig(): void {
  readPlanLimits();
}

export function configureQuotaPlanResolver(
  fn: (ownerId: string, session?: ClientSession) => Promise<QuotaPlan>,
): void {
  quotaPlanResolver = fn;
}

export async function resolveQuotaPlan(
  ownerId: string,
  session?: ClientSession,
): Promise<QuotaPlan> {
  const plan = await quotaPlanResolver(ownerId, session);
  return plan === "PRO" ? "PRO" : "FREE";
}
