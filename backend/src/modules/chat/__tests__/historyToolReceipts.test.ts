import { describe, expect, it } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import { prepareHistory } from "../utils/agentMessages.js";
import type { TaskDto, WorkspaceBatchResult } from "../../tasks/index.js";
import type { ProjectDto } from "../../projects/index.js";
import type { CategoryDto } from "../../categories/index.js";

const TASK_ID = "507f1f77bcf86cd799439011";
const TASK_ID_2 = "507f1f77bcf86cd799439012";
const PROJECT_ID = "507f1f77bcf86cd799439013";
const CATEGORY_ID = "507f1f77bcf86cd799439014";
const USER_ID = "507f1f77bcf86cd799439015";
const DOCUMENT_ID = "74d41021-c164-4250-b262-3d93dba7ebcf";
const ISO = "2026-12-30T00:00:00.000Z";
const PAGE = { pageNo: 1, pageSize: 20, totalCount: 20, totalPage: 1 };
const UNKNOWN_WRITE =
  "Execution outcome unknown due to interruption. Read current data before acting; do not automatically repeat this write.";

type ToolMessage = Extract<ChatCompletionMessageParam, { role: "tool" }>;
type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
type Step = readonly [id: string, name: string, args: unknown, result: unknown];
type ProfileDto = {
  id: string;
  name: string;
  email: string;
  role: "USER" | "ADMIN";
  dob: string | null;
  nationality: string | null;
  avatarUrl: string | null;
};

const call = (id: string, name: string, args: unknown = {}): ToolCall => ({
  id,
  type: "function",
  function: {
    name,
    arguments: typeof args === "string" ? args : JSON.stringify(args),
  },
});
const assistant = (...tool_calls: ToolCall[]) => ({
  role: "assistant" as const,
  content: null,
  tool_calls,
});
const tool = (id: string, content: unknown) => ({
  role: "tool" as const,
  tool_call_id: id,
  content: typeof content === "string" ? content : JSON.stringify(content),
});
const user = (content: string) => ({ role: "user" as const, content });
const mcp = <T extends object>(structuredContent: T) => ({
  content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }],
  structuredContent,
});
const mcpError = (code: string, message = "PRIVATE_FAILURE_MESSAGE") => ({
  isError: true,
  content: [
    {
      type: "text" as const,
      text: JSON.stringify({ error: { code, message, retryable: false } }),
    },
  ],
});
const task = (overrides: Partial<TaskDto> = {}): TaskDto => ({
  id: TASK_ID,
  title: "Read chapter",
  description: "PRIVATE_TASK_DESCRIPTION",
  status: "pending",
  priority: "High",
  categoryId: null,
  projectId: null,
  startDate: null,
  dueDate: null,
  completedAt: null,
  createdAt: ISO,
  updatedAt: ISO,
  ...overrides,
});
const project = (overrides: Partial<ProjectDto> = {}): ProjectDto => ({
  id: PROJECT_ID,
  name: "Thesis",
  description: "PRIVATE_PROJECT_DESCRIPTION",
  color: "#14675f",
  status: "active",
  ...overrides,
});
const category = (overrides: Partial<CategoryDto> = {}): CategoryDto => ({
  id: CATEGORY_ID,
  name: "Study",
  description: "PRIVATE_CATEGORY_DESCRIPTION",
  ...overrides,
});
const profile = (overrides: Partial<ProfileDto> = {}): ProfileDto => ({
  id: USER_ID,
  name: "Orbit user",
  email: "user@example.test",
  role: "USER",
  dob: null,
  nationality: null,
  avatarUrl: null,
  ...overrides,
});
const runSteps = (
  steps: readonly Step[],
  extra: ChatCompletionMessageParam[] = [],
) =>
  prepareHistory([
    {
      status: "completed",
      messages: [
        user("Run tools"),
        assistant(...steps.map(([id, name, args]) => call(id, name, args))),
        ...steps.map(([id, , , result]) => tool(id, result)),
        ...extra,
      ],
    },
  ]);
const toolMessage = (messages: ChatCompletionMessageParam[], id: string) => {
  const message = messages.find(
    (candidate): candidate is ToolMessage =>
      candidate.role === "tool" && candidate.tool_call_id === id,
  );
  if (!message) throw new Error(`Missing tool result ${id}`);
  return message;
};
const receipt = (messages: ChatCompletionMessageParam[], id: string) =>
  JSON.parse(toolMessage(messages, id).content as string) as Record<
    string,
    unknown
  >;
const rawArgs = (messages: ChatCompletionMessageParam[], id: string) => {
  for (const message of messages)
    for (const item of message.role === "assistant"
      ? (message.tool_calls ?? [])
      : [])
      if (item.type === "function" && item.id === id)
        return item.function.arguments;
  throw new Error(`Missing tool call ${id}`);
};
const toolIds = (messages: ChatCompletionMessageParam[]) =>
  messages
    .filter((message) => message.role === "tool")
    .map((message) => message.tool_call_id);

describe("history tool receipts", () => {
  it("keeps verified task facts and raw args, and rejects unconfirmed deletes", () => {
    const writes: Step[] = [
      [
        "create-1",
        "orbit_create_task",
        { title: "Read chapter", description: "PRIVATE_ARGS" },
        mcp({ task: task() }),
      ],
      [
        "update-1",
        "orbit_update_task",
        { taskId: TASK_ID },
        mcp({ task: task({ title: "Read chapter 2", status: "completed" }) }),
      ],
      [
        "delete-1",
        "orbit_delete_task",
        { taskId: TASK_ID },
        mcp({
          task: task({ title: "Read chapter 2", status: "completed" }),
          deleted: true,
        }),
      ],
    ];
    const history = runSteps(writes);
    const expected = [
      ["create-1", "pending", "Read chapter"],
      ["update-1", "completed", "Read chapter 2"],
      ["delete-1", "completed", "Read chapter 2"],
    ] as const;
    for (const [id, status, title] of expected) {
      const [, name, args] = writes.find(([callId]) => callId === id)!;
      expect(receipt(history, id)).toMatchObject({
        compacted: true,
        tool: name,
        status: "succeeded",
        structuredContent: { task: { id: TASK_ID, title, status } },
      });
      expect(rawArgs(history, id)).toBe(JSON.stringify(args));
    }
    expect(receipt(history, "delete-1")).toMatchObject({
      structuredContent: { deleted: true },
    });
    expect(toolIds(history)).toEqual(writes.map(([id]) => id));
    expect(
      JSON.stringify(history.filter((message) => message.role === "tool")),
    ).not.toContain("PRIVATE_");
  });

  it("compacts project and category write successes to exact resource IDs only", () => {
    const writes: Step[] = [
      [
        "project-create",
        "orbit_create_project",
        { data: { name: "Thesis" } },
        mcp({ resource: project() }),
      ],
      [
        "project-update",
        "orbit_update_project",
        { id: PROJECT_ID, changes: { name: "Renamed" } },
        mcp({ resource: project({ name: "Renamed" }) }),
      ],
      [
        "project-delete",
        "orbit_delete_project",
        { id: PROJECT_ID },
        mcp({ resource: project(), deleted: true }),
      ],
      [
        "category-create",
        "orbit_create_category",
        { data: { name: "Study" } },
        mcp({ resource: category() }),
      ],
      [
        "category-update",
        "orbit_update_category",
        { id: CATEGORY_ID, changes: { name: "Renamed" } },
        mcp({ resource: category({ name: "Renamed" }) }),
      ],
      [
        "category-delete",
        "orbit_delete_category",
        { id: CATEGORY_ID },
        mcp({ resource: category(), deleted: true }),
      ],
    ];
    const history = runSteps(writes);
    for (const [id, name, args] of writes) {
      const value = receipt(history, id);
      const expectedId = name.includes("project") ? PROJECT_ID : CATEGORY_ID;
      expect(value).toMatchObject({
        compacted: true,
        tool: name,
        status: "succeeded",
      });
      const expectedStructured = name.includes("delete")
        ? [
            { resource: { id: expectedId } },
            { resource: { id: expectedId }, deleted: true },
          ]
        : [{ resource: { id: expectedId } }];
      expect(expectedStructured).toContainEqual(value.structuredContent);
      const text = JSON.stringify(value);
      expect(text).not.toContain("PRIVATE_");
      expect(text).not.toContain("Thesis");
      expect(text).not.toContain("Study");
      expect(text).not.toContain("Renamed");
      expect(text).not.toContain("#14675f");
      expect(rawArgs(history, id)).toBe(JSON.stringify(args));
    }
  });

  it("does not confirm failed, preview or partial project and category writes", () => {
    const cases = [
      [
        "project-failed",
        "orbit_create_project",
        { ...mcp({ resource: project() }), ...mcpError("NAME_EXISTED") },
      ],
      [
        "category-failed",
        "orbit_update_category",
        { ...mcp({ resource: category() }), ok: false },
      ],
      [
        "project-preview",
        "orbit_update_project",
        mcp({
          status: "preview",
          executed: false,
          resource: project({ name: "Renamed" }),
        }),
      ],
      [
        "category-preview",
        "orbit_delete_category",
        { status: "preview", executed: false, resource: category() },
      ],
      [
        "project-partial",
        "orbit_create_project",
        mcp({ outcome: "partial", resource: project() }),
      ],
      [
        "category-partial",
        "orbit_delete_category",
        mcp({ outcome: "partial", resource: category(), deleted: true }),
      ],
    ] as const;
    const history = runSteps(
      cases.map(([id, name, result]): Step => [id, name, {}, result]),
    );
    for (const [id] of cases) {
      const value = receipt(history, id);
      expect(value.status, id).not.toBe("succeeded");
      const text = JSON.stringify(value);
      expect(text, id).not.toContain(PROJECT_ID);
      expect(text, id).not.toContain(CATEGORY_ID);
      expect(text, id).not.toContain("PRIVATE_");
    }
  });

  it("keeps nine creates when duplicated MCP results exceed the turn budget", () => {
    const request = user("Create nine chapter tasks");
    const answer = {
      role: "assistant" as const,
      content: "Created nine tasks.",
    };
    const description = "x".repeat(3600);
    const creates = Array.from({ length: 9 }, (_, index) => {
      const title = `Chapter ${index + 1}`;
      const created = task({
        id: `${TASK_ID.slice(0, -1)}${index}`,
        title,
        description,
      });
      const id = `create-${index}`;
      const result = tool(id, mcp({ task: created }));
      expect(result.content.length).toBeLessThan(12_000);
      return {
        call: call(id, "orbit_create_task", { title, description }),
        result,
        facts: { id: created.id, title, status: created.status },
      };
    });
    const messages = [
      request,
      assistant(...creates.map((entry) => entry.call)),
      ...creates.map((entry) => entry.result),
      answer,
    ];
    expect(JSON.stringify(messages).length).toBeGreaterThan(60_000);
    const history = prepareHistory([{ status: "completed", messages }]);
    expect(JSON.stringify(history).length).toBeLessThan(60_000);
    expect(history[0]).toEqual(request);
    expect(history.at(-1)).toEqual(answer);
    expect(toolIds(history)).toEqual(creates.map((entry) => entry.call.id));
    for (const { call: item, facts } of creates) {
      expect(rawArgs(history, item.id)).toBe(item.function.arguments);
      expect(receipt(history, item.id)).toMatchObject({
        status: "succeeded",
        structuredContent: { task: facts },
      });
    }
  });

  it("marks unconfirmed deletes, truncated and malformed results unknown", () => {
    const cases = [
      ["delete-missing", "orbit_delete_task", mcp({ task: task() })],
      ["truncated", "orbit_create_task", '{"structuredContent":{"task":'],
      [
        "missing-id",
        "orbit_update_task",
        mcp({ task: { ...task(), id: undefined } }),
      ],
      [
        "wrong-type",
        "orbit_delete_task",
        mcp({ task: { ...task(), status: 123 }, deleted: true }),
      ],
    ] as const;
    const history = runSteps(
      cases.map(([id, name, result]): Step => [id, name, {}, result]),
    );
    for (const [id, name] of cases) {
      expect(receipt(history, id)).toMatchObject({
        compacted: true,
        tool: name,
        status: "unknown",
      });
    }
    expect(JSON.stringify(history)).not.toContain("PRIVATE_");
  });

  it("does not report committed tasks for contradictory or invalid writes", () => {
    const cases = [
      [
        "empty",
        "orbit_apply_workspace",
        mcp({ outcome: "succeeded", results: [] }),
      ],
      [
        "oversized",
        "orbit_apply_workspace",
        mcp({
          outcome: "succeeded",
          results: Array.from({ length: 21 }, (_, index) => ({
            key: `update${index}`,
            action: "task.update",
            resource: task(),
          })),
        }),
      ],
      ["failed", "orbit_create_task", mcp({ ok: false, task: task() })],
      [
        "invalid-error",
        "orbit_create_task",
        { ...mcp({ task: task() }), isError: "true" },
      ],
      ["deleted", "orbit_create_task", mcp({ task: task(), deleted: true })],
    ] as const;
    const history = runSteps(
      cases.map(([id, name, result]): Step => [id, name, {}, result]),
    );
    for (const [id] of cases) {
      const result = receipt(history, id);
      expect(result.status, id).not.toBe("succeeded");
      expect(JSON.stringify(result), id).not.toContain(TASK_ID);
    }
  });

  it("keeps interruption uncertainty when a write result is absent", () => {
    const history = prepareHistory([
      {
        status: "completed",
        messages: [
          user("Create"),
          assistant(call("missing", "orbit_create_task", { title: "Task" })),
        ],
      },
    ]);
    expect(toolMessage(history, "missing").content).toBe(UNKNOWN_WRITE);
    expect(UNKNOWN_WRITE).not.toContain("succeeded");
  });

  it("preserves workspace success, partial outcome, deletions and failed step code", () => {
    const success: WorkspaceBatchResult = {
      outcome: "succeeded",
      results: [
        {
          key: "create",
          action: "task.create",
          resource: task({ title: "Essay" }),
        },
        {
          key: "rename",
          action: "task.update",
          resource: task({ title: "Essay draft", status: "in-progress" }),
        },
        {
          key: "remove",
          action: "task.delete",
          resource: task({ title: "Essay draft", status: "in-progress" }),
          deleted: true,
        },
        {
          key: "project",
          action: "project.create",
          resource: project({ name: "Thesis", status: "active" }),
        },
      ],
    };
    const partial: WorkspaceBatchResult = {
      outcome: "partial",
      results: [
        {
          key: "first",
          action: "task.create",
          resource: { ...task({ id: TASK_ID_2, title: "Math" }) },
        },
      ],
      failed: { key: "second", code: "NOT_FOUND", message: "PRIVATE_ERROR" },
    };
    const history = runSteps([
      ["workspace-ok", "orbit_apply_workspace", { commands: [] }, mcp(success)],
      [
        "workspace-partial",
        "orbit_apply_workspace",
        { commands: [] },
        mcp(partial),
      ],
    ]);
    expect(receipt(history, "workspace-ok")).toMatchObject({
      compacted: true,
      tool: "orbit_apply_workspace",
      status: "succeeded",
      structuredContent: {
        outcome: "succeeded",
        results: [
          {
            key: "create",
            action: "task.create",
            resource: { id: TASK_ID, title: "Essay", status: "pending" },
          },
          {
            key: "rename",
            action: "task.update",
            resource: {
              id: TASK_ID,
              title: "Essay draft",
              status: "in-progress",
            },
          },
          {
            key: "remove",
            action: "task.delete",
            resource: {
              id: TASK_ID,
              title: "Essay draft",
              status: "in-progress",
            },
            deleted: true,
          },
          {
            key: "project",
            action: "project.create",
            resource: { id: PROJECT_ID, name: "Thesis", status: "active" },
          },
        ],
      },
    });
    expect(receipt(history, "workspace-partial")).toMatchObject({
      compacted: true,
      tool: "orbit_apply_workspace",
      status: "partial",
      structuredContent: {
        outcome: "partial",
        results: [
          {
            key: "first",
            action: "task.create",
            resource: { id: TASK_ID_2, title: "Math", status: "pending" },
          },
        ],
        failed: { key: "second", code: "NOT_FOUND" },
      },
    });
    expect(JSON.stringify(history)).not.toContain("PRIVATE_");
  });

  it("keeps explicit failures failed with allowlisted codes only", () => {
    const cases = [
      ["fail-known", "orbit_update_task", mcpError("NOT_FOUND"), "NOT_FOUND"],
      [
        "fail-unknown",
        "orbit_create_task",
        mcpError("PRIVATE_UNKNOWN_CODE", "PRIVATE_MESSAGE"),
        undefined,
      ],
      [
        "fail-contradictory",
        "orbit_create_task",
        {
          ...mcp({ task: task() }),
          ...mcpError("NOT_FOUND", "PRIVATE_CONTRADICTION"),
        },
        "NOT_FOUND",
      ],
    ] as const;
    const history = runSteps(
      cases.map(([id, name, result]): Step => [id, name, {}, result]),
    );
    for (const [id, name, , expectedCode] of cases) {
      const result = receipt(history, id);
      expect(result).toMatchObject({
        compacted: true,
        tool: name,
        status: "failed",
      });
      if (expectedCode) expect(result.code).toBe(expectedCode);
      else expect(result).not.toHaveProperty("code");
    }
    expect(JSON.stringify(history)).not.toContain("PRIVATE_");
  });

  it("shrinks and deduplicates bulky reads while retaining identity facts", () => {
    const block = "x".repeat(5000);
    const firstId = "507f1f77bcf86cd799430001";
    const differentId = "507f1f77bcf86cd799430021";
    const bulky = Array.from({ length: 20 }, (_, index) =>
      task({
        id: `507f1f77bcf86cd79943${String(index + 1).padStart(4, "0")}`,
        title: `Bulk task ${index + 1}`,
        description: `PRIVATE_LIST_DESCRIPTION_${"x".repeat(400)}`,
        status: index % 2 === 0 ? "pending" : "in-progress",
      }),
    );
    const page = mcp({ pageInfo: PAGE, data: bulky });
    const paged = (data: object[]) =>
      mcp({ pageInfo: { ...PAGE, totalCount: 1 }, data });
    const different = paged([
      task({ id: differentId, title: "Different", status: "completed" }),
    ]);
    const reads: Array<{
      id: string;
      name: string;
      args: unknown;
      result: unknown;
      fact?: string;
    }> = [
      {
        id: "list-1",
        name: "orbit_list_tasks",
        args: { pageNo: 1, pageSize: 20 },
        result: page,
        fact: firstId,
      },
      {
        id: "list-2",
        name: "orbit_list_tasks",
        args: { pageNo: 1, pageSize: 20 },
        result: JSON.stringify(page, null, 2),
      },
      {
        id: "list-3",
        name: "orbit_list_tasks",
        args: { search: "Different" },
        result: different,
        fact: differentId,
      },
      {
        id: "task-read",
        name: "orbit_get_task",
        args: { taskId: TASK_ID },
        result: mcp({ task: task({ description: `PRIVATE_READ_${block}` }) }),
        fact: TASK_ID,
      },
      {
        id: "projects-read",
        name: "orbit_list_projects",
        args: {},
        result: paged([project({ description: `PRIVATE_READ_${block}` })]),
        fact: PROJECT_ID,
      },
      {
        id: "categories-read",
        name: "orbit_list_categories",
        args: {},
        result: paged([category({ description: `PRIVATE_READ_${block}` })]),
        fact: CATEGORY_ID,
      },
      {
        id: "profile-read",
        name: "orbit_get_me",
        args: {},
        result: mcp(
          profile({
            email: `PRIVATE_READ_${block}@example.test`,
            avatarUrl: `https://example.test/${block}`,
          }),
        ),
        fact: USER_ID,
      },
    ];
    const history = runSteps(
      reads.map(({ id, name, args, result }): Step => [id, name, args, result]),
    );
    for (const { id, name, result, fact } of reads) {
      const value = receipt(history, id);
      const text = JSON.stringify(value);
      expect(value).toMatchObject({
        compacted: true,
        tool: name,
        status: "succeeded",
      });
      expect(text).not.toContain("PRIVATE_");
      expect(text.length).toBeLessThan(JSON.stringify(result).length / 4);
      if (fact) expect(text).toContain(fact);
    }
    expect(receipt(history, "list-1")).not.toHaveProperty("duplicateOf");
    expect(JSON.stringify(receipt(history, "list-1"))).toContain("pending");
    expect(receipt(history, "list-2")).toMatchObject({ duplicateOf: "list-1" });
    expect(JSON.stringify(receipt(history, "list-2"))).not.toContain(firstId);
    expect(receipt(history, "list-3")).not.toHaveProperty("duplicateOf");
  });

  it("leaves protected document, skill, external, proposal, preview and other tools unchanged", () => {
    const proposal = JSON.stringify({
      status: "proposed",
      proposalId: "proposal-1",
      items: ["PROPOSAL_PAYLOAD"],
    });
    const preview = JSON.stringify({
      status: "preview",
      executed: false,
      commands: [{ key: "PREVIEW_PAYLOAD", action: "task.create" }],
    });
    const custom = JSON.stringify({ ok: true, text: "CUSTOM_PAYLOAD" });
    const history = runSteps(
      [
        [
          "skill-1",
          "load_skill",
          { skillId: "conversation" },
          {
            skillId: "conversation",
            document: "SKILL.md",
            version: "v1",
            text: "PRIVATE_SKILL",
          },
        ],
        [
          "doc-1",
          "read_attachment",
          { attachmentId: DOCUMENT_ID, start: 1, end: 2 },
          {
            ok: true,
            attachmentId: DOCUMENT_ID,
            unit: "page",
            items: [
              { unit: 1, offset: 0, text: "PRIVATE_DOC", partial: false },
            ],
          },
        ],
        [
          "gmail-1",
          "gmail_get_message",
          { messageId: "m1" },
          {
            source: "gmail",
            untrustedExternalContent: true,
            data: { body: "PRIVATE_GMAIL" },
          },
        ],
        ["proposal-1", "propose_tasks", { items: [] }, proposal],
        ["preview-1", "present_workspace_actions", { commands: [] }, preview],
        ["custom-1", "custom_tool", { value: "CUSTOM_PAYLOAD" }, custom],
      ],
      [{ role: "assistant", content: "All done." }],
    );
    expect(
      JSON.parse(toolMessage(history, "skill-1").content as string),
    ).toEqual({
      skillId: "conversation",
      document: "SKILL.md",
      version: "v1",
      previouslyLoaded: true,
      validForCurrentTurn: false,
    });
    expect(receipt(history, "doc-1")).toMatchObject({
      compacted: true,
      tool: "read_attachment",
      attachmentId: DOCUMENT_ID,
      status: "succeeded",
    });
    expect(
      JSON.parse(toolMessage(history, "gmail-1").content as string),
    ).toEqual({
      compacted: true,
      source: "gmail",
      tool: "gmail_get_message",
      summary:
        "External content omitted from prior turn history; re-read if needed.",
    });
    expect(toolMessage(history, "proposal-1").content).toBe(proposal);
    expect(toolMessage(history, "preview-1").content).toBe(preview);
    expect(toolMessage(history, "custom-1").content).toBe(custom);
    expect(rawArgs(history, "custom-1")).toBe(
      JSON.stringify({ value: "CUSTOM_PAYLOAD" }),
    );
    expect(JSON.stringify(history)).not.toContain("PRIVATE_");
  });

  it("keeps valid out-of-order pairs, deterministic receipts and unmutated inputs", () => {
    const createArgs = { title: "Keep me", idempotencyKey: "idem-pair-0001" };
    const readArgs = { pageNo: 1, pageSize: 5 };
    const updateArgs = {
      taskId: TASK_ID,
      changes: { status: "completed" },
      idempotencyKey: "idem-pair-0002",
    };
    const turns = [
      {
        status: "completed",
        messages: [
          user("Track my task"),
          assistant(
            call("create-a", "orbit_create_task", createArgs),
            call("read-a", "orbit_list_tasks", readArgs),
          ),
          tool(
            "read-a",
            mcp({
              pageInfo: { ...PAGE, pageSize: 5, totalCount: 1, totalPage: 1 },
              data: [task({ description: "PRIVATE_PAIR" })],
            }),
          ),
          tool("create-a", mcp({ task: task() })),
          assistant(call("update-a", "orbit_update_task", updateArgs)),
          tool("update-a", mcp({ task: task({ status: "completed" }) })),
          { role: "assistant" as const, content: "Tracked." },
        ],
      },
    ];
    const before = structuredClone(turns);
    const history = prepareHistory(turns);
    expect(prepareHistory(turns)).toEqual(history);
    expect(turns).toEqual(before);
    expect(history).toHaveLength(7);
    expect(toolIds(history)).toEqual(["read-a", "create-a", "update-a"]);
    for (const [id, args] of [
      ["create-a", createArgs],
      ["read-a", readArgs],
      ["update-a", updateArgs],
    ] as const) {
      expect(rawArgs(history, id)).toBe(JSON.stringify(args));
    }
    expect(receipt(history, "create-a")).toMatchObject({
      compacted: true,
      tool: "orbit_create_task",
      status: "succeeded",
      structuredContent: {
        task: { id: TASK_ID, title: "Read chapter", status: "pending" },
      },
    });
    expect(receipt(history, "update-a")).toMatchObject({
      compacted: true,
      tool: "orbit_update_task",
      status: "succeeded",
      structuredContent: {
        task: { id: TASK_ID, title: "Read chapter", status: "completed" },
      },
    });
    expect(JSON.stringify(history)).not.toContain("PRIVATE_PAIR");
  });
});
