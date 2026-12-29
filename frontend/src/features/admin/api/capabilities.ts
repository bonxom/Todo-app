import { useEffect } from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseQueryResult,
} from "@tanstack/react-query";
import axiosInstance from "@/shared/services/httpClient";
import { useAuthStore } from "@/stores/useAuthStore";
import { adminKeys } from "./adminKeys";
import { useAdminActor } from "./adminQueries";

export const STAFF_CAPABILITIES = Object.freeze([
  "overview.read",
  "accounts.read",
  "accounts.manage",
  "audit.read",
  "usage.read",
  "quotas.read",
  "quotas.manage",
  "health.read",
  "announcements.read",
  "announcements.manage",
  "controls.read",
  "controls.manage",
  "skills.read",
  "skills.manage",
  "staff.read",
  "staff.manage",
  "accounts.readPlans",
  "accounts.managePlans",
  "support.read",
] as const);

export type StaffCapability = (typeof STAFF_CAPABILITIES)[number];

export type Access = {
  capabilities: StaffCapability[];
  recovery: boolean;
};

const CAPABILITIES_PATH = "/api/admin/capabilities";

const capabilitiesKey = (id: string, revision: number) =>
  Object.freeze([...adminKeys.actor(id, revision), "capabilities"] as const);

const errorStatus = (error: unknown): number | undefined => {
  if (!error || typeof error !== "object") return undefined;
  const candidate = error as {
    status?: number;
    response?: { status?: number };
  };
  return candidate.status ?? candidate.response?.status;
};

const isAdminKey = (key: readonly unknown[]): boolean =>
  key[0] === "admin" &&
  typeof key[1] === "string" &&
  typeof key[2] === "number";

const isCapabilitiesKey = (key: readonly unknown[]): boolean =>
  isAdminKey(key) && key[key.length - 1] === "capabilities";

const capabilitiesKeyForAdminKey = (key: readonly unknown[]) =>
  Object.freeze([key[0], key[1], key[2], "capabilities"] as const);

const registeredClients = new WeakSet<QueryClient>();

function removeGuardedCaches(
  queryClient: QueryClient,
  adminKey: readonly unknown[],
) {
  const prefix = adminKey.slice(0, 3);
  queryClient.removeQueries({
    queryKey: prefix,
    predicate: (query) => !isCapabilitiesKey(query.queryKey),
  });
}

function registerCacheGuards(queryClient: QueryClient) {
  if (registeredClients.has(queryClient)) return;
  registeredClients.add(queryClient);
  const handledErrors = new WeakSet<object>();
  const handledMutations = new WeakSet<object>();
  const lastCapabilities = new Map<string, string>();

  const invalidateCapabilities = (key: readonly unknown[]) => {
    if (!isAdminKey(key)) return;
    void queryClient.invalidateQueries({
      queryKey: capabilitiesKeyForAdminKey(key),
      exact: true,
    });
  };

  queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== "updated") return;
    const query = event.query;
    const key = query.queryKey;
    if (!Array.isArray(key) || !isAdminKey(key)) return;

    if (query.state.status === "error" && query.state.error) {
      if (errorStatus(query.state.error) !== 403) return;
      const error = query.state.error as object;
      if (handledErrors.has(error)) return;
      handledErrors.add(error);
      removeGuardedCaches(queryClient, key);
      if (!isCapabilitiesKey(key)) {
        invalidateCapabilities(key);
      }
      return;
    }

    if (query.state.status === "success" && isCapabilitiesKey(key)) {
      const data = query.state.data as Access | undefined;
      if (!data || !Array.isArray(data.capabilities)) return;
      const actorKey = key.slice(0, 3).join(":");
      const signature = JSON.stringify({
        capabilities: data.capabilities,
        recovery: Boolean(data.recovery),
      });
      const previous = lastCapabilities.get(actorKey);
      lastCapabilities.set(actorKey, signature);
      if (previous !== undefined && previous !== signature) {
        removeGuardedCaches(queryClient, key);
      }
    }
  });

  queryClient.getMutationCache().subscribe((event) => {
    if (event.type !== "updated" || event.action?.type !== "error") return;
    const mutation = event.mutation;
    const key = mutation.options.mutationKey;
    if (!Array.isArray(key) || key[0] !== "admin") return;
    const error = mutation.state.error as object | null;
    if (!error || errorStatus(error) !== 403) return;
    if (handledMutations.has(error)) return;
    handledMutations.add(error);
    for (const query of queryClient
      .getQueryCache()
      .findAll({ queryKey: ["admin"] })) {
      if (isCapabilitiesKey(query.queryKey)) {
        void queryClient.invalidateQueries({
          queryKey: query.queryKey,
          exact: true,
        });
      }
    }
  });
}

export const capabilityQueryKey = capabilitiesKey;

export const useCapabilities = (): UseQueryResult<Access, Error> => {
  const actor = useAdminActor();
  const queryClient = useQueryClient();
  const enabled = useAuthStore(
    (state) =>
      state.isAuthReady &&
      Boolean(state.token || state.refreshToken) &&
      state.user?.role === "ADMIN" &&
      Boolean(state.user?._id ?? state.user?.id),
  );

  useEffect(() => {
    registerCacheGuards(queryClient);
  }, [queryClient]);

  const query = useQuery<Access, Error>({
    queryKey: capabilitiesKey(actor.id, actor.revision),
    queryFn: async ({ signal }) => {
      const isCurrentActor = () => {
        const state = useAuthStore.getState();
        const currentId = state.user?._id ?? state.user?.id ?? "";
        return (
          currentId === actor.id &&
          state.sessionRevision === actor.revision &&
          state.user?.role === "ADMIN"
        );
      };
      if (!isCurrentActor()) {
        const abort = new Error("Admin session changed");
        abort.name = "AbortError";
        throw abort;
      }
      const response = await axiosInstance.get<Access>(CAPABILITIES_PATH, {
        signal,
      });
      if (!isCurrentActor()) {
        const abort = new Error("Admin session changed");
        abort.name = "AbortError";
        throw abort;
      }
      return response.data;
    },
    enabled: enabled && actor.id !== "",
    gcTime: 0,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: false,
  });

  useEffect(() => {
    if (!enabled || actor.id === "") return undefined;
    const refresh = () => {
      void queryClient.invalidateQueries({
        queryKey: capabilitiesKey(actor.id, actor.revision),
        exact: true,
      });
    };
    const visibility = () => {
      if (document.visibilityState !== "hidden") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [queryClient, enabled, actor.id, actor.revision]);

  return query;
};

export const useCanAdmin = (capability: StaffCapability): boolean => {
  const query = useCapabilities();
  if (query.isError || !query.data) return false;
  return query.data.capabilities.includes(capability);
};
