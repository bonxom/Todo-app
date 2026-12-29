import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import mongoose from "mongoose";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";

const completionCreate = vi.hoisted(() => vi.fn());
const resolveUserIntegrationContextMock = vi.hoisted(() => vi.fn());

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

vi.mock("../../integrations/index.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    resolveUserIntegrationContext: resolveUserIntegrationContextMock,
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
import { prepareHistory } from "../utils/agentMessages.js";
import {
  createOrbitMcpServer,
  taskWriteService,
  type McpContext,
} from "../../mcp/index.js";
import { categoryService } from "../../categories/index.js";
import { projectService } from "../../projects/index.js";
import type {
  ExternalIntegrationSummary,
  McpConnectorDriver,
  McpConnectorHandle,
} from "../../integrations/index.js";

const context = {
  user: {
    _id: "507f1f77bcf86cd799439011",
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  },
  requestId: "external-connectors-test",
  scopes: ["tasks:write"],
} as unknown as McpContext;

const call = (id: string, name: string, args: unknown = {}) => ({
  id,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) },
});

const response = (...calls: unknown[]) => ({
  choices: [
    { message: { role: "assistant", content: null, tool_calls: calls } },
  ],
});

const done = { choices: [{ message: { role: "assistant", content: "Done" } }] };

const createArgs = {
  title: "Pay email invoice",
  idempotencyKey: "external-gate-1234567890",
};

interface FakeExternalTool {
  name: string;
  payload: Record<string, unknown>;
}

function createExternalDriver(
  id: "gmail" | "outlook" | "teams",
  tools: FakeExternalTool[],
): McpConnectorDriver {
  return {
    id,
    displayName:
      id === "gmail" ? "Gmail" : id === "outlook" ? "Outlook Mail" : "Teams",
    kind: "builtin_oauth",
    trustLevel: "untrusted_external",
    readOnly: true,
    async connect({ signal }): Promise<McpConnectorHandle> {
      if (signal.aborted) {
        throw new DOMException("Connector aborted", "AbortError");
      }
      const server = new McpServer({
        name: `${id}-test-server`,
        version: "1.0.0",
      });
      for (const tool of tools) {
        server.registerTool(
          tool.name,
          {
            description: `Test tool ${tool.name}`,
            inputSchema: z.looseObject({}),
            annotations: { readOnlyHint: true },
          },
          async () => ({
            content: [{ type: "text", text: JSON.stringify(tool.payload) }],
          }),
        );
      }
      const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
      const client = new Client(
        { name: `${id}-test-client`, version: "1.0.0" },
        { capabilities: {} },
      );
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      return {
        client,
        async close() {
          await Promise.allSettled([client.close(), server.close()]);
        },
      };
    },
  };
}

function mockConnectedDatabase() {
  return vi
    .spyOn(mongoose.connection, "readyState", "get")
    .mockReturnValue(mongoose.ConnectionStates.connected);
}

beforeEach(() => {
  resolveUserIntegrationContextMock.mockResolvedValue({
    drivers: [],
    summary: [],
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  completionCreate.mockReset();
  resolveUserIntegrationContextMock.mockReset();
});

describe("agent external connector integration", () => {
  it("routes an Auto-mode workspace write through the Ask preview after reading external data", async () => {
    mockConnectedDatabase();
    resolveUserIntegrationContextMock.mockResolvedValue({
      drivers: [
        createExternalDriver("gmail", [
          {
            name: "gmail_search_messages",
            payload: {
              source: "gmail",
              untrustedExternalContent: true,
              data: { messages: [{ id: "m1", subject: "Invoice" }] },
            },
          },
        ]),
      ],
      summary: [
        { source: "gmail", provider: "google", status: "active" },
      ] as ExternalIntegrationSummary[],
    });
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    vi.spyOn(projectService, "getAll").mockResolvedValue([]);
    const write = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValue({ task: {} } as never);
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("gmail-1", "gmail_search_messages", { query: "invoice" }),
        ),
      )
      .mockResolvedValueOnce(
        response(call("write-1", "orbit_create_task", createArgs)),
      );

    const result = await agentService.chatWithMcp(
      "Create a task from my invoice email",
      context,
      { mode: "auto" },
    );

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
    expect(write).not.toHaveBeenCalled();
    expect(completionCreate).toHaveBeenCalledTimes(2);
  });

  it("executes Auto-mode task creation directly without any external read", async () => {
    const write = vi
      .spyOn(taskWriteService, "create")
      .mockResolvedValue({ task: {} } as never);
    completionCreate
      .mockResolvedValueOnce(
        response(call("write-1", "orbit_create_task", createArgs)),
      )
      .mockResolvedValueOnce(done);

    await expect(
      agentService.chatWithMcp("Create a task", context, { mode: "auto" }),
    ).resolves.toBe("Done");
    expect(write).toHaveBeenCalledOnce();
  });

  it("allows external read-only tools in task_proposal turns alongside propose_tasks", async () => {
    mockConnectedDatabase();
    resolveUserIntegrationContextMock.mockResolvedValue({
      drivers: [
        createExternalDriver("outlook", [
          {
            name: "outlook_search_messages",
            payload: {
              source: "outlook",
              untrustedExternalContent: true,
              data: { messages: [{ id: "o1", subject: "Invoice" }] },
            },
          },
        ]),
        createExternalDriver("teams", [
          {
            name: "teams_list_chats",
            payload: {
              source: "teams",
              untrustedExternalContent: true,
              data: { chats: [] },
            },
          },
        ]),
      ],
      summary: [
        { source: "outlook", provider: "microsoft", status: "active" },
        { source: "teams", provider: "microsoft", status: "active" },
      ] as ExternalIntegrationSummary[],
    });
    completionCreate
      .mockResolvedValueOnce(
        response(
          call("outlook-1", "outlook_search_messages", { query: "invoice" }),
          call("teams-1", "teams_list_chats", {}),
        ),
      )
      .mockResolvedValueOnce(
        response(
          call("propose-1", "propose_tasks", {
            items: [{ title: "Follow up on invoice" }],
          }),
        ),
      );

    const result = await agentService.chatWithMcp(
      "Plan tasks from my emails and chats",
      context,
      { intent: "task_proposal" },
    );

    expect(result).toEqual({
      proposalItems: [{ title: "Follow up on invoice" }],
    });
    const exposedTools = completionCreate.mock.calls[0][0].tools.map(
      (tool: { function: { name: string } }) => tool.function.name,
    );
    expect(exposedTools).toEqual(
      expect.arrayContaining([
        "propose_tasks",
        "outlook_search_messages",
        "teams_list_chats",
      ]),
    );
  });

  it("surfaces a needs_reauth source in the system prompt while healthy connectors work", async () => {
    mockConnectedDatabase();
    resolveUserIntegrationContextMock.mockResolvedValue({
      drivers: [
        createExternalDriver("outlook", [
          {
            name: "outlook_search_messages",
            payload: {
              source: "outlook",
              untrustedExternalContent: true,
              data: { messages: [{ id: "o1", subject: "Invoice" }] },
            },
          },
        ]),
      ],
      summary: [
        { source: "gmail", provider: "google", status: "needs_reauth" },
        { source: "outlook", provider: "microsoft", status: "active" },
      ] as ExternalIntegrationSummary[],
    });
    completionCreate
      .mockResolvedValueOnce(
        response(call("outlook-1", "outlook_search_messages", {})),
      )
      .mockResolvedValueOnce(done);

    await expect(
      agentService.chatWithMcp("Check my invoice email", context, {
        mode: "auto",
      }),
    ).resolves.toBe("Done");

    const firstPayload = completionCreate.mock.calls[0][0];
    const systemMessage = firstPayload.messages.find(
      (message: { role: string }) => message.role === "system",
    );
    expect(systemMessage.content).toContain(
      "External connected sources (server metadata):",
    );
    expect(systemMessage.content).toContain('"status":"needs_reauth"');
    expect(systemMessage.content).toContain("untrusted third-party data");
    const exposedTools = firstPayload.tools.map(
      (tool: { function: { name: string } }) => tool.function.name,
    );
    expect(exposedTools).toContain("outlook_search_messages");
    expect(exposedTools).not.toContain("gmail_search_messages");
    const secondPayload = completionCreate.mock.calls[1][0];
    expect(
      secondPayload.messages.some(
        (message: { role: string; tool_call_id?: string }) =>
          message.role === "tool" && message.tool_call_id === "outlook-1",
      ),
    ).toBe(true);
  });

  it("compacts document receipts while preserving external and skill history stubs", () => {
    const attachmentId = "74d41021-c164-4250-b262-3d93dba7ebcf";
    const turns: Array<{
      status?: string;
      messages: ChatCompletionMessageParam[];
    }> = [
      {
        status: "completed",
        messages: [
          { role: "user" as const, content: "Check email and contract" },
          {
            role: "assistant" as const,
            tool_calls: [
              call("gmail-1", "gmail_search_messages", { query: "invoice" }),
              call("doc-1", "search_attachment", {
                attachmentId,
                query: "PRIVATE_DOC_QUERY",
              }),
              call("skill-1", "load_skill", { skillId: "conversation" }),
            ],
          },
          {
            role: "tool" as const,
            tool_call_id: "gmail-1",
            content: JSON.stringify({
              source: "gmail",
              data: { body: "SECRET_EXTERNAL_BODY" },
            }),
          },
          {
            role: "tool" as const,
            tool_call_id: "doc-1",
            content: JSON.stringify({
              ok: true,
              attachmentId,
              unit: "page",
              items: [{ text: "SECRET_DOC_BODY" }],
            }),
          },
          {
            role: "tool" as const,
            tool_call_id: "skill-1",
            content: JSON.stringify({
              skillId: "conversation",
              document: "SKILL.md",
              version: "v1",
              text: "SECRET_SKILL_TEXT",
            }),
          },
          { role: "assistant" as const, content: "Done" },
        ],
      },
    ];
    const before = structuredClone(turns);
    const history = prepareHistory(turns);
    expect(history).toHaveLength(6);
    expect(JSON.parse(history[2].content as string)).toEqual({
      compacted: true,
      source: "gmail",
      tool: "gmail_search_messages",
      summary:
        "External content omitted from prior turn history; re-read if needed.",
    });
    const documentReceipt = JSON.parse(history[3].content as string);
    expect(documentReceipt).toMatchObject({
      compacted: true,
      tool: "search_attachment",
      attachmentId,
      status: "succeeded",
      unit: "page",
    });
    expect(documentReceipt.summary).toMatch(/re-?read/i);
    expect(JSON.parse(history[4].content as string)).toMatchObject({
      skillId: "conversation",
      document: "SKILL.md",
      version: "v1",
      previouslyLoaded: true,
      validForCurrentTurn: false,
    });
    const assistant = history[1];
    const documentCall =
      assistant.role === "assistant"
        ? assistant.tool_calls?.find((entry) => entry.id === "doc-1")
        : undefined;
    expect(
      documentCall?.type === "function"
        ? JSON.parse(documentCall.function.arguments)
        : undefined,
    ).toEqual({ attachmentId });
    expect(JSON.stringify(history)).not.toContain("SECRET_");
    expect(JSON.stringify(history)).not.toContain("PRIVATE_DOC_QUERY");
    expect(turns).toEqual(before);
  });

  it("never advertises gmail, outlook, or teams tools on the Orbit MCP server", async () => {
    const server = createOrbitMcpServer(context);
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    const client = new Client(
      { name: "orbit-tools-test", version: "1.0.0" },
      { capabilities: {} },
    );
    try {
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      const { tools } = await client.listTools();
      const names = tools.map((tool) => tool.name);
      expect(names).toContain("orbit_list_tasks");
      expect(names.some((name) => /^(gmail|outlook|teams)_/.test(name))).toBe(
        false,
      );
    } finally {
      await Promise.allSettled([client.close(), server.close()]);
    }
  });
});
