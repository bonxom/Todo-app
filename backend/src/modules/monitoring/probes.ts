import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { readStorageConfig } from "../../shared/config/storage.js";
import {
  configureHealthSink,
  type HealthSink,
  type HealthPushOutcome,
} from "../../shared/libs/healthPort.js";
import { objectStorage } from "../../shared/libs/objectStorage.js";
import {
  ensureHealthIndexes,
  writeHealthSample,
  type HealthFailureCategory,
  type HealthRole,
  type HealthSample,
} from "./healthSamples.js";

const CADENCE_MS = 60_000;
const CHECK_TIMEOUT_MS = 2_000;
const CYCLE_BUDGET_MS = 10_000;
const CONNECTOR_SOURCES: Record<string, true> = {
  gmail: true,
  outlook: true,
  teams: true,
};
const PUSH_OUTCOMES = new Set<HealthPushOutcome>([
  "delivered",
  "failed",
  "gone",
  "suppressed",
]);

type ConnectorMetricKey =
  | "success"
  | "reauthRequired"
  | "timeout"
  | "rateLimited"
  | "unavailable"
  | "invalidResponse"
  | "unknown";

const OUTCOME_METRICS: Record<string, ConnectorMetricKey> = {
  SUCCESS: "success",
  AUTH: "reauthRequired",
  TIMEOUT: "timeout",
  RATE_LIMITED: "rateLimited",
  UNAVAILABLE: "unavailable",
  INVALID_RESPONSE: "invalidResponse",
  UNKNOWN: "unknown",
};

const INSTANCE_ID = randomUUID();

const noopSink: HealthSink = {
  connector() {},
  push() {},
  scan() {},
};

const pushCounts = {
  attempts: 0,
  delivered: 0,
  failed: 0,
  gone: 0,
  suppressed: 0,
};

type ConnectorCounts = Record<ConnectorMetricKey, number>;

const emptyConnectorCounts = (): ConnectorCounts => ({
  success: 0,
  reauthRequired: 0,
  timeout: 0,
  rateLimited: 0,
  unavailable: 0,
  invalidResponse: 0,
  unknown: 0,
});

const connectorCounts = new Map<string, ConnectorCounts>();
let pendingDrops = 0;
const addDrop = (): void => {
  if (pendingDrops < Number.MAX_SAFE_INTEGER) pendingDrops += 1;
};
let workerLastSuccessAt: Date | null = null;

const safeAdd = (current: number, delta: number): number => {
  if (current >= Number.MAX_SAFE_INTEGER) {
    addDrop();
    return current;
  }
  return Math.min(Number.MAX_SAFE_INTEGER, current + delta);
};

const nonNegativeInt = (value: unknown): number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : 0;

const recordPush = (outcome: HealthPushOutcome): void => {
  if (!PUSH_OUTCOMES.has(outcome)) {
    addDrop();
    return;
  }
  if (outcome === "suppressed") {
    pushCounts.suppressed = safeAdd(pushCounts.suppressed, 1);
    return;
  }
  pushCounts.attempts = safeAdd(pushCounts.attempts, 1);
  pushCounts[outcome] = safeAdd(pushCounts[outcome], 1);
};

const recordConnector = (source: string, outcome: string): void => {
  const normalizedSource = String(source).toLowerCase();
  if (!CONNECTOR_SOURCES[normalizedSource]) {
    addDrop();
    return;
  }
  const metric = OUTCOME_METRICS[String(outcome).toUpperCase()];
  if (!metric) {
    addDrop();
    return;
  }
  let counts = connectorCounts.get(normalizedSource);
  if (!counts) {
    counts = emptyConnectorCounts();
    connectorCounts.set(normalizedSource, counts);
  }
  counts[metric] = safeAdd(counts[metric], 1);
};

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => {
  const { promise: guarded, resolve, reject } = Promise.withResolvers<T>();
  const timer = setTimeout(() => {
    const error = new Error("Health check timed out") as Error & {
      code?: string;
    };
    error.code = "HEALTH_TIMEOUT";
    reject(error);
  }, ms);
  timer.unref?.();
  promise.then(
    (value) => {
      clearTimeout(timer);
      resolve(value);
    },
    (error: unknown) => {
      clearTimeout(timer);
      reject(error);
    },
  );
  return guarded;
};

const classifyTimeout = (error: unknown): HealthFailureCategory =>
  error instanceof Error &&
  (error as Error & { code?: string }).code === "HEALTH_TIMEOUT"
    ? "TIMEOUT"
    : "UNAVAILABLE";

const baseSample = (
  component: HealthSample["component"],
  role: HealthRole,
  kind: HealthSample["kind"],
  observedAt: Date,
): Omit<HealthSample, "_id"> => ({
  instanceId: INSTANCE_ID,
  component,
  cycle: Math.floor(observedAt.getTime() / 60_000),
  role,
  kind,
  observedAt,
  status: "ok",
  reason: null,
  lastSuccessAt: observedAt,
  latencyMs: null,
  failureCategory: null,
  metrics: {},
});

const probeMongo = async (
  observedAt: Date,
): Promise<Omit<HealthSample, "_id">> => {
  const sample = baseSample("mongodb", "api", "mongodb", observedAt);
  const started = Date.now();
  try {
    if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
      throw new Error("MongoDB unavailable");
    }
    await withTimeout(
      mongoose.connection.db.command(
        { ping: 1, maxTimeMS: CHECK_TIMEOUT_MS },
        { timeoutMS: CHECK_TIMEOUT_MS },
      ),
      CHECK_TIMEOUT_MS,
    );
    return {
      ...sample,
      latencyMs: Math.max(0, Date.now() - started),
    };
  } catch (error) {
    const category = classifyTimeout(error);
    return {
      ...sample,
      status: "unavailable",
      reason: category,
      failureCategory: category,
      lastSuccessAt: null,
      latencyMs: null,
    };
  }
};

const probeStorage = async (
  observedAt: Date,
): Promise<Omit<HealthSample, "_id"> | null> => {
  try {
    if (!readStorageConfig()) return null;
  } catch {
    return null;
  }
  const sample = baseSample("storage", "api", "storage", observedAt);
  const started = Date.now();
  try {
    const exists = await withTimeout(
      objectStorage.headBucket(),
      CHECK_TIMEOUT_MS,
    );
    if (!exists) {
      return {
        ...sample,
        status: "unavailable",
        reason: "UNAVAILABLE",
        failureCategory: "UNAVAILABLE",
        lastSuccessAt: null,
      };
    }
    return {
      ...sample,
      latencyMs: Math.max(0, Date.now() - started),
    };
  } catch (error) {
    const category = classifyTimeout(error);
    return {
      ...sample,
      status: "unavailable",
      reason: category,
      failureCategory: category,
      lastSuccessAt: null,
      latencyMs: null,
    };
  }
};

const writeOrWarn = async (
  sample: Omit<HealthSample, "_id">,
): Promise<void> => {
  try {
    await writeHealthSample(sample);
  } catch {
    addDrop();
  }
};

const flushPush = async (now: Date): Promise<void> => {
  if (pushCounts.attempts === 0 && pushCounts.suppressed === 0) {
    return;
  }
  const metrics = { ...pushCounts };
  pushCounts.attempts = 0;
  pushCounts.delivered = 0;
  pushCounts.failed = 0;
  pushCounts.gone = 0;
  pushCounts.suppressed = 0;
  const sample = baseSample("push", "worker", "push", now);
  await writeOrWarn({
    ...sample,
    lastSuccessAt: metrics.delivered > 0 ? now : null,
    metrics,
  });
};

const flushConnectors = async (now: Date): Promise<void> => {
  for (const [source, counts] of [...connectorCounts.entries()]) {
    connectorCounts.delete(source);
    const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
    if (total === 0) continue;
    const sample = baseSample(
      `connector:${source}` as HealthSample["component"],
      "api",
      "connector",
      now,
    );
    await writeOrWarn({
      ...sample,
      lastSuccessAt: counts.success > 0 ? now : null,
      metrics: { ...counts },
    });
  }
};

const flushBuffers = async (now: Date): Promise<void> => {
  await Promise.all([flushPush(now), flushConnectors(now)]);
};

const runApiCycle = async (): Promise<void> => {
  const now = new Date();
  const heartbeat = baseSample("api", "api", "api", now);
  await Promise.all([
    writeOrWarn(heartbeat),
    probeMongo(now).then(writeOrWarn),
    probeStorage(now).then((sample) =>
      sample ? writeOrWarn(sample) : Promise.resolve(),
    ),
  ]);
  if (pendingDrops > 0) {
    console.warn("Health sample overflow dropped counters");
  }
  await flushBuffers(now);
};

const runWorkerFlush = async (): Promise<void> => {
  const now = new Date();
  if (pendingDrops > 0) {
    console.warn("Health sample overflow dropped counters");
  }
  await flushBuffers(now);
};

const handleScan = (
  role: HealthRole,
  success: boolean,
  scanned: number,
  inserted: number,
): void => {
  if (role !== "worker") return;
  const now = new Date();
  if (success) workerLastSuccessAt = now;
  const dropped = pendingDrops;
  pendingDrops = 0;
  const sample = baseSample("notificationWorker", "worker", "worker", now);
  void writeOrWarn({
    ...sample,
    status: success ? "ok" : "degraded",
    reason: success ? null : "UNKNOWN",
    lastSuccessAt: workerLastSuccessAt,
    failureCategory: success ? null : "UNKNOWN",
    metrics: {
      scanned: nonNegativeInt(scanned),
      inserted: nonNegativeInt(inserted),
      samplesDropped: nonNegativeInt(dropped),
    },
  });
};

let activeStop: (() => Promise<void>) | undefined;

/**
 * Start bounded health collection for the given process role. When
 * ADMIN_HEALTH_PROBES_ENABLED is not exactly "true" no sink is configured and
 * no timers or probes run. Returns an idempotent async cleanup.
 */
export function startHealthMonitoring(
  role: "api" | "worker",
): () => Promise<void> {
  if (process.env.ADMIN_HEALTH_PROBES_ENABLED !== "true") {
    return async () => {};
  }
  if (activeStop) return activeStop;

  const sink: HealthSink = {
    connector: (source, outcome) => {
      try {
        recordConnector(source, outcome);
      } catch {
        addDrop();
      }
    },
    push: (outcome) => {
      try {
        recordPush(outcome);
      } catch {
        addDrop();
      }
    },
    scan: (success, scanned, inserted) => {
      try {
        handleScan(role, success, scanned, inserted);
      } catch {
        addDrop();
      }
    },
  };
  configureHealthSink(sink);

  const runCycle = async (): Promise<void> => {
    try {
      if (role === "api") {
        await withTimeout(runApiCycle(), CYCLE_BUDGET_MS);
      } else {
        await withTimeout(runWorkerFlush(), CYCLE_BUDGET_MS);
      }
    } catch {
      console.warn("Health probe cycle failed");
    }
  };

  void ensureHealthIndexes().catch(() => {});
  void runCycle();
  const timer = setInterval(() => {
    void runCycle();
  }, CADENCE_MS);
  timer.unref?.();

  let stopped = false;
  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    configureHealthSink(noopSink);
    try {
      await withTimeout(flushBuffers(new Date()), CYCLE_BUDGET_MS);
    } catch {
      // Best effort final flush on shutdown.
    }
    activeStop = undefined;
  };
  activeStop = stop;
  return stop;
}
