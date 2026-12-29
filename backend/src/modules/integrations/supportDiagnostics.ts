import mongoose from "mongoose";
import ExternalConnection from "./models/externalConnection.model.js";

export type DiagnosticStatus =
  "CONNECTED" | "NEEDS_REAUTH" | "ERROR" | "NOT_CONNECTED" | "UNKNOWN";

export type DiagnosticErrorCode =
  | "REAUTH_REQUIRED"
  | "PERMISSION_DENIED"
  | "RATE_LIMITED"
  | "TIMEOUT"
  | "UPSTREAM_ERROR"
  | "TOKEN_REVOKED_OR_EXPIRED"
  | "INVALID_RESPONSE"
  | "UNKNOWN";

export interface ConnectionDiagnostic {
  service: "gmail" | "outlook" | "teams";
  status: DiagnosticStatus;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastErrorCode: DiagnosticErrorCode | null;
}

export interface SyncDiagnostics {
  overall: DiagnosticStatus;
  connections: ConnectionDiagnostic[];
}

type ServiceKey = ConnectionDiagnostic["service"];

interface ProjectedConnection {
  provider?: unknown;
  status?: unknown;
  services?: unknown;
  lastUsedAt?: unknown;
  lastTestedAt?: unknown;
  lastErrorCode?: unknown;
}

const SERVICES: readonly ServiceKey[] = ["gmail", "outlook", "teams"];

const SERVICE_PROVIDER: Record<ServiceKey, "google" | "microsoft"> = {
  gmail: "google",
  outlook: "microsoft",
  teams: "microsoft",
};

const STORED_ERROR_MAP: Record<string, DiagnosticErrorCode> = {
  TOKEN_REVOKED_OR_EXPIRED: "TOKEN_REVOKED_OR_EXPIRED",
  CONNECTOR_REAUTH_REQUIRED: "REAUTH_REQUIRED",
  CONNECTOR_PERMISSION_DENIED: "PERMISSION_DENIED",
  CONNECTOR_RATE_LIMITED: "RATE_LIMITED",
  CONNECTOR_TIMEOUT: "TIMEOUT",
  CONNECTOR_INVALID_RESPONSE: "INVALID_RESPONSE",
  INVALID_RESPONSE: "INVALID_RESPONSE",
  CONNECTOR_UPSTREAM_ERROR: "UPSTREAM_ERROR",
};

function toIso(value: unknown): string | null {
  if (!(value instanceof Date) || Number.isNaN(value.getTime())) return null;
  return value.toISOString();
}

function newestAttempt(
  lastUsedAt: unknown,
  lastTestedAt: unknown,
): string | null {
  const used =
    lastUsedAt instanceof Date && !Number.isNaN(lastUsedAt.getTime())
      ? lastUsedAt
      : null;
  const tested =
    lastTestedAt instanceof Date && !Number.isNaN(lastTestedAt.getTime())
      ? lastTestedAt
      : null;
  if (used && tested) return used >= tested ? toIso(used) : toIso(tested);
  return toIso(used ?? tested);
}

function mapErrorCode(value: unknown): DiagnosticErrorCode | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return "UNKNOWN";
  return STORED_ERROR_MAP[value] ?? "UNKNOWN";
}

function mapConnectionStatus(value: unknown): DiagnosticStatus | null {
  if (value === "connected") return "CONNECTED";
  if (value === "needs_reauth") return "NEEDS_REAUTH";
  if (value === "error") return "ERROR";
  return null;
}

function isServiceState(value: unknown): value is {
  enabled?: unknown;
  status?: unknown;
} {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function notConnected(service: ServiceKey): ConnectionDiagnostic {
  return {
    service,
    status: "NOT_CONNECTED",
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastErrorCode: null,
  };
}

function unknown(service: ServiceKey): ConnectionDiagnostic {
  return {
    service,
    status: "UNKNOWN",
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastErrorCode: null,
  };
}

function projectService(
  service: ServiceKey,
  connection: ProjectedConnection | undefined,
): ConnectionDiagnostic {
  if (!connection) return notConnected(service);
  if (
    typeof connection.services !== "object" ||
    connection.services === null ||
    Array.isArray(connection.services)
  ) {
    return unknown(service);
  }
  const services = connection.services as Record<string, unknown>;
  const state = services[service];
  if (state === undefined || state === null) return notConnected(service);
  if (!isServiceState(state)) return unknown(service);
  if (state.enabled === false) return notConnected(service);
  if (state.enabled !== true) return unknown(service);
  if (state.status === "unsupported" || state.status === "missing_scope") {
    return notConnected(service);
  }
  if (state.status !== "active") return unknown(service);
  const status = mapConnectionStatus(connection.status);
  if (!status) return unknown(service);
  return {
    service,
    status,
    lastAttemptAt: newestAttempt(
      connection.lastUsedAt,
      connection.lastTestedAt,
    ),
    lastSuccessAt: null,
    lastErrorCode: mapErrorCode(connection.lastErrorCode),
  };
}

function overallStatus(
  connections: readonly ConnectionDiagnostic[],
): DiagnosticStatus {
  if (connections.some((entry) => entry.status === "ERROR")) return "ERROR";
  if (connections.some((entry) => entry.status === "NEEDS_REAUTH")) {
    return "NEEDS_REAUTH";
  }
  if (connections.some((entry) => entry.status === "CONNECTED")) {
    return "CONNECTED";
  }
  if (connections.every((entry) => entry.status === "NOT_CONNECTED")) {
    return "NOT_CONNECTED";
  }
  return "UNKNOWN";
}

export async function readSyncDiagnostics(
  ownerId: string,
): Promise<SyncDiagnostics> {
  const empty = SERVICES.map((service) => notConnected(service));
  if (!mongoose.Types.ObjectId.isValid(ownerId)) {
    return { overall: overallStatus(empty), connections: empty };
  }
  const owner = new mongoose.Types.ObjectId(ownerId);
  const projected = await ExternalConnection.find({
    userId: owner,
    transport: "builtin_oauth",
  })
    .select({
      _id: 0,
      provider: 1,
      status: 1,
      "services.gmail.enabled": 1,
      "services.gmail.status": 1,
      "services.outlook.enabled": 1,
      "services.outlook.status": 1,
      "services.teams.enabled": 1,
      "services.teams.status": 1,
      lastUsedAt: 1,
      lastTestedAt: 1,
      lastErrorCode: 1,
    })
    .lean<ProjectedConnection[]>();

  const byProvider = new Map<string, ProjectedConnection>();
  for (const entry of projected ?? []) {
    if (
      (entry.provider === "google" || entry.provider === "microsoft") &&
      !byProvider.has(entry.provider)
    ) {
      byProvider.set(entry.provider, entry);
    }
  }
  const connections = SERVICES.map((service) =>
    projectService(service, byProvider.get(SERVICE_PROVIDER[service])),
  );
  return { overall: overallStatus(connections), connections };
}
