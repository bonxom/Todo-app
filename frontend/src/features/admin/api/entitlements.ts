import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import { entitlementsService } from "@/shared/services/entitlementsService";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminKeys } from "./adminKeys";
import { useAdminActor } from "./adminQueries";

export type {
  AccountPlan,
  AdminEntitlements,
  EntitlementSummary,
  PlanAssignmentInput,
  PlanAssignmentResult,
  PlanEvent,
  PlanReason,
} from "@/shared/services/entitlementsService";
export { entitlementsService } from "@/shared/services/entitlementsService";

import type {
  AdminEntitlements,
  PlanAssignmentInput,
  PlanAssignmentResult,
} from "@/shared/services/entitlementsService";

export const entitlementsKeys = Object.freeze({
  detail: (id: string, revision: number, accountId: string) =>
    Object.freeze([
      ...adminKeys.actor(id, revision),
      "entitlements",
      accountId,
    ] as const),
});

const isActiveAdminActor = (actor: {
  id: string;
  revision: number;
}): boolean => {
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
  actor: { id: string; revision: number },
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

export const useAdminEntitlements = (
  accountId: string,
  options: { enabled?: boolean } = {},
): UseQueryResult<AdminEntitlements, Error> => {
  const actor = useAdminActor();
  const enabled = useAuthStore(
    (state) =>
      state.isAuthReady &&
      Boolean(state.token || state.refreshToken) &&
      state.user?.role === "ADMIN" &&
      Boolean(state.user?._id ?? state.user?.id),
  );
  return useQuery<AdminEntitlements, Error>({
    queryKey: entitlementsKeys.detail(actor.id, actor.revision, accountId),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        entitlementsService.get(accountId, requestSignal),
      ),
    enabled:
      (options.enabled ?? true) &&
      enabled &&
      actor.id !== "" &&
      accountId !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
  });
};

export interface AssignPlanVariables {
  id: string;
  input: PlanAssignmentInput;
}

export const useAssignPlanMutation = (): UseMutationResult<
  PlanAssignmentResult,
  Error,
  AssignPlanVariables
> => {
  const queryClient = useQueryClient();
  const actor = useAdminActor();
  return useMutation<PlanAssignmentResult, Error, AssignPlanVariables>({
    mutationKey: ["admin", "plan", actor.id, actor.revision],
    retry: false,
    mutationFn: (variables) =>
      entitlementsService.assign(variables.id, variables.input),
    onSuccess: async () => {
      await queryClient
        .invalidateQueries({
          queryKey: adminKeys.actor(actor.id, actor.revision),
        })
        .catch(() => undefined);
    },
  });
};
