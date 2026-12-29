import mongoose from "mongoose";
import request from "supertest";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import * as usageModule from "../src/modules/usage/index.js";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

type Accounts = Awaited<ReturnType<typeof seedAccounts>>;
type UsageGroup = {
  ownerId: string;
  groupId: string;
  groupStartedAt: Date;
};
type UsageOps = {
  reserveOperation(group: UsageGroup): Promise<{ allowed: boolean }>;
};

const CONFIG_KEYS = [
  "AI_API_KEY",
  "AI_BASE_URL",
  "AI_MODEL_NAME",
  "ADMIN_WRITES_ENABLED",
  "ENTITLEMENTS_ENFORCEMENT",
  "PLAN_FREE_AI_OPERATIONS_PER_DAY",
  "PLAN_PRO_AI_OPERATIONS_PER_DAY",
];
type RawDoc = {
  _id: string | mongoose.Types.ObjectId;
  [key: string]: unknown;
};
const col = (name: string) => mongoose.connection.collection<RawDoc>(name);
const chatReply = (content = "safe reply") =>
  Response.json({
    model: "untrusted-provider",
    choices: [
      {
        message: { role: "assistant", content },
        finish_reason: "stop",
      },
    ],
    usage: { prompt_tokens: 3, completion_tokens: 2 },
  });

let accounts: Accounts;
let savedEnv: Record<string, string | undefined> = {};
let providerFetch: Mock<typeof fetch>;

function usageOps(): UsageOps {
  const candidate = usageModule as unknown as Record<string, unknown>;
  if (typeof candidate.reserveOperation !== "function") {
    throw new Error("usage barrel must export reserveOperation");
  }
  return candidate as unknown as UsageOps;
}

function groupAt(ownerId: string, id: string, at: Date): UsageGroup {
  return { ownerId, groupId: `admission-${id}`, groupStartedAt: at };
}

async function loginUser(): Promise<string> {
  const response = await request(app)
    .post("/api/auth/login")
    .send({ email: accounts.user.email, password: accounts.user.password })
    .expect(200);
  return (response.body.token ?? response.body.accessToken) as string;
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);

beforeEach(async () => {
  savedEnv = Object.fromEntries(
    CONFIG_KEYS.map((key) => [key, process.env[key]]),
  );
  process.env.AI_API_KEY = "fixture-key";
  process.env.AI_BASE_URL = "https://provider.invalid/v1";
  process.env.AI_MODEL_NAME = "fixture-model";
  process.env.ADMIN_WRITES_ENABLED = "true";
  delete process.env.ENTITLEMENTS_ENFORCEMENT;
  process.env.PLAN_FREE_AI_OPERATIONS_PER_DAY = "1";
  process.env.PLAN_PRO_AI_OPERATIONS_PER_DAY = "1";
  providerFetch = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", providerFetch);
  accounts = await seedAccounts();
});

afterEach(() => {
  for (const key of CONFIG_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("AI quota admission hooks", () => {
  it("denies enforce before provider or ledger and lets report_only dispatch over the limit", async () => {
    const { user } = accounts;
    const ops = usageOps();
    const at = new Date("2026-12-29T15:00:00.000Z");
    const existing = groupAt(user.id, "existing", at);
    expect((await ops.reserveOperation(existing)).allowed).toBe(true);

    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-29T23:59:30.000Z"));
    const token = await loginUser();

    const denied = await api(token)
      .post("/api/ai/chat")
      .send({ userInput: "hello" })
      .expect(429);
    expect(denied.body.code).toBe("AI_QUOTA_EXCEEDED");
    expect(denied.headers["retry-after"]).toBe("30");
    expect(providerFetch).not.toHaveBeenCalled();
    expect(await col("ai_usage_attempts").countDocuments({})).toBe(0);
    expect(
      await col("ai_quota_daily").findOne({
        _id: `${user.id}:2026-12-29`,
      }),
    ).toMatchObject({ used: 1 });

    delete process.env.ENTITLEMENTS_ENFORCEMENT;
    providerFetch.mockResolvedValueOnce(chatReply());
    const allowed = await api(token)
      .post("/api/ai/chat")
      .send({ userInput: "hello" })
      .expect(200);
    expect(allowed.body.data).toBe("safe reply");
    expect(providerFetch).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () => {
      expect(await col("ai_usage_attempts").countDocuments({})).toBe(1);
    });
    expect(
      await col("ai_quota_daily").findOne({
        _id: `${user.id}:2026-12-29`,
      }),
    ).toMatchObject({ used: 2, wouldDeny: 1 });
    expect(
      await col("ai_quota_reservations").countDocuments({
        ownerId: new mongoose.Types.ObjectId(user.id),
        status: "consumed",
      }),
    ).toBe(1);
  });

  it("charges one operation for every SDK retry in a group and blocks the next group", async () => {
    const { user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    providerFetch
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "retry" } }), {
          status: 429,
          headers: {
            "content-type": "application/json",
            "retry-after-ms": "1",
          },
        }),
      )
      .mockResolvedValueOnce(chatReply("retried reply"));

    const response = await api(await loginUser())
      .post("/api/ai/chat")
      .send({ userInput: "retry once" })
      .expect(200);
    expect(response.body.data).toBe("retried reply");
    expect(providerFetch).toHaveBeenCalledTimes(2);
    const attempts = await vi.waitFor(async () => {
      const rows = await col("ai_usage_attempts").find({}).toArray();
      expect(rows.map((attempt) => attempt.outcome).sort()).toEqual([
        "error",
        "success",
      ]);
      return rows;
    });
    expect(new Set(attempts.map((attempt) => attempt.groupId)).size).toBe(1);
    expect(new Set(attempts.map((attempt) => String(attempt._id))).size).toBe(
      2,
    );
    const daily = await col("ai_quota_daily")
      .find({
        ownerId: new mongoose.Types.ObjectId(user.id),
      })
      .toArray();
    expect(daily).toHaveLength(1);
    expect(daily[0]).toMatchObject({ used: 1, wouldDeny: 0 });
    const reservations = await col("ai_quota_reservations")
      .find({ ownerId: new mongoose.Types.ObjectId(user.id) })
      .toArray();
    expect(reservations).toHaveLength(1);
    expect(reservations[0]).toMatchObject({
      groupId: attempts[0].groupId,
      status: "consumed",
    });

    const next = await api(await loginUser())
      .post("/api/ai/chat")
      .send({ userInput: "next group" })
      .expect(429);
    expect(next.body.code).toBe("AI_QUOTA_EXCEEDED");
    expect(next.headers["retry-after"]).toMatch(/^\d+$/);
    expect(providerFetch).toHaveBeenCalledTimes(2);
    expect(await col("ai_usage_attempts").countDocuments({})).toBe(2);
  });

  it("releases a reservation after a local pre-dispatch failure without charging", async () => {
    const { user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    delete process.env.AI_MODEL_NAME;
    const token = await loginUser();
    const failed = await api(token)
      .post("/api/ai/chat")
      .send({ userInput: "missing model" })
      .expect(503);
    expect(failed.body.code).toBe("AI_0001");
    expect(providerFetch).not.toHaveBeenCalled();
    expect(await col("ai_usage_attempts").countDocuments({})).toBe(0);
    expect(
      await col("ai_quota_daily").countDocuments({
        ownerId: new mongoose.Types.ObjectId(user.id),
      }),
    ).toBe(0);
    expect(await col("ai_quota_reservations").countDocuments({})).toBe(0);

    process.env.AI_MODEL_NAME = "fixture-model";
    providerFetch.mockResolvedValueOnce(chatReply("after release"));
    const allowed = await api(token)
      .post("/api/ai/chat")
      .send({ userInput: "valid" })
      .expect(200);
    expect(allowed.body.data).toBe("after release");
    expect(providerFetch).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () => {
      expect(await col("ai_usage_attempts").countDocuments({})).toBe(1);
    });
    expect(
      await col("ai_quota_daily").findOne({
        ownerId: new mongoose.Types.ObjectId(user.id),
      }),
    ).toMatchObject({ used: 1 });
    expect(await col("ai_quota_reservations").countDocuments({})).toBe(1);
  });

  it("fails closed with 503 before provider or ledger when reservation is unavailable", async () => {
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    const token = await loginUser();
    const guard = col("ai_quota_guards");
    const spy = vi.spyOn(guard, "updateOne");
    const fail = () => Promise.reject(new Error("quota store secret"));
    spy.mockImplementation(fail as never);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const failed = await api(token)
        .post("/api/ai/chat")
        .send({ userInput: "blocked" })
        .expect(503);
      expect(failed.body.code).toBe("AI_QUOTA_UNAVAILABLE");
      expect(JSON.stringify(failed.body)).not.toContain("quota store secret");
      expect(providerFetch).not.toHaveBeenCalled();
      expect(await col("ai_usage_attempts").countDocuments({})).toBe(0);
      expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
        "quota store secret",
      );
    } finally {
      spy.mockRestore();
    }

    delete process.env.ENTITLEMENTS_ENFORCEMENT;
    spy.mockImplementation(fail as never);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    providerFetch.mockResolvedValueOnce(chatReply("report still works"));
    try {
      const allowed = await api(token)
        .post("/api/ai/chat")
        .send({ userInput: "report" })
        .expect(200);
      expect(allowed.body.data).toBe("report still works");
      expect(providerFetch).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("settles before dispatch so provider failure counts and blocks the next group", async () => {
    const { user } = accounts;
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    providerFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { message: "secret provider payload" } }),
        {
          status: 400,
          headers: { "content-type": "application/json" },
        },
      ),
    );
    const token = await loginUser();
    const failed = await api(token)
      .post("/api/ai/chat")
      .send({ userInput: "will fail" })
      .expect(502);
    expect(JSON.stringify(failed.body)).not.toContain("secret provider");
    expect(providerFetch).toHaveBeenCalledTimes(1);
    await vi.waitFor(async () => {
      const attempts = await col("ai_usage_attempts").find({}).toArray();
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toMatchObject({
        outcome: "error",
        inputTokens: null,
        outputTokens: null,
      });
    });
    expect(
      await col("ai_quota_daily").findOne({
        ownerId: new mongoose.Types.ObjectId(user.id),
      }),
    ).toMatchObject({ used: 1 });
    expect(
      await col("ai_quota_reservations").countDocuments({
        ownerId: new mongoose.Types.ObjectId(user.id),
        status: "consumed",
      }),
    ).toBe(1);

    const blocked = await api(token)
      .post("/api/ai/chat")
      .send({ userInput: "blocked next" })
      .expect(429);
    expect(blocked.body.code).toBe("AI_QUOTA_EXCEEDED");
    expect(providerFetch).toHaveBeenCalledTimes(1);
    expect(await col("ai_usage_attempts").countDocuments({})).toBe(1);
    expect(JSON.stringify(errorSpy.mock.calls)).not.toContain(
      "secret provider payload",
    );
  });
});
