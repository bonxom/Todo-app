import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useAuthStore } from "@/stores/useAuthStore";
import { integrationService } from "@/shared/services/integrationService";
import type {
  ConnectIntegrationInput,
  ExternalConnectionDto,
  ExternalServiceKey,
  IntegrationProvider,
  IntegrationServicePatch,
  IntegrationsListResponse,
} from "@/shared/types/integration";

export const integrationKeys = {
  all: (sessionKey: string) => ["integrations", sessionKey] as const,
};

export function currentIntegrationSessionKey(): string {
  const { user, sessionRevision } = useAuthStore.getState();
  return `${user?._id || user?.id || "anon"}:${sessionRevision}`;
}

export function useIntegrationSessionKey(): string {
  const user = useAuthStore((state) => state.user);
  const revision = useAuthStore((state) => state.sessionRevision);
  return `${user?._id || user?.id || "anon"}:${revision}`;
}

function replaceConnectionInCache(
  queryClient: QueryClient,
  sessionKey: string,
  connection: ExternalConnectionDto,
) {
  const key = integrationKeys.all(sessionKey);
  queryClient.setQueryData<IntegrationsListResponse>(key, (previous) =>
    previous
      ? {
          ...previous,
          connections: previous.connections.map((entry) =>
            entry.id === connection.id ? connection : entry,
          ),
        }
      : previous,
  );
  void queryClient.invalidateQueries({ queryKey: key });
}

export function useIntegrationsQuery() {
  const sessionKey = useIntegrationSessionKey();
  return useQuery({
    queryKey: integrationKeys.all(sessionKey),
    queryFn: ({ signal }) => integrationService.list({ signal }),
  });
}

export function useConnectIntegrationMutation() {
  const queryClient = useQueryClient();
  const sessionKey = useIntegrationSessionKey();

  return useMutation({
    retry: false,
    mutationKey: ["integrations", sessionKey, "connect"],
    mutationFn: ({
      provider,
      ...input
    }: { provider: IntegrationProvider } & ConnectIntegrationInput) =>
      integrationService.connect(provider, input),
    onSuccess: () => {
      if (currentIntegrationSessionKey() !== sessionKey) return;
      void queryClient.invalidateQueries({
        queryKey: integrationKeys.all(sessionKey),
      });
    },
  });
}

export function useToggleIntegrationServiceMutation() {
  const queryClient = useQueryClient();
  const sessionKey = useIntegrationSessionKey();

  return useMutation({
    retry: false,
    mutationKey: ["integrations", sessionKey, "services"],
    mutationFn: (variables: {
      connectionId: string;
      service: ExternalServiceKey;
      enabled: boolean;
    }) => {
      if (currentIntegrationSessionKey() !== sessionKey) {
        throw new Error("Session changed");
      }
      const patch: IntegrationServicePatch = {
        [variables.service]: { enabled: variables.enabled },
      };
      return integrationService.updateServices(variables.connectionId, patch);
    },
    onSuccess: (response) => {
      if (currentIntegrationSessionKey() !== sessionKey) return;
      replaceConnectionInCache(queryClient, sessionKey, response.connection);
    },
    onError: () => {
      if (currentIntegrationSessionKey() !== sessionKey) return;
      void queryClient.invalidateQueries({
        queryKey: integrationKeys.all(sessionKey),
      });
    },
  });
}

export function useTestIntegrationMutation() {
  const queryClient = useQueryClient();
  const sessionKey = useIntegrationSessionKey();

  return useMutation({
    retry: false,
    mutationKey: ["integrations", sessionKey, "test"],
    mutationFn: (connectionId: string) =>
      integrationService.testConnection(connectionId),
    onSuccess: (response) => {
      if (currentIntegrationSessionKey() !== sessionKey) return;
      replaceConnectionInCache(queryClient, sessionKey, response.connection);
    },
  });
}

export function useDisconnectIntegrationMutation() {
  const queryClient = useQueryClient();
  const sessionKey = useIntegrationSessionKey();

  return useMutation({
    retry: false,
    mutationKey: ["integrations", sessionKey, "disconnect"],
    mutationFn: (connectionId: string) =>
      integrationService.disconnect(connectionId),
    onSuccess: (response) => {
      if (currentIntegrationSessionKey() !== sessionKey) return;
      const key = integrationKeys.all(sessionKey);
      queryClient.setQueryData<IntegrationsListResponse>(key, (previous) =>
        previous
          ? {
              ...previous,
              connections: previous.connections.filter(
                (entry) => entry.id !== response.connectionId,
              ),
            }
          : previous,
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
  });
}
