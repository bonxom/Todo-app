import {
  queryOptions,
  useQuery,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminService } from "@/shared/services/adminService";
import type {
  AccountFilters,
  AccountSummary,
  AdminActor,
  AuditEvent,
  AuditFilters,
  Detail,
  Overview,
  Page,
} from "@/shared/types/admin";
import { adminKeys } from "./adminKeys";

type AdminQueryOverrides<T> = Omit<
  UseQueryOptions<T, Error>,
  "queryKey" | "queryFn" | "gcTime" | "retry" | "enabled"
> & { enabled?: boolean };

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

export const adminQueryOptions = Object.freeze({
  overview: (actor: AdminActor, enabled: boolean) =>
    queryOptions<Overview>({
      queryKey: adminKeys.overview(actor.id, actor.revision),
      queryFn: ({ signal }) =>
        fetchForActor(actor, signal, (requestSignal) =>
          adminService.overview(requestSignal),
        ),
      enabled: enabled && actor.id !== "",
      gcTime: 0,
      retry: false,
      staleTime: 0,
    }),

  accounts: (actor: AdminActor, filters: AccountFilters, enabled: boolean) =>
    queryOptions<Page<AccountSummary>>({
      queryKey: adminKeys.users(actor.id, actor.revision, filters),
      queryFn: ({ signal }) =>
        fetchForActor(actor, signal, (requestSignal) =>
          adminService.users(filters, requestSignal),
        ),
      enabled: enabled && actor.id !== "",
      gcTime: 0,
      retry: false,
      staleTime: 0,
    }),

  accountDetail: (actor: AdminActor, id: string, enabled: boolean) =>
    queryOptions<Detail>({
      queryKey: adminKeys.detail(actor.id, actor.revision, id),
      queryFn: ({ signal }) =>
        fetchForActor(actor, signal, (requestSignal) =>
          adminService.detail(id, requestSignal),
        ),
      enabled: enabled && actor.id !== "" && Boolean(id),
      gcTime: 0,
      retry: false,
      staleTime: 0,
    }),

  audit: (actor: AdminActor, filters: AuditFilters, enabled: boolean) =>
    queryOptions<Page<AuditEvent>>({
      queryKey: adminKeys.audit(actor.id, actor.revision, filters),
      queryFn: ({ signal }) =>
        fetchForActor(actor, signal, (requestSignal) =>
          adminService.audit(filters, requestSignal),
        ),
      enabled: enabled && actor.id !== "",
      gcTime: 0,
      retry: false,
      staleTime: 0,
    }),
});

export const useAdminActor = (): AdminActor => {
  const user = useAuthStore((state) => state.user);
  const revision = useAuthStore((state) => state.sessionRevision);
  return { id: user?._id ?? user?.id ?? "", revision };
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

export const useOverview = (options?: AdminQueryOverrides<Overview>) => {
  const { actor, enabled } = useAdminAccess();
  return useQuery({
    ...options,
    ...adminQueryOptions.overview(actor, enabled),
    enabled: enabled && actor.id !== "" && (options?.enabled ?? true),
  });
};

export const useAccounts = (
  filters: AccountFilters = {},
  options?: AdminQueryOverrides<Page<AccountSummary>>,
) => {
  const { actor, enabled } = useAdminAccess();
  return useQuery({
    ...options,
    ...adminQueryOptions.accounts(actor, filters, enabled),
    enabled: enabled && actor.id !== "" && (options?.enabled ?? true),
  });
};

export const useAccountDetail = (
  id: string,
  options?: AdminQueryOverrides<Detail>,
) => {
  const { actor, enabled } = useAdminAccess();
  return useQuery({
    ...options,
    ...adminQueryOptions.accountDetail(actor, id, enabled),
    enabled:
      enabled && actor.id !== "" && Boolean(id) && (options?.enabled ?? true),
  });
};

export const useAudit = (
  filters: AuditFilters = {},
  options?: AdminQueryOverrides<Page<AuditEvent>>,
) => {
  const { actor, enabled } = useAdminAccess();
  return useQuery({
    ...options,
    ...adminQueryOptions.audit(actor, filters, enabled),
    enabled: enabled && actor.id !== "" && (options?.enabled ?? true),
  });
};
