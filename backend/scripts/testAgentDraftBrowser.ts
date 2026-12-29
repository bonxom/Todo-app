// Isolated, authenticated browser fixture. Only the provider is simulated.
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import express from "express";
import jwt from "jsonwebtoken";
import {
  connectChatTestMongo,
  createUserAndConversations,
  disconnectChatTestMongo,
} from "../test/helpers/chatMongo.js";
import { createAiApiRouter } from "../test/helpers/aiApiRouter.js";
import { requestContext, errorHandler } from "../src/shared/errors/index.js";
import { chatRunService } from "../src/modules/chat/index.js";
import Category from "../src/modules/categories/category.model.js";
import Task from "../src/modules/tasks/task.model.js";
import ChatTurn from "../src/modules/chat/streaming/models/ChatTurn.js";
import ChatTurnEvent from "../src/modules/chat/streaming/models/ChatTurnEvent.js";
import { AgentDraftRevision } from "../src/modules/skills/agentDraft.model.js";
import { wireModules } from "../src/bootstrap.js";
import assert from "node:assert/strict";

async function listen(server: http.Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return (
    "http://127.0.0.1:" +
    (server.address() as import("node:net").AddressInfo).port
  );
}
const provider = http.createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  const answered = JSON.parse(body).messages.some(
    (m: { tool_call_id?: string }) => m.tool_call_id === "draft-call",
  );
  const taskOpening = JSON.parse(body).messages[0].content.includes(
    "TASK_DISCUSSION_START",
  );
  if (taskOpening) assert(body.includes("Orbit report"));
  const opening =
    taskOpening ||
    JSON.parse(body).messages[0].content.includes("SKILL_AUTHORING_START");
  if (opening) {
    // Allow the client to subscribe to an active turn for the blank editor.
    if (!body.includes("Tutor"))
      await new Promise((resolve) => setTimeout(resolve, 700));
    assert(
      JSON.parse(body).tools.every(
        (tool: { function: { name: string } }) =>
          tool.function.name === "suggest_replies",
      ),
    );
  }
  const schedule = JSON.parse(body).messages.find(
    (m: { tool_call_id?: string }) => m.tool_call_id === "weekly-schedule",
  );
  if (!opening && !answered && schedule)
    assert(
      JSON.stringify(schedule).includes("Orbit report"),
      "The proposed skill must follow a successful scoped task read",
    );
  const delta = taskOpening
    ? { content: "What is left on the Orbit report?" }
    : opening
      ? {
          content: body.includes("Tutor")
            ? "What would you like to improve?"
            : "What should this skill help you do?",
        }
      : answered
        ? { content: "Ready" }
        : !schedule
          ? {
              tool_calls: [
                {
                  index: 0,
                  id: "weekly-schedule",
                  type: "function",
                  function: {
                    name: "orbit_list_tasks",
                    arguments: JSON.stringify({
                      startDate: "2026-12-14T00:00:00Z",
                      endDate: "2026-12-20T23:59:59Z",
                    }),
                  },
                },
              ],
            }
          : {
              tool_calls: [
                {
                  index: 0,
                  id: "draft-call",
                  type: "function",
                  function: {
                    name: "propose_skill",
                    arguments: JSON.stringify({
                      name: "Weekly schedule review",
                      description: "Review upcoming tasks",
                      instructions: "Draft marker 漢字",
                    }),
                  },
                },
              ],
            };
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.end(
    "data: " +
      JSON.stringify({
        id: "browser-fixture",
        object: "chat.completion.chunk",
        created: 1,
        model: "fixture",
        choices: [
          {
            index: 0,
            delta,
            finish_reason: opening || answered ? "stop" : "tool_calls",
            logprobs: null,
          },
        ],
      }) +
      "\n\ndata: [DONE]\n\n",
  );
});
wireModules();
const app = express();
app.use(requestContext, express.json());
app.use("/api/ai", createAiApiRouter());
app.use(errorHandler);
const server = http.createServer(app);
await connectChatTestMongo("orbit_browser_draft");
try {
  const { userId, conversationIds } = await createUserAndConversations(1);
  const category = await Category.create({ name: "Test", userId });
  const task = await Task.create({
    title: "Orbit report",
    dueDate: new Date("2026-12-16T09:00:00Z"),
    categoryId: category._id,
  });
  process.env.JWT_SECRET = randomUUID();
  process.env.AI_API_KEY = "fixture";
  process.env.AI_BASE_URL = (await listen(provider)) + "/v1";
  process.env.AI_MODEL_NAME = "fixture";
  const child = spawn(
    "pnpm",
    ["run", "test:e2e", "agent-draft-live", "--workers=1"],
    {
      cwd: "../frontend",
      stdio: "inherit",
      env: {
        ...process.env,
        TASK_TEST_ID: String(task._id),
        DRAFT_TEST_URL: await listen(server),
        DRAFT_TEST_CONVERSATION: conversationIds[0],
        DRAFT_TEST_TOKEN: jwt.sign(
          { id: userId, sessionVersion: 0 },
          process.env.JWT_SECRET,
          { expiresIn: "5m" },
        ),
      },
    },
  );
  const [exitCode] = await once(child, "exit");
  assert.equal(exitCode, 0);
  assert.equal(
    await ChatTurn.countDocuments({ userId, skillOpening: "en" }),
    2,
  );
  assert.equal(await ChatTurn.countDocuments({ userId, taskOpening: "en" }), 1);
  const turn = await ChatTurn.findOne({
    taskOpening: { $exists: false },
    userId,
    skillOpening: { $exists: false },
  }).lean();
  assert.equal(turn?.finalResult?.skillDraftRef?.draftRevision, 2);
  const events = await ChatTurnEvent.find({ turnId: turn?._id }).lean();
  assert(!JSON.stringify([turn, events]).includes("Draft marker"));
  assert.equal(await AgentDraftRevision.countDocuments({ userId }), 3);
} finally {
  await chatRunService.shutdown();
  for (const s of [server, provider]) {
    s.closeAllConnections();
    s.close();
  }
  await disconnectChatTestMongo();
}
