export type HealthStatus =
  "ok" | "degraded" | "unavailable" | "stale" | "unknown";

export type HealthReason =
  | "NO_SAMPLE"
  | "NO_RECENT_TRAFFIC"
  | "AUTH_ONLY"
  | "NOT_CONFIGURED"
  | "PROBES_DISABLED"
  | "INSTANCE_STALE"
  | "DUPLICATE_INSTANCES"
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "AUTH"
  | "RATE_LIMITED"
  | "INVALID_RESPONSE"
  | "INTERNAL"
  | "UNKNOWN"
  | null;

export type HealthComponentId =
  | "api"
  | "mongodb"
  | "storage"
  | "notificationWorker"
  | "push"
  | "connector:gmail"
  | "connector:outlook"
  | "connector:teams";

export type HealthComponentKind =
  "api" | "mongodb" | "storage" | "worker" | "push" | "connector";

export type HealthComponent = {
  id: HealthComponentId;
  kind: HealthComponentKind;
  status: HealthStatus;
  reason: HealthReason;
  observedAt: string | null;
  lastSuccessAt: string | null;
  ageSeconds: number | null;
  windowSeconds: 900 | null;
  instances: { fresh: number; stale: number };
  metrics: Record<string, number | null>;
};

export type Health = {
  asOf: string;
  probesEnabled: boolean;
  cadenceSeconds: 60;
  staleAfterSeconds: 180;
  retentionDays: 7;
  overall: HealthStatus;
  components: HealthComponent[];
};
