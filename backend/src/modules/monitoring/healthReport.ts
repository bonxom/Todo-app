import { readIntegrationsConfig } from "../../shared/config/integrations.js";
import { getWebPushConfig } from "../../shared/config/webPush.js";
import {
  readHealthSamples,
  type HealthComponentId,
  type HealthKind,
  type HealthSample,
} from "./healthSamples.js";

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

export interface HealthComponent {
  id: HealthComponentId;
  kind: HealthKind;
  status: HealthStatus;
  reason: HealthReason;
  observedAt: string | null;
  lastSuccessAt: string | null;
  ageSeconds: number | null;
  windowSeconds: 900 | null;
  instances: { fresh: number; stale: number };
  metrics: Record<string, number | null>;
}

export interface Health {
  asOf: string;
  probesEnabled: boolean;
  cadenceSeconds: 60;
  staleAfterSeconds: 180;
  retentionDays: 7;
  overall: HealthStatus;
  components: HealthComponent[];
}

const CADENCE_SECONDS = 60;
const STALE_AFTER_SECONDS = 180;
const RETENTION_DAYS = 7;
const STALE_AFTER_MS = STALE_AFTER_SECONDS * 1000;
const WINDOW_SECONDS = 900;
const WINDOW_MS = WINDOW_SECONDS * 1000;
const RECENT_FAILURE_WINDOW_MS = 5 * 60 * 1000;
const FUTURE_SKEW_MS = 60 * 1000;

const CONNECTOR_METRIC_KEYS = [
  "success",
  "reauthRequired",
  "timeout",
  "rateLimited",
  "unavailable",
  "invalidResponse",
  "unknown",
] as const;

type ConnectorFailureKey =
  "timeout" | "rateLimited" | "unavailable" | "invalidResponse" | "unknown";

const CONNECTOR_FAILURE_KEYS: readonly ConnectorFailureKey[] = [
  "timeout",
  "rateLimited",
  "unavailable",
  "invalidResponse",
  "unknown",
];

const CONNECTOR_FAILURE_REASON: Record<ConnectorFailureKey, HealthReason> = {
  timeout: "TIMEOUT",
  rateLimited: "RATE_LIMITED",
  unavailable: "UNAVAILABLE",
  invalidResponse: "INVALID_RESPONSE",
  unknown: "UNKNOWN",
};

interface ComponentDefinition {
  id: HealthComponentId;
  kind: HealthKind;
  metricKeys: readonly string[];
  windowed: boolean;
}

const CONNECTORS = [
  "connector:gmail",
  "connector:outlook",
  "connector:teams",
] as const;

const COMPONENTS: readonly ComponentDefinition[] = [
  { id: "api", kind: "api", metricKeys: [], windowed: false },
  { id: "mongodb", kind: "mongodb", metricKeys: [], windowed: false },
  { id: "storage", kind: "storage", metricKeys: [], windowed: false },
  {
    id: "notificationWorker",
    kind: "worker",
    metricKeys: ["scanned", "inserted", "samplesDropped"],
    windowed: true,
  },
  {
    id: "push",
    kind: "push",
    metricKeys: ["attempts", "delivered", "failed", "gone", "suppressed"],
    windowed: true,
  },
  ...CONNECTORS.map((id): ComponentDefinition => ({
    id,
    kind: "connector",
    metricKeys: CONNECTOR_METRIC_KEYS,
    windowed: true,
  })),
];

const SEVERITY: Record<string, number> = {
  ok: 1,
  degraded: 2,
  unavailable: 3,
};

const nullMetrics = (definition: ComponentDefinition): Record<string, null> =>
  Object.fromEntries(definition.metricKeys.map((key) => [key, null])) as Record<
    string,
    null
  >;

export function classify(
  sample: { observedAt: Date; status: string } | null,
  now: Date,
  maxAgeMs: number,
): "unknown" | "stale" | "ok" | "degraded" | "unavailable" {
  if (!sample) return "unknown";
  const ageMs = now.getTime() - sample.observedAt.getTime();
  if (ageMs > maxAgeMs) return "stale";
  if (-ageMs > FUTURE_SKEW_MS) return "unknown";
  if (
    sample.status === "ok" ||
    sample.status === "degraded" ||
    sample.status === "unavailable"
  ) {
    return sample.status;
  }
  return "unknown";
}

const probesEnabled = (): boolean =>
  process.env.ADMIN_HEALTH_PROBES_ENABLED === "true";

const pushConfigured = (): boolean => {
  try {
    return getWebPushConfig().supported;
  } catch {
    return false;
  }
};

const connectorConfigured = (id: HealthComponentId): boolean => {
  try {
    const config = readIntegrationsConfig(process.env);
    return id === "connector:gmail"
      ? config.providers.google.configured
      : config.providers.microsoft.configured;
  } catch {
    return false;
  }
};

const newestObservedAt = (samples: HealthSample[]): Date | null => {
  let newest: Date | null = null;
  for (const sample of samples) {
    if (!newest || sample.observedAt.getTime() > newest.getTime()) {
      newest = sample.observedAt;
    }
  }
  return newest;
};

const newestLastSuccessAt = (samples: HealthSample[]): Date | null => {
  let newest: Date | null = null;
  for (const sample of samples) {
    const value = sample.lastSuccessAt;
    if (value && (!newest || value.getTime() > newest.getTime())) {
      newest = value;
    }
  }
  return newest;
};

const snapshotFields = (samples: HealthSample[], now: Date) => {
  const observedAt = newestObservedAt(samples);
  return {
    observedAt,
    lastSuccessAt: newestLastSuccessAt(samples),
    ageSeconds: observedAt
      ? Math.max(0, Math.floor((now.getTime() - observedAt.getTime()) / 1000))
      : null,
  };
};

const iso = (value: Date | null): string | null =>
  value ? value.toISOString() : null;

/**
 * Sum allowlisted counters over unique (instanceId, cycle) buckets inside the
 * given lookback window. Repeated rows for one instance cycle merge with `max`
 * so replays never double count. Returns null when no bucket falls in window.
 */
const aggregateWindow = (
  samples: HealthSample[],
  now: Date,
  maxAgeMs: number,
  keys: readonly string[],
): Record<string, number> | null => {
  const buckets = new Map<string, Record<string, number>>();
  for (const sample of samples) {
    const ageMs = now.getTime() - sample.observedAt.getTime();
    if (ageMs < -FUTURE_SKEW_MS || ageMs > maxAgeMs) continue;
    const key = `${sample.instanceId}:${sample.cycle}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = Object.fromEntries(keys.map((metric) => [metric, 0]));
      buckets.set(key, bucket);
    }
    for (const metric of keys) {
      const value = sample.metrics[metric];
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        if (value > bucket[metric]) bucket[metric] = value;
      }
    }
  }
  if (buckets.size === 0) return null;
  const totals = Object.fromEntries(keys.map((metric) => [metric, 0]));
  for (const bucket of buckets.values()) {
    for (const metric of keys) totals[metric] += bucket[metric];
  }
  return totals;
};

const latestPerInstance = (samples: HealthSample[]): HealthSample[] => {
  const latest = new Map<string, HealthSample>();
  for (const sample of samples) {
    const previous = latest.get(sample.instanceId);
    if (
      !previous ||
      sample.observedAt.getTime() > previous.observedAt.getTime()
    ) {
      latest.set(sample.instanceId, sample);
    }
  }
  return [...latest.values()];
};

interface Freshness {
  fresh: HealthSample[];
  recentStale: HealthSample[];
  anyStale: number;
}

const splitFreshness = (samples: HealthSample[], now: Date): Freshness => {
  const fresh: HealthSample[] = [];
  const recentStale: HealthSample[] = [];
  let anyStale = 0;
  for (const sample of latestPerInstance(samples)) {
    const ageMs = now.getTime() - sample.observedAt.getTime();
    if (ageMs < -FUTURE_SKEW_MS) continue;
    if (ageMs <= STALE_AFTER_MS) {
      fresh.push(sample);
    } else {
      anyStale += 1;
      if (ageMs <= WINDOW_MS) recentStale.push(sample);
    }
  }
  return { fresh, recentStale, anyStale };
};

const emptyComponent = (
  definition: ComponentDefinition,
  reason: HealthReason,
  samples: HealthSample[] | null,
  now: Date,
): HealthComponent => {
  const snapshot = samples ? snapshotFields(samples, now) : null;
  return {
    id: definition.id,
    kind: definition.kind,
    status: "unknown",
    reason,
    observedAt: snapshot ? iso(snapshot.observedAt) : null,
    lastSuccessAt: snapshot ? iso(snapshot.lastSuccessAt) : null,
    ageSeconds: snapshot ? snapshot.ageSeconds : null,
    windowSeconds: definition.windowed ? WINDOW_SECONDS : null,
    instances: { fresh: 0, stale: 0 },
    metrics: nullMetrics(definition),
  };
};

const staleComponent = (
  definition: ComponentDefinition,
  samples: HealthSample[],
  freshness: Freshness,
  now: Date,
): HealthComponent => {
  const newest = samples.reduce<HealthSample | null>(
    (current, sample) =>
      !current || sample.observedAt.getTime() > current.observedAt.getTime()
        ? sample
        : current,
    null,
  );
  const snapshot = snapshotFields(samples, now);
  const metrics: Record<string, number | null> = {};
  if (definition.windowed && newest) {
    for (const key of definition.metricKeys) {
      const value = newest.metrics[key];
      metrics[key] = typeof value === "number" && value >= 0 ? value : 0;
    }
  }
  return {
    id: definition.id,
    kind: definition.kind,
    status: "stale",
    reason: null,
    observedAt: iso(snapshot.observedAt),
    lastSuccessAt: iso(snapshot.lastSuccessAt),
    ageSeconds: snapshot.ageSeconds,
    windowSeconds: definition.windowed ? WINDOW_SECONDS : null,
    instances: { fresh: 0, stale: freshness.anyStale },
    metrics,
  };
};

const standardComponent = (
  definition: ComponentDefinition,
  samples: HealthSample[],
  now: Date,
): HealthComponent => {
  if (samples.length === 0) {
    return emptyComponent(definition, "NO_SAMPLE", null, now);
  }
  const freshness = splitFreshness(samples, now);
  if (freshness.fresh.length === 0) {
    return staleComponent(definition, samples, freshness, now);
  }

  let worst = freshness.fresh[0];
  for (const sample of freshness.fresh) {
    if (SEVERITY[sample.status] > SEVERITY[worst.status]) worst = sample;
  }
  let status: HealthStatus = worst.status;
  let reason: HealthReason = status === "ok" ? null : (worst.reason ?? null);

  if (definition.id === "notificationWorker" && freshness.fresh.length > 1) {
    if (status !== "unavailable") {
      status = "degraded";
      reason = "DUPLICATE_INSTANCES";
    }
  } else if (
    definition.id === "api" &&
    status === "ok" &&
    freshness.recentStale.length > 0
  ) {
    status = "degraded";
    reason = "INSTANCE_STALE";
  }

  const snapshot = snapshotFields(samples, now);
  let metrics: Record<string, number | null> = {};
  if (definition.windowed) {
    metrics =
      aggregateWindow(samples, now, WINDOW_MS, definition.metricKeys) ??
      nullMetrics(definition);
  }
  return {
    id: definition.id,
    kind: definition.kind,
    status,
    reason,
    observedAt: iso(snapshot.observedAt),
    lastSuccessAt: iso(snapshot.lastSuccessAt),
    ageSeconds: snapshot.ageSeconds,
    windowSeconds: definition.windowed ? WINDOW_SECONDS : null,
    instances: {
      fresh: freshness.fresh.length,
      stale: freshness.recentStale.length,
    },
    metrics,
  };
};

const dominantConnectorFailure = (
  totals: Record<string, number>,
): HealthReason => {
  let chosen: ConnectorFailureKey | null = null;
  let best = 0;
  for (const key of CONNECTOR_FAILURE_KEYS) {
    if (totals[key] > best) {
      best = totals[key];
      chosen = key;
    }
  }
  return chosen ? CONNECTOR_FAILURE_REASON[chosen] : "UNKNOWN";
};

const connectorComponent = (
  definition: ComponentDefinition,
  samples: HealthSample[],
  now: Date,
): HealthComponent => {
  if (samples.length === 0) {
    return emptyComponent(definition, "NO_RECENT_TRAFFIC", null, now);
  }
  const freshness = splitFreshness(samples, now);
  const recent = aggregateWindow(
    samples,
    now,
    WINDOW_MS,
    CONNECTOR_METRIC_KEYS,
  );
  if (!recent) {
    return emptyComponent(definition, "NO_RECENT_TRAFFIC", samples, now);
  }
  const snapshot = snapshotFields(samples, now);

  const failures = CONNECTOR_FAILURE_KEYS.reduce(
    (total, key) => total + recent[key],
    0,
  );
  const recent5 = aggregateWindow(
    samples,
    now,
    RECENT_FAILURE_WINDOW_MS,
    CONNECTOR_METRIC_KEYS,
  );
  const failures5 = recent5
    ? CONNECTOR_FAILURE_KEYS.reduce((total, key) => total + recent5[key], 0)
    : 0;
  const success5 = recent5?.success ?? 0;

  let status: HealthStatus;
  let reason: HealthReason;
  if (recent.success === 0 && failures === 0) {
    status = "unknown";
    reason = recent.reauthRequired > 0 ? "AUTH_ONLY" : "NO_RECENT_TRAFFIC";
  } else if (failures5 >= 3 && success5 === 0) {
    status = "unavailable";
    reason = dominantConnectorFailure(recent5 ?? recent);
  } else if (
    failures5 > 0 ||
    (failures >= 3 && failures * 5 > recent.success + failures)
  ) {
    status = "degraded";
    reason = dominantConnectorFailure(recent);
  } else {
    status = "ok";
    reason = null;
  }

  return {
    id: definition.id,
    kind: definition.kind,
    status,
    reason,
    observedAt: iso(snapshot.observedAt),
    lastSuccessAt: iso(snapshot.lastSuccessAt),
    ageSeconds: snapshot.ageSeconds,
    windowSeconds: WINDOW_SECONDS,
    instances: {
      fresh: freshness.fresh.length,
      stale: freshness.recentStale.length,
    },
    metrics: recent,
  };
};

const pushComponent = (
  definition: ComponentDefinition,
  samples: HealthSample[],
  now: Date,
): HealthComponent => {
  if (samples.length === 0) {
    return emptyComponent(definition, "NO_RECENT_TRAFFIC", null, now);
  }
  const freshness = splitFreshness(samples, now);
  if (freshness.fresh.length === 0) {
    return staleComponent(definition, samples, freshness, now);
  }
  const keys = definition.metricKeys;
  const recent = aggregateWindow(samples, now, WINDOW_MS, keys);
  const snapshot = snapshotFields(samples, now);
  const metrics: Record<string, number | null> =
    recent ?? nullMetrics(definition);

  const failures = recent ? recent.failed + recent.gone : 0;
  const recent5 = aggregateWindow(samples, now, RECENT_FAILURE_WINDOW_MS, keys);
  const failures5 = recent5 ? recent5.failed + recent5.gone : 0;
  const delivered5 = recent5?.delivered ?? 0;

  let status: HealthStatus;
  let reason: HealthReason;
  if (!recent || recent.attempts === 0) {
    status = "unknown";
    reason = "NO_RECENT_TRAFFIC";
  } else if (failures5 >= 3 && delivered5 === 0) {
    status = "unavailable";
    reason = "UNAVAILABLE";
  } else if (
    failures5 > 0 ||
    (failures >= 3 && failures * 5 > recent.attempts)
  ) {
    status = "degraded";
    reason = "UNAVAILABLE";
  } else {
    status = "ok";
    reason = null;
  }

  if (status === "ok" && freshness.recentStale.length > 0) {
    status = "degraded";
    reason = "INSTANCE_STALE";
  }

  return {
    id: definition.id,
    kind: definition.kind,
    status,
    reason,
    observedAt: iso(snapshot.observedAt),
    lastSuccessAt: iso(snapshot.lastSuccessAt),
    ageSeconds: snapshot.ageSeconds,
    windowSeconds: WINDOW_SECONDS,
    instances: {
      fresh: freshness.fresh.length,
      stale: freshness.recentStale.length,
    },
    metrics,
  };
};

const componentHealth = (
  definition: ComponentDefinition,
  samples: HealthSample[],
  now: Date,
): HealthComponent => {
  if (definition.id === "push") {
    if (!pushConfigured()) {
      return emptyComponent(definition, "NOT_CONFIGURED", null, now);
    }
    return pushComponent(definition, samples, now);
  }
  if (definition.kind === "connector") {
    if (!connectorConfigured(definition.id)) {
      return emptyComponent(definition, "NOT_CONFIGURED", null, now);
    }
    return connectorComponent(definition, samples, now);
  }
  return standardComponent(definition, samples, now);
};

const disabledComponent = (
  definition: ComponentDefinition,
): HealthComponent => ({
  id: definition.id,
  kind: definition.kind,
  status: "unknown",
  reason: "PROBES_DISABLED",
  observedAt: null,
  lastSuccessAt: null,
  ageSeconds: null,
  windowSeconds: definition.windowed ? WINDOW_SECONDS : null,
  instances: { fresh: 0, stale: 0 },
  metrics: nullMetrics(definition),
});

const overallStatus = (components: HealthComponent[]): HealthStatus => {
  if (components.every((component) => component.status === "ok")) return "ok";
  if (components.some((component) => component.status === "unavailable")) {
    return "unavailable";
  }
  if (components.some((component) => component.status === "degraded")) {
    return "degraded";
  }
  if (components.some((component) => component.status === "stale")) {
    return "stale";
  }
  return "unknown";
};

export async function getHealth(now: Date = new Date()): Promise<Health> {
  const asOf = now.toISOString();
  if (!probesEnabled()) {
    return {
      asOf,
      probesEnabled: false,
      cadenceSeconds: CADENCE_SECONDS,
      staleAfterSeconds: STALE_AFTER_SECONDS,
      retentionDays: RETENTION_DAYS,
      overall: "unknown",
      components: COMPONENTS.map(disabledComponent),
    };
  }

  const samples = await readHealthSamples(now);
  const grouped = new Map<HealthComponentId, HealthSample[]>();
  for (const sample of samples) {
    const list = grouped.get(sample.component);
    if (list) list.push(sample);
    else grouped.set(sample.component, [sample]);
  }

  const components = COMPONENTS.map((definition) =>
    componentHealth(definition, grouped.get(definition.id) ?? [], now),
  );

  return {
    asOf,
    probesEnabled: true,
    cadenceSeconds: CADENCE_SECONDS,
    staleAfterSeconds: STALE_AFTER_SECONDS,
    retentionDays: RETENTION_DAYS,
    overall: overallStatus(components),
    components,
  };
}
