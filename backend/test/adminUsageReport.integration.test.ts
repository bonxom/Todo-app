import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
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

const REPORT_KEYS = [
  "asOf",
  "before",
  "currency",
  "days",
  "from",
  "groupBy",
  "nextCursor",
  "precision",
  "rows",
  "totals",
];
const METRICS_KEYS = [
  "attempts",
  "estimatedCost",
  "inputTokens",
  "latency",
  "operations",
  "outcomes",
  "outputTokens",
];
const OUTCOME_KEYS = ["cancelled", "error", "pending", "success", "unknown"];

interface SeedAttempt {
  ownerId: string;
  groupId: string;
  groupStartedAt?: string;
  startedAt: string;
  feature?: "agent" | "vision" | "chat" | "generate_tasks";
  model?: string;
  outcome?: "pending" | "success" | "error" | "cancelled" | "unknown";
  latencyMs?: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  extra?: Record<string, unknown>;
}

async function seedAttempt(input: SeedAttempt): Promise<string> {
  const _id = randomUUID();
  const startedAt = new Date(input.startedAt);
  const attempts = mongoose.connection.collection<
    Record<string, unknown> & { _id: string }
  >("ai_usage_attempts");
  await attempts.insertOne({
    _id,
    ownerId: new mongoose.Types.ObjectId(input.ownerId),
    groupId: input.groupId,
    groupStartedAt: new Date(input.groupStartedAt ?? input.startedAt),
    startedAt,
    finishedAt: new Date(startedAt.getTime() + 25),
    feature: input.feature ?? "agent",
    model: input.model ?? "unpriced-model-alpha",
    outcome: input.outcome ?? "success",
    latencyMs: input.latencyMs === undefined ? 100 : input.latencyMs,
    inputTokens: input.inputTokens === undefined ? 10 : input.inputTokens,
    outputTokens: input.outputTokens === undefined ? 5 : input.outputTokens,
    ...input.extra,
  });
  return _id;
}

function assertMetrics(value: unknown, expectedKeys = METRICS_KEYS): void {
  const metrics = value as Record<string, unknown>;
  expect(Object.keys(metrics).sort()).toEqual(expectedKeys);
  expect(Object.keys(metrics.outcomes as object).sort()).toEqual(OUTCOME_KEYS);
  expect(Object.keys(metrics.latency as object).sort()).toEqual([
    "averageMs",
    "known",
    "maxMs",
    "totalMs",
  ]);
  expect(Object.keys(metrics.inputTokens as object).sort()).toEqual([
    "known",
    "unknown",
  ]);
  expect(Object.keys(metrics.outputTokens as object).sort()).toEqual([
    "known",
    "unknown",
  ]);
  expect(Object.keys(metrics.estimatedCost as object).sort()).toEqual([
    "currency",
    "microUsd",
    "unknownAttempts",
  ]);
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("admin usage report", () => {
  it("reconciles seeded attempts, groups, outcomes, latency, tokens and exact keys", async () => {
    const { admin, user, other } = await seedAccounts();
    const from = "2026-03-01T00:00:00.000Z";
    const before = "2026-03-04T00:00:00.000Z";
    const g1 = "group-outside-start";
    const g2 = "group-retry";
    const g3 = "group-chat";
    const g4 = "group-other";

    await seedAttempt({
      ownerId: user.id,
      groupId: g1,
      groupStartedAt: "2026-02-28T23:59:59.000Z",
      startedAt: "2026-03-01T00:00:00.000Z",
      latencyMs: 100,
      inputTokens: 0,
      outputTokens: 0,
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: g1,
      groupStartedAt: "2026-02-28T23:59:59.000Z",
      startedAt: "2026-03-01T01:00:00.000Z",
      latencyMs: 200,
      inputTokens: 0,
      outputTokens: 0,
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: g2,
      groupStartedAt: "2026-03-01T02:00:00.000Z",
      startedAt: "2026-03-01T02:00:00.000Z",
      latencyMs: 300,
      inputTokens: 10,
      outputTokens: 5,
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: g2,
      groupStartedAt: "2026-03-01T02:00:00.000Z",
      startedAt: "2026-03-01T03:00:00.000Z",
      outcome: "error",
      latencyMs: null,
      inputTokens: null,
      outputTokens: 4,
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: g3,
      groupStartedAt: "2026-03-02T23:59:59.999Z",
      startedAt: "2026-03-02T23:59:59.999Z",
      feature: "chat",
      model: "unpriced-model-beta",
      outcome: "cancelled",
      latencyMs: null,
      inputTokens: null,
      outputTokens: null,
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: g3,
      groupStartedAt: "2026-03-02T23:59:59.999Z",
      startedAt: "2026-03-03T00:00:00.000Z",
      feature: "chat",
      model: "unpriced-model-beta",
      outcome: "pending",
      latencyMs: 50,
      inputTokens: 7,
      outputTokens: null,
    });
    await seedAttempt({
      ownerId: other.id,
      groupId: g4,
      groupStartedAt: "2026-03-03T23:59:59.999Z",
      startedAt: "2026-03-03T23:59:59.999Z",
      feature: "generate_tasks",
      outcome: "unknown",
      latencyMs: 150,
      inputTokens: 0,
      outputTokens: 2,
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: "group-after-before",
      startedAt: before,
    });

    const response = await api(admin.token)
      .get(`/api/admin/usage?from=${from}&before=${before}`)
      .expect("Cache-Control", "private, no-store")
      .expect(200);
    const report = response.body;
    expect(Object.keys(report).sort()).toEqual(REPORT_KEYS);
    expect(report).toMatchObject({
      from,
      before,
      currency: "USD",
      precision: 6,
      groupBy: "owner",
      nextCursor: null,
    });
    expect(Date.parse(report.asOf)).toBeGreaterThan(0);
    assertMetrics(report.totals);
    expect(report.totals).toMatchObject({
      operations: 3,
      attempts: 7,
      outcomes: {
        success: 3,
        error: 1,
        cancelled: 1,
        pending: 1,
        unknown: 1,
      },
      latency: { known: 5, totalMs: 800, averageMs: 160, maxMs: 300 },
      inputTokens: { known: 5, unknown: 2 },
      outputTokens: { known: 5, unknown: 2 },
      estimatedCost: { currency: "USD", microUsd: null, unknownAttempts: 7 },
    });
    expect(report.days.map((day: { date: string }) => day.date)).toEqual([
      "2026-03-01",
      "2026-03-02",
      "2026-03-03",
    ]);
    const dayKeys = [...METRICS_KEYS, "date"].sort();
    for (const day of report.days) {
      assertMetrics(day, dayKeys);
    }
    expect(report.days).toMatchObject([
      {
        date: "2026-03-01",
        attempts: 4,
        operations: 1,
        outcomes: { success: 3, error: 1 },
        latency: { known: 3, totalMs: 600, averageMs: 200, maxMs: 300 },
      },
      {
        date: "2026-03-02",
        attempts: 1,
        operations: 1,
        outcomes: { cancelled: 1 },
        latency: { known: 0, totalMs: 0, averageMs: null, maxMs: null },
      },
      {
        date: "2026-03-03",
        attempts: 2,
        operations: 1,
        outcomes: { pending: 1, unknown: 1 },
      },
    ]);
    expect(
      report.days.reduce(
        (sum: number, day: { attempts: number }) => sum + day.attempts,
        0,
      ),
    ).toBe(report.totals.attempts);
    expect(report.rows).toHaveLength(2);
    const rowKeys = [...METRICS_KEYS, "key"].sort();
    for (const row of report.rows) {
      assertMetrics(row, rowKeys);
    }
    expect(
      report.rows.map(
        (row: { key: string; attempts: number; operations: number }) => [
          row.key,
          row.attempts,
          row.operations,
        ],
      ),
    ).toEqual([
      [user.id, 6, 2],
      [other.id, 1, 1],
    ]);

    const filtered = await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&ownerId=${user.id}&feature=agent`,
      )
      .expect(200);
    expect(filtered.body.totals).toMatchObject({
      operations: 1,
      attempts: 4,
      outcomes: { success: 3, error: 1, cancelled: 0, pending: 0, unknown: 0 },
    });
    expect(filtered.body.rows).toEqual([
      expect.objectContaining({ key: user.id, attempts: 4, operations: 1 }),
    ]);

    const byModel = await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&groupBy=model&model=unpriced-model-alpha`,
      )
      .expect(200);
    expect(byModel.body.groupBy).toBe("model");
    expect(byModel.body.totals).toMatchObject({ attempts: 5, operations: 2 });
    expect(byModel.body.rows).toEqual([
      expect.objectContaining({
        key: "unpriced-model-alpha",
        attempts: 5,
        operations: 2,
      }),
    ]);

    const byFeature = await api(admin.token)
      .get(`/api/admin/usage?from=${from}&before=${before}&groupBy=feature`)
      .expect(200);
    expect(byFeature.body.rows).toEqual([
      expect.objectContaining({ key: "agent", attempts: 4, operations: 1 }),
      expect.objectContaining({ key: "chat", attempts: 2, operations: 1 }),
      expect.objectContaining({
        key: "generate_tasks",
        attempts: 1,
        operations: 1,
      }),
    ]);
  });

  it("uses a seven-day UTC default window and half-open boundaries", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const asOf = new Date("2026-03-10T12:00:00.000Z");
    vi.setSystemTime(asOf);
    const { admin, user } = await seedAccounts();

    await seedAttempt({
      ownerId: user.id,
      groupId: "before-default-start",
      startedAt: "2026-03-03T23:59:59.999Z",
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: "exact-default-start",
      startedAt: "2026-03-04T00:00:00.000Z",
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: "exact-asof",
      startedAt: asOf.toISOString(),
    });
    await seedAttempt({
      ownerId: user.id,
      groupId: "after-asof",
      startedAt: new Date(asOf.getTime() + 1).toISOString(),
    });

    const response = await api(admin.token).get("/api/admin/usage").expect(200);
    expect(response.body).toMatchObject({
      asOf: asOf.toISOString(),
      from: "2026-03-04T00:00:00.000Z",
      before: asOf.toISOString(),
      groupBy: "owner",
    });
    expect(response.body.days).toHaveLength(7);
    expect(response.body.days.map((d: { date: string }) => d.date)).toEqual([
      "2026-03-04",
      "2026-03-05",
      "2026-03-06",
      "2026-03-07",
      "2026-03-08",
      "2026-03-09",
      "2026-03-10",
    ]);
    expect(response.body.totals).toMatchObject({
      attempts: 1,
      operations: 1,
      estimatedCost: { microUsd: null, unknownAttempts: 1 },
    });
    expect(response.body.days[0].attempts).toBe(1);
    for (const day of response.body.days.slice(1)) {
      expect(day.attempts).toBe(0);
      expect(day.operations).toBe(0);
      expect(day.outcomes).toEqual({
        success: 0,
        error: 0,
        cancelled: 0,
        pending: 0,
        unknown: 0,
      });
      expect(day.estimatedCost).toEqual({
        currency: "USD",
        microUsd: 0,
        unknownAttempts: 0,
      });
    }

    const empty = await api(admin.token)
      .get(
        "/api/admin/usage?from=2026-01-01T00:00:00.000Z&before=2026-01-02T00:00:00.000Z",
      )
      .expect(200);
    expect(empty.body.rows).toEqual([]);
    expect(empty.body.totals).toMatchObject({
      operations: 0,
      attempts: 0,
      latency: { known: 0, totalMs: 0, averageMs: null, maxMs: null },
      inputTokens: { known: 0, unknown: 0 },
      outputTokens: { known: 0, unknown: 0 },
      estimatedCost: { currency: "USD", microUsd: 0, unknownAttempts: 0 },
    });
    expect(empty.body.days).toHaveLength(1);
    expect(empty.body.days[0]).toMatchObject({
      date: "2026-01-01",
      attempts: 0,
      operations: 0,
      estimatedCost: { microUsd: 0, unknownAttempts: 0 },
    });
  });

  it("pages sorted rows with an opaque filter-bound cursor and honors exact filters", async () => {
    const { admin, user, other } = await seedAccounts();
    const from = "2026-03-01T00:00:00.000Z";
    const before = "2026-03-02T00:00:00.000Z";
    for (const model of ["small", "large", "medium"]) {
      await seedAttempt({
        ownerId: user.id,
        groupId: `page-${model}-1`,
        startedAt: "2026-03-01T01:00:00.000Z",
        model,
      });
      if (model !== "small") {
        await seedAttempt({
          ownerId: user.id,
          groupId: `page-${model}-2`,
          startedAt: "2026-03-01T02:00:00.000Z",
          model,
        });
      }
    }
    const unknownOwner = new mongoose.Types.ObjectId().toString();
    const unknown = await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&ownerId=${unknownOwner}`,
      )
      .expect(200);
    expect(unknown.body.totals.attempts).toBe(0);
    expect(unknown.body.rows).toEqual([]);

    const first = await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&groupBy=model&limit=1`,
      )
      .expect(200);
    expect(first.body.rows).toEqual([
      expect.objectContaining({ key: "large", attempts: 2 }),
    ]);
    expect(typeof first.body.nextCursor).toBe("string");
    expect(first.body.nextCursor.length).toBeGreaterThan(0);
    expect(first.body.nextCursor).not.toContain("large");
    const second = await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&groupBy=model&limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .expect(200);
    expect(second.body.rows).toEqual([
      expect.objectContaining({ key: "medium", attempts: 2 }),
    ]);
    expect(second.body.nextCursor).not.toBeNull();
    const third = await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&groupBy=model&limit=1&cursor=${encodeURIComponent(second.body.nextCursor)}`,
      )
      .expect(200);
    expect(third.body.rows).toEqual([
      expect.objectContaining({ key: "small", attempts: 1 }),
    ]);
    expect(third.body.nextCursor).toBeNull();

    await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&groupBy=owner&limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .expect(400);
    await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&groupBy=model&model=large&limit=1&cursor=${encodeURIComponent(first.body.nextCursor)}`,
      )
      .expect(400);
    await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&cursor=${encodeURIComponent(`tampered.${first.body.nextCursor}`)}`,
      )
      .expect(400);
    const filteredOther = await api(admin.token)
      .get(
        `/api/admin/usage?from=${from}&before=${before}&ownerId=${other.id}&model=medium`,
      )
      .expect(200);
    expect(filteredOther.body.totals.attempts).toBe(0);
  });

  it("validates strict filters and 90-day bounds without leaking raw input", async () => {
    const { admin } = await seedAccounts();
    const sentinel = "SENTINEL-private-query-value";
    const invalid = [
      "?from=2026-03-01T00:00:00.000Z",
      "?before=2026-03-02T00:00:00.000Z",
      "?from=2026-03-02T00:00:00.000Z&before=2026-03-01T00:00:00.000Z",
      "?from=2026-03-01T00:00:00.000Z&before=2026-03-01T00:00:00.000Z",
      "?from=not-a-date&before=2026-03-02T00:00:00.000Z",
      "?from=2026-01-01T00:00:00.000Z&before=2026-04-01T00:00:00.001Z",
      "?ownerId=not-an-object-id",
      "?feature=unknown_feature",
      `?model=${sentinel}`,
      "?model=",
      "?groupBy=day",
      "?limit=0",
      "?limit=101",
      "?limit=1.5",
      "?extra=1",
    ];
    for (const query of invalid) {
      const response = await api(admin.token)
        .get(`/api/admin/usage${query}`)
        .expect("Cache-Control", "private, no-store")
        .expect(400);
      expect(Object.keys(response.body).sort()).toEqual(["code", "message"]);
      expect(JSON.stringify(response.body)).not.toContain(sentinel);
    }
    const maxSpan = await api(admin.token)
      .get(
        "/api/admin/usage?from=2026-01-01T00:00:00.000Z&before=2026-04-01T00:00:00.000Z",
      )
      .expect(200);
    expect(maxSpan.body.days).toHaveLength(90);
  });

  it("requires active ADMIN, returns private no-store and redacts private fields", async () => {
    const { admin, user } = await seedAccounts();
    const from = "2026-03-01T00:00:00.000Z";
    const before = "2026-03-02T00:00:00.000Z";
    const sentinel = `SENTINEL-private-${randomUUID()}`;
    await seedAttempt({
      ownerId: user.id,
      groupId: "redaction-group",
      startedAt: "2026-03-01T12:00:00.000Z",
      extra: {
        prompt: sentinel,
        message: sentinel,
        response: sentinel,
        rawError: sentinel,
        attachmentUrl: `https://example.invalid/${sentinel}`,
      },
    });

    const anonymous = await request(app).get("/api/admin/usage").expect(401);
    expect(anonymous.headers["cache-control"]).toBe("private, no-store");
    const forbidden = await api(user.token).get("/api/admin/usage").expect(403);
    expect(forbidden.headers["cache-control"]).toBe("private, no-store");

    const previousWrites = process.env.ADMIN_WRITES_ENABLED;
    try {
      delete process.env.ADMIN_WRITES_ENABLED;
      const response = await api(admin.token)
        .get(`/api/admin/usage?from=${from}&before=${before}`)
        .expect("Cache-Control", "private, no-store")
        .expect(200);
      expect(response.body.totals.attempts).toBe(1);
      expect(JSON.stringify(response.body)).not.toContain(sentinel);
      expect(JSON.stringify(response.body)).not.toContain("prompt");
      expect(JSON.stringify(response.body)).not.toContain("rawError");
    } finally {
      if (previousWrites === undefined) delete process.env.ADMIN_WRITES_ENABLED;
      else process.env.ADMIN_WRITES_ENABLED = previousWrites;
    }
  });
});
