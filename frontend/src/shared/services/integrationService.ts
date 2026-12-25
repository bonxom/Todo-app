import http, { type RequestOptions } from "./httpClient";
import type {
  ConnectIntegrationInput,
  ConnectIntegrationResponse,
  DisconnectIntegrationResponse,
  IntegrationProvider,
  IntegrationServicePatch,
  IntegrationsListResponse,
  TestIntegrationResponse,
  UpdateIntegrationServicesResponse,
} from "../types/integration";

export const integrationService = {
  async list(options?: RequestOptions) {
    return (
      await http.get<IntegrationsListResponse>("/api/integrations", options)
    ).data;
  },
  async connect(
    provider: IntegrationProvider,
    input: ConnectIntegrationInput = {},
    options?: RequestOptions,
  ) {
    return (
      await http.post<ConnectIntegrationResponse>(
        `/api/integrations/${encodeURIComponent(provider)}/connect`,
        input,
        options,
      )
    ).data;
  },
  async updateServices(
    connectionId: string,
    services: IntegrationServicePatch,
    options?: RequestOptions,
  ) {
    return (
      await http.patch<UpdateIntegrationServicesResponse>(
        `/api/integrations/${encodeURIComponent(connectionId)}/services`,
        { services },
        options,
      )
    ).data;
  },
  async testConnection(connectionId: string, options?: RequestOptions) {
    return (
      await http.post<TestIntegrationResponse>(
        `/api/integrations/${encodeURIComponent(connectionId)}/test`,
        {},
        options,
      )
    ).data;
  },
  async disconnect(connectionId: string, options?: RequestOptions) {
    return (
      await http.delete<DisconnectIntegrationResponse>(
        `/api/integrations/${encodeURIComponent(connectionId)}`,
        options,
      )
    ).data;
  },
};
