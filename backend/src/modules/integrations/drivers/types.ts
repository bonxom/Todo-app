import type { Client } from "@modelcontextprotocol/sdk/client/index.js";

export type ConnectorTrustLevel = "trusted_internal" | "untrusted_external";
export type ConnectorKind = "internal" | "builtin_oauth" | "remote_http";

export interface McpConnectorHandle {
  client: Client;
  close(): Promise<void>;
}

export interface McpConnectorDriver {
  readonly id: string;
  readonly displayName: string;
  readonly kind: ConnectorKind;
  readonly trustLevel: ConnectorTrustLevel;
  readonly readOnly: boolean;
  readonly toolPrefix?: string;
  connect(options: {
    signal: AbortSignal;
    timeoutMs: number;
  }): Promise<McpConnectorHandle>;
}

export interface ExternalServiceStateSummary {
  source: "gmail" | "outlook" | "teams";
  provider: "google" | "microsoft";
  status:
    "active" | "disabled" | "needs_reauth" | "unsupported" | "missing_scope";
}

export type ExternalIntegrationSummary = ExternalServiceStateSummary;
