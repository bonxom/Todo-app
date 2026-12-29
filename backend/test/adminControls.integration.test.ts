import { createHash, randomUUID } from "node:crypto";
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
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";
import request from "supertest";

const completionCreate = vi.hoisted(() => vi.fn());
vi.mock("../src/shared/libs/aiClient.js", () => ({
  getAiClient: () => ({
    chat: { completions: { create: completionCreate } },
  }),
}));

interface Seeded {
  id: string;
  token: string;
}
type Accounts = {
  admin: Seeded;
  peer: Seeded;
  user: Seeded;
  other: Seeded;
};

const CONTROL_ENTRY_KEYS = [
  "allowedValues",
  "key",
  "revision",
  "revisions",
  "rollout",
  "safeFallback",
  "source",
  "unconfiguredDefault",
  "updatedAt",
  "updatedBy",
  "value",
  "valueType",
];
const REVISION_KEYS = [
  "actorId",
  "createdAt",
  "key",
  "previousRevision",
  "revision",
  "rollout",
  "value",
];
const EVENT_KEYS = [
  "_id",
  "actorId",
  "entityId",
  "entityType",
  "occurredAt",
  "operation",
  "previousRevision",
  "requestId",
  "revision",
];

let accounts: Accounts;
let originalFlag: string | undefined;
let clock = Date.now();

// Dynamic lookup keeps RED runs loadable before the platform barrel exists.
async function platformFn(
  name: string,
): Promise<(...args: unknown[]) => unknown> {
  const mod: unknown = await import("../src/modules/platform/index.js").catch(
    () => null,
  );
  expect(mod, "platform module barrel must exist").not.toBeNull();
  const fn = (mod as Record<string, unknown>)[name];
  expect(typeof fn, `platform barrel must export ${name}`).toBe("function");
  return fn as (...args: unknown[]) => unknown;
}

async function migratePlatform(): Promise<void> {
  await (
    await platformFn("migratePlatform")
  )();
}

async function getControls(): Promise<Record<string, unknown>[]> {
  const response = await api(accounts.admin.token)
    .get("/api/admin/controls")
    .expect(200);
  expect(response.headers["cache-control"]).toBe("private, no-store");
  expect(Object.keys(response.body)).toEqual(["items"]);
  return response.body.items as Record<string, unknown>[];
}

async function control(key: string): Promise<Record<string, unknown>> {
  const found = (await getControls()).find((item) => item.key === key);
  expect(found, `expected control ${key}`).toBeDefined();
  return found!;
}

async function setControl(
  key: string,
  value: boolean | number,
  expectedRevision: number,
  rollout: Record<string, unknown> = { mode: "ALL" },
) {
  return api(accounts.admin.token)
    .post("/api/admin/controls")
    .send({ action: "SET", key, expectedRevision, value, rollout });
}

async function setOk(
  key: string,
  value: boolean | number,
  expectedRevision: number,
  rollout: Record<string, unknown> = { mode: "ALL" },
) {
  const response = await setControl(key, value, expectedRevision, rollout);
  expect(response.status).toBe(200);
  expect(response.headers["cache-control"]).toBe("private, no-store");
  return response.body as {
    control: Record<string, unknown>;
    eventId: string;
  };
}

function cohortFor(key: string, ownerId: string, groupCount: number): number {
  return (
    createHash("sha256")
      .update(`orbit-platform-v1:${key}:${ownerId}`)
      .digest()
      .readUInt32BE(0) % groupCount
  );
}

async function createConversation(token: string): Promise<string> {
  const conversationId = randomUUID();
  await api(token)
    .post("/api/ai/conversations")
    .send({ conversationId })
    .expect(201);
  return conversationId;
}

async function sendChat(
  token: string,
  conversationId: string,
  userInput: string,
) {
  const response = await api(token).post("/api/ai/chat-mcp").send({
    conversationId,
    requestId: randomUUID(),
    userInput,
    mode: "auto",
  });
  expect(response.status).toBe(200);
  return response.body as Record<string, unknown>;
}

function finalCompletion(content = "Done") {
  return {
    choices: [{ message: { role: "assistant", content } }],
  };
}

function suggestionsCompletion(replies: string[]) {
  return {
    choices: [
      {
        message: {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: `suggest-call-${randomUUID()}`,
              type: "function",
              function: {
                name: "suggest_replies",
                arguments: JSON.stringify({
                  replies: replies.map((text) => ({ text })),
                }),
              },
            },
          ],
        },
      },
    ],
  };
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);

beforeEach(async () => {
  originalFlag = process.env.CHAT_SUGGESTED_REPLIES_ENABLED;
  completionCreate.mockReset();
  clock += 10_000;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(clock);
  accounts = (await seedAccounts()) as Accounts;
  await migratePlatform();
  process.env.AI_MODEL_NAME = "test-model";
});

afterEach(() => {
  if (originalFlag === undefined)
    delete process.env.CHAT_SUGGESTED_REPLIES_ENABLED;
  else process.env.CHAT_SUGGESTED_REPLIES_ENABLED = originalFlag;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())(
  "admin typed controls and suggested replies",
  () => {
    it("exposes only the finite registry with exact unconfigured defaults and env compatibility", async () => {
      expect.hasAssertions();
      for (const [envValue, expected] of [
        [undefined, true],
        ["true", true],
        ["false", false],
        ["1", false],
        ["TRUE", false],
      ] as const) {
        if (envValue === undefined)
          delete process.env.CHAT_SUGGESTED_REPLIES_ENABLED;
        else process.env.CHAT_SUGGESTED_REPLIES_ENABLED = envValue;
        const items = await getControls();
        expect(items.map((item) => item.key)).toEqual([
          "suggestedReplies.enabled",
          "suggestedReplies.maxCount",
        ]);
        for (const item of items) {
          expect(Object.keys(item).sort()).toEqual(CONTROL_ENTRY_KEYS);
        }
        const [enabled, maxCount] = items;
        expect(enabled).toMatchObject({
          key: "suggestedReplies.enabled",
          valueType: "BOOLEAN",
          unconfiguredDefault: expected,
          safeFallback: false,
          revision: 0,
          value: expected,
          rollout: { mode: "ALL" },
          source: "DEFAULT",
          updatedAt: null,
          updatedBy: null,
          revisions: [],
        });
        expect((enabled.allowedValues as unknown[]).sort()).toEqual([
          false,
          true,
        ]);
        expect(maxCount).toMatchObject({
          key: "suggestedReplies.maxCount",
          valueType: "INTEGER",
          allowedValues: [1, 2, 3, 4],
          unconfiguredDefault: 4,
          safeFallback: 4,
          revision: 0,
          value: 4,
          rollout: { mode: "ALL" },
          source: "DEFAULT",
          updatedAt: null,
          updatedBy: null,
          revisions: [],
        });

        const resolver = await platformFn("resolveSuggestedReplies");
        const effective = (await resolver(accounts.user.id)) as Record<
          string,
          unknown
        >;
        expect(effective).toMatchObject({
          enabled: expected,
          maxCount: 4,
          revision: 0,
        });
        const caps = await api(accounts.user.token)
          .get("/api/ai/conversations/capabilities")
          .expect(200);
        expect(caps.headers["cache-control"]).toMatch(/no-store/);
        expect(caps.body.suggestedReplies).toBe(expected);
        expect(caps.body.suggestedRepliesMaxCount).toBe(4);
      }
    });

    it("validates parseControl strictly against the finite registry", async () => {
      expect.hasAssertions();
      const parseControl = (await platformFn("parseControl")) as (
        key: string,
        raw: unknown,
      ) => unknown;
      expect(() => parseControl("JWT_SECRET", "x")).toThrow();
      expect(() =>
        parseControl("SYSTEM_SKILLS_CATALOG_ENABLED", { mode: "ALL" }),
      ).toThrow();

      const invalid: Array<[string, unknown]> = [
        ["JWT_SECRET", "x"],
        ["suggestedReplies.enabled", { mode: "ALL" }],
        ["suggestedReplies.enabled", true],
        [
          "suggestedReplies.enabled",
          { value: "true", rollout: { mode: "ALL" } },
        ],
        ["suggestedReplies.enabled", { value: true }],
        [
          "suggestedReplies.enabled",
          {
            value: true,
            rollout: { mode: "GROUP", groupCount: 1, activeGroups: [] },
          },
        ],
        [
          "suggestedReplies.enabled",
          {
            value: true,
            rollout: { mode: "GROUP", groupCount: 21, activeGroups: [] },
          },
        ],
        [
          "suggestedReplies.enabled",
          {
            value: true,
            rollout: { mode: "GROUP", groupCount: 2, activeGroups: [2] },
          },
        ],
        [
          "suggestedReplies.enabled",
          {
            value: true,
            rollout: { mode: "GROUP", groupCount: 3, activeGroups: [1, 1] },
          },
        ],
        [
          "suggestedReplies.enabled",
          {
            value: true,
            rollout: { mode: "SOME", groupCount: 2, activeGroups: [0] },
          },
        ],
        ["suggestedReplies.maxCount", { value: 0, rollout: { mode: "ALL" } }],
        ["suggestedReplies.maxCount", { value: 5, rollout: { mode: "ALL" } }],
        ["suggestedReplies.maxCount", { value: 1.5, rollout: { mode: "ALL" } }],
        ["suggestedReplies.maxCount", { value: "2", rollout: { mode: "ALL" } }],
      ];
      for (const [key, raw] of invalid) {
        expect(() => parseControl(key, raw)).toThrow();
      }
      expect(() =>
        parseControl("suggestedReplies.enabled", {
          value: true,
          rollout: { mode: "ALL" },
        }),
      ).not.toThrow();
      expect(() =>
        parseControl("suggestedReplies.maxCount", {
          value: 2,
          rollout: { mode: "GROUP", groupCount: 4, activeGroups: [3, 1] },
        }),
      ).not.toThrow();
    });

    it("writes immutable revisions, serializes conflicts and rolls back as a new revision", async () => {
      expect.hasAssertions();
      const revisionKeysBefore = await mongoose.connection
        .collection("platform_control_revisions")
        .countDocuments({});

      const first = await setOk("suggestedReplies.enabled", false, 0);
      expect(Object.keys(first).sort()).toEqual(["control", "eventId"]);
      expect(typeof first.eventId).toBe("string");
      expect(first.control).toMatchObject({
        key: "suggestedReplies.enabled",
        revision: 1,
        value: false,
        rollout: { mode: "ALL" },
        source: "DB",
        updatedBy: accounts.admin.id,
      });
      expect(typeof first.control.updatedAt).toBe("string");
      expect(first.control.revisions).toHaveLength(1);
      expect(
        Object.keys((first.control.revisions as object[])[0]).sort(),
      ).toEqual(REVISION_KEYS);

      const second = await setOk("suggestedReplies.enabled", true, 1);
      expect(second.control.revision).toBe(2);
      const revisions = second.control.revisions as Record<string, unknown>[];
      expect(revisions.map((item) => item.revision)).toEqual([2, 1]);
      expect(revisions[0]).toMatchObject({
        key: "suggestedReplies.enabled",
        value: true,
        rollout: { mode: "ALL" },
        actorId: accounts.admin.id,
        previousRevision: 1,
      });

      const rollback = await api(accounts.admin.token)
        .post("/api/admin/controls")
        .send({
          action: "ROLLBACK",
          key: "suggestedReplies.enabled",
          expectedRevision: 2,
          targetRevision: 1,
        });
      expect(rollback.status).toBe(200);
      expect(rollback.body.control).toMatchObject({
        revision: 3,
        value: false,
        source: "DB",
      });
      const afterRollback = rollback.body.control.revisions as Record<
        string,
        unknown
      >[];
      expect(afterRollback.map((item) => [item.revision, item.value])).toEqual([
        [3, false],
        [2, true],
        [1, false],
      ]);
      expect(afterRollback[1]).toMatchObject({ revision: 2, value: true });
      expect(
        await mongoose.connection
          .collection("platform_control_revisions")
          .countDocuments({}),
      ).toBe(revisionKeysBefore + 3);

      const missingTarget = await api(accounts.admin.token)
        .post("/api/admin/controls")
        .send({
          action: "ROLLBACK",
          key: "suggestedReplies.enabled",
          expectedRevision: 3,
          targetRevision: 99,
        });
      expect(missingTarget.status).toBe(404);
      const zeroWhenConfigured = await setControl(
        "suggestedReplies.enabled",
        true,
        0,
      );
      expect(zeroWhenConfigured.status).toBe(409);

      const concurrent = await Promise.all([
        setControl("suggestedReplies.maxCount", 2, 0),
        setControl("suggestedReplies.maxCount", 3, 0),
      ]);
      expect(concurrent.map((r) => r.status).sort()).toEqual([200, 409]);
      const winner = concurrent.find((r) => r.status === 200)!;
      const nextExpected = winner.body.control.revision as number;
      const stale = await setControl("suggestedReplies.maxCount", 4, 0);
      expect(stale.status).toBe(409);
      expect(stale.body.code).toBeTypeOf("string");
      await setOk("suggestedReplies.maxCount", 4, nextExpected);

      const invalidBodies: Array<Record<string, unknown>> = [
        {
          action: "SET",
          key: "JWT_SECRET",
          expectedRevision: 3,
          value: 1,
          rollout: { mode: "ALL" },
        },
        {
          action: "SET",
          key: "suggestedReplies.enabled",
          expectedRevision: 3,
          value: "yes",
          rollout: { mode: "ALL" },
        },
        {
          action: "SET",
          key: "suggestedReplies.maxCount",
          expectedRevision: 1,
          value: 5,
          rollout: { mode: "ALL" },
        },
        {
          action: "SET",
          key: "suggestedReplies.maxCount",
          expectedRevision: 1,
          value: 1.5,
          rollout: { mode: "ALL" },
        },
        {
          action: "SET",
          key: "suggestedReplies.maxCount",
          expectedRevision: 1,
          value: 2,
          rollout: { mode: "GROUP", groupCount: 1, activeGroups: [0] },
        },
        {
          action: "SET",
          key: "suggestedReplies.maxCount",
          expectedRevision: 1,
          value: 2,
          rollout: { mode: "GROUP", groupCount: 3, activeGroups: [0, 0] },
        },
        {
          action: "DELETE",
          key: "suggestedReplies.maxCount",
          expectedRevision: 1,
        },
        {
          action: "SET",
          key: "suggestedReplies.maxCount",
          expectedRevision: -1,
          value: 2,
          rollout: { mode: "ALL" },
        },
        {
          action: "SET",
          key: "suggestedReplies.maxCount",
          expectedRevision: 1,
          value: 2,
          rollout: { mode: "ALL" },
          extra: true,
        },
      ];
      for (const body of invalidBodies) {
        const response = await api(accounts.admin.token)
          .post("/api/admin/controls")
          .send(body);
        expect(response.status, JSON.stringify(body)).toBe(400);
        expect(response.headers["cache-control"]).toBe("private, no-store");
      }

      for (let index = 0; index < 21; index += 1) {
        await setOk("suggestedReplies.maxCount", (index % 4) + 1, 2 + index);
      }
      const capped = await control("suggestedReplies.maxCount");
      expect(capped.revision).toBe(23);
      expect(capped.revisions).toHaveLength(20);
      expect((capped.revisions as Record<string, unknown>[])[0].revision).toBe(
        23,
      );
      expect((capped.revisions as Record<string, unknown>[])[19].revision).toBe(
        4,
      );
    }, 30_000);

    it("applies deterministic group cohorts, sorted active groups and per-key resolution", async () => {
      expect.hasAssertions();
      const resolve = await platformFn("resolveSuggestedReplies");
      let groupCount = 3;
      let active: Seeded | undefined;
      let inactive: Seeded | undefined;
      for (; groupCount <= 20 && !active; groupCount += 1) {
        const windowGroupCount = groupCount - 1;
        for (const candidate of [
          accounts.user,
          accounts.other,
          accounts.peer,
        ]) {
          const cohort = cohortFor(
            "suggestedReplies.enabled",
            candidate.id,
            groupCount,
          );
          const other = [accounts.user, accounts.other, accounts.peer].find(
            (item) =>
              item.id !== candidate.id &&
              cohortFor("suggestedReplies.enabled", item.id, groupCount) !==
                cohort &&
              cohortFor(
                "suggestedReplies.enabled",
                item.id,
                windowGroupCount,
              ) !==
                cohortFor(
                  "suggestedReplies.enabled",
                  candidate.id,
                  windowGroupCount,
                ),
          );
          if (other) {
            active = candidate;
            inactive = other;
            break;
          }
        }
      }
      expect(active).toBeDefined();
      expect(inactive).toBeDefined();
      const windowGroupCount = groupCount - 1;
      const activeGroup = cohortFor(
        "suggestedReplies.enabled",
        active!.id,
        windowGroupCount,
      );
      const inactiveGroup = cohortFor(
        "suggestedReplies.enabled",
        inactive!.id,
        windowGroupCount,
      );
      const alternatives = Array.from(
        { length: windowGroupCount },
        (_, group) => group,
      ).filter((group) => group !== activeGroup && group !== inactiveGroup);
      const lower = alternatives.find((group) => group < activeGroup);
      const higher = alternatives.find((group) => group > activeGroup);
      const unsorted =
        lower !== undefined
          ? [activeGroup, lower]
          : higher !== undefined
            ? [higher, activeGroup]
            : [activeGroup];

      const saved = await setOk("suggestedReplies.enabled", true, 0, {
        mode: "GROUP",
        groupCount: windowGroupCount,
        activeGroups: unsorted,
      });
      const rollout = saved.control.rollout as {
        mode: string;
        groupCount: number;
        activeGroups: number[];
      };
      expect(rollout.mode).toBe("GROUP");
      expect(rollout.activeGroups).toEqual([...unsorted].sort((a, b) => a - b));

      const activeEffective = (await resolve(active!.id)) as Record<
        string,
        unknown
      >;
      const inactiveEffective = (await resolve(inactive!.id)) as Record<
        string,
        unknown
      >;
      expect(activeEffective).toMatchObject({
        enabled: true,
        maxCount: 4,
        revision: 1,
      });
      expect(inactiveEffective).toMatchObject({
        enabled: false,
        maxCount: 4,
        revision: 1,
      });

      await setOk("suggestedReplies.maxCount", 3, 0, { mode: "ALL" });
      expect(await resolve(active!.id)).toMatchObject({
        enabled: true,
        maxCount: 3,
        revision: 1,
      });
      expect(await resolve(inactive!.id)).toMatchObject({
        enabled: false,
        maxCount: 3,
        revision: 1,
      });

      const emptyGroups = await setOk("suggestedReplies.enabled", true, 1, {
        mode: "GROUP",
        groupCount: windowGroupCount,
        activeGroups: [],
      });
      expect(emptyGroups.control.rollout).toEqual({
        mode: "GROUP",
        groupCount: windowGroupCount,
        activeGroups: [],
      });
      expect(await resolve(active!.id)).toMatchObject({
        enabled: false,
        maxCount: 3,
        revision: 2,
      });
    });

    it("caches per key, invalidates local writes and converges after five seconds", async () => {
      expect.hasAssertions();
      const resolve = await platformFn("resolveSuggestedReplies");
      const createResolver = (await platformFn(
        "createSuggestedRepliesResolver",
      )) as () => (ownerId: string) => Promise<Record<string, unknown>>;
      const instanceA = createResolver();
      const instanceB = createResolver();

      expect(await resolve(accounts.user.id)).toMatchObject({
        enabled: true,
        maxCount: 4,
      });
      expect(await instanceA(accounts.user.id)).toMatchObject({
        enabled: true,
        maxCount: 4,
      });

      await setOk("suggestedReplies.enabled", false, 0);
      // Local write invalidates the shared resolver immediately.
      expect(await resolve(accounts.user.id)).toMatchObject({ enabled: false });
      vi.advanceTimersByTime(5_001);
      expect(await instanceA(accounts.user.id)).toMatchObject({
        enabled: false,
      });
      expect(await instanceB(accounts.user.id)).toMatchObject({
        enabled: false,
      });

      await setOk("suggestedReplies.enabled", true, 1);
      vi.advanceTimersByTime(5_001);
      expect(await instanceA(accounts.user.id)).toMatchObject({
        enabled: true,
        revision: 2,
      });
      expect(await instanceB(accounts.user.id)).toMatchObject({
        enabled: true,
        revision: 2,
      });
    });

    it("fails closed when the control store is unavailable and keeps capabilities readable", async () => {
      expect.hasAssertions();
      const resolve = await platformFn("resolveSuggestedReplies");
      await setOk("suggestedReplies.enabled", true, 0);
      await setOk("suggestedReplies.maxCount", 2, 0);
      expect(await resolve(accounts.user.id)).toMatchObject({
        enabled: true,
        maxCount: 2,
      });
      const conversationId = await createConversation(accounts.user.token);
      const healthy = await api(accounts.user.token)
        .get(`/api/ai/conversations/${conversationId}`)
        .expect(200);
      expect(healthy.body.data.capabilities).toMatchObject({
        suggestedReplies: true,
        suggestedRepliesMaxCount: 2,
      });

      vi.advanceTimersByTime(5_001);
      const db = mongoose.connection.db!;
      const prototype = Object.getPrototypeOf(
        db.collection("platform_control_heads"),
      ) as {
        collectionName: string;
        findOne: (...args: unknown[]) => unknown;
        find: (...args: unknown[]) => unknown;
        aggregate: (...args: unknown[]) => unknown;
      };
      const originalMethods = {
        findOne: prototype.findOne,
        find: prototype.find,
        aggregate: prototype.aggregate,
      };
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const failForControlHeads = (
        original: (...args: unknown[]) => unknown,
        mode: "reject" | "throw",
      ) =>
        function (
          this: { collectionName?: string },
          ...args: unknown[]
        ): unknown {
          if (this.collectionName === "platform_control_heads") {
            if (mode === "reject") {
              return Promise.reject(new Error("control store unavailable"));
            }
            throw new Error("control store unavailable");
          }
          return original.apply(this, args);
        };
      prototype.findOne = failForControlHeads(
        originalMethods.findOne,
        "reject",
      );
      prototype.find = failForControlHeads(originalMethods.find, "throw");
      prototype.aggregate = failForControlHeads(
        originalMethods.aggregate,
        "throw",
      );
      try {
        expect(await resolve(accounts.user.id)).toMatchObject({
          enabled: false,
          maxCount: 4,
        });
        const capabilities = await api(accounts.user.token)
          .get("/api/ai/conversations/capabilities")
          .expect(200);
        expect(capabilities.body.suggestedReplies).toBe(false);
        expect(capabilities.body.suggestedRepliesMaxCount).toBe(4);
        const conversation = await api(accounts.user.token)
          .get(`/api/ai/conversations/${conversationId}`)
          .expect(200);
        expect(conversation.body.data.capabilities).toMatchObject({
          suggestedReplies: false,
          suggestedRepliesMaxCount: 4,
        });
      } finally {
        prototype.findOne = originalMethods.findOne;
        prototype.find = originalMethods.find;
        prototype.aggregate = originalMethods.aggregate;
      }
      for (const spy of [errorSpy, warnSpy]) {
        for (const call of spy.mock.calls) {
          expect(JSON.stringify(call)).not.toContain(
            "control store unavailable",
          );
        }
      }

      vi.advanceTimersByTime(5_001);
      expect(await resolve(accounts.user.id)).toMatchObject({
        enabled: true,
        maxCount: 2,
      });
    });

    it("records metadata-only control events with retention and rolls back audit failures", async () => {
      expect.hasAssertions();
      await setOk("suggestedReplies.maxCount", 2, 0);
      const events = mongoose.connection.collection("platform_events");
      const rows = await events
        .find({ entityType: "CONTROL" })
        .sort({ occurredAt: 1 })
        .toArray();
      expect(rows).toHaveLength(1);
      const row = rows[0];
      for (const key of EVENT_KEYS) expect(row).toHaveProperty(key);
      expect(row).toMatchObject({
        entityType: "CONTROL",
        entityId: "suggestedReplies.maxCount",
        actorId: accounts.admin.id,
        revision: 1,
        previousRevision: null,
      });
      expect(row).not.toHaveProperty("value");
      expect(row).not.toHaveProperty("rollout");
      expect(await events.indexes()).toContainEqual(
        expect.objectContaining({ expireAfterSeconds: 31536000 }),
      );

      const originalInsertOne = events.insertOne.bind(events);
      const originalInsertMany = events.insertMany.bind(events);
      const fail = () => Promise.reject(new Error("audit unavailable"));
      events.insertOne = fail as typeof events.insertOne;
      events.insertMany = fail as typeof events.insertMany;
      try {
        const failed = await setControl("suggestedReplies.maxCount", 4, 1);
        expect(failed.status).toBeGreaterThanOrEqual(500);
        expect(failed.headers["cache-control"]).toBe("private, no-store");
        expect(await control("suggestedReplies.maxCount")).toMatchObject({
          revision: 1,
          value: 2,
        });
        expect(
          await mongoose.connection
            .collection("platform_control_revisions")
            .countDocuments({ key: "suggestedReplies.maxCount" }),
        ).toBe(1);
      } finally {
        events.insertOne = originalInsertOne;
        events.insertMany = originalInsertMany;
      }
      const retry = await setOk("suggestedReplies.maxCount", 4, 1);
      expect(retry.control).toMatchObject({ revision: 2, value: 4 });
    });

    it("requires active admin sessions, writes enabled and strict authorization", async () => {
      expect.hasAssertions();
      await request(app).get("/api/admin/controls").expect(401);
      await api(accounts.user.token).get("/api/admin/controls").expect(403);
      await setControl("suggestedReplies.enabled", false, 0).then((r) =>
        expect(r.status).toBe(200),
      );
      await api(accounts.user.token)
        .post("/api/admin/controls")
        .send({
          action: "SET",
          key: "suggestedReplies.enabled",
          expectedRevision: 1,
          value: true,
          rollout: { mode: "ALL" },
        })
        .expect(403);

      const previous = process.env.ADMIN_WRITES_ENABLED;
      try {
        for (const flag of [undefined, "false", "TRUE", "1"]) {
          if (flag === undefined) delete process.env.ADMIN_WRITES_ENABLED;
          else process.env.ADMIN_WRITES_ENABLED = flag;
          const denied = await setControl("suggestedReplies.enabled", true, 1);
          expect(denied.status).toBe(503);
          expect(denied.body).toEqual({
            code: "ADMIN_WRITES_DISABLED",
            message: expect.any(String),
          });
          expect(denied.headers["cache-control"]).toBe("private, no-store");
          const read = await api(accounts.admin.token)
            .get("/api/admin/controls")
            .expect(200);
          expect(read.body.items).toHaveLength(2);
        }
      } finally {
        if (previous === undefined) delete process.env.ADMIN_WRITES_ENABLED;
        else process.env.ADMIN_WRITES_ENABLED = previous;
      }

      await api(accounts.admin.token)
        .post(`/api/admin/users/${accounts.peer.id}/actions`)
        .send({
          action: "SUSPEND",
          reasonCode: "SECURITY",
          expectedRevision: 0,
        })
        .expect(200);
      const revoked = await api(accounts.peer.token)
        .get("/api/admin/controls")
        .expect(401);
      expect(revoked.headers["cache-control"]).toBe("private, no-store");
    });

    it("gates suggest_replies exposure, maxCount caps and pins the turn across mid-turn changes", async () => {
      expect.hasAssertions();
      const token = accounts.user.token;
      const conversationId = await createConversation(token);

      await setOk("suggestedReplies.enabled", false, 0);
      completionCreate.mockResolvedValueOnce(
        finalCompletion("Disabled answer"),
      );
      const disabled = await sendChat(token, conversationId, "No suggestions");
      expect(disabled.suggestedReplies).toBeUndefined();
      const disabledCall = completionCreate.mock.calls[0][0];
      const disabledTools = (
        disabledCall.tools as Array<{ function: { name: string } }>
      ).map((tool) => tool.function.name);
      expect(disabledTools).not.toContain("suggest_replies");

      await setOk("suggestedReplies.enabled", true, 1);
      await setOk("suggestedReplies.maxCount", 2, 0);
      const capabilities = await api(token)
        .get("/api/ai/conversations/capabilities")
        .expect(200);
      expect(capabilities.body.suggestedReplies).toBe(true);
      expect(capabilities.body.suggestedRepliesMaxCount).toBe(2);
      const conversation = await api(token)
        .get(`/api/ai/conversations/${conversationId}`)
        .expect(200);
      expect(conversation.body.data.capabilities).toMatchObject({
        suggestedReplies: true,
        suggestedRepliesMaxCount: 2,
      });

      completionCreate.mockReset();
      completionCreate
        .mockResolvedValueOnce(
          suggestionsCompletion(["One follow-up", "Two follow-up"]),
        )
        .mockResolvedValueOnce(finalCompletion("Enabled answer"));
      const enabled = await sendChat(token, conversationId, "Suggest two");
      const enabledCall = completionCreate.mock.calls[0][0];
      const tool = (
        enabledCall.tools as Array<{
          function: {
            name: string;
            description: string;
            parameters: {
              properties: {
                replies: { maxItems: number; description: string };
              };
            };
          };
        }>
      ).find((item) => item.function.name === "suggest_replies");
      if (!tool) throw new Error("suggest_replies tool was not exposed");
      expect(tool.function.parameters.properties.replies.maxItems).toBe(2);
      expect(tool.function.description).toContain("1 to 2");
      expect(enabled.suggestedReplies).toEqual({
        version: 1,
        replies: [{ text: "One follow-up" }, { text: "Two follow-up" }],
      });

      // Above maxCount: rejected without publishing and without extra retries.
      const conversationTwo = await createConversation(token);
      completionCreate.mockReset();
      completionCreate
        .mockResolvedValueOnce(suggestionsCompletion(["One", "Two", "Three"]))
        .mockResolvedValueOnce(finalCompletion("Rejected cap answer"));
      const capped = await sendChat(token, conversationTwo, "Suggest three");
      expect(completionCreate).toHaveBeenCalledTimes(2);
      expect(capped.suggestedReplies).toBeUndefined();

      // Turn pinning: disable the control while the turn is still running.
      const conversationThree = await createConversation(token);
      completionCreate.mockReset();
      let disabledMidTurn = false;
      completionCreate.mockImplementation(async (payload: unknown) => {
        const tools = (
          payload as { tools?: Array<{ function: { name: string } }> }
        ).tools;
        if (!disabledMidTurn) {
          disabledMidTurn = true;
          expect(
            tools?.some((item) => item.function.name === "suggest_replies"),
          ).toBe(true);
          const response = await setControl(
            "suggestedReplies.enabled",
            false,
            2,
          );
          expect(response.status).toBe(200);
          return suggestionsCompletion(["Pinned suggestion"]);
        }
        return finalCompletion("Pinned answer");
      });
      const pinned = await sendChat(token, conversationThree, "Pinned turn");
      expect(pinned.suggestedReplies).toEqual({
        version: 1,
        replies: [{ text: "Pinned suggestion" }],
      });
      completionCreate.mockReset();

      // After the mid-turn disable, a fresh turn never sees the tool.
      completionCreate.mockResolvedValueOnce(finalCompletion("After disable"));
      const afterDisable = await sendChat(
        token,
        conversationThree,
        "After disable",
      );
      expect(afterDisable.suggestedReplies).toBeUndefined();
      const afterDisableTools = (
        completionCreate.mock.calls[0][0].tools as Array<{
          function: { name: string };
        }>
      ).map((tool) => tool.function.name);
      expect(afterDisableTools).not.toContain("suggest_replies");

      await setOk("suggestedReplies.enabled", true, 3);
      await setOk("suggestedReplies.maxCount", 1, 1);
      const conversationTwoId = await createConversation(token);
      completionCreate.mockReset();
      completionCreate
        .mockResolvedValueOnce(suggestionsCompletion(["A", "B"]))
        .mockResolvedValueOnce(finalCompletion("Cap one answer"));
      const capOne = await sendChat(token, conversationTwoId, "Suggest capped");
      expect(capOne.suggestedReplies).toBeUndefined();

      completionCreate.mockReset();
      completionCreate
        .mockResolvedValueOnce(suggestionsCompletion(["A"]))
        .mockResolvedValueOnce(finalCompletion("Stored history answer"));
      const storedTurn = await sendChat(
        token,
        conversationThree,
        "Stored history",
      );
      expect(storedTurn.suggestedReplies).toEqual({
        version: 1,
        replies: [{ text: "A" }],
      });
      const history = await api(token)
        .get(`/api/ai/conversations/${conversationThree}`)
        .expect(200);
      const messages = history.body.data.messages as Array<{
        suggestedReplies?: { replies: unknown[] };
      }>;
      expect(
        messages.some(
          (message) => message.suggestedReplies?.replies.length === 1,
        ),
      ).toBe(true);
    }, 30_000);
  },
);
