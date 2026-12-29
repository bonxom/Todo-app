import { randomUUID } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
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

import ChatTurn from "../streaming/models/ChatTurn.js";
import Conversation from "../conversations/models/conversation.model.js";
import User from "../../users/user.model.js";
import { createAiApiRouter } from "../../../../test/helpers/aiApiRouter.js";
import { requestContext, errorHandler } from "../../../shared/errors/index.js";
import { chatTurnRepository } from "../streaming/repositories/chatTurnRepository.js";
import { chatStreamRepository } from "../streaming/repositories/chatStreamRepository.js";
import { chatRunService } from "../streaming/services/chatRunService.js";
import { recoverInterruptedRuns } from "../streaming/services/chatRunRecoveryService.js";
import { conversationService } from "../conversations/services/conversationService.js";
import { runConversationTurn } from "../conversations/services/conversationTurnService.js";
import { agentService } from "../agent/services/agentService.js";
import { chatStreamBus } from "../streaming/services/chatStreamBus.js";
import { conversationChatSchema } from "../validations/aiValidation.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../a2ui/index.js";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "../../a2ui/index.js";
import {
  claimFor,
  connectChatTestMongo,
  createUserAndConversations,
  disconnectChatTestMongo,
  hasChatTestMongo,
} from "../../../../test/helpers/chatMongo.js";

function streamText(text: string): AsyncIterable<ChatCompletionChunk> {
  async function* gen() {
    yield {
      id: "chunk-text",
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

function streamToolCall(
  id: string,
  name: string,
  args: unknown,
): AsyncIterable<ChatCompletionChunk> {
  async function* gen() {
    yield {
      id: `chunk-${id}`,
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
                id,
                type: "function",
                function: { name, arguments: JSON.stringify(args) },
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

describe.skipIf(!hasChatTestMongo())(
  "suggested replies persistence, publication, SSE races, and capabilities",
  () => {
    const jwtSecret = "test-suggested-replies-secret";

    beforeAll(async () => {
      await connectChatTestMongo("orbit_suggested_replies_int");
    });

    afterEach(async () => {
      await chatRunService.shutdown();
      chatRunService._resetForTest();
      completion.mockReset();
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    });

    afterAll(disconnectChatTestMongo);

    it("retains a suggested-reply answer through legacy send, snapshot and history with either block flag", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      const { userId, conversationIds } = await createUserAndConversations(2);
      const user = (await User.findById(userId))!;
      for (const [index, blockFlag] of ["false", "true"].entries()) {
        vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", blockFlag);
        const requestId = randomUUID();
        completion
          .mockResolvedValueOnce({
            choices: [
              {
                message: {
                  role: "assistant",
                  content:
                    "Redis stores data in memory; MongoDB stores documents.",
                  tool_calls: [
                    {
                      id: "content-suggest",
                      type: "function",
                      function: {
                        name: "suggest_replies",
                        arguments: JSON.stringify({
                          replies: [{ text: "Show me a caching example" }],
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          })
          .mockResolvedValueOnce({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "Choose a follow-up to explore further.",
                },
              },
            ],
          });
        const result = await conversationService.send(
          {
            conversationId: conversationIds[index],
            requestId,
            userInput: "Compare Redis and MongoDB",
          },
          { user, requestId, scopes: ["tasks:write"] },
        );
        const answer =
          "Redis stores data in memory; MongoDB stores documents.\n\nChoose a follow-up to explore further.";
        expect(result.data).toBe(answer);
        expect(result.suggestedReplies?.replies).toEqual([
          { text: "Show me a caching example" },
        ]);
        const turn = (await ChatTurn.findOne({ requestId }).lean())!;
        expect(turn.response).toBe(answer);
        const history = await conversationService.get(
          userId,
          conversationIds[index],
        );
        expect(history?.messages.at(-1)?.text).toBe(answer);
        const snapshot = await chatStreamRepository.getSnapshot(
          userId,
          conversationIds[index],
          turn._id,
        );
        expect(snapshot.result?.data ?? snapshot.result?.response).toBe(answer);
      }
    });

    it("records only committed publication decisions without text or duplicate/stale finishes", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      const log = vi.spyOn(console, "info").mockImplementation(() => {});
      const { userId, conversationIds } = await createUserAndConversations(5);
      const candidate = {
        version: 1 as const,
        replies: [{ text: "Private follow-up wording" }],
      };
      const entries = () =>
        log.mock.calls
          .map(([entry]) => entry)
          .filter(
            (entry) => entry?.event === "suggested_reply_publication_metrics",
          );

      const { turn: legacy } = await claimFor(
        userId,
        conversationIds[0],
        randomUUID(),
      );
      await ChatTurn.updateOne(
        { _id: legacy._id },
        { $set: { suggestedReplies: candidate } },
      );
      await chatTurnRepository.finish(
        legacy._id,
        "Answer",
        "completed",
        "stale-token",
      );
      expect(entries()).toEqual([]);
      const release = vi
        .spyOn(Conversation, "updateOne")
        .mockRejectedValueOnce(new Error("release failed"));
      await expect(
        chatTurnRepository.finish(
          legacy._id,
          "Answer",
          "completed",
          legacy.executionToken,
        ),
      ).rejects.toThrow("release failed");
      release.mockRestore();
      expect((await ChatTurn.findById(legacy._id).lean())?.status).toBe(
        "processing",
      );
      expect(entries()).toEqual([]);
      await chatTurnRepository.finish(
        legacy._id,
        "Answer",
        "completed",
        legacy.executionToken,
      );
      await chatTurnRepository.finish(
        legacy._id,
        "Answer",
        "completed",
        legacy.executionToken,
      );
      expect(entries()).toEqual([
        {
          event: "suggested_reply_publication_metrics",
          suggestion_published_count: 1,
          suggestion_suppressed_count: 0,
        },
      ]);

      const { turn: stream } = await claimFor(
        userId,
        conversationIds[1],
        randomUUID(),
      );
      await ChatTurn.updateOne(
        { _id: stream._id },
        { $set: { suggestedReplies: candidate } },
      );
      const outcome = (conversationId: string) => ({
        status: "completed" as const,
        result: {
          conversationId,
          status: "completed" as const,
          response: "Answer",
        },
      });
      await expect(
        chatStreamRepository.finish(
          stream._id,
          "stale-token",
          outcome(stream.conversationId),
        ),
      ).rejects.toThrow();
      expect(entries()).toHaveLength(1);
      await chatStreamRepository.finish(
        stream._id,
        stream.executionToken!,
        outcome(stream.conversationId),
      );
      await chatStreamRepository.finish(
        stream._id,
        stream.executionToken!,
        outcome(stream.conversationId),
      );
      expect(entries()).toHaveLength(2);
      expect(entries()[1]).toEqual(entries()[0]);

      const { turn: stopped } = await claimFor(
        userId,
        conversationIds[2],
        randomUUID(),
      );
      await ChatTurn.updateOne(
        { _id: stopped._id },
        { $set: { suggestedReplies: candidate, status: "stopping" } },
      );
      const stoppedSnapshot = await chatStreamRepository.finish(
        stopped._id,
        stopped.executionToken!,
        outcome(stopped.conversationId),
      );
      expect(stoppedSnapshot.status).toBe("cancelled");
      expect(entries()).toHaveLength(3);
      expect(entries()[2]).toEqual({
        event: "suggested_reply_publication_metrics",
        suggestion_published_count: 0,
        suggestion_suppressed_count: 1,
        suggestion_suppression_reason: "incomplete",
      });
      const { turn: deadline } = await claimFor(
        userId,
        conversationIds[3],
        randomUUID(),
      );
      await ChatTurn.updateOne(
        { _id: deadline._id },
        {
          $set: {
            suggestedReplies: candidate,
            deadlineAt: new Date(Date.now() - 1),
          },
        },
      );
      expect(
        (
          await chatStreamRepository.finish(
            deadline._id,
            deadline.executionToken!,
            outcome(deadline.conversationId),
          )
        ).status,
      ).toBe("timed_out");
      expect(entries()[3]).toEqual(entries()[2]);

      const { turn: failed } = await claimFor(
        userId,
        conversationIds[4],
        randomUUID(),
      );
      await ChatTurn.updateOne(
        { _id: failed._id },
        { $set: { suggestedReplies: candidate } },
      );
      await chatTurnRepository.finish(
        failed._id,
        "Failure",
        "failed",
        failed.executionToken,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        null,
      );
      expect(entries()).toHaveLength(5);
      expect(entries()[4]).toEqual(entries()[2]);
      expect(JSON.stringify(entries())).not.toContain(
        "Private follow-up wording",
      );
    });

    it("clears orphaned candidates and counts recovery suppression once after commit", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      const log = vi.spyOn(console, "info").mockImplementation(() => {});
      const { userId, conversationIds } = await createUserAndConversations(1);
      const { turn } = await claimFor(userId, conversationIds[0], randomUUID());
      await ChatTurn.updateOne(
        { _id: turn._id },
        {
          $set: {
            suggestedReplies: {
              version: 1,
              replies: [{ text: "Unfinished follow-up" }],
            },
          },
        },
      );
      expect(await recoverInterruptedRuns("recovery-metrics")).toBe(1);
      expect(
        (await ChatTurn.findById(turn._id).lean())?.suggestedReplies,
      ).toBeNull();
      expect(await recoverInterruptedRuns("recovery-metrics-again")).toBe(0);
      expect(
        log.mock.calls
          .map(([entry]) => entry)
          .filter(
            (entry) => entry?.event === "suggested_reply_publication_metrics",
          ),
      ).toEqual([
        {
          event: "suggested_reply_publication_metrics",
          suggestion_published_count: 0,
          suggestion_suppressed_count: 1,
          suggestion_suppression_reason: "incomplete",
        },
      ]);
    });

    it("keeps checkpointed candidate internal during processing and publishes exact text/order upon completion across legacy and streaming", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      vi.stubEnv("JWT_SECRET", jwtSecret);

      const { userId, conversationIds } = await createUserAndConversations(2);
      const user = (await User.findById(userId))!;
      const convLegacy = conversationIds[0];

      // 1) Legacy send: observe mid-turn checkpoint is saved internally but hidden from GET/snapshot
      const { turn: legacyTurn } = await claimFor(
        userId,
        convLegacy,
        `sr-legacy-${randomUUID()}`,
        { userInput: "Explain Redis" },
      );

      let midTurnSnapshot: Awaited<
        ReturnType<typeof chatStreamRepository.getSnapshot>
      > | null = null;
      let midTurnConv: Awaited<ReturnType<typeof conversationService.get>> =
        null;

      completion
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "sr-1",
                    type: "function",
                    function: {
                      name: "suggest_replies",
                      arguments: JSON.stringify({
                        replies: [
                          { text: "Compare Redis and MongoDB" },
                          { text: "Show a caching example" },
                        ],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        })
        .mockImplementationOnce(async () => {
          const rawTurn = await ChatTurn.findById(legacyTurn._id).lean();
          expect(rawTurn?.suggestedReplies).toEqual({
            version: 1,
            replies: [
              { text: "Compare Redis and MongoDB" },
              { text: "Show a caching example" },
            ],
          });
          midTurnSnapshot = await chatStreamRepository.getSnapshot(
            userId,
            convLegacy,
            legacyTurn._id,
          );
          midTurnConv = await conversationService.get(userId, convLegacy);
          return {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "Redis is an in-memory data store.",
                },
              },
            ],
          };
        });

      const legacyResult = await runConversationTurn(legacyTurn.toObject(), {
        user,
        requestId: legacyTurn.requestId,
        scopes: ["tasks:write"],
      });

      expect(midTurnSnapshot!.result).toBeUndefined();
      expect(JSON.stringify(midTurnConv)).not.toContain(
        "Compare Redis and MongoDB",
      );

      expect(legacyResult.suggestedReplies).toEqual({
        version: 1,
        replies: [
          { text: "Compare Redis and MongoDB" },
          { text: "Show a caching example" },
        ],
      });

      const afterLegacy = await conversationService.get(userId, convLegacy);
      expect(afterLegacy?.capabilities).toMatchObject({
        suggestedReplies: true,
      });
      const legacyUserMsgs = afterLegacy?.messages.filter(
        (m) => m.sender === "user",
      );
      const legacyBotMsgs = afterLegacy?.messages.filter(
        (m) => m.sender === "bot",
      );
      expect(legacyUserMsgs?.[0]).not.toHaveProperty("suggestedReplies");
      expect(
        (legacyBotMsgs?.[0] as { suggestedReplies?: unknown })
          ?.suggestedReplies,
      ).toEqual({
        version: 1,
        replies: [
          { text: "Compare Redis and MongoDB" },
          { text: "Show a caching example" },
        ],
      });
      // Developer skill audit remains internal on ChatTurn, absent from public DTOs
      expect(legacyBotMsgs?.[0]).not.toHaveProperty("developerSkillsUsed");
      expect(afterLegacy).not.toHaveProperty("developerSkillsUsed");

      // 2) Streaming turn: replacement + invalid-after-valid preserves replacement
      const convStream = conversationIds[1];
      const { turn: streamTurn } = await claimFor(
        userId,
        convStream,
        `sr-stream-${randomUUID()}`,
        { userInput: "Explain Redis streaming" },
      );

      completion
        .mockReturnValueOnce(
          streamToolCall("sr-a", "suggest_replies", {
            replies: [{ text: "Old option" }],
          }),
        )
        .mockReturnValueOnce(
          streamToolCall("sr-b", "suggest_replies", {
            replies: [
              { text: "First replacement" },
              { text: "Second replacement" },
            ],
          }),
        )
        .mockReturnValueOnce(
          streamToolCall("sr-bad", "suggest_replies", {
            replies: [{ text: "Bad\nnewline" }],
          }),
        )
        .mockReturnValueOnce(streamText("Streaming final Redis answer."));

      chatRunService.start(streamTurn.toObject(), {
        user,
        requestId: streamTurn.requestId,
        scopes: ["tasks:write"],
      });

      await vi.waitFor(
        () => expect(chatRunService.hasActiveRun(streamTurn._id)).toBe(false),
        { timeout: 5000 },
      );

      const snapshot = await chatStreamRepository.getSnapshot(
        userId,
        convStream,
        streamTurn._id,
      );
      expect(snapshot.status).toBe("completed");
      expect(snapshot.result?.suggestedReplies).toEqual({
        version: 1,
        replies: [
          { text: "First replacement" },
          { text: "Second replacement" },
        ],
      });
      const events = await chatStreamRepository.readEvents(
        userId,
        convStream,
        streamTurn._id,
        0,
      );
      const finished = events.find((e) => e.event === "turn.finished");
      expect(finished?.data.payload).toMatchObject({
        status: "completed",
        result: {
          suggestedReplies: {
            version: 1,
            replies: [
              { text: "First replacement" },
              { text: "Second replacement" },
            ],
          },
        },
      });
    });

    it("publishes on completed readonly UI and multi-block replies, and suppresses on proposal, editable form, and clarification", async () => {
      const log = vi.spyOn(console, "info").mockImplementation(() => {});
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
      vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
      vi.stubEnv("A2UI_FORMS_ENABLED", "true");
      vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
      vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "true");

      const { userId, conversationIds } = await createUserAndConversations(4);
      const user = (await User.findById(userId))!;

      // 1) Multi-block text + readonly UI publishes suggestions
      const { turn: blockTurn } = await claimFor(
        userId,
        conversationIds[0],
        `sr-block-${randomUUID()}`,
        { userInput: "Show metrics" },
      );
      completion
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "load-ui",
                    type: "function",
                    function: {
                      name: "load_skill",
                      arguments: JSON.stringify({ skillId: "ui-composition" }),
                    },
                  },
                  {
                    id: "sr-block",
                    type: "function",
                    function: {
                      name: "suggest_replies",
                      arguments: JSON.stringify({
                        replies: [{ text: "Compare with last week" }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        })
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "emit-txt",
                    type: "function",
                    function: {
                      name: "emit_reply_block",
                      arguments: JSON.stringify({
                        kind: "text",
                        text: "Here are your metrics.",
                      }),
                    },
                  },
                  {
                    id: "emit-ui",
                    type: "function",
                    function: {
                      name: "emit_reply_block",
                      arguments: JSON.stringify({
                        kind: "readonly",
                        spec: {
                          fallbackText: "Metrics: 5 completed",
                          components: [
                            {
                              id: "root",
                              component: "Text",
                              value: { literal: "Metrics: 5 completed" },
                              emphasis: "heading",
                            },
                          ],
                          displayData: {},
                        },
                      }),
                    },
                  },
                ],
              },
            },
          ],
        })
        .mockResolvedValueOnce({
          choices: [{ message: { role: "assistant", content: "All set." } }],
        });

      const blockRes = await runConversationTurn(blockTurn.toObject(), {
        user,
        requestId: blockTurn.requestId,
        scopes: ["tasks:write"],
      });
      expect(blockRes.reply?.blocks.length).toBeGreaterThanOrEqual(2);
      expect(blockRes.suggestedReplies).toEqual({
        version: 1,
        replies: [{ text: "Compare with last week" }],
      });

      // 2) Pending grill_user suppresses and clears candidate
      const { turn: clarifyTurn } = await claimFor(
        userId,
        conversationIds[1],
        `sr-clarify-${randomUUID()}`,
        { userInput: "Move report deadline" },
      );
      completion.mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "sr-c",
                  type: "function",
                  function: {
                    name: "suggest_replies",
                    arguments: JSON.stringify({
                      replies: [{ text: "Show all reports" }],
                    }),
                  },
                },
                {
                  id: "gr-1",
                  type: "function",
                  function: {
                    name: "grill_user",
                    arguments: JSON.stringify({
                      question: "Which report?",
                      options: [
                        { id: "r1", label: "Q1 report" },
                        { id: "r2", label: "Q2 report" },
                      ],
                      allowCustomAnswer: true,
                    }),
                  },
                },
              ],
            },
          },
        ],
      });
      const clarifyRes = await runConversationTurn(clarifyTurn.toObject(), {
        user,
        requestId: clarifyTurn.requestId,
        scopes: ["tasks:write"],
      });
      expect(clarifyRes.suggestedReplies).toBeUndefined();
      expect(log.mock.calls.map(([entry]) => entry)).toContainEqual(
        expect.objectContaining({
          event: "agent_turn_metrics",
          suggestion_suppressed_count: 1,
          suggestion_suppression_reasons: { clarification: 1 },
        }),
      );
      expect(
        (await ChatTurn.findById(clarifyTurn._id).lean())?.suggestedReplies,
      ).toBeNull();

      // 3) Proposal turn clears candidate via finishWithProposal
      const { turn: propTurn } = await claimFor(
        userId,
        conversationIds[2],
        `sr-prop-${randomUUID()}`,
        { userInput: "Suggest tasks" },
      );
      completion
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "sr-p",
                    type: "function",
                    function: {
                      name: "suggest_replies",
                      arguments: JSON.stringify({
                        replies: [{ text: "Should be cleared" }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        })
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "prop-call",
                    type: "function",
                    function: {
                      name: "propose_tasks",
                      arguments: JSON.stringify({
                        companionText: "Review these tasks",
                        items: [{ title: "Review caching" }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        });
      const propRes = await runConversationTurn(propTurn.toObject(), {
        user,
        requestId: propTurn.requestId,
        scopes: ["tasks:write"],
      });
      expect(propRes.proposal).toBeDefined();
      expect(propRes.suggestedReplies).toBeUndefined();
      expect(
        (await ChatTurn.findById(propTurn._id).lean())?.suggestedReplies,
      ).toBeNull();

      // 4) Editable interactive v2 form suppresses
      const { turn: formTurn } = await claimFor(
        userId,
        conversationIds[3],
        `sr-form-${randomUUID()}`,
        { userInput: "Filter tasks" },
      );
      await chatTurnRepository.checkpoint(
        formTurn._id,
        formTurn.messages,
        formTurn.executionToken,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { version: 1, replies: [{ text: "Should suppress" }] },
      );
      await chatTurnRepository.finish(
        formTurn._id,
        "Filter tasks form",
        "completed",
        formTurn.executionToken,
        undefined,
        [],
        {
          catalogId: UI_INTERACTIVE_V2_CATALOG_ID,
          surfaceId: randomUUID(),
          spec: {
            fallbackText: "Filter tasks form",
            components: [],
            displayData: {},
            forms: {},
            actions: {},
          },
          actionBindings: [],
        },
      );
      const formHistory = await conversationService.get(
        userId,
        conversationIds[3],
      );
      expect(
        (formHistory?.messages.at(-1) as { suggestedReplies?: unknown })
          ?.suggestedReplies,
      ).toBeUndefined();
      expect(
        (await ChatTurn.findById(formTurn._id).lean())?.suggestedReplies,
      ).toBeNull();
    });

    it("suppresses suggestions on failure, recovery interruption, and stop/deadline races including live SSE", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      const { userId, conversationIds } = await createUserAndConversations(4);

      // 1) Stop wins race against completion: live SSE + DB + snapshot all report cancelled with NO suggestedReplies
      const { turn: stopTurn } = await claimFor(
        userId,
        conversationIds[0],
        `sr-stop-race-${randomUUID()}`,
        { userInput: "Explain Redis" },
      );
      await chatTurnRepository.checkpoint(
        stopTurn._id,
        stopTurn.messages,
        stopTurn.executionToken,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { version: 1, replies: [{ text: "Compare Redis and MongoDB" }] },
      );
      chatStreamBus.initLiveTurn(stopTurn.toObject());
      const liveEvents: Array<{
        event: string;
        payload: Record<string, unknown>;
      }> = [];
      const origPublish = chatStreamBus.publishCommitted.bind(chatStreamBus);
      const pubSpy = vi
        .spyOn(chatStreamBus, "publishCommitted")
        .mockImplementation((turnId, events) => {
          const list = Array.isArray(events) ? events : [events];
          if (turnId === stopTurn._id) {
            for (const ev of list) {
              liveEvents.push({
                event: ev.event,
                payload: ev.data.payload as Record<string, unknown>,
              });
            }
          }
          return origPublish(turnId, events);
        });

      await chatStreamRepository.requestStop(
        userId,
        conversationIds[0],
        stopTurn._id,
        "user",
      );
      const stopFinishSnapshot = await chatStreamRepository.finish(
        stopTurn._id,
        stopTurn.executionToken,
        {
          status: "completed",
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Compare Redis and MongoDB" }],
          },
          result: {
            turnId: stopTurn._id,
            conversationId: conversationIds[0],
            status: "completed",
            response: "Late completion text",
            suggestedReplies: {
              version: 1,
              replies: [{ text: "Compare Redis and MongoDB" }],
            },
          },
        },
      );

      expect(stopFinishSnapshot.status).toBe("cancelled");
      expect(stopFinishSnapshot.result?.suggestedReplies).toBeUndefined();
      const finishedLive = liveEvents.filter(
        (e) => e.event === "turn.finished",
      );
      expect(finishedLive).toHaveLength(1);
      expect(finishedLive[0].payload).toMatchObject({
        status: "cancelled",
        terminalReason: "user_cancelled",
      });
      expect(
        (finishedLive[0].payload.result as Record<string, unknown>)
          ?.suggestedReplies,
      ).toBeUndefined();

      // Calling finish again idempotently emits no duplicate turn.finished event
      const prevCount = liveEvents.length;
      const rerunSnap = await chatStreamRepository.finish(
        stopTurn._id,
        stopTurn.executionToken,
        {
          status: "completed",
          result: {
            turnId: stopTurn._id,
            conversationId: conversationIds[0],
            status: "completed",
            response: "Late completion text",
          },
        },
      );
      pubSpy.mockRestore();
      expect(rerunSnap.status).toBe("cancelled");
      expect(liveEvents).toHaveLength(prevCount);

      // 2) Deadline wins race against completion
      const { turn: deadlineTurn } = await claimFor(
        userId,
        conversationIds[1],
        `sr-deadline-race-${randomUUID()}`,
        { userInput: "Explain Redis" },
      );
      await ChatTurn.updateOne(
        { _id: deadlineTurn._id },
        { $set: { deadlineAt: new Date(Date.now() - 1000) } },
      );
      chatStreamBus.initLiveTurn(deadlineTurn.toObject());
      const deadlineLive: Array<{
        event: string;
        payload: Record<string, unknown>;
      }> = [];
      const origDeadlinePublish =
        chatStreamBus.publishCommitted.bind(chatStreamBus);
      const deadlinePubSpy = vi
        .spyOn(chatStreamBus, "publishCommitted")
        .mockImplementation((turnId, events) => {
          const list = Array.isArray(events) ? events : [events];
          if (turnId === deadlineTurn._id) {
            for (const ev of list) {
              deadlineLive.push({
                event: ev.event,
                payload: ev.data.payload as Record<string, unknown>,
              });
            }
          }
          return origDeadlinePublish(turnId, events);
        });
      const deadlineSnap = await chatStreamRepository.finish(
        deadlineTurn._id,
        deadlineTurn.executionToken,
        {
          status: "completed",
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Compare Redis and MongoDB" }],
          },
          result: {
            turnId: deadlineTurn._id,
            conversationId: conversationIds[1],
            status: "completed",
            response: "Late completion",
            suggestedReplies: {
              version: 1,
              replies: [{ text: "Compare Redis and MongoDB" }],
            },
          },
        },
      );
      deadlinePubSpy.mockRestore();
      expect(deadlineSnap.status).toBe("timed_out");
      expect(deadlineSnap.result?.suggestedReplies).toBeUndefined();
      expect(
        deadlineLive.find((e) => e.event === "turn.finished")?.payload,
      ).toMatchObject({
        status: "timed_out",
        terminalReason: "deadline_exceeded",
      });
      expect(
        (
          deadlineLive.find((e) => e.event === "turn.finished")?.payload
            .result as Record<string, unknown>
        )?.suggestedReplies,
      ).toBeUndefined();

      // 3) Provider failure clears checkpointed candidate
      const { turn: failTurn } = await claimFor(
        userId,
        conversationIds[2],
        `sr-fail-${randomUUID()}`,
        { userInput: "Fail after suggest" },
      );
      const user = (await User.findById(userId))!;
      completion
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "sr-f",
                    type: "function",
                    function: {
                      name: "suggest_replies",
                      arguments: JSON.stringify({
                        replies: [{ text: "Should not survive failure" }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        })
        .mockRejectedValueOnce(new Error("provider offline"));
      const failRes = await runConversationTurn(failTurn.toObject(), {
        user,
        requestId: failTurn.requestId,
        scopes: ["tasks:write"],
      });
      expect(failRes.status).toBe("failed");
      expect(failRes.suggestedReplies).toBeUndefined();
      expect(
        (await ChatTurn.findById(failTurn._id).lean())?.suggestedReplies,
      ).toBeNull();

      // 4) Recovery interruption omits earlier checkpointed candidate
      const { turn: recTurn } = await claimFor(
        userId,
        conversationIds[3],
        `sr-recover-${randomUUID()}`,
        { userInput: "Interrupted turn" },
      );
      await chatTurnRepository.checkpoint(
        recTurn._id,
        recTurn.messages,
        recTurn.executionToken,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        { version: 1, replies: [{ text: "Should not survive interruption" }] },
      );
      await recoverInterruptedRuns("test-instance-id");
      const recSnap = await chatStreamRepository.getSnapshot(
        userId,
        conversationIds[3],
        recTurn._id,
      );
      expect(recSnap.status).toBe("interrupted");
      expect(recSnap.result?.suggestedReplies).toBeUndefined();
    });

    it("handles legacy/corrupt metadata, flag toggle hiding, foreign isolation, and unchanged request schemas", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      vi.stubEnv("JWT_SECRET", jwtSecret);

      const user1 = await createUserAndConversations(2, 100);
      const user2 = await createUserAndConversations(1, 200);

      // Corrupt metadata on completed turn does not crash answer
      const { turn: corruptTurn } = await claimFor(
        user1.userId,
        user1.conversationIds[0],
        `sr-corrupt-${randomUUID()}`,
        { userInput: "Legacy or corrupt" },
      );
      await chatTurnRepository.finish(
        corruptTurn._id,
        "Normal answer survives corrupt suggestions.",
        "completed",
        corruptTurn.executionToken,
      );
      await ChatTurn.updateOne(
        { _id: corruptTurn._id },
        {
          $set: {
            suggestedReplies: { version: 1, replies: [{ text: "Bad\nline" }] },
          },
        },
      );
      const convCorrupt = await conversationService.get(
        user1.userId,
        user1.conversationIds[0],
      );
      expect(convCorrupt?.messages.at(-1)?.text).toBe(
        "Normal answer survives corrupt suggestions.",
      );
      expect(
        (convCorrupt?.messages.at(-1) as { suggestedReplies?: unknown })
          ?.suggestedReplies,
      ).toBeUndefined();

      // Valid completed turn hides suggestions when flag is turned off later
      const { turn: validTurn } = await claimFor(
        user1.userId,
        user1.conversationIds[1],
        `sr-toggle-${randomUUID()}`,
        { userInput: "Explain Redis" },
      );
      await chatStreamRepository.finish(
        validTurn._id,
        validTurn.executionToken,
        {
          status: "completed",
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Compare Redis and MongoDB" }],
          },
          result: {
            turnId: validTurn._id,
            conversationId: user1.conversationIds[1],
            status: "completed",
            response: "Redis answer.",
          },
        },
      );
      expect(
        (
          await chatStreamRepository.getSnapshot(
            user1.userId,
            user1.conversationIds[1],
            validTurn._id,
          )
        ).result?.suggestedReplies,
      ).toEqual({
        version: 1,
        replies: [{ text: "Compare Redis and MongoDB" }],
      });

      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "false");
      const snapDisabled = await chatStreamRepository.getSnapshot(
        user1.userId,
        user1.conversationIds[1],
        validTurn._id,
      );
      expect(snapDisabled.result?.response).toBe("Redis answer.");
      expect(snapDisabled.result?.suggestedReplies).toEqual({
        version: 1,
        replies: [{ text: "Compare Redis and MongoDB" }],
      });
      const convDisabled = await conversationService.get(
        user1.userId,
        user1.conversationIds[1],
      );
      expect(convDisabled?.capabilities?.suggestedReplies).toBe(false);
      expect(convDisabled?.capabilities?.suggestedRepliesMaxCount).toBe(4);
      expect(
        (convDisabled?.messages.at(-1) as { suggestedReplies?: unknown })
          ?.suggestedReplies,
      ).toEqual({
        version: 1,
        replies: [{ text: "Compare Redis and MongoDB" }],
      });

      // Foreign user access remains denied
      await expect(
        chatStreamRepository.getSnapshot(
          user2.userId,
          user1.conversationIds[1],
          validTurn._id,
        ),
      ).rejects.toThrow();

      // HTTP capability endpoint & ordinary request schema validation
      const app = express();
      app.use(requestContext, express.json());
      app.use("/api/ai", createAiApiRouter());
      app.use(errorHandler);
      const token1 = jwt.sign(
        { id: user1.userId, sessionVersion: 0 },
        jwtSecret,
        { expiresIn: "1h" },
      );
      const capsOff = await request(app)
        .get("/api/ai/conversations/capabilities")
        .set("Authorization", `Bearer ${token1}`);
      expect(capsOff.status).toBe(200);
      expect(capsOff.body.suggestedReplies).toBe(false);
      expect(capsOff.body.suggestedRepliesMaxCount).toBe(4);

      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      const capsOn = await request(app)
        .get("/api/ai/conversations/capabilities")
        .set("Authorization", `Bearer ${token1}`);
      expect(capsOn.status).toBe(200);
      expect(capsOn.body.suggestedReplies).toBe(true);
      expect(capsOn.body.suggestedRepliesMaxCount).toBe(4);

      // Ordinary chat request schema accepts exact suggestion wording and rejects extra suggestion metadata
      const validReq = conversationChatSchema.safeParse({
        conversationId: user1.conversationIds[1],
        requestId: randomUUID(),
        userInput: "Compare Redis and MongoDB",
        mode: "auto",
      });
      expect(validReq.success).toBe(true);
      expect(
        conversationChatSchema.safeParse({
          conversationId: user1.conversationIds[1],
          requestId: randomUUID(),
          userInput: "Compare Redis and MongoDB",
          mode: "auto",
          suggestedReplySelection: { text: "Compare Redis and MongoDB" },
        }).success,
      ).toBe(true); // zod object strips unknown keys, never carries suggestedReplySelection
      expect(validReq.data).not.toHaveProperty("suggestedReplySelection");

      // Typed text identical to former suggestion stays valid even when suggestions are disabled
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "false");
      vi.spyOn(agentService, "chatWithMcp").mockResolvedValueOnce(
        "Comparison between Redis and MongoDB.",
      );
      const typedRes = await request(app)
        .post("/api/ai/chat-mcp")
        .set("Authorization", `Bearer ${token1}`)
        .send({
          conversationId: user1.conversationIds[1],
          requestId: randomUUID(),
          userInput: "Compare Redis and MongoDB",
          mode: "auto",
        });
      expect(typedRes.status).toBe(200);
      expect(typedRes.body.data).toBe("Comparison between Redis and MongoDB.");
    });

    it("omits suggest_replies from later rounds after invalid arguments, separates streamed multi-round text, and allows empty follow-up round after content+suggest_replies", async () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "false");
      const { userId, conversationIds } = await createUserAndConversations(2);
      const user = (await User.findById(userId))!;

      // Case 1: invalid suggest_replies stops exposing suggest_replies on next round and preserves prior valid candidate
      completion
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "sr-ok",
                    type: "function",
                    function: {
                      name: "suggest_replies",
                      arguments: JSON.stringify({
                        replies: [{ text: "Show caching example" }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        })
        .mockResolvedValueOnce({
          choices: [
            {
              message: {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: "sr-bad-once",
                    type: "function",
                    function: {
                      name: "suggest_replies",
                      arguments: JSON.stringify({
                        replies: [{ text: "Bad\nline" }],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        })
        .mockImplementationOnce(async (payload) => {
          const toolNames = (payload.tools ?? []).map(
            (t: { function: { name: string } }) => t.function.name,
          );
          expect(toolNames).not.toContain("suggest_replies");
          return {
            choices: [
              {
                message: {
                  role: "assistant",
                  content: "Final Redis answer.",
                },
              },
            ],
          };
        });

      const invalidRes = await conversationService.send(
        {
          conversationId: conversationIds[0],
          requestId: randomUUID(),
          userInput: "Explain Redis",
        },
        { user, requestId: randomUUID(), scopes: ["tasks:write"] },
      );
      expect(invalidRes.data).toBe("Final Redis answer.");
      expect(invalidRes.suggestedReplies?.replies).toEqual([
        { text: "Show caching example" },
      ]);

      // Case 2: streamed round 0 text + suggest_replies followed by empty round 1 completes cleanly without throwing
      const { turn } = await claimFor(
        userId,
        conversationIds[1],
        randomUUID(),
        { userInput: "Compare Redis and MongoDB" },
      );
      completion
        .mockImplementationOnce(async () => {
          async function* gen() {
            yield {
              id: "chunk-1",
              object: "chat.completion.chunk",
              created: Date.now(),
              model: "test-model",
              choices: [
                {
                  index: 0,
                  delta: {
                    role: "assistant",
                    content: "Redis is in-memory.",
                    tool_calls: [
                      {
                        index: 0,
                        id: "sr-r0",
                        type: "function",
                        function: {
                          name: "suggest_replies",
                          arguments: JSON.stringify({
                            replies: [{ text: "Compare Redis and MongoDB" }],
                          }),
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
        })
        .mockReturnValueOnce(streamText(""));

      chatRunService.start(turn.toObject(), {
        user,
        requestId: turn.requestId,
        scopes: ["tasks:write"],
      });
      await vi.waitFor(
        () => expect(chatRunService.hasActiveRun(turn._id)).toBe(false),
        { timeout: 5000 },
      );
      const snap = await chatStreamRepository.getSnapshot(
        userId,
        conversationIds[1],
        turn._id,
      );
      expect(snap.status).toBe("completed");
      expect(snap.result?.response).toBe("Redis is in-memory.");
      expect(snap.result?.suggestedReplies?.replies).toEqual([
        { text: "Compare Redis and MongoDB" },
      ]);
    });
  },
);
