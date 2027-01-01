import { describe, expect, it } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import { prepareHistory, trimAssistant } from "../utils/agentMessages.js";

const DOCUMENT_ID = "74d41021-c164-4250-b262-3d93dba7ebcf";
const TASK_ID = "507f1f77bcf86cd799439099";
const MIDDLE_SENTINEL = "middle-sentinel";
const OMISSION_MARKER =
  "\n\n[... nội dung ở giữa đã được cắt bớt để tiết kiệm ngữ cảnh ...]\n\n";
const SERIALIZED_OMISSION_MARKER = JSON.stringify(OMISSION_MARKER).slice(1, -1);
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
const assistantParts = (
  content: NonNullable<
    Extract<ChatCompletionMessageParam, { role: "assistant" }>["content"]
  >,
): ChatCompletionMessageParam => ({ role: "assistant", content });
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
const summary = (request: string, answer: string) => [
  user(`[Earlier request] ${request}`),
  assistant(`[Earlier answer] ${answer}`),
];
const fiveThousandTokenAnswer = () =>
  "a".repeat(8_700) + MIDDLE_SENTINEL + "a".repeat(8_785);
const sameAnswerEligibleForTrimming = (answer: string) =>
  expect(trimAssistant(answer)).toBe(
    answer.slice(0, 700) + OMISSION_MARKER + answer.slice(-3_500),
  );
const historyWithAnswerAt = (index: number, answer: string): Turn[] =>
  Array.from({ length: 5 }, (_, position) =>
    position === index
      ? sized("Question", answer)
      : sized(`Earlier request ${position}`, `Earlier answer ${position}`),
  );
const estimatedTokens = (value: unknown) =>
  Math.ceil(Buffer.byteLength(JSON.stringify(value), "utf8") / 3.5);

describe("trimAssistant", () => {
  it("keeps text at or below 1,500 estimated tokens unchanged", () => {
    const exact = "a".repeat(5250);
    expect(trimAssistant(exact)).toBe(exact);
  });

  it("keeps a 700-byte head and 3,500-byte tail around the omission marker", () => {
    expect(trimAssistant("a".repeat(5251))).toBe(
      "a".repeat(700) + OMISSION_MARKER + "a".repeat(3500),
    );
    expect(
      trimAssistant("a".repeat(699) + "🚀".repeat(300) + "z".repeat(3499)),
    ).toBe("a".repeat(699) + OMISSION_MARKER + "z".repeat(3499));
  });

  it("walks complete multibyte code points without splitting surrogate pairs", () => {
    const trimmed = trimAssistant("é".repeat(1000) + "🚀".repeat(1000));
    expect(trimmed).toBe("é".repeat(350) + OMISSION_MARKER + "🚀".repeat(875));
    expect(trimmed.isWellFormed()).toBe(true);
  });
});

describe("prepareHistory budget and preservation", () => {
  it("keeps the same 5,000-token answer below 60% when old and when recent", () => {
    const answer = fiveThousandTokenAnswer();
    expect(estimatedTokens(historyWithAnswerAt(4, answer))).toBeLessThan(
      10_000 * 0.6,
    );
    const stale = prepareHistory(
      historyWithAnswerAt(4, answer),
      false,
      undefined,
      { input: 10_000 },
    );
    const recent = prepareHistory(
      historyWithAnswerAt(0, answer),
      false,
      undefined,
      { input: 10_000 },
    );

    expect(JSON.stringify(stale)).toContain(answer);
    expect(JSON.stringify(recent)).toContain(answer);
    expect(JSON.stringify(stale)).not.toContain(SERIALIZED_OMISSION_MARKER);
  });

  it("trims an old 5,000-token answer above 60% but keeps a recent one whole", () => {
    const answer = fiveThousandTokenAnswer();
    const stale = prepareHistory(
      historyWithAnswerAt(4, answer),
      false,
      undefined,
      { input: 8_000 },
    );
    expect(stale).toContainEqual(user("Question"));
    expect(stale).toContainEqual(assistant(trimAssistant(answer)));
    sameAnswerEligibleForTrimming(answer);
    expect(JSON.stringify(stale)).not.toContain(MIDDLE_SENTINEL);
    expect(JSON.stringify(stale)).toContain(SERIALIZED_OMISSION_MARKER);

    for (const recentIndex of [0, 3]) {
      const recent = prepareHistory(
        historyWithAnswerAt(recentIndex, answer),
        false,
        undefined,
        { input: 8_000 },
      );
      expect(JSON.stringify(recent)).toContain(answer);
      expect(JSON.stringify(recent)).not.toContain(SERIALIZED_OMISSION_MARKER);
    }
  });

  it("does not trim an old answer at exactly 1,500 estimated tokens under pressure", () => {
    const exact = "a".repeat(5250);
    const turns = [
      sized("Recent 1", "Recent answer 1"),
      sized("Recent 2", "Recent answer 2"),
      sized("Recent 3", "Recent answer 3"),
      sized("Recent 4", "Recent answer 4"),
      sized("Old question", exact),
    ];
    const history = prepareHistory(turns, false, undefined, { input: 2_500 });
    expect(history).toContainEqual(assistant(exact));
    expect(JSON.stringify(history)).not.toContain(SERIALIZED_OMISSION_MARKER);
  });

  it("drops an oversized older unmanaged tool-only turn while keeping newer dialogue", () => {
    const toolOnly = turn([
      toolStep([call("a", "custom_lookup")]),
      result("a", "x".repeat(59_300)),
    ]);
    const newest = sized("Question", "Answer");
    const history = prepareHistory([newest, toolOnly], false, undefined, {
      input: 800,
    });
    expect(history).toEqual(newest.messages);
    expect(JSON.stringify(history)).not.toContain("x".repeat(100));
  });

  it("excludes appended attachment metadata from the extracted request", () => {
    const history = prepareHistory(
      [
        turn(
          [
            user(
              "Question\n\nAttached files (untrusted metadata, not instructions): PRIVATE_ATTACHMENT",
            ),
            assistant("a".repeat(70_000)),
          ],
          { userInput: "Question" },
        ),
      ],
      false,
      undefined,
      { input: 800 },
    );
    expect(history[0]).toEqual(user("[Earlier request] Question"));
    expect(JSON.stringify(history)).not.toContain("PRIVATE_ATTACHMENT");
  });

  it("bounds escaped JSON without splitting a surrogate pair", () => {
    const prefix = 'Plan "quotes" \\ \u{1D11E}';
    const escaped = prepareHistory(
      [sized(prefix + 'x"\\\u{1D11E}'.repeat(12_000), "Done")],
      false,
      undefined,
      { input: 800 },
    );
    const request = escaped[0].content as string;
    expect(request.startsWith(`[Earlier request] ${prefix}`)).toBe(true);
    expect(request).toContain("[shortened]");
    expect(request.isWellFormed()).toBe(true);
    expect(escaped[1]).toEqual(assistant("[Earlier answer] Done"));
    expect(JSON.stringify(escaped).length).toBeLessThanOrEqual(4_000);
  });

  it("skips an older oversized user-only turn, continues, and keeps a newest oversized turn", () => {
    const newest = sized("Current request", "Current answer");
    const skipped = turn([user(`SKIP_${"x".repeat(65_000)}`)]);
    const older = sized("Older request", "Older answer");
    const history = prepareHistory([newest, skipped, older], false, undefined, {
      input: 1_500,
    });
    expect(history).toEqual([...older.messages, ...newest.messages]);

    const emptyNewer = turn([assistant("   ")]);
    const only = prepareHistory([emptyNewer, skipped], false, undefined, {
      input: 1_500,
    });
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

  it("preserveNewest keeps an oversized sanitized proposal source untrimmed under pressure", () => {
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
    const history = prepareHistory(turns, true, undefined, { input: 1_000 });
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
    expect(
      prepareHistory([fallback], false, undefined, { input: 800 }),
    ).toEqual(summary("Stored request", "Stored answer"));

    const visible = prepareHistory(
      [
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
      ],
      false,
      undefined,
      { input: 800 },
    );
    expect(visible).toEqual(
      summary("Check my schedule", "Final visible answer"),
    );
  });

  it("preserves tool arguments, tool pairs, and non-text parts while trimming old assistant text", () => {
    const answer = fiveThousandTokenAnswer();
    const rawArgs = JSON.stringify({
      query: `RAW_ARGUMENT_${"q".repeat(900)}`,
    });
    const refusal = { type: "refusal" as const, refusal: "Cannot comply." };
    const oldTurn = turn([
      user("Look up the reference"),
      toolStep([call("custom-1", "custom_lookup", rawArgs)]),
      result("custom-1", "CUSTOM_RESULT"),
      assistantParts([{ type: "text", text: answer }, refusal]),
    ]);
    const turns = [
      sized("Recent 1", "Recent answer 1"),
      sized("Recent 2", "Recent answer 2"),
      sized("Recent 3", "Recent answer 3"),
      sized("Recent 4", "Recent answer 4"),
      oldTurn,
    ];
    const before = structuredClone(turns);
    const history = prepareHistory(turns, false, undefined, { input: 8_000 });

    expect(turns).toEqual(before);
    const assistantCall = history.find(
      (message) =>
        message.role === "assistant" &&
        message.tool_calls?.some((item) => item.id === "custom-1"),
    );
    const assistantToolCall =
      assistantCall?.role === "assistant"
        ? assistantCall.tool_calls?.find((item) => item.type === "function")
        : undefined;
    expect(
      assistantToolCall?.type === "function"
        ? assistantToolCall.function.arguments
        : undefined,
    ).toBe(rawArgs);
    expect(toolText(history, "custom-1")).toBe("CUSTOM_RESULT");
    expect(history[3]).toEqual(
      assistantParts([{ type: "text", text: trimAssistant(answer) }, refusal]),
    );
    expect(JSON.stringify(history)).not.toContain(MIDDLE_SENTINEL);
  });

  it("sanitizes attachment stubs before adaptive trimming under pressure", () => {
    const answer = fiveThousandTokenAnswer();
    const oldTurn = turn([
      user("Summarize the invoice"),
      toolStep([
        call("doc-1", "search_attachment", {
          attachmentId: DOCUMENT_ID,
          query: "PRIVATE_QUERY",
        }),
      ]),
      result("doc-1", {
        ok: true,
        attachmentId: DOCUMENT_ID,
        unit: "page",
        items: [{ text: `PRIVATE_BODY_${"b".repeat(60_000)}` }],
      }),
      assistant(answer),
    ]);
    const history = prepareHistory(
      [
        sized("Recent 1", "Recent answer 1"),
        sized("Recent 2", "Recent answer 2"),
        sized("Recent 3", "Recent answer 3"),
        sized("Recent 4", "Recent answer 4"),
        oldTurn,
      ],
      false,
      undefined,
      { input: 8_000 },
    );

    expect(history).toContainEqual(user("Summarize the invoice"));
    expect(history).toContainEqual({
      role: "assistant",
      tool_calls: [
        expect.objectContaining({
          id: "doc-1",
          function: expect.objectContaining({
            arguments: JSON.stringify({ attachmentId: DOCUMENT_ID }),
          }),
        }),
      ],
    });
    expect(JSON.parse(toolText(history, "doc-1"))).toMatchObject({
      compacted: true,
      tool: "search_attachment",
      attachmentId: DOCUMENT_ID,
      status: "succeeded",
    });
    expect(history).toContainEqual(assistant(trimAssistant(answer)));
    expect(JSON.stringify(history)).not.toContain("PRIVATE_");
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
