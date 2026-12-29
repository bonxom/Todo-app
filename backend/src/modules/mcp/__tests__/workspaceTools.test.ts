import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createOrbitMcpServer } from "../server.js";
import { McpWriteReceipt } from "../../../modules/tasks/taskCommand.repository.js";
import User from "../../../modules/users/user.model.js";
import Category from "../../../modules/categories/category.model.js";
import Project from "../../../modules/projects/project.model.js";
import Task from "../../../modules/tasks/task.model.js";
import Stat from "../../../modules/stats/stat.model.js";
import type { IUserDocument } from "../../../modules/users/index.js";
import { wireModules } from "../../../bootstrap.js";
const uri = process.env.ORBIT_MCP_TEST_MONGO_URI;
const user = {
  _id: new mongoose.Types.ObjectId(),
  role: "USER",
  status: "ACTIVE",
  sessionVersion: 0,
} as IUserDocument;
const foreign = {
  _id: new mongoose.Types.ObjectId(),
  role: "USER",
  status: "ACTIVE",
  sessionVersion: 0,
} as IUserDocument;
async function session(
  run: (client: Client) => Promise<void>,
  scopes = ["tasks:write"],
  account = user,
) {
  const server = createOrbitMcpServer({
    user: account,
    scopes,
    requestId: randomUUID(),
  });
  const client = new Client({ name: "workspace-test", version: "1" });
  const [s, c] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(s);
    await client.connect(c);
    await run(client);
  } finally {
    await client.close();
    await server.close();
  }
}
const output = (value: unknown) =>
  value as { resource: { id: string; name: string }; deleted?: boolean };
describe.skipIf(!uri)("workspace MCP tools through actual SDK", () => {
  beforeAll(async () => {
    wireModules();
    if (!uri || !/^mongodb:\/\/(127\.0\.0\.1|localhost):\d+\/$/.test(uri))
      throw new Error("Use disposable loopback URI");
    await mongoose.connect(uri, {
      dbName: `orbit_workspace_mcp_${process.pid}_${Date.now()}`,
    });
    await User.collection.insertMany(
      [user, foreign].map((u, i) => ({
        _id: u._id,
        role: "USER",
        status: "ACTIVE",
        sessionVersion: 0,
        accessRevision: 0,
        email: `workspace${i}@example.test`,
      })),
    );
    await Category.create(
      [user, foreign].map((u) => ({ userId: u._id, name: "Uncategorized" })),
    );
    await Promise.all([
      Task.init(),
      Stat.init(),
      Project.init(),
      McpWriteReceipt.init(),
    ]);
  });
  afterAll(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  it.each(["project", "category"])(
    "creates, reads, updates, deletes and exactly replays %s",
    async (kind) => {
      await session(async (client) => {
        const createArgs = {
          idempotencyKey: randomUUID(),
          data: { name: `SDK ${kind}` },
        };
        const created = await client.callTool({
          name: `orbit_create_${kind}`,
          arguments: createArgs,
        });
        expect(created.isError).not.toBe(true);
        const id = output(created.structuredContent).resource.id;
        expect(
          (
            await client.callTool({
              name: `orbit_create_${kind}`,
              arguments: createArgs,
            })
          ).structuredContent,
        ).toEqual(created.structuredContent);
        expect(
          (
            await client.callTool({
              name: `orbit_get_${kind}`,
              arguments: { id },
            })
          ).structuredContent,
        ).toMatchObject({ resource: { id } });
        const conflicting = await client.callTool({
          name: `orbit_create_${kind}`,
          arguments: { ...createArgs, idempotencyKey: randomUUID() },
        });
        expect(conflicting.isError).toBe(true);
        await session(
          async (other) => {
            for (const [action, args] of [
              ["get", { id }],
              [
                "update",
                {
                  id,
                  changes: { name: "Stolen" },
                  idempotencyKey: randomUUID(),
                },
              ],
              ["delete", { id, idempotencyKey: randomUUID() }],
            ] as const) {
              const denied = await other.callTool({
                name: `orbit_${action}_${kind}`,
                arguments: args,
              });
              expect(denied.isError).toBe(true);
              if (action === "get")
                expect(
                  JSON.parse(
                    (denied.content as Array<{ text: string }>)[0].text,
                  ).error,
                ).toMatchObject({ code: "NOT_FOUND", retryable: false });
            }
          },
          ["tasks:write"],
          foreign,
        );
        const updated = await client.callTool({
          name: `orbit_update_${kind}`,
          arguments: {
            idempotencyKey: randomUUID(),
            id,
            changes: { name: `Edited ${kind}` },
          },
        });
        expect(updated.structuredContent).toMatchObject({
          resource: { id, name: `Edited ${kind}` },
        });
        const args = { id, idempotencyKey: randomUUID() };
        const deleted = await client.callTool({
          name: `orbit_delete_${kind}`,
          arguments: args,
        });
        expect(deleted.structuredContent).toMatchObject({
          resource: { id },
          deleted: true,
        });
        expect(
          (
            await client.callTool({
              name: `orbit_delete_${kind}`,
              arguments: args,
            })
          ).structuredContent,
        ).toEqual(deleted.structuredContent);
      });
    },
  );
  it("preserves project completion and completed-project assignment rules", async () => {
    await session(async (client) => {
      const created = await client.callTool({
        name: "orbit_create_project",
        arguments: {
          idempotencyKey: randomUUID(),
          data: { name: "Lifecycle" },
        },
      });
      const projectId = output(created.structuredContent).resource.id;
      const taskResult = await client.callTool({
        name: "orbit_create_task",
        arguments: {
          idempotencyKey: randomUUID(),
          title: "Lifecycle child",
          projectId,
        },
      });
      const taskId = (taskResult.structuredContent as { task: { id: string } })
        .task.id;
      expect(
        (
          await client.callTool({
            name: "orbit_update_project",
            arguments: {
              idempotencyKey: randomUUID(),
              id: projectId,
              changes: { status: "completed" },
            },
          })
        ).isError,
      ).toBe(true);
      for (const status of ["in-progress", "given-up"])
        expect(
          (
            await client.callTool({
              name: "orbit_update_task",
              arguments: {
                idempotencyKey: randomUUID(),
                taskId,
                changes: { status },
              },
            })
          ).isError,
        ).not.toBe(true);
      expect(
        (
          await client.callTool({
            name: "orbit_update_project",
            arguments: {
              idempotencyKey: randomUUID(),
              id: projectId,
              changes: { status: "completed" },
            },
          })
        ).structuredContent,
      ).toMatchObject({ resource: { status: "completed" } });
      expect(
        (
          await client.callTool({
            name: "orbit_create_task",
            arguments: {
              idempotencyKey: randomUUID(),
              title: "Forbidden assignment",
              projectId,
            },
          })
        ).isError,
      ).toBe(true);
      expect(await Task.countDocuments({ title: "Forbidden assignment" })).toBe(
        0,
      );
    });
  });

  it("restricts workspace writes to active personal roles with tasks:write", async () => {
    const adminUser = {
      ...user,
      role: "ADMIN",
      status: "ACTIVE",
    } as IUserDocument;
    const suspendedUser = {
      ...user,
      role: "ADMIN",
      status: "SUSPENDED",
    } as IUserDocument;
    for (const [scopes, account, allowed] of [
      [[], user, false],
      [["tasks:write"], suspendedUser, false],
      [["tasks:write"], adminUser, true],
    ] as const) {
      await session(
        async (client) => {
          const tools = (await client.listTools()).tools;
          expect(tools.some((tool) => tool.name === "orbit_get_project")).toBe(
            true,
          );
          expect(
            tools.some((tool) => tool.annotations?.readOnlyHint === false),
          ).toBe(allowed);
        },
        [...scopes],
        account as IUserDocument,
      );
    }
  });
  it("protects Uncategorized and exposes bounded workflow with partial results", async () => {
    await session(async (client) => {
      const category = await Category.findOne({
        userId: user._id,
        name: "Uncategorized",
      });
      for (const action of ["update", "delete"])
        expect(
          (
            await client.callTool({
              name: `orbit_${action}_category`,
              arguments: {
                id: String(category?._id),
                idempotencyKey: randomUUID(),
                ...(action === "update"
                  ? { changes: { name: "renamed" } }
                  : {}),
              },
            })
          ).isError,
        ).toBe(true);
      const result = await client.callTool({
        name: "orbit_apply_workspace",
        arguments: {
          idempotencyKey: randomUUID(),
          commands: [
            {
              key: "p",
              action: "project.create",
              data: { name: "SDK workflow" },
            },
            {
              key: "t",
              action: "task.create",
              data: { title: "Child", projectId: "$p" },
            },
          ],
        },
      });
      expect(result.structuredContent).toMatchObject({
        outcome: "succeeded",
        results: [{ key: "p" }, { key: "t" }],
      });
    });
  });
});
