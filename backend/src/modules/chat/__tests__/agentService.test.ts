vi.mock("../../skills/personalSkillService.js", () => ({
  personalSkillService: { getEnabledSnapshot: async () => [] },
}));
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const completionCreate = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/libs/aiClient.js", () => ({
  getAiClient: () => ({
    chat: { completions: { create: completionCreate } },
  }),
}));

vi.mock("../../../shared/config/env.js", () => ({
  getAiModel: () => "test-model",
}));

vi.mock("../../users/index.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    assertCurrentSession: vi.fn().mockResolvedValue(undefined),
  };
});

import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";
import { categoryService } from "../../categories/index.js";
import { projectService } from "../../projects/index.js";
import type { McpContext } from "../../mcp/index.js";
import { agentService } from "../agent/services/agentService.js";
import { createAgentBudget } from "../utils/agentBudget.js";

describe("in-memory MCP chat", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    completionCreate.mockReset();
  });

  it("calls real MCP tools with the request user on Vercel without HTTP", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("MCP_ENABLED", "false");
    const fetchSpy = vi.fn(() => {
      throw new Error("Unexpected HTTP request");
    });
    vi.stubGlobal("fetch", fetchSpy);
    const context = {
      user: {
        _id: "507f1f77bcf86cd799439011",
        role: "USER",
        status: "ACTIVE",
        sessionVersion: 0,
      },
      requestId: "chat-test",
    } as unknown as McpContext;
    const categories = vi
      .spyOn(categoryService, "getAll")
      .mockResolvedValue([]);
    completionCreate
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "call-1",
                  type: "function",
                  function: {
                    name: "orbit_list_categories",
                    arguments: "{}",
                  },
                },
              ],
            },
          },
        ],
      })
      .mockResolvedValueOnce({
        choices: [
          { message: { role: "assistant", content: "No categories yet." } },
        ],
      });

    await expect(
      agentService.chatWithMcp("List categories", context),
    ).resolves.toBe("No categories yet.");
    expect(categories).toHaveBeenCalledWith(context.user);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(completionCreate).toHaveBeenCalledTimes(2);
    const messages = completionCreate.mock.calls[1][0].messages;
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "tool", tool_call_id: "call-1" }),
      ]),
    );
  });
});

import { taskWriteService } from "../../mcp/index.js";
import { taskCommandService } from "../../tasks/index.js";
import { completeMenuMessages } from "../utils/agentMessages.js";
import { grillUserSchema } from "../validations/agentValidation.js";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";

const askContext = {
  user: {
    _id: "507f1f77bcf86cd799439011",
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  },
  scopes: ["tasks:write"],
  requestId: "ask-test",
} as unknown as McpContext;
const call = (id: string, name: string, args: unknown) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});
const response = (...calls: unknown[]) => ({
  choices: [
    { message: { role: "assistant", content: null, tool_calls: calls } },
  ],
});
const done = { choices: [{ message: { role: "assistant", content: "Done" } }] };
const createArgs = {
  title: "Test",
  categoryId: "507f1f77bcf86cd799439012",
  idempotencyKey: "1234567890abcdef",
};

describe("agent mode runner", () => {
  beforeEach(() => vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "false"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    completionCreate.mockReset();
  });
  it("includes Ask preview invariant in system and short options guidance in seeded conversation skill", async () => {
    completionCreate.mockResolvedValueOnce(done);
    await agentService.chatWithMcp("Help", askContext, { mode: "ask" });
    const messages = completionCreate.mock.calls[0][0].messages as Array<{
      role: string;
      content: string | null;
    }>;
    const systemMessage = messages.find((m) => m.role === "system");
    expect(systemMessage?.content).toContain(
      "Ask mode never executes a business write before the user clicks Apply",
    );
    const baselineToolMsg = messages.find(
      (m) =>
        m.role === "tool" &&
        typeof m.content === "string" &&
        m.content.includes('"skillId":"conversation"'),
    );
    expect(baselineToolMsg).toBeDefined();
    const baselineText = JSON.parse(baselineToolMsg!.content!).text as string;
    expect(baselineText).toContain("Offer **2–4 concrete, distinct options**");
    expect(baselineText).toContain(
      "keeping tool names and internal jargon out of the question",
    );
  });

  it("completes a menu tool call and starts the choice as a new user message", async () => {
    const read = vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("read1", "orbit_list_categories", {}),
          call("ask1", "grill_user", {
            question: "Which?",
            options: [
              { id: "a", label: "A" },
              { id: "b", label: "B" },
            ],
          }),
          call("read2", "orbit_list_categories", {}),
        ),
      )
      .mockResolvedValueOnce(done);
    let saved: ChatCompletionMessageParam[] = [];
    const first = await agentService.chatWithMcp("Help", askContext, {
      mode: "ask",
      checkpoint: async (m) => {
        saved = structuredClone(m);
      },
    });
    expect(typeof first).toBe("object");
    expect(read).toHaveBeenCalledTimes(1);
    expect(completionCreate).toHaveBeenCalledTimes(1);
    const results = saved.filter((message) => message.role === "tool");
    expect(
      results.filter((message) =>
        ["read1", "ask1", "read2"].includes(message.tool_call_id),
      ),
    ).toHaveLength(3);
    expect(results).toHaveLength(5);
    expect(
      results.find((message) => message.tool_call_id === "ask1")?.content,
    ).toContain("question_displayed");
    expect(
      results.find((message) => message.tool_call_id === "read2")?.content,
    ).toContain("skipped");
    expect(
      await agentService.chatWithMcp("A", askContext, {
        mode: "ask",
        history: saved,
      }),
    ).toBe("Done");
    expect(read).toHaveBeenCalledTimes(1);
    expect(completionCreate.mock.calls[1][0].messages).toEqual(
      expect.arrayContaining([{ role: "user", content: "A" }]),
    );
  });
  it("accepts a plan with more than eight tool calls and lets the model summarize", async () => {
    const write = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValue({ task: {} } as never);
    completionCreate
      .mockResolvedValueOnce(
        response(
          ...Array.from({ length: 10 }, (_, i) =>
            call(`plan-${i}`, "orbit_create_task", {
              ...createArgs,
              title: `Task ${i}`,
              idempotencyKey: `unique-key-${i}-123456`,
            }),
          ),
        ),
      )
      .mockResolvedValueOnce(done);
    expect(
      await agentService.chatWithMcp("Create a ten-task plan", askContext, {
        mode: "auto",
      }),
    ).toBe("Done");
    expect(write).toHaveBeenCalledTimes(10);
  });
  it("recovers from the malformed menu JSON seen in saved turns without replaying successful tools", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const write = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValue({ task: {} } as never);
    const menu = {
      question: "Which direction?",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    };
    const invalid = call("broken-menu", "grill_user", menu);
    invalid.function.arguments += "]}";
    completionCreate.mockResolvedValueOnce(
      response(call("write-once", "orbit_create_task", createArgs), invalid),
    );
    completionCreate.mockImplementationOnce(async ({ messages }) => {
      const result = messages.find(
        (m: { role: string; tool_call_id?: string }) =>
          m.role === "tool" && m.tool_call_id === "broken-menu",
      );
      expect(JSON.parse(result.content)).toMatchObject({
        code: "INVALID_TOOL_ARGUMENTS",
        executed: false,
      });
      return response(call("fixed-menu", "grill_user", menu));
    });
    const result = await agentService.chatWithMcp("Help", askContext, {
      mode: "auto",
    });
    expect(result).toMatchObject({ interaction: { question: menu.question } });
    expect(write).toHaveBeenCalledOnce();
  });
  it("prepares requested writes in Ask for Apply without executing them", async () => {
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    vi.spyOn(projectService, "getAll").mockResolvedValue([]);
    vi.spyOn(categoryService, "getById").mockResolvedValue({
      _id: createArgs.categoryId,
    } as never);
    const write = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValue({ task: {} } as never);
    completionCreate
      .mockResolvedValueOnce(
        response(call("write", "orbit_create_task", createArgs)),
      )
      .mockResolvedValueOnce(done);
    const result = await agentService.chatWithMcp("Create", askContext, {
      mode: "ask",
    });
    expect(result).toMatchObject({
      interactiveSurface: {
        catalogId: "urn:orbit:a2ui:workspace:v1",
        spec: {
          workspace: {
            resource: "changes",
            state: "ready",
            commands: [
              {
                action: "task.create",
                data: {
                  title: createArgs.title,
                  categoryId: createArgs.categoryId,
                },
              },
            ],
          },
        },
      },
    });
    expect(write).not.toHaveBeenCalled();
    expect(completionCreate).toHaveBeenCalledOnce();
  });
  it("lets the model summarize after 19 reads and one final-round write", async () => {
    const write = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValue({ task: {} } as never);
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    for (let i = 0; i < 19; i++)
      completionCreate.mockResolvedValueOnce(
        response(call(`read-${i}`, "orbit_list_categories", {})),
      );
    completionCreate
      .mockResolvedValueOnce(
        response(call("last-write", "orbit_create_task", createArgs)),
      )
      .mockResolvedValueOnce(done);
    expect(
      await agentService.chatWithMcp("Create", askContext, { mode: "auto" }),
    ).toBe("Done");
    expect(write).toHaveBeenCalledOnce();
    expect(completionCreate).toHaveBeenCalledTimes(21);
    expect(completionCreate.mock.calls[20][0].tool_choice).toBe("none");
    expect(completionCreate.mock.calls[20][0].messages.at(-1).role).toBe(
      "tool",
    );
  });
  it("allows 20 tool rounds before a final-only synthesis request", async () => {
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    for (let i = 1; i <= 20; i++) {
      completionCreate.mockResolvedValueOnce(
        response(call(`r${i}`, "orbit_list_categories", {})),
      );
    }
    completionCreate.mockResolvedValueOnce(done);
    expect(await agentService.chatWithMcp("Read", askContext)).toBe("Done");
    expect(completionCreate).toHaveBeenCalledTimes(21);
    expect(
      completionCreate.mock.calls
        .slice(0, 20)
        .every(([p]) => p.tool_choice === "auto"),
    ).toBe(true);
    expect(completionCreate.mock.calls[20][0]).toMatchObject({
      tool_choice: "none",
    });
    expect(completionCreate.mock.calls[20][0].messages.at(-1)).toMatchObject({
      role: "tool",
      tool_call_id: "r20",
    });
  });
  it("rejects native tool leakage on the final-only request before checkpointing it", async () => {
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    const checkpoints: ChatCompletionMessageParam[][] = [];
    for (let i = 1; i <= 20; i++) {
      completionCreate.mockResolvedValueOnce(
        response(call(`r${i}`, "orbit_list_categories", {})),
      );
    }
    completionCreate.mockResolvedValueOnce(
      response(call("leaked", "orbit_list_categories", {})),
    );
    await expect(
      agentService.chatWithMcp("Read", askContext, {
        checkpoint: async (messages) => {
          checkpoints.push(structuredClone(messages));
        },
      }),
    ).rejects.toMatchObject({ code: "AI_0005" });
    expect(completionCreate).toHaveBeenCalledTimes(21);
    expect(JSON.stringify(checkpoints)).not.toContain('"id":"leaked"');
  });
  it("finishes early on a plain answer without another provider round", async () => {
    completionCreate.mockResolvedValueOnce({
      choices: [{ message: { role: "assistant", content: "Early answer" } }],
    });
    await expect(agentService.chatWithMcp("Read", askContext)).resolves.toBe(
      "Early answer",
    );
    expect(completionCreate).toHaveBeenCalledTimes(1);
  });
  it("returns a terminal menu from the final tool round", async () => {
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    const menu = {
      question: "Which?",
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" },
      ],
    };
    for (let i = 1; i <= 19; i++) {
      completionCreate.mockResolvedValueOnce(
        response(call(`r${i}`, "orbit_list_categories", {})),
      );
    }
    completionCreate.mockResolvedValueOnce(
      response(call("menu", "grill_user", menu)),
    );
    await expect(
      agentService.chatWithMcp("Read", askContext, { mode: "ask" }),
    ).resolves.toMatchObject({ interaction: { question: menu.question } });
    expect(completionCreate).toHaveBeenCalledTimes(20);
  });
  it("runs attempt 40 and rejects attempt 41 in a two-call batch", async () => {
    const read = vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    for (let round = 1; round <= 18; round++) {
      completionCreate.mockResolvedValueOnce(
        response(
          call(`r${round}a`, "orbit_list_categories", {}),
          call(`r${round}b`, "orbit_list_categories", {}),
        ),
      );
    }
    completionCreate.mockResolvedValueOnce(
      response(
        call("r19a", "orbit_list_categories", {}),
        call("r19b", "orbit_list_categories", {}),
        call("r19c", "orbit_list_categories", {}),
      ),
    );
    completionCreate.mockResolvedValueOnce(
      response(
        call("r20a", "orbit_list_categories", {}),
        call("r20b", "orbit_list_categories", {}),
      ),
    );
    completionCreate.mockResolvedValueOnce(done);
    await expect(agentService.chatWithMcp("Read", askContext)).resolves.toBe(
      "Done",
    );
    expect(read).toHaveBeenCalledTimes(40);
    const finalMessages = completionCreate.mock.calls[20][0].messages as Array<{
      role: string;
      content?: string;
    }>;
    const results = finalMessages
      .filter((message) => message.role === "tool")
      .map((message) => JSON.parse(message.content ?? "{}"));
    expect(
      results.filter(
        (result: { code?: string }) =>
          result.code === "TOOL_CALL_LIMIT_EXCEEDED",
      ),
    ).toEqual([
      expect.objectContaining({
        code: "TOOL_CALL_LIMIT_EXCEEDED",
        executed: false,
      }),
    ]);
    expect(
      results.filter((result: { isError?: boolean }) => result.isError),
    ).toHaveLength(1);
  });
  it("forces final-only synthesis when only 12,000 ms remain", async () => {
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    let now = 0;
    const budget = createAgentBudget(() => now, 50_000);
    completionCreate.mockImplementationOnce(async () => {
      now = 38_000;
      return response(call("r1", "orbit_list_categories", {}));
    });
    completionCreate.mockResolvedValueOnce(done);
    await expect(
      agentService.chatWithMcp("Read", askContext, { budget }),
    ).resolves.toBe("Done");
    expect(completionCreate).toHaveBeenCalledTimes(2);
    expect(completionCreate.mock.calls[1][0]).toMatchObject({
      tool_choice: "none",
    });
    expect(completionCreate.mock.calls[1][1]).toMatchObject({
      timeout: 10_000,
    });
  });
  it("closes remaining calls after displaying a menu and rejects duplicate option IDs", () => {
    const messages = [
      {
        role: "assistant",
        tool_calls: [
          call("a", "orbit_list_categories", {}),
          call("b", "orbit_list_categories", {}),
        ],
      },
      { role: "tool", tool_call_id: "a", content: "ok" },
    ] as ChatCompletionMessageParam[];
    const menu = {
      id: "menu",
      kind: "clarification" as const,
      status: "pending" as const,
      toolCallId: "b",
      question: "Choose",
      options: [],
      allowCustomAnswer: false,
    };
    expect(completeMenuMessages(messages, menu)).toHaveLength(4);
    expect(completeMenuMessages(messages, menu)[2]).toMatchObject({
      tool_call_id: "b",
    });
    expect(
      grillUserSchema.safeParse({
        question: "Choose",
        options: [
          { id: "a", label: "A" },
          { id: "a", label: "B" },
        ],
      }).success,
    ).toBe(false);
  });
});

import { writeRepository } from "../../mcp/repositories/writeRepository.js";
import { taskService } from "../../tasks/index.js";

it("rechecks approval inside the write transaction and prevents mutation when stale", async () => {
  let inside = false;
  const tx = vi
    .spyOn(writeRepository, "transaction")
    .mockImplementation(async (_user, run) => {
      inside = true;
      try {
        return await run({} as never);
      } finally {
        inside = false;
      }
    });
  vi.spyOn(writeRepository, "findReceipt").mockResolvedValue(null);
  const create = vi.spyOn(taskService, "create");
  const beforeWrite = vi.fn(async () => {
    expect(inside).toBe(true);
    throw new Error("Stale approval");
  });
  try {
    await expect(
      taskWriteService.create(createArgs, { ...askContext, beforeWrite }),
    ).rejects.toThrow("Stale approval");
    expect(tx).toHaveBeenCalledOnce();
    expect(beforeWrite).toHaveBeenCalledOnce();
    expect(create).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
});

describe("Task proposal agent mode", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    completionCreate.mockReset();
  });

  it("filters write tools from provider tools and includes propose_tasks", async () => {
    completionCreate.mockResolvedValueOnce(done);
    await agentService.chatWithMcp("Plan my week", askContext, {
      intent: "task_proposal",
    });

    expect(completionCreate).toHaveBeenCalledOnce();
    const tools = completionCreate.mock.calls[0][0].tools;
    const toolNames = tools.map(
      (t: { function: { name: string } }) => t.function.name,
    );
    expect(toolNames).toContain("propose_tasks");
    expect(toolNames).not.toContain("orbit_create_task");
    expect(toolNames).not.toContain("orbit_update_task");
    expect(toolNames).not.toContain("orbit_delete_task");
    expect(toolNames).toContain("orbit_list_categories");
    expect(toolNames).toContain("orbit_list_projects");
  });

  it("rejects write tool call with WRITE_FORBIDDEN and succeeds on subsequent propose_tasks", async () => {
    completionCreate
      .mockResolvedValueOnce(
        response(call("forbidden-write", "orbit_create_task", createArgs)),
      )
      .mockImplementationOnce(async ({ messages }) => {
        const rejected = messages.find(
          (m: { role: string; tool_call_id?: string }) =>
            m.role === "tool" && m.tool_call_id === "forbidden-write",
        );
        expect(JSON.parse(rejected.content)).toMatchObject({
          isError: true,
          code: "WRITE_FORBIDDEN",
          executed: false,
        });
        return response(
          call("propose-call", "propose_tasks", {
            items: [{ title: "Study Math", priority: "High" }],
          }),
        );
      });

    const result = await agentService.chatWithMcp("Plan tasks", askContext, {
      intent: "task_proposal",
    });

    expect(typeof result).toBe("object");
    expect(result).toEqual({
      proposalItems: [{ title: "Study Math", priority: "High" }],
    });
  });
});

describe("Automatic task proposal selection", () => {
  beforeEach(() => vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    completionCreate.mockReset();
  });

  it("offers both orbit_create_task and propose_tasks in auto mode and accepts a preview", async () => {
    completionCreate.mockResolvedValueOnce(
      response(
        call("proposal", "propose_tasks", {
          items: [{ title: "Learn TypeScript", priority: "High" }],
        }),
      ),
    );
    const result = await agentService.chatWithMcp(
      "Help me plan TypeScript study",
      askContext,
      { mode: "auto" },
    );
    expect(result).toEqual({
      proposalItems: [{ title: "Learn TypeScript", priority: "High" }],
    });
    const autoToolNames = completionCreate.mock.calls[0][0].tools.map(
      (tool: { function: { name: string } }) => tool.function.name,
    );
    expect(autoToolNames).toEqual(
      expect.arrayContaining(["orbit_create_task", "propose_tasks"]),
    );
    expect(autoToolNames).toContain("orbit_update_task");
    expect(autoToolNames).toContain("orbit_delete_task");
  });

  it("exposes write tools in Ask for server-side preview interception", async () => {
    completionCreate.mockResolvedValueOnce(
      response(
        call("proposal", "propose_tasks", {
          items: [{ title: "Learn TypeScript", priority: "High" }],
        }),
      ),
    );
    await agentService.chatWithMcp(
      "Help me plan TypeScript study",
      askContext,
      { mode: "ask" },
    );
    const askToolNames = completionCreate.mock.calls[0][0].tools.map(
      (tool: { function: { name: string } }) => tool.function.name,
    );
    expect(askToolNames).toContain("propose_tasks");
    expect(askToolNames).toContain("orbit_create_task");
    expect(askToolNames).toContain("orbit_apply_workspace");
  });

  it("keeps ordinary chat textual", async () => {
    completionCreate.mockResolvedValueOnce({
      choices: [{ message: { role: "assistant", content: "Hello!" } }],
    });
    await expect(agentService.chatWithMcp("Hello", askContext)).resolves.toBe(
      "Hello!",
    );
  });

  it("intercepts direct Ask creation into a workspace preview when legacy proposals are enabled", async () => {
    const create = vi.spyOn(taskWriteService, "create");
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    vi.spyOn(projectService, "getAll").mockResolvedValue([]);
    vi.spyOn(categoryService, "getById").mockResolvedValue({
      _id: createArgs.categoryId,
    } as never);
    completionCreate.mockResolvedValueOnce(
      response(call("create-preview", "orbit_create_task", createArgs)),
    );
    const result = await agentService.chatWithMcp(
      "Create a reading task",
      askContext,
      { mode: "ask" },
    );
    expect(result).toMatchObject({
      interactiveSurface: {
        catalogId: "urn:orbit:a2ui:workspace:v1",
        spec: {
          workspace: {
            commands: [
              { action: "task.create", data: { title: createArgs.title } },
            ],
            state: "ready",
          },
        },
      },
    });
    expect(create).not.toHaveBeenCalled();
    expect(completionCreate).toHaveBeenCalledOnce();
  });

  it("allows clarification in Auto without client intent", async () => {
    completionCreate.mockResolvedValueOnce(
      response(
        call("clarify", "grill_user", {
          question: "Which subject?",
          options: [
            { id: "ts", label: "TypeScript" },
            { id: "js", label: "JavaScript" },
          ],
          allowCustomAnswer: true,
        }),
      ),
    );
    await expect(
      agentService.chatWithMcp("Plan my study", askContext, { mode: "auto" }),
    ).resolves.toMatchObject({ interaction: { question: "Which subject?" } });
  });

  it("hides and rejects proposals when disabled", async () => {
    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "false");
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("disabled", "propose_tasks", { items: [{ title: "Read" }] }),
        ),
      )
      .mockImplementationOnce(async ({ tools, messages }) => {
        expect(
          tools.some(
            (tool: { function: { name: string } }) =>
              tool.function.name === "propose_tasks",
          ),
        ).toBe(false);
        const rejected = messages.find(
          (m: { tool_call_id?: string }) => m.tool_call_id === "disabled",
        );
        expect(JSON.parse(rejected.content)).toMatchObject({
          code: "TOOL_NOT_ALLOWED",
          executed: false,
        });
        return {
          choices: [{ message: { role: "assistant", content: "Unavailable" } }],
        };
      });
    await expect(
      agentService.chatWithMcp("Plan tasks", askContext),
    ).resolves.toBe("Unavailable");
  });

  it("keeps propose_tasks working even when A2UI_COMPOSITION_ENABLED is false", async () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "false");
    completionCreate.mockResolvedValueOnce(
      response(
        call("legacy-proposal", "propose_tasks", {
          items: [{ title: "Legacy task" }],
        }),
      ),
    );
    await expect(
      agentService.chatWithMcp("Plan legacy task", askContext),
    ).resolves.toEqual({
      proposalItems: [{ title: "Legacy task" }],
    });
  });

  it("keeps orbit_update_task exposed and usable for direct completion requests when A2UI_INTERACTIVE_ENABLED is true", async () => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    const updateTask = vi
      .spyOn(taskCommandService, "update")
      .mockResolvedValueOnce({
        task: {
          id: "507f1f77bcf86cd799439022",
          title: "Submit report",
          description: null,
          status: "completed",
          priority: "Medium",
          startDate: null,
          dueDate: null,
          completedAt: "2026-11-27T00:00:00.000Z",
          categoryId: null,
          projectId: null,
          createdAt: "2026-11-26T00:00:00.000Z",
          updatedAt: "2026-11-27T00:00:00.000Z",
        },
      });

    completionCreate
      .mockResolvedValueOnce(
        response(
          call("complete-1", "orbit_update_task", {
            idempotencyKey: "complete-request-123456",
            taskId: "507f1f77bcf86cd799439022",
            changes: { status: "completed" },
          }),
        ),
      )
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              role: "assistant",
              content: "Marked Submit report as completed.",
            },
          },
        ],
      });

    await expect(
      agentService.chatWithMcp("Mark task Submit report completed", askContext),
    ).resolves.toBe("Marked Submit report as completed.");
    const exposedTools = completionCreate.mock.calls[0][0].tools.map(
      (tool: { function: { name: string } }) => tool.function.name,
    );
    expect(exposedTools).toContain("orbit_update_task");
    expect(updateTask).toHaveBeenCalledOnce();
  });

  it("keeps behavioral guidance and persona in seeded conversation skill rather than system prompt", async () => {
    completionCreate.mockResolvedValueOnce({
      choices: [
        {
          message: {
            role: "assistant",
            content:
              "A closure retains access to its outer lexical scope after the outer function returns.",
          },
        },
      ],
    });
    const answer = await agentService.chatWithMcp(
      "Explain closures",
      askContext,
      { mode: "ask" },
    );
    expect(answer).toContain("closure");
    const payload = completionCreate.mock.calls[0][0];
    const system = payload.messages.find(
      (m: { role: string }) => m.role === "system",
    ).content as string;
    const toolResults = payload.messages
      .filter((m: { role: string }) => m.role === "tool")
      .map((m: { content: string }) => JSON.parse(m.content));
    const baseline = toolResults.find(
      (r: { skillId?: string; text?: string }) =>
        r.skillId === "conversation" && r.text,
    );
    expect(system).not.toContain(
      "Respond in a helpful, concise, and courteous classical Vietnamese",
    );
    expect(system).not.toContain(
      "When the turn intent is task_proposal or the user explicitly asks to plan",
    );
    expect(system).not.toContain("proactively consider A2UI");
    expect(system).toContain("Available developer skills (server metadata):");
    expect(baseline?.text).toContain('"tại hạ"');
    expect(baseline?.text).toContain('"thí chủ"');
    expect(baseline?.text).toContain('"Ní hảo"');
    expect(baseline?.text).toContain("Plan four weeks of React study.");
    expect(baseline?.text).toContain("Explain how cache invalidation works");
    expect(baseline?.text).toContain("Preview the deadline changes");
    expect(baseline?.text).toContain("Xem task slide v2");
    expect(baseline?.text).toContain("Lên lịch gym tuần sau");
    expect(baseline?.text).toContain("Dời buổi gym sang ngày mai");
    expect(baseline?.text.length ?? 0).toBeLessThanOrEqual(10_000);
    const exposedToolNames = payload.tools.map(
      (t: { function: { name: string } }) => t.function.name,
    );
    expect(exposedToolNames).not.toContain("suggest_replies");
    expect(JSON.stringify(payload.messages)).not.toContain(
      "must call suggest_replies",
    );
  });

  it("executes clear Auto task creation without requiring orbit-workspace and omits unconditional plan-to-proposal directives", async () => {
    const create = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValueOnce({ task: {} } as never);
    completionCreate
      .mockImplementationOnce(async (payload) => {
        const system = payload.messages[0].content as string;
        expect(system).not.toContain(
          "When the turn intent is task_proposal or the user explicitly asks to plan",
        );
        const grillDef = payload.tools.find(
          (t: { function: { name: string } }) =>
            t.function.name === "grill_user",
        );
        expect(grillDef.function.description).not.toContain(
          "Offer two to four relevant options. Use at most one sentence",
        );
        return response(call("auto-create", "orbit_create_task", createArgs));
      })
      .mockResolvedValueOnce(done);

    await expect(
      agentService.chatWithMcp("Create task Test", askContext, {
        mode: "auto",
      }),
    ).resolves.toBe("Done");
    expect(create).toHaveBeenCalledOnce();
  });

  it("omits reasoning_effort when AI_REASONING_EFFORT is unset and forwards it when set", async () => {
    vi.stubEnv("AI_REASONING_EFFORT", "");
    completionCreate.mockResolvedValueOnce(done);
    await expect(
      agentService.chatWithMcp("Hello", askContext, { mode: "auto" }),
    ).resolves.toBe("Done");
    expect(completionCreate).toHaveBeenCalledTimes(1);
    expect(completionCreate.mock.calls[0][0]).not.toHaveProperty(
      "reasoning_effort",
    );

    completionCreate.mockReset();
    vi.stubEnv("AI_REASONING_EFFORT", "none");
    completionCreate.mockResolvedValueOnce(done);
    await expect(
      agentService.chatWithMcp("Hello", askContext, { mode: "auto" }),
    ).resolves.toBe("Done");
    expect(completionCreate).toHaveBeenCalledTimes(1);
    expect(completionCreate.mock.calls[0][0]).toHaveProperty(
      "reasoning_effort",
      "none",
    );
  });
});
