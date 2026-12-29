import {
  useMutation,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
} from "@tanstack/react-query";
import { adminService } from "@/shared/services/adminService";
import type {
  Action,
  ActionResult,
  AdminActor,
  Reason,
} from "@/shared/types/admin";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminKeys } from "./adminKeys";

export type { AdminActor } from "@/shared/types/admin";

export interface AdminActionInput {
  action: Action;
  reasonCode: Reason;
  expectedRevision: number;
}

export const readAdminActor = (): AdminActor | null => {
  const state = useAuthStore.getState();
  const user = state.user;
  if (!user || user.role !== "ADMIN") return null;
  const id = user._id ?? user.id;
  if (typeof id !== "string" || id.length === 0) return null;
  return { id, revision: state.sessionRevision };
};

export const isAdminActorCurrent = (actor: AdminActor): boolean => {
  const current = readAdminActor();
  return (
    current !== null &&
    current.id === actor.id &&
    current.revision === actor.revision
  );
};

export const invalidateAdminActor = (
  queryClient: QueryClient,
  actor: AdminActor,
): Promise<void> =>
  queryClient
    .invalidateQueries({ queryKey: adminKeys.actor(actor.id, actor.revision) })
    .then(() => undefined);

/**
 * Reconciliation after an uncertain outcome: reload the actor-scoped detail
 * (via invalidation) and probe the target's recent events before another try.
 */
export const reconcileAdminAction = async (
  queryClient: QueryClient,
  actor: AdminActor,
  targetId: string,
  signal?: AbortSignal,
): Promise<void> => {
  if (!isAdminActorCurrent(actor)) return;
  const invalidation = invalidateAdminActor(queryClient, actor).catch(
    () => undefined,
  );
  let auditRequest: Promise<unknown> = Promise.resolve();
  try {
    auditRequest = Promise.resolve(
      adminService.audit(
        { targetId, limit: 5 },
        signal ?? new AbortController().signal,
      ),
    ).catch(() => undefined);
  } catch {
    // Invalidation still reloads detail recent events when the probe fails.
  }
  await Promise.all([invalidation, auditRequest]);
};

export const submitAdminAction = (
  targetId: string,
  input: AdminActionInput,
  signal?: AbortSignal,
): Promise<ActionResult> =>
  adminService.act(targetId, input, signal ?? new AbortController().signal);

export type AdminActionVariables = AdminActionInput & {
  signal?: AbortSignal;
};

export const useAdminActionMutation = (
  targetId: string,
): UseMutationResult<
  ActionResult,
  Error,
  AdminActionVariables,
  { actor: AdminActor | null }
> => {
  const queryClient = useQueryClient();
  return useMutation<
    ActionResult,
    Error,
    AdminActionVariables,
    { actor: AdminActor | null }
  >({
    retry: false,
    mutationFn: (variables) =>
      submitAdminAction(
        targetId,
        {
          action: variables.action,
          reasonCode: variables.reasonCode,
          expectedRevision: variables.expectedRevision,
        },
        variables.signal,
      ),
    onMutate: () => ({ actor: readAdminActor() }),
    onSuccess: async (_result, _variables, context) => {
      const actor = context?.actor;
      if (!actor || !isAdminActorCurrent(actor)) return;
      await invalidateAdminActor(queryClient, actor).catch(() => undefined);
    },
  });
};
