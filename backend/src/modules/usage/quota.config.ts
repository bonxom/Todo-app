import type { ClientSession } from "mongoose";

type QuotaPlan = "FREE" | "PRO";
type QuotaPlanResolver = (
  ownerId: string,
  session?: ClientSession,
) => Promise<QuotaPlan>;

const DEFAULT_FREE_DAILY_OPERATIONS = 50;
const DEFAULT_PRO_DAILY_OPERATIONS = 500;

const getPlanLimit = (name: string, fallback: number): number => {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  return value;
};

const readPlanDefaults = (): { FREE: number; PRO: number } => {
  const FREE = getPlanLimit(
    "PLAN_FREE_AI_OPERATIONS_PER_DAY",
    DEFAULT_FREE_DAILY_OPERATIONS,
  );
  const PRO = getPlanLimit(
    "PLAN_PRO_AI_OPERATIONS_PER_DAY",
    DEFAULT_PRO_DAILY_OPERATIONS,
  );
  if (FREE > PRO) {
    throw new Error(
      "PLAN_FREE_AI_OPERATIONS_PER_DAY must be less than or equal to PLAN_PRO_AI_OPERATIONS_PER_DAY",
    );
  }
  return { FREE, PRO };
};

const resolveFreePlan: QuotaPlanResolver = async () => "FREE";
let quotaPlanResolver: QuotaPlanResolver = resolveFreePlan;

export function getQuotaMode(): "report_only" | "enforce" {
  const raw = process.env.ENTITLEMENTS_ENFORCEMENT;
  if (raw === undefined) return "report_only";
  if (raw === "report_only" || raw === "enforce") return raw;
  throw new Error(
    'ENTITLEMENTS_ENFORCEMENT must be exactly "report_only" or "enforce"',
  );
}

export function getDefaultDailyLimit(plan: "FREE" | "PRO"): number {
  const defaults = readPlanDefaults();
  return plan === "PRO" ? defaults.PRO : defaults.FREE;
}

export function validateQuotaConfig(): void {
  getQuotaMode();
  readPlanDefaults();
}

export function configureQuotaPlanResolver(
  fn: (ownerId: string, session?: ClientSession) => Promise<"FREE" | "PRO">,
): void {
  quotaPlanResolver = fn;
}

export async function resolveQuotaPlan(
  ownerId: string,
  session?: ClientSession,
): Promise<"FREE" | "PRO"> {
  const plan = await quotaPlanResolver(ownerId, session);
  return plan === "PRO" ? "PRO" : "FREE";
}
