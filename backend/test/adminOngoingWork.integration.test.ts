import http from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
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
import Task from "../src/modules/tasks/task.model.js";
import Category from "../src/modules/categories/category.model.js";
import Project from "../src/modules/projects/project.model.js";
import Notification from "../src/modules/notifications/notification.model.js";
import PushSubscription from "../src/modules/notifications/pushSubscription.model.js";
import ChatTurn from "../src/modules/chat/streaming/models/ChatTurn.js";
import ChatTurnEvent from "../src/modules/chat/streaming/models/ChatTurnEvent.js";
import ChatRunSlot from "../src/modules/chat/streaming/models/ChatRunSlot.js";
import Conversation from "../src/modules/chat/conversations/models/conversation.model.js";
import { chatRunService } from "../src/modules/chat/streaming/services/chatRunService.js";
import { chatStreamRepository } from "../src/modules/chat/streaming/repositories/chatStreamRepository.js";
import { recoverInterruptedRuns } from "../src/modules/chat/index.js";
import { agentService } from "../src/modules/chat/agent/services/agentService.js";
import { taskWriteService } from "../src/modules/mcp/services/taskWriteService.js";
import { taskService } from "../src/modules/tasks/index.js";
import { generateNotifications } from "../src/modules/notifications/notificationGenerationService.js";
import { notificationRepository } from "../src/modules/notifications/notificationRepository.js";
import { webPushTransport } from "../src/shared/config/webPush.js";
import { claimFor, hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  api,
  app,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";

interface Account {
  id: string;
  token: string;
  refreshToken: string;
  email: string;
  password: string;
}

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (value: unknown): string =>
  typeof value === "string" ? value : "";
const numberValue = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;
async function createCategory(account: Account, name: string) {
  const response = await api(account.token)
    .post("/api/categories")
    .send({ name });
  expect(response.status).toBe(201);
  const body = asRecord(response.body);
  const category = asRecord(body.category ?? body.data ?? response.body);
  const id = text(category._id) || text(category.id);
  expect(id).toMatch(/^[0-9a-f]{24}$/i);
  return id;
}

async function currentRevision(adminToken: string, userId: string) {
  const response = await api(adminToken).get(`/api/admin/users/${userId}`);
  expect(response.status).toBe(200);
  const body = asRecord(response.body);
  const value =
    numberValue(body.accessRevision) ??
    numberValue(asRecord(body.account).accessRevision) ??
    numberValue(asRecord(body.data).accessRevision);
  expect(typeof value).toBe("number");
  return value as number;
}

async function action(
  adminToken: string,
  targetId: string,
  kind: "SUSPEND" | "RESTORE" | "REVOKE_SESSIONS",
  expectedRevision: number,
) {
  const response = await api(adminToken)
    .post(`/api/admin/users/${targetId}/actions`)
    .send({ action: kind, reasonCode: "SECURITY", expectedRevision });
  expect(response.status).toBe(200);
  const body = asRecord(response.body);
  const account = asRecord(body.account ?? response.body);
  const revision = numberValue(account.accessRevision);
  expect(revision).toEqual(expect.any(Number));
  return {
    account,
    revision: revision as number,
    body,
  };
}

async function createTask(account: Account, payload: Record<string, unknown>) {
  const response = await api(account.token).post("/api/tasks").send(payload);
  expect(response.status).toBe(201);
  const body = asRecord(response.body);
  const task = asRecord(body.task ?? body.data ?? response.body);
  const id = text(task._id) || text(task.id);
  expect(id).toMatch(/^[0-9a-f]{24}$/i);
  return id;
}

async function loginFresh(account: Account): Promise<string> {
  const response = await request(app)
    .post("/api/auth/login")
    .send({ email: account.email, password: account.password });
  expect(response.status).toBe(200);
  const body = asRecord(response.body);
  const token = text(body.token) || text(body.accessToken);
  expect(token.length).toBeGreaterThan(10);
  return token;
}

async function enablePush(userId: string) {
  await PushSubscription.create({
    userId: new mongoose.Types.ObjectId(userId),
    endpoint: `https://push.example/${randomUUID()}`,
    keys: { p256dh: "test-p256dh", auth: "test-auth" },
    prefs: { taskDeadlines: true, agentReplies: true },
  });
}

function spyPushTransport() {
  return vi
    .spyOn(webPushTransport, "sendNotification")
    .mockResolvedValue({ statusCode: 201, headers: {}, body: "" } as never);
}

interface PushEnvSnapshot {
  publicKey: string | undefined;
  privateKey: string | undefined;
  subject: string | undefined;
}

let previousPushEnv: PushEnvSnapshot | undefined;
let server: Server | undefined;
let baseUrl = "";

async function shutdownServer(listener: Server): Promise<void> {
  if (!listener.listening) return;
  const { promise, resolve } = Promise.withResolvers<void>();
  // Bounded fallback: open SSE connections can delay close past test teardown.
  const timer = setTimeout(resolve, 5000);
  timer.unref?.();
  listener.close(() => {
    clearTimeout(timer);
    resolve();
  });
  listener.closeAllConnections?.();
  return promise;
}

function restorePushEnv(): void {
  const snapshot = previousPushEnv;
  if (!snapshot) return;
  if (snapshot.publicKey === undefined) delete process.env.VAPID_PUBLIC_KEY;
  else process.env.VAPID_PUBLIC_KEY = snapshot.publicKey;
  if (snapshot.privateKey === undefined) delete process.env.VAPID_PRIVATE_KEY;
  else process.env.VAPID_PRIVATE_KEY = snapshot.privateKey;
  if (snapshot.subject === undefined) delete process.env.VAPID_SUBJECT;
  else process.env.VAPID_SUBJECT = snapshot.subject;
}

describe.skipIf(!hasChatTestMongo())("admin ongoing work boundaries", () => {
  beforeAll(async () => {
    previousPushEnv = {
      publicKey: process.env.VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
      subject: process.env.VAPID_SUBJECT,
    };
    let listener: Server | undefined;
    try {
      await setupAdminDb();

      const vapid = generateVAPIDKeys();
      process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
      process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
      process.env.VAPID_SUBJECT = "mailto:test@orbit.local";

      const candidate = http.createServer(app);
      listener = candidate;
      const listening = Promise.withResolvers<void>();
      const onError = (error: Error) => {
        candidate.off("listening", onListening);
        listening.reject(error);
      };
      const onListening = () => {
        candidate.off("error", onError);
        listening.resolve();
      };
      candidate.once("error", onError);
      candidate.once("listening", onListening);
      candidate.listen(0, "127.0.0.1");
      await listening.promise;
      server = candidate;
      const address = candidate.address() as AddressInfo;
      baseUrl = `http://127.0.0.1:${address.port}`;
    } catch (error) {
      if (listener) await shutdownServer(listener);
      server = undefined;
      restorePushEnv();
      await teardownAdminDb().catch(() => {});
      throw error;
    }
  });

  beforeEach(async () => {
    await Promise.all([
      Notification.deleteMany({}),
      PushSubscription.deleteMany({}),
      ChatTurnEvent.deleteMany({}),
      ChatRunSlot.deleteMany({}),
      ChatTurn.deleteMany({}),
      Conversation.deleteMany({}),
      Task.deleteMany({}),
      Project.deleteMany({}),
      Category.deleteMany({}),
    ]);
  });

  afterEach(async () => {
    await chatRunService.shutdown(1000).catch(() => {});
    chatRunService._resetForTest();
    chatStreamRepository._resetPushDedupForTest?.();
    server?.closeAllConnections?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    const listener = server;
    server = undefined;
    try {
      if (listener) await shutdownServer(listener);
    } finally {
      try {
        restorePushEnv();
      } finally {
        await teardownAdminDb();
      }
    }
  });

  it("stops an in-flight write, stream delivery and reply push after another connection revokes the session", async () => {
    const { admin, user } = await seedAccounts();
    await enablePush(user.id);
    const sendSpy = spyPushTransport();
    const categoryId = await createCategory(user, "Revocation work");

    const committedTaskId = await createTask(user, {
      title: "Committed before revocation",
      categoryId,
    });
    const conversationId = randomUUID();
    const created = await api(user.token)
      .post("/api/ai/conversations")
      .send({ conversationId });
    expect(created.status).toBe(201);

    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const sseAbort = new AbortController();
    const reconnectAbort = new AbortController();
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let reading: Promise<void> | undefined;
    const streamState = { text: "" };
    let turnId = "";

    try {
      vi.spyOn(agentService, "chatWithMcp").mockImplementation(
        async (_input, context, memory) => {
          await memory!.stream!.emit({
            type: "assistant.delta",
            payload: {
              messageId: `${conversationId}:bot`,
              text: "committed chunk",
            },
          });
          entered.resolve();
          await release.promise;
          try {
            await taskWriteService.create(
              {
                idempotencyKey: `revoked-write-${randomUUID()}`,
                title: "Must not be committed",
              },
              context,
            );
          } catch {
            // Expected: the next tool write is fenced by session revocation.
          }
          try {
            await memory!.stream!.emit({
              type: "assistant.delta",
              payload: {
                messageId: `${conversationId}:bot`,
                text: " stale chunk",
              },
            });
          } catch {
            // Expected: stream delivery checkpoints fail closed.
          }
          return "committed chunk";
        },
      );
      const createSpy = vi.spyOn(taskService, "create");

      const started = await api(user.token)
        .post(`/api/ai/conversations/${conversationId}/turns`)
        .send({ requestId: randomUUID(), userInput: "Create a task" });
      expect(started.status).toBe(202);
      const startBody = asRecord(started.body);
      turnId = text(asRecord(startBody.data).turnId) || text(startBody.turnId);
      await entered.promise;
      await vi.waitFor(
        async () => {
          const snapshot = await chatStreamRepository.getSnapshot(
            user.id,
            conversationId,
            turnId,
          );
          expect(snapshot.partialResponse).toContain("committed chunk");
        },
        { timeout: 5000 },
      );

      const stream = await fetch(
        `${baseUrl}/api/ai/conversations/${conversationId}/turns/${turnId}/events?after=0`,
        {
          headers: { Authorization: `Bearer ${user.token}` },
          signal: sseAbort.signal,
        },
      );
      expect(stream.status).toBe(200);
      reader = stream.body!.getReader();
      reading = (async () => {
        const decoder = new TextDecoder();
        try {
          for (;;) {
            const next = await reader!.read();
            if (next.done) return;
            streamState.text += decoder.decode(next.value, { stream: true });
          }
        } catch {
          // Aborted after the assertions below.
        }
      })();
      await vi.waitFor(() => {
        expect(streamState.text).toContain("committed chunk");
      });

      const revision = await currentRevision(admin.token, user.id);
      await action(admin.token, user.id, "REVOKE_SESSIONS", revision);

      const oldMe = await api(user.token).get("/api/auth/me");
      expect(oldMe.status).toBe(401);
      expect(asRecord(oldMe.body).code).toBe("AUTH_SESSION_REVOKED");
      const oldRefresh = await request(app)
        .post("/api/auth/refresh")
        .send({ refreshToken: user.refreshToken });
      expect(oldRefresh.status).toBe(401);
      expect(asRecord(oldRefresh.body).code).toBe("AUTH_SESSION_REVOKED");

      release.resolve();
      await vi.waitFor(
        () => expect(chatRunService.hasActiveRun(turnId)).toBe(false),
        { timeout: 5000 },
      );
      await reading;

      expect(createSpy).not.toHaveBeenCalled();
      expect(sendSpy).not.toHaveBeenCalled();
      expect(await Task.findById(committedTaskId)).not.toBeNull();
      expect(
        await Task.countDocuments({ title: "Must not be committed" }),
      ).toBe(0);
      expect(streamState.text).not.toContain("stale chunk");
      const snapshot = await chatStreamRepository.getSnapshot(
        user.id,
        conversationId,
        turnId,
      );
      expect(snapshot.partialResponse).not.toContain("stale chunk");
      expect(snapshot.status).not.toBe("completed");

      sseAbort.abort();
      await reader.cancel().catch(() => {});
      reader = undefined;

      const reconnect = await fetch(
        `${baseUrl}/api/ai/conversations/${conversationId}/turns/${turnId}/events?after=0`,
        {
          headers: { Authorization: `Bearer ${user.token}` },
          signal: reconnectAbort.signal,
        },
      );
      expect(reconnect.status).toBe(401);
      expect(asRecord(await reconnect.json()).code).toBe(
        "AUTH_SESSION_REVOKED",
      );
    } finally {
      release.resolve();
      sseAbort.abort();
      reconnectAbort.abort();
      await reader?.cancel().catch(() => {});
      await reading?.catch(() => {});
      if (turnId && chatRunService.hasActiveRun(turnId)) {
        await vi
          .waitFor(
            () => expect(chatRunService.hasActiveRun(turnId)).toBe(false),
            {
              timeout: 2000,
            },
          )
          .catch(() => {});
      }
    }
  });

  it("recovers an orphaned run without reply push, keeps old tokens invalid after restore and preserves committed work", async () => {
    const { admin, user } = await seedAccounts();
    await enablePush(user.id);
    const sendSpy = spyPushTransport();
    const categoryId = await createCategory(user, "Recovery work");

    const committedTaskId = await createTask(user, {
      title: "Committed work survives restart",
      categoryId,
    });
    const conversationId = randomUUID();
    const created = await api(user.token)
      .post("/api/ai/conversations")
      .send({ conversationId });
    expect(created.status).toBe(201);
    const { turn } = await claimFor(
      user.id,
      conversationId,
      `orphan-${randomUUID()}`,
    );
    await chatStreamRepository.append(turn._id, turn.executionToken, {
      type: "assistant.delta",
      payload: {
        messageId: `${turn._id}:bot`,
        text: "committed before suspension",
      },
    });
    await chatStreamRepository.append(turn._id, turn.executionToken, {
      type: "tool.started",
      payload: { toolCallId: "pending-tool", label: "Pending tool" },
    });

    const suspended = await action(
      admin.token,
      user.id,
      "SUSPEND",
      await currentRevision(admin.token, user.id),
    );

    expect(await recoverInterruptedRuns(`restart-${randomUUID()}`)).toBe(1);
    const snapshot = await chatStreamRepository.getSnapshot(
      user.id,
      conversationId,
      turn._id,
    );
    expect(snapshot.status).toBe("interrupted");
    expect(snapshot.partialResponse).toContain("committed before suspension");
    expect(snapshot.toolProgress[0]?.status).toBe("unknown");
    expect(await Conversation.findById(conversationId).lean()).toMatchObject({
      activeTurn: null,
    });
    expect(sendSpy).not.toHaveBeenCalled();

    const restored = await action(
      admin.token,
      user.id,
      "RESTORE",
      suspended.revision,
    );
    expect(restored.account.status).toBe("ACTIVE");
    expect(JSON.stringify(restored.body)).not.toContain("restoredAt");

    const oldToken = await api(user.token).get("/api/auth/me");
    expect(oldToken.status).toBe(401);
    expect(asRecord(oldToken.body).code).toBe("AUTH_SESSION_REVOKED");

    const freshToken = await loginFresh(user);
    const me = await api(freshToken).get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(JSON.stringify(me.body)).not.toContain("restoredAt");
    const detail = await api(admin.token).get(`/api/admin/users/${user.id}`);
    expect(detail.status).toBe(200);
    expect(JSON.stringify(detail.body)).not.toContain("restoredAt");
    const task = await api(freshToken).get(`/api/tasks/${committedTaskId}`);
    expect(task.status).toBe(200);
    expect((await ChatTurn.findById(turn._id).lean())?.status).toBe(
      "interrupted",
    );
  });

  it("suppresses reminders across suspension and restore in the same window, allows a new deadline, edits do not reset it, and mixed parents have no recipients", async () => {
    const { admin, user, other } = await seedAccounts();
    await enablePush(user.id);
    const sendSpy = spyPushTransport();

    const base = new Date();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(base);

    const categoryId = await createCategory(user, "Reminder work");
    const dueSoon = new Date(base.getTime() + 2 * 3_600_000);
    const taskId = await createTask(user, {
      title: "Watermark task",
      categoryId,
      dueDate: dueSoon.toISOString(),
    });

    vi.setSystemTime(new Date(base.getTime() + 1000));
    const suspended = await action(
      admin.token,
      user.id,
      "SUSPEND",
      await currentRevision(admin.token, user.id),
    );
    expect((await generateNotifications(new Date())).inserted).toBe(0);
    expect(await Notification.countDocuments({ taskId })).toBe(0);
    expect(sendSpy).not.toHaveBeenCalled();

    vi.setSystemTime(new Date(base.getTime() + 2000));
    const restored = await action(
      admin.token,
      user.id,
      "RESTORE",
      suspended.revision,
    );
    expect(restored.account.status).toBe("ACTIVE");
    const freshToken = await loginFresh(user);
    expect(
      (await generateNotifications(new Date(base.getTime() + 3_600_000)))
        .inserted,
    ).toBe(0);
    expect(await Notification.countDocuments({ taskId })).toBe(0);

    vi.setSystemTime(new Date(base.getTime() + 3000));
    const renamed = await api(freshToken)
      .put(`/api/tasks/${taskId}`)
      .send({ title: "Watermark task renamed" });
    expect(renamed.status).toBe(200);
    expect(
      (await generateNotifications(new Date(base.getTime() + 3_600_000)))
        .inserted,
    ).toBe(0);

    vi.setSystemTime(new Date(base.getTime() + 4000));
    const newDue = new Date(base.getTime() + 2.5 * 3_600_000);
    const moved = await api(freshToken)
      .put(`/api/tasks/${taskId}`)
      .send({ dueDate: newDue.toISOString() });
    expect(moved.status).toBe(200);
    expect(
      (await generateNotifications(new Date(base.getTime() + 3_600_000)))
        .inserted,
    ).toBe(1);
    expect(
      await Notification.countDocuments({
        taskId,
        recipientId: new mongoose.Types.ObjectId(user.id),
        dueAt: newDue,
      }),
    ).toBe(1);
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(
      (await generateNotifications(new Date(base.getTime() + 3_600_000)))
        .inserted,
    ).toBe(0);

    vi.setSystemTime(new Date(base.getTime() + 5000));
    const lateDue = new Date(base.getTime() - 60_000);
    const late = await api(freshToken)
      .put(`/api/tasks/${taskId}`)
      .send({ dueDate: lateDue.toISOString() });
    expect(late.status).toBe(200);
    expect(
      (await generateNotifications(new Date(base.getTime() + 5000))).inserted,
    ).toBe(1);
    expect(
      await Notification.countDocuments({
        taskId,
        recipientId: new mongoose.Types.ObjectId(user.id),
        type: "overdue",
        dueAt: lateDue,
      }),
    ).toBe(1);

    const project = await Project.create({
      userId: new mongoose.Types.ObjectId(other.id),
      name: "Foreign project",
      status: "active",
    });
    const mixedTaskId = new mongoose.Types.ObjectId();
    await Task.collection.insertOne({
      _id: mixedTaskId,
      title: "Mixed parent task",
      status: "in-progress",
      priority: "Medium",
      categoryId: new mongoose.Types.ObjectId(categoryId),
      projectId: project._id,
      startDate: new Date(),
      dueDate: new Date(base.getTime() + 2 * 3_600_000),
      deadlineChangedAt: new Date(base.getTime() + 5000),
      isOverDue: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const pushesBefore = sendSpy.mock.calls.length;
    expect((await generateNotifications(new Date())).inserted).toBe(0);
    expect(await Notification.countDocuments({ taskId: mixedTaskId })).toBe(0);
    expect(sendSpy).toHaveBeenCalledTimes(pushesBefore);
  });

  it("rechecks suspended status before dispatching a reminder inserted just before suspension", async () => {
    const { admin, user } = await seedAccounts();
    await enablePush(user.id);
    const sendSpy = spyPushTransport();
    const categoryId = await createCategory(user, "Race reminders");

    await createTask(user, {
      title: "Race reminder",
      categoryId,
      dueDate: new Date(Date.now() + 2 * 3_600_000).toISOString(),
    });
    const originalInsert = notificationRepository.insertOnce.bind(
      notificationRepository,
    );
    let suspended = false;
    vi.spyOn(notificationRepository, "insertOnce").mockImplementation(
      async (input) => {
        const inserted = await originalInsert(input);
        if (!suspended) {
          suspended = true;
          await action(
            admin.token,
            user.id,
            "SUSPEND",
            await currentRevision(admin.token, user.id),
          );
        }
        return inserted;
      },
    );

    const result = await generateNotifications(new Date());
    expect(result.inserted).toBe(1);
    expect(await Notification.countDocuments()).toBe(1);
    expect(sendSpy).not.toHaveBeenCalled();
  });
});
