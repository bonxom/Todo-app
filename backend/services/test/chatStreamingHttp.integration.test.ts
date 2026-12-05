import http from "node:http";
import { randomUUID } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import TaskProposal from "../../models/A2UI/TaskProposal.js";
import {
  connectChatTestMongo,
  disconnectChatTestMongo,
  createUserAndConversations,
  hasChatTestMongo,
} from "../../test/helpers/chatMongo.js";
import aiRoutes from "../../routes/aiRoutes.js";
import { requestContext, errorHandler } from "../../error/index.js";
import { chatRunService } from "../chatRunService.js";

function listen(server: http.Server): Promise<string> {
  return new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      const address = server.address() as import("node:net").AddressInfo;
      resolve(`http://127.0.0.1:${address.port}`);
    }),
  );
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe.skipIf(!hasChatTestMongo())(
  "HTTP streaming with real SDK, runner and MongoDB",
  () => {
    let backend: http.Server;
    let provider: http.Server;
    let backendUrl: string;
    let release = deferred();
    let useTool = false;
    let customProviderHandler:
      | ((
          request: {
            messages: Array<{
              role: string;
              tool_call_id?: string;
              content?: string;
            }>;
          },
          res: http.ServerResponse,
        ) => Promise<boolean>)
      | null = null;
    let lastProviderRequest: any = null;

    beforeAll(async () => {
      await connectChatTestMongo("orbit_chat_http");
      provider = http.createServer(async (req, res) => {
        let body = "";
        for await (const chunk of req) body += chunk;
        const request = JSON.parse(body);
        lastProviderRequest = request;
        if (
          customProviderHandler &&
          (await customProviderHandler(request, res))
        ) {
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const send = (delta: object, finish_reason: string | null = null) =>
          res.write(
            `data: ${JSON.stringify({ id: "http-fixture", object: "chat.completion.chunk", created: 1, model: "fixture", choices: [{ index: 0, delta, finish_reason, logprobs: null }] })}\n\n`,
          );
        const answered = request.messages.some(
          (message: { role: string; tool_call_id?: string }) =>
            message.role === "tool" &&
            message.tool_call_id === "categories-call",
        );
        if (useTool && !answered) {
          send(
            {
              tool_calls: [
                {
                  index: 0,
                  id: "categories-call",
                  type: "function",
                  function: { name: "orbit_list_categories", arguments: "{}" },
                },
              ],
            },
            "tool_calls",
          );
        } else {
          send({ content: "Nội dung đầu tiên " });
          res.on("close", () => release.resolve());
          await release.promise;
          if (res.destroyed) return;
          send({ content: "và phần kết thúc." }, "stop");
        }
        res.end("data: [DONE]\n\n");
      });
      const providerUrl = await listen(provider);
      vi.stubEnv("AI_API_KEY", "fixture-only-key");
      vi.stubEnv("AI_BASE_URL", `${providerUrl}/v1`);
      vi.stubEnv("AI_MODEL_NAME", "fixture");
      vi.stubEnv("JWT_SECRET", "fixture-only-jwt-secret");
      vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "false");
      const app = express();
      app.use(requestContext, express.json());
      app.use("/api/ai", aiRoutes);
      app.use(errorHandler);
      backend = http.createServer(app);
      backendUrl = await listen(backend);
    });
    afterAll(async () => {
      release.resolve();
      await chatRunService.shutdown();
      chatRunService._resetForTest();
      backend?.closeAllConnections();
      provider?.closeAllConnections();
      await Promise.all(
        [backend, provider]
          .filter(Boolean)
          .map(
            (server) =>
              new Promise<void>((resolve) => server.close(() => resolve())),
          ),
      );
      await disconnectChatTestMongo();
      vi.unstubAllEnvs();
    });

    it.each(["ask", "auto"])(
      "streams %s text and tool events before completion, then resumes after disconnect",
      async (mode) => {
        release = deferred();
        useTool = true;
        const { userId, conversationIds } = await createUserAndConversations(1);
        const headers = {
          Authorization: `Bearer ${jwt.sign({ id: userId }, "fixture-only-jwt-secret", { expiresIn: "1h" })}`,
          "Content-Type": "application/json",
        };
        const base = `${backendUrl}/api/ai/conversations/${conversationIds[0]}/turns`;
        const start = await fetch(base, {
          method: "POST",
          headers,
          body: JSON.stringify({
            requestId: randomUUID(),
            userInput: "List categories",
            mode,
          }),
        });
        expect(start.status).toBe(202);
        const { data: initial } = await start.json();
        const abort = new AbortController();
        const response = await fetch(
          `${base}/${initial.turnId}/events?after=0`,
          { headers, signal: abort.signal },
        );
        expect(response.headers.get("content-type")).toContain(
          "text/event-stream",
        );
        const reader = response.body!.getReader();
        let frames = "";
        const deadline = AbortSignal.timeout(5000);
        while (!frames.includes("assistant.delta")) {
          deadline.throwIfAborted();
          const next = await reader.read();
          expect(next.done).toBe(false);
          frames += new TextDecoder().decode(next.value);
        }
        expect(frames).toContain("tool.started");
        expect(frames).toContain("tool.finished");
        expect(frames).toContain("Nội dung đầu tiên");
        expect(frames).not.toContain("turn.finished");
        const live = await fetch(`${base}/${initial.turnId}`, { headers }).then(
          (r) => r.json(),
        );
        expect(live.data.status).toBe("processing");
        expect(live.data.partialResponse).toBe("Nội dung đầu tiên ");
        abort.abort();
        await reader.cancel().catch(() => {});
        release.resolve();
        await vi.waitFor(
          async () => {
            const done = await fetch(`${base}/${initial.turnId}`, {
              headers,
            }).then((r) => r.json());
            expect(done.data.status).toBe("completed");
            expect(done.data.result.response).toBe(
              "Nội dung đầu tiên và phần kết thúc.",
            );
          },
          { timeout: 5000 },
        );
        const replay = await fetch(
          `${base}/${initial.turnId}/events?after=${live.data.lastEventSeq}`,
          { headers },
        ).then((r) => r.text());
        expect(replay.match(/event: turn.finished/g)).toHaveLength(1);
        expect(replay).toContain("và phần kết thúc.");
      },
      10000,
    );

    it("cancels a real in-flight provider stream and retains the partial response", async () => {
      release = deferred();
      useTool = false;
      const { userId, conversationIds } = await createUserAndConversations(1);
      const headers = {
        Authorization: `Bearer ${jwt.sign({ id: userId }, "fixture-only-jwt-secret", { expiresIn: "1h" })}`,
        "Content-Type": "application/json",
      };
      const base = `${backendUrl}/api/ai/conversations/${conversationIds[0]}/turns`;
      const initial = await fetch(base, {
        method: "POST",
        headers,
        body: JSON.stringify({
          requestId: randomUUID(),
          userInput: "Long reply",
        }),
      }).then((r) => r.json());
      await vi.waitFor(async () => {
        const live = await fetch(`${base}/${initial.data.turnId}`, {
          headers,
        }).then((r) => r.json());
        expect(live.data.partialResponse).toBe("Nội dung đầu tiên ");
      });
      const cancel = await fetch(`${base}/${initial.data.turnId}/cancel`, {
        method: "POST",
        headers,
        body: "{}",
      });
      expect(cancel.status).toBe(202);
      await vi.waitFor(async () => {
        const done = await fetch(`${base}/${initial.data.turnId}`, {
          headers,
        }).then((r) => r.json());
        expect(done.data.status).toBe("cancelled");
        expect(done.data.result.response).toBe("Nội dung đầu tiên ");
      });
    });

    it("includes confirmed proposal context in streaming turn provider request", async () => {
      release = deferred();
      useTool = false;
      const { userId, conversationIds } = await createUserAndConversations(1);
      const headers = {
        Authorization: `Bearer ${jwt.sign({ id: userId }, "fixture-only-jwt-secret", { expiresIn: "1h" })}`,
        "Content-Type": "application/json",
      };
      await TaskProposal.create({
        userId: new mongoose.Types.ObjectId(userId),
        conversationId: conversationIds[0],
        turnId: randomUUID(),
        proposalId: "stream-prop-1",
        status: "created",
        createdTasks: [{ taskId: "stream-task-1", title: "Stream task" }],
      });
      const base = `${backendUrl}/api/ai/conversations/${conversationIds[0]}/turns`;
      const initial = await fetch(base, {
        method: "POST",
        headers,
        body: JSON.stringify({
          requestId: randomUUID(),
          userInput: "Check proposals",
        }),
      }).then((r) => r.json());
      release.resolve();
      await vi.waitFor(async () => {
        const live = await fetch(`${base}/${initial.data.turnId}`, {
          headers,
        }).then((r) => r.json());
        expect(live.data.status).toBe("completed");
      });
      const systemMessage = lastProviderRequest?.messages?.find(
        (m: { role: string }) => m.role === "system",
      )?.content;
      expect(systemMessage).toContain(
        "Confirmed task proposals (server data):",
      );
      expect(systemMessage).toContain("stream-task-1");
      expect(systemMessage).toContain("Stream task");
    });

    it("delivers readonly reply.block.committed before final barrier release and preserves identical IDs at completion", async () => {
      vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
      vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
      vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "true");
      vi.stubEnv("A2UI_PROGRESSIVE_ENABLED", "true");

      release = deferred();
      useTool = false;
      customProviderHandler = async (request, res) => {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const send = (delta: object, finish_reason: string | null = null) =>
          res.write(
            `data: ${JSON.stringify({ id: "prog-http", object: "chat.completion.chunk", created: 1, model: "fixture", choices: [{ index: 0, delta, finish_reason, logprobs: null }] })}\n\n`,
          );
        const loadedSkill = request.messages.some(
          (m) => m.role === "tool" && m.tool_call_id === "load-skill-prog",
        );
        const emittedBlock = request.messages.some(
          (m) => m.role === "tool" && m.tool_call_id === "emit-readonly-prog",
        );

        if (!loadedSkill) {
          send(
            {
              tool_calls: [
                {
                  index: 0,
                  id: "load-skill-prog",
                  type: "function",
                  function: {
                    name: "load_skill",
                    arguments: JSON.stringify({ skillId: "ui-composition" }),
                  },
                },
              ],
            },
            "tool_calls",
          );
        } else if (!emittedBlock) {
          send(
            {
              tool_calls: [
                {
                  index: 0,
                  id: "emit-readonly-prog",
                  type: "function",
                  function: {
                    name: "emit_reply_block",
                    arguments: JSON.stringify({
                      kind: "readonly",
                      spec: {
                        fallbackText: "Early study metrics",
                        components: [
                          {
                            id: "root",
                            component: "Text",
                            value: { literal: "Early live block" },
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
            "tool_calls",
          );
        } else {
          res.on("close", () => release.resolve());
          await release.promise;
          if (res.destroyed) return true;
          send({ content: "Closing after barrier." }, "stop");
        }
        res.end("data: [DONE]\n\n");
        return true;
      };

      try {
        const { userId, conversationIds } = await createUserAndConversations(1);
        const token = jwt.sign({ id: userId }, "fixture-only-jwt-secret", {
          expiresIn: "1h",
        });
        const headers = {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        };
        const convId = conversationIds[0];
        const base = `${backendUrl}/api/ai/conversations/${convId}/turns`;
        const initial = await fetch(base, {
          method: "POST",
          headers,
          body: JSON.stringify({
            requestId: randomUUID(),
            userInput: "Show progressive reply",
          }),
        }).then((r) => r.json());
        const turnId = initial.data.turnId;

        const streamRes = await fetch(`${base}/${turnId}/events?after=0`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        expect(streamRes.ok).toBe(true);
        const reader = streamRes.body!.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let earlyCommit: {
          blockId: string;
          block?: { id: string; surface?: { a2ui?: { surfaceId: string } } };
        } | null = null;
        let terminalStatus = "";

        const readUntilCommit = async () => {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";
            for (const frame of frames) {
              const eventLine = frame
                .split("\n")
                .find((l) => l.startsWith("event: "));
              const dataLine = frame
                .split("\n")
                .find((l) => l.startsWith("data: "));
              if (!eventLine || !dataLine) continue;
              const eventName = eventLine.slice(7).trim();
              const parsedData = JSON.parse(dataLine.slice(6));
              if (eventName === "reply.block.committed") {
                earlyCommit = parsedData.payload;
                return;
              }
              if (eventName === "turn.finished") {
                terminalStatus = parsedData.payload.status;
                return;
              }
            }
          }
        };

        await Promise.race([
          readUntilCommit(),
          new Promise((_, rej) =>
            setTimeout(
              () => rej(new Error("Timed out waiting for early commit")),
              3500,
            ),
          ),
        ]);

        // Must have arrived BEFORE release (while turn is still processing)
        expect(earlyCommit).not.toBeNull();
        expect(terminalStatus).toBe("");
        const midSnap = await fetch(`${base}/${turnId}`, { headers }).then(
          (r) => r.json(),
        );
        expect(midSnap.data.status).toBe("processing");

        // Premature action execution rejected while processing
        const earlySurfaceId =
          earlyCommit!.block?.surface?.a2ui?.surfaceId ?? randomUUID();
        const actionRes = await fetch(
          `${backendUrl}/api/ai/conversations/${convId}/turns/${turnId}/surfaces/${earlySurfaceId}/actions`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({
              requestId: randomUUID(),
              actionId: randomUUID(),
            }),
          },
        );
        expect(actionRes.status).toBe(409);

        // Release barrier and confirm completion uses identical block & surface IDs
        release.resolve();
        await reader.cancel().catch(() => {});

        await vi.waitFor(async () => {
          const done = await fetch(`${base}/${turnId}`, { headers }).then((r) =>
            r.json(),
          );
          expect(done.data.status).toBe("completed");
          expect(done.data.result.reply.blocks[0].id).toBe(
            earlyCommit!.blockId,
          );
          expect(done.data.result.reply.blocks[0].surface.a2ui.surfaceId).toBe(
            earlySurfaceId,
          );
        });
      } finally {
        customProviderHandler = null;
        release.resolve();
      }
    });

    it.each([false, true])(
      "streams suggestedReplies on turn.finished, GET snapshot, history, and resultRef (blockMessages=%s)",
      async (blockMessages) => {
        vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
        vi.stubEnv(
          "CHAT_BLOCK_MESSAGES_ENABLED",
          blockMessages ? "true" : "false",
        );

        const maxSuggestions = [
          { text: "So sánh chi tiết " + "a".repeat(183) },
          { text: "Ví dụ thực tế " + "ê".repeat(186) },
          { text: "Tạo công việc " + "ô".repeat(186) },
          { text: "Kiểm tra giới hạn " + "ư".repeat(182) },
        ];
        const blockChunk = "Chi tiết kiến trúc hệ thống Orbit. ".repeat(300);
        const largeBody = blockChunk.repeat(2);

        customProviderHandler = async (request, res) => {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          const send = (delta: object, finish_reason: string | null = null) =>
            res.write(
              `data: ${JSON.stringify({ id: "sr-http", object: "chat.completion.chunk", created: 1, model: "fixture", choices: [{ index: 0, delta, finish_reason, logprobs: null }] })}\n\n`,
            );
          const hasSuggested = request.messages.some(
            (m) =>
              m.role === "tool" && m.tool_call_id === "sr-http-suggest-call",
          );
          const hasEmittedBlock1 = request.messages.some(
            (m) => m.role === "tool" && m.tool_call_id === "sr-http-emit-1",
          );
          const hasEmittedBlock2 = request.messages.some(
            (m) => m.role === "tool" && m.tool_call_id === "sr-http-emit-2",
          );
          if (!hasSuggested) {
            send(
              {
                tool_calls: [
                  {
                    index: 0,
                    id: "sr-http-suggest-call",
                    type: "function",
                    function: {
                      name: "suggest_replies",
                      arguments: JSON.stringify({ replies: maxSuggestions }),
                    },
                  },
                ],
              },
              "tool_calls",
            );
          } else if (blockMessages && !hasEmittedBlock1) {
            send(
              {
                tool_calls: [
                  {
                    index: 0,
                    id: "sr-http-emit-1",
                    type: "function",
                    function: {
                      name: "emit_reply_block",
                      arguments: JSON.stringify({
                        kind: "text",
                        text: blockChunk,
                      }),
                    },
                  },
                ],
              },
              "tool_calls",
            );
          } else if (blockMessages && !hasEmittedBlock2) {
            send(
              {
                tool_calls: [
                  {
                    index: 0,
                    id: "sr-http-emit-2",
                    type: "function",
                    function: {
                      name: "emit_reply_block",
                      arguments: JSON.stringify({
                        kind: "text",
                        text: blockChunk,
                      }),
                    },
                  },
                ],
              },
              "tool_calls",
            );
          } else {
            send(
              { content: blockMessages ? "Summary complete." : largeBody },
              "stop",
            );
          }
          res.end("data: [DONE]\n\n");
          return true;
        };

        try {
          const { userId, conversationIds } =
            await createUserAndConversations(1);
          const token = jwt.sign({ id: userId }, "fixture-only-jwt-secret", {
            expiresIn: "1h",
          });
          const headers = {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          };
          const convId = conversationIds[0];
          const base = `${backendUrl}/api/ai/conversations/${convId}/turns`;

          const start = await fetch(base, {
            method: "POST",
            headers,
            body: JSON.stringify({
              requestId: randomUUID(),
              userInput: "Explain Redis architecture",
              mode: "auto",
            }),
          });
          expect(start.status).toBe(202);
          const { data: initial } = await start.json();
          const turnId = initial.turnId;

          const streamRes = await fetch(`${base}/${turnId}/events?after=0`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const rawSse = await streamRes.text();
          const finishedFrame = rawSse
            .split("\n\n")
            .find((frame) => frame.includes("event: turn.finished"));
          expect(finishedFrame).toBeDefined();
          const dataLine = finishedFrame!
            .split("\n")
            .find((line) => line.startsWith("data: "));
          const finishedEvent = JSON.parse(dataLine!.slice(6));
          expect(
            Buffer.byteLength(JSON.stringify(finishedEvent.payload), "utf8"),
          ).toBeLessThanOrEqual(16 * 1024);
          if (blockMessages) {
            expect(finishedEvent.payload.resultRef).toEqual({
              turnId,
              replyVersion: 1,
            });
          } else {
            expect(finishedEvent.payload.resultRef).toEqual({ turnId });
            expect(
              finishedEvent.payload.result.response.length,
            ).toBeGreaterThan(0);
            expect(
              largeBody.startsWith(finishedEvent.payload.result.response),
            ).toBe(true);
            expect(
              Buffer.byteLength(finishedEvent.payload.result.response, "utf8"),
            ).toBeLessThanOrEqual(2048);
          }
          expect(finishedEvent.payload).toMatchObject({
            status: "completed",
            result: {
              suggestedReplies: {
                version: 1,
                replies: maxSuggestions,
              },
            },
          });

          const snap = await fetch(`${base}/${turnId}`, { headers }).then((r) =>
            r.json(),
          );
          expect(snap.data.result.suggestedReplies).toEqual({
            version: 1,
            replies: maxSuggestions,
          });
          if (!blockMessages) {
            expect(snap.data.result.response).toBe(largeBody);
          }

          const history = await fetch(
            `${backendUrl}/api/ai/conversations/${convId}`,
            { headers },
          ).then((r) => r.json());
          expect(history.data.capabilities.suggestedReplies).toBe(true);
          expect(history.data.messages.at(-1).suggestedReplies).toEqual({
            version: 1,
            replies: maxSuggestions,
          });
        } finally {
          customProviderHandler = null;
          vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "false");
          vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "false");
        }
      },
      10000,
    );
  },
);
