import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  headBucket: vi.fn(),
  put: vi.fn(),
  get: vi.fn(),
  remove: vi.fn(),
  list: vi.fn(),
  writeHealthSample: vi.fn(),
  ensureHealthIndexes: vi.fn(),
  ping: vi.fn(),
}));

vi.mock("../src/shared/libs/objectStorage.js", () => ({
  objectStorage: {
    headBucket: mocks.headBucket,
    put: mocks.put,
    get: mocks.get,
    remove: mocks.remove,
    list: mocks.list,
  },
}));

vi.mock("../src/modules/monitoring/healthSamples.js", () => ({
  writeHealthSample: mocks.writeHealthSample,
  ensureHealthIndexes: mocks.ensureHealthIndexes,
}));

vi.mock("mongoose", () => ({
  default: {
    connection: {
      readyState: 1,
      db: { command: mocks.ping },
    },
  },
}));

import { startHealthMonitoring } from "../src/modules/monitoring/probes.js";
import {
  configureHealthSink,
  recordConnector,
  recordPush,
  recordScan,
} from "../src/shared/libs/healthPort.js";

const NOW = new Date("2026-12-29T12:00:00.000Z");
const ENV_KEYS = [
  "ADMIN_HEALTH_PROBES_ENABLED",
  "MINIO_ENDPOINT",
  "MINIO_ACCESS_KEY",
  "MINIO_SECRET_KEY",
  "MINIO_BUCKET",
  "MINIO_REGION",
];
let savedEnv: Record<string, string | undefined> = {};

interface WrittenSample {
  instanceId: string;
  component: string;
  cycle: number;
  role: string;
  kind: string;
  observedAt: Date;
  status: string;
  reason: string | null;
  lastSuccessAt: Date | null;
  latencyMs: number | null;
  failureCategory: string | null;
  metrics: Record<string, number | null>;
}

const written = (): WrittenSample[] =>
  mocks.writeHealthSample.mock.calls.map((call) => call[0] as WrittenSample);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.resetAllMocks();
  savedEnv = {};
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.ADMIN_HEALTH_PROBES_ENABLED = "true";
  process.env.MINIO_ENDPOINT = "http://127.0.0.1:9000";
  process.env.MINIO_ACCESS_KEY = "test-access";
  process.env.MINIO_SECRET_KEY = "test-secret";
  process.env.MINIO_BUCKET = "orbit-test-bucket";
  mocks.ensureHealthIndexes.mockResolvedValue(undefined);
  mocks.writeHealthSample.mockResolvedValue(undefined);
  mocks.ping.mockResolvedValue(undefined);
  mocks.headBucket.mockResolvedValue(true);
});

afterEach(() => {
  configureHealthSink({
    connector() {},
    push() {},
    scan() {},
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("health probe ports", () => {
  it("bounds hanging ping and storage checks to 2s and writes closed timeout samples", async () => {
    mocks.ping.mockReturnValue(new Promise(() => {}));
    mocks.headBucket.mockReturnValue(new Promise(() => {}));

    const stop = startHealthMonitoring("api");
    try {
      await vi.advanceTimersByTimeAsync(1_999);
      expect(
        written().some(
          (sample) =>
            sample.component === "mongodb" || sample.component === "storage",
        ),
      ).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      const samples = written();
      const mongo = samples.find((sample) => sample.component === "mongodb");
      const storage = samples.find((sample) => sample.component === "storage");
      expect(mongo).toMatchObject({
        status: "unavailable",
        reason: "TIMEOUT",
        failureCategory: "TIMEOUT",
        lastSuccessAt: null,
        latencyMs: null,
      });
      expect(storage).toMatchObject({
        status: "unavailable",
        reason: "TIMEOUT",
        failureCategory: "TIMEOUT",
        lastSuccessAt: null,
        latencyMs: null,
      });
      expect(
        samples.find((sample) => sample.component === "api"),
      ).toMatchObject({
        status: "ok",
        role: "api",
        kind: "api",
      });
      expect(mocks.ping).toHaveBeenCalledWith(
        { ping: 1, maxTimeMS: 2000 },
        { timeoutMS: 2000 },
      );
      expect(mocks.headBucket).toHaveBeenCalledTimes(1);
      expect(mocks.headBucket).toHaveBeenCalledWith();
      expect(mocks.put).not.toHaveBeenCalled();
      expect(mocks.get).not.toHaveBeenCalled();
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(mocks.list).not.toHaveBeenCalled();
    } finally {
      await stop();
    }
  });

  it("stops a cycle at the 10s total budget with a sanitized warning", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.writeHealthSample.mockImplementation(
      () => new Promise<never>(() => {}),
    );

    const stop = startHealthMonitoring("api");
    try {
      await vi.advanceTimersByTimeAsync(9_999);
      expect(warn).not.toHaveBeenCalledWith("Health probe cycle failed");

      await vi.advanceTimersByTimeAsync(1);
      expect(warn).toHaveBeenCalledWith("Health probe cycle failed");
      expect(JSON.stringify(warn.mock.calls)).not.toContain("timeout");
    } finally {
      await stop();
    }
  });

  it("maps rejected dependency checks to closed categories without leaking error text", async () => {
    const sentinel = "SENTINEL-credential-secret-token";
    mocks.ping.mockRejectedValue(new Error(`auth failed ${sentinel}`));
    mocks.headBucket.mockRejectedValue(new Error(`bucket ${sentinel}`));

    const stop = startHealthMonitoring("api");
    try {
      await vi.advanceTimersByTimeAsync(0);
      const samples = written();
      const mongo = samples.find((sample) => sample.component === "mongodb");
      const storage = samples.find((sample) => sample.component === "storage");
      expect(mongo).toMatchObject({
        status: "unavailable",
        reason: "UNAVAILABLE",
        failureCategory: "UNAVAILABLE",
        lastSuccessAt: null,
      });
      expect(storage).toMatchObject({
        status: "unavailable",
        reason: "UNAVAILABLE",
        failureCategory: "UNAVAILABLE",
        lastSuccessAt: null,
      });
      expect(JSON.stringify(samples)).not.toContain(sentinel);
    } finally {
      await stop();
    }
  });

  it("does not run probes or configure sinks while probes are disabled", async () => {
    delete process.env.ADMIN_HEALTH_PROBES_ENABLED;
    const stop = startHealthMonitoring("api");
    try {
      recordPush("delivered");
      recordConnector("gmail", "SUCCESS");
      recordScan(true, 1, 1);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(mocks.ping).not.toHaveBeenCalled();
      expect(mocks.headBucket).not.toHaveBeenCalled();
      expect(mocks.writeHealthSample).not.toHaveBeenCalled();
    } finally {
      await stop();
    }
  });

  it("keeps an idle worker silent and flushes passive push and connector deltas once per cycle", async () => {
    const stop = startHealthMonitoring("worker");
    try {
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.writeHealthSample).not.toHaveBeenCalled();

      recordPush("delivered");
      recordPush("suppressed");
      recordConnector("gmail", "AUTH");
      recordConnector("gmail", "RATE_LIMITED");
      recordConnector("outlook", "SUCCESS");
      recordScan(false, 0, 0);

      await vi.advanceTimersByTimeAsync(0);
      const afterScan = written();
      expect(afterScan).toHaveLength(1);
      expect(afterScan[0]).toMatchObject({
        component: "notificationWorker",
        role: "worker",
        kind: "worker",
        observedAt: new Date(NOW.getTime() + 60_000),
        status: "degraded",
        reason: "UNKNOWN",
        failureCategory: "UNKNOWN",
        lastSuccessAt: null,
        metrics: { scanned: 0, inserted: 0, samplesDropped: 0 },
      });

      await vi.advanceTimersByTimeAsync(59_999);
      expect(written()).toHaveLength(1);

      await vi.advanceTimersByTimeAsync(1);
      const afterFlush = written();
      const push = afterFlush.find((sample) => sample.component === "push");
      const gmail = afterFlush.find(
        (sample) => sample.component === "connector:gmail",
      );
      const outlook = afterFlush.find(
        (sample) => sample.component === "connector:outlook",
      );
      expect(push).toMatchObject({
        status: "ok",
        metrics: {
          attempts: 1,
          delivered: 1,
          failed: 0,
          gone: 0,
          suppressed: 1,
        },
      });
      expect(push?.lastSuccessAt).toBeInstanceOf(Date);
      expect(gmail).toMatchObject({
        status: "ok",
        lastSuccessAt: null,
        metrics: {
          success: 0,
          reauthRequired: 1,
          timeout: 0,
          rateLimited: 1,
          unavailable: 0,
          invalidResponse: 0,
          unknown: 0,
        },
      });
      expect(outlook).toMatchObject({
        metrics: { success: 1, reauthRequired: 0 },
      });
      expect(outlook?.lastSuccessAt).toBeInstanceOf(Date);
      expect(afterFlush).toHaveLength(4);
      expect(JSON.stringify(afterFlush)).not.toContain("metadata");

      recordScan(true, 5, 2);
      const succeeded = written().at(-1);
      expect(succeeded).toMatchObject({
        component: "notificationWorker",
        status: "ok",
        reason: null,
        failureCategory: null,
        metrics: { scanned: 5, inserted: 2, samplesDropped: 0 },
      });
      expect(succeeded?.lastSuccessAt).toBeInstanceOf(Date);
    } finally {
      await stop();
    }
  });
});
