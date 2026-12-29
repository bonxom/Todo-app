import http from "node:http";
import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync } from "node:fs";
import mongoose from "mongoose";

const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri))
  throw new Error("Use a disposable loopback replica set");
const dbName = `orbit_workspace_browser_${process.pid}_${Date.now()}`;
const metadataPath = "/tmp/orbit_workspace_seed.json";
Object.assign(process.env, {
  MONGO_URI: uri,
  MONGO_NAME: dbName,
  PORT: "4011",
  HOST: "127.0.0.1",
  MCP_ENABLED: "false",
  JWT_SECRET: "workspace-browser-access-test-only",
  JWT_REFRESH_SECRET: "workspace-browser-refresh-test-only",
  JWT_ACCESS_EXPIRES_IN: "1h",
  JWT_REFRESH_EXPIRES_IN: "7d",
  SALT_ROUNDS: "4",
  ALLOWED_ORIGINS: "http://127.0.0.1:5011,http://localhost:5011",
  A2UI_COMPOSITION_ENABLED: "true",
  A2UI_INTERACTIVE_ENABLED: "true",
  A2UI_FORMS_ENABLED: "true",
  CHAT_BLOCK_MESSAGES_ENABLED: "true",
  AI_API_KEY: "workspace-local-fixture-only",
  AI_BASE_URL: "http://127.0.0.1:4012/v1",
  AI_MODEL_NAME: "workspace-fixture",
});
const [
  { default: app, ensureAppReady },
  { authService },
  { userQueries },
  { default: Category },
  { default: Task },
  { default: Conversation },
  { default: ChatTurn },
  { workspaceUiService },
] = await Promise.all([
  import("../src/app.js"),
  import("../src/modules/auth/index.js"),
  import("../src/modules/users/index.js"),
  import("../src/modules/categories/category.model.js"),
  import("../src/modules/tasks/task.model.js"),
  import("../src/modules/chat/conversations/models/conversation.model.js"),
  import("../src/modules/chat/streaming/models/ChatTurn.js"),
  import("../src/modules/a2ui/index.js"),
]);
await ensureAppReady();
const password = "Workspace-Browser-Only#2026";
const primary = await authService.register({
  name: "Workspace Browser",
  email: `workspace-${process.pid}@example.test`,
  password,
});
const foreign = await authService.register({
  name: "Other Browser",
  email: `workspace-other-${process.pid}@example.test`,
  password,
});
const foundPrimaryUser = await userQueries.findById(primary.user._id);
if (!foundPrimaryUser) throw new Error("Registered primary user not found");
const primaryUser = foundPrimaryUser;
const category = await Category.findOne({
  userId: primary.user._id,
  name: "Work",
});
const task = await Task.create({
  title: "Workspace existing task",
  priority: "Low",
  status: "pending",
  categoryId: category!._id,
});
async function draft(title: string, name: string) {
  const surface = await workspaceUiService.prepare(
    {
      resource: "changes",
      title,
      commands: [
        { key: "category", action: "category.create", data: { name } },
      ],
    },
    primaryUser,
  );
  const conversationId = randomUUID();
  const turnId = `workspace-${randomUUID()}`;
  await Conversation.create({
    _id: conversationId,
    userId: primary.user._id,
    title,
    sequence: 1,
  });
  await ChatTurn.create({
    _id: turnId,
    conversationId,
    userId: primary.user._id,
    requestId: randomUUID(),
    sequence: 1,
    userInput: "Prepare changes",
    mode: "ask",
    status: "completed",
    executionToken: randomUUID(),
    response: title,
    uiSurface: surface,
    expiresAt: new Date(Date.now() + 3600000),
  });
  return { conversationId, turnId, surfaceId: surface.surfaceId };
}
const retry = await draft("01 Workspace retry", "Retry category");
const cancelled = await draft("02 Workspace cancel", "Cancelled category");
let callCount = 0;
type FixtureMessage = {
  role: string;
  content?: string | null;
  tool_calls?: unknown[];
};
const provider = http.createServer(async (req, res) => {
  try {
    let text = "";
    for await (const chunk of req) text += String(chunk);
    const body = JSON.parse(text) as {
      messages: FixtureMessage[];
      stream?: boolean;
    };
    let lastUser = -1;
    body.messages.forEach((message, index) => {
      if (message.role === "user") lastUser = index;
    });
    const prompt = body.messages[lastUser]?.content ?? "";
    const current = body.messages.slice(lastUser + 1);
    const done = current.some(
      (message) =>
        message.role === "tool" &&
        message.content?.includes('"structuredContent"'),
    );
    const name = prompt.includes("workspace-auto")
      ? "Auto Website"
      : "Ask Website";
    let content: string | null = null;
    let calls:
      | {
          id: string;
          type: "function";
          function: { name: string; arguments: string };
        }[]
      | undefined;
    const tool = (name: string, args: unknown) => [
      {
        id: `workspace_call_${++callCount}`,
        type: "function" as const,
        function: { name, arguments: JSON.stringify(args) },
      },
    ];
    if (prompt.includes("workspace-actions"))
      calls = tool("present_workspace_actions", {
        title: "Task and workspace actions",
        commands: [
          {
            key: "project",
            action: "project.create",
            data: { name: "Action project" },
          },
          {
            key: "category",
            action: "category.create",
            data: { name: "Action category" },
          },
          {
            key: "edit",
            action: "task.update",
            id: String(task._id),
            changes: {
              title: "Lifecycle action task",
              priority: "High",
              projectId: "$project",
              categoryId: "$category",
              dueDate: "2026-12-31T16:59:00.000Z",
            },
          },
          {
            key: "start",
            action: "task.update",
            id: String(task._id),
            changes: { status: "in-progress" },
          },
          {
            key: "finish",
            action: "task.update",
            id: String(task._id),
            changes: { status: "completed" },
          },
          {
            key: "finishProject",
            action: "project.update",
            id: "$project",
            changes: { status: "completed" },
          },
          {
            key: "renameCategory",
            action: "category.update",
            id: "$category",
            changes: { name: "Action renamed category" },
          },
          { key: "deleteCategory", action: "category.delete", id: "$category" },
          { key: "deleteProject", action: "project.delete", id: "$project" },
          { key: "deleteTask", action: "task.delete", id: String(task._id) },
        ],
      });
    else if (prompt.includes("workspace-clarify"))
      calls = tool("grill_user", {
        question: "Which project should these tasks belong to?",
        options: [
          { id: "website", label: "Website" },
          { id: "personal", label: "Personal" },
        ],
        allowCustomAnswer: true,
      });
    else if (prompt.includes("workspace-read")) {
      if (!done) calls = tool("orbit_list_tasks", { pageNo: 1, pageSize: 10 });
      else {
        const result = [...current]
          .reverse()
          .find(
            (message) =>
              message.role === "tool" &&
              message.content?.includes('"structuredContent"'),
          );
        const data =
          JSON.parse(result?.content ?? "{}").structuredContent?.data ?? [];
        content = `| Task | Status |\n| --- | --- |\n${data.map((row: { title: string; status: string }) => `| ${row.title} | ${row.status} |`).join("\n")}`;
      }
    } else if (
      prompt.includes("workspace-auto") ||
      prompt.includes("workspace-ask")
    ) {
      if (done)
        content = "Created project and five tasks from the committed workflow.";
      else
        calls = tool("orbit_apply_workspace", {
          idempotencyKey: `workspace_flow_${randomUUID()}`,
          commands: [
            { key: "project", action: "project.create", data: { name } },
            ...Array.from({ length: 5 }, (_, i) => ({
              key: `task${i + 1}`,
              action: "task.create",
              data: {
                title: `${name} task ${i + 1}`,
                projectId: "$project",
                categoryId: String(category!._id),
              },
            })),
          ],
        });
    } else
      content =
        "Use workspace-auto, workspace-ask, workspace-read or workspace-clarify for this local fixture.";
    const message = {
      role: "assistant",
      content,
      ...(calls ? { tool_calls: calls } : {}),
    };
    if (!body.stream) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          id: randomUUID(),
          choices: [
            { index: 0, message, finish_reason: calls ? "tool_calls" : "stop" },
          ],
        }),
      );
      return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const delta = calls
      ? {
          role: "assistant",
          tool_calls: calls.map((call, index) => ({ ...call, index })),
        }
      : { role: "assistant", content };
    res.write(
      `data: ${JSON.stringify({ id: randomUUID(), choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`,
    );
    res.write(
      `data: ${JSON.stringify({ id: randomUUID(), choices: [{ index: 0, delta: {}, finish_reason: calls ? "tool_calls" : "stop" }] })}\n\n`,
    );
    res.end("data: [DONE]\n\n");
  } catch {
    res.writeHead(500);
    res.end("Fixture failed");
  }
});
await new Promise<void>((resolve) =>
  provider.listen(4012, "127.0.0.1", resolve),
);
const server = http.createServer(app);
await new Promise<void>((resolve) => server.listen(4011, "127.0.0.1", resolve));
writeFileSync(
  metadataPath,
  JSON.stringify({
    baseUrl: "http://127.0.0.1:4011",
    user: primary.user,
    token: primary.token,
    foreignToken: foreign.token,
    taskId: String(task._id),
    retry,
    cancelled,
  }),
);
console.log(
  `Workspace browser fixture ready on 4011; disposable database ${dbName}`,
);
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  server.closeAllConnections();
  provider.closeAllConnections();
  await Promise.all([
    new Promise<void>((resolve) => server.close(() => resolve())),
    new Promise<void>((resolve) => provider.close(() => resolve())),
  ]);
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  unlinkSync(metadataPath);
  process.exit(0);
}
process.on("SIGTERM", () => void stop());
process.on("SIGINT", () => void stop());
