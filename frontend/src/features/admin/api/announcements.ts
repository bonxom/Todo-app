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

export type AnnouncementStatus = "DRAFT" | "PUBLISHED" | "WITHDRAWN";
export type AnnouncementAudience = "ALL" | "FREE" | "PRO";
export type AnnouncementActionName = "PUBLISH" | "WITHDRAW";

export type Announcement = {
  id: string;
  revision: number;
  status: AnnouncementStatus;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  startsAt: string;
  endsAt: string;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  withdrawnAt: string | null;
};

export type AnnouncementWrite = {
  title: string;
  body: string;
  audience: AnnouncementAudience;
  startsAt: string;
  endsAt: string;
};

export type AnnouncementUpdateInput = AnnouncementWrite & {
  id: string;
  expectedRevision: number;
};

export type AnnouncementActionInput = {
  action: AnnouncementActionName;
  expectedRevision: number;
};

export type AnnouncementListResponse = {
  items: Announcement[];
  nextCursor: string | null;
};

export type AnnouncementMutationResponse = {
  announcement: Announcement;
  eventId: string;
};

export type AnnouncementMutationInput =
  | {
      kind: "create";
      actor: AdminActor;
      body: AnnouncementWrite;
      signal?: AbortSignal;
    }
  | {
      kind: "update";
      actor: AdminActor;
      body: AnnouncementUpdateInput;
      signal?: AbortSignal;
    }
  | {
      kind: "action";
      actor: AdminActor;
      id: string;
      body: AnnouncementActionInput;
      signal?: AbortSignal;
    };

const ANNOUNCEMENTS_PATH = "/api/admin/announcements";

export const adminAnnouncementsKey = (actor: AdminActor) =>
  Object.freeze([
    ...adminKeys.actor(actor.id, actor.revision),
    "announcements",
  ] as const);

export const announcementsService = {
  list(signal: AbortSignal): Promise<AnnouncementListResponse> {
    return axiosInstance
      .get<AnnouncementListResponse>(ANNOUNCEMENTS_PATH, { signal })
      .then((response) => response.data);
  },

  create(
    body: AnnouncementWrite,
    signal: AbortSignal,
  ): Promise<AnnouncementMutationResponse> {
    return axiosInstance
      .post<AnnouncementMutationResponse>(
        ANNOUNCEMENTS_PATH,
        {
          title: body.title,
          body: body.body,
          audience: body.audience,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
        },
        { signal },
      )
      .then((response) => response.data);
  },

  update(
    body: AnnouncementUpdateInput,
    signal: AbortSignal,
  ): Promise<AnnouncementMutationResponse> {
    return axiosInstance
      .post<AnnouncementMutationResponse>(
        ANNOUNCEMENTS_PATH,
        {
          id: body.id,
          expectedRevision: body.expectedRevision,
          title: body.title,
          body: body.body,
          audience: body.audience,
          startsAt: body.startsAt,
          endsAt: body.endsAt,
        },
        { signal },
      )
      .then((response) => response.data);
  },

  action(
    id: string,
    body: AnnouncementActionInput,
    signal: AbortSignal,
  ): Promise<AnnouncementMutationResponse> {
    return axiosInstance
      .post<AnnouncementMutationResponse>(
        `${ANNOUNCEMENTS_PATH}/${encodeURIComponent(id)}/actions`,
        { action: body.action, expectedRevision: body.expectedRevision },
        { signal },
      )
      .then((response) => response.data);
  },
} as const;

const sessionState = () => {
  const state = useAuthStore.getState();
  return {
    state,
    id: state.user?._id ?? state.user?.id ?? "",
  };
};

export const isActiveAdminActor = (actor: AdminActor): boolean => {
  const { state, id } = sessionState();
  return (
    state.isAuthReady &&
    Boolean(state.token || state.refreshToken) &&
    state.user?.role === "ADMIN" &&
    id === actor.id &&
    state.sessionRevision === actor.revision
  );
};

const isCurrentAdminActor = (actor: AdminActor): boolean => {
  const { state, id } = sessionState();
  return (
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

export const isAnnouncementSessionAbort = (error: unknown): boolean => {
  const candidate = error as { name?: string; code?: string } | null;
  return (
    candidate?.name === "AbortError" ||
    candidate?.name === "CanceledError" ||
    candidate?.code === "ERR_CANCELED"
  );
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

export const useAdminAnnouncements = () => {
  const { actor, enabled } = useAdminAccess();
  return useQuery<AnnouncementListResponse, Error>({
    queryKey: adminAnnouncementsKey(actor),
    queryFn: async ({ signal }) => {
      if (signal.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      const result = await announcementsService.list(signal);
      if (signal.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      return result;
    },
    enabled: enabled && actor.id !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useAnnouncementMutation = (): UseMutationResult<
  AnnouncementMutationResponse,
  Error,
  AnnouncementMutationInput,
  { actor: AdminActor }
> => {
  const queryClient = useQueryClient();
  return useMutation<
    AnnouncementMutationResponse,
    Error,
    AnnouncementMutationInput,
    { actor: AdminActor }
  >({
    retry: false,
    mutationFn: async (variables) => {
      const { actor, signal } = variables;
      if (signal?.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      const requestSignal = signal ?? new AbortController().signal;
      let result: AnnouncementMutationResponse;
      if (variables.kind === "create") {
        result = await announcementsService.create(
          variables.body,
          requestSignal,
        );
      } else if (variables.kind === "update") {
        result = await announcementsService.update(
          variables.body,
          requestSignal,
        );
      } else {
        result = await announcementsService.action(
          variables.id,
          variables.body,
          requestSignal,
        );
      }
      if (signal?.aborted || !isActiveAdminActor(actor)) {
        throw abortError();
      }
      return result;
    },
    onMutate: ({ actor }) => ({ actor }),
    onSuccess: async (_result, _variables, context) => {
      if (!context?.actor || !isCurrentAdminActor(context.actor)) return;
      await queryClient
        .invalidateQueries({
          queryKey: adminAnnouncementsKey(context.actor),
          exact: true,
        })
        .catch(() => undefined);
    },
  });
};

export const announcementErrorStatus = (error: unknown): number | undefined =>
  error instanceof ApiError ? error.status : undefined;

export const announcementErrorCode = (error: unknown): string | undefined =>
  error instanceof ApiError ? error.serverCode : undefined;
