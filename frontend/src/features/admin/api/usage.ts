import {
  useMutation,
  useQuery,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import axiosInstance from "@/shared/services/httpClient";
import type { AdminActor, Reason } from "@/shared/types/admin";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminKeys } from "./adminKeys";
import { useAdminActor } from "./adminQueries";

export type UsageFeature = "agent" | "vision" | "chat" | "generate_tasks";
export type UsageGroupBy = "owner" | "model" | "feature";

export interface UsageMetrics {
  operations: number;
  attempts: number;
  outcomes: {
    success: number;
    error: number;
    cancelled: number;
    pending: number;
    unknown: number;
  };
  latency: {
    known: number;
    totalMs: number;
    averageMs: number | null;
    maxMs: number | null;
  };
  inputTokens: { known: number; unknown: number };
  outputTokens: { known: number; unknown: number };
  estimatedCost: {
    currency: "USD";
    microUsd: number | null;
    unknownAttempts: number;
  };
}

export interface UsageReport {
  asOf: string;
  from: string;
  before: string;
  currency: "USD";
  precision: 6;
  groupBy: UsageGroupBy;
  totals: UsageMetrics;
  days: (UsageMetrics & { date: string })[];
  rows: (UsageMetrics & { key: string })[];
  nextCursor: string | null;
}

export interface UsageFilters {
  from?: string;
  before?: string;
  ownerId?: string;
  feature?: UsageFeature;
  model?: string;
  groupBy?: UsageGroupBy;
  cursor?: string;
  limit?: number;
}

export interface QuotaPolicy {
  ownerId: string;
  plan: "FREE" | "PRO";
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
}

export interface QuotaMeta {
  asOf: string;
  mode: "report_only" | "enforce";
  writesEnabled: boolean;
  planDefaults: { FREE: number; PRO: number };
}

export interface QuotaDetail extends QuotaMeta {
  policy: QuotaPolicy;
}

export interface QuotaInput {
  ownerId: string;
  dailyLimit: number | null;
  expectedRevision: number;
  reasonCode: Reason;
}

export interface QuotaResult {
  policy: QuotaPolicy;
  eventId: string;
}

const QUOTA_PATH = "/api/admin/quota";
const USAGE_PATH = "/api/admin/usage";

const canonical = (
  value: Record<string, unknown>,
): Readonly<Record<string, unknown>> =>
  Object.freeze(
    Object.keys(value)
      .filter((key) => value[key] !== undefined && value[key] !== "")
      .sort()
      .reduce<Record<string, unknown>>((result, key) => {
        result[key] = value[key];
        return result;
      }, {}),
  );

export const usageKeys = Object.freeze({
  report: (actor: AdminActor, filters: UsageFilters) =>
    Object.freeze([
      ...adminKeys.actor(actor.id, actor.revision),
      "usage",
      "report",
      canonical(filters as Record<string, unknown>),
    ] as const),

  quota: (actor: AdminActor, ownerId: string) =>
    Object.freeze([
      ...adminKeys.actor(actor.id, actor.revision),
      "usage",
      "quota",
      ownerId,
    ] as const),
});

export const usageService = {
  report(filters: UsageFilters, signal: AbortSignal): Promise<UsageReport> {
    return axiosInstance
      .get<UsageReport>(USAGE_PATH, { params: filters, signal })
      .then((response) => response.data);
  },

  quota(ownerId: string, signal: AbortSignal): Promise<QuotaDetail> {
    return axiosInstance
      .get<QuotaDetail>(QUOTA_PATH, { params: { ownerId }, signal })
      .then((response) => response.data);
  },

  updateQuota(input: QuotaInput, signal: AbortSignal): Promise<QuotaResult> {
    return axiosInstance
      .put<QuotaResult>(QUOTA_PATH, input, { signal })
      .then((response) => response.data);
  },
};

const isActiveAdminActor = (actor: AdminActor): boolean => {
  const state = useAuthStore.getState();
  const currentId = state.user?._id ?? state.user?.id ?? "";
  return (
    state.isAuthReady &&
    Boolean(state.token || state.refreshToken) &&
    state.user?.role === "ADMIN" &&
    currentId === actor.id &&
    state.sessionRevision === actor.revision
  );
};

const fetchForActor = async <T>(
  actor: AdminActor,
  signal: AbortSignal,
  request: (requestSignal: AbortSignal) => Promise<T>,
): Promise<T> => {
  if (signal.aborted || !isActiveAdminActor(actor)) {
    const error = new Error("Admin session changed");
    error.name = "AbortError";
    throw error;
  }
  const result = await request(signal);
  if (signal.aborted || !isActiveAdminActor(actor)) {
    const error = new Error("Admin session changed");
    error.name = "AbortError";
    throw error;
  }
  return result;
};

const useAdminAccess = (): { actor: AdminActor; enabled: boolean } => {
  const actor = useAdminActor();
  const enabled = useAuthStore(
    (state) =>
      state.isAuthReady &&
      Boolean(state.token || state.refreshToken) &&
      state.user?.role === "ADMIN" &&
      Boolean(state.user?._id ?? state.user?.id),
  );
  return { actor, enabled };
};

export const useUsageReport = (
  filters: UsageFilters,
): UseQueryResult<UsageReport, Error> => {
  const { actor, enabled } = useAdminAccess();
  return useQuery<UsageReport, Error>({
    queryKey: usageKeys.report(actor, filters),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        usageService.report(filters, requestSignal),
      ),
    enabled: enabled && actor.id !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useQuotaDetail = (
  ownerId: string,
): UseQueryResult<QuotaDetail, Error> => {
  const { actor, enabled } = useAdminAccess();
  return useQuery<QuotaDetail, Error>({
    queryKey: usageKeys.quota(actor, ownerId),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        usageService.quota(ownerId, requestSignal),
      ),
    enabled: enabled && actor.id !== "" && ownerId !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export interface QuotaMutationVariables {
  input: QuotaInput;
  signal?: AbortSignal;
}

export const useQuotaMutation = (): UseMutationResult<
  QuotaResult,
  Error,
  QuotaMutationVariables
> => {
  return useMutation<QuotaResult, Error, QuotaMutationVariables>({
    mutationKey: ["admin", "quota"],
    retry: false,
    mutationFn: (variables) =>
      usageService.updateQuota(
        variables.input,
        variables.signal ?? new AbortController().signal,
      ),
  });
};
