import "../../tasks/index.js";
import "../../categories/index.js";
import "../../users/index.js";
import { conversationService } from "../../chat/conversations/services/conversationService.js";
import { chatRunService } from "../../chat/streaming/services/chatRunService.js";

const Task = mongoose.model("Task");
const Category = mongoose.model("Category");
const User = mongoose.model("User");
import Conversation from "../../chat/conversations/models/conversation.model.js";

import ChatTurn from "../../chat/streaming/models/ChatTurn.js";
import ChatTurnEvent from "../../chat/streaming/models/ChatTurnEvent.js";
import { chatTurnRepository } from "../../chat/streaming/repositories/chatTurnRepository.js";
import { chatStreamRepository } from "../../chat/streaming/repositories/chatStreamRepository.js";
import { resolveContext } from "../agentDraftService.js";

import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import {
  connectChatTestMongo,
  disconnectChatTestMongo,
  createUserAndConversations,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";
import {
  listDrafts,
  writeDraft,
  readDraft,
  finishDraft,
  cleanupDrafts,
} from "../agentDraftService.js";
import {
  AgentDraft,
  AgentDraftRevision,
  DraftReceipt,
} from "../agentDraft.model.js";
import mongoose from "mongoose";
import UserSkill from "../userSkill.model.js";
import UserSkillQuota from "../userSkillQuota.model.js";
import { configureSkillChatPort } from "../skill.ports.js";
const form = {
  name: "Tutor",
  description: "Japanese",
  instructions: "  marker 漢字  ",
  enabled: false,
};
const create = (user: string) =>
  writeDraft(user, "create", "", { requestId: randomUUID(), form });
describe.runIf(hasChatTestMongo())("agent drafts", () => {
  let user: string;
  beforeAll(async () => {
    configureSkillChatPort({
      openDraftConversation: async () => {
        throw new Error("Not used by draft persistence tests");
      },
      hasActiveTurnPinningDraft: async (userId, draftId, session) =>
        Boolean(
          await ChatTurn.exists({
            userId,
            "pageContext.draftId": draftId,
            status: { $in: ["processing", "stopping", "awaiting_user"] },
          }).session(session),
        ),
    });
    await connectChatTestMongo();
    user = (await createUserAndConversations(1)).userId;
    await Promise.all([
      AgentDraft.init(),
      AgentDraftRevision.init(),
      DraftReceipt.init(),
      UserSkill.init(),
      UserSkillQuota.init(),
    ]);
  });
  afterAll(disconnectChatTestMongo);
  it("deduplicates consecutive snapshots and replays no-op receipts after head changes", async () => {
    const { draftId: id } = await create(user);
    const request = { requestId: randomUUID(), form, expectedHeadRevision: 1 };
    const append = (body: typeof request) =>
      writeDraft(user, "append", id, body);
    for (let i = 0; i < 9; i++)
      expect(
        (await append(i ? { ...request, requestId: randomUUID() } : request))
          .draftRevision,
      ).toBe(1);
    expect(await AgentDraftRevision.countDocuments({ draftId: id })).toBe(1);
    await append({
      ...request,
      requestId: randomUUID(),
      form: { ...form, name: "B" },
    });
    expect((await append(request)).draftRevision).toBe(1);
    await expect(
      append({ ...request, expectedHeadRevision: 2 }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(
      (
        await append({
          ...request,
          requestId: randomUUID(),
          expectedHeadRevision: 2,
        })
      ).draftRevision,
    ).toBe(3);
    expect((await readDraft(user, id, 1)).form).toEqual(form);
    await expect(
      readDraft(new mongoose.Types.ObjectId().toString(), id, 1),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
  it("serializes conflicting appends, detaches late results, saves once and preserves disabled state", async () => {
    const ref = await create(user);
    const writes = await Promise.allSettled(
      ["B", "C"].map((name) =>
        writeDraft(user, "append", ref.draftId, {
          requestId: randomUUID(),
          expectedHeadRevision: 1,
          form: { ...form, name },
        }),
      ),
    );
    expect(writes.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const late = await mongoose.connection.transaction((s) =>
      finishDraft(
        user,
        {
          kind: "skill",
          revision: randomUUID(),
          draftId: ref.draftId,
          draftRevision: 1,
        },
        form,
        randomUUID(),
        s,
      ),
    );
    expect(late?.draftId).not.toBe(ref.draftId);
    expect(late?.revision).toBeUndefined();
    const save = () => writeDraft(user, "save", ref.draftId, body);
    const body = { requestId: randomUUID(), expectedHeadRevision: 2 };
    const saved = await save();
    expect(await save()).toEqual(saved);
    expect(
      await UserSkill.countDocuments({ userId: user, enabled: false }),
    ).toBe(1);
    expect((await UserSkillQuota.findOne({ userId: user }))?.count).toBe(1);
  });
  it("serializes the last quota slot and rolls back the losing save", async () => {
    const { userId } = await createUserAndConversations(1);
    await UserSkillQuota.create({ userId, count: 49 });
    const refs = await Promise.all([create(userId), create(userId)]);
    const saves = await Promise.allSettled(
      refs.map((ref) =>
        writeDraft(userId, "save", ref.draftId, {
          requestId: randomUUID(),
          expectedHeadRevision: 1,
        }),
      ),
    );
    expect(saves.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await UserSkillQuota.findOne({ userId }))?.count).toBe(50);
    expect(await AgentDraft.countDocuments({ userId, status: "draft" })).toBe(
      1,
    );
    expect(await UserSkill.countDocuments({ userId })).toBe(1);
  });
  it("restores by appending, lists only metadata and rejects stale skill versions", async () => {
    const { userId } = await createUserAndConversations(1);
    const original = await create(userId);
    const saved = await writeDraft(userId, "save", original.draftId, {
      requestId: randomUUID(),
      expectedHeadRevision: 1,
    });
    const { draftId } = await writeDraft(userId, "create", "", {
      requestId: randomUUID(),
      targetSkillId: saved.skillId,
      baseVersion: 1,
      form,
    });
    await writeDraft(userId, "append", draftId, {
      requestId: randomUUID(),
      expectedHeadRevision: 1,
      form: { ...form, name: "Changed" },
    });
    await writeDraft(userId, "restore", draftId, {
      requestId: randomUUID(),
      expectedHeadRevision: 2,
      draftRevision: 1,
    });
    expect((await readDraft(userId, draftId, 3)).form).toEqual(form);
    expect((await listDrafts(userId, draftId)).items).toHaveLength(3);
    const list = await listDrafts(userId);
    expect(list.items).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain("marker");
    await UserSkill.updateOne({ _id: saved.skillId }, { $inc: { version: 1 } });
    await expect(
      writeDraft(userId, "save", draftId, {
        requestId: randomUUID(),
        expectedHeadRevision: 3,
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect((await readDraft(userId, draftId, 3)).status).toBe("draft");
  });
  it("revokes discarded revisions immediately and supports repeated cleanup", async () => {
    const { draftId } = await create(user);
    await writeDraft(user, "discard", draftId, {
      requestId: randomUUID(),
      expectedHeadRevision: 1,
    });
    await expect(readDraft(user, draftId, 1)).rejects.toMatchObject({
      statusCode: 404,
    });
    const now = new Date(Date.now() + 2 * 86400000);
    await cleanupDrafts(now, true);
    expect(await AgentDraft.exists({ _id: draftId })).toBeTruthy();
    await cleanupDrafts(now, false);
    expect(await cleanupDrafts(now, false)).toBe(0);
    expect(await AgentDraftRevision.countDocuments({ draftId })).toBe(0);
  });
});

describe.runIf(hasChatTestMongo())("stored turns", () => {
  beforeAll(async () => {
    await connectChatTestMongo();
  });
  afterAll(disconnectChatTestMongo);
  it("persists a single large input across ten turns with no structured duplicates", async () => {
    const {
      userId,
      conversationIds: [conversationId],
    } = await createUserAndConversations(1);
    const large = { ...form, instructions: "marker" + "漢".repeat(9994) };
    const { draftId } = await writeDraft(userId, "create", "", {
      requestId: randomUUID(),
      form: large,
    });
    const bytes = mongoose.mongo.BSON.calculateObjectSize;
    let refBytes = 0,
      inlineBytes = 0;
    for (let i = 0; i < 10; i++) {
      const ref = {
        kind: "skill" as const,
        revision: randomUUID(),
        draftId,
        draftRevision: 1,
      };
      const { turn } = await chatTurnRepository.claim(
        userId,
        conversationId,
        randomUUID(),
        "Review",
        "auto",
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        ref,
      );
      await chatStreamRepository.finish(turn._id, turn.executionToken, {
        status: "completed",
        result: { conversationId, status: "completed", response: "Ready" },
      });
      const { name, description, instructions } = large;
      refBytes += bytes(ref);
      inlineBytes += bytes({
        kind: "skill",
        revision: ref.revision,
        name,
        description,
        instructions,
      });
    }
    const turns = await ChatTurn.find({ userId }).lean();
    const events = await ChatTurnEvent.find({ userId }).lean();
    const revisions = await AgentDraftRevision.find({ userId }).lean();
    const receipts = await DraftReceipt.find({ userId }).lean();
    expect(turns).toHaveLength(10);
    expect(revisions).toHaveLength(1);
    expect(JSON.stringify([turns, events, receipts])).not.toContain("marker");
    expect(refBytes + bytes(revisions[0])).toBeLessThan(inlineBytes);
    console.info("A1 BSON bytes", {
      inlineBytes,
      refBytes,
      snapshot: bytes(revisions[0]),
      receipt: bytes(receipts[0]),
      events: events.reduce((total, e) => total + bytes(e), 0),
    });
  }, 15000);
  it("defers cleanup while a pinned turn runs and never revives an expired draft", async () => {
    const {
      userId,
      conversationIds: [conversationId],
    } = await createUserAndConversations(1);
    const { draftId } = await create(userId);
    const ctx = {
      kind: "skill" as const,
      revision: randomUUID(),
      draftId,
      draftRevision: 1,
    };
    const { turn } = await chatTurnRepository.claim(
      userId,
      conversationId,
      randomUUID(),
      "Review",
      "auto",
      undefined,
      undefined,
      undefined,
      [],
      undefined,
      undefined,
      undefined,
      ctx,
    );
    await AgentDraft.updateOne(
      { _id: draftId },
      { $set: { expiresAt: new Date(0) } },
    );
    await cleanupDrafts(new Date(), false);
    expect(await AgentDraft.exists({ _id: draftId })).toBeTruthy();
    const finished = await chatStreamRepository.finish(
      turn._id,
      turn.executionToken,
      {
        status: "completed",
        result: {
          conversationId,
          status: "completed",
          response: "Ready",
          skillDraft: form,
        },
      },
    );
    expect(finished.result?.skillDraftRef).toBeUndefined();
    expect(finished.result?.skillDraft).toBeUndefined();
    await cleanupDrafts(new Date(), false);
    expect(await AgentDraft.exists({ _id: draftId })).toBeNull();
    expect(await AgentDraftRevision.countDocuments({ userId })).toBe(0);
    expect(
      (await chatStreamRepository.getSnapshot(userId, conversationId, turn._id))
        .result?.response,
    ).toBe("Ready");
  });
  it("pins A, redacts malformed checkpoint arguments and hydrates B after C", async () => {
    const {
      userId,
      conversationIds: [conversationId],
    } = await createUserAndConversations(1);
    const { draftId } = await create(userId);
    const ctx = {
      kind: "skill" as const,
      revision: randomUUID(),
      draftId,
      draftRevision: 1,
    };
    const requestId = randomUUID();
    const claim = () =>
      chatTurnRepository.claim(
        userId,
        conversationId,
        requestId,
        "Review",
        "auto",
        undefined,
        undefined,
        undefined,
        [],
        undefined,
        undefined,
        undefined,
        ctx,
      );
    const { turn } = await claim();
    const call = {
      type: "function" as const,
      id: "call",
      function: { name: "propose_skill", arguments: "{marker" },
    };
    await chatTurnRepository.checkpoint(
      turn._id,
      [{ role: "assistant", tool_calls: [call] }],
      turn.executionToken,
    );
    expect(call.function.arguments).toBe("{marker");
    await chatStreamRepository.finish(turn._id, turn.executionToken, {
      status: "completed",
      result: {
        conversationId,
        status: "completed",
        response: "Ready",
        skillDraft: { ...form, name: "B", revision: ctx.revision },
      },
    });
    await writeDraft(userId, "append", draftId, {
      expectedHeadRevision: 2,
      requestId: randomUUID(),
      form: { ...form, name: "C" },
    });
    expect((await claim()).claimed).toBe(false);
    expect(await resolveContext(userId, ctx)).toMatchObject({ name: "Tutor" });
    const raw = await ChatTurn.collection.findOne({ requestId });
    const event = await ChatTurnEvent.findOne({
      turnId: turn._id,
      type: "turn.finished",
    }).lean();
    expect(event).toBeTruthy();
    expect(JSON.stringify([raw, event])).not.toContain("marker");
    expect(raw?.finalResult?.skillDraftRef).toMatchObject({
      draftId,
      draftRevision: 2,
    });
    expect(
      (await chatStreamRepository.getSnapshot(userId, conversationId, turn._id))
        .result?.skillDraft,
    ).toMatchObject({ name: "B", enabled: false });
    expect(await AgentDraftRevision.countDocuments({ draftId })).toBe(3);
  });
});

describe.runIf(hasChatTestMongo())("skill authoring conversation", () => {
  beforeAll(async () => {
    await connectChatTestMongo();
  });
  afterAll(disconnectChatTestMongo);
  it("authorizes and opens one assistant-first thread per task", async () => {
    const { userId } = await createUserAndConversations(1);
    const user = (await User.findById(userId))!;
    const category = await Category.create({ name: "Tasks", userId });
    const task = await Task.create({
      title: "Report",
      categoryId: category._id,
    });
    const start = vi
      .spyOn(chatRunService, "start")
      .mockImplementation(() => undefined);
    const open = (actor = user) =>
      conversationService.openTask(String(task._id), "vi", {
        user: actor,
        requestId: randomUUID(),
      });
    try {
      const [a, b] = await Promise.all([open(), open()]);
      expect(a).toEqual(b);
      expect(start).toHaveBeenCalledTimes(1);
      const turn = start.mock.calls[0][0];
      expect(turn.taskOpening).toBe("vi");
      expect(turn.pageContext).toMatchObject({
        kind: "task",
        id: String(task._id),
      });
      const view = await conversationService.get(userId, a.conversationId);
      expect(view?.pending).toEqual([]);
      await chatStreamRepository.finish(turn._id, turn.executionToken, {
        status: "completed",
        result: {
          conversationId: a.conversationId,
          status: "completed",
          response: "Cần giúp gì?",
        },
      });
      expect(
        (await conversationService.get(userId, a.conversationId))?.messages.map(
          (m) => m.sender,
        ),
      ).toEqual(["bot"]);
      const other = await createUserAndConversations(1, 2);
      await expect(
        open((await User.findById(other.userId))!),
      ).rejects.toMatchObject({ statusCode: 403 });
      await Task.deleteOne({ _id: task._id });
      await expect(open()).rejects.toMatchObject({ statusCode: 404 });
    } finally {
      start.mockRestore();
    }
  });
  it("opens one assistant-first conversation per owned draft under concurrent clicks", async () => {
    const { userId } = await createUserAndConversations(1);
    const user = (await User.findById(userId))!;
    const { draftId } = await create(userId);
    const start = vi
      .spyOn(chatRunService, "start")
      .mockImplementation(() => undefined);
    try {
      const open = (expectedHeadRevision: number) =>
        conversationService.openSkillDraft(
          draftId,
          expectedHeadRevision,
          "vi",
          { user, requestId: randomUUID() },
        );
      const [first, second] = await Promise.all([open(1), open(1)]);
      expect(first).toEqual(second);
      expect(start).toHaveBeenCalledTimes(1);
      const turn = start.mock.calls[0][0];
      expect(turn.skillOpening).toBe("vi");
      const view = await conversationService.get(userId, first.conversationId);
      expect(view?.pending).toEqual([]);
      expect(view?.messages.some((m) => m.sender === "user")).toBe(false);
      await chatStreamRepository.finish(turn._id, turn.executionToken, {
        status: "completed",
        result: {
          conversationId: first.conversationId,
          status: "completed",
          response: "Bạn muốn soạn kỹ năng gì?",
        },
      });
      const history = await conversationService.get(
        userId,
        first.conversationId,
      );
      expect(history?.messages.map((m) => m.sender)).toEqual(["bot"]);
      await writeDraft(userId, "append", draftId, {
        requestId: randomUUID(),
        expectedHeadRevision: 1,
        form: { ...form, name: "B" },
      });
      expect(await open(2)).toEqual(first);
      expect(start).toHaveBeenCalledTimes(1);
      await expect(open(1)).rejects.toMatchObject({ statusCode: 409 });
      const other = await createUserAndConversations(1, 2);
      await expect(
        conversationService.openSkillDraft(draftId, 2, "en", {
          user: (await User.findById(other.userId))!,
          requestId: randomUUID(),
        }),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(await Conversation.countDocuments({ userId })).toBe(2);
    } finally {
      start.mockRestore();
    }
  });
});
