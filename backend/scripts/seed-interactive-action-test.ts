import http from "node:http";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import mongoose from "mongoose";

const PORT = 4011;
const HOST = "127.0.0.1";
const SEED_METADATA_PATH = "/tmp/orbit_ui_action_live_seed.json";
const DEFAULT_TEST_CREDENTIAL = "Orbit-Local-Playwright-Only-Pass#2026";
const DB_PREFIX = "orbit_ui_actions_test_";

function validateLoopbackUri(uri: string | undefined): string {
  if (
    !uri ||
    !/^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(uri.trim())
  ) {
    throw new Error(
      "ORBIT_MCP_TEST_MONGO_URI must point to a loopback MongoDB instance (127.0.0.1 or localhost).",
    );
  }
  return uri.trim();
}

function buildDbName(): string {
  const dbName = `${DB_PREFIX}${process.pid}_${Date.now()}`;
  if (!dbName.startsWith(DB_PREFIX)) {
    throw new Error(`Invalid disposable database name: ${dbName}`);
  }
  return dbName;
}

function configureIsolatedEnv(mongoUri: string, dbName: string): void {
  // Configure isolated server environment before importing app/config modules.
  process.env.PORT = String(PORT);
  process.env.HOST = HOST;
  process.env.MONGO_URI = mongoUri;
  process.env.MONGO_NAME = dbName;
  process.env.ALLOWED_ORIGINS =
    "http://127.0.0.1:5000,http://localhost:5000,http://127.0.0.1:5011,http://localhost:5011";
  process.env.JWT_SECRET =
    process.env.JWT_SECRET || "orbit-ui-actions-test-jwt-secret-only";
  process.env.JWT_REFRESH_SECRET =
    process.env.JWT_REFRESH_SECRET ||
    "orbit-ui-actions-test-refresh-secret-only";
  process.env.JWT_ACCESS_EXPIRES_IN = "1h";
  process.env.JWT_REFRESH_EXPIRES_IN = "7d";
  process.env.SALT_ROUNDS = "10";
  process.env.A2UI_TASK_PROPOSALS_ENABLED = "true";
  process.env.A2UI_COMPOSITION_ENABLED = "true";
  process.env.A2UI_INTERACTIVE_ENABLED =
    process.env.A2UI_INTERACTIVE_ENABLED ?? "true";
  process.env.A2UI_FORMS_ENABLED = process.env.A2UI_FORMS_ENABLED ?? "false";
  process.env.CHAT_BLOCK_MESSAGES_ENABLED =
    process.env.CHAT_BLOCK_MESSAGES_ENABLED ?? "false";
  process.env.A2UI_PROGRESSIVE_ENABLED =
    process.env.A2UI_PROGRESSIVE_ENABLED ?? "false";
  process.env.A2UI_SURFACE_UPDATES_ENABLED =
    process.env.A2UI_SURFACE_UPDATES_ENABLED ?? "false";

  if (process.env.ORBIT_REPLY_PROVIDER_FIXTURE === "true") {
    process.env.AI_BASE_URL = "http://127.0.0.1:4012/v1";
    process.env.AI_API_KEY = "orbit-local-fixture-only";
    process.env.AI_MODEL_NAME = "orbit-local-fixture";
  }
}

function registerGracefulShutdown(server: http.Server, dbName: string): void {
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Shutting down interactive action test server (${signal})...`);
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    if (mongoose.connection.readyState !== 0 && dbName.startsWith(DB_PREFIX)) {
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    }
    try {
      unlinkSync(SEED_METADATA_PATH);
    } catch {
      // ignore if already removed
    }
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

async function runServe(): Promise<void> {
  const mongoUri = validateLoopbackUri(process.env.ORBIT_MCP_TEST_MONGO_URI);
  const dbName = buildDbName();
  configureIsolatedEnv(mongoUri, dbName);

  const [
    { default: app, ensureAppReady },
    { authService },
    { default: Category },
    { default: Task },
    { default: Stat },
    { default: Conversation },
    { default: ChatTurn },
    { default: TaskProposal },
    { McpWriteReceipt },
    { interactiveUiService },
    { formUiService },
    { UI_INTERACTIVE_CATALOG_ID },
    { UI_COMPOSITION_CATALOG_ID },
  ] = await Promise.all([
    import("../app.js"),
    import("../services/authService.js"),
    import("../models/Category.js"),
    import("../models/Task.js"),
    import("../models/Stat.js"),
    import("../models/Conversation.js"),
    import("../models/ChatTurn.js"),
    import("../models/A2UI/TaskProposal.js"),
    import("../repositories/taskCommandRepository.js"),
    import("../services/A2UI/interactiveUiService.js"),
    import("../services/A2UI/formUiService.js"),
    import("../types/A2UI/IUiAction.js"),
    import("../types/A2UI/IUiSurface.js"),
  ]);

  await mongoose.connect(mongoUri, { dbName });
  await Promise.all([
    Category.init(),
    Task.init(),
    Stat.init(),
    Conversation.init(),
    ChatTurn.init(),
    TaskProposal.init(),
    McpWriteReceipt.init(),
  ]);
  await ensureAppReady();

  const credential =
    process.env.ORBIT_UI_ACTION_TEST_SECRET || DEFAULT_TEST_CREDENTIAL;
  const runSuffix = `${process.pid}_${Date.now()}`;
  const primaryEmail = `ui-action-primary-${runSuffix}@orbit.test`;
  const foreignEmail = `ui-action-foreign-${runSuffix}@orbit.test`;

  const [{ user: primaryUser }, { user: foreignUser }] = await Promise.all([
    authService.register({
      name: "Primary Interactive Tester",
      email: primaryEmail,
      password: credential,
    }),
    authService.register({
      name: "Foreign Interactive Tester",
      email: foreignEmail,
      password: credential,
    }),
  ]);

  let primaryCategory = await Category.findOne({
    userId: primaryUser._id,
    name: "Uncategorized",
  });
  if (!primaryCategory) {
    primaryCategory = await Category.create({
      userId: primaryUser._id,
      name: "Uncategorized",
    });
  }
  let foreignCategory = await Category.findOne({
    userId: foreignUser._id,
    name: "Uncategorized",
  });
  if (!foreignCategory) {
    foreignCategory = await Category.create({
      userId: foreignUser._id,
      name: "Uncategorized",
    });
  }

  const todayDue = new Date();
  todayDue.setHours(18, 0, 0, 0);

  const [
    inProgressTask,
    pendingTask,
    alreadyCompletedTask,
    retryTask,
    staleTask,
    switchTaskA,
    switchTaskB,
    blockTwoTask,
    foreignTask,
    progressiveFormTask,
  ] = await Task.create([
    {
      title: "Chuẩn bị slide demo",
      description: "Task in-progress ready for A2UI completion",
      status: "in-progress",
      priority: "High",
      categoryId: primaryCategory._id,
      dueDate: todayDue,
    },
    {
      title: "Dọn dẹp tài liệu",
      description: "Pending task cannot jump directly to completed",
      status: "pending",
      priority: "Medium",
      categoryId: primaryCategory._id,
      dueDate: todayDue,
    },
    {
      title: "Gửi biên bản họp",
      description: "Already completed task",
      status: "completed",
      priority: "Low",
      categoryId: primaryCategory._id,
      completedAt: new Date(Date.now() - 60_000),
      dueDate: todayDue,
    },
    {
      title: "Kiểm tra bản build cuối",
      description: "In-progress task for dropped response + retry scenario",
      status: "in-progress",
      priority: "High",
      categoryId: primaryCategory._id,
      dueDate: todayDue,
    },
    {
      title: "Đổi trạng thái từ tab khác",
      description: "Task becomes stale before user clicks Button",
      status: "in-progress",
      priority: "Medium",
      categoryId: primaryCategory._id,
      dueDate: todayDue,
    },
    {
      title: "Nhiệm vụ hội thoại A",
      description: "In-flight switch test task A",
      status: "in-progress",
      priority: "Medium",
      categoryId: primaryCategory._id,
    },
    {
      title: "Nhiệm vụ hội thoại B",
      description: "Isolated target conversation B task",
      status: "in-progress",
      priority: "Medium",
      categoryId: primaryCategory._id,
    },
    {
      title: "Block second-surface task",
      description: "Owned in-progress task inside block reply",
      status: "in-progress",
      priority: "High",
      categoryId: primaryCategory._id,
      dueDate: todayDue,
    },
    {
      title: "Foreign user private task",
      description: "Owned strictly by foreignUser",
      status: "in-progress",
      priority: "High",
      categoryId: foreignCategory._id,
    },
    {
      title: "Original",
      description: "Live progressive surface-update editable task",
      status: "pending",
      priority: "Medium",
      categoryId: primaryCategory._id,
    },
  ]);

  await Stat.create({
    userId: primaryUser._id,
    totalTasks: 8,
    completedTasks: 1,
    inProgressTasks: 6,
    pendingTasks: 1,
    givenUpTasks: 0,
    dailyStats: [],
  });

  async function seedInteractiveConversation(params: {
    title: string;
    prompt: string;
    companionText: string;
    cards: Array<{
      id: string;
      title: string;
      subtitle: string;
      summary: string;
      buttonLabel: string;
      actionKey: string;
      taskId: string;
    }>;
    forceUncheckedBinding?: boolean;
  }) {
    const conversationId = randomUUID();
    const turnId = randomUUID();
    await Conversation.create({
      _id: conversationId,
      userId: primaryUser._id,
      title: params.title,
      sequence: 1,
      mode: "auto",
    });

    const spec = {
      fallbackText: `${params.companionText} (${params.cards.map((c) => c.title).join(", ")})`,
      components: [
        {
          id: "root",
          component: "Column" as const,
          gap: "sm" as const,
          children: params.cards.map((c) => `card_${c.id}`),
        },
        ...params.cards.flatMap((c) => [
          {
            id: `card_${c.id}`,
            component: "Card" as const,
            title: c.title,
            subtitle: c.subtitle,
            tone: "accent" as const,
            children: [`txt_${c.id}`, `btn_${c.id}`],
          },
          {
            id: `txt_${c.id}`,
            component: "Text" as const,
            value: { literal: c.summary },
            emphasis: "normal" as const,
          },
          {
            id: `btn_${c.id}`,
            component: "Button" as const,
            label: c.buttonLabel,
            actionKey: c.actionKey,
          },
        ]),
      ],
      displayData: {},
      actions: Object.fromEntries(
        params.cards.map((c) => [
          c.actionKey,
          { name: "task.complete" as const, taskId: c.taskId },
        ]),
      ),
    };

    const stored = params.forceUncheckedBinding
      ? {
          catalogId: UI_INTERACTIVE_CATALOG_ID,
          surfaceId: randomUUID(),
          spec,
          actionBindings: params.cards.map((c) => ({
            id: randomUUID(),
            key: c.actionKey,
            name: "task.complete" as const,
            taskId: c.taskId,
          })),
        }
      : await interactiveUiService.prepare(spec, primaryUser);

    await ChatTurn.create({
      _id: turnId,
      conversationId,
      userId: primaryUser._id,
      requestId: randomUUID(),
      executionToken: randomUUID(),
      sequence: 1,
      status: "completed",
      userInput: params.prompt,
      response: params.companionText,
      mode: "auto",
      uiSurface: stored,
      expiresAt: new Date(Date.now() + 60_000),
    });

    return {
      conversationId,
      turnId,
      surfaceId: stored.surfaceId,
      bindings: stored.actionBindings,
    };
  }

  async function seedBlockConversations() {
    const readonlySurface = {
      catalogId: UI_COMPOSITION_CATALOG_ID,
      surfaceId: randomUUID(),
      spec: {
        fallbackText: "Study Schedule Fallback",
        components: [
          {
            id: "root",
            component: "Card" as const,
            title: "Weekly Block Summary",
            children: ["summaryText"],
          },
          {
            id: "summaryText",
            component: "Text" as const,
            value: { literal: "Two sessions scheduled this week." },
            emphasis: "normal" as const,
          },
        ],
        displayData: {},
      },
    };

    const interactiveSecond = await interactiveUiService.prepare(
      {
        fallbackText: "Complete second block task",
        components: [
          {
            id: "root",
            component: "Card",
            title: "Block second-surface task",
            subtitle: "In progress",
            tone: "accent",
            children: ["btnSecond"],
          },
          {
            id: "btnSecond",
            component: "Button",
            label: "Complete block task",
            actionKey: "finishBlockTask",
          },
        ],
        displayData: {},
        actions: {
          finishBlockTask: {
            name: "task.complete",
            taskId: String(blockTwoTask._id),
          },
        },
      },
      primaryUser,
    );

    const convTwoSurfacesId = randomUUID();
    const turnTwoSurfacesId = randomUUID();
    await Conversation.create({
      _id: convTwoSurfacesId,
      userId: primaryUser._id,
      title: "08 Blocks Two Surfaces",
      sequence: 1,
      mode: "auto",
    });
    await ChatTurn.create({
      _id: turnTwoSurfacesId,
      conversationId: convTwoSurfacesId,
      userId: primaryUser._id,
      requestId: randomUUID(),
      executionToken: randomUUID(),
      sequence: 1,
      status: "completed",
      userInput: "Show block summary and task action",
      response: "Block overview",
      mode: "auto",
      reply: {
        version: 1,
        blocks: [
          { id: "blk-1", kind: "text", text: "Block intro paragraph" },
          { id: "blk-2", kind: "ui", surface: readonlySurface },
          { id: "blk-3", kind: "text", text: "Middle transition text" },
          { id: "blk-4", kind: "ui", surface: interactiveSecond },
          { id: "blk-5", kind: "text", text: "Block closing note" },
        ],
      },
      expiresAt: new Date(Date.now() + 60_000),
    });

    // Conversation 09: One malformed/missing-proposal UI block beside valid sibling blocks
    const convMalformedId = randomUUID();
    const turnMalformedId = randomUUID();
    await Conversation.create({
      _id: convMalformedId,
      userId: primaryUser._id,
      title: "09 Blocks Fallback",
      sequence: 1,
      mode: "auto",
    });
    await ChatTurn.create({
      _id: turnMalformedId,
      conversationId: convMalformedId,
      userId: primaryUser._id,
      requestId: randomUUID(),
      executionToken: randomUUID(),
      sequence: 1,
      status: "completed",
      userInput: "Test local block fallback",
      response: "Fallback test",
      mode: "auto",
      reply: {
        version: 1,
        blocks: [
          { id: "mf-1", kind: "text", text: "Sibling text before fallback" },
          {
            id: "mf-2",
            kind: "ui",
            proposalId: randomUUID(),
            surface: {
              catalogId: UI_COMPOSITION_CATALOG_ID,
              surfaceId: randomUUID(),
              spec: {
                fallbackText: "Missing proposal safe fallback text",
                components: [{ id: "root", component: "TaskProposalForm" }],
                displayData: {},
              },
            },
          },
          {
            id: "mf-3",
            kind: "ui",
            surface: {
              ...readonlySurface,
              surfaceId: randomUUID(),
            },
          },
        ],
      },
      expiresAt: new Date(Date.now() + 60_000),
    });

    // Conversation 10: Composed proposal block inside multi-block reply
    const convProposalId = randomUUID();
    const turnProposalId = randomUUID();
    const proposalId = randomUUID();
    const proposalItemId = randomUUID();
    await Conversation.create({
      _id: convProposalId,
      userId: primaryUser._id,
      title: "10 Blocks Proposal",
      sequence: 1,
      mode: "ask",
    });
    await TaskProposal.create({
      userId: primaryUser._id,
      conversationId: convProposalId,
      turnId: turnProposalId,
      proposalId,
      revision: 1,
      status: "draft",
      protocolVersion: "v0.9",
      catalogId: "urn:orbit:a2ui:task-proposals:v1",
      items: [
        {
          id: proposalItemId,
          title: "Proposed block task",
          priority: "High",
          categoryId: String(primaryCategory!._id),
        },
      ],
      selectedItemIds: [proposalItemId],
      createdTasks: [],
    });
    await ChatTurn.create({
      _id: turnProposalId,
      conversationId: convProposalId,
      userId: primaryUser._id,
      requestId: randomUUID(),
      executionToken: randomUUID(),
      sequence: 1,
      status: "completed",
      userInput: "Propose a task inside block reply",
      response: "Proposal block",
      mode: "ask",
      proposalId,
      reply: {
        version: 1,
        blocks: [
          { id: "pr-1", kind: "text", text: "Proposal intro block" },
          {
            id: "pr-2",
            kind: "ui",
            proposalId,
            surface: {
              catalogId: UI_COMPOSITION_CATALOG_ID,
              surfaceId: randomUUID(),
              spec: {
                fallbackText: "Review proposed block task",
                components: [
                  {
                    id: "root",
                    component: "Column",
                    gap: "sm",
                    children: ["form"],
                  },
                  { id: "form", component: "TaskProposalForm" },
                ],
                displayData: {},
              },
            },
          },
        ],
      },
      expiresAt: new Date(Date.now() + 60_000),
    });

    // Conversation 11: Paginated conversation (52 turns, turn #1 is a multi-block reply)
    const convPaginatedId = randomUUID();
    await Conversation.create({
      _id: convPaginatedId,
      userId: primaryUser._id,
      title: "11 Blocks Paginated",
      sequence: 52,
      mode: "auto",
    });
    const paginatedTurns = Array.from({ length: 52 }, (_, idx) => {
      const seq = idx + 1;
      return {
        _id: randomUUID(),
        conversationId: convPaginatedId,
        userId: primaryUser._id,
        requestId: randomUUID(),
        executionToken: randomUUID(),
        sequence: seq,
        status: "completed",
        userInput: `Turn ${seq}`,
        response: seq === 1 ? "Paginated block intro" : `Reply ${seq}`,
        mode: "auto",
        ...(seq === 1
          ? {
              reply: {
                version: 1,
                blocks: [
                  {
                    id: "pg-1",
                    kind: "text",
                    text: "Earliest page block intro",
                  },
                  {
                    id: "pg-2",
                    kind: "ui",
                    surface: {
                      ...readonlySurface,
                      surfaceId: randomUUID(),
                    },
                  },
                  {
                    id: "pg-3",
                    kind: "text",
                    text: "Earliest page block outro",
                  },
                ],
              },
            }
          : {}),
        expiresAt: new Date(Date.now() + 60_000),
      };
    });
    await ChatTurn.insertMany(paginatedTurns);

    return {
      blocksTwoSurfaces: {
        conversationId: convTwoSurfacesId,
        turnId: turnTwoSurfacesId,
        surfaceId: interactiveSecond.surfaceId,
        bindings: interactiveSecond.actionBindings,
      },
      blocksMalformed: {
        conversationId: convMalformedId,
        turnId: turnMalformedId,
        surfaceId: readonlySurface.surfaceId,
        bindings: [],
      },
      blocksProposal: {
        conversationId: convProposalId,
        turnId: turnProposalId,
        surfaceId: proposalId,
        bindings: [],
      },
      blocksPaginated: {
        conversationId: convPaginatedId,
        turnId: paginatedTurns[0]._id,
        surfaceId: "",
        bindings: [],
      },
    };
  }

  async function seedFormConversations() {
    if (process.env.A2UI_FORMS_ENABLED !== "true") {
      return {
        tasks: {} as Record<string, string>,
        conversations: {} as Record<string, unknown>,
      };
    }

    const primaryCatId = primaryCategory!._id;
    const foreignCatId = foreignCategory!._id;
    const [
      editTask,
      staleFormTask,
      retryFormTask,
      consecutiveFormTask,
      handoffFormTask,
      blockCompleteTask,
      previewAlpha,
      previewBeta,
      previewGamma,
      previewForeign,
    ] = await Task.create([
      {
        title: "Form edit target",
        priority: "Medium",
        status: "pending",
        categoryId: primaryCatId,
      },
      {
        title: "Stale form target",
        priority: "Low",
        status: "pending",
        categoryId: primaryCatId,
      },
      {
        title: "Form retry target",
        priority: "Low",
        status: "pending",
        categoryId: primaryCatId,
      },
      {
        title: "Form consecutive target",
        priority: "Medium",
        status: "pending",
        categoryId: primaryCatId,
      },
      {
        title: "Form handoff target",
        priority: "Low",
        status: "pending",
        categoryId: primaryCatId,
      },
      {
        title: "Form block v1 complete target",
        priority: "Medium",
        status: "in-progress",
        categoryId: primaryCatId,
      },
      {
        title: "Preview Alpha task",
        priority: "High",
        status: "pending",
        categoryId: primaryCatId,
      },
      {
        title: "Preview Beta task",
        priority: "Low",
        status: "completed",
        categoryId: primaryCatId,
      },
      {
        title: "Preview Gamma task",
        priority: "Medium",
        status: "given-up",
        categoryId: primaryCatId,
      },
      {
        title: "Preview Foreign matching task",
        priority: "High",
        status: "pending",
        categoryId: foreignCatId,
      },
    ]);

    const saveSimpleFormConv = async (
      title: string,
      prompt: string,
      surface: Awaited<ReturnType<typeof formUiService.prepare>>,
    ) => {
      const convId = randomUUID();
      const turnId = randomUUID();
      await Conversation.create({
        _id: convId,
        userId: primaryUser._id,
        title,
        sequence: 1,
      });
      await ChatTurn.create({
        _id: turnId,
        conversationId: convId,
        userId: primaryUser._id,
        requestId: randomUUID(),
        executionToken: randomUUID(),
        sequence: 1,
        status: "completed",
        userInput: prompt,
        response: surface.spec.fallbackText,
        mode: "auto",
        interactions: [],
        reply: {
          version: 1,
          blocks: [{ id: "form-block-1", kind: "ui", surface }],
        },
        messages: [],
        activities: [],
        expiresAt: new Date(Date.now() + 60_000),
      });
      return {
        conversationId: convId,
        turnId,
        surfaceId: surface.surfaceId,
        bindings: surface.actionBindings,
      };
    };

    const editSurface = await formUiService.prepare(
      {
        fallbackText: "Edit task form",
        components: [
          {
            id: "root",
            component: "Card",
            title: "Edit task",
            subtitle: "Form edit target",
            tone: "accent",
            children: ["titleInput", "prioritySelect", "saveBtn"],
          },
          {
            id: "titleInput",
            component: "Input",
            label: "Task title",
            formKey: "edit",
            fieldKey: "taskTitle",
          },
          {
            id: "prioritySelect",
            component: "Select",
            label: "Priority",
            formKey: "edit",
            fieldKey: "taskPriority",
          },
          {
            id: "saveBtn",
            component: "Button",
            label: "Save changes",
            actionKey: "saveEdit",
          },
        ],
        displayData: {},
        forms: {
          edit: {
            purpose: "task.edit",
            fields: { title: "taskTitle", priority: "taskPriority" },
          },
        },
        actions: {
          saveEdit: {
            name: "task.update",
            taskId: String(editTask._id),
            formKey: "edit",
          },
        },
      },
      primaryUser,
    );

    const staleSurface = await formUiService.prepare(
      {
        fallbackText: "Stale edit form",
        components: [
          {
            id: "root",
            component: "Card",
            title: "Edit stale task",
            children: ["titleInput", "prioritySelect", "saveBtn"],
          },
          {
            id: "titleInput",
            component: "Input",
            label: "Task title",
            formKey: "staleEdit",
            fieldKey: "taskTitle",
          },
          {
            id: "prioritySelect",
            component: "Select",
            label: "Priority",
            formKey: "staleEdit",
            fieldKey: "taskPriority",
          },
          {
            id: "saveBtn",
            component: "Button",
            label: "Save changes",
            actionKey: "saveStale",
          },
        ],
        displayData: {},
        forms: {
          staleEdit: {
            purpose: "task.edit",
            fields: { title: "taskTitle", priority: "taskPriority" },
          },
        },
        actions: {
          saveStale: {
            name: "task.update",
            taskId: String(staleFormTask._id),
            formKey: "staleEdit",
          },
        },
      },
      primaryUser,
    );

    const previewSurface = await formUiService.prepare(
      {
        fallbackText: "Preview tasks form",
        components: [
          {
            id: "root",
            component: "Column",
            gap: "sm",
            children: ["q", "st", "lim", "findBtn", "tbl"],
          },
          {
            id: "q",
            component: "Input",
            label: "Search tasks",
            formKey: "find",
            fieldKey: "q",
          },
          {
            id: "st",
            component: "Select",
            label: "Status",
            formKey: "find",
            fieldKey: "st",
          },
          {
            id: "lim",
            component: "Slider",
            label: "Max results",
            formKey: "find",
            fieldKey: "lim",
          },
          {
            id: "findBtn",
            component: "Button",
            label: "Find tasks",
            actionKey: "runFind",
          },
          {
            id: "tbl",
            component: "Table",
            columns: [
              { key: "title", label: "Title" },
              { key: "status", label: "Status" },
              { key: "priority", label: "Priority" },
            ],
            rowsPath: "/results/matches",
          },
        ],
        displayData: {},
        forms: {
          find: {
            purpose: "tasks.preview",
            fields: { search: "q", status: "st", limit: "lim" },
          },
        },
        actions: {
          runFind: {
            name: "tasks.preview",
            formKey: "find",
            resultKey: "matches",
          },
        },
      },
      primaryUser,
    );

    const dualSurface = await formUiService.prepare(
      {
        fallbackText: "Edit and preview forms",
        components: [
          {
            id: "root",
            component: "Column",
            gap: "md",
            children: ["editCard", "previewCard"],
          },
          {
            id: "editCard",
            component: "Card",
            title: "Quick edit",
            children: ["eTitle", "ePriority", "eSave"],
          },
          {
            id: "eTitle",
            component: "Input",
            label: "Edit title",
            formKey: "quickEdit",
            fieldKey: "taskTitle",
          },
          {
            id: "ePriority",
            component: "Select",
            label: "Edit priority",
            formKey: "quickEdit",
            fieldKey: "taskPriority",
          },
          {
            id: "eSave",
            component: "Button",
            label: "Update task",
            actionKey: "doEdit",
          },
          {
            id: "previewCard",
            component: "Card",
            title: "Live search",
            children: ["pSearch", "pStatus", "pLimit", "pBtn", "pTbl"],
          },
          {
            id: "pSearch",
            component: "Input",
            label: "Filter text",
            formKey: "quickPreview",
            fieldKey: "q",
          },
          {
            id: "pStatus",
            component: "Select",
            label: "Filter status",
            formKey: "quickPreview",
            fieldKey: "st",
          },
          {
            id: "pLimit",
            component: "Slider",
            label: "Filter limit",
            formKey: "quickPreview",
            fieldKey: "lim",
          },
          {
            id: "pBtn",
            component: "Button",
            label: "Preview matching",
            actionKey: "doPreview",
          },
          {
            id: "pTbl",
            component: "Table",
            columns: [{ key: "title", label: "Title" }],
            rowsPath: "/results/quickRows",
          },
        ],
        displayData: {},
        forms: {
          quickEdit: {
            purpose: "task.edit",
            fields: { title: "taskTitle", priority: "taskPriority" },
          },
          quickPreview: {
            purpose: "tasks.preview",
            fields: { search: "q", status: "st", limit: "lim" },
          },
        },
        actions: {
          doEdit: {
            name: "task.update",
            taskId: String(editTask._id),
            formKey: "quickEdit",
          },
          doPreview: {
            name: "tasks.preview",
            formKey: "quickPreview",
            resultKey: "quickRows",
          },
        },
      },
      primaryUser,
    );

    const buildEditSurface = (taskId: string, cardTitle: string) =>
      formUiService.prepare(
        {
          fallbackText: cardTitle,
          components: [
            {
              id: "root",
              component: "Card",
              title: cardTitle,
              children: ["titleInput", "prioritySelect", "saveBtn"],
            },
            {
              id: "titleInput",
              component: "Input",
              label: "Task title",
              formKey: "edit",
              fieldKey: "taskTitle",
            },
            {
              id: "prioritySelect",
              component: "Select",
              label: "Priority",
              formKey: "edit",
              fieldKey: "taskPriority",
            },
            {
              id: "saveBtn",
              component: "Button",
              label: "Save changes",
              actionKey: "saveEdit",
            },
          ],
          displayData: {},
          forms: {
            edit: {
              purpose: "task.edit",
              fields: { title: "taskTitle", priority: "taskPriority" },
            },
          },
          actions: {
            saveEdit: {
              name: "task.update",
              taskId,
              formKey: "edit",
            },
          },
        },
        primaryUser,
      );

    const [retrySurface, consecutiveSurface, handoffSurface, blockEditSurface] =
      await Promise.all([
        buildEditSurface(String(retryFormTask._id), "Retry task edit"),
        buildEditSurface(
          String(consecutiveFormTask._id),
          "Consecutive task edit",
        ),
        buildEditSurface(String(handoffFormTask._id), "Handoff task edit"),
        buildEditSurface(String(editTask._id), "Block form edit"),
      ]);

    const blockV1CompleteSurface = await interactiveUiService.prepare(
      {
        fallbackText: "Complete block v1 task",
        components: [
          {
            id: "root",
            component: "Card",
            title: "Coexisting v1 action",
            children: ["doneBtn"],
          },
          {
            id: "doneBtn",
            component: "Button",
            label: "Complete v1 sibling",
            actionKey: "completeSibling",
          },
        ],
        displayData: {},
        actions: {
          completeSibling: {
            name: "task.complete",
            taskId: String(blockCompleteTask._id),
          },
        },
      },
      primaryUser,
    );

    const blockMixedConvId = randomUUID();
    const blockMixedTurnId = randomUUID();
    await Conversation.create({
      _id: blockMixedConvId,
      userId: primaryUser._id,
      title: "19 Forms Block Reply",
      sequence: 1,
    });
    await ChatTurn.create({
      _id: blockMixedTurnId,
      conversationId: blockMixedConvId,
      userId: primaryUser._id,
      requestId: randomUUID(),
      executionToken: randomUUID(),
      sequence: 1,
      status: "completed",
      userInput: "Mixed blocks",
      response: "Mixed blocks",
      mode: "auto",
      interactions: [],
      reply: {
        version: 1,
        blocks: [
          { id: "mx-1", kind: "text", text: "Mixed block intro" },
          { id: "mx-2", kind: "ui", surface: blockEditSurface },
          { id: "mx-3", kind: "ui", surface: blockV1CompleteSurface },
        ],
      },
      messages: [],
      activities: [],
      expiresAt: new Date(Date.now() + 60_000),
    });

    const [
      formEdit,
      formStale,
      formPreview,
      formDual,
      formRetry,
      formConsecutive,
      formHandoff,
    ] = await Promise.all([
      saveSimpleFormConv("12 Forms Edit", "Edit task", editSurface),
      saveSimpleFormConv("13 Forms Stale Conflict", "Stale task", staleSurface),
      saveSimpleFormConv("14 Forms Preview", "Find tasks", previewSurface),
      saveSimpleFormConv("15 Forms Dual", "Edit and search", dualSurface),
      saveSimpleFormConv("16 Forms Retry", "Retry edit", retrySurface),
      saveSimpleFormConv(
        "17 Forms Consecutive",
        "Consecutive edit",
        consecutiveSurface,
      ),
      saveSimpleFormConv("18 Forms Handoff", "Handoff edit", handoffSurface),
    ]);

    return {
      tasks: {
        formEditTaskId: String(editTask._id),
        formStaleTaskId: String(staleFormTask._id),
        formRetryTaskId: String(retryFormTask._id),
        formConsecutiveTaskId: String(consecutiveFormTask._id),
        formHandoffTaskId: String(handoffFormTask._id),
        formBlockCompleteTaskId: String(blockCompleteTask._id),
        previewAlphaId: String(previewAlpha._id),
        previewBetaId: String(previewBeta._id),
        previewGammaId: String(previewGamma._id),
        previewForeignId: String(previewForeign._id),
      },
      conversations: {
        formEdit,
        formStale,
        formPreview,
        formDual,
        formRetry,
        formConsecutive,
        formHandoff,
        formBlockMixed: {
          conversationId: blockMixedConvId,
          turnId: blockMixedTurnId,
          surfaceId: blockEditSurface.surfaceId,
          bindings: blockEditSurface.actionBindings,
        },
      },
    };
  }

  const allConvs = await Promise.all([
    seedInteractiveConversation({
      title: "01 Complete Slide",
      prompt: "Show slide demo task so I can complete it",
      companionText: "Tap the button below when your demo slides are ready.",
      cards: [
        {
          id: "slide",
          title: "Chuẩn bị slide demo",
          subtitle: "In progress",
          summary: "Complete this task when the presentation is finished.",
          buttonLabel: "Complete slide deck",
          actionKey: "completeSlide",
          taskId: String(inProgressTask._id),
        },
      ],
    }),
    seedInteractiveConversation({
      title: "02 Pending & Done",
      prompt: "Show already completed and pending tasks",
      companionText: "Only in-progress tasks can be completed.",
      cards: [
        {
          id: "done",
          title: "Gửi biên bản họp",
          subtitle: "Completed",
          summary: "This task is already done.",
          buttonLabel: "Already done",
          actionKey: "completeDone",
          taskId: String(alreadyCompletedTask._id),
        },
        {
          id: "pending",
          title: "Dọn dẹp tài liệu",
          subtitle: "Pending",
          summary: "Pending tasks must be started before completion.",
          buttonLabel: "Unavailable pending",
          actionKey: "completePending",
          taskId: String(pendingTask._id),
        },
      ],
    }),
    seedInteractiveConversation({
      title: "03 Dropped Retry",
      prompt: "Show build check task",
      companionText: "Complete build verification when done.",
      cards: [
        {
          id: "build",
          title: "Kiểm tra bản build cuối",
          subtitle: "In progress",
          summary: "Click when final build check passes.",
          buttonLabel: "Complete build check",
          actionKey: "completeBuild",
          taskId: String(retryTask._id),
        },
      ],
    }),
    seedInteractiveConversation({
      title: "04 Stale Task",
      prompt: "Show stale task scenario",
      companionText: "Complete when done.",
      cards: [
        {
          id: "stale",
          title: "Đổi trạng thái từ tab khác",
          subtitle: "In progress",
          summary: "Ready until external update occurs.",
          buttonLabel: "Complete stale task",
          actionKey: "completeStale",
          taskId: String(staleTask._id),
        },
      ],
    }),
    seedInteractiveConversation({
      title: "05 Foreign Target",
      prompt: "Forged foreign task target",
      companionText: "Forged foreign surface.",
      forceUncheckedBinding: true,
      cards: [
        {
          id: "foreign",
          title: "Foreign user private task",
          subtitle: "Blocked",
          summary: "Server must reject cross-user task actions.",
          buttonLabel: "Attempt foreign complete",
          actionKey: "completeForeign",
          taskId: String(foreignTask._id),
        },
      ],
    }),
    seedInteractiveConversation({
      title: "06 Switch Source A",
      prompt: "Conversation A",
      companionText: "Task card inside Conversation A.",
      cards: [
        {
          id: "swA",
          title: "Nhiệm vụ hội thoại A",
          subtitle: "In progress",
          summary: "Conversation A action.",
          buttonLabel: "Complete task A",
          actionKey: "completeA",
          taskId: String(switchTaskA._id),
        },
      ],
    }),
    seedInteractiveConversation({
      title: "07 Switch Target B",
      prompt: "Conversation B",
      companionText: "Task card inside Conversation B.",
      cards: [
        {
          id: "swB",
          title: "Nhiệm vụ hội thoại B",
          subtitle: "In progress",
          summary: "Conversation B action.",
          buttonLabel: "Complete task B",
          actionKey: "completeB",
          taskId: String(switchTaskB._id),
        },
      ],
    }),
    seedBlockConversations(),
    seedFormConversations(),
  ]);
  const formSeeded = allConvs[allConvs.length - 1] as Awaited<
    ReturnType<typeof seedFormConversations>
  >;
  const [
    convComplete,
    convStates,
    convRetry,
    convStale,
    convForeign,
    convSwitchA,
    convSwitchB,
    blockConvs,
  ] = allConvs;

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(PORT, HOST, () => resolve());
  });

  const seedMetadata = {
    baseUrl: `http://${HOST}:${PORT}`,
    dbName,
    users: {
      primary: { id: String(primaryUser._id), email: primaryEmail },
      foreign: { id: String(foreignUser._id), email: foreignEmail },
    },
    categories: {
      primaryId: String(primaryCategory._id),
      foreignId: String(foreignCategory._id),
    },
    tasks: {
      inProgressId: String(inProgressTask._id),
      pendingId: String(pendingTask._id),
      alreadyCompletedId: String(alreadyCompletedTask._id),
      retryId: String(retryTask._id),
      staleId: String(staleTask._id),
      switchAId: String(switchTaskA._id),
      switchBId: String(switchTaskB._id),
      blockTwoTaskId: String(blockTwoTask._id),
      foreignId: String(foreignTask._id),
      progressiveFormId: String(progressiveFormTask._id),
      ...formSeeded.tasks,
    },
    conversations: {
      complete: convComplete,
      states: convStates,
      retry: convRetry,
      stale: convStale,
      foreign: convForeign,
      switchA: convSwitchA,
      switchB: convSwitchB,
      ...blockConvs,
      ...formSeeded.conversations,
    },
  };

  writeFileSync(SEED_METADATA_PATH, JSON.stringify(seedMetadata, null, 2));
  console.log(JSON.stringify(seedMetadata));
  registerGracefulShutdown(server, dbName);
}

async function runResume(): Promise<void> {
  const mongoUri = validateLoopbackUri(process.env.ORBIT_MCP_TEST_MONGO_URI);
  if (!existsSync(SEED_METADATA_PATH)) {
    throw new Error(
      `Missing seed metadata file at ${SEED_METADATA_PATH}; run serve first.`,
    );
  }
  const existingMetadata = JSON.parse(
    readFileSync(SEED_METADATA_PATH, "utf-8"),
  ) as { dbName?: string };
  const dbName = existingMetadata.dbName;
  if (!dbName || !dbName.startsWith(DB_PREFIX)) {
    throw new Error(
      `Refusing to resume non-disposable database: ${String(dbName)}`,
    );
  }

  configureIsolatedEnv(mongoUri, dbName);
  const [
    { default: app, ensureAppReady },
    { recoverInterruptedRuns },
    { default: ChatTurn },
    { default: ChatRunSlot },
    { default: ChatTurnEvent },
    { default: Conversation },
  ] = await Promise.all([
    import("../app.js"),
    import("../services/chatRunRecoveryService.js"),
    import("../models/ChatTurn.js"),
    import("../models/ChatRunSlot.js"),
    import("../models/ChatTurnEvent.js"),
    import("../models/Conversation.js"),
  ]);

  await mongoose.connect(mongoUri, { dbName });
  await Promise.all([
    ChatTurn.init(),
    ChatRunSlot.init(),
    ChatTurnEvent.init(),
    Conversation.init(),
  ]);
  await ensureAppReady();

  const recoveredCount = await recoverInterruptedRuns(`resume_${process.pid}`);
  console.log(
    JSON.stringify({
      status: "resumed",
      dbName,
      recoveredCount,
    }),
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(PORT, HOST, () => resolve());
  });
  registerGracefulShutdown(server, dbName);
}

const command = process.argv[2];
if (command !== "serve" && command !== "resume") {
  console.error(
    "Usage: pnpm exec tsx scripts/seed-interactive-action-test.ts <serve|resume>",
  );
  process.exit(1);
}

(command === "resume" ? runResume() : runServe()).catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
