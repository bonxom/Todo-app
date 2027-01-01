import http from "node:http";
import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import jwt from "jsonwebtoken";
import type { Types } from "mongoose";
import User from "../../src/modules/users/user.model.js";
import Category from "../../src/modules/categories/category.model.js";
import Conversation from "../../src/modules/chat/conversations/models/conversation.model.js";
import ChatTurn from "../../src/modules/chat/streaming/models/ChatTurn.js";
import { getSkillRegistry } from "../../src/modules/skills/index.js";
import {
  connectChatTestMongo,
  disconnectChatTestMongo,
  createUserAndConversations,
} from "./chatMongo.js";
import {
  ADAPTIVE_CONTEXT_ENV,
  buildFixtureSummaryContent,
  seedAdaptiveContextConversation,
  type AdaptiveContextScenario,
} from "./adaptiveContextFixture.js";

const HARNESS_PORT = 3011;
const JWT_SECRET = "test-jwt-secret-for-browser-harness-123456789";

// Ensure required environment variables before importing app
process.env.PORT = String(HARNESS_PORT);
process.env.ALLOWED_ORIGINS = "http://127.0.0.1:5000,http://localhost:5000";
process.env.A2UI_TASK_PROPOSALS_ENABLED = "true";
process.env.A2UI_COMPOSITION_ENABLED = "true";
process.env.JWT_SECRET = JWT_SECRET;
process.env.JWT_REFRESH_SECRET = "test-jwt-refresh-secret-123456789";
process.env.JWT_ACCESS_EXPIRES_IN = "1d";
process.env.JWT_REFRESH_EXPIRES_IN = "7d";
process.env.SALT_ROUNDS = "10";
process.env.AI_API_KEY = "fixture-only-key";
process.env.AI_MODEL_NAME = "fixture";
process.env.AI_SUMMARY_MODEL = ADAPTIVE_CONTEXT_ENV.summaryModel;
process.env.AI_CONTEXT_WINDOW_TOKENS = ADAPTIVE_CONTEXT_ENV.windowTokens;
process.env.AI_CONTEXT_OUTPUT_RESERVE_TOKENS =
  ADAPTIVE_CONTEXT_ENV.outputReserve;
process.env.AI_SUMMARY_CONTEXT_WINDOW_TOKENS =
  ADAPTIVE_CONTEXT_ENV.summaryWindow;
process.env.AI_SUMMARY_MAX_OUTPUT_TOKENS = ADAPTIVE_CONTEXT_ENV.summaryOutput;

export interface HarnessState {
  backendServer: http.Server;
  providerServer: http.Server;
  storageServer: http.Server | null;
  providerPort: number;
  token: string;
  user: {
    _id: string;
    email: string;
    name: string;
    role: string;
  };
  dbName: string;
}

export async function startBrowserHarness(): Promise<HarnessState> {
  const dbName = await connectChatTestMongo("orbit_browser_harness");
  process.env.MONGO_URI =
    process.env.CHAT_TEST_MONGO_URI ||
    process.env.ORBIT_MCP_TEST_MONGO_URI ||
    "mongodb://127.0.0.1:27034/";
  process.env.MONGO_NAME = dbName;
  const skillRegistry = await getSkillRegistry();
  const expectedConversationVersion =
    skillRegistry.read("conversation").version;

  let held = false;
  let holdWaiters: Array<() => void> = [];
  let summaryHeld = false;
  let summaryWaiters: Array<() => void> = [];
  type MainMode = "normal" | "reasoning" | "context-overflow";
  let mainMode: MainMode = "normal";
  let reasoningText = "FIXTURE_REASONING_SENTINEL";
  let reasoningContent = "Reasoning answer";
  let seededUserObjectId: Types.ObjectId | null = null;
  const adaptiveConversationIds = new Set<string>();
  const recordedRequests: Array<{
    id: string;
    kind: "main" | "summary";
    model?: string;
    stream: boolean;
    tools: unknown;
    toolNames: string[];
    userText?: string;
    hasAnsweredClarification?: boolean;
    hasApprovedInteraction?: boolean;
    messages?: unknown;
  }> = [];
  const releaseMain = () => {
    held = false;
    const waiters = holdWaiters;
    holdWaiters = [];
    waiters.forEach((w) => w());
  };
  const releaseSummary = () => {
    summaryHeld = false;
    const waiters = summaryWaiters;
    summaryWaiters = [];
    waiters.forEach((w) => w());
  };

  let providerServer!: http.Server;
  const providerPortPromise = new Promise<number>((resolve) => {
    providerServer = http.createServer(async (req, res) => {
      if (req.url === "/__test/hold" && req.method === "POST") {
        held = true;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end('{"held":true}');
        return;
      }
      if (req.url === "/__test/release" && req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const parsed = JSON.parse(body || "{}") as {
          kind?: "main" | "summary";
        };
        if (!parsed.kind || parsed.kind === "main") releaseMain();
        if (!parsed.kind || parsed.kind === "summary") releaseSummary();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end('{"released":true}');
        return;
      }
      if (req.url === "/__test/summary" && req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const parsed = JSON.parse(body || "{}") as { mode?: string };
        if (parsed.mode === "hold") {
          summaryHeld = true;
        } else {
          releaseSummary();
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ summaryHeld }));
        return;
      }
      if (req.url === "/__test/main" && req.method === "POST") {
        let body = "";
        for await (const chunk of req) body += chunk;
        const parsed = JSON.parse(body || "{}") as {
          mode?: MainMode;
          reasoningText?: string;
          content?: string;
        };
        mainMode =
          parsed.mode === "reasoning" || parsed.mode === "context-overflow"
            ? parsed.mode
            : "normal";
        if (typeof parsed.reasoningText === "string") {
          reasoningText = parsed.reasoningText;
        }
        if (typeof parsed.content === "string") {
          reasoningContent = parsed.content;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ mainMode }));
        return;
      }
      if (req.url === "/__test/requests" && req.method === "GET") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ requests: recordedRequests }));
        return;
      }
      if (req.url === "/__test/reset" && req.method === "POST") {
        releaseMain();
        releaseSummary();
        mainMode = "normal";
        recordedRequests.length = 0;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end('{"reset":true}');
        return;
      }
      if (req.url === "/__test/seed-context" && req.method === "POST") {
        if (!seededUserObjectId) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end('{"error":"User not seeded yet"}');
          return;
        }
        let body = "";
        for await (const chunk of req) body += chunk;
        const parsed = JSON.parse(body || "{}") as {
          scenario?: AdaptiveContextScenario;
        };
        const scenario = parsed.scenario ?? "low-pressure";
        const conversationId = await seedAdaptiveContextConversation(
          seededUserObjectId,
          scenario,
        );
        adaptiveConversationIds.add(conversationId);
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ conversationId }));
        return;
      }
      if (req.url === "/__test/seed-confirmation" && req.method === "POST") {
        if (!seededUserObjectId) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end('{"error":"User not seeded yet"}');
          return;
        }
        let body = "";
        for await (const chunk of req) body += chunk;
        const parsed = JSON.parse(body || "{}") as { question?: string };
        const conversationId = randomUUID();
        const interactionId = randomUUID();
        const question = parsed.question || "Confirm deleting 2 legacy items?";
        await Conversation.create({
          _id: conversationId,
          userId: seededUserObjectId,
          title: question.slice(0, 60),
          mode: "ask",
        });
        await ChatTurn.create({
          _id: randomUUID(),
          conversationId,
          userId: seededUserObjectId,
          requestId: randomUUID(),
          sequence: 1,
          userInput: "Delete legacy items",
          status: "completed",
          mode: "ask",
          response: question,
          expiresAt: new Date(Date.now() + 60_000),
          messages: [{ role: "user", content: "Delete legacy items" }],
          interactions: [
            {
              id: interactionId,
              kind: "confirmation",
              question,
              options: [
                { id: "confirm", label: "Confirm" },
                { id: "cancel", label: "Cancel" },
              ],
              allowCustomAnswer: false,
              status: "pending",
            },
          ],
        });
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ conversationId, interactionId }));
        return;
      }
      if (req.url === "/__test/seed-history" && req.method === "POST") {
        if (!seededUserObjectId) {
          res.writeHead(503, { "Content-Type": "application/json" });
          res.end('{"error":"User not seeded yet"}');
          return;
        }
        const conversationId = randomUUID();
        const expiresAt = new Date(Date.now() + 60 * 60_000);
        const taskId = "507f1f77bcf86cd799439099";
        const task = {
          id: taskId,
          title: "Keep this task",
          description: `HISTORY_PRIVATE ${"d".repeat(3_500)}`,
          status: "pending",
        };
        const createTaskCallId = "call_history_create_task";
        const hiddenReasoning = `${"r".repeat(70_000 - "HISTORY_PRIVATE".length)}HISTORY_PRIVATE`;
        const reasoningFields = { reasoning_content: hiddenReasoning };
        await Conversation.create({
          _id: conversationId,
          userId: seededUserObjectId,
          title: "History regression",
          sequence: 3,
          mode: "auto",
        });
        await ChatTurn.create([
          {
            _id: randomUUID(),
            conversationId,
            userId: seededUserObjectId,
            requestId: randomUUID(),
            sequence: 1,
            userInput: "Schedule my week",
            status: "completed",
            mode: "auto",
            response: "Created nine tasks",
            expiresAt,
            messages: [
              { role: "user", content: "Schedule my week" },
              {
                role: "assistant",
                content: "Created nine tasks",
                ...reasoningFields,
              },
            ],
          },
          {
            _id: randomUUID(),
            conversationId,
            userId: seededUserObjectId,
            requestId: randomUUID(),
            sequence: 2,
            userInput: "Keep this task",
            status: "completed",
            mode: "auto",
            response: "Task saved",
            expiresAt,
            messages: [
              { role: "user", content: "Keep this task" },
              {
                role: "assistant",
                content: null,
                tool_calls: [
                  {
                    id: createTaskCallId,
                    type: "function",
                    function: {
                      name: "orbit_create_task",
                      arguments: JSON.stringify({
                        idempotencyKey: "history-seed-create-task",
                        title: "Keep this task",
                      }),
                    },
                  },
                ],
              },
              {
                role: "tool",
                tool_call_id: createTaskCallId,
                content: JSON.stringify({
                  content: [
                    {
                      type: "text",
                      text: JSON.stringify({ task }),
                    },
                  ],
                  structuredContent: { task },
                }),
              },
              { role: "assistant", content: "Task saved" },
            ],
          },
          {
            _id: randomUUID(),
            conversationId,
            userId: seededUserObjectId,
            requestId: randomUUID(),
            sequence: 3,
            userInput: "Replace this message",
            status: "completed",
            mode: "auto",
            response: "Old reply",
            expiresAt,
            messages: [
              { role: "user", content: "Replace this message" },
              { role: "assistant", content: "Old reply" },
            ],
          },
        ]);
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ conversationId }));
        return;
      }

      let body = "";
      for await (const chunk of req) body += chunk;
      const request = JSON.parse(body || "{}");

      const requestModel =
        typeof request.model === "string" ? request.model : undefined;
      const requestKind: "main" | "summary" =
        requestModel === ADAPTIVE_CONTEXT_ENV.summaryModel ? "summary" : "main";

      if (requestKind === "summary") {
        const summaryMessages = Array.isArray(request.messages)
          ? request.messages
          : [];
        const summaryRequest: {
          id: string;
          kind: "summary";
          model?: string;
          stream: boolean;
          tools: unknown;
          toolNames: string[];
          messages: unknown;
        } = {
          id: randomUUID(),
          kind: "summary",
          ...(requestModel ? { model: requestModel } : {}),
          stream: Boolean(request.stream),
          tools: Array.isArray(request.tools) ? request.tools : [],
          toolNames: Array.isArray(request.tools)
            ? request.tools.map(
                (tool: { function?: { name?: string } }) =>
                  tool.function?.name ?? "",
              )
            : [],
          messages: summaryMessages,
        };
        recordedRequests.push(summaryRequest);
        if (recordedRequests.length > 100) recordedRequests.shift();
        if (summaryHeld) {
          await new Promise<void>((release) => {
            summaryWaiters.push(release);
          });
        }
        if (res.writableEnded || res.destroyed) return;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: "chatcmpl-fixture-summary",
            object: "chat.completion",
            created: Math.floor(Date.now() / 1000),
            model: requestModel,
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: buildFixtureSummaryContent(),
                },
                finish_reason: "stop",
              },
            ],
            usage: {
              prompt_tokens: 100,
              completion_tokens: 50,
              total_tokens: 150,
            },
          }),
        );
        return;
      }

      if (held) {
        await new Promise<void>((release) => {
          holdWaiters.push(release);
        });
      }

      const messages: Array<{
        role: string;
        content?: string | null;
        tool_call_id?: string;
        tool_calls?: Array<{
          id: string;
          type: string;
          function: { name: string; arguments: string };
        }>;
      }> = request.messages || [];

      const tools: Array<{
        type: string;
        function: { name: string; description?: string };
      }> = request.tools || [];

      const isStream = Boolean(request.stream);
      const systemMessage = messages[0]?.content ?? "";
      const toolNames = tools.map((tool) => tool.function.name);

      if (mainMode === "context-overflow") {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: {
              message:
                "FIXTURE_PROVIDER_SECRET explicit context_length_exceeded maximum context length",
              type: "invalid_request_error",
              code: "context_length_exceeded",
            },
          }),
        );
        return;
      }

      const sendReasoningThenContent = (reasoning: string, content: string) => {
        const created = Math.floor(Date.now() / 1000);
        if (!isStream) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              id: "chatcmpl-fixture",
              object: "chat.completion",
              created,
              model: "fixture",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content,
                    reasoning_content: reasoning,
                  },
                  finish_reason: "stop",
                },
              ],
            }),
          );
          return;
        }
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        const reasoningChunk = {
          id: "chatcmpl-fixture",
          object: "chat.completion.chunk",
          created,
          model: "fixture",
          choices: [
            {
              index: 0,
              delta: { role: "assistant", reasoning_content: reasoning },
              finish_reason: null,
            },
          ],
        };
        const contentChunk = {
          id: "chatcmpl-fixture",
          object: "chat.completion.chunk",
          created,
          model: "fixture",
          choices: [
            {
              index: 0,
              delta: { content },
              finish_reason: "stop",
            },
          ],
        };
        res.write(`data: ${JSON.stringify(reasoningChunk)}\n\n`);
        res.write(`data: ${JSON.stringify(contentChunk)}\n\n`);
        res.write("data: [DONE]\n\n");
        res.end();
      };

      // Helper to send streaming chunks or json
      const sendToolCall = (
        name: string,
        args: Record<string, unknown>,
        callId = `call_${Date.now()}`,
      ) => {
        if (isStream) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          const chunk = {
            id: "chatcmpl-fixture",
            object: "chat.completion.chunk",
            created: Math.floor(Date.now() / 1000),
            model: "fixture",
            choices: [
              {
                index: 0,
                delta: {
                  role: "assistant",
                  tool_calls: [
                    {
                      index: 0,
                      id: callId,
                      type: "function",
                      function: {
                        name,
                        arguments: JSON.stringify(args),
                      },
                    },
                  ],
                },
                finish_reason: "tool_calls",
              },
            ],
          };
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
        } else {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              id: "chatcmpl-fixture",
              object: "chat.completion",
              created: Math.floor(Date.now() / 1000),
              model: "fixture",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: callId,
                        type: "function",
                        function: {
                          name,
                          arguments: JSON.stringify(args),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
            }),
          );
        }
      };

      const sendContent = (content: string) => {
        if (isStream) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          const chunk = {
            id: "chatcmpl-fixture",
            object: "chat.completion.chunk",
            created: Math.floor(Date.now() / 1000),
            model: "fixture",
            choices: [
              {
                index: 0,
                delta: {
                  role: "assistant",
                  content,
                },
                finish_reason: "stop",
              },
            ],
          };
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
        } else {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(
            JSON.stringify({
              id: "chatcmpl-fixture",
              object: "chat.completion",
              created: Math.floor(Date.now() / 1000),
              model: "fixture",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content,
                  },
                  finish_reason: "stop",
                },
              ],
            }),
          );
        }
      };

      // Track called tools from assistant messages in CURRENT turn only
      let lastUserIndex = -1;
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i]?.role === "user") {
          lastUserIndex = i;
          break;
        }
      }
      const messagesInCurrentTurn =
        lastUserIndex >= 0 ? messages.slice(lastUserIndex) : messages;

      const calledTools = messagesInCurrentTurn
        .flatMap((m) => (m.role === "assistant" ? m.tool_calls || [] : []))
        .filter((c) => !c.id?.startsWith("call_dev_"))
        .map((c) => c.function?.name)
        .filter((name) => Boolean(name) && name !== "list_skills");

      const lastCalledTool = calledTools[calledTools.length - 1];

      if (systemMessage.includes("The latest propose_tasks tool result")) {
        const proposalCall = messagesInCurrentTurn
          .flatMap((message) => message.tool_calls ?? [])
          .find((call) => call.function.name === "propose_tasks");
        const result = messages.find(
          (message) => message.tool_call_id === proposalCall?.id,
        );
        const outcome = JSON.parse(result?.content ?? "{}");
        if (
          outcome.status === "cancelled" &&
          outcome.createdTasks?.length === 0
        ) {
          return sendContent(
            "I received the cancellation. No tasks were created.",
          );
        }
        const task = outcome.createdTasks?.find(
          (entry: { title: string }) =>
            entry.title === "Khảo sát yêu cầu khách hàng",
        );
        if (!task || outcome.createdTasks?.length !== 2)
          return sendContent(
            "Missing the committed subset in the tool result.",
          );
        if (lastCalledTool === "orbit_update_task") {
          const reply = JSON.parse(messages.at(-1)?.content ?? "{}");
          return sendContent(
            JSON.stringify(reply).includes('"completed"')
              ? "I created the selected tasks and marked the survey complete."
              : "The update did not complete the survey.",
          );
        }
        return sendToolCall("orbit_update_task", {
          idempotencyKey: randomUUID(),
          taskId: task.taskId,
          changes: { status: "completed" },
        });
      }

      // Check user prompt from the last user message
      let lastUserMessage: (typeof messagesInCurrentTurn)[number] | undefined;
      for (let i = messagesInCurrentTurn.length - 1; i >= 0; i--) {
        if (messagesInCurrentTurn[i]?.role === "user") {
          lastUserMessage = messagesInCurrentTurn[i];
          break;
        }
      }
      const userText =
        typeof lastUserMessage?.content === "string"
          ? lastUserMessage.content
          : "";

      // If a business tool was called in this turn, return its completion text
      if (lastCalledTool === "orbit_create_task") {
        return sendContent(
          userText === "A1: Auto create task"
            ? "Created A1 Auto Task."
            : userText === "Create a task to benchmark Redis" ||
                userText === "A2: Propose a Redis benchmark task"
              ? "Created task Benchmark Redis."
              : "Đã tạo công việc thành công.",
        );
      }
      if (lastCalledTool === "propose_tasks") {
        return sendContent(
          "Tôi đã lập kế hoạch gồm 3 công việc bên dưới. Bạn có thể chỉnh sửa trước khi xác nhận.",
        );
      }
      if (lastCalledTool === "grill_user") {
        return sendContent("Vui lòng chọn thời gian bạn muốn tập.");
      }

      const verifyA1Evidence = (): string | null => {
        const devCallIds = new Set(
          messages
            .flatMap((m) => (m.role === "assistant" ? m.tool_calls || [] : []))
            .filter((c) => c.id?.startsWith("call_dev_"))
            .map((c) => c.id),
        );
        const hasConversationSeed = messages.some((m) => {
          if (
            m.role !== "tool" ||
            !m.tool_call_id ||
            !devCallIds.has(m.tool_call_id)
          ) {
            return false;
          }
          try {
            const parsed = JSON.parse(m.content || "{}");
            return (
              parsed.skillId === "conversation" &&
              parsed.version === expectedConversationVersion &&
              typeof parsed.text === "string" &&
              parsed.text.length > 0
            );
          } catch {
            return false;
          }
        });
        if (!hasConversationSeed) {
          return "Missing seeded conversation skill document/version.";
        }
        if (
          !systemMessage.includes(
            "Available developer skills (server metadata):",
          ) ||
          !systemMessage.includes('"conversation"') ||
          !systemMessage.includes('"orbit-workspace"') ||
          !systemMessage.includes('"ui-composition"')
        ) {
          return "Missing developer skill catalog metadata in system message.";
        }
        const toolNames = tools.map((t) => t.function.name);
        if (
          !toolNames.includes("orbit_list_tasks") ||
          !toolNames.includes("orbit_create_task")
        ) {
          return "Missing round-zero core workspace tools.";
        }
        if (
          process.env.CHAT_SUGGESTED_REPLIES_ENABLED !== "true" &&
          toolNames.includes("suggest_replies")
        ) {
          return "Unexpected suggest_replies tool advertised in A1.";
        }
        return null;
      };

      const historyReply =
        userText === "Check my schedule"
          ? "Schedule checked"
          : userText === "Do you remember?"
            ? "I remember"
            : userText === "Summarize our conversation"
              ? "Summary ready"
              : undefined;

      recordedRequests.push({
        id: randomUUID(),
        kind: "main",
        ...(requestModel ? { model: requestModel } : {}),
        stream: isStream,
        tools,
        toolNames,
        userText,
        hasAnsweredClarification: systemMessage.includes(
          "Answered clarification (server data):",
        ),
        hasApprovedInteraction: systemMessage.includes("Approved"),
        messages,
      });
      if (recordedRequests.length > 100) recordedRequests.shift();
      if (mainMode === "reasoning") {
        sendReasoningThenContent(reasoningText, reasoningContent);
        return;
      }
      if (historyReply) return sendContent(historyReply);

      const adaptiveConversation = [...adaptiveConversationIds].some((id) =>
        messages.some(
          (message) =>
            typeof message.content === "string" && message.content.includes(id),
        ),
      );
      const isAdaptivePrompt =
        adaptiveConversation ||
        userText === "Low pressure follow-up" ||
        userText === "High pressure follow-up" ||
        userText === "Reuse summary" ||
        userText === "Edited request 5";
      if (
        isAdaptivePrompt &&
        !/^(A1:|A2:|A3:|Create a task|Lên kế hoạch|Plan project|kế hoạch dự án|Tập thể dục|Workout|Compare my study hours|Kiểm thử nghiệm thu|Hỏi thêm rồi|Never mind|Four weeks|Six weeks|Send the report|gửi báo cáo)/.test(
          userText,
        )
      ) {
        return sendContent(`Fixture reply: ${userText}`);
      }

      if (userText === "A3: Ask study duration") {
        return sendToolCall("grill_user", {
          question: "How many weeks should the study plan cover?",
          options: [
            {
              id: "two",
              label: "Two weeks",
              description: "Intensive sprint covering core hooks.",
            },
            {
              id: "four",
              label: "Four weeks",
              description: "Balanced pace with weekly practice.",
            },
            {
              id: "eight",
              label:
                "Eight weeks — comprehensive deep dive across fundamentals, testing, and architecture",
              description: "Extended schedule for busy weeks.",
            },
          ],
          allowCustomAnswer: true,
        });
      }

      if (userText === "A3: Hỏi thời lượng học") {
        return sendToolCall("grill_user", {
          question: "Bạn muốn lập kế hoạch học trong bao lâu?",
          options: [
            {
              id: "two",
              label: "Hai tuần",
              description: "Ôn tập trọng tâm mỗi ngày.",
            },
            {
              id: "four",
              label: "Bốn tuần — cân bằng lý thuyết và thực hành chuyên sâu",
              description: "Phù hợp lịch bận rộn.",
            },
          ],
          allowCustomAnswer: true,
        });
      }

      if (userText === "A3: Ask fixed choice") {
        return sendToolCall("grill_user", {
          question: "Which format do you prefer?",
          options: [
            { id: "alpha", label: "Option Alpha" },
            { id: "beta", label: "Option Beta" },
          ],
          allowCustomAnswer: false,
        });
      }

      if (userText === "Never mind, explain Docker") {
        if (
          systemMessage.includes("Answered clarification (server data):") ||
          systemMessage.includes("Approved")
        ) {
          return sendContent(
            "A3_ROUTING_ERROR: unexpected answered/approved context",
          );
        }
        return sendContent(
          "Docker packages applications and dependencies into isolated containers.",
        );
      }

      if (userText === "Four weeks") {
        return sendContent(
          systemMessage.includes("Answered clarification (server data):")
            ? "Structured 4-week study plan ready."
            : "Ordinary 4-week overview.",
        );
      }

      const baseUserText = userText.split("\n\nAttached files")[0].trim();
      if (
        baseUserText === "Six weeks" ||
        baseUserText === "[Skill: gym] Six weeks"
      ) {
        return sendContent(
          systemMessage.includes("Answered clarification (server data):")
            ? `Structured custom plan ready for: ${baseUserText}.`
            : `Ordinary chat overview ready for: ${baseUserText}.`,
        );
      }

      const hasSuggestTool = tools.some(
        (t) => t.function.name === "suggest_replies",
      );
      const hasEmitBlockTool = tools.some(
        (t) => t.function.name === "emit_reply_block",
      );

      if (userText === "A2: Explain Redis vs MongoDB") {
        if (!calledTools.includes("suggest_replies") && hasSuggestTool) {
          return sendToolCall("suggest_replies", {
            replies: [
              { text: "Compare Redis persistence options" },
              { text: "Create a task to benchmark Redis" },
            ],
          });
        }
        return sendContent(
          "Redis runs in memory while MongoDB stores documents.",
        );
      }

      if (userText === "Compare Redis persistence options") {
        if (!calledTools.includes("suggest_replies") && hasSuggestTool) {
          return sendToolCall("suggest_replies", {
            replies: [{ text: "When should I enable AOF fsync?" }],
          });
        }
        return sendContent(
          "Redis offers RDB snapshots and AOF append-only logs for durability.",
        );
      }

      if (userText === "A2: Ambiguous delete request") {
        return sendToolCall("grill_user", {
          question: "Which task would you like me to delete?",
          options: [
            { id: "t1", label: "Task A" },
            { id: "t2", label: "Task B" },
          ],
        });
      }

      if (
        userText === "A2: Propose a Redis benchmark task" ||
        userText === "Create a task to benchmark Redis"
      ) {
        if (lastCalledTool === "orbit_create_task") {
          return sendContent("Created task Benchmark Redis.");
        }
        return sendToolCall("orbit_create_task", {
          idempotencyKey: randomUUID(),
          title: "Benchmark Redis",
        });
      }

      if (userText.startsWith("A2: Quiet ping ")) {
        const suffix = userText.replace("A2: Quiet ping ", "");
        return sendContent(`Ack ${suffix}`);
      }

      if (userText === "A2: Large multi-block reply") {
        if (hasEmitBlockTool) {
          const blockCount = calledTools.filter(
            (name) => name === "emit_reply_block",
          ).length;
          if (blockCount === 0) {
            return sendToolCall("emit_reply_block", {
              kind: "text",
              text: `Section 1: ${"A".repeat(8500)}`,
            });
          }
          if (blockCount === 1) {
            return sendToolCall("emit_reply_block", {
              kind: "text",
              text: `Section 2: ${"B".repeat(8500)}`,
            });
          }
          if (!calledTools.includes("suggest_replies") && hasSuggestTool) {
            return sendToolCall("suggest_replies", {
              replies: [
                { text: "Summarize Section 2 in 3 bullets" },
                { text: "Show key metrics" },
              ],
            });
          }
          return sendContent("Summary overview complete.");
        }
        if (!calledTools.includes("suggest_replies") && hasSuggestTool) {
          return sendToolCall("suggest_replies", {
            replies: [
              { text: "Summarize Section 2 in 3 bullets" },
              { text: "Show key metrics" },
            ],
          });
        }
        return sendContent(
          `Summary overview complete.\n\nSection 1: ${"A".repeat(8500)}\n\nSection 2: ${"B".repeat(8500)}`,
        );
      }

      if (userText === "Summarize Section 2 in 3 bullets") {
        return sendContent("Summary of Section 2 ready.");
      }

      if (userText === "A2: Giải thích Redis và MongoDB") {
        if (!calledTools.includes("suggest_replies") && hasSuggestTool) {
          return sendToolCall("suggest_replies", {
            replies: [
              {
                text: "So sánh chi tiết hiệu năng Redis và MongoDB giúp mình nhé",
              },
              { text: "Cho mình xem ví dụ cấu hình Redis" },
            ],
          });
        }
        return sendContent(
          "Redis lưu dữ liệu trên RAM còn MongoDB lưu tài liệu JSON trên đĩa.",
        );
      }

      if (
        userText === "So sánh chi tiết hiệu năng Redis và MongoDB giúp mình nhé"
      ) {
        if (!calledTools.includes("suggest_replies") && hasSuggestTool) {
          return sendToolCall("suggest_replies", {
            replies: [{ text: "Khi nào mình nên bật AOF fsync?" }],
          });
        }
        return sendContent(
          "Redis nhanh hơn cho cache RAM, còn MongoDB mạnh về truy vấn tài liệu.",
        );
      }

      if (userText.startsWith("A1:")) {
        const evidenceError = verifyA1Evidence();
        if (evidenceError) {
          return sendContent(`A1_EVIDENCE_ERROR: ${evidenceError}`);
        }
        if (userText === "A1: Explain closures") {
          return sendContent("A closure keeps access to its lexical scope.");
        }
        if (userText === "A1: Plan four weeks of React study") {
          return sendContent(
            "Week 1: JSX & props. Week 2: State & effects. Week 3: Routing & data fetching. Week 4: Testing & performance.",
          );
        }
        if (userText === "A1: Preview task creation") {
          return sendToolCall("orbit_create_task", {
            idempotencyKey: randomUUID(),
            title: "A1 Preview Task",
          });
        }
        if (userText === "A1: Auto create task") {
          return sendToolCall("orbit_create_task", {
            idempotencyKey: randomUUID(),
            title: "A1 Auto Task",
          });
        }
        if (userText === "A1: Apply my personal note style") {
          if (lastCalledTool === "read_skill") {
            return sendContent("Applied concise note style.");
          }
          const listCallIds = new Set(
            messagesInCurrentTurn
              .flatMap((m) =>
                m.role === "assistant" ? m.tool_calls || [] : [],
              )
              .filter((c) => c.function?.name === "list_skills")
              .map((c) => c.id),
          );
          const listResultMsg = messagesInCurrentTurn.find(
            (m) =>
              m.role === "tool" &&
              m.tool_call_id &&
              listCallIds.has(m.tool_call_id),
          );
          const listed = JSON.parse(listResultMsg?.content || "{}") as {
            skills?: Array<{ id: string; name: string; version: number }>;
          };
          const targetSkill = listed.skills?.find(
            (s) => s.name === "Concise Notes",
          );
          if (!targetSkill) {
            return sendContent(
              "A1_EVIDENCE_ERROR: Missing Concise Notes in list_skills.",
            );
          }
          return sendToolCall("read_skill", {
            skillId: targetSkill.id,
            version: targetSkill.version,
          });
        }
      }

      // 1. Scenario 1: Auto direct creation
      if (
        userText.includes("gửi báo cáo") ||
        userText.includes("send the report") ||
        userText.includes("Create a task")
      ) {
        // Assert tools: must include orbit_create_task AND propose_tasks
        const toolNames = tools.map((t) => t.function.name);
        if (
          !toolNames.includes("orbit_create_task") ||
          !toolNames.includes("propose_tasks")
        ) {
          return sendContent(
            "Lỗi: Auto mode phải cung cấp cả orbit_create_task và propose_tasks.",
          );
        }
        return sendToolCall("orbit_create_task", {
          idempotencyKey: randomUUID(),
          title: "Gửi báo cáo",
          dueDate: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        });
      }

      // 2. Scenario 2: Clarification question
      if (
        userText === "Tập thể dục" ||
        userText.includes("clarify") ||
        userText === "Workout"
      ) {
        return sendToolCall("grill_user", {
          question: "Bạn muốn tập vào lúc nào?",
          options: [
            {
              id: "morning",
              label: "Buổi sáng",
              description: "Bắt đầu ngày mới sảng khoái.",
            },
            {
              id: "evening",
              label: "Buổi tối",
              description: "Sau giờ làm việc.",
            },
          ],
          allowCustomAnswer: true,
        });
      }

      // 2b. Clarification answer in Auto mode
      if (
        userText.includes("Buổi sáng") ||
        userText.includes("morning") ||
        userText.includes("Buổi tối")
      ) {
        return sendToolCall("orbit_create_task", {
          idempotencyKey: randomUUID(),
          title: "Tập thể dục buổi sáng",
        });
      }

      // 3. Scenario 3: Ask proposal
      if (
        userText.includes("Lên kế hoạch") ||
        userText.includes("Plan project") ||
        userText.includes("kế hoạch dự án")
      ) {
        // Ask mode exposes both propose_tasks and orbit_create_task (for server preview interception)
        const toolNames = tools.map((t) => t.function.name);
        if (
          !toolNames.includes("propose_tasks") ||
          !toolNames.includes("orbit_create_task")
        ) {
          return sendContent(
            "Lỗi: Ask mode phải cung cấp propose_tasks và orbit_create_task.",
          );
        }
        return sendToolCall("propose_tasks", {
          companionText:
            "Mình bắt đầu bằng khảo sát yêu cầu vì kết quả đó sẽ giúp chốt kiến trúc và dự toán.",
          items: [
            { title: "Khảo sát yêu cầu khách hàng", priority: "High" },
            { title: "Thiết kế kiến trúc hệ thống", priority: "High" },
            { title: "Lập ngân sách dự án", priority: "Medium" },
          ],
        });
      }

      if (userText === "What happened to the cancelled proposal?") {
        return sendContent(
          systemMessage.includes("Cancelled task proposals (server data):")
            ? "You cancelled the testing proposal before creating any tasks."
            : "Missing cancelled proposal in model context.",
        );
      }

      // 4. Scenario 4: Follow-up asking which tasks were confirmed
      if (
        userText.includes("xác nhận") ||
        userText.includes("Which tasks did I just confirm") ||
        userText.includes("confirmed")
      ) {
        // Assert that systemMessage contains Confirmed task proposals (server data):
        if (
          !systemMessage.includes("Confirmed task proposals (server data):")
        ) {
          return sendContent(
            "Lỗi: Không tìm thấy Confirmed task proposals (server data) trong model context.",
          );
        }

        // Check which titles were included
        const includesSurvey = systemMessage.includes(
          "Khảo sát yêu cầu khách hàng",
        );
        const includesDesignV2 = systemMessage.includes(
          "Thiết kế kiến trúc hệ thống",
        );
        const includesBudget = systemMessage.includes("Lập ngân sách dự án");

        if (!includesSurvey || !includesDesignV2) {
          return sendContent("Lỗi: Thiếu confirmed tasks trong model context.");
        }

        if (includesBudget) {
          return sendContent(
            "Lỗi: Task bị bỏ chọn (Lập ngân sách dự án) không được xuất hiện trong confirmed proposals.",
          );
        }

        return sendContent(
          `Bạn vừa xác nhận 2 công việc: Khảo sát yêu cầu khách hàng và Thiết kế kiến trúc hệ thống.`,
        );
      }

      if (userText === "Hỏi thêm rồi đề xuất bước tiếp theo") {
        return sendToolCall("grill_user", {
          question: "Bạn muốn ưu tiên bước nào tiếp theo?",
          options: [
            {
              id: "testing",
              label: "Kiểm thử nghiệm thu",
              description: "Lập kịch bản kiểm thử theo kiến trúc đã có.",
            },
            { id: "handoff", label: "Bàn giao" },
          ],
        });
      }
      if (userText === "Kiểm thử nghiệm thu") {
        if (
          !systemMessage.includes("Answered clarification (server data):") ||
          !systemMessage.includes(
            "Lập kịch bản kiểm thử theo kiến trúc đã có.",
          ) ||
          !systemMessage.includes("Thiết kế kiến trúc hệ thống") ||
          !systemMessage.includes(
            "Use confirmed tasks as existing work when drafting follow-up plans",
          )
        ) {
          return sendContent("Thiếu ngữ cảnh cho bước tiếp theo.");
        }
        return sendToolCall("propose_tasks", {
          items: [{ title: "Viết kịch bản kiểm thử nghiệm thu" }],
        });
      }

      if (userText === "Compare my study hours by skill") {
        if (!tools.some((tool) => tool.function.name === "present_ui")) {
          return sendToolCall("load_skill", { skillId: "ui-composition" });
        }
        return sendToolCall("present_ui", {
          companionText:
            "You spent twice as much time on reading as on listening this week.",
          fallbackText: "Reading: 2 hours\nListening: 1 hour",
          components: [
            {
              id: "root",
              component: "Column",
              children: ["studyChart"],
              gap: "sm",
            },
            {
              id: "studyChart",
              component: "Chart",
              title: "Study hours by skill",
              chartType: "bar",
              rowsPath: "/display/hours",
              labelKey: "skill",
              series: [{ key: "hours", label: "Hours" }],
            },
          ],
          displayData: {
            hours: [
              { skill: "Reading", hours: 2 },
              { skill: "Listening", hours: 1 },
            ],
          },
        });
      }

      return sendContent("Xin chào, tôi là Orbit Agent.");
    });

    providerServer.listen(0, "127.0.0.1", () => {
      const addr = providerServer.address() as import("node:net").AddressInfo;
      resolve(addr.port);
    });
  });

  const providerPort = await providerPortPromise;
  process.env.AI_BASE_URL = `http://127.0.0.1:${providerPort}/v1`;

  let storageServer: http.Server | null = null;
  if (!process.env.MINIO_ENDPOINT) {
    const objects = new Map<string, { body: Buffer; mimeType: string }>();
    storageServer = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (req.method === "GET" && url.searchParams.has("location")) {
        res.writeHead(200, { "Content-Type": "application/xml" });
        res.end(
          '<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/">us-east-1</LocationConstraint>',
        );
        return;
      }
      const key = url.pathname;
      if (req.method === "PUT") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        objects.set(key, {
          body: Buffer.concat(chunks),
          mimeType: String(
            req.headers["content-type"] || "application/octet-stream",
          ),
        });
        res.writeHead(200, { ETag: '"fixture-etag"' });
        res.end();
        return;
      }
      if (req.method === "GET" || req.method === "HEAD") {
        const item = objects.get(key);
        if (!item) {
          res.writeHead(404);
          res.end();
          return;
        }
        res.writeHead(200, {
          "Content-Type": item.mimeType,
          "Content-Length": String(item.body.length),
          ETag: '"fixture-etag"',
        });
        if (req.method === "GET") {
          res.end(item.body);
        } else {
          res.end();
        }
        return;
      }
      if (req.method === "DELETE") {
        objects.delete(key);
        res.writeHead(204);
        res.end();
        return;
      }
      res.writeHead(405);
      res.end();
    });
    const storagePort = await new Promise<number>((resolve) => {
      storageServer!.listen(0, "127.0.0.1", () => {
        const addr = storageServer!.address() as import("node:net").AddressInfo;
        resolve(addr.port);
      });
    });
    process.env.MINIO_ENDPOINT = `http://127.0.0.1:${storagePort}`;
    process.env.MINIO_ACCESS_KEY = "fixture-access";
    process.env.MINIO_SECRET_KEY = "fixture-secret";
    process.env.MINIO_BUCKET = "orbit-test-attachments";
    process.env.MINIO_REGION = "us-east-1";
  }

  // Import app after env is configured
  const { default: app, ensureAppReady } = await import("../../src/app.js");
  await ensureAppReady();

  // Seed user and category
  const { userId, userObjectId } = await createUserAndConversations(0);
  seededUserObjectId = userObjectId;
  const seededUser = await User.findById(userObjectId);
  if (!seededUser) throw new Error("Failed to seed user");

  // Ensure Uncategorized category exists for this user
  const uncategorized = await Category.findOne({
    userId: userObjectId,
    name: "Uncategorized",
  });
  if (!uncategorized) {
    await Category.create({ userId: userObjectId, name: "Uncategorized" });
  }

  const token = jwt.sign(
    { id: userId, email: seededUser.email, role: "USER", sessionVersion: 0 },
    JWT_SECRET,
    { expiresIn: "1d" },
  );

  const user = {
    _id: userId,
    email: seededUser.email,
    name: seededUser.name,
    role: "USER",
  };

  const backendServer = http.createServer(app);
  await new Promise<void>((resolve) => {
    backendServer.listen(HARNESS_PORT, "127.0.0.1", () => {
      resolve();
    });
  });

  return {
    backendServer,
    providerServer,
    storageServer,
    providerPort,
    token,
    user,
    dbName,
  };
}

export async function stopBrowserHarness(state: HarnessState): Promise<void> {
  await new Promise<void>((resolve) => {
    state.backendServer.close(() => resolve());
  });
  await new Promise<void>((resolve) => {
    state.providerServer.close(() => resolve());
  });
  if (state.storageServer) {
    await new Promise<void>((resolve) => {
      state.storageServer!.close(() => resolve());
    });
  }
  await disconnectChatTestMongo();
}

// Standalone execution support
if (
  process.argv[1]?.endsWith("agentTaskCreationBrowserHarness.ts") ||
  process.argv[1]?.endsWith("agentTaskCreationBrowserHarness.js")
) {
  startBrowserHarness()
    .then((state) => {
      console.log(`ORBIT_AGENT_BROWSER_TOKEN=${state.token}`);
      console.log(`ORBIT_AGENT_BROWSER_USER=${JSON.stringify(state.user)}`);
      console.log(`HARNESS_READY PORT=${HARNESS_PORT} DB=${state.dbName}`);

      try {
        writeFileSync(
          "/tmp/orbit_agent_browser_harness.json",
          JSON.stringify({
            token: state.token,
            user: state.user,
            port: HARNESS_PORT,
            providerPort: state.providerPort,
            dbName: state.dbName,
          }),
        );
      } catch {
        // ignore tmp write errors
      }

      const cleanup = async () => {
        try {
          unlinkSync("/tmp/orbit_agent_browser_harness.json");
        } catch {
          // ignore
        }
        await stopBrowserHarness(state);
        process.exit(0);
      };

      process.on("SIGINT", cleanup);
      process.on("SIGTERM", cleanup);
    })
    .catch((err) => {
      console.error("Harness failed to start:", err);
      process.exit(1);
    });
}
