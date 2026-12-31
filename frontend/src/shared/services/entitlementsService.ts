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

export const entitlementsService = {
  me(signal?: AbortSignal): Promise<EntitlementSummary> {
    return axiosInstance
      .get<EntitlementSummary>(OWNER_PATH, signal ? { signal } : undefined)
      .then((response) => response.data);
  },

  get(id: string, signal?: AbortSignal): Promise<AdminEntitlements> {
    return axiosInstance
      .get<AdminEntitlements>(
        `${ADMIN_USERS_PATH}/${encodeURIComponent(id)}/entitlements`,
        signal ? { signal } : undefined,
      )
      .then((response) => response.data);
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
