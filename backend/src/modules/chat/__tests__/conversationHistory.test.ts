import { expect, it } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import { prepareHistory } from "../utils/agentMessages.js";

const DOCUMENT_ID = "74d41021-c164-4250-b262-3d93dba7ebcf";
const RECEIPT_KEYS: Record<string, true> = {
  compacted: true,
  tool: true,
  attachmentId: true,
  status: true,
  unit: true,
  start: true,
  end: true,
  cursor: true,
  code: true,
  summary: true,
};
type ToolMessage = Extract<ChatCompletionMessageParam, { role: "tool" }>;
type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
type CompactFn = (
  messages: ChatCompletionMessageParam[],
) => ChatCompletionMessageParam[];

async function compactDocumentMessages(messages: ChatCompletionMessageParam[]) {
  // Task 6 export is absent in this RED wave; keep the missing API explicit.
  const module: unknown = await import("../utils/agentMessages.js");
  const candidate =
    module && typeof module === "object" && "compactDocumentMessages" in module
      ? module.compactDocumentMessages
      : undefined;
  if (typeof candidate !== "function") {
    throw new Error("compactDocumentMessages export is missing");
  }
  return (candidate as CompactFn)(messages);
}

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
  tool_calls,
});
const tool = (id: string, content: unknown) => ({
  role: "tool" as const,
  tool_call_id: id,
  content: typeof content === "string" ? content : JSON.stringify(content),
});
const docWindow = (overrides: Record<string, unknown> = {}) => ({
  ok: true,
  attachmentId: DOCUMENT_ID,
  name: "contract.pdf",
  unit: "page",
  items: [{ unit: 1, offset: 0, text: "PRIVATE_BODY", partial: false }],
  ...overrides,
});
const toolMessages = (messages: ChatCompletionMessageParam[]) =>
  messages.filter((m): m is ToolMessage => m.role === "tool");
const argsOf = (
  messages: ChatCompletionMessageParam[],
  id: string,
): unknown => {
  for (const m of messages) {
    for (const c of m.role === "assistant" ? (m.tool_calls ?? []) : []) {
      if (c.id === id && c.type === "function") {
        return JSON.parse(c.function.arguments);
      }
    }
  }
  throw new Error(`Missing tool call ${id}`);
};
function expectReceipt(
  messages: ChatCompletionMessageParam[],
  id: string,
  expected: Record<string, unknown>,
) {
  const message = toolMessages(messages).find((m) => m.tool_call_id === id);
  expect(message, `receipt for ${id}`).toBeDefined();
  const receipt = JSON.parse(message!.content as string) as Record<
    string,
    unknown
  >;
  expect(receipt).toMatchObject({ compacted: true, ...expected });
  expect(Object.keys(receipt).every((key) => RECEIPT_KEYS[key])).toBe(true);
  expect(receipt.summary).toMatch(/re-?read/i);
  return receipt;
}
it("preserves whole turns below pressure and restores chronological order", () => {
  const largeRequest = "x".repeat(60000);
  const result = prepareHistory([
    {
      messages: [
        { role: "user", content: "new" },
        { role: "assistant", content: "reply" },
      ],
    },
    { messages: [{ role: "user", content: "old" }] },
    { messages: [{ role: "user", content: largeRequest }] },
  ]);
  expect(result.map((m) => m.content)).toEqual([
    largeRequest,
    "old",
    "new",
    "reply",
  ]);
});

it("compacts old successful loader results before the history limit without mutating stored turns", () => {
  const turns = [
    {
      messages: [
        {
          role: "assistant" as const,
          tool_calls: [
            {
              id: "load-old",
              type: "function" as const,
              function: {
                name: "load_skill",
                arguments: '{"skillId":"ielts"}',
              },
            },
          ],
        },
        {
          role: "tool" as const,
          tool_call_id: "load-old",
          content: JSON.stringify({
            skillId: "ielts",
            document: "SKILL.md",
            version: "old",
            text: "x".repeat(60000),
          }),
        },
      ],
    },
  ];
  const before = structuredClone(turns);
  const result = prepareHistory(turns);
  expect(result).toHaveLength(2);
  expect(JSON.parse(result[1].content as string)).toMatchObject({
    previouslyLoaded: true,
    validForCurrentTurn: false,
  });
  expect(turns).toEqual(before);
});

it("compacts old successful personal read_skill results and removes full instructions", () => {
  const turns = [
    {
      messages: [
        {
          role: "assistant" as const,
          tool_calls: [
            {
              id: "read-old",
              type: "function" as const,
              function: {
                name: "read_skill",
                arguments:
                  '{"skillId":"11111111-1111-4111-8111-111111111111","version":1}',
              },
            },
          ],
        },
        {
          role: "tool" as const,
          tool_call_id: "read-old",
          content: JSON.stringify({
            id: "11111111-1111-4111-8111-111111111111",
            name: "My Grammar",
            version: 1,
            instructions: "SUPER_SECRET_OLD_INSTRUCTIONS",
          }),
        },
      ],
      status: "completed",
    },
  ];
  const result = prepareHistory(turns);
  expect(result).toHaveLength(2);
  const toolMsg = JSON.parse(result[1].content as string);
  expect(toolMsg).toMatchObject({
    id: "11111111-1111-4111-8111-111111111111",
    name: "My Grammar",
    version: 1,
    previouslyLoaded: true,
    validForCurrentTurn: false,
  });
  expect(toolMsg.instructions).toBeUndefined();
  expect(JSON.stringify(result)).not.toContain("SUPER_SECRET_OLD_INSTRUCTIONS");
});

it("preserves task proposal turns with propose_tasks tool calls and assistant summary", () => {
  const turns = [
    {
      messages: [
        { role: "user" as const, content: "Draft 2 tasks" },
        {
          role: "assistant" as const,
          tool_calls: [
            {
              id: "prop-1",
              type: "function" as const,
              function: {
                name: "propose_tasks",
                arguments: '{"items":[{"title":"Task 1"}]}',
              },
            },
          ],
        },
        {
          role: "tool" as const,
          tool_call_id: "prop-1",
          content: JSON.stringify({ status: "proposed", count: 1 }),
        },
        { role: "assistant" as const, content: "Here is your proposal." },
      ],
      status: "completed",
    },
  ];
  const history = prepareHistory(turns);
  expect(history).toHaveLength(4);
  expect(history[0]).toEqual({ role: "user", content: "Draft 2 tasks" });
  expect(history[1]).toMatchObject({
    role: "assistant",
    tool_calls: [expect.objectContaining({ id: "prop-1" })],
  });
  expect(history[2]).toEqual({
    role: "tool",
    tool_call_id: "prop-1",
    content: JSON.stringify({ status: "proposed", count: 1 }),
  });
  expect(history[3]).toEqual({
    role: "assistant",
    content: "Here is your proposal.",
  });
});

it("includes activities in resultFor with safe DTO and preserves them when final response is empty or awaiting_user", async () => {
  const { resultFor } = await import("../utils/conversationView.js");
  const activity = {
    id: "act-1",
    requestId: "r1",
    toolCallId: "c1",
    kind: "task_created" as const,
    status: "succeeded" as const,
    title: "Created task",
    resourceType: "task" as const,
    resourceId: "t1",
    occurredAt: "2026-11-06T00:00:00.000Z",
  };

  const completed = resultFor({
    conversationId: "conv-1",
    requestId: "r1",
    status: "completed",
    response: "Done",
    interactions: [],
    expiresAt: new Date(Date.now() + 60000),
    activities: [activity],
  });
  expect(completed.activities).toEqual([activity]);

  const awaitingUser = resultFor({
    conversationId: "conv-1",
    requestId: "r1",
    status: "awaiting_user",
    response: "",
    interactions: [],
    expiresAt: new Date(Date.now() + 60000),
    activities: [activity],
  });
  expect(awaitingUser.activities).toEqual([activity]);

  const legacy = resultFor({
    conversationId: "conv-1",
    requestId: "r1",
    status: "completed",
    response: "Old",
    interactions: [],
    expiresAt: new Date(Date.now() + 60000),
  });
  expect(legacy.activities).toEqual([]);
});

it("includes surface in resultFor and turnMessages when provided in envelope", async () => {
  const { resultFor, turnMessages } =
    await import("../utils/conversationView.js");
  const surface = {
    text: "Study Plan",
    a2ui: {
      protocolVersion: "v0.9" as const,
      catalogId: "urn:orbit:a2ui:composition:v1",
      surfaceId: "11111111-1111-4111-8111-111111111111",
      messages: [],
    },
  };

  const res = resultFor(
    {
      conversationId: "conv-1",
      requestId: "r1",
      status: "completed",
      response: "Study Plan",
      interactions: [],
      expiresAt: new Date(Date.now() + 60000),
    },
    { surface, text: surface.text },
  );
  expect(res.surface).toEqual(surface);
  expect(res.data).toBe("Study Plan");

  const msgs = turnMessages(
    {
      _id: "turn-1",
      conversationId: "conv-1",
      userId: "507f1f77bcf86cd799439011" as never,
      requestId: "r1",
      sequence: 1,
      userInput: "Show study plan",
      status: "completed",
      mode: "auto",
      executionToken: "tok",
      interactions: [],
      response: "Study Plan",
      messages: [],
      expiresAt: new Date(Date.now() + 60000),
      createdAt: new Date("2026-11-07T00:00:00.000Z"),
      updatedAt: new Date("2026-11-07T00:00:00.000Z"),
    },
    { surface, text: surface.text },
  );
  expect(msgs.at(-1)).toMatchObject({ surface });
});

it("compacts old seeded conversation baseline text without mutating stored turns", () => {
  const turns = [
    {
      messages: [
        { role: "user" as const, content: "Explain closures" },
        {
          role: "assistant" as const,
          content: null,
          tool_calls: [
            {
              id: "call_dev_abc123",
              type: "function" as const,
              function: {
                name: "load_skill",
                arguments: '{"skillId":"conversation"}',
              },
            },
          ],
        },
        {
          role: "tool" as const,
          tool_call_id: "call_dev_abc123",
          content: JSON.stringify({
            skillId: "conversation",
            document: "SKILL.md",
            version: "hash-v1",
            uri: "skill://conversation/SKILL.md",
            text: "BASELINE_TEXT_SHOULD_COMPACT",
          }),
        },
        { role: "assistant" as const, content: "A closure captures scope." },
      ],
      status: "completed",
    },
  ];
  const before = structuredClone(turns);
  const history = prepareHistory(turns);
  expect(history).toHaveLength(4);
  const compacted = JSON.parse(history[2].content as string);
  expect(compacted).toEqual({
    skillId: "conversation",
    document: "SKILL.md",
    version: "hash-v1",
    previouslyLoaded: true,
    validForCurrentTurn: false,
  });
  expect(JSON.stringify(history)).not.toContain("BASELINE_TEXT_SHOULD_COMPACT");
  expect(turns).toEqual(before);
});

it("projects suggestedReplies in resultFor and final bot turnMessages only when eligible and flag enabled", async () => {
  const { resultFor, turnMessages } =
    await import("../utils/conversationView.js");
  const prevFlag = process.env.CHAT_SUGGESTED_REPLIES_ENABLED;
  process.env.CHAT_SUGGESTED_REPLIES_ENABLED = "true";
  try {
    const turn = {
      _id: "turn-sr-1",
      conversationId: "conv-1",
      userId: "507f1f77bcf86cd799439011" as never,
      requestId: "r-sr-1",
      sequence: 1,
      userInput: "Explain Redis",
      status: "completed" as const,
      mode: "auto" as const,
      executionToken: "tok",
      interactions: [],
      response: "Redis is an in-memory store.",
      messages: [],
      suggestedReplies: {
        version: 1 as const,
        replies: [{ text: "Compare Redis and MongoDB" }],
      },
      expiresAt: new Date(Date.now() + 60000),
      createdAt: new Date("2026-11-07T00:00:00.000Z"),
      updatedAt: new Date("2026-11-07T00:00:00.000Z"),
    };

    expect(resultFor(turn).suggestedReplies).toEqual({
      version: 1,
      replies: [{ text: "Compare Redis and MongoDB" }],
    });

    const msgs = turnMessages(turn);
    expect(msgs).toHaveLength(2);
    expect(msgs[0]).not.toHaveProperty("suggestedReplies");
    expect(
      (msgs[1] as { suggestedReplies?: unknown }).suggestedReplies,
    ).toEqual({
      version: 1,
      replies: [{ text: "Compare Redis and MongoDB" }],
    });

    process.env.CHAT_SUGGESTED_REPLIES_ENABLED = "false";
    expect(resultFor(turn).suggestedReplies).toBeUndefined();
    expect(
      (turnMessages(turn)[1] as { suggestedReplies?: unknown })
        .suggestedReplies,
    ).toBeUndefined();
  } finally {
    if (prevFlag === undefined) {
      delete process.env.CHAT_SUGGESTED_REPLIES_ENABLED;
    } else {
      process.env.CHAT_SUGGESTED_REPLIES_ENABLED = prevFlag;
    }
  }
});

it("compacts prior-turn external connector tool results to metadata stubs without raw bodies", () => {
  const turns = [
    {
      messages: [
        {
          role: "user" as const,
          content: "Summarize my latest emails and chat",
        },
        {
          role: "assistant" as const,
          tool_calls: [
            {
              id: "gmail-msg",
              type: "function" as const,
              function: {
                name: "gmail_get_message",
                arguments: '{"messageId":"m1"}',
              },
            },
            {
              id: "outlook-msg",
              type: "function" as const,
              function: {
                name: "outlook_get_message",
                arguments: '{"messageId":"o1"}',
              },
            },
            {
              id: "teams-chat",
              type: "function" as const,
              function: {
                name: "teams_get_chat_messages",
                arguments: '{"chatId":"c1"}',
              },
            },
          ],
        },
        {
          role: "tool" as const,
          tool_call_id: "gmail-msg",
          content: JSON.stringify({
            source: "gmail",
            untrustedExternalContent: true,
            data: { id: "m1", body: "SECRET_GMAIL_BODY" },
          }),
        },
        {
          role: "tool" as const,
          tool_call_id: "outlook-msg",
          content: JSON.stringify({
            source: "outlook",
            untrustedExternalContent: true,
            data: { id: "o1", body: "SECRET_OUTLOOK_BODY" },
          }),
        },
        {
          role: "tool" as const,
          tool_call_id: "teams-chat",
          content: JSON.stringify({
            source: "teams",
            untrustedExternalContent: true,
            data: {
              chatId: "c1",
              messages: [{ id: "x1", body: "SECRET_TEAMS_BODY" }],
            },
          }),
        },
        { role: "assistant" as const, content: "Here is the summary." },
      ],
      status: "completed",
    },
  ];
  const before = structuredClone(turns);
  const history = prepareHistory(turns);

  expect(history).toHaveLength(6);
  expect(history[5]).toEqual({
    role: "assistant",
    content: "Here is the summary.",
  });
  const gmailStub = JSON.parse(history[2].content as string);
  expect(gmailStub).toEqual({
    compacted: true,
    source: "gmail",
    tool: "gmail_get_message",
    summary:
      "External content omitted from prior turn history; re-read if needed.",
  });
  expect(JSON.parse(history[3].content as string)).toEqual({
    compacted: true,
    source: "outlook",
    tool: "outlook_get_message",
    summary:
      "External content omitted from prior turn history; re-read if needed.",
  });
  expect(JSON.parse(history[4].content as string)).toEqual({
    compacted: true,
    source: "teams",
    tool: "teams_get_chat_messages",
    summary:
      "External content omitted from prior turn history; re-read if needed.",
  });
  expect(JSON.stringify(history)).not.toContain("SECRET_GMAIL_BODY");
  expect(JSON.stringify(history)).not.toContain("SECRET_OUTLOOK_BODY");
  expect(JSON.stringify(history)).not.toContain("SECRET_TEAMS_BODY");
  expect(turns).toEqual(before);
});

it("compacts document search/read calls and results to safe receipts idempotently", async () => {
  const messages: ChatCompletionMessageParam[] = [
    assistant(
      call("q", "search_attachment", { query: "PRIVATE_QUERY" }),
      call("r", "read_attachment", {
        attachmentId: DOCUMENT_ID,
        start: 3,
        end: 5,
        query: "PRIVATE_QUERY",
        path: "/PRIVATE/path",
      }),
      call("bad", "read_attachment", '{"attachmentId":"PRIVATE_BROKEN'),
      call("arr", "search_attachment", '["PRIVATE_ARRAY"]'),
      call("s", "search_attachment", {
        attachmentId: DOCUMENT_ID,
        query: "PRIVATE_QUERY",
        cursor: { unit: 4, offset: 0 },
        userId: "PRIVATE_USER",
      }),
    ),
    tool("q", { items: [{ text: "PRIVATE_BODY" }] }),
    tool("r", docWindow()),
    tool("s", docWindow({ unit: "line" })),
  ];
  const before = structuredClone(messages);
  const compact = await compactDocumentMessages(messages);
  expect(JSON.stringify(compact)).not.toContain("PRIVATE_");
  expect(argsOf(compact, "q")).toEqual({});
  expect(argsOf(compact, "bad")).toEqual({});
  expect(argsOf(compact, "arr")).toEqual({});
  expect(argsOf(compact, "r")).toEqual({
    attachmentId: DOCUMENT_ID,
    start: 3,
    end: 5,
  });
  expect(argsOf(compact, "s")).toEqual({
    attachmentId: DOCUMENT_ID,
    cursor: { unit: 4, offset: 0 },
  });
  expectReceipt(compact, "q", { tool: "search_attachment" });
  expectReceipt(compact, "r", {
    tool: "read_attachment",
    attachmentId: DOCUMENT_ID,
    status: "succeeded",
    unit: "page",
    start: 3,
    end: 5,
  });
  expect(await compactDocumentMessages(compact)).toEqual(compact);
  expect(messages).toEqual(before);
});

it("preserves pending document calls and redacts error results to codes", async () => {
  const messages: ChatCompletionMessageParam[] = [
    assistant(
      call("ok", "search_attachment", {
        attachmentId: DOCUMENT_ID,
        query: "PRIVATE_QUERY",
      }),
      call("pending", "read_attachment", {
        attachmentId: DOCUMENT_ID,
        start: 2,
        end: 4,
      }),
      call("denied", "search_attachment", {
        attachmentId: DOCUMENT_ID,
        query: "PRIVATE_QUERY",
      }),
      call("raw", "read_attachment", { attachmentId: DOCUMENT_ID }),
    ),
    tool("ok", docWindow({ unit: "line" })),
    tool("denied", {
      ok: false,
      code: "ATTACHMENT_NOT_FOUND",
      message: "PRIVATE_ERROR_MESSAGE",
      objectKey: "PRIVATE_OBJECT_KEY",
    }),
    tool("raw", "PRIVATE_RAW_PARSER_OUTPUT"),
  ];
  const compact = await compactDocumentMessages(messages);
  expect(compact).toHaveLength(4);
  expect(toolMessages(compact).map((m) => m.tool_call_id)).toEqual([
    "ok",
    "denied",
    "raw",
  ]);
  expect(argsOf(compact, "pending")).toEqual({
    attachmentId: DOCUMENT_ID,
    start: 2,
    end: 4,
  });
  const denied = expectReceipt(compact, "denied", {
    tool: "search_attachment",
    attachmentId: DOCUMENT_ID,
    status: "failed",
    code: "ATTACHMENT_NOT_FOUND",
  });
  expect(denied).not.toHaveProperty("message");
  expect(denied).not.toHaveProperty("objectKey");
  expectReceipt(compact, "raw", { tool: "read_attachment", status: "failed" });
  expect(JSON.stringify(compact)).not.toContain("PRIVATE_");
});

it("applies document, skill and external compaction together in prepared history", () => {
  const turns = [
    {
      status: "completed",
      messages: [
        { role: "user" as const, content: "Summarize invoice and contract" },
        assistant(
          call("skill-1", "load_skill", { skillId: "conversation" }),
          call("gmail-1", "gmail_search_messages", {
            query: "gmail query",
          }),
          call("doc-search", "search_attachment", {
            attachmentId: DOCUMENT_ID,
            query: "PRIVATE_DOC_QUERY",
          }),
          call("doc-read", "read_attachment", {
            attachmentId: DOCUMENT_ID,
            start: 1,
            end: 2,
          }),
        ),
        tool("gmail-1", {
          source: "gmail",
          untrustedExternalContent: true,
          data: { body: "PRIVATE_GMAIL_BODY" },
        }),
        tool("skill-1", {
          skillId: "conversation",
          document: "SKILL.md",
          version: "v1",
          text: "PRIVATE_SKILL_TEXT",
        }),
        tool("doc-read", {
          ok: false,
          code: "ATTACHMENT_NOT_FOUND",
          message: "PRIVATE_DOC_ERROR",
        }),
        tool("doc-search", docWindow()),
        { role: "assistant" as const, content: "Done" },
      ],
    },
  ];
  const before = structuredClone(turns);
  const history = prepareHistory(turns);
  expect(history).toHaveLength(7);
  expect(argsOf(history, "gmail-1")).toEqual({ query: "gmail query" });
  expect(JSON.parse(toolMessages(history)[0].content as string)).toEqual({
    compacted: true,
    source: "gmail",
    tool: "gmail_search_messages",
    summary:
      "External content omitted from prior turn history; re-read if needed.",
  });
  expect(JSON.parse(toolMessages(history)[1].content as string)).toMatchObject({
    skillId: "conversation",
    document: "SKILL.md",
    version: "v1",
    previouslyLoaded: true,
    validForCurrentTurn: false,
  });
  expectReceipt(history, "doc-search", {
    tool: "search_attachment",
    attachmentId: DOCUMENT_ID,
    status: "succeeded",
    unit: "page",
  });
  expectReceipt(history, "doc-read", {
    tool: "read_attachment",
    attachmentId: DOCUMENT_ID,
    status: "failed",
    code: "ATTACHMENT_NOT_FOUND",
  });
  expect(argsOf(history, "doc-search")).toEqual({ attachmentId: DOCUMENT_ID });
  expect(argsOf(history, "doc-read")).toEqual({
    attachmentId: DOCUMENT_ID,
    start: 1,
    end: 2,
  });
  expect(JSON.stringify(history)).not.toContain("PRIVATE_");
  expect(turns).toEqual(before);
});

it("sanitizes large legacy payloads before history replay and in preserveNewest history", async () => {
  const legacyTurns = [
    {
      status: "completed",
      messages: [{ role: "user" as const, content: "Follow up" }],
    },
    {
      status: "completed",
      messages: [
        { role: "user" as const, content: "Read the contract" },
        assistant(
          call("legacy", "read_attachment", {
            attachmentId: DOCUMENT_ID,
            start: 1,
            end: 100,
          }),
        ),
        tool(
          "legacy",
          docWindow({
            items: [
              {
                unit: 1,
                offset: 0,
                text: `PRIVATE_LEGACY_${"x".repeat(70_000)}`,
                partial: false,
              },
            ],
          }),
        ),
        { role: "assistant" as const, content: "Deadline is 14 May." },
      ],
    },
  ];
  const legacyBefore = structuredClone(legacyTurns);
  const direct = await compactDocumentMessages(legacyTurns[1].messages);
  expect(JSON.stringify(direct).length).toBeLessThan(2_000);
  const legacyHistory = prepareHistory(legacyTurns);
  expect(legacyHistory).toHaveLength(5);
  expectReceipt(legacyHistory, "legacy", {
    tool: "read_attachment",
    attachmentId: DOCUMENT_ID,
    status: "succeeded",
    unit: "page",
    start: 1,
    end: 100,
  });
  expect(JSON.stringify(legacyHistory)).not.toContain("PRIVATE_LEGACY_");
  expect(legacyTurns).toEqual(legacyBefore);

  const giantSummary = "Summary detail. ".repeat(5_000);
  const proposalTurns = [
    {
      status: "completed",
      messages: [
        { role: "user" as const, content: "Review contract and propose" },
        assistant(
          call("search", "search_attachment", {
            attachmentId: DOCUMENT_ID,
            query: "PRIVATE_QUERY",
          }),
          call("read", "read_attachment", {
            attachmentId: DOCUMENT_ID,
            start: 2,
            end: 3,
          }),
        ),
        tool("search", docWindow({ unit: "line" })),
        tool("read", docWindow({ unit: "line" })),
        assistant(call("propose-1", "propose_tasks", { items: [] })),
        tool("propose-1", {
          status: "created",
          proposalId: "proposal-1",
          createdTasks: [],
        }),
        { role: "assistant" as const, content: giantSummary },
      ],
    },
    {
      status: "completed",
      messages: [{ role: "user" as const, content: "Earlier question" }],
    },
  ];
  const proposalBefore = structuredClone(proposalTurns);
  const proposalHistory = prepareHistory(proposalTurns, true);
  expect(proposalHistory).toHaveLength(8);
  expect(proposalHistory[0]).toEqual({
    role: "user",
    content: "Earlier question",
  });
  expectReceipt(proposalHistory, "search", {
    tool: "search_attachment",
    status: "succeeded",
    unit: "line",
  });
  expectReceipt(proposalHistory, "read", {
    tool: "read_attachment",
    status: "succeeded",
    unit: "line",
    start: 2,
    end: 3,
  });
  expect(argsOf(proposalHistory, "search")).toEqual({
    attachmentId: DOCUMENT_ID,
  });
  expect(proposalHistory[5]).toMatchObject({
    role: "assistant",
    tool_calls: [expect.objectContaining({ id: "propose-1" })],
  });
  expect(proposalHistory[7]).toEqual({
    role: "assistant",
    content: giantSummary,
  });
  expect(JSON.stringify(proposalHistory)).not.toContain("PRIVATE_");
  expect(proposalTurns).toEqual(proposalBefore);
});
