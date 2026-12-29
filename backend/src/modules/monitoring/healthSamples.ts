import mongoose from "mongoose";

export const HEALTH_COMPONENT_IDS = [
  "api",
  "mongodb",
  "storage",
  "notificationWorker",
  "push",
  "connector:gmail",
  "connector:outlook",
  "connector:teams",
] as const;

export type HealthComponentId = (typeof HEALTH_COMPONENT_IDS)[number];
export type HealthRole = "api" | "worker";
export type HealthKind =
  "api" | "mongodb" | "storage" | "worker" | "push" | "connector";
export type HealthSampleStatus = "ok" | "degraded" | "unavailable";
export type HealthFailureCategory =
  | "TIMEOUT"
  | "UNAVAILABLE"
  | "AUTH"
  | "RATE_LIMITED"
  | "INVALID_RESPONSE"
  | "NOT_CONFIGURED"
  | "INTERNAL"
  | "UNKNOWN";
export type HealthConnectorMetricKey =
  | "success"
  | "reauthRequired"
  | "timeout"
  | "rateLimited"
  | "unavailable"
  | "invalidResponse"
  | "unknown";

export type HealthSampleMetrics = Record<string, number | null>;

export interface HealthSample {
  _id: string;
  instanceId: string;
  component: HealthComponentId;
  cycle: number;
  role: HealthRole;
  kind: HealthKind;
  observedAt: Date;
  status: HealthSampleStatus;
  reason: HealthFailureCategory | null;
  lastSuccessAt: Date | null;
  latencyMs: number | null;
  failureCategory: HealthFailureCategory | null;
  metrics: HealthSampleMetrics;
}

const COLLECTION = "health_samples";
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const TTL_SECONDS = 604_800;
const MAX_LATENCY_MS = 24 * 60 * 60 * 1000;
const READ_LIMIT = 50_000;
const MAX_INSTANCE_ID_LENGTH = 128;

const COMPONENT_KIND: Record<HealthComponentId, HealthKind> = {
  api: "api",
  mongodb: "mongodb",
  storage: "storage",
  notificationWorker: "worker",
  push: "push",
  "connector:gmail": "connector",
  "connector:outlook": "connector",
  "connector:teams": "connector",
};

const COMPONENT_ROLE: Record<HealthComponentId, HealthRole> = {
  api: "api",
  mongodb: "api",
  storage: "api",
  notificationWorker: "worker",
  push: "worker",
  "connector:gmail": "api",
  "connector:outlook": "api",
  "connector:teams": "api",
};

const CONNECTOR_METRIC_KEYS: readonly HealthConnectorMetricKey[] = [
  "success",
  "reauthRequired",
  "timeout",
  "rateLimited",
  "unavailable",
  "invalidResponse",
  "unknown",
];

const METRIC_KEYS: Record<HealthComponentId, readonly string[]> = {
  api: [],
  mongodb: [],
  storage: [],
  notificationWorker: ["scanned", "inserted", "samplesDropped"],
  push: ["attempts", "delivered", "failed", "gone", "suppressed"],
  "connector:gmail": CONNECTOR_METRIC_KEYS,
  "connector:outlook": CONNECTOR_METRIC_KEYS,
  "connector:teams": CONNECTOR_METRIC_KEYS,
};

const STATUSES: Record<HealthSampleStatus, true> = {
  ok: true,
  degraded: true,
  unavailable: true,
};
const FAILURE_CATEGORIES: Record<HealthFailureCategory, true> = {
  TIMEOUT: true,
  UNAVAILABLE: true,
  AUTH: true,
  RATE_LIMITED: true,
  INVALID_RESPONSE: true,
  NOT_CONFIGURED: true,
  INTERNAL: true,
  UNKNOWN: true,
};
const INSTANCE_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

const collection = () =>
  mongoose.connection.db!.collection<HealthSample>(COLLECTION);

const isComponent = (value: unknown): value is HealthComponentId =>
  typeof value === "string" &&
  (HEALTH_COMPONENT_IDS as readonly string[]).includes(value);

const isStatus = (value: unknown): value is HealthSampleStatus =>
  typeof value === "string" && Object.hasOwn(STATUSES, value);

const isFailureCategory = (value: unknown): value is HealthFailureCategory =>
  typeof value === "string" && Object.hasOwn(FAILURE_CATEGORIES, value);

const validDate = (value: unknown): value is Date =>
  value instanceof Date && !Number.isNaN(value.getTime());

const parseDate = (value: unknown): Date | null => {
  if (validDate(value)) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
};

const normalizeLatency = (value: unknown): number | null => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    return null;
  }
  return Math.min(value, MAX_LATENCY_MS);
};

const emptyMetrics = (component: HealthComponentId): HealthSampleMetrics =>
  Object.fromEntries(METRIC_KEYS[component].map((key) => [key, null]));

const normalizeMetrics = (
  component: HealthComponentId,
  raw: unknown,
): HealthSampleMetrics => {
  const metrics = emptyMetrics(component);
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return metrics;
  }
  const source = raw as Record<string, unknown>;
  for (const key of METRIC_KEYS[component]) {
    const value = source[key];
    metrics[key] =
      typeof value === "number" && Number.isSafeInteger(value) && value >= 0
        ? value
        : null;
  }
  return metrics;
};

const isValidInstanceId = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= MAX_INSTANCE_ID_LENGTH &&
  INSTANCE_ID_PATTERN.test(value);

/**
 * Store one health sample for a (instanceId, component, cycle) key.
 * The first close is immutable; later flushes only raise monotonic counters
 * with $max so replayed/duplicated samples never double-count.
 * Never throws; malformed or disallowed input is ignored.
 */
export async function writeHealthSample(
  sample: Omit<HealthSample, "_id">,
): Promise<void> {
  try {
    if (!sample || typeof sample !== "object") return;
    const { component, instanceId, cycle, observedAt, status } = sample;
    if (!isComponent(component) || !isValidInstanceId(instanceId)) return;
    if (
      typeof cycle !== "number" ||
      !Number.isInteger(cycle) ||
      cycle < 0 ||
      !validDate(observedAt) ||
      !isStatus(status)
    ) {
      return;
    }
    if (mongoose.connection.readyState !== 1) return;

    const metrics = normalizeMetrics(component, sample.metrics);
    const metricUpdate = Object.fromEntries(
      METRIC_KEYS[component].map((key) => [
        `metrics.${key}`,
        metrics[key] ?? null,
      ]),
    );
    const update: Record<string, unknown> = {
      $setOnInsert: {
        instanceId,
        component,
        cycle,
        role: COMPONENT_ROLE[component],
        kind: COMPONENT_KIND[component],
        observedAt,
        status,
        reason: isFailureCategory(sample.reason) ? sample.reason : null,
        lastSuccessAt: validDate(sample.lastSuccessAt)
          ? sample.lastSuccessAt
          : null,
        latencyMs: normalizeLatency(sample.latencyMs),
        failureCategory: isFailureCategory(sample.failureCategory)
          ? sample.failureCategory
          : null,
      },
    };
    if (Object.keys(metricUpdate).length > 0) {
      update.$max = metricUpdate;
    }

    await collection().updateOne(
      { _id: `${instanceId}:${component}:${cycle}` },
      update,
      { upsert: true },
    );
  } catch {
    console.warn("Health sample write unavailable");
  }
}

export async function ensureHealthIndexes(): Promise<void> {
  try {
    if (mongoose.connection.readyState !== 1) return;
    await collection().createIndexes([
      {
        key: { instanceId: 1, component: 1, cycle: 1 },
        name: "health_sample_unique",
        unique: true,
      },
      {
        key: { observedAt: 1 },
        name: "health_retention_7d",
        expireAfterSeconds: TTL_SECONDS,
      },
    ]);
  } catch {
    console.warn("Health sample index setup unavailable");
  }
}

const toHealthSample = (raw: Record<string, unknown>): HealthSample | null => {
  const component = raw.component;
  const instanceId = raw.instanceId;
  const cycle = raw.cycle;
  const observedAt = parseDate(raw.observedAt);
  const status = raw.status;
  if (!isComponent(component) || !isValidInstanceId(instanceId)) return null;
  if (typeof cycle !== "number" || !Number.isInteger(cycle) || cycle < 0) {
    return null;
  }
  if (!observedAt || !isStatus(status)) return null;

  const id = typeof raw._id === "string" ? raw._id : null;
  if (!id) return null;

  return {
    _id: id,
    instanceId,
    component,
    cycle,
    role: COMPONENT_ROLE[component],
    kind: COMPONENT_KIND[component],
    observedAt,
    status,
    reason: isFailureCategory(raw.reason) ? raw.reason : null,
    lastSuccessAt: validDate(raw.lastSuccessAt) ? raw.lastSuccessAt : null,
    latencyMs: normalizeLatency(raw.latencyMs),
    failureCategory: isFailureCategory(raw.failureCategory)
      ? raw.failureCategory
      : null,
    metrics: normalizeMetrics(component, raw.metrics),
  };
};

/**
 * Read retained allowlisted samples observed within seven days of `now`,
 * newest first. Extra document fields are dropped and queries are bounded.
 */
export async function readHealthSamples(now: Date): Promise<HealthSample[]> {
  try {
    if (mongoose.connection.readyState !== 1) return [];
    const cutoff = new Date(now.getTime() - RETENTION_MS);
    const docs = await collection()
      .find(
        {
          component: { $in: [...HEALTH_COMPONENT_IDS] },
          observedAt: { $gte: cutoff },
        },
        {
          projection: {
            _id: 1,
            instanceId: 1,
            component: 1,
            cycle: 1,
            observedAt: 1,
            status: 1,
            reason: 1,
            lastSuccessAt: 1,
            latencyMs: 1,
            failureCategory: 1,
            metrics: 1,
          },
        },
      )
      .sort({ observedAt: -1, _id: 1 })
      .limit(READ_LIMIT)
      .toArray();

    const samples: HealthSample[] = [];
    for (const doc of docs) {
      const sample = toHealthSample(doc as unknown as Record<string, unknown>);
      if (sample) samples.push(sample);
    }
    return samples;
  } catch {
    console.warn("Health sample read unavailable");
    return [];
  }
}
