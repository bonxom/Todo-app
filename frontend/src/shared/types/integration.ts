export type IntegrationProvider = "google" | "microsoft";

export type ExternalServiceKey = "gmail" | "outlook" | "teams";

export type ExternalConnectionStatus = "connected" | "needs_reauth" | "error";

export type ExternalServiceStatus = "active" | "unsupported" | "missing_scope";

export type ExternalAccountType = "personal" | "work_school" | "unknown";

export type ExternalIntegrationTransport = "builtin_oauth" | "remote_http";

export interface ExternalServiceState {
  enabled: boolean;
  status: ExternalServiceStatus;
  reasonCode: string | null;
}

export interface ExternalConnectionDto {
  id: string;
  provider: IntegrationProvider;
  transport: ExternalIntegrationTransport;
  accountEmail: string | null;
  accountDisplayName: string | null;
  accountType: ExternalAccountType;
  status: ExternalConnectionStatus;
  services: Partial<Record<ExternalServiceKey, ExternalServiceState>>;
  lastUsedAt: string | null;
  lastTestedAt: string | null;
  lastErrorCode: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationProviderStatus {
  configured: boolean;
}

export interface IntegrationsListResponse {
  providers: Record<IntegrationProvider, IntegrationProviderStatus>;
  connections: ExternalConnectionDto[];
}

export interface ConnectIntegrationInput {
  requestedServices?: string[];
  returnPath?: string;
}

export interface ConnectIntegrationResponse {
  authorizationUrl: string;
}

export type IntegrationServicePatch = Partial<
  Record<ExternalServiceKey, { enabled: boolean }>
>;

export interface UpdateIntegrationServicesResponse {
  connection: ExternalConnectionDto;
}

export interface TestIntegrationResponse {
  ok: boolean;
  status: ExternalConnectionStatus;
  connection: ExternalConnectionDto;
}

export interface DisconnectIntegrationResponse {
  deleted: true;
  connectionId: string;
}
