import { randomUUID } from "node:crypto";
import express from "express";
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
} from "vitest";

const storageState = vi.hoisted(() => ({
  objects: new Map<string, Buffer>(),
  puts: 0,
  removeFailures: 0,
}));

vi.mock("../src/shared/libs/objectStorage.js", async () => {
  const { Readable } = await import("node:stream");
  return {
    objectStorage: {
      put: async (key: string, data: Buffer) => {
        storageState.puts += 1;
        storageState.objects.set(key, Buffer.from(data));
      },
      get: async (key: string) => {
        const data = storageState.objects.get(key);
        if (!data) {
          const error = new Error("NoSuchKey") as Error & { code?: string };
          error.code = "NoSuchKey";
          throw error;
        }
        return Readable.from(data);
      },
      remove: async (key: string) => {
        if (storageState.removeFailures > 0) {
          storageState.removeFailures -= 1;
          throw new Error("storage unavailable");
        }
        storageState.objects.delete(key);
      },
      headBucket: async () => true,
    },
  };
});

import Attachment from "../src/modules/attachments/attachment.model.js";
import { STORAGE_QUOTA_ERROR } from "../src/modules/attachments/attachment.errors.js";
import { AppError } from "../src/shared/errors/AppError.js";
import { errorHandler } from "../src/shared/errors/errorHandler.js";
import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

type Account = {
  id: string;
  token: string;
  refreshToken: string;
  email: string;
  password: string;
};
type Accounts = {
  admin: Account;
  peer: Account;
  user: Account;
  other: Account;
};
const CONFIG_KEYS = [
  "ADMIN_WRITES_ENABLED",
  "ENTITLEMENTS_ENFORCEMENT",
  "PLAN_FREE_STORAGE_BYTES",
  "PLAN_PRO_STORAGE_BYTES",
];
let savedEnv: Record<string, string | undefined> = {};
let accounts: Accounts;

const attachments = () => mongoose.connection.collection("attachments");
const guards = () => mongoose.connection.collection("ai_quota_guards");
const ownerId = (id: string) => new mongoose.Types.ObjectId(id);

async function createConversation(token: string): Promise<string> {
  const conversationId = randomUUID();
  await api(token)
    .post("/api/ai/conversations")
    .send({ conversationId })
    .expect(201);
  return conversationId;
}

function upload(
  token: string,
  conversationId: string,
  size: number,
  name = "notes.txt",
) {
  return request(app)
    .post(`/api/ai/conversations/${conversationId}/attachments`)
    .set("Authorization", `Bearer ${token}`)
    .attach("file", Buffer.alloc(size, "a"), name);
}

async function changePlan(
  targetId: string,
  plan: "FREE" | "PRO",
  expectedPlanRevision: number,
) {
  return api(accounts.admin.token)
    .put(`/api/admin/users/${targetId}/plan`)
    .send({ plan, expectedPlanRevision, reasonCode: "SUPPORT_REQUEST" });
}

beforeAll(setupAdminDb);
afterAll(teardownAdminDb);

beforeEach(async () => {
  savedEnv = Object.fromEntries(
    CONFIG_KEYS.map((key) => [key, process.env[key]]),
  );
  process.env.ADMIN_WRITES_ENABLED = "true";
  delete process.env.ENTITLEMENTS_ENFORCEMENT;
  process.env.PLAN_FREE_STORAGE_BYTES = "20";
  process.env.PLAN_PRO_STORAGE_BYTES = "100";
  storageState.objects.clear();
  storageState.puts = 0;
  storageState.removeFailures = 0;
  accounts = await seedAccounts();
});

afterEach(() => {
  for (const key of CONFIG_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.restoreAllMocks();
});

describe.skipIf(!hasChatTestMongo())("storage quota error projection", () => {
  const quotaApp = express();
  quotaApp.get("/api/storage", () => {
    throw new AppError(STORAGE_QUOTA_ERROR.EXCEEDED, {
      details: {
        plan: "FREE",
        limitBytes: 20,
        usedBytes: 20,
        incomingBytes: 1,
        fileName: "sentinel-private-file.txt",
        objectKey: "sentinel-private-key",
        ownerEmail: "sentinel@example.com",
      },
    });
  });
  quotaApp.get("/api/admin/storage", () => {
    throw new AppError(STORAGE_QUOTA_ERROR.EXCEEDED, {
      details: {
        plan: "PRO",
        limitBytes: 100,
        usedBytes: 100,
        incomingBytes: 1,
      },
    });
  });
  quotaApp.get("/api/storage-invalid", () => {
    throw new AppError(STORAGE_QUOTA_ERROR.EXCEEDED, {
      details: {
        plan: "FREE",
        limitBytes: -1,
        usedBytes: 2.5,
        incomingBytes: "10",
        fileName: "sentinel-private-file.txt",
      },
    });
  });
  quotaApp.use(errorHandler);

  it("returns only safe plan and byte counters and strips extra fields", async () => {
    const response = await request(quotaApp).get("/api/storage").expect(413);
    expect(response.body).toEqual({
      code: "STORAGE_QUOTA_EXCEEDED",
      message: "Attachment storage limit exceeded",
      details: {
        plan: "FREE",
        limitBytes: 20,
        usedBytes: 20,
        incomingBytes: 1,
      },
    });
    const body = JSON.stringify(response.body);
    expect(body).not.toContain("sentinel-private-file.txt");
    expect(body).not.toContain("sentinel-private-key");
    expect(body).not.toContain("sentinel@example.com");
  });

  it("suppresses unsafe storage quota details and never returns them on admin paths", async () => {
    const invalid = await request(quotaApp)
      .get("/api/storage-invalid")
      .expect(413);
    expect(invalid.body).toEqual({
      code: "STORAGE_QUOTA_EXCEEDED",
      message: "Attachment storage limit exceeded",
    });
    expect(JSON.stringify(invalid.body)).not.toContain(
      "sentinel-private-file.txt",
    );

    const admin = await request(quotaApp).get("/api/admin/storage").expect(413);
    expect(admin.headers["cache-control"]).toBe("private, no-store");
    expect(admin.body).toEqual({
      code: "STORAGE_QUOTA_EXCEEDED",
      message: "Attachment storage limit exceeded",
    });
  });
});

describe.skipIf(!hasChatTestMongo())("attachment storage admission", () => {
  it("measures every owned Attachment state and allows exactly the limit", async () => {
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_STORAGE_BYTES = "20";
    const { user, other } = accounts;
    const conversationId = await createConversation(user.token);
    const seeded = [
      ["staging", 3],
      ["uploaded", 4],
      ["attached", 5],
      ["deleting", 6],
    ] as const;
    await Attachment.create([
      ...seeded.map(([state, size]) => ({
        _id: randomUUID(),
        userId: ownerId(user.id),
        conversationId,
        objectKey: `seed/${state}`,
        name: `${state}.txt`,
        mimeType: "text/plain",
        size,
        state,
      })),
      {
        _id: randomUUID(),
        userId: ownerId(other.id),
        conversationId: randomUUID(),
        objectKey: "foreign/large",
        name: "foreign.txt",
        mimeType: "text/plain",
        size: 1000,
        state: "attached",
      },
    ]);

    await upload(user.token, conversationId, 2).expect(201);
    expect(await Attachment.countDocuments({ userId: ownerId(user.id) })).toBe(
      5,
    );

    const denied = await upload(user.token, conversationId, 1).expect(413);
    expect(denied.body).toMatchObject({
      code: "STORAGE_QUOTA_EXCEEDED",
      details: {
        plan: "FREE",
        limitBytes: 20,
        usedBytes: 20,
        incomingBytes: 1,
      },
    });
    expect(JSON.stringify(denied.body)).not.toContain("notes.txt");
    expect(await Attachment.countDocuments({ userId: ownerId(user.id) })).toBe(
      5,
    );
    expect(storageState.puts).toBe(1);
    expect(storageState.objects.size).toBe(1);
  });

  it("allows over-limit uploads in report_only and blocks at the same boundary in enforce", async () => {
    process.env.PLAN_FREE_STORAGE_BYTES = "10";
    const { user } = accounts;
    const conversationId = await createConversation(user.token);

    const report = await upload(user.token, conversationId, 15).expect(201);
    expect(report.body.data).toMatchObject({ size: 15 });
    expect(
      await Attachment.countDocuments({
        userId: ownerId(user.id),
        state: "uploaded",
      }),
    ).toBe(1);

    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    const denied = await upload(user.token, conversationId, 1).expect(413);
    expect(denied.body.code).toBe("STORAGE_QUOTA_EXCEEDED");
    expect(denied.body.details).toMatchObject({
      plan: "FREE",
      limitBytes: 10,
      usedBytes: 15,
      incomingBytes: 1,
    });
    expect(await Attachment.countDocuments()).toBe(1);
    expect(storageState.puts).toBe(1);

    delete process.env.ENTITLEMENTS_ENFORCEMENT;
    await upload(user.token, conversationId, 16).expect(201);
    expect(await Attachment.countDocuments()).toBe(2);
    expect(storageState.puts).toBe(2);
  });

  it("serializes competing uploads on the owner guard so only one wins", async () => {
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_STORAGE_BYTES = "10";
    const { user } = accounts;
    const first = await createConversation(user.token);
    const second = await createConversation(user.token);

    const responses = await Promise.all([
      upload(user.token, first, 6),
      upload(user.token, second, 6),
    ]);
    expect(
      responses.map((response) => response.status).sort((a, b) => a - b),
    ).toEqual([201, 413]);
    const denied = responses.find((response) => response.status === 413)!;
    expect(denied.body).toMatchObject({
      code: "STORAGE_QUOTA_EXCEEDED",
      details: {
        plan: "FREE",
        limitBytes: 10,
        usedBytes: 6,
        incomingBytes: 6,
      },
    });

    const rows = await attachments()
      .find({ userId: ownerId(user.id) })
      .toArray();
    expect(rows).toHaveLength(1);
    expect(rows.reduce((sum, row) => sum + Number(row.size), 0)).toBe(6);
    expect(storageState.puts).toBe(1);
    const guard = await guards().findOne({ _id: ownerId(user.id) });
    expect(guard).toMatchObject({ serial: 1 });
    expect(await guards().countDocuments({})).toBe(1);
  });

  it("shares the owner guard serial with plan changes so both lock the same document", async () => {
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_STORAGE_BYTES = "10";
    process.env.PLAN_PRO_STORAGE_BYTES = "100";
    const { user } = accounts;
    const conversationId = await createConversation(user.token);

    const [uploaded, changed] = await Promise.all([
      upload(user.token, conversationId, 5),
      changePlan(user.id, "PRO", 0),
    ]);
    expect(uploaded.status).toBe(201);
    expect(changed.status).toBe(200);
    expect(await guards().findOne({ _id: ownerId(user.id) })).toMatchObject({
      serial: 2,
    });
    expect(await Attachment.countDocuments()).toBe(1);
    expect(
      await mongoose.connection
        .collection("account_entitlement_events")
        .countDocuments({
          $or: [{ targetId: user.id }, { targetId: ownerId(user.id) }],
        }),
    ).toBe(1);
  });

  it("keeps existing attachments downloadable after a downgrade while blocking new uploads", async () => {
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_STORAGE_BYTES = "16";
    process.env.PLAN_PRO_STORAGE_BYTES = "64";
    const { user } = accounts;
    const upgraded = await changePlan(user.id, "PRO", 0);
    expect(upgraded.status).toBe(200);
    const conversationId = await createConversation(user.token);
    const uploaded = await upload(user.token, conversationId, 20).expect(201);
    const attachmentId = uploaded.body.data.id as string;

    const downgraded = await changePlan(user.id, "FREE", 1);
    expect(downgraded.status).toBe(200);
    expect(downgraded.body.account).toMatchObject({
      plan: "FREE",
      planRevision: 2,
    });

    const download = await api(user.token)
      .get(
        `/api/ai/conversations/${conversationId}/attachments/${attachmentId}`,
      )
      .expect(200);
    expect(download.text).toBe("a".repeat(20));
    expect(await Attachment.countDocuments({ _id: attachmentId })).toBe(1);

    const denied = await upload(user.token, conversationId, 1).expect(413);
    expect(denied.body).toMatchObject({
      code: "STORAGE_QUOTA_EXCEEDED",
      details: {
        plan: "FREE",
        limitBytes: 16,
        usedBytes: 20,
        incomingBytes: 1,
      },
    });
  });

  it("frees storage only after the object is removed and the Attachment row is deleted", async () => {
    process.env.ENTITLEMENTS_ENFORCEMENT = "enforce";
    process.env.PLAN_FREE_STORAGE_BYTES = "10";
    const { user } = accounts;
    const conversationId = await createConversation(user.token);
    const uploaded = await upload(user.token, conversationId, 10).expect(201);
    const attachmentId = uploaded.body.data.id as string;
    const path = `/api/ai/conversations/${conversationId}/attachments/${attachmentId}`;

    await upload(user.token, conversationId, 1).expect(413);

    storageState.removeFailures = 1;
    await api(user.token).delete(path).expect(503);
    expect(await Attachment.findById(attachmentId).lean()).toMatchObject({
      state: "deleting",
    });
    expect(storageState.objects.size).toBe(1);
    const stillBlocked = await upload(user.token, conversationId, 1).expect(
      413,
    );
    expect(stillBlocked.body.details).toMatchObject({
      usedBytes: 10,
      limitBytes: 10,
    });

    await api(user.token).delete(path).expect(204);
    expect(await Attachment.findById(attachmentId).lean()).toBeNull();
    expect(storageState.objects.size).toBe(0);
    await upload(user.token, conversationId, 1).expect(201);
  });
});
