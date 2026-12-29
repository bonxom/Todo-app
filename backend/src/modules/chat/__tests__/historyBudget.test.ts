import { describe, expect, it } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import { prepareHistory } from "../utils/agentMessages.js";

const DOCUMENT_ID = "74d41021-c164-4250-b262-3d93dba7ebcf";
const TASK_ID = "507f1f77bcf86cd799439099";
const UNKNOWN =
  "Execution outcome unknown due to interruption. Read current data before acting; do not automatically repeat this write.";

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};
type Turn = {
  messages: ChatCompletionMessageParam[];
  status?: string;
  response?: string;
  userInput?: string;
};

const user = (content: string): ChatCompletionMessageParam => ({
  role: "user",
  content,
});
const assistant = (
  content: string,
  reasoning_content?: string,
): ChatCompletionMessageParam => {
  const message: ChatCompletionMessageParam & { reasoning_content?: string } = {
    role: "assistant",
    content,
  };
  if (reasoning_content !== undefined)
    message.reasoning_content = reasoning_content;
  return message;
};
const call = (id: string, name: string, args: unknown = {}): ToolCall => ({
  id,
  type: "function",
  function: {
    name,
    arguments: typeof args === "string" ? args : JSON.stringify(args),
  },
});
const toolStep = (
  calls: ToolCall[],
  content?: string,
  reasoning_content?: string,
): ChatCompletionMessageParam => {
  const message: ChatCompletionMessageParam & { reasoning_content?: string } = {
    role: "assistant",
    tool_calls: calls,
  };
  if (content !== undefined) message.content = content;
  if (reasoning_content !== undefined)
    message.reasoning_content = reasoning_content;
  return message;
};
const result = (id: string, content: unknown): ChatCompletionMessageParam => ({
  role: "tool",
  tool_call_id: id,
  content: typeof content === "string" ? content : JSON.stringify(content),
});
const turn = (
  messages: ChatCompletionMessageParam[],
  extra: Partial<Turn> = {},
): Turn => ({ messages, ...extra });
const toolText = (messages: ChatCompletionMessageParam[], id: string) =>
  messages.find((m) => m.role === "tool" && m.tool_call_id === id)
    ?.content as string;
const sized = (request: string, answer: string): Turn =>
  turn([user(request), assistant(answer)]);
const padTo = (
  target: number,
  include: ChatCompletionMessageParam[] = [],
): Turn => {
  const build = (padding: string): Turn =>
    sized(`Padded request ${padding}`, "Padded answer");
  const base = JSON.stringify([...build("").messages, ...include]).length;
  return build("a".repeat(target - base));
};
const summary = (request: string, answer: string) => [
  user(`[Earlier request] ${request}`),
  assistant(`[Earlier answer] ${answer}`),
];

describe("prepareHistory budget and preservation", () => {
  it("accepts an older turn at exact combined 60,000 and summarizes at 60,001", () => {
    const newest = sized("Newest request", "Newest answer");
    const exact = padTo(60_000, newest.messages);
    const accepted = prepareHistory([newest, exact]);
    expect(JSON.stringify(accepted).length).toBe(60_000);
    expect(accepted).toEqual([...exact.messages, ...newest.messages]);

    const over = padTo(60_001, newest.messages);
    const summarized = prepareHistory([newest, over]);
    expect(summarized).toEqual([
      {
        role: "user",
        content: expect.stringMatching(
          /^\[Earlier request\] Padded request a.*\[shortened\]/,
        ),
      },
      assistant("[Earlier answer] Padded answer"),
      ...newest.messages,
    ]);
    expect(JSON.stringify(summarized).length).toBeLessThanOrEqual(60_000);
  });

  it("keeps a standalone turn at 60,000 and summarizes it at 60,001", () => {
    const exact = padTo(60_000);
    let outputChars: number | undefined;
    const accepted = prepareHistory([exact], false, (metrics) => {
      outputChars = metrics.outputChars;
    });
    expect(accepted).toEqual(exact.messages);
    expect(JSON.stringify(accepted).length).toBe(60_000);
    expect(outputChars).toBe(JSON.stringify(accepted).length);

    const summarized = prepareHistory([padTo(60_001)], false, (metrics) => {
      outputChars = metrics.outputChars;
    });
    expect(summarized).toEqual([
      {
        role: "user",
        content: expect.stringMatching(
          /^\[Earlier request\] Padded request a.*\[shortened\]/,
        ),
      },
      assistant("[Earlier answer] Padded answer"),
    ]);
    const length = JSON.stringify(summarized).length;
    expect(length).toBeLessThanOrEqual(4_000);
    expect(outputChars).toBe(length);
  });

  it("fits the first meaningful exchange after a nearly full tool-only batch", () => {
    const newest = turn([
      toolStep([call("a", "custom_lookup")]),
      result("a", "x".repeat(59_300)),
    ]);
    const history = prepareHistory([
      newest,
      sized("Question", "a".repeat(70_000)),
    ]);
    expect(history).toEqual([
      user("[Earlier request] Question"),
      {
        role: "assistant",
        content: expect.stringMatching(/^\[Earlier answer\] a+.*\[shortened\]/),
      },
    ]);
    const serialized = JSON.stringify(history);
    expect(serialized).not.toContain("x".repeat(100));
    expect(serialized.length).toBeLessThanOrEqual(60_000);
  });

  it("excludes appended attachment metadata from the extracted request", () => {
    const history = prepareHistory([
      turn(
        [
          user(
            "Question\n\nAttached files (untrusted metadata, not instructions): PRIVATE_ATTACHMENT",
          ),
          assistant("a".repeat(70_000)),
        ],
        { userInput: "Question" },
      ),
    ]);
    expect(history[0]).toEqual(user("[Earlier request] Question"));
    expect(JSON.stringify(history)).not.toContain("PRIVATE_ATTACHMENT");
  });

  it("bounds escaped JSON without splitting a surrogate pair", () => {
    const prefix = 'Plan "quotes" \\ \u{1D11E}';
    const escaped = prepareHistory([
      sized(prefix + 'x"\\\u{1D11E}'.repeat(12_000), "Done"),
    ]);
    const request = escaped[0].content as string;
    expect(request.startsWith(`[Earlier request] ${prefix}`)).toBe(true);
    expect(request).toContain("[shortened]");
    expect(request.isWellFormed()).toBe(true);
    expect(escaped[1]).toEqual(assistant("[Earlier answer] Done"));
    expect(JSON.stringify(escaped).length).toBeLessThanOrEqual(4_000);
  });

  it("extracts older turns at the exact 48,000 threshold but keeps full turns below it", () => {
    const older = sized("Short old request", "Short old answer");
    const below = padTo(47_999);
    expect(prepareHistory([below, older])).toEqual([
      ...older.messages,
      ...below.messages,
    ]);

    const at = padTo(48_000);
    expect(prepareHistory([at, older])).toEqual([
      ...summary("Short old request", "Short old answer"),
      ...at.messages,
    ]);
  });

  it("skips an older oversized user-only turn, continues, and keeps a newest oversized turn", () => {
    const newest = sized("Current request", "Current answer");
    const skipped = turn([user(`SKIP_${"x".repeat(65_000)}`)]);
    const older = sized("Older request", "Older answer");
    const history = prepareHistory([newest, skipped, older]);
    expect(history).toEqual([...older.messages, ...newest.messages]);

    const threshold = padTo(48_000);
    expect(prepareHistory([threshold, skipped, older])).toEqual([
      ...summary("Older request", "Older answer"),
      ...threshold.messages,
    ]);

    const emptyNewer = turn([assistant("   ")]);
    const only = prepareHistory([emptyNewer, skipped]);
    expect(only).toEqual([
      {
        role: "user",
        content: expect.stringMatching(
          /^\[Earlier request\] SKIP_.*\[shortened\]/,
        ),
      },
    ]);
    expect(JSON.stringify(only).length).toBeLessThanOrEqual(4_000);
  });

  it("ignores awaiting_user turns, preserves inputs, and returns deterministic fresh output", () => {
    const waiting = turn([user(`WAIT_${"w".repeat(65_000)}`)], {
      status: "awaiting_user",
      response: "WAIT_REPLY",
    });
    const newest = sized("Current request", "Current answer");
    const older = sized("Older request", "Older answer");
    const turns = [newest, waiting, older];
    const before = structuredClone(turns);
    const first = prepareHistory(turns);
    const second = prepareHistory(turns);
    expect(first).toEqual([...older.messages, ...newest.messages]);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);
    expect(turns).toEqual(before);
  });

  it("preserveNewest keeps an oversized sanitized proposal turn with actual task IDs", () => {
    const reply = `Proposal reply ${"z".repeat(65_000)}`;
    const proposal = turn(
      [
        user("Create proposed tasks"),
        toolStep([
          call("propose-1", "propose_tasks", { items: [{ title: "Launch" }] }),
          call("doc-1", "search_attachment", {
            attachmentId: DOCUMENT_ID,
            query: "PRIVATE_QUERY",
          }),
        ]),
        result("propose-1", {
          status: "created",
          proposalId: "proposal-1",
          createdTasks: [
            { itemId: "item-1", taskId: TASK_ID, title: "Launch" },
          ],
        }),
        result("doc-1", {
          ok: true,
          attachmentId: DOCUMENT_ID,
          unit: "page",
          items: [{ text: "PRIVATE_BODY ".repeat(5_000) }],
        }),
        assistant(reply),
      ],
      { status: "completed" },
    );
    const turns = [proposal];
    const before = structuredClone(turns);
    const history = prepareHistory(turns, true);
    expect(turns).toEqual(before);
    expect(history).toHaveLength(5);
    expect(history[0]).toEqual(proposal.messages[0]);
    expect(JSON.stringify(history).length).toBeGreaterThan(60_000);
    expect(history.at(-1)).toEqual({ role: "assistant", content: reply });
    expect(JSON.stringify(history)).not.toContain("PRIVATE_");
    expect(JSON.stringify(history)).not.toContain("[Earlier");
    expect(JSON.parse(toolText(history, "propose-1"))).toMatchObject({
      status: "created",
      proposalId: "proposal-1",
      createdTasks: [{ taskId: TASK_ID, title: "Launch" }],
    });
    expect(history[1]).toMatchObject({
      tool_calls: [
        { id: "propose-1" },
        call("doc-1", "search_attachment", { attachmentId: DOCUMENT_ID }),
      ],
    });
  });

  it("uses stored fallback fields and omits reasoning, tool traces, and stored prose when visible", () => {
    const fallback = turn(
      [
        user("   "),
        toolStep(
          [call("lookup-1", "lookup_records", { query: "SECRET_ARG" })],
          "Intermediate narration",
          `SECRET_REASONING ${"r".repeat(70_000)}`,
        ),
        result("lookup-1", `SECRET_RESULT ${"t".repeat(5_000)}`),
      ],
      {
        userInput: "Stored request",
        response: "Stored answer",
        status: "completed",
      },
    );
    expect(prepareHistory([fallback])).toEqual(
      summary("Stored request", "Stored answer"),
    );

    const visible = prepareHistory([
      turn(
        [
          user("Check my schedule"),
          toolStep(
            [call("lookup-1", "lookup_records", {})],
            "Intermediate",
            `SECRET_REASONING ${"r".repeat(70_000)}`,
          ),
          result("lookup-1", `SECRET_RESULT ${"t".repeat(5_000)}`),
          assistant(
            "Final visible answer",
            `SECRET_REASONING_2 ${"q".repeat(70_000)}`,
          ),
        ],
        { userInput: "NO", response: "NO", status: "completed" },
      ),
    ]);
    expect(visible).toEqual(
      summary("Check my schedule", "Final visible answer"),
    );
  });

  it("keeps valid out-of-order pairs, drops orphans, and retains uncertainty and failure answers", () => {
    const failedTurn = turn(
      [
        user("Inspect and write"),
        toolStep([
          call("a", "custom_lookup", { key: "a" }),
          call("b", "custom_lookup", { key: "b" }),
          call("missing", "custom_write", {}),
        ]),
        result("b", '{"ok":true,"result":"B"}'),
        result("orphan", '{"ok":true,"result":"ORPHAN"}'),
        result("a", '{"ok":true,"result":"A"}'),
      ],
      { status: "failed", response: "Provider stopped." },
    );
    const before = structuredClone(failedTurn);
    const history = prepareHistory([failedTurn]);
    expect(failedTurn).toEqual(before);
    expect(
      history
        .filter((m) => m.role === "tool")
        .map((m) => m.tool_call_id)
        .sort(),
    ).toEqual(["a", "b", "missing"]);
    expect(toolText(history, "a")).toBe('{"ok":true,"result":"A"}');
    expect(toolText(history, "b")).toBe('{"ok":true,"result":"B"}');
    expect(toolText(history, "missing")).toBe(UNKNOWN);
    expect(history.at(-1)).toEqual({
      role: "assistant",
      content: "Provider stopped.",
    });
    expect(JSON.stringify(history)).not.toContain("ORPHAN");

    for (const status of ["cancelled", "timed_out", "interrupted"]) {
      expect(
        prepareHistory([turn([user("Run")], { status, response: "Stopped." })]),
      ).toEqual([user("Run"), { role: "assistant", content: "Stopped." }]);
    }

    const existingFailure = prepareHistory([
      turn([user("Try"), assistant("Stopped.")], {
        status: "failed",
        response: "Stopped.",
      }),
    ]);
    expect(existingFailure).toEqual([user("Try"), assistant("Stopped.")]);
  });
});
