import axiosInstance from "./httpClient";

export type AccountPlan = "FREE" | "PRO";

export type PlanReason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";

export interface Limits {
  planDefaultAiOperationsPerDay: number;
  overrideLimit: number | null;
  aiOperationsPerDay: number;
  storageBytes: number;
}

export interface Usage {
  aiOperationsToday: number;
  aiRemainingToday: number;
  aiOverLimitToday: boolean;
  storageBytes: number;
  storageOverLimit: boolean;
  dayStart: string;
  resetsAt: string;
}

export interface EntitlementSummary {
  plan: AccountPlan;
  planRevision: number;
  mode: "report_only" | "enforce";
  limits: Limits;
  usage: Usage;
}

export interface PlanEvent {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  action: "SET_PLAN";
  reasonCode: PlanReason;
  requestId: string;
  before: { plan: AccountPlan; planRevision: number };
  after: { plan: AccountPlan; planRevision: number };
}

export interface AdminEntitlements {
  account: {
    id: string;
    email: string;
    plan: AccountPlan;
    planRevision: number;
  };
  mode: "report_only" | "enforce";
  limits: Limits;
  usage: Usage;
  recentPlanEvents: PlanEvent[];
  writesEnabled: boolean;
}

export interface PlanAssignmentInput {
  plan: AccountPlan;
  expectedPlanRevision: number;
  reasonCode: PlanReason;
}

export interface PlanAssignmentResult {
  account: {
    id: string;
    email: string;
    plan: AccountPlan;
    planRevision: number;
  };
  eventId: string;
}

const OWNER_PATH = "/api/entitlements/me";
const ADMIN_USERS_PATH = "/api/admin/users";

const readWritesHeader = (headers: unknown): boolean => {
  if (!headers || typeof headers !== "object") return false;
  const candidate = headers as {
    get?: (name: string) => unknown;
    [key: string]: unknown;
  };
  let value: unknown;
  if (typeof candidate.get === "function") {
    value = candidate.get("x-admin-writes-enabled");
  }
  if (value === undefined) {
    const key = Object.keys(candidate).find(
      (name) => name.toLowerCase() === "x-admin-writes-enabled",
    );
    if (key) value = candidate[key];
  }
  return value === "true";
};

export const entitlementsService = {
  me(signal?: AbortSignal): Promise<EntitlementSummary> {
    return axiosInstance
      .get<EntitlementSummary>(OWNER_PATH, signal ? { signal } : undefined)
      .then((response) => response.data);
  },

  get(id: string, signal?: AbortSignal): Promise<AdminEntitlements> {
    return axiosInstance
      .get<Omit<AdminEntitlements, "writesEnabled">>(
        `${ADMIN_USERS_PATH}/${encodeURIComponent(id)}/entitlements`,
        signal ? { signal } : undefined,
      )
      .then((response) => ({
        ...response.data,
        writesEnabled: readWritesHeader(response.headers),
      }));
  },

  assign(
    id: string,
    input: PlanAssignmentInput,
  ): Promise<PlanAssignmentResult> {
    return axiosInstance
      .put<PlanAssignmentResult>(
        `${ADMIN_USERS_PATH}/${encodeURIComponent(id)}/plan`,
        input,
      )
      .then((response) => response.data);
  },
} as const;
