import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
} from "@tanstack/react-query";
import axiosInstance from "@/shared/services/httpClient";
import { ApiError } from "@/shared/services/apiError";
import type { AdminActor } from "@/shared/types/admin";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminKeys } from "./adminKeys";
import { useAdminActor } from "./adminQueries";

export type ControlKey =
  "suggestedReplies.enabled" | "suggestedReplies.maxCount";

export type Rollout =
  | { mode: "ALL" }
  | { mode: "GROUP"; groupCount: number; activeGroups: number[] };

export type ControlRevision = {
  key: ControlKey;
  revision: number;
  value: boolean | number;
  rollout: Rollout;
  createdAt: string;
  actorId: string;
  previousRevision: number | null;
};

export type ControlEntry = {
  key: ControlKey;
  valueType: "BOOLEAN" | "INTEGER";
  allowedValues: Array<boolean | number>;
  unconfiguredDefault: boolean | number;
  safeFallback: boolean | number;
  revision: number;
  value: boolean | number;
  rollout: Rollout;
  source: "DEFAULT" | "DB";
  updatedAt: string | null;
  updatedBy: string | null;
  revisions: ControlRevision[];
};

export type ControlSetWrite = {
  action: "SET";
  key: ControlKey;
  expectedRevision: number;
  value: boolean | number;
  rollout: Rollout;
};

export type ControlRollbackWrite = {
  action: "ROLLBACK";
  key: ControlKey;
  expectedRevision: number;
  targetRevision: number;
};

export type ControlWrite = ControlSetWrite | ControlRollbackWrite;

export type ControlListResponse = { items: ControlEntry[] };
export type ControlWriteResponse = {
  control: ControlEntry;
  eventId: string;
};

const CONTROLS_PATH = "/api/admin/controls";

export const controlsKey = (actor: AdminActor) =>
  Object.freeze([
    ...adminKeys.actor(actor.id, actor.revision),
    "controls",
  ] as const);

export const controlsService = {
  list(signal: AbortSignal): Promise<ControlListResponse> {
    return axiosInstance
      .get<ControlListResponse>(CONTROLS_PATH, { signal })
      .then((response) => response.data);
  },

  write(
    body: ControlWrite,
    signal: AbortSignal,
  ): Promise<ControlWriteResponse> {
    return axiosInstance
      .post<ControlWriteResponse>(CONTROLS_PATH, body, { signal })
      .then((response) => response.data);
  },
} as const;

const sessionActorState = () => {
  const state = useAuthStore.getState();
  return {
    state,
    id: state.user?._id ?? state.user?.id ?? "",
  };
};

export const isActiveAdminActor = (actor: AdminActor): boolean => {
  const { state, id } = sessionActorState();
  return (
    state.isAuthReady &&
    Boolean(state.token || state.refreshToken) &&
    state.user?.role === "ADMIN" &&
    id === actor.id &&
    state.sessionRevision === actor.revision
  );
};

const abortError = (): Error => {
  const error = new Error("Admin session changed");
  error.name = "AbortError";
  return error;
};

const isAbort = (error: unknown): boolean => {
  const candidate = error as {
    name?: string;
    code?: string;
  } | null;
  return (
    candidate?.name === "AbortError" ||
    candidate?.name === "CanceledError" ||
    candidate?.code === "ERR_CANCELED"
  );
};

export const isControlSessionAbort = isAbort;

const useAdminAccess = (): { actor: AdminActor; enabled: boolean } => {
  const actor = useAdminActor();
  const enabled = useAuthStore(
    (state) =>
      state.isAuthReady &&
      Boolean(state.token || state.refreshToken) &&
      state.user?.role === "ADMIN",
  );
  return { actor, enabled: enabled && actor.id !== "" };
};

export const useControls = () => {
  const { actor, enabled } = useAdminAccess();
  return useQuery<ControlListResponse, Error>({
    queryKey: controlsKey(actor),
    queryFn: async ({ signal }) => {
      if (signal.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      const result = await controlsService.list(signal);
      if (signal.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      return result;
    },
    enabled,
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export type ControlWriteVariables = {
  actor: AdminActor;
  body: ControlWrite;
  signal?: AbortSignal;
};

export const useControlWrite = (): UseMutationResult<
  ControlWriteResponse,
  Error,
  ControlWriteVariables,
  { actor: AdminActor }
> => {
  const queryClient = useQueryClient();
  return useMutation<
    ControlWriteResponse,
    Error,
    ControlWriteVariables,
    { actor: AdminActor }
  >({
    retry: false,
    mutationFn: async ({ actor, body, signal }) => {
      if (signal?.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      const result = await controlsService.write(
        body,
        signal ?? new AbortController().signal,
      );
      if (signal?.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      return result;
    },
    onMutate: ({ actor }) => ({ actor }),
    onSuccess: async (_result, _variables, context) => {
      if (!context?.actor) return;
      await queryClient
        .invalidateQueries({ queryKey: controlsKey(context.actor) })
        .catch(() => undefined);
    },
  });
};

export const controlErrorStatus = (error: unknown): number | undefined =>
  error instanceof ApiError ? error.status : undefined;

export const controlErrorCode = (error: unknown): string | undefined =>
  error instanceof ApiError ? error.serverCode : undefined;
