import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import request from "supertest";

const completion = vi.hoisted(() => vi.fn());
const storedObjects = vi.hoisted(() => new Map<string, Buffer>());

vi.mock("../src/shared/libs/aiClient.js", () => ({
  getAiClient: () => ({ chat: { completions: { create: completion } } }),
}));

vi.mock("../src/shared/libs/objectStorage.js", async () => {
  const { Readable } = await import("node:stream");
  return {
    objectStorage: {
      put: async (key: string, data: Buffer) => {
        storedObjects.set(key, Buffer.from(data));
      },
      get: async (key: string) => {
        const data = storedObjects.get(key);
        if (!data) {
          const error = new Error("NoSuchKey") as Error & { code?: string };
          error.code = "NoSuchKey";
          throw error;
        }
        return Readable.from(data);
      },
      remove: async (key: string) => {
        storedObjects.delete(key);
      },
    },
  };
});

import { hasChatTestMongo } from "./helpers/chatMongo.js";
import {
  app,
  api,
  seedAccounts,
  setupAdminDb,
  teardownAdminDb,
} from "./helpers/adminFixture.js";
import { wireModules } from "../src/bootstrap.js";
import User from "../src/modules/users/user.model.js";
import type { IUserDocument } from "../src/modules/users/index.js";
import Task from "../src/modules/tasks/task.model.js";
import Category from "../src/modules/categories/category.model.js";
import Project from "../src/modules/projects/project.model.js";
import Stat from "../src/modules/stats/stat.model.js";
import { McpWriteReceipt } from "../src/modules/tasks/taskCommand.repository.js";
import Conversation from "../src/modules/chat/conversations/models/conversation.model.js";
import ChatTurn from "../src/modules/chat/streaming/models/ChatTurn.js";
import TaskProposal from "../src/modules/a2ui/models/TaskProposal.js";
import ExternalConnection from "../src/modules/integrations/models/externalConnection.model.js";
import UserSkill from "../src/modules/skills/userSkill.model.js";
import UserSkillQuota from "../src/modules/skills/userSkillQuota.model.js";
import {
  contextualUiService,
  workspaceUiService,
} from "../src/modules/a2ui/index.js";
import { resolveUserIntegrationContext } from "../src/modules/integrations/index.js";
import {
  createMcpRouter,
  createOrbitMcpServer,
} from "../src/modules/mcp/index.js";

type Account = {
  id: string;
  token: string;
  refreshToken: string;
  email: string;
  password: string;
};
type Accounts = {
  admin: Account;
  peer: Account;
  user: Account;
  other: Account;
};
type ActorKey = "admin" | "user";

const mcpConfig = {
  enabled: true,
  host: "127.0.0.1",
  port: 1,
  allowedOrigins: [],
};
const mcpApp = express();
mcpApp.use(
  "/mcp",
  createMcpRouter(mcpConfig, async () => {}),
);
let mcpListener: Server | undefined;
let mcpUrl = "";

async function getAccountDoc(id: string) {
  const user = await User.findById(id);
  if (!user) throw new Error("Seeded account disappeared");
  return user;
}

async function withPublicClient<T>(
  token: string,
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ name: "admin-public-tools", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers: { Authorization: `Bearer ${token}` } },
  });
  try {
    await client.connect(transport);
    return await run(client);
  } finally {
    await client.close().catch(() => {});
  }
}

async function withOrbitClient<T>(
  user: IUserDocument,
  scopes: string[],
  run: (client: Client) => Promise<T>,
): Promise<T> {
  const server = createOrbitMcpServer({
    user,
    scopes,
    requestId: randomUUID(),
  });
  const client = new Client({ name: "admin-internal-tools", version: "1.0" });
  const [serverTransport, clientTransport] =
    InMemoryTransport.createLinkedPair();
  try {
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    return await run(client);
  } finally {
    await client.close().catch(() => {});
    await server.close().catch(() => {});
  }
}

function toolNamesFromProviderCall(callIndex: number): string[] {
  const payload = completion.mock.calls[callIndex]?.[0] as {
    tools?: Array<{ function?: { name?: string } }>;
  };
  return (payload?.tools ?? [])
    .map((tool) => tool.function?.name)
    .filter((name): name is string => typeof name === "string")
    .sort();
}

function toolErrorMessage(result: unknown): string {
  if (!result || typeof result !== "object" || !("content" in result))
    return "";
  const content = result.content;
  if (!Array.isArray(content)) return "";
  const first = content[0];
  if (!first || typeof first !== "object" || !("text" in first)) return "";
  return typeof first.text === "string" ? first.text : "";
}

const createConversation = async (token: string) => {
  const conversationId = randomUUID();
  const created = await api(token)
    .post("/api/ai/conversations")
    .send({ conversationId });
  expect(created.status).toBe(201);
  return conversationId;
};

const createHttpTask = async (token: string, title: string) => {
  const response = await api(token).post("/api/tasks").send({ title });
  expect(response.status).toBe(201);
  return {
    id: String(response.body.task._id ?? response.body.task.id),
    title,
  };
};

const insertConnector = async (userId: string, marker: string) =>
  ExternalConnection.create({
    userId,
    provider: "google",
    transport: "builtin_oauth",
    externalAccountId: marker,
    accountEmail: `${marker}@example.test`,
    accountDisplayName: marker,
    accountType: "personal",
    tenantId: null,
    status: "connected",
    services: { gmail: { enabled: true, status: "active", reasonCode: null } },
    grantedScopes: ["https://www.googleapis.com/auth/gmail.readonly"],
    encryptedAccessToken: "v1:test:test:test",
    encryptedRefreshToken: null,
    tokenExpiresAt: new Date(Date.now() + 3600_000),
    keyVersion: 1,
  });

async function persistConversationTurn(
  userId: string,
  surface: Record<string, unknown>,
) {
  const conversationId = randomUUID();
  const turnId = `turn-${randomUUID()}`;
  await Conversation.create({
    _id: conversationId,
    userId,
    title: "Tool parity test",
    sequence: 1,
  });
  await ChatTurn.create({
    _id: turnId,
    userId,
    conversationId,
    sequence: 1,
    requestId: randomUUID(),
    userInput: "Run action",
    status: "completed",
    mode: "auto",
    executionToken: randomUUID(),
    interactions: [],
    response: "Ready",
    uiSurface: surface,
    messages: [],
    activities: [],
    expiresAt: new Date(Date.now() + 60_000),
  });
  return { conversationId, turnId, surfaceId: String(surface.surfaceId) };
}

describe.skipIf(!hasChatTestMongo())(
  "admin personal MCP, Agent and A2UI parity",
  () => {
    beforeAll(async () => {
      await setupAdminDb();
      wireModules();
      await Promise.all([
        Task.init(),
        Category.init(),
        Project.init(),
        Stat.init(),
        McpWriteReceipt.init(),
        Conversation.init(),
        ChatTurn.init(),
        TaskProposal.init(),
        ExternalConnection.init(),
        UserSkill.init(),
        UserSkillQuota.init(),
      ]);
      vi.stubEnv("AI_MODEL_NAME", "test-model");
      vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "true");
      vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
      vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
      vi.stubEnv("A2UI_FORMS_ENABLED", "true");
      vi.stubEnv("A2UI_CONTEXTUAL_ACTIONS_ENABLED", "true");
      const listenerReady = Promise.withResolvers<Server>();
      mcpListener = mcpApp.listen(0, "127.0.0.1", () =>
        listenerReady.resolve(mcpListener!),
      );
      mcpListener = await listenerReady.promise;
      mcpConfig.port = (mcpListener.address() as AddressInfo).port;
      mcpUrl = `http://127.0.0.1:${mcpConfig.port}/mcp`;
    }, 30000);

    afterAll(async () => {
      try {
        if (mcpListener) {
          const listener = mcpListener;
          mcpListener = undefined;
          await new Promise<void>((resolve) => {
            if (!listener.listening) {
              resolve();
              return;
            }
            listener.close(() => resolve());
            listener.closeAllConnections?.();
          });
        }
      } finally {
        try {
          await teardownAdminDb();
        } finally {
          vi.unstubAllEnvs();
        }
      }
    });

    beforeEach(() => {
      completion.mockReset();
      vi.stubEnv("AI_MODEL_NAME", "test-model");
    });

    it("lists identical public MCP tools for USER and ADMIN, hides admin/external/write tools and scopes task reads", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      const adminTask = await createHttpTask(
        accounts.admin.token,
        `public-admin-${randomUUID()}`,
      );
      const userTask = await createHttpTask(
        accounts.user.token,
        `public-user-${randomUUID()}`,
      );

      const adminToolNames = await withPublicClient(
        accounts.admin.token,
        async (client) =>
          (await client.listTools()).tools.map((tool) => tool.name),
      );
      const userToolNames = await withPublicClient(
        accounts.user.token,
        async (client) =>
          (await client.listTools()).tools.map((tool) => tool.name),
      );
      const publicToolNames = adminToolNames;
      expect(adminToolNames.sort()).toEqual(userToolNames.sort());
      expect(adminToolNames.some((name) => name.startsWith("admin_"))).toBe(
        false,
      );
      expect(
        publicToolNames.some((name) => /^(gmail|teams|outlook)_/.test(name)),
      ).toBe(false);
      expect(publicToolNames).toContain("orbit_list_tasks");
      expect(publicToolNames).not.toContain("orbit_create_task");

      await withPublicClient(accounts.admin.token, async (client) => {
        const tools = (await client.listTools()).tools;
        expect(tools.some((tool) => tool.name === "orbit_create_task")).toBe(
          false,
        );
        const listed = await client.callTool({
          name: "orbit_list_tasks",
          arguments: {},
        });
        expect(listed.isError).not.toBe(true);
        const page = listed.structuredContent as {
          data: Array<{ id: string; title: string }>;
        };
        expect(page.data.map((task) => task.title)).toContain(adminTask.title);
        expect(page.data.map((task) => task.title)).not.toContain(
          userTask.title,
        );

        const own = await client.callTool({
          name: "orbit_get_task",
          arguments: { taskId: adminTask.id },
        });
        expect(own.isError).not.toBe(true);
        const foreign = await client.callTool({
          name: "orbit_get_task",
          arguments: { taskId: userTask.id },
        });
        const missing = await client.callTool({
          name: "orbit_get_task",
          arguments: { taskId: String(new mongoose.Types.ObjectId()) },
        });
        expect(foreign.isError).toBe(true);
        expect(missing.isError).toBe(true);
        expect(toolErrorMessage(foreign)).toBe(toolErrorMessage(missing));
        expect(toolErrorMessage(foreign)).not.toContain(accounts.user.email);
        expect(toolErrorMessage(foreign)).not.toContain("public-user-");
      });

      await withPublicClient(accounts.user.token, async (client) => {
        const foreign = await client.callTool({
          name: "orbit_get_task",
          arguments: { taskId: adminTask.id },
        });
        expect(foreign.isError).toBe(true);
        const own = await client.callTool({
          name: "orbit_get_task",
          arguments: { taskId: userTask.id },
        });
        expect(own.isError).not.toBe(true);
      });
    });

    it("rejects expired public MCP tokens while allowing both active roles", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      const decoded = jwt.decode(accounts.admin.token) as jwt.JwtPayload;
      const { exp: _exp, iat: _iat, ...claims } = decoded;
      const expired = jwt.sign(
        { ...claims, id: accounts.admin.id },
        process.env.JWT_SECRET!,
        { expiresIn: -10 },
      );
      const response = await request(mcpApp)
        .post("/mcp")
        .set("Host", `127.0.0.1:${mcpConfig.port}`)
        .set("Authorization", `Bearer ${expired}`)
        .set("Accept", "application/json, text/event-stream")
        .send({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: {
            protocolVersion: "2025-11-25",
            capabilities: {},
            clientInfo: { name: "expired-test", version: "1" },
          },
        });
      expect(response.status).toBe(401);
      expect(response.headers["cache-control"]).toBe("no-store");
    });

    it("discovers the same internal Agent tools for both roles and executes own writes while denying foreign writes", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      const adminTask = await createHttpTask(
        accounts.admin.token,
        `agent-admin-${randomUUID()}`,
      );
      const userTask = await createHttpTask(
        accounts.user.token,
        `agent-user-${randomUUID()}`,
      );
      const agentToolNames: Record<ActorKey, string[]> = {
        admin: [],
        user: [],
      };

      for (const key of ["admin", "user"] as const) {
        const actor = accounts[key];
        const conversationId = await createConversation(actor.token);
        completion.mockResolvedValueOnce({
          choices: [{ message: { role: "assistant", content: "Done" } }],
        });
        const response = await api(actor.token).post("/api/ai/chat-mcp").send({
          conversationId,
          requestId: randomUUID(),
          userInput: "Say hello",
        });
        expect(response.status).toBe(200);
        expect(response.body.status).toBe("completed");
        expect(completion).toHaveBeenCalled();
        agentToolNames[key] = toolNamesFromProviderCall(0);
        expect(agentToolNames[key]).toEqual(
          expect.arrayContaining([
            "orbit_list_tasks",
            "orbit_create_task",
            "orbit_update_task",
            "orbit_apply_workspace",
            "list_skills",
            "read_skill",
          ]),
        );
        expect(
          agentToolNames[key].some((name) => name.startsWith("admin_")),
        ).toBe(false);
      }
      expect(agentToolNames.admin.sort()).toEqual(agentToolNames.user.sort());

      for (const [key, ownTitle, foreignTask] of [
        ["admin", `agent-create-admin-${randomUUID()}`, userTask],
        ["user", `agent-create-user-${randomUUID()}`, adminTask],
      ] as const) {
        const actor = accounts[key];
        const conversationId = await createConversation(actor.token);
        completion
          .mockResolvedValueOnce({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "create-1",
                      type: "function",
                      function: {
                        name: "orbit_create_task",
                        arguments: JSON.stringify({
                          idempotencyKey: randomUUID(),
                          title: ownTitle,
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          })
          .mockResolvedValueOnce({
            choices: [{ message: { role: "assistant", content: "Created" } }],
          });
        const created = await api(actor.token).post("/api/ai/chat-mcp").send({
          conversationId,
          requestId: randomUUID(),
          userInput: "Create my task",
        });
        expect(created.status).toBe(200);
        expect(created.body.status).toBe("completed");
        const ownTask = await Task.findOne({ title: ownTitle });
        expect(ownTask).not.toBeNull();
        const category = await Category.findById(ownTask?.categoryId);
        expect(String(category?.userId)).toBe(actor.id);

        const deniedConversation = await createConversation(actor.token);
        completion
          .mockResolvedValueOnce({
            choices: [
              {
                message: {
                  role: "assistant",
                  content: null,
                  tool_calls: [
                    {
                      id: "foreign-1",
                      type: "function",
                      function: {
                        name: "orbit_update_task",
                        arguments: JSON.stringify({
                          idempotencyKey: randomUUID(),
                          taskId: foreignTask.id,
                          changes: { title: "stolen-title" },
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          })
          .mockResolvedValueOnce({
            choices: [{ message: { role: "assistant", content: "Denied" } }],
          });
        const denied = await api(actor.token).post("/api/ai/chat-mcp").send({
          conversationId: deniedConversation,
          requestId: randomUUID(),
          userInput: "Edit foreign task",
        });
        expect(denied.status).toBe(200);
        expect((await Task.findById(foreignTask.id))?.title).toBe(
          foreignTask.title,
        );
      }
    });

    it("keeps missing tasks:write scope unable to discover or call write tools for both roles", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      for (const key of ["admin", "user"] as const) {
        const actor = accounts[key];
        await withOrbitClient(
          await getAccountDoc(actor.id),
          [],
          async (client) => {
            const tools = (await client.listTools()).tools;
            const names = tools.map((tool) => tool.name);
            expect(names).toContain("orbit_list_tasks");
            expect(names).not.toContain("orbit_create_task");
            expect(
              tools.some((tool) => tool.annotations?.readOnlyHint === false),
            ).toBe(false);
            const result = await client.callTool({
              name: "orbit_create_task",
              arguments: {
                idempotencyKey: randomUUID(),
                title: "must-not-exist",
              },
            });
            expect(result.isError).toBe(true);
          },
        );
      }
    });

    it("executes real MCP task, nested resource and workspace batch tools for own data and denies foreign parents", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      for (const [key, other] of [
        ["admin", accounts.user],
        ["user", accounts.admin],
      ] as const) {
        const doc = await getAccountDoc(accounts[key].id);
        await withOrbitClient(doc, ["tasks:write"], async (client) => {
          const projects = await client.callTool({
            name: "orbit_list_projects",
            arguments: {},
          });
          expect(projects.isError).not.toBe(true);
          const categories = await client.callTool({
            name: "orbit_list_categories",
            arguments: {},
          });
          expect(categories.isError).not.toBe(true);
          const categoryPage = categories.structuredContent as {
            data: Array<{ id: string; name: string }>;
          };
          const ownUncategorized = categoryPage.data.find(
            (category) => category.name === "Uncategorized",
          );
          expect(ownUncategorized).toBeDefined();

          const created = await client.callTool({
            name: "orbit_create_task",
            arguments: {
              idempotencyKey: randomUUID(),
              title: `sdk-task-${key}-${randomUUID()}`,
            },
          });
          expect(created.isError).not.toBe(true);
          const taskId = String(
            (created.structuredContent as { task: { id: string } }).task.id,
          );

          const foreignTask = await createHttpTask(
            other.token,
            `sdk-foreign-${key}-${randomUUID()}`,
          );
          const deniedRead = await client.callTool({
            name: "orbit_get_task",
            arguments: { taskId: foreignTask.id },
          });
          expect(deniedRead.isError).toBe(true);

          const foreignProject = await Project.create({
            userId: other.id,
            name: `foreign-project-${randomUUID()}`,
          });
          const foreignCategory = await Category.create({
            userId: other.id,
            name: `foreign-category-${randomUUID()}`,
          });
          const blockedCreate = await client.callTool({
            name: "orbit_create_task",
            arguments: {
              idempotencyKey: randomUUID(),
              title: `blocked-parent-${randomUUID()}`,
              projectId: String(foreignProject._id),
              categoryId: String(foreignCategory._id),
            },
          });
          expect(blockedCreate.isError).toBe(true);

          const batch = await client.callTool({
            name: "orbit_apply_workspace",
            arguments: {
              idempotencyKey: randomUUID(),
              commands: [
                {
                  key: "project",
                  action: "project.create",
                  data: { name: `sdk-project-${key}-${randomUUID()}` },
                },
                {
                  key: "category",
                  action: "category.create",
                  data: { name: `sdk-category-${key}-${randomUUID()}` },
                },
                {
                  key: "task",
                  action: "task.create",
                  data: {
                    title: `sdk-batch-${key}-${randomUUID()}`,
                    projectId: "$project",
                    categoryId: "$category",
                  },
                },
              ],
            },
          });
          expect(batch.isError).not.toBe(true);
          expect(batch.structuredContent).toMatchObject({
            outcome: "succeeded",
          });

          const foreignBatch = await client.callTool({
            name: "orbit_apply_workspace",
            arguments: {
              idempotencyKey: randomUUID(),
              commands: [
                {
                  key: "foreign",
                  action: "task.update",
                  id: foreignTask.id,
                  changes: { title: "stolen-batch-title" },
                },
              ],
            },
          });
          expect(foreignBatch.isError).not.toBe(true);
          expect(foreignBatch.structuredContent).toMatchObject({
            outcome: "partial",
            failed: { key: "foreign", code: "TASK_0001" },
          });
          expect((await Task.findById(foreignTask.id))?.title).toBe(
            foreignTask.title,
          );

          const foreignProjectRead = await client.callTool({
            name: "orbit_get_project",
            arguments: { id: String(foreignProject._id) },
          });
          expect(foreignProjectRead.isError).toBe(true);
          const foreignCategoryRead = await client.callTool({
            name: "orbit_get_category",
            arguments: { id: String(foreignCategory._id) },
          });
          expect(foreignCategoryRead.isError).toBe(true);

          const foreignTaskUpdate = await client.callTool({
            name: "orbit_update_task",
            arguments: {
              idempotencyKey: randomUUID(),
              taskId: foreignTask.id,
              changes: { title: "stolen-sdk-title" },
            },
          });
          expect(foreignTaskUpdate.isError).toBe(true);
          expect((await Task.findById(foreignTask.id))?.title).toBe(
            foreignTask.title,
          );
          const deleted = await client.callTool({
            name: "orbit_delete_task",
            arguments: {
              idempotencyKey: randomUUID(),
              taskId,
            },
          });
          expect(deleted.isError).not.toBe(true);
        });
      }
    });

    it("allows proposals and A2UI direct writes for both roles while denying foreign conversations", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      for (const [key, otherKey] of [
        ["admin", "user"],
        ["user", "admin"],
      ] as const) {
        const actor = accounts[key];
        const outsider = accounts[otherKey];
        const conversationId = randomUUID();
        await Conversation.create({
          _id: conversationId,
          userId: actor.id,
          title: "Proposal conversation",
          sequence: 1,
        });
        const proposalId = randomUUID();
        const itemId = randomUUID();
        const item = {
          id: itemId,
          title: `proposal-task-${key}-${randomUUID()}`,
          priority: "Medium" as const,
        };
        await TaskProposal.create({
          userId: actor.id,
          conversationId,
          turnId: `proposal-turn-${randomUUID()}`,
          proposalId,
          revision: 1,
          status: "draft",
          protocolVersion: "v0.9",
          catalogId: "urn:orbit:a2ui:task-proposals:v1",
          items: [item],
          selectedItemIds: [item.id],
          createdTasks: [],
        });
        const action = {
          requestId: randomUUID(),
          revision: 1,
          action: "confirm",
          items: [item],
          selectedItemIds: [item.id],
        };
        const foreign = await api(outsider.token)
          .post(
            `/api/ai/conversations/${conversationId}/proposals/${proposalId}/actions`,
          )
          .send({ ...action, requestId: randomUUID() });
        expect(foreign.status).toBe(404);
        expect(await Task.countDocuments({ title: item.title })).toBe(0);

        const owner = await api(actor.token)
          .post(
            `/api/ai/conversations/${conversationId}/proposals/${proposalId}/actions`,
          )
          .send(action);
        expect(owner.status).toBe(200);
        expect(owner.body.data.proposal.status).toBe("created");
        expect(await Task.countDocuments({ title: item.title })).toBe(1);

        const workspaceSurface = await workspaceUiService.prepare(
          {
            resource: "changes",
            commands: [
              {
                key: "project",
                action: "project.create",
                data: { name: `workspace-${key}-${randomUUID()}` },
              },
            ],
          },
          await getAccountDoc(actor.id),
        );
        const workspaceLocation = await persistConversationTurn(
          actor.id,
          workspaceSurface as unknown as Record<string, unknown>,
        );
        const foreignWorkspace = await api(outsider.token)
          .post(
            `/api/ai/conversations/${workspaceLocation.conversationId}/turns/${workspaceLocation.turnId}/surfaces/${workspaceLocation.surfaceId}/workspace-actions`,
          )
          .send({ action: "apply", requestId: randomUUID() });
        expect(foreignWorkspace.status).toBe(404);
        const ownerWorkspace = await api(actor.token)
          .post(
            `/api/ai/conversations/${workspaceLocation.conversationId}/turns/${workspaceLocation.turnId}/surfaces/${workspaceLocation.surfaceId}/workspace-actions`,
          )
          .send({ action: "apply", requestId: randomUUID() });
        expect(ownerWorkspace.status).toBe(200);
        expect(ownerWorkspace.body.result?.outcome).toBe("succeeded");

        const contextualSurface = await contextualUiService.prepare(
          {
            catalogId: "urn:orbit:a2ui:interactive:v3",
            fallbackText: "Create task",
            components: [
              {
                id: "root",
                component: "Column",
                gap: "sm",
                children: ["t", "btn"],
              },
              {
                id: "t",
                component: "Input",
                label: "Title",
                formKey: "f",
                fieldKey: "title",
              },
              { id: "btn", component: "Button", label: "Save", actionKey: "a" },
            ],
            displayData: {},
            forms: {
              f: { purpose: "task.create", fields: { title: "title" } },
            },
            actions: { a: { name: "task.create", formKey: "f" } },
          },
          await getAccountDoc(actor.id),
        );
        const contextualLocation = await persistConversationTurn(
          actor.id,
          contextualSurface as unknown as Record<string, unknown>,
        );
        const actionId = contextualSurface.actionBindings[0]!.id;
        const createdTitle = `contextual-task-${key}-${randomUUID()}`;
        const foreignContextual = await api(outsider.token)
          .post(
            `/api/ai/conversations/${contextualLocation.conversationId}/turns/${contextualLocation.turnId}/surfaces/${contextualLocation.surfaceId}/actions`,
          )
          .send({
            requestId: randomUUID(),
            actionId,
            values: { title: `foreign-${createdTitle}` },
          });
        expect(foreignContextual.status).toBe(404);
        const ownerContextual = await api(actor.token)
          .post(
            `/api/ai/conversations/${contextualLocation.conversationId}/turns/${contextualLocation.turnId}/surfaces/${contextualLocation.surfaceId}/actions`,
          )
          .send({
            requestId: randomUUID(),
            actionId,
            values: { title: createdTitle },
          });
        expect(ownerContextual.status).toBe(200);
        expect(await Task.countDocuments({ title: createdTitle })).toBe(1);
      }
    });

    it("isolates personal skills, conversations, attachments and connectors for both roles", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      const skillIds: Record<ActorKey, string> = { admin: "", user: "" };
      const conversationIds: Record<ActorKey, string> = { admin: "", user: "" };
      const attachmentIds: Record<ActorKey, string> = { admin: "", user: "" };
      const connectorIds: Record<ActorKey, string> = { admin: "", user: "" };

      for (const key of ["admin", "user"] as const) {
        const actor = accounts[key];
        const marker = randomUUID();
        const skill = await api(actor.token)
          .post("/api/ai/skills")
          .send({
            name: `skill-${key}-${marker}`,
            description: "Personal skill",
            instructions: "Private instructions",
            enabled: true,
          });
        expect(skill.status).toBe(201);
        skillIds[key] = skill.body.data.id;

        conversationIds[key] = await createConversation(actor.token);
        const uploaded = await api(actor.token)
          .post(`/api/ai/conversations/${conversationIds[key]}/attachments`)
          .attach(
            "file",
            Buffer.from(`private-${key}-${marker}`),
            `${key}.txt`,
          );
        expect(uploaded.status).toBe(201);
        attachmentIds[key] = uploaded.body.data.id;

        const connector = await insertConnector(
          actor.id,
          `connector-${key}-${marker}`,
        );
        connectorIds[key] = String(connector._id);
      }

      for (const [key, otherKey] of [
        ["admin", "user"],
        ["user", "admin"],
      ] as const) {
        const actor = accounts[key];
        const other = accounts[otherKey];

        const skillList = await api(actor.token).get("/api/ai/skills");
        expect(skillList.status).toBe(200);
        expect(
          (skillList.body.data as Array<{ id: string }>).map((item) => item.id),
        ).toContain(skillIds[key]);
        expect(
          (skillList.body.data as Array<{ id: string }>).map((item) => item.id),
        ).not.toContain(skillIds[otherKey]);
        expect(
          (await api(actor.token).get(`/api/ai/skills/${skillIds[key]}`))
            .status,
        ).toBe(200);
        expect(
          (await api(actor.token).get(`/api/ai/skills/${skillIds[otherKey]}`))
            .status,
        ).toBe(404);
        expect(
          (
            await api(actor.token)
              .put(`/api/ai/skills/${skillIds[otherKey]}`)
              .send({
                expectedVersion: 1,
                name: "Stolen",
                description: "Stolen",
                instructions: "Stolen",
                enabled: true,
              })
          ).status,
        ).toBe(404);

        const ownConversation = await api(actor.token).get(
          `/api/ai/conversations/${conversationIds[key]}`,
        );
        expect(ownConversation.status).toBe(200);
        expect(
          (
            await api(actor.token).get(
              `/api/ai/conversations/${conversationIds[otherKey]}`,
            )
          ).status,
        ).toBe(404);
        const foreignUpload = await api(actor.token)
          .post(
            `/api/ai/conversations/${conversationIds[otherKey]}/attachments`,
          )
          .attach("file", Buffer.from("foreign"), "foreign.txt");
        expect(foreignUpload.status).toBe(404);
        const ownDownload = await api(actor.token).get(
          `/api/ai/conversations/${conversationIds[key]}/attachments/${attachmentIds[key]}`,
        );
        expect(ownDownload.status).toBe(200);
        expect(
          (
            await api(actor.token).get(
              `/api/ai/conversations/${conversationIds[otherKey]}/attachments/${attachmentIds[otherKey]}`,
            )
          ).status,
        ).toBe(404);
        expect(
          (
            await api(actor.token).get(
              `/api/ai/conversations/${conversationIds[key]}/attachments/${attachmentIds[otherKey]}`,
            )
          ).status,
        ).toBe(404);

        const connections = await api(actor.token).get("/api/integrations");
        expect(connections.status).toBe(200);
        const connectionList = connections.body.connections as Array<{
          id: string;
        }>;
        expect(connectionList.map((item) => item.id)).toContain(
          connectorIds[key],
        );
        expect(connectionList.map((item) => item.id)).not.toContain(
          connectorIds[otherKey],
        );
        expect(
          (
            await request(app)
              .patch(`/api/integrations/${connectorIds[otherKey]}/services`)
              .set("Authorization", `Bearer ${actor.token}`)
              .send({ services: { gmail: { enabled: false } } })
          ).status,
        ).toBe(404);
        expect(
          (
            await api(actor.token).delete(
              `/api/integrations/${connectorIds[otherKey]}`,
            )
          ).status,
        ).toBe(404);

        const resolved = await resolveUserIntegrationContext(actor.id);
        expect(
          resolved.summary.some(
            (entry) => entry.source === "gmail" && entry.status === "active",
          ),
        ).toBe(true);
        const foreignResolved = await resolveUserIntegrationContext(other.id);
        expect(foreignResolved.drivers).toHaveLength(1);
        expect(resolved.drivers).toHaveLength(1);
      }
    });

    it("rejects foreign and missing parent resources in tool and HTTP writes without mutating foreign data", async () => {
      const accounts = (await seedAccounts()) as Accounts;
      const userTask = await createHttpTask(
        accounts.user.token,
        `parent-user-${randomUUID()}`,
      );
      const adminCategory = await Category.create({
        userId: accounts.admin.id,
        name: `admin-private-cat-${randomUUID()}`,
      });
      const adminProject = await Project.create({
        userId: accounts.admin.id,
        name: `admin-private-project-${randomUUID()}`,
      });

      await withOrbitClient(
        await getAccountDoc(accounts.user.id),
        ["tasks:write"],
        async (client) => {
          for (const [field, foreignId] of [
            ["categoryId", String(adminCategory._id)],
            ["projectId", String(adminProject._id)],
          ] as const) {
            const foreign = await client.callTool({
              name: "orbit_create_task",
              arguments: {
                idempotencyKey: randomUUID(),
                title: `denied-${field}-${randomUUID()}`,
                [field]: foreignId,
              },
            });
            const missing = await client.callTool({
              name: "orbit_create_task",
              arguments: {
                idempotencyKey: randomUUID(),
                title: `missing-${field}-${randomUUID()}`,
                [field]: String(new mongoose.Types.ObjectId()),
              },
            });
            expect(foreign.isError).toBe(true);
            expect(missing.isError).toBe(true);
            expect(toolErrorMessage(foreign)).toBe(toolErrorMessage(missing));
          }
          const update = await client.callTool({
            name: "orbit_update_task",
            arguments: {
              idempotencyKey: randomUUID(),
              taskId: userTask.id,
              changes: { categoryId: String(adminCategory._id) },
            },
          });
          expect(update.isError).toBe(true);
        },
      );
      expect((await Task.findById(userTask.id))?.title).toBe(userTask.title);
      expect((await Task.findById(userTask.id))?.categoryId).not.toBe(
        adminCategory._id,
      );

      const foreignHttp = await api(accounts.user.token)
        .put(`/api/tasks/${userTask.id}`)
        .send({ projectId: String(adminProject._id) });
      const missingHttp = await api(accounts.user.token)
        .put(`/api/tasks/${userTask.id}`)
        .send({ projectId: String(new mongoose.Types.ObjectId()) });
      expect(foreignHttp.status).toBe(missingHttp.status);
      expect(foreignHttp.body.code).toBe(missingHttp.body.code);
      expect(JSON.stringify(foreignHttp.body)).not.toContain(adminProject.name);
    });
  },
);
