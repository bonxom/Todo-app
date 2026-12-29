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
import type { StaffCapability } from "./capabilities";

export type { StaffCapability } from "./capabilities";

export type StaffSummary = {
  id: string;
  name: string;
  email: string;
  role: "ADMIN";
  status: "ACTIVE" | "SUSPENDED";
  recovery: boolean;
  capabilities: StaffCapability[];
  revision: number;
};

export type StaffReason =
  "SUPPORT_REQUEST" | "SECURITY" | "POLICY" | "STAFF_CHANGE" | "CORRECTION";

export type StaffEvent = {
  id: string;
  occurredAt: string;
  actorId: string;
  targetId: string;
  requestId: string;
  operation: "RECOVERY_BOOTSTRAP" | "GRANTS_SET" | "GRANTS_CLEARED";
  reasonCode: StaffReason | null;
  beforeCapabilities: StaffCapability[];
  afterCapabilities: StaffCapability[];
  beforeRevision: number;
  afterRevision: number;
};

export type StaffGrantsInput = {
  capabilities: StaffCapability[];
  expectedRevision: number;
  reasonCode: StaffReason;
};

export type StaffFilters = {
  q?: string;
  status?: "ACTIVE" | "SUSPENDED";
  cursor?: string;
  limit?: number;
};

export type StaffEventFilters = {
  cursor?: string;
  limit?: number;
  actorId?: string;
  operation?: StaffEvent["operation"];
  from?: string;
  before?: string;
};

export type StaffListResponse = {
  items: StaffSummary[];
  nextCursor: string | null;
  writesEnabled: boolean;
};

export type StaffDetailResponse = {
  staff: StaffSummary;
  recentEvents: StaffEvent[];
};

export type StaffEventsResponse = {
  items: StaffEvent[];
  nextCursor: string | null;
};

export type StaffGrantResult = {
  staff: StaffSummary;
  eventId: string;
};

const STAFF_PATH = "/api/admin/staff";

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

export const staffKeys = Object.freeze({
  root: (actor: AdminActor) =>
    Object.freeze([
      ...adminKeys.actor(actor.id, actor.revision),
      "staff",
    ] as const),
  list: (actor: AdminActor, filters: StaffFilters) =>
    Object.freeze([
      ...staffKeys.root(actor),
      "list",
      canonical(filters as Record<string, unknown>),
    ] as const),
  detail: (actor: AdminActor, id: string) =>
    Object.freeze([...staffKeys.root(actor), "detail", id] as const),
  events: (actor: AdminActor, id: string, filters: StaffEventFilters) =>
    Object.freeze([
      ...staffKeys.root(actor),
      "events",
      id,
      canonical(filters as Record<string, unknown>),
    ] as const),
});

const readWritesHeader = (headers: unknown): boolean => {
  if (!headers || typeof headers !== "object") return false;
  let value: unknown;
  const candidate = headers as {
    get?: (name: string) => unknown;
    [key: string]: unknown;
  };
  if (typeof candidate.get === "function") {
    value = candidate.get("x-admin-writes-enabled");
  }
  if (value === undefined) {
    const key = Object.keys(candidate).find(
      (name) => name.toLowerCase() === "x-admin-writes-enabled",
    );
    if (key) value = candidate[key];
  }
  return (
    value === "true" ||
    value === true ||
    (Array.isArray(value) &&
      value.some((item) => item === "true" || item === true))
  );
};

export const staffService = {
  list(filters: StaffFilters, signal: AbortSignal): Promise<StaffListResponse> {
    return axiosInstance
      .get<Omit<StaffListResponse, "writesEnabled">>(STAFF_PATH, {
        params: filters,
        signal,
      })
      .then((response) => ({
        ...response.data,
        writesEnabled: readWritesHeader(response.headers),
      }));
  },

  detail(id: string, signal: AbortSignal): Promise<StaffDetailResponse> {
    return axiosInstance
      .get<StaffDetailResponse>(`${STAFF_PATH}/${encodeURIComponent(id)}`, {
        signal,
      })
      .then((response) => response.data);
  },

  events(
    id: string,
    filters: StaffEventFilters,
    signal: AbortSignal,
  ): Promise<StaffEventsResponse> {
    return axiosInstance
      .get<StaffEventsResponse>(
        `${STAFF_PATH}/${encodeURIComponent(id)}/events`,
        { params: filters, signal },
      )
      .then((response) => response.data);
  },

  setGrants(
    id: string,
    input: StaffGrantsInput,
    signal: AbortSignal,
  ): Promise<StaffGrantResult> {
    return axiosInstance
      .post<StaffGrantResult>(
        `${STAFF_PATH}/${encodeURIComponent(id)}/grants`,
        input,
        { signal },
      )
      .then((response) => response.data);
  },
} as const;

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

const isActiveStaffActor = (actor: AdminActor): boolean => {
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

export const isStaffSessionAbort = (error: unknown): boolean => {
  const candidate = error as { name?: string; code?: string } | null;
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
  if (signal.aborted || !isActiveStaffActor(actor)) throw abortError();
  const result = await request(signal);
  if (signal.aborted || !isActiveStaffActor(actor)) throw abortError();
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

export const useStaff = (
  filters: StaffFilters = {},
): UseQueryResult<StaffListResponse, Error> => {
  const { actor, enabled } = useAdminAccess();
  return useQuery<StaffListResponse, Error>({
    queryKey: staffKeys.list(actor, filters),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        staffService.list(filters, requestSignal),
      ),
    enabled,
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useStaffDetail = (
  id: string | null,
): UseQueryResult<StaffDetailResponse, Error> => {
  const { actor, enabled } = useAdminAccess();
  const staffId = id ?? "";
  return useQuery<StaffDetailResponse, Error>({
    queryKey: staffKeys.detail(actor, staffId),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        staffService.detail(staffId, requestSignal),
      ),
    enabled: enabled && staffId !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export const useStaffEvents = (
  id: string | null,
  filters: StaffEventFilters = {},
): UseQueryResult<StaffEventsResponse, Error> => {
  const { actor, enabled } = useAdminAccess();
  const staffId = id ?? "";
  return useQuery<StaffEventsResponse, Error>({
    queryKey: staffKeys.events(actor, staffId, filters),
    queryFn: ({ signal }) =>
      fetchForActor(actor, signal, (requestSignal) =>
        staffService.events(staffId, filters, requestSignal),
      ),
    enabled: enabled && staffId !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
  });
};

export type StaffGrantsVariables = {
  id: string;
  input: StaffGrantsInput;
  signal?: AbortSignal;
};

export const useSetGrants = (): UseMutationResult<
  StaffGrantResult,
  Error,
  StaffGrantsVariables,
  { actor: AdminActor | null }
> => {
  const queryClient = useQueryClient();
  return useMutation<
    StaffGrantResult,
    Error,
    StaffGrantsVariables,
    { actor: AdminActor | null }
  >({
    mutationKey: ["admin", "staff", "grants"],
    retry: false,
    mutationFn: async ({ id, input, signal }) => {
      if (!activeAdminActor()) throw abortError();
      const result = await staffService.setGrants(
        id,
        input,
        signal ?? new AbortController().signal,
      );
      if (!isActiveStaffActor(activeAdminActor() ?? { id: "", revision: -1 })) {
        throw abortError();
      }
      return result;
    },
    onMutate: () => ({ actor: activeAdminActor() }),
    onSuccess: async (_result, _variables, context) => {
      const actor = context?.actor;
      if (!actor || !isActiveStaffActor(actor)) return;
      await queryClient
        .invalidateQueries({
          queryKey: adminKeys.actor(actor.id, actor.revision),
        })
        .catch(() => undefined);
    },
    onError: async (error, _variables, context) => {
      const actor = context?.actor;
      if (!actor || !(error instanceof ApiError) || error.status !== 403) {
        return;
      }
      await queryClient
        .invalidateQueries({
          queryKey: adminKeys.actor(actor.id, actor.revision),
        })
        .catch(() => undefined);
    },
  });
};

export const staffErrorStatus = (error: unknown): number | undefined =>
  error instanceof ApiError ? error.status : undefined;

export const staffErrorCode = (error: unknown): string | undefined =>
  error instanceof ApiError ? error.serverCode : undefined;
