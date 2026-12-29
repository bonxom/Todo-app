import mongoose from "mongoose";
import request from "supertest";
import { generateVAPIDKeys } from "web-push";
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
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

const NOW = new Date("2026-12-29T12:00:00.000Z");
const HEALTH_KEYS = [
  "asOf",
  "cadenceSeconds",
  "components",
  "overall",
  "probesEnabled",
  "retentionDays",
  "staleAfterSeconds",
];
const COMPONENT_KEYS = [
  "ageSeconds",
  "id",
  "instances",
  "kind",
  "lastSuccessAt",
  "metrics",
  "observedAt",
  "reason",
  "status",
  "windowSeconds",
];
const IDS = [
  "api",
  "mongodb",
  "storage",
  "notificationWorker",
  "push",
  "connector:gmail",
  "connector:outlook",
  "connector:teams",
] as const;
type Id = (typeof IDS)[number];
const KIND: Record<Id, string> = {
  api: "api",
  mongodb: "mongodb",
  storage: "storage",
  notificationWorker: "worker",
  push: "push",
  "connector:gmail": "connector",
  "connector:outlook": "connector",
  "connector:teams": "connector",
};
const METRIC_KEYS: Record<Id, string[]> = {
  api: [],
  mongodb: [],
  storage: [],
  notificationWorker: ["inserted", "samplesDropped", "scanned"],
  push: ["attempts", "delivered", "failed", "gone", "suppressed"],
  "connector:gmail": [
    "invalidResponse",
    "rateLimited",
    "reauthRequired",
    "success",
    "timeout",
    "unavailable",
    "unknown",
  ],
  "connector:outlook": [],
  "connector:teams": [],
};
for (const id of ["connector:outlook", "connector:teams"] as const) {
  METRIC_KEYS[id] = METRIC_KEYS["connector:gmail"];
}
const INTEGRATION_ENV = {
  INTEGRATIONS_ENCRYPTION_KEY: "a".repeat(64),
  INTEGRATIONS_PUBLIC_API_URL: "https://api.orbit.test",
  INTEGRATIONS_FRONTEND_URL: "https://orbit.test",
  GOOGLE_OAUTH_CLIENT_ID: "test-google-client",
  GOOGLE_OAUTH_CLIENT_SECRET: "test-google-secret",
  MICROSOFT_OAUTH_CLIENT_ID: "test-microsoft-client",
  MICROSOFT_OAUTH_CLIENT_SECRET: "test-microsoft-secret",
};
const OFF = Object.fromEntries(
  [
    ...Object.keys(INTEGRATION_ENV),
    "VAPID_PUBLIC_KEY",
    "VAPID_PRIVATE_KEY",
    "VAPID_SUBJECT",
  ].map((key) => [key, undefined]),
);
const VAPID = generateVAPIDKeys();
const PUSH_ENV = {
  VAPID_PUBLIC_KEY: VAPID.publicKey,
  VAPID_PRIVATE_KEY: VAPID.privateKey,
  VAPID_SUBJECT: "mailto:admin-health@orbit.test",
};
const ON = {
  ADMIN_HEALTH_PROBES_ENABLED: "true",
  ...INTEGRATION_ENV,
  ...PUSH_ENV,
};

interface Component {
  id: Id;
  kind: string;
  status: string;
  reason: string | null;
  observedAt: string | null;
  lastSuccessAt: string | null;
  ageSeconds: number | null;
  windowSeconds: number | null;
  instances: { fresh: number; stale: number };
  metrics: Record<string, number | null>;
}
interface Health {
  asOf: string;
  probesEnabled: boolean;
  cadenceSeconds: number;
  staleAfterSeconds: number;
  retentionDays: number;
  overall: string;
  components: Component[];
}

const samples = () => mongoose.connection.collection("health_samples");
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1000);
const metricDefaults = (id: Id): Record<string, number> =>
  Object.fromEntries(METRIC_KEYS[id].map((key) => [key, 0]));

function row(
  id: Id,
  opts: {
    instanceId?: string;
    secondsAgo?: number;
    status?: "ok" | "degraded" | "unavailable";
    reason?: string | null;
    lastSuccessAt?: Date | null;
    metrics?: Record<string, number | null>;
    extra?: Record<string, unknown>;
  } = {},
): Record<string, unknown> {
  const observedAt = at(opts.secondsAgo ?? 60);
  const instanceId =
    opts.instanceId ?? `i-${id.replace(/[^A-Za-z0-9._-]/g, "-")}`;
  return {
    _id: `${instanceId}:${id}:${Math.floor(observedAt.getTime() / 60_000)}`,
    instanceId,
    component: id,
    cycle: Math.floor(observedAt.getTime() / 60_000),
    role: ["notificationWorker", "push"].includes(id) ? "worker" : "api",
    kind: KIND[id],
    observedAt,
    status: opts.status ?? "ok",
    reason: opts.reason ?? null,
    lastSuccessAt:
      opts.lastSuccessAt === undefined ? observedAt : opts.lastSuccessAt,
    latencyMs: null,
    failureCategory: null,
    metrics: { ...metricDefaults(id), ...(opts.metrics ?? {}) },
    ...(opts.extra ?? {}),
  };
}

function healthyRows(
  overrides: Partial<Record<Id, Record<string, unknown>>> = {},
): Array<Record<string, unknown>> {
  const metricRows: Partial<Record<Id, Record<string, number>>> = {
    notificationWorker: { scanned: 2, inserted: 1, samplesDropped: 0 },
    push: { attempts: 1, delivered: 1, failed: 0, gone: 0, suppressed: 0 },
    "connector:gmail": { success: 1 },
    "connector:outlook": { success: 1 },
    "connector:teams": { success: 1 },
  };
  return IDS.map((id) =>
    row(id, {
      secondsAgo: 60,
      metrics: metricRows[id],
      ...(overrides[id] ?? {}),
    }),
  );
}

async function seed(
  rows: Array<Record<string, unknown>>,
  replace = true,
): Promise<void> {
  if (replace) await samples().deleteMany({});
  if (rows.length > 0) await samples().insertMany(rows);
}

async function seedComponent(
  id: Id,
  rows: Array<Record<string, unknown>>,
): Promise<void> {
  await samples().deleteMany({ component: id });
  if (rows.length > 0) await samples().insertMany(rows);
}

function getComponent(body: Health, id: Id): Component {
  const found = body.components.find((component) => component.id === id);
  expect(found).toBeDefined();
  if (!found) throw new Error(`Missing ${id}`);
  return found;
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

async function readHealth(token: string): Promise<Health> {
  const response = await api(token)
    .get("/api/admin/health")
    .expect("Cache-Control", "private, no-store")
    .expect(200);
  return response.body as Health;
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("admin platform health", () => {
  it("requires active ADMIN authentication and no-store errors", async () => {
    const { admin, user } = await seedAccounts();
    const anonymous = await request(app).get("/api/admin/health").expect(401);
    expect(anonymous.headers["cache-control"]).toBe("private, no-store");
    const forbidden = await api(user.token)
      .get("/api/admin/health")
      .set("x-role", "ADMIN")
      .expect(403);
    expect(forbidden.headers["cache-control"]).toBe("private, no-store");
    await mongoose.connection
      .collection("users")
      .updateOne(
        { _id: new mongoose.Types.ObjectId(admin.id) },
        { $set: { status: "SUSPENDED" } },
      );
    const suspended = await api(admin.token)
      .get("/api/admin/health")
      .expect(401);
    expect(suspended.headers["cache-control"]).toBe("private, no-store");
  });

  it("returns all eight unknown PROBES_DISABLED while probes are off without write permission", async () => {
    const { admin } = await seedAccounts();
    await withEnv(
      {
        ADMIN_HEALTH_PROBES_ENABLED: undefined,
        ADMIN_WRITES_ENABLED: undefined,
      },
      async () => {
        const health = await readHealth(admin.token);
        expect(Object.keys(health).sort()).toEqual([...HEALTH_KEYS].sort());
        expect(health).toMatchObject({
          asOf: NOW.toISOString(),
          probesEnabled: false,
          cadenceSeconds: 60,
          staleAfterSeconds: 180,
          retentionDays: 7,
          overall: "unknown",
        });
        expect(health.components.map((c) => c.id)).toEqual(IDS);
        for (const component of health.components) {
          expect(Object.keys(component).sort()).toEqual(
            [...COMPONENT_KEYS].sort(),
          );
          expect(Object.keys(component.instances).sort()).toEqual([
            "fresh",
            "stale",
          ]);
          expect(component.kind).toBe(KIND[component.id]);
          expect(component.status).toBe("unknown");
          expect(component.reason).toBe("PROBES_DISABLED");
          expect(component.instances).toEqual({ fresh: 0, stale: 0 });
          expect(
            Object.values(component.metrics).every((value) => value === null),
          ).toBe(true);
        }
      },
    );
  });

  it("keeps missing data unknown with null counters and never fabricates zeros", async () => {
    const { admin } = await seedAccounts();
    await seed([]);
    await withEnv(ON, async () => {
      const health = await readHealth(admin.token);
      expect(health.probesEnabled).toBe(true);
      expect(health.overall).toBe("unknown");
      for (const id of IDS) {
        const component = getComponent(health, id);
        expect(component.status).toBe("unknown");
        expect(component.observedAt).toBeNull();
        expect(component.lastSuccessAt).toBeNull();
        expect(component.ageSeconds).toBeNull();
        expect(component.reason).toBe(
          id === "api" ||
            id === "mongodb" ||
            id === "storage" ||
            id === "notificationWorker"
            ? "NO_SAMPLE"
            : "NO_RECENT_TRAFFIC",
        );
        expect(Object.keys(component.metrics).sort()).toEqual(METRIC_KEYS[id]);
        expect(
          Object.values(component.metrics).every((value) => value === null),
        ).toBe(true);
      }
    });
  });

  it("returns the exact Health contract for fresh ok sources and allowlisted metrics", async () => {
    const { admin } = await seedAccounts();
    await seed(healthyRows());
    await withEnv(ON, async () => {
      const health = await readHealth(admin.token);
      expect(Object.keys(health).sort()).toEqual([...HEALTH_KEYS].sort());
      expect(health).toMatchObject({
        asOf: NOW.toISOString(),
        probesEnabled: true,
        cadenceSeconds: 60,
        staleAfterSeconds: 180,
        retentionDays: 7,
        overall: "ok",
      });
      expect(health.components.map((c) => c.id)).toEqual(IDS);
      for (const component of health.components) {
        expect(Object.keys(component).sort()).toEqual(
          [...COMPONENT_KEYS].sort(),
        );
        expect(component.kind).toBe(KIND[component.id]);
        expect(component.status).toBe("ok");
        expect(component.reason).toBeNull();
        expect(component.observedAt).toBe(at(60).toISOString());
        expect(component.lastSuccessAt).toBe(at(60).toISOString());
        expect(component.ageSeconds).toBe(60);
        expect(component.instances).toEqual({ fresh: 1, stale: 0 });
        expect(Object.keys(component.metrics).sort()).toEqual(
          METRIC_KEYS[component.id],
        );
        expect(component.windowSeconds).toBe(
          ["notificationWorker", "push"].includes(component.id) ||
            component.id.startsWith("connector:")
            ? 900
            : null,
        );
      }
      expect(getComponent(health, "api").metrics).toEqual({});
      expect(getComponent(health, "notificationWorker").metrics).toEqual({
        scanned: 2,
        inserted: 1,
        samplesDropped: 0,
      });
      expect(getComponent(health, "push").metrics).toEqual({
        attempts: 1,
        delivered: 1,
        failed: 0,
        gone: 0,
        suppressed: 0,
      });
      expect(getComponent(health, "connector:teams").metrics).toEqual({
        success: 1,
        reauthRequired: 0,
        timeout: 0,
        rateLimited: 0,
        unavailable: 0,
        invalidResponse: 0,
        unknown: 0,
      });
    });
  });

  it("shows failed worker scans separately from old success, detects a stopped worker and recovers", async () => {
    const { admin } = await seedAccounts();
    await withEnv(ON, async () => {
      await seed(
        healthyRows({
          notificationWorker: {
            secondsAgo: 30,
            status: "degraded",
            reason: "TIMEOUT",
            lastSuccessAt: at(3_600),
            metrics: { scanned: 3, inserted: 0, samplesDropped: 0 },
          },
        }),
      );
      let health = await readHealth(admin.token);
      expect(health.overall).toBe("degraded");
      let worker = getComponent(health, "notificationWorker");
      expect(worker).toMatchObject({
        status: "degraded",
        reason: "TIMEOUT",
        observedAt: at(30).toISOString(),
        lastSuccessAt: at(3_600).toISOString(),
      });
      expect(worker.metrics).toEqual({
        scanned: 3,
        inserted: 0,
        samplesDropped: 0,
      });

      await seed(
        healthyRows({
          notificationWorker: { secondsAgo: 240 },
        }),
      );
      health = await readHealth(admin.token);
      expect(health.overall).toBe("stale");
      worker = getComponent(health, "notificationWorker");
      expect(worker).toMatchObject({
        status: "stale",
        observedAt: at(240).toISOString(),
        ageSeconds: 240,
      });

      await samples().deleteMany({ component: "notificationWorker" });
      await seedComponent("notificationWorker", [
        row("notificationWorker", {
          secondsAgo: 30,
          metrics: { scanned: 1, inserted: 1, samplesDropped: 0 },
        }),
      ]);
      health = await readHealth(admin.token);
      expect(health.overall).toBe("ok");
      expect(getComponent(health, "notificationWorker")).toMatchObject({
        status: "ok",
        observedAt: at(30).toISOString(),
        ageSeconds: 30,
      });
    });
  });

  it("sums distinct cycles and duplicate worker cycle rows once and flags duplicate instances", async () => {
    const { admin } = await seedAccounts();
    await withEnv(ON, async () => {
      const others = healthyRows().filter(
        (entry) => entry.component !== "notificationWorker",
      );
      const first = row("notificationWorker", {
        instanceId: "worker-a",
        secondsAgo: 60,
        metrics: { scanned: 5, inserted: 2, samplesDropped: 1 },
      });
      const duplicate = {
        ...first,
        _id: "worker-a:notificationWorker:duplicate-replay",
        metrics: { scanned: 5, inserted: 2, samplesDropped: 1 },
      };
      const earlier = row("notificationWorker", {
        instanceId: "worker-a",
        secondsAgo: 120,
        metrics: { scanned: 4, inserted: 1, samplesDropped: 0 },
      });
      const secondWorker = row("notificationWorker", {
        instanceId: "worker-b",
        secondsAgo: 60,
        metrics: { scanned: 3, inserted: 1, samplesDropped: 0 },
      });
      await seed([...others, first, duplicate, earlier, secondWorker]);
      const health = await readHealth(admin.token);
      const worker = getComponent(health, "notificationWorker");
      expect(worker.status).toBe("degraded");
      expect(worker.reason).toBe("DUPLICATE_INSTANCES");
      expect(worker.instances).toEqual({ fresh: 2, stale: 0 });
      expect(worker.metrics).toEqual({
        scanned: 12,
        inserted: 4,
        samplesDropped: 1,
      });
    });
  });

  it("degrades a stale API instance within 15 minutes and treats absent instances as scaled down after", async () => {
    const { admin } = await seedAccounts();
    await withEnv(ON, async () => {
      await seed([
        ...healthyRows(),
        row("api", { instanceId: "api-stopped", secondsAgo: 240 }),
      ]);
      let health = await readHealth(admin.token);
      expect(health.overall).toBe("degraded");
      expect(getComponent(health, "api")).toMatchObject({
        status: "degraded",
        reason: "INSTANCE_STALE",
        instances: { fresh: 1, stale: 1 },
        observedAt: at(60).toISOString(),
      });

      await seed([
        ...healthyRows(),
        row("api", { instanceId: "api-old", secondsAgo: 16 * 60 }),
      ]);
      health = await readHealth(admin.token);
      expect(health.overall).toBe("ok");
      expect(getComponent(health, "api")).toMatchObject({
        status: "ok",
        reason: null,
        instances: { fresh: 1, stale: 0 },
      });
    });
  });

  it("isolates dependency degradation, outage and recovery without failing other panels", async () => {
    const { admin } = await seedAccounts();
    await withEnv(ON, async () => {
      await seed(
        healthyRows({
          mongodb: {
            secondsAgo: 10,
            status: "degraded",
            reason: "INVALID_RESPONSE",
          },
        }),
      );
      let health = await readHealth(admin.token);
      expect(health.overall).toBe("degraded");
      expect(getComponent(health, "mongodb").status).toBe("degraded");
      expect(getComponent(health, "storage").status).toBe("ok");
      expect(getComponent(health, "api").status).toBe("ok");

      await seed(
        healthyRows({
          mongodb: { secondsAgo: 10, status: "unavailable", reason: "TIMEOUT" },
          storage: {
            secondsAgo: 10,
            status: "unavailable",
            reason: "UNAVAILABLE",
          },
        }),
      );
      health = await readHealth(admin.token);
      expect(health.overall).toBe("unavailable");
      expect(getComponent(health, "mongodb")).toMatchObject({
        status: "unavailable",
        reason: "TIMEOUT",
      });
      expect(getComponent(health, "storage").status).toBe("unavailable");
      for (const id of [
        "api",
        "notificationWorker",
        "push",
        "connector:gmail",
      ] as const) {
        expect(getComponent(health, id).status).toBe("ok");
      }

      await seed(healthyRows());
      health = await readHealth(admin.token);
      expect(health.overall).toBe("ok");
      expect(getComponent(health, "mongodb").status).toBe("ok");
      expect(getComponent(health, "storage").status).toBe("ok");
    });
  });

  it("applies the seven-day read cutoff while a retained old ok sample is stale", async () => {
    const { admin } = await seedAccounts();
    await withEnv(ON, async () => {
      await seed(
        healthyRows({
          mongodb: { secondsAgo: 604_800 + 1 },
        }),
      );
      let health = await readHealth(admin.token);
      expect(health.overall).toBe("unknown");
      expect(getComponent(health, "mongodb")).toMatchObject({
        status: "unknown",
        reason: "NO_SAMPLE",
        observedAt: null,
      });

      await seed(healthyRows({ mongodb: { secondsAgo: 604_800 } }));
      health = await readHealth(admin.token);
      expect(health.overall).toBe("stale");
      expect(getComponent(health, "mongodb")).toMatchObject({
        status: "stale",
        observedAt: at(604_800).toISOString(),
        ageSeconds: 604_800,
      });
    });
  });

  it("classifies connector windows, reauth-only outcomes and recovery", async () => {
    const { admin } = await seedAccounts();
    await samples().deleteMany({});
    await withEnv(ON, async () => {
      let health = await readHealth(admin.token);
      expect(getComponent(health, "connector:gmail")).toMatchObject({
        status: "unknown",
        reason: "NO_RECENT_TRAFFIC",
        observedAt: null,
      });

      await seedComponent("connector:gmail", [
        row("connector:gmail", {
          secondsAgo: 30,
          metrics: { reauthRequired: 2 },
        }),
      ]);
      health = await readHealth(admin.token);
      expect(getComponent(health, "connector:gmail")).toMatchObject({
        status: "unknown",
        reason: "AUTH_ONLY",
        metrics: { reauthRequired: 2 },
      });

      await seedComponent("connector:gmail", [
        row("connector:gmail", { secondsAgo: 420, metrics: { success: 4 } }),
        row("connector:gmail", { secondsAgo: 30, metrics: { timeout: 3 } }),
      ]);
      health = await readHealth(admin.token);
      expect(getComponent(health, "connector:gmail")).toMatchObject({
        status: "unavailable",
        metrics: { success: 4, timeout: 3 },
      });

      await seedComponent("connector:gmail", [
        row("connector:gmail", {
          secondsAgo: 30,
          metrics: { success: 100, timeout: 1 },
        }),
      ]);
      expect(
        getComponent(await readHealth(admin.token), "connector:gmail").status,
      ).toBe("degraded");

      await seedComponent("connector:gmail", [
        row("connector:gmail", {
          secondsAgo: 540,
          metrics: { success: 7, timeout: 3 },
        }),
        row("connector:gmail", { secondsAgo: 30, metrics: { success: 1 } }),
      ]);
      expect(
        getComponent(await readHealth(admin.token), "connector:gmail").status,
      ).toBe("degraded");

      await seedComponent("connector:gmail", [
        row("connector:gmail", {
          secondsAgo: 540,
          metrics: { success: 12, timeout: 3 },
        }),
        row("connector:gmail", { secondsAgo: 30 }),
      ]);
      expect(
        getComponent(await readHealth(admin.token), "connector:gmail").status,
      ).toBe("ok");

      await seedComponent("connector:gmail", [
        row("connector:gmail", { secondsAgo: 30, metrics: { success: 5 } }),
      ]);
      expect(
        getComponent(await readHealth(admin.token), "connector:gmail"),
      ).toMatchObject({ status: "ok", reason: null });
    });
  });

  it("handles push idle, failing, suppressed and recovery states", async () => {
    const { admin } = await seedAccounts();
    await withEnv(ON, async () => {
      await seedComponent("push", [row("push", { secondsAgo: 30 })]);
      let health = await readHealth(admin.token);
      expect(getComponent(health, "push")).toMatchObject({
        status: "unknown",
        reason: "NO_RECENT_TRAFFIC",
        observedAt: at(30).toISOString(),
      });

      await seedComponent("push", [
        row("push", {
          secondsAgo: 420,
          metrics: { attempts: 1, delivered: 1 },
        }),
        row("push", {
          secondsAgo: 30,
          metrics: { attempts: 3, failed: 2, gone: 1 },
        }),
      ]);
      health = await readHealth(admin.token);
      expect(getComponent(health, "push")).toMatchObject({
        status: "unavailable",
        metrics: { failed: 2, gone: 1 },
      });

      await seedComponent("push", [
        row("push", {
          secondsAgo: 30,
          metrics: { attempts: 10, delivered: 9, failed: 1 },
        }),
      ]);
      expect(getComponent(await readHealth(admin.token), "push").status).toBe(
        "degraded",
      );

      await seedComponent("push", [
        row("push", {
          secondsAgo: 540,
          metrics: { attempts: 10, delivered: 7, failed: 3 },
        }),
        row("push", {
          secondsAgo: 30,
          metrics: { attempts: 1, delivered: 1 },
        }),
      ]);
      expect(getComponent(await readHealth(admin.token), "push").status).toBe(
        "degraded",
      );

      await seedComponent("push", [
        row("push", {
          secondsAgo: 540,
          metrics: { attempts: 15, delivered: 12, failed: 3 },
        }),
        row("push", { secondsAgo: 30 }),
      ]);
      expect(getComponent(await readHealth(admin.token), "push").status).toBe(
        "ok",
      );

      await seedComponent("push", [
        row("push", {
          secondsAgo: 30,
          metrics: { attempts: 5, delivered: 5, suppressed: 3 },
        }),
      ]);
      expect(getComponent(await readHealth(admin.token), "push").status).toBe(
        "ok",
      );
    });
  });

  it("marks push NOT_CONFIGURED without push configuration and redacts responses and logs", async () => {
    const sentinel = "SENTINEL-admin-health-private@example.test";
    const { admin } = await seedAccounts();
    await seed(
      healthyRows({
        api: {
          extra: {
            email: sentinel,
            accountId: sentinel,
            payload: `Bearer ${sentinel}`,
            rawError: sentinel,
            metadata: { secret: sentinel },
          },
        },
      }),
    );
    const logs: string[] = [];
    const capture = (...args: unknown[]) => {
      logs.push(JSON.stringify(args));
    };
    vi.spyOn(console, "log").mockImplementation(capture);
    vi.spyOn(console, "warn").mockImplementation(capture);
    vi.spyOn(console, "error").mockImplementation(capture);
    await withEnv({ ...ON, ...OFF }, async () => {
      const health = await readHealth(admin.token);
      expect(JSON.stringify(health)).not.toContain(sentinel);
      expect(getComponent(health, "push")).toMatchObject({
        status: "unknown",
        reason: "NOT_CONFIGURED",
      });
      const queried = await api(admin.token).get(
        `/api/admin/health?token=${encodeURIComponent(sentinel)}`,
      );
      expect([200, 400]).toContain(queried.status);
      expect(queried.headers["cache-control"]).toBe("private, no-store");
      expect(JSON.stringify(queried.body)).not.toContain(sentinel);
    });
    expect(logs.join("\n")).not.toContain(sentinel);
  });

  it("marks push NOT_CONFIGURED even with failing stored push samples", async () => {
    const { admin } = await seedAccounts();
    await seedComponent("push", [
      row("push", {
        secondsAgo: 30,
        metrics: { attempts: 3, failed: 3 },
      }),
    ]);
    await withEnv({ ...ON, ...OFF }, async () => {
      const health = await readHealth(admin.token);
      expect(getComponent(health, "push")).toMatchObject({
        status: "unknown",
        reason: "NOT_CONFIGURED",
      });
    });
  });
});
