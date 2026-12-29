import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import { setupAdminDb, teardownAdminDb } from "./helpers/adminFixture.js";
import {
  ensureHealthIndexes,
  getHealth,
  readHealthSamples,
  writeHealthSample,
  type HealthSample,
} from "../src/modules/monitoring/index.js";
import { configureHealthSink } from "../src/shared/libs/healthPort.js";
import { upstreamFetchJson } from "../src/modules/integrations/drivers/upstreamHttp.js";

const NOW = new Date("2026-12-29T12:00:00.000Z");
const SAMPLE_KEYS = [
  "_id",
  "instanceId",
  "component",
  "cycle",
  "role",
  "kind",
  "observedAt",
  "status",
  "reason",
  "lastSuccessAt",
  "latencyMs",
  "failureCategory",
  "metrics",
].sort();
const CONFIG_ENV_KEYS = [
  "ADMIN_HEALTH_PROBES_ENABLED",
  "MINIO_ENDPOINT",
  "MINIO_ACCESS_KEY",
  "MINIO_SECRET_KEY",
  "MINIO_BUCKET",
  "MINIO_REGION",
  "VAPID_PUBLIC_KEY",
  "VAPID_PRIVATE_KEY",
  "VAPID_SUBJECT",
  "INTEGRATIONS_ENCRYPTION_KEY",
  "INTEGRATIONS_PUBLIC_API_URL",
  "INTEGRATIONS_FRONTEND_URL",
  "GOOGLE_OAUTH_CLIENT_ID",
  "GOOGLE_OAUTH_CLIENT_SECRET",
  "MICROSOFT_OAUTH_CLIENT_ID",
  "MICROSOFT_OAUTH_CLIENT_SECRET",
];

const samples = () => mongoose.connection.collection("health_samples");

function workerSample(
  overrides: Partial<Omit<HealthSample, "_id">> = {},
): Omit<HealthSample, "_id"> {
  return {
    instanceId: "worker-a",
    component: "notificationWorker",
    cycle: 100,
    role: "worker",
    kind: "worker",
    observedAt: NOW,
    status: "ok",
    reason: null,
    lastSuccessAt: NOW,
    latencyMs: null,
    failureCategory: null,
    metrics: { scanned: 5, inserted: 2, samplesDropped: 0 },
    ...overrides,
  };
}

async function withEnv(
  overrides: Record<string, string | undefined>,
  run: () => Promise<void>,
): Promise<void> {
  const previous = new Map<string, string | undefined>();
  for (const [key, value] of Object.entries(overrides)) {
    previous.set(key, process.env[key]);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await samples().deleteMany({});
});
afterEach(() => {
  configureHealthSink({
    connector() {},
    push() {},
    scan() {},
  });
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("admin health signal collection", () => {
  it("deduplicates one sample per instance cycle with monotonic max counters and no metadata", async () => {
    const sentinel = "SENTINEL-admin-signal-private@example.test";
    const extra = {
      metadata: { secret: sentinel },
      email: sentinel,
      accountId: sentinel,
      token: sentinel,
      payload: sentinel,
      rawError: sentinel,
    };

    await writeHealthSample(workerSample() as Omit<HealthSample, "_id">);
    await writeHealthSample({
      ...workerSample({
        observedAt: new Date(NOW.getTime() + 5_000),
        status: "degraded",
        reason: "UNKNOWN",
        failureCategory: "UNKNOWN",
        lastSuccessAt: new Date(NOW.getTime() - 3_600_000),
        metrics: { scanned: 3, inserted: 7, samplesDropped: 1 },
      }),
      ...extra,
    } as unknown as Omit<HealthSample, "_id">);
    await writeHealthSample({
      ...workerSample({
        metrics: { scanned: 9, inserted: 1, samplesDropped: 1 },
      }),
      ...extra,
    } as unknown as Omit<HealthSample, "_id">);

    const docs = await samples().find({}).toArray();
    expect(docs).toHaveLength(1);
    const stored = docs[0];
    expect(stored._id).toBe("worker-a:notificationWorker:100");
    expect(Object.keys(stored).sort()).toEqual(SAMPLE_KEYS);
    expect(stored).toMatchObject({
      instanceId: "worker-a",
      component: "notificationWorker",
      cycle: 100,
      role: "worker",
      kind: "worker",
      observedAt: NOW,
      status: "ok",
      reason: null,
      lastSuccessAt: NOW,
      failureCategory: null,
      metrics: { scanned: 9, inserted: 7, samplesDropped: 1 },
    });
    expect(stored.metrics).toEqual({
      scanned: 9,
      inserted: 7,
      samplesDropped: 1,
    });
    expect(JSON.stringify(stored)).not.toContain(sentinel);

    const retained = await readHealthSamples(NOW);
    expect(retained).toHaveLength(1);
    expect(retained[0].metrics).toEqual({
      scanned: 9,
      inserted: 7,
      samplesDropped: 1,
    });
    expect(JSON.stringify(retained)).not.toContain(sentinel);
  });

  it("creates unique and seven-day TTL indexes without dropping others and enforces the read cutoff", async () => {
    await samples().createIndex({ component: 1 }, { name: "keep_component" });
    await ensureHealthIndexes();
    await ensureHealthIndexes();

    const indexes = await samples().indexes();
    const unique = indexes.find(
      (index) => index.name === "health_sample_unique",
    );
    const ttl = indexes.find((index) => index.name === "health_retention_7d");
    expect(unique).toMatchObject({
      key: { instanceId: 1, component: 1, cycle: 1 },
      unique: true,
    });
    expect(ttl).toMatchObject({
      key: { observedAt: 1 },
      expireAfterSeconds: 604_800,
    });
    expect(indexes.some((index) => index.name === "keep_component")).toBe(true);

    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    await writeHealthSample(
      workerSample({
        component: "mongodb",
        role: "api",
        kind: "mongodb",
        instanceId: "expired-api",
        cycle: 101,
        observedAt: new Date(NOW.getTime() - sevenDays - 1),
        lastSuccessAt: null,
        metrics: {},
      }),
    );
    await writeHealthSample(
      workerSample({
        component: "mongodb",
        role: "api",
        kind: "mongodb",
        instanceId: "boundary-api",
        cycle: 102,
        observedAt: new Date(NOW.getTime() - sevenDays),
        metrics: {},
      }),
    );

    const retained = await readHealthSamples(NOW);
    expect(retained.map((sample) => sample.instanceId)).toEqual([
      "boundary-api",
    ]);
  });

  it("ignores disallowed samples and reports failed checks or missing config without secrets", async () => {
    const sentinel = "SENTINEL-health-secret-token";
    await writeHealthSample({
      ...workerSample(),
      component: "private-connector" as HealthSample["component"],
    });
    await writeHealthSample({
      ...workerSample(),
      instanceId: `${sentinel}/invalid`,
      cycle: 103,
    });
    expect(await samples().countDocuments()).toBe(0);

    const oldSuccess = new Date(NOW.getTime() - 3_600_000);
    await writeHealthSample(
      workerSample({
        observedAt: NOW,
        status: "degraded",
        reason: "TIMEOUT",
        lastSuccessAt: oldSuccess,
        failureCategory: "TIMEOUT",
        metrics: { scanned: 3, inserted: 0, samplesDropped: 0 },
      }),
    );

    await withEnv(
      Object.fromEntries(CONFIG_ENV_KEYS.map((key) => [key, undefined])),
      async () => {
        await withEnv({ ADMIN_HEALTH_PROBES_ENABLED: "true" }, async () => {
          const health = await getHealth(NOW);
          expect(JSON.stringify(health)).not.toContain(sentinel);
          expect(health.overall).toBe("degraded");
          const worker = health.components.find(
            (component) => component.id === "notificationWorker",
          );
          expect(worker).toMatchObject({
            status: "degraded",
            reason: "TIMEOUT",
            observedAt: NOW.toISOString(),
            lastSuccessAt: oldSuccess.toISOString(),
          });
          expect(worker?.metrics).toEqual({
            scanned: 3,
            inserted: 0,
            samplesDropped: 0,
          });
          for (const id of [
            "mongodb",
            "api",
            "storage",
            "push",
            "connector:gmail",
          ] as const) {
            const component = health.components.find((item) => item.id === id);
            expect(component).toMatchObject({ status: "unknown" });
            expect([
              "NO_SAMPLE",
              "NO_RECENT_TRAFFIC",
              "NOT_CONFIGURED",
            ]).toContain(component?.reason);
          }
          expect(
            health.components.find((item) => item.id === "storage")?.status,
          ).toBe("unknown");
        });
      },
    );
  });

  it("records closed passive connector outcomes from fake upstream failures without private content", async () => {
    const sentinel = "SENTINEL-upstream-token@example.test";
    const events: Array<[string, string]> = [];
    configureHealthSink({
      connector: (source, outcome) => events.push([source, outcome]),
      push() {},
      scan() {},
    });

    const fakeFetch = (respond: () => Response): typeof globalThis.fetch =>
      (async () => respond()) as unknown as typeof globalThis.fetch;

    await expect(
      upstreamFetchJson(
        fakeFetch(
          () =>
            new Response(JSON.stringify({ error: `Bearer ${sentinel}` }), {
              status: 401,
            }),
        ),
        "https://gmail.example.invalid/messages",
        { source: "gmail", timeoutMs: 50 },
      ),
    ).rejects.toMatchObject({ code: "CONNECTOR_REAUTH_REQUIRED" });

    await expect(
      upstreamFetchJson(
        fakeFetch(
          () =>
            new Response(JSON.stringify({ error: sentinel }), { status: 429 }),
        ),
        "https://gmail.example.invalid/messages",
        { source: "gmail", timeoutMs: 50 },
      ),
    ).rejects.toMatchObject({ code: "CONNECTOR_RATE_LIMITED" });

    await expect(
      upstreamFetchJson(
        fakeFetch(
          () =>
            new Response(JSON.stringify({ error: sentinel }), { status: 500 }),
        ),
        "https://outlook.example.invalid/messages",
        { source: "outlook", timeoutMs: 50 },
      ),
    ).rejects.toMatchObject({ code: "CONNECTOR_UPSTREAM_ERROR" });

    await expect(
      upstreamFetchJson(
        fakeFetch(() => new Response("not-json", { status: 200 })),
        "https://teams.example.invalid/messages",
        { source: "teams", timeoutMs: 50 },
      ),
    ).rejects.toMatchObject({ code: "CONNECTOR_UPSTREAM_ERROR" });

    const networkFailure = (async () => {
      throw new TypeError(`connect failed with ${sentinel}`);
    }) as unknown as typeof globalThis.fetch;
    await expect(
      upstreamFetchJson(
        networkFailure,
        "https://gmail.example.invalid/messages",
        { source: "gmail", timeoutMs: 50 },
      ),
    ).rejects.toBeInstanceOf(Error);

    const success = await upstreamFetchJson<{ ok: boolean }>(
      fakeFetch(
        () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      ),
      "https://gmail.example.invalid/messages",
      { source: "gmail", timeoutMs: 50 },
    );
    expect(success).toEqual({ ok: true });

    const allowed = new Set([
      "SUCCESS",
      "AUTH",
      "TIMEOUT",
      "RATE_LIMITED",
      "UNAVAILABLE",
      "INVALID_RESPONSE",
      "UNKNOWN",
    ]);
    expect(events).toEqual([
      ["gmail", "AUTH"],
      ["gmail", "RATE_LIMITED"],
      ["outlook", "UNAVAILABLE"],
      ["teams", "INVALID_RESPONSE"],
      ["gmail", "UNKNOWN"],
      ["gmail", "SUCCESS"],
    ]);
    for (const [, outcome] of events) {
      expect(allowed.has(outcome)).toBe(true);
    }
    expect(JSON.stringify(events)).not.toContain(sentinel);
  });
});
