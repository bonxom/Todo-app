import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ChatCompletionChunk,
  ChatCompletionMessageParam,
} from "openai/resources/chat/completions.js";

const completionCreate = vi.hoisted(() => vi.fn());
const createDocumentSessionMock = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/libs/aiClient.js", () => ({
  getAiClient: () => ({
    chat: { completions: { create: completionCreate } },
  }),
}));

vi.mock("../../../shared/config/env.js", () => ({
  getAiModel: () => "test-model",
}));

vi.mock("../../skills/personalSkillService.js", () => ({
  personalSkillService: { getEnabledSnapshot: async () => [] },
}));

vi.mock("../../attachments/index.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    createDocumentSession: createDocumentSessionMock,
  };
});

vi.mock("../../users/index.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    assertCurrentSession: vi.fn().mockResolvedValue(undefined),
  };
});

import { agentService } from "../agent/services/agentService.js";
import { categoryService } from "../../categories/index.js";
import { projectService } from "../../projects/index.js";
import { taskWriteService } from "../../mcp/index.js";
import type { McpContext } from "../../mcp/index.js";
import type { IUserDocument } from "../../users/index.js";
import type { AgentMemory, AgentStreamHooks } from "../types/IAgent.js";
import type { AgentBudget } from "../utils/agentBudget.js";
import { createAgentBudget } from "../utils/agentBudget.js";
import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";

const USER_ID = "507f1f77bcf86cd799439011";
const ATTACHMENT_ID = "74d41021-c164-4250-b262-3d93dba7ebcf";
const OTHER_ATTACHMENT_ID = "ef868a22-751b-47ee-9179-2f725b3c1588";
const CREATED_TASK_ID = "507f1f77bcf86cd799439022";
const CONVERSATION_ID = "conversation-document-runtime";

const context = {
  user: {
    _id: USER_ID,
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  } as unknown as IUserDocument,
  requestId: "document-runtime-test",
  scopes: ["tasks:write"],
} as unknown as McpContext;

const call = (id: string, name: string, args: unknown = {}) => ({
  id,
  type: "function",
  function: { name, arguments: JSON.stringify(args) },
});

const response = <T>(...calls: T[]) => ({
  choices: [
    { message: { role: "assistant", content: null, tool_calls: calls } },
  ],
});

const done = { choices: [{ message: { role: "assistant", content: "Done" } }] };

const createArgs = {
  title: "Review changes",
  idempotencyKey: "document-guard-1234567890",
};

function streamChunk(
  delta: object,
  finish_reason: string | null = null,
): ChatCompletionChunk {
  return {
    id: "chunk-document",
    object: "chat.completion.chunk",
    created: Date.now(),
    model: "test-model",
    choices: [
      {
        index: 0,
        delta: delta as unknown as ChatCompletionChunk.Choice.Delta,
        finish_reason:
          finish_reason as unknown as ChatCompletionChunk.Choice["finish_reason"],
        logprobs: null,
      },
    ],
  };
}

async function* streamCompletion(completion: {
  choices: Array<{
    message: { content: string } | { content: null; tool_calls: object[] };
  }>;
}): AsyncGenerator<ChatCompletionChunk> {
  const { message } = completion.choices[0];
  if ("tool_calls" in message) {
    yield streamChunk({
      tool_calls: message.tool_calls.map((tool, index) => ({ index, ...tool })),
    });
    yield streamChunk({}, "tool_calls");
  } else {
    yield streamChunk({ content: message.content }, "stop");
  }
}

const toolNames = (payload: {
  tools?: Array<{ function?: { name?: string } }>;
  messages?: ChatCompletionMessageParam[];
}) =>
  (payload.tools ?? [])
    .map((tool) => tool.function?.name)
    .filter((name): name is string => Boolean(name));

const toolResultFor = (messages: ChatCompletionMessageParam[], id: string) => {
  const message = messages.find(
    (entry) => entry.role === "tool" && entry.tool_call_id === id,
  );
  return message?.role === "tool"
    ? JSON.parse(message.content as string)
    : undefined;
};

const windowResult = (overrides: Record<string, unknown> = {}) => ({
  ok: true,
  attachmentId: ATTACHMENT_ID,
  name: "contract.md",
  unit: "line",
  total: 4,
  items: [{ unit: 1, offset: 0, text: "Deadline: 14 May", partial: false }],
  hasMore: false,
  nextCursor: null,
  unreadablePages: [],
  untrusted: true,
  ...overrides,
});

function mockSession() {
  const session = {
    run: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  createDocumentSessionMock.mockReturnValue(session);
  return session;
}

const documentMemory = (memory: AgentMemory = {}): AgentMemory => ({
  conversationId: CONVERSATION_ID,
  documentAttachmentIds: [ATTACHMENT_ID],
  ...memory,
});

function mockWorkspaceCatalog() {
  vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
  vi.spyOn(projectService, "getAll").mockResolvedValue([]);
}

function captureConsole() {
  const entries: string[] = [];
  for (const method of ["log", "info", "warn", "error"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      entries.push(JSON.stringify(args));
    });
  }
  return entries;
}

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("MCP_ENABLED", "false");
  vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
  completionCreate.mockReset();
  createDocumentSessionMock.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  completionCreate.mockReset();
  createDocumentSessionMock.mockReset();
});

describe("agent document tools runtime", () => {
  it("exports createDocumentSession with run/close from attachments/index.js", async () => {
    const attachments = await vi.importActual<{
      createDocumentSession?: (
        userId: string,
        conversationId: string,
      ) => { run: unknown; close: () => Promise<void> };
    }>("../../attachments/index.js");
    expect(typeof attachments.createDocumentSession).toBe("function");
  });

  it("executes search then read, keeps raw excerpts live, and persists compact receipts and safe progress", async () => {
    const session = mockSession();
    const searchBody = "PRIVATE_BODY_SEARCH deadline 14 May";
    const readBody = "PRIVATE_BODY_READ line 2 deadline";
    session.run
      .mockResolvedValueOnce(
        windowResult({
          items: [{ unit: 2, offset: 0, text: searchBody, partial: false }],
        }),
      )
      .mockResolvedValueOnce(
        windowResult({
          items: [{ unit: 2, offset: 0, text: readBody, partial: false }],
        }),
      );
    completionCreate
      .mockResolvedValueOnce(
        streamCompletion(
          response(
            call("search-1", "search_attachment", {
              attachmentId: ATTACHMENT_ID,
              query: "PRIVATE_QUERY",
            }),
          ),
        ),
      )
      .mockResolvedValueOnce(
        streamCompletion(
          response(
            call("read-1", "read_attachment", {
              attachmentId: ATTACHMENT_ID,
              start: 2,
              end: 2,
            }),
          ),
        ),
      )
      .mockResolvedValueOnce(streamCompletion(done));

    const checkpoints: Array<{
      messages: ChatCompletionMessageParam[];
      activities?: unknown[];
    }> = [];
    const emitted: Array<{ type: string; payload: unknown }> = [];
    const logs = captureConsole();
    const stream: AgentStreamHooks = {
      signal: new AbortController().signal,
      emit: async (event) => {
        emitted.push(event as { type: string; payload: unknown });
      },
    };

    const reply = await agentService.chatWithMcp(
      "What is the deadline?",
      context,
      documentMemory({
        mode: "auto",
        stream,
        checkpoint: async (messages, activities) => {
          checkpoints.push({
            messages: structuredClone(messages),
            activities: activities ? structuredClone(activities) : undefined,
          });
        },
      }),
    );

    expect(reply).toBe("Done");
    expect(createDocumentSessionMock).toHaveBeenCalledTimes(1);
    expect(createDocumentSessionMock).toHaveBeenCalledWith(
      USER_ID,
      CONVERSATION_ID,
    );
    expect(session.run).toHaveBeenNthCalledWith(
      1,
      {
        tool: "search_attachment",
        args: {
          attachmentId: ATTACHMENT_ID,
          query: "PRIVATE_QUERY",
        },
      },
      expect.any(AbortSignal),
    );
    expect(session.run).toHaveBeenNthCalledWith(
      2,
      {
        tool: "read_attachment",
        args: { attachmentId: ATTACHMENT_ID, start: 2, end: 2 },
      },
      expect.any(AbortSignal),
    );
    expect(session.close).toHaveBeenCalledTimes(1);

    const firstTools = toolNames(completionCreate.mock.calls[0][0]);
    expect(firstTools).toEqual(
      expect.arrayContaining(["read_attachment", "search_attachment"]),
    );
    expect(
      JSON.stringify(completionCreate.mock.calls[1][0].messages),
    ).toContain(searchBody);
    expect(
      JSON.stringify(completionCreate.mock.calls[2][0].messages),
    ).toContain(readBody);

    const persisted = JSON.stringify(checkpoints);
    expect(persisted).not.toContain("PRIVATE_QUERY");
    expect(persisted).not.toContain("PRIVATE_BODY_SEARCH");
    expect(persisted).not.toContain("PRIVATE_BODY_READ");
    expect(persisted).toContain(ATTACHMENT_ID);
    const activityJson = JSON.stringify(
      checkpoints.flatMap((entry) => entry.activities ?? []),
    );
    expect(activityJson).not.toContain("PRIVATE_QUERY");
    expect(activityJson).not.toContain("PRIVATE_BODY");

    expect(emitted).toContainEqual({
      type: "tool.started",
      payload: {
        toolCallId: "search-1",
        toolName: "search_attachment",
        label: "Đang tìm trong tệp",
      },
    });
    expect(emitted).toContainEqual({
      type: "tool.finished",
      payload: {
        toolCallId: "search-1",
        toolName: "search_attachment",
        status: "succeeded",
        summary: "Đã tìm trong tệp",
      },
    });
    expect(emitted).toContainEqual({
      type: "tool.started",
      payload: {
        toolCallId: "read-1",
        toolName: "read_attachment",
        label: "Đang đọc tệp đính kèm",
      },
    });
    expect(emitted).toContainEqual({
      type: "tool.finished",
      payload: {
        toolCallId: "read-1",
        toolName: "read_attachment",
        status: "succeeded",
        summary: "Đã đọc tệp đính kèm",
      },
    });
    const emittedJson = JSON.stringify(emitted);
    expect(emittedJson).not.toContain("PRIVATE_QUERY");
    expect(emittedJson).not.toContain("PRIVATE_BODY");
    const logJson = JSON.stringify(logs);
    expect(logJson).not.toContain("PRIVATE_QUERY");
    expect(logJson).not.toContain("PRIVATE_BODY");
  });

  it.each([
    ["auto", { mode: "auto" as const }],
    ["ask", { mode: "ask" as const }],
    [
      "explicit task proposal",
      { mode: "auto" as const, intent: "task_proposal" as const },
    ],
  ])(
    "offers and executes document search in %s mode",
    async (_label, memory) => {
      const session = mockSession();
      session.run.mockResolvedValueOnce(windowResult());
      completionCreate
        .mockResolvedValueOnce(
          response(
            call("mode-search", "search_attachment", {
              attachmentId: ATTACHMENT_ID,
              query: "deadline",
            }),
          ),
        )
        .mockResolvedValueOnce(done);

      await expect(
        agentService.chatWithMcp(
          "Find the deadline",
          context,
          documentMemory(memory),
        ),
      ).resolves.toBe("Done");

      expect(toolNames(completionCreate.mock.calls[0][0])).toEqual(
        expect.arrayContaining(["read_attachment", "search_attachment"]),
      );
      expect(session.run).toHaveBeenCalledWith(
        {
          tool: "search_attachment",
          args: { attachmentId: ATTACHMENT_ID, query: "deadline" },
        },
        expect.any(AbortSignal),
      );
      expect(session.close).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["skill opening", { skillOpening: "en" as const }],
    [
      "task opening",
      {
        taskOpening: {
          locale: "en" as const,
          title: "Review contract",
          status: "in-progress",
          priority: "Medium",
        },
      },
    ],
  ])("hides and rejects document tools during %s", async (_label, memory) => {
    const session = mockSession();
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("opening-read", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        ),
      )
      .mockImplementationOnce(
        async (payload: {
          messages: ChatCompletionMessageParam[];
          tools?: Array<{ function?: { name?: string } }>;
        }) => {
          expect(toolNames(payload)).not.toContain("read_attachment");
          expect(toolNames(payload)).not.toContain("search_attachment");
          expect(toolResultFor(payload.messages, "opening-read")).toMatchObject(
            {
              isError: true,
              code: "TOOL_NOT_ALLOWED",
              executed: false,
            },
          );
          return done;
        },
      );

    await expect(
      agentService.chatWithMcp("Continue", context, documentMemory(memory)),
    ).resolves.toBe("Done");

    expect(createDocumentSessionMock).not.toHaveBeenCalled();
    expect(session.run).not.toHaveBeenCalled();
  });

  it.each(["write-first", "read-first"])(
    "gates a workspace write before any document call in a %s batch",
    async (order) => {
      mockSession();
      mockWorkspaceCatalog();
      const write = vi
        .spyOn(taskWriteService, "create")
        .mockResolvedValue({ task: {} } as never);
      const calls =
        order === "write-first"
          ? [
              call("batch-write", "orbit_create_task", createArgs),
              call("batch-read", "read_attachment", {
                attachmentId: ATTACHMENT_ID,
              }),
            ]
          : [
              call("batch-read", "read_attachment", {
                attachmentId: ATTACHMENT_ID,
              }),
              call("batch-write", "orbit_create_task", createArgs),
            ];
      completionCreate.mockResolvedValueOnce(response(...calls));

      const result = await agentService.chatWithMcp(
        "Review changes",
        context,
        documentMemory({ mode: "auto" }),
      );

      expect(write).not.toHaveBeenCalled();
      expect(createDocumentSessionMock).not.toHaveBeenCalled();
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
                  data: { title: createArgs.title },
                },
              ],
            },
          },
        },
      });
    },
  );

  it("keeps the document write guard sticky for later provider rounds", async () => {
    const session = mockSession();
    session.run.mockResolvedValueOnce(windowResult());
    mockWorkspaceCatalog();
    const write = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValue({ task: {} } as never);
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("sticky-read", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        ),
      )
      .mockResolvedValueOnce(
        response(call("sticky-write", "orbit_create_task", createArgs)),
      );

    const result = await agentService.chatWithMcp(
      "Read then review changes",
      context,
      documentMemory({ mode: "auto" }),
    );

    expect(session.run).toHaveBeenCalledTimes(1);
    expect(write).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      interactiveSurface: {
        spec: {
          workspace: {
            state: "ready",
            commands: [
              { action: "task.create", data: { title: createArgs.title } },
            ],
          },
        },
      },
    });
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("keeps a document proposal guarded when the continuation only updates the created task", async () => {
    const update = vi
      .spyOn(taskWriteService, "update")
      .mockResolvedValue({ task: {} } as never);
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("guarded-write", "orbit_update_task", {
            taskId: CREATED_TASK_ID,
            idempotencyKey: "document-continuation-1234567890",
            changes: { status: "completed" },
          }),
        ),
      )
      .mockResolvedValueOnce(done);

    await agentService.chatWithMcp(
      "Continue",
      context,
      documentMemory({
        mode: "ask",
        documentProposalGuard: true,
        proposalResolution: {
          proposalId: "proposal-source",
          sourceTurnId: "turn-source",
          toolCallId: "call-propose",
          status: "created",
          createdTasks: [
            {
              itemId: "item-1",
              taskId: CREATED_TASK_ID,
              title: "Created task",
            },
          ],
        },
      }),
    );

    expect(
      toolResultFor(
        completionCreate.mock.calls[1][0].messages,
        "guarded-write",
      ),
    ).toMatchObject({
      isError: true,
      code: "WRITE_FORBIDDEN",
      executed: false,
    });
    expect(update).not.toHaveBeenCalled();
    expect(createDocumentSessionMock).not.toHaveBeenCalled();
  });

  it("refuses direct writes in a proposal continuation that requests a document tool", async () => {
    const session = mockSession();
    session.run.mockResolvedValueOnce(windowResult());
    const update = vi
      .spyOn(taskWriteService, "update")
      .mockResolvedValue({ task: {} } as never);
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("continuation-write", "orbit_update_task", {
            taskId: CREATED_TASK_ID,
            idempotencyKey: "document-continuation-1234567890",
            changes: { status: "completed" },
          }),
          call("continuation-read", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        ),
      )
      .mockImplementationOnce(
        async (payload: { messages: ChatCompletionMessageParam[] }) => {
          expect(
            toolResultFor(payload.messages, "continuation-write"),
          ).toMatchObject({
            isError: true,
            code: "WRITE_FORBIDDEN",
            executed: false,
          });
          expect(
            toolResultFor(payload.messages, "continuation-read"),
          ).toMatchObject({
            ok: true,
            attachmentId: ATTACHMENT_ID,
          });
          return done;
        },
      );

    const reply = await agentService.chatWithMcp(
      "Continue",
      context,
      documentMemory({
        mode: "ask",
        proposalResolution: {
          proposalId: "proposal-source",
          sourceTurnId: "turn-source",
          toolCallId: "call-propose",
          status: "created",
          createdTasks: [
            {
              itemId: "item-1",
              taskId: CREATED_TASK_ID,
              title: "Created task",
            },
          ],
        },
      }),
    );

    expect(reply).toBe("Done");
    expect(toolNames(completionCreate.mock.calls[0][0])).toEqual(
      expect.arrayContaining(["read_attachment", "search_attachment"]),
    );
    expect(update).not.toHaveBeenCalled();
    expect(session.run).toHaveBeenCalledTimes(1);
  });

  it("hides document tools when no discoverable document is supplied", async () => {
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("no-docs", "read_attachment", { attachmentId: ATTACHMENT_ID }),
        ),
      )
      .mockImplementationOnce(
        async (payload: {
          messages: ChatCompletionMessageParam[];
          tools?: Array<{ function?: { name?: string } }>;
        }) => {
          expect(toolNames(payload)).not.toContain("read_attachment");
          expect(toolNames(payload)).not.toContain("search_attachment");
          expect(toolResultFor(payload.messages, "no-docs")).toMatchObject({
            isError: true,
            code: "TOOL_NOT_ALLOWED",
            executed: false,
          });
          return done;
        },
      );

    await expect(
      agentService.chatWithMcp("Read attachment", context, {
        conversationId: CONVERSATION_ID,
      }),
    ).resolves.toBe("Done");

    expect(createDocumentSessionMock).not.toHaveBeenCalled();
  });

  it("rejects forged tool names, extra authorization fields, blank queries and unadvertised IDs before I/O", async () => {
    const session = mockSession();
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("forged-tool", "delete_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
          call("unknown-attachment", "read_attachment", {
            attachmentId: OTHER_ATTACHMENT_ID,
          }),
          call("forged-user", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
            userId: USER_ID,
          }),
          call("blank-search", "search_attachment", {
            attachmentId: ATTACHMENT_ID,
            query: "   ",
          }),
        ),
      )
      .mockImplementationOnce(
        async (payload: { messages: ChatCompletionMessageParam[] }) => {
          expect(toolResultFor(payload.messages, "forged-tool")).toMatchObject({
            isError: true,
            code: "TOOL_NOT_ALLOWED",
            executed: false,
          });
          expect(
            toolResultFor(payload.messages, "unknown-attachment"),
          ).toMatchObject({
            isError: true,
            code: "TOOL_NOT_ALLOWED",
            executed: false,
          });
          expect(toolResultFor(payload.messages, "forged-user")).toMatchObject({
            isError: true,
            code: "INVALID_TOOL_ARGUMENTS",
            executed: false,
          });
          expect(toolResultFor(payload.messages, "blank-search")).toMatchObject(
            {
              isError: true,
              code: "INVALID_TOOL_ARGUMENTS",
              executed: false,
            },
          );
          return done;
        },
      );

    await expect(
      agentService.chatWithMcp("Read attachment", context, documentMemory()),
    ).resolves.toBe("Done");

    expect(createDocumentSessionMock).not.toHaveBeenCalled();
    expect(session.run).not.toHaveBeenCalled();
  });

  it("rejects duplicate document call IDs in one provider response", async () => {
    const session = mockSession();
    completionCreate.mockResolvedValueOnce(
      response(
        call("duplicate-read", "read_attachment", {
          attachmentId: ATTACHMENT_ID,
        }),
        call("duplicate-read", "search_attachment", {
          attachmentId: ATTACHMENT_ID,
          query: "deadline",
        }),
      ),
    );

    await expect(
      agentService.chatWithMcp("Read attachment", context, documentMemory()),
    ).rejects.toMatchObject({ code: AI_ERROR.RESPONSE_INVALID.code });
    expect(createDocumentSessionMock).not.toHaveBeenCalled();
    expect(session.run).not.toHaveBeenCalled();
  });

  it("rejects a document call ID reused across provider rounds", async () => {
    const session = mockSession();
    session.run.mockResolvedValue(windowResult());
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("reused-read", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        ),
      )
      .mockResolvedValueOnce(
        response(
          call("reused-read", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        ),
      );

    await expect(
      agentService.chatWithMcp("Read attachment", context, documentMemory()),
    ).rejects.toMatchObject({ code: AI_ERROR.RESPONSE_INVALID.code });
    expect(session.run).toHaveBeenCalledTimes(1);
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("rejects a document call when the turn budget is exhausted", async () => {
    const session = mockSession();
    let now = 0;
    const tightBudget = createAgentBudget(() => now, 20_000);
    completionCreate
      .mockImplementationOnce(async () => {
        now = 12_000;
        return response(
          call("late-read", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        );
      })
      .mockResolvedValueOnce(done);

    const reply = await agentService.chatWithMcp(
      "Read attachment",
      context,
      documentMemory({ budget: tightBudget }),
    );

    expect(reply).toBe("Done");
    expect(completionCreate.mock.calls[1][0]).toMatchObject({
      tool_choice: "none",
    });
    expect(
      toolResultFor(completionCreate.mock.calls[1][0].messages, "late-read"),
    ).toMatchObject({
      isError: true,
      code: "TURN_BUDGET_EXHAUSTED",
      executed: false,
    });
    expect(createDocumentSessionMock).not.toHaveBeenCalled();
    expect(session.run).not.toHaveBeenCalled();
  });

  it("rejects a document call before constructing a signal when no per-call time remains", async () => {
    const session = mockSession();
    const providerTimeoutMs = vi.fn((_finalOnly: boolean) => 100);
    const budget: AgentBudget = {
      remainingMs: () => 20_000,
      elapsedMs: () => 0,
      canStartAction: () => true,
      providerTimeoutMs,
    };
    completionCreate
      .mockImplementationOnce(async () => {
        providerTimeoutMs.mockReturnValueOnce(0);
        return response(
          call("no-time", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        );
      })
      .mockResolvedValueOnce(done);

    const reply = await agentService.chatWithMcp(
      "Read attachment",
      context,
      documentMemory({ budget }),
    );

    expect(reply).toBe("Done");
    expect(
      toolResultFor(completionCreate.mock.calls[1][0].messages, "no-time"),
    ).toMatchObject({
      isError: true,
      code: "TURN_BUDGET_EXHAUSTED",
      executed: false,
    });
    expect(createDocumentSessionMock).not.toHaveBeenCalled();
    expect(session.run).not.toHaveBeenCalled();
  });

  it("clamps the per-call deadline and maps a local timeout without cancelling the turn", async () => {
    const session = mockSession();
    let sawAbort = false;
    session.run.mockImplementationOnce(
      async (_request: unknown, signal: AbortSignal) => {
        const { promise, resolve } = Promise.withResolvers<void>();
        if (signal.aborted) {
          sawAbort = true;
          resolve();
        } else {
          signal.addEventListener(
            "abort",
            () => {
              sawAbort = true;
              resolve();
            },
            { once: true },
          );
        }
        await promise;
        return {
          ok: false,
          code: "ATTACHMENT_TIMEOUT",
          message: "Attachment reading timed out.",
        };
      },
    );
    const providerTimeoutMs = vi.fn((_finalOnly: boolean) => 100);
    const budget: AgentBudget = {
      remainingMs: () => 20_000,
      elapsedMs: () => 0,
      canStartAction: () => true,
      providerTimeoutMs,
    };
    completionCreate
      .mockImplementationOnce(async () => {
        providerTimeoutMs.mockReturnValueOnce(15);
        return response(
          call("timeout-read", "read_attachment", {
            attachmentId: ATTACHMENT_ID,
          }),
        );
      })
      .mockResolvedValueOnce(done);

    const reply = await agentService.chatWithMcp(
      "Read attachment",
      context,
      documentMemory({ budget }),
    );

    expect(reply).toBe("Done");
    expect(sawAbort).toBe(true);
    expect(
      toolResultFor(completionCreate.mock.calls[1][0].messages, "timeout-read"),
    ).toMatchObject({
      isError: true,
      code: "ATTACHMENT_TIMEOUT",
      executed: false,
    });
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("stops an in-flight document read on cancellation without emitting late success", async () => {
    const controller = new AbortController();
    const session = mockSession();
    session.run.mockImplementationOnce(async () => {
      controller.abort();
      return windowResult({
        items: [{ unit: 1, offset: 0, text: "LATE_BODY", partial: false }],
      });
    });
    async function* firstRound() {
      yield streamChunk({
        tool_calls: [
          {
            index: 0,
            id: "stop-read",
            type: "function",
            function: {
              name: "read_attachment",
              arguments: JSON.stringify({ attachmentId: ATTACHMENT_ID }),
            },
          },
        ],
      });
      yield streamChunk({}, "tool_calls");
    }
    completionCreate.mockResolvedValueOnce(firstRound());
    const emitted: Array<{ type: string; payload: unknown }> = [];
    const checkpoints: ChatCompletionMessageParam[][] = [];
    const stream: AgentStreamHooks = {
      signal: controller.signal,
      emit: async (event) => {
        emitted.push(event as { type: string; payload: unknown });
      },
    };

    await expect(
      agentService.chatWithMcp(
        "Read attachment",
        context,
        documentMemory({
          turnId: "turn-stop-document",
          stream,
          checkpoint: async (messages) => {
            checkpoints.push(structuredClone(messages));
          },
        }),
      ),
    ).rejects.toMatchObject({ code: AI_ERROR.PROVIDER_TIMEOUT.code });

    expect(completionCreate).toHaveBeenCalledTimes(1);
    expect(session.run).toHaveBeenCalledTimes(1);
    expect(emitted).toContainEqual({
      type: "tool.started",
      payload: {
        toolCallId: "stop-read",
        toolName: "read_attachment",
        label: "Đang đọc tệp đính kèm",
      },
    });
    expect(emitted).toContainEqual({
      type: "tool.finished",
      payload: {
        toolCallId: "stop-read",
        toolName: "read_attachment",
        status: "failed",
        summary: "Không đọc được tệp đính kèm",
      },
    });
    expect(
      emitted.some((event) => {
        if (event.type !== "tool.finished") return false;
        const payload = event.payload;
        if (!payload || typeof payload !== "object") return false;
        return (
          "status" in payload &&
          payload.status !== undefined &&
          payload.status === "succeeded"
        );
      }),
    ).toBe(false);
    expect(JSON.stringify(emitted)).not.toContain("LATE_BODY");
    expect(JSON.stringify(checkpoints)).not.toContain("LATE_BODY");
    expect(session.close).toHaveBeenCalledTimes(1);
  });

  it("allows 20 sequential document reads and then makes one final-only response", async () => {
    const session = mockSession();
    session.run.mockImplementation(
      async (request: {
        tool: string;
        args: { attachmentId: string; start?: number; end?: number };
      }) => {
        const unit = request.args.start ?? 1;
        return windowResult({
          total: 20,
          items: [{ unit, offset: 0, text: `line ${unit}`, partial: false }],
        });
      },
    );
    for (let index = 1; index <= 20; index++) {
      completionCreate.mockResolvedValueOnce(
        response(
          call(`read-${index}`, "read_attachment", {
            attachmentId: ATTACHMENT_ID,
            start: index,
            end: index,
          }),
        ),
      );
    }
    completionCreate.mockResolvedValueOnce(done);

    const reply = await agentService.chatWithMcp(
      "Read every line",
      context,
      documentMemory({ mode: "auto" }),
    );

    expect(reply).toBe("Done");
    expect(completionCreate).toHaveBeenCalledTimes(21);
    expect(
      completionCreate.mock.calls
        .slice(0, 20)
        .every(([payload]) => payload.tool_choice === "auto"),
    ).toBe(true);
    expect(completionCreate.mock.calls[20][0]).toMatchObject({
      tool_choice: "none",
    });
    expect(completionCreate.mock.calls[20][0].messages.at(-1)).toMatchObject({
      role: "tool",
      tool_call_id: "read-20",
    });
    expect(session.run).toHaveBeenCalledTimes(20);
    expect(session.close).toHaveBeenCalledTimes(1);
  });
});
