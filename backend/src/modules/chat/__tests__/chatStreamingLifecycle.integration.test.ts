import TaskProposal from "../../a2ui/models/TaskProposal.js";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  connectChatTestMongo,
  disconnectChatTestMongo,
  createUserAndConversations,
  claimFor,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";
import User from "../../users/user.model.js";
import ChatTurn from "../streaming/models/ChatTurn.js";
import { agentService } from "../agent/services/agentService.js";
import { chatRunService } from "../streaming/services/chatRunService.js";
import { chatStreamRepository } from "../streaming/repositories/chatStreamRepository.js";
import { conversationService } from "../conversations/services/conversationService.js";
import type { AgentInteraction } from "../types/IAgent.js";

describe.skipIf(!hasChatTestMongo())("real streaming turn lifecycle", () => {
  beforeAll(async () => {
    await connectChatTestMongo("orbit_chat_lifecycle");
  });
  afterEach(async () => {
    await chatRunService.shutdown();
    chatRunService._resetForTest();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  afterAll(disconnectChatTestMongo);

  it.each([
    "success",
    "cancel",
    "provider_error",
    "deadline",
    "menu",
    "proposal",
    "proposal_deadline",
  ] as const)(
    "persists exactly one correct terminal event for %s",
    async (scenario) => {
      vi.stubEnv(
        "A2UI_TASK_PROPOSALS_ENABLED",
        scenario.startsWith("proposal") ? "true" : "false",
      );
      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const user = (await User.findById(userId))!;
      const { turn } = await claimFor(
        userId,
        conversationId,
        `lifecycle-${scenario}`,
      );
      if (scenario === "deadline") {
        turn.deadlineAt = new Date(Date.now() + 250);
        await turn.save();
      }
      let entered!: () => void;
      const firstDelta = new Promise<void>((resolve) => {
        entered = resolve;
      });
      let allowFinish!: () => void;
      const finishAllowed = new Promise<void>((resolve) => {
        allowFinish = resolve;
      });
      const interaction: AgentInteraction = {
        id: "menu-question",
        kind: "clarification",
        question: "Which direction?",
        options: [{ id: "first", label: "First" }],
        allowCustomAnswer: true,
        status: "pending",
        toolCallId: "private-tool-id",
      };
      vi.spyOn(agentService, "chatWithMcp").mockImplementation(
        async (_input, _context, memory) => {
          await memory!.stream!.emit({
            type: "assistant.delta",
            payload: {
              messageId: `${turn._id}:bot`,
              text: "Nội dung đang viết",
            },
          });
          entered();
          if (scenario === "cancel" || scenario === "deadline") {
            await new Promise<void>((_resolve, reject) =>
              memory!.stream!.signal.addEventListener(
                "abort",
                () => reject(new Error("aborted")),
                { once: true },
              ),
            );
          }
          await finishAllowed;
          if (scenario.startsWith("proposal"))
            return {
              proposalItems: [
                { title: "Review streaming", priority: "Medium" },
              ],
            };
          if (scenario === "provider_error")
            throw new Error("provider offline");
          if (scenario === "menu") return { interaction };
          return "Nội dung đang viết";
        },
      );
      if (scenario === "proposal_deadline") {
        const finish = chatStreamRepository.finishInSession;
        vi.spyOn(
          chatStreamRepository,
          "finishInSession",
        ).mockImplementationOnce(async (id, token, outcome, session) => {
          await ChatTurn.updateOne(
            { _id: id },
            { $set: { deadlineAt: new Date(Date.now() - 1) } },
            { session },
          );
          return finish.call(chatStreamRepository, id, token, outcome, session);
        });
      }
      chatRunService.start(turn.toObject(), {
        user,
        requestId: turn.requestId,
        scopes: ["tasks:write"],
      });
      try {
        await firstDelta;
        // Provider callbacks accept deltas into a bounded buffer; observe the
        // committed snapshot independently instead of treating acceptance as commit.
        await vi.waitFor(
          async () => {
            const live = await chatStreamRepository.getSnapshot(
              userId,
              conversationId,
              turn._id,
            );
            expect(live.status).toBe("processing");
            expect(live.partialResponse).toBe("Nội dung đang viết");
          },
          { timeout: 5000, interval: 10 },
        );
        if (scenario === "cancel")
          await chatRunService.cancel(userId, conversationId, turn._id);
      } finally {
        allowFinish();
      }
      await vi.waitFor(
        () => expect(chatRunService.hasActiveRun(turn._id)).toBe(false),
        { timeout: 5000 },
      );
      const snapshot = await chatStreamRepository.getSnapshot(
        userId,
        conversationId,
        turn._id,
      );
      const expected = {
        success: "completed",
        cancel: "cancelled",
        provider_error: "failed",
        deadline: "timed_out",
        menu: "completed",
        proposal: "completed",
        proposal_deadline: "timed_out",
      }[scenario];
      expect(snapshot.status).toBe(expected);
      const events = await chatStreamRepository.readEvents(
        userId,
        conversationId,
        turn._id,
        0,
      );
      const finals = events.filter((event) => event.event === "turn.finished");
      expect(finals).toHaveLength(1);
      expect(finals[0].data.payload).toMatchObject({ status: expected });
      if (scenario === "menu") {
        expect(snapshot.result?.interaction).toMatchObject({
          question: "Which direction?",
        });
        expect(snapshot.result?.interaction).not.toHaveProperty("toolCallId");
        const saved = await ChatTurn.findById(turn._id).lean();
        expect(saved?.interactions[0].toolCallId).toBe("private-tool-id");
      } else if (scenario === "proposal_deadline") {
        expect(await TaskProposal.countDocuments({ turnId: turn._id })).toBe(0);
        expect(snapshot.result?.proposal).toBeUndefined();
      } else if (scenario === "proposal") {
        expect(snapshot.result?.proposal).toMatchObject({
          items: [{ title: "Review streaming" }],
        });
      } else {
        expect(snapshot.result?.response).toBe("Nội dung đang viết");
        const history = await conversationService.get(userId, conversationId);
        expect(
          history?.messages.some(
            (message) => message.text === "Nội dung đang viết",
          ),
        ).toBe(true);
        if (expected !== "completed")
          expect(history?.messages).toContainEqual(
            expect.objectContaining({
              sender: "bot",
              text: "Nội dung đang viết",
              turnStatus: expected,
            }),
          );
      }
    },
  );

  it("retains emitted reply blocks and committed activities while sanitizing raw failure reason", async () => {
    const { userId, conversationIds } = await createUserAndConversations(1);
    const conversationId = conversationIds[0];
    const user = (await User.findById(userId))!;
    const { turn } = await claimFor(
      userId,
      conversationId,
      "lifecycle-partial-failure",
    );

    vi.spyOn(agentService, "chatWithMcp").mockImplementation(
      async (_input, _context, memory) => {
        await memory?.checkpoint?.(
          [{ role: "user", content: "Create and summarize" }],
          [
            {
              id: "act-1",
              requestId: turn.requestId,
              toolCallId: "tc-create",
              kind: "task_created",
              status: "succeeded",
              title: "Created: Prep",
              resourceType: "task",
              resourceId: "task-1",
              occurredAt: new Date().toISOString(),
            },
          ],
          [],
          {
            version: 1,
            blocks: [
              { id: "blk-1", kind: "text", text: "Retained analysis block" },
            ],
          },
          { b1: "blk-1" },
        );
        throw new Error("Raw upstream provider error secret=abc123");
      },
    );

    chatRunService.start(turn.toObject(), {
      user,
      requestId: turn.requestId,
      scopes: ["tasks:write"],
    });

    await vi.waitFor(
      () => expect(chatRunService.hasActiveRun(turn._id)).toBe(false),
      { timeout: 5000 },
    );

    const snapshot = await chatStreamRepository.getSnapshot(
      userId,
      conversationId,
      turn._id,
    );
    expect(snapshot.status).toBe("failed");
    expect(snapshot.terminalReason).toBe("unknown_error");
    expect(snapshot.result?.reply?.blocks).toHaveLength(1);
    expect(snapshot.result?.activities).toHaveLength(1);

    const history = await conversationService.get(userId, conversationId);
    const bot = history?.messages.find((m) => m.id === `${turn._id}:bot`) as
      | {
          turnStatus?: string;
          terminalReason?: string;
          reply?: { blocks: Array<{ id: string }> };
          activities?: Array<{ title: string }>;
        }
      | undefined;
    expect(bot?.turnStatus).toBe("failed");
    expect(bot?.terminalReason).toBe("unknown_error");
    expect(bot?.reply?.blocks).toHaveLength(1);
    expect(bot?.activities?.[0]?.title).toBe("Created: Prep");
  });
});
