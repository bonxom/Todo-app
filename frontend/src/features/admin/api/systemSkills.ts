import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from "@tanstack/react-query";
import axiosInstance from "@/shared/services/httpClient";
import { ApiError } from "@/shared/services/apiError";
import type { AdminActor } from "@/shared/types/admin";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminKeys } from "./adminKeys";
import { useAdminActor } from "./adminQueries";

export type SkillActivation = "on_demand" | "always";

export type SkillSummary = {
  id: string;
  description: string;
  activation: SkillActivation;
  enabled: boolean;
  archived: boolean;
  revision: number;
  hasDraft: boolean;
  publishedVersion: string | null;
  publicationId: string | null;
  updatedAt: string;
};

export type SkillDraft = {
  description: string;
  instructions: string;
  activation: SkillActivation;
  revision: number;
};

export type SkillVersionMetadata = {
  version: string;
  publicationId: string;
  description: string;
  activation: SkillActivation;
  sequence: number;
  createdAt: string;
};

export type SkillVersion = SkillVersionMetadata & {
  instructions: string;
};

export type SkillDetail = SkillSummary & {
  draft: SkillDraft | null;
  published: SkillVersion | null;
};

export type SystemSkillListResponse = {
  items: SkillSummary[];
  generation: number;
  writesEnabled: boolean;
};

export type SystemSkillDetailResponse = {
  skill: SkillDetail;
  generation: number;
};

export type SystemSkillVersionsResponse = {
  items: SkillVersionMetadata[];
};

export type SystemSkillVersionResponse = {
  version: SkillVersion;
};

export type SystemSkillMutationResponse = {
  skill: SkillDetail;
  generation: number;
};

export type SystemSkillAction =
  | "DISCARD_DRAFT"
  | "PUBLISH"
  | "ENABLE"
  | "DISABLE"
  | "ARCHIVE"
  | "RESTORE"
  | "ROLLBACK";

export type SystemSkillMutationInput = {
  kind: "create" | "draft" | "action";
  id: string;
  body: Record<string, unknown>;
  signal?: AbortSignal;
};

const SYSTEM_SKILLS_PATH = "/api/admin/system-skills";

export const systemSkillsKey = (actor: AdminActor) =>
  Object.freeze([
    ...adminKeys.actor(actor.id, actor.revision),
    "system-skills",
  ] as const);

export const systemSkillDetailKey = (actor: AdminActor, id: string) =>
  Object.freeze([...systemSkillsKey(actor), "detail", id] as const);

export const systemSkillVersionsKey = (actor: AdminActor, id: string) =>
  Object.freeze([...systemSkillsKey(actor), "versions", id] as const);

export const systemSkillVersionKey = (
  actor: AdminActor,
  id: string,
  version: string,
) => Object.freeze([...systemSkillVersionsKey(actor, id), version] as const);

const skillPath = (id: string): string =>
  `${SYSTEM_SKILLS_PATH}/${encodeURIComponent(id)}`;

export const systemSkillsService = {
  list(signal: AbortSignal): Promise<SystemSkillListResponse> {
    return axiosInstance
      .get<SystemSkillListResponse>(SYSTEM_SKILLS_PATH, { signal })
      .then((response) => response.data);
  },

  detail(id: string, signal: AbortSignal): Promise<SystemSkillDetailResponse> {
    return axiosInstance
      .get<SystemSkillDetailResponse>(skillPath(id), { signal })
      .then((response) => response.data);
  },

  versions(
    id: string,
    signal: AbortSignal,
  ): Promise<SystemSkillVersionsResponse> {
    return axiosInstance
      .get<SystemSkillVersionsResponse>(`${skillPath(id)}/versions`, {
        signal,
      })
      .then((response) => response.data);
  },

  version(
    id: string,
    version: string,
    signal: AbortSignal,
  ): Promise<SystemSkillVersionResponse> {
    return axiosInstance
      .get<SystemSkillVersionResponse>(
        `${skillPath(id)}/versions/${encodeURIComponent(version)}`,
        { signal },
      )
      .then((response) => response.data);
  },

  create(
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<SystemSkillMutationResponse> {
    return axiosInstance
      .post<SystemSkillMutationResponse>(SYSTEM_SKILLS_PATH, body, { signal })
      .then((response) => response.data);
  },

  saveDraft(
    id: string,
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<SystemSkillMutationResponse> {
    return axiosInstance
      .put<SystemSkillMutationResponse>(`${skillPath(id)}/draft`, body, {
        signal,
      })
      .then((response) => response.data);
  },

  action(
    id: string,
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<SystemSkillMutationResponse> {
    return axiosInstance
      .post<SystemSkillMutationResponse>(`${skillPath(id)}/actions`, body, {
        signal,
      })
      .then((response) => response.data);
  },

  mutate(
    input: SystemSkillMutationInput,
    signal: AbortSignal,
  ): Promise<SystemSkillMutationResponse> {
    if (input.kind === "create") {
      return systemSkillsService.create(input.body, signal);
    }
    if (input.kind === "draft") {
      return systemSkillsService.saveDraft(input.id, input.body, signal);
    }
    return systemSkillsService.action(input.id, input.body, signal);
  },
};

const activeAdminActor = (): AdminActor | null => {
  const state = useAuthStore.getState();
  const id = state.user?._id ?? state.user?.id ?? "";
  if (
    !state.isAuthReady ||
    !(state.token || state.refreshToken) ||
    state.user?.role !== "ADMIN" ||
    id === ""
  ) {
    return null;
  }
  return { id, revision: state.sessionRevision };
};

export const isActiveAdminActor = (actor: AdminActor): boolean => {
  const current = activeAdminActor();
  return (
    current !== null &&
    current.id === actor.id &&
    current.revision === actor.revision
  );
};

const abortError = (): Error => {
  const error = new Error("Admin session changed");
  error.name = "AbortError";
  return error;
};

export const isSystemSkillSessionAbort = (error: unknown): boolean => {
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

const fetchForActor = async <T>(
  actor: AdminActor,
  signal: AbortSignal,
  request: (requestSignal: AbortSignal) => Promise<T>,
): Promise<T> => {
  if (signal.aborted || !isActiveAdminActor(actor)) {
    throw abortError();
  }
  const result = await request(signal);
  if (signal.aborted || !isActiveAdminActor(actor)) {
    throw abortError();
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
  return { actor, enabled: enabled && actor.id !== "" };
};

export const useSystemSkills = (): UseQueryResult<
  SystemSkillListResponse,
  Error
> => {
  const { actor, enabled } = useAdminAccess();
  return useQuery<SystemSkillListResponse, Error>({
    queryKey: systemSkillsKey(actor),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        systemSkillsService.list(requestSignal),
      ),
    enabled,
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useSystemSkill = (
  id: string | null,
): UseQueryResult<SystemSkillDetailResponse, Error> => {
  const { actor, enabled } = useAdminAccess();
  const skillId = id ?? "";
  return useQuery<SystemSkillDetailResponse, Error>({
    queryKey: systemSkillDetailKey(actor, skillId),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        systemSkillsService.detail(skillId, requestSignal),
      ),
    enabled: enabled && skillId !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useSkillVersions = (
  id: string | null,
): UseQueryResult<SystemSkillVersionsResponse, Error> => {
  const { actor, enabled } = useAdminAccess();
  const skillId = id ?? "";
  return useQuery<SystemSkillVersionsResponse, Error>({
    queryKey: systemSkillVersionsKey(actor, skillId),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        systemSkillsService.versions(skillId, requestSignal),
      ),
    enabled: enabled && skillId !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useSkillVersion = (
  id: string | null,
  version: string | null,
): UseQueryResult<SystemSkillVersionResponse, Error> => {
  const { actor, enabled } = useAdminAccess();
  const skillId = id ?? "";
  const versionId = version ?? "";
  return useQuery<SystemSkillVersionResponse, Error>({
    queryKey: systemSkillVersionKey(actor, skillId, versionId),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        systemSkillsService.version(skillId, versionId, requestSignal),
      ),
    enabled: enabled && skillId !== "" && versionId !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useSystemSkillMutation = (): UseMutationResult<
  SystemSkillMutationResponse,
  Error,
  SystemSkillMutationInput,
  { actor: AdminActor | null }
> => {
  const queryClient = useQueryClient();
  const actor = useAdminActor();
  return useMutation<
    SystemSkillMutationResponse,
    Error,
    SystemSkillMutationInput,
    { actor: AdminActor | null }
  >({
    mutationKey: ["admin", actor.id, actor.revision, "system-skills"],
    retry: false,
    mutationFn: async (input) => {
      const actorAtStart = activeAdminActor();
      if (!actorAtStart) throw abortError();
      const signal = input.signal ?? new AbortController().signal;
      if (signal.aborted) throw abortError();
      const result = await systemSkillsService.mutate(input, signal);
      if (signal.aborted || !isActiveAdminActor(actorAtStart)) {
        throw abortError();
      }
      return result;
    },
    onMutate: () => ({ actor: activeAdminActor() }),
    onSettled: async (_result, _error, _input, context) => {
      const mutationActor = context?.actor;
      if (!mutationActor || !isActiveAdminActor(mutationActor)) return;
      await queryClient
        .invalidateQueries({ queryKey: systemSkillsKey(mutationActor) })
        .catch(() => undefined);
    },
  });
};

export const systemSkillErrorStatus = (error: unknown): number | undefined =>
  error instanceof ApiError ? error.status : undefined;

export const systemSkillErrorCode = (error: unknown): string | undefined =>
  error instanceof ApiError ? error.serverCode : undefined;

export const systemSkillErrorMessage = (error: unknown): string | undefined =>
  error instanceof Error && error.message ? error.message : undefined;
