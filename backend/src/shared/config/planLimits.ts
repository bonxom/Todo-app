export type EntitlementPlan = "FREE" | "PRO";
export type EntitlementMode = "report_only" | "enforce";

export interface PlanLimits {
  mode: EntitlementMode;
  aiOperationsPerDay: { FREE: number; PRO: number };
  storageBytes: { FREE: number; PRO: number };
}

const DEFAULTS = {
  ai: { FREE: 50, PRO: 500 },
  storage: { FREE: 100_000_000, PRO: 5_000_000_000 },
} as const;

const parsePositiveSafeInteger = (
  name: string,
  raw: string | undefined,
  fallback: number,
): number => {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive safe integer`);
  }
  return value;
};

const parsePair = (
  env: NodeJS.ProcessEnv,
  freeName: string,
  proName: string,
  defaults: { FREE: number; PRO: number },
): { FREE: number; PRO: number } => {
  const free = parsePositiveSafeInteger(freeName, env[freeName], defaults.FREE);
  const pro = parsePositiveSafeInteger(proName, env[proName], defaults.PRO);
  if (free > pro) {
    throw new Error(`${freeName} must be less than or equal to ${proName}`);
  }
  return { FREE: free, PRO: pro };
};

export const parseEntitlementMode = (
  env: NodeJS.ProcessEnv = process.env,
): EntitlementMode => {
  const raw = env.ENTITLEMENTS_ENFORCEMENT;
  if (raw === undefined) return "report_only";
  if (raw === "report_only" || raw === "enforce") return raw;
  throw new Error(
    'ENTITLEMENTS_ENFORCEMENT must be exactly "report_only" or "enforce"',
  );
};

export const readPlanLimits = (
  env: NodeJS.ProcessEnv = process.env,
): PlanLimits => ({
  mode: parseEntitlementMode(env),
  aiOperationsPerDay: parsePair(
    env,
    "PLAN_FREE_AI_OPERATIONS_PER_DAY",
    "PLAN_PRO_AI_OPERATIONS_PER_DAY",
    DEFAULTS.ai,
  ),
  storageBytes: parsePair(
    env,
    "PLAN_FREE_STORAGE_BYTES",
    "PLAN_PRO_STORAGE_BYTES",
    DEFAULTS.storage,
  ),
});

export const validatePlanLimits = (
  env: NodeJS.ProcessEnv = process.env,
): void => {
  readPlanLimits(env);
};
