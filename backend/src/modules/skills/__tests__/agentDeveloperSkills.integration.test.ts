import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ChatCompletionChunk } from "openai/resources/chat/completions.js";

const completion = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/libs/aiClient.js", () => ({
  getAiClient: () => ({
    chat: { completions: { create: completion } },
  }),
}));
vi.mock("../../../shared/config/env.js", () => ({
  getAiModel: () => "test-model",
}));

import ChatTurn from "../../chat/streaming/models/ChatTurn.js";
import "../../users/index.js";

const User = mongoose.model("User");
import { chatTurnRepository } from "../../chat/streaming/repositories/chatTurnRepository.js";
import { chatStreamRepository } from "../../chat/streaming/repositories/chatStreamRepository.js";
import { getSkillRegistry } from "../registry.js";
import { chatRunService } from "../../chat/streaming/services/chatRunService.js";
import { conversationService } from "../../chat/conversations/services/conversationService.js";
import { runConversationTurn } from "../../chat/conversations/services/conversationTurnService.js";
import { taskProposalActionService } from "../../a2ui/index.js";
import {
  claimFor,
  connectChatTestMongo,
  createUserAndConversations,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";

function makeStreamChunks(text: string): AsyncIterable<ChatCompletionChunk> {
  async function* gen() {
    yield {
      id: "chunk-1",
      object: "chat.completion.chunk",
      created: Date.now(),
      model: "test-model",
      choices: [
        {
          index: 0,
          delta: { role: "assistant", content: text },
          finish_reason: "stop",
          logprobs: null,
        },
      ],
    } as ChatCompletionChunk;
  }
  return gen();
}

describe.skipIf(!hasChatTestMongo())(
  "developer skills persistence & checkpoint integration",
  () => {
    beforeAll(async () => {
      await connectChatTestMongo("orbit_dev_skills_int");
    });

    afterEach(async () => {
      await chatRunService.shutdown();
      chatRunService._resetForTest();
      completion.mockReset();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    afterAll(disconnectChatTestMongo);

    it("persists baseline seed messages and developerSkillsUsed before provider round 0 and across finish", async () => {
      const registry = await getSkillRegistry();
      const conversationVersion = registry.read("conversation").version;
      const workspaceVersion = registry.read("orbit-workspace").version;

      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const user = (await User.findById(userId))!;
      const { turn } = await claimFor(
        userId,
        conversationId,
        `dev-legacy-${randomUUID()}`,
        { userInput: "Check my options and summarize" },
      );

      const captured = { midTurnDoc: null as Record<string, unknown> | null };
      completion
        .mockImplementationOnce(async () => {
          captured.midTurnDoc = (await ChatTurn.findById(
            turn._id,
          ).lean()) as Record<string, unknown> | null;
          return {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "load-ws-1",
                      type: "function",
                      function: {
                        name: "load_skill",
                        arguments: JSON.stringify({
                          skillId: "orbit-workspace",
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          };
        })
        .mockResolvedValueOnce({
          choices: [{ message: { role: "assistant", content: "Summary." } }],
        });

      const result = await runConversationTurn(turn.toObject(), {
        user,
        requestId: turn.requestId,
        scopes: ["tasks:write"],
      });

      expect(captured.midTurnDoc).not.toBeNull();
      expect(captured.midTurnDoc?.developerSkillsUsed).toEqual([
        {
          id: "conversation",
          document: "SKILL.md",
          version: conversationVersion,
          activation: "always",
        },
      ]);
      expect(JSON.stringify(captured.midTurnDoc?.messages)).toContain(
        "call_dev_",
      );

      const finishedTurn = await ChatTurn.findById(turn._id).lean();
      expect(finishedTurn?.status).toBe("completed");
      expect(finishedTurn?.developerSkillsUsed).toEqual([
        {
          id: "conversation",
          document: "SKILL.md",
          version: conversationVersion,
          activation: "always",
        },
        {
          id: "orbit-workspace",
          document: "SKILL.md",
          version: workspaceVersion,
          activation: "on_demand",
        },
      ]);

      expect(result).not.toHaveProperty("developerSkillsUsed");
      const convView = await conversationService.get(userId, conversationId);
      expect(JSON.stringify(convView)).not.toContain("developerSkillsUsed");
      expect(JSON.stringify(convView)).not.toContain(conversationVersion);
      const lastBotMsg = convView?.messages
        .filter((m) => m.sender === "bot")
        .at(-1) as { skillsRead?: unknown } | undefined;
      expect(lastBotMsg?.skillsRead).toEqual([]);
    });

    it("preserves developerSkillsUsed on streaming runs and excludes it from SSE snapshots", async () => {
      const registry = await getSkillRegistry();
      const conversationVersion = registry.read("conversation").version;
      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const user = (await User.findById(userId))!;
      const { turn } = await claimFor(
        userId,
        conversationId,
        `dev-stream-${randomUUID()}`,
        { userInput: "Explain closures" },
      );

      let midTurnAudit: unknown;
      completion.mockImplementationOnce(async () => {
        const doc = await ChatTurn.findById(turn._id).lean();
        midTurnAudit = doc?.developerSkillsUsed;
        return makeStreamChunks("A closure captures its lexical scope.");
      });

      chatRunService.start(turn.toObject(), {
        user,
        requestId: turn.requestId,
        scopes: ["tasks:write"],
      });

      await vi.waitFor(
        async () => {
          const doc = await ChatTurn.findById(turn._id).lean();
          expect(doc?.status).toBe("completed");
        },
        { timeout: 5000, interval: 20 },
      );

      expect(midTurnAudit).toEqual([
        {
          id: "conversation",
          document: "SKILL.md",
          version: conversationVersion,
          activation: "always",
        },
      ]);
      const finalTurn = await ChatTurn.findById(turn._id).lean();
      expect(finalTurn?.developerSkillsUsed).toEqual(midTurnAudit);

      const snapshot = await chatStreamRepository.getSnapshot(
        userId,
        conversationId,
        turn._id,
      );
      expect(snapshot.status).toBe("completed");
      expect(JSON.stringify(snapshot)).not.toContain("developerSkillsUsed");
      expect(JSON.stringify(snapshot)).not.toContain(conversationVersion);
    });

    it("preserves developerSkillsUsed across proposal creation, continuation, and provider failures", async () => {
      vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
      const registry = await getSkillRegistry();
      const conversationVersion = registry.read("conversation").version;
      const { userId, conversationIds } = await createUserAndConversations(2);
      const user = (await User.findById(userId))!;

      // 1. Proposal turn + confirmed continuation
      const convProposal = conversationIds[0];
      const { turn: proposalTurn } = await claimFor(
        userId,
        convProposal,
        `dev-prop-${randomUUID()}`,
        {
          userInput: "Suggest tasks for study",
          mode: "ask",
          intent: "task_proposal",
        },
      );

      completion.mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "prop-call-1",
                  type: "function",
                  function: {
                    name: "propose_tasks",
                    arguments: JSON.stringify({
                      companionText: "Here is a starter task.",
                      items: [{ title: "Read React docs", priority: "High" }],
                    }),
                  },
                },
              ],
            },
          },
        ],
      });

      const proposalRes = await runConversationTurn(proposalTurn.toObject(), {
        user,
        requestId: proposalTurn.requestId,
        scopes: ["tasks:write"],
      });
      const savedProposalTurn = await ChatTurn.findById(
        proposalTurn._id,
      ).lean();
      expect(savedProposalTurn?.developerSkillsUsed).toEqual([
        expect.objectContaining({
          id: "conversation",
          version: conversationVersion,
          activation: "always",
        }),
      ]);

      completion.mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: "assistant",
              content: "Created your starter task.",
            },
          },
        ],
      });

      const proposalId = proposalRes.proposal!.id;
      let continuationTurn:
        | Awaited<
            ReturnType<typeof conversationService.claimProposalContinuation>
          >
        | undefined;
      const confirmReqId = `confirm-${randomUUID()}`;
      await taskProposalActionService.apply(
        userId,
        convProposal,
        proposalId,
        {
          action: "confirm",
          requestId: confirmReqId,
          revision: proposalRes.proposal!.revision,
          items: proposalRes.proposal!.items.map((i) => ({
            id: i.id,
            title: i.title,
            priority: i.priority,
          })),
          selectedItemIds: proposalRes.proposal!.items.map((i) => i.id),
        },
        async (view, session) => {
          continuationTurn =
            await conversationService.claimProposalContinuation(
              userId,
              view,
              confirmReqId,
              session,
            );
        },
      );
      expect(continuationTurn?.turn._id).toBeDefined();
      await runConversationTurn(continuationTurn!.turn, {
        user,
        requestId: continuationTurn!.turn.requestId,
        scopes: ["tasks:write"],
      });
      const contTurn = await ChatTurn.findById(
        continuationTurn!.turn._id,
      ).lean();
      expect(contTurn?.status).toBe("completed");
      expect(contTurn?.developerSkillsUsed).toEqual([
        expect.objectContaining({
          id: "conversation",
          version: conversationVersion,
          activation: "always",
        }),
      ]);

      // 2. Provider failure turn retains pre-dispatch developerSkillsUsed
      const convFail = conversationIds[1];
      const { turn: failTurn } = await claimFor(
        userId,
        convFail,
        `dev-fail-${randomUUID()}`,
        { userInput: "Cause provider error" },
      );
      completion.mockRejectedValueOnce(new Error("provider down"));
      const failRes = await runConversationTurn(failTurn.toObject(), {
        user,
        requestId: failTurn.requestId,
        scopes: ["tasks:write"],
      });
      expect(failRes.status).toBe("failed");
      const savedFailTurn = await ChatTurn.findById(failTurn._id).lean();
      expect(savedFailTurn?.developerSkillsUsed).toEqual([
        expect.objectContaining({
          id: "conversation",
          version: conversationVersion,
          activation: "always",
        }),
      ]);
    });

    it("rejects developerSkillsUsed checkpoint updates outside the execution fence", async () => {
      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const { turn } = await claimFor(
        userId,
        conversationId,
        `dev-fence-${randomUUID()}`,
      );
      const validAudit = [
        {
          id: "conversation",
          document: "SKILL.md",
          version: "v-valid",
          activation: "always" as const,
        },
      ];
      await chatTurnRepository.checkpoint(
        turn._id,
        turn.messages,
        turn.executionToken,
        undefined,
        undefined,
        undefined,
        undefined,
        validAudit,
      );

      await expect(
        chatTurnRepository.checkpoint(
          turn._id,
          turn.messages,
          "wrong-execution-token",
          undefined,
          undefined,
          undefined,
          undefined,
          [
            {
              id: "tampered",
              document: "SKILL.md",
              version: "v-tampered",
              activation: "always",
            },
          ],
        ),
      ).rejects.toThrow();

      await chatTurnRepository.finish(
        turn._id,
        "Done",
        "completed",
        turn.executionToken,
      );
      await expect(
        chatTurnRepository.checkpoint(
          turn._id,
          turn.messages,
          turn.executionToken,
          undefined,
          undefined,
          undefined,
          undefined,
          [
            {
              id: "after-finish",
              document: "SKILL.md",
              version: "v-after",
              activation: "always",
            },
          ],
        ),
      ).rejects.toThrow();

      const stored = await ChatTurn.findById(turn._id).lean();
      expect(stored?.developerSkillsUsed).toEqual(validAudit);
      expect(mongoose.connection.readyState).toBe(1);
    });

    it("publishes streaming proposal turn.finished with committed seq > 3 while live bus is active", async () => {
      vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
      const { userId, conversationIds } = await createUserAndConversations(1);
      const conversationId = conversationIds[0];
      const user = (await User.findById(userId))!;
      const { turn } = await claimFor(
        userId,
        conversationId,
        `dev-stream-prop-${randomUUID()}`,
        {
          userInput: "Suggest study tasks",
          mode: "ask",
          intent: "task_proposal",
        },
      );

      completion.mockResolvedValueOnce(
        makeProposalStreamChunks("Starter proposal", [
          { title: "Study React", priority: "High" },
        ]),
      );

      chatRunService.start(turn.toObject(), {
        user,
        requestId: turn.requestId,
        scopes: ["tasks:write"],
      });

      await vi.waitFor(
        async () => {
          const doc = await ChatTurn.findById(turn._id).lean();
          expect(doc?.status).toBe("completed");
        },
        { timeout: 5000, interval: 20 },
      );

      const eventsAfter3 = await chatStreamRepository.readEvents(
        userId,
        conversationId,
        turn._id,
        3,
      );
      expect(eventsAfter3).toHaveLength(1);
      expect(eventsAfter3[0].event).toBe("turn.finished");
      expect(eventsAfter3[0].data.seq).toBeGreaterThan(3);
    });
  },
);

function makeProposalStreamChunks(
  companionText: string,
  items: Array<{ title: string; priority: string }>,
): AsyncIterable<ChatCompletionChunk> {
  async function* gen() {
    yield {
      id: "chunk-prop-1",
      object: "chat.completion.chunk",
      created: Date.now(),
      model: "test-model",
      choices: [
        {
          index: 0,
          delta: {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "prop-stream-call-1",
                type: "function",
                function: {
                  name: "propose_tasks",
                  arguments: JSON.stringify({ companionText, items }),
                },
              },
            ],
          },
          finish_reason: "tool_calls",
          logprobs: null,
        },
      ],
    } as ChatCompletionChunk;
  }
  return gen();
}
