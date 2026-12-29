import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";

const { chat, finish, turns, active } = vi.hoisted(() => ({
  chat: vi.fn(),
  finish: vi.fn(),
  turns: vi.fn(),
  active: vi.fn(),
}));
vi.mock("../agent/services/agentService.js", () => ({
  agentService: { chatWithMcp: chat },
}));
vi.mock("../streaming/repositories/chatTurnRepository.js", () => ({
  chatTurnRepository: { turns, active, finish },
}));

import { prepareHistory, type HistoryMetrics } from "../utils/agentMessages.js";
import { runConversationTurn } from "../conversations/services/conversationTurnService.js";
import type { ChatTurn } from "../types/IChatTurn.js";

const KEYS = [
  "inputTurns",
  "includedTurns",
  "summarizedTurns",
  "droppedTurns",
  "inputChars",
  "outputChars",
] as const;
const user = (content: string) => ({ role: "user" as const, content });
const reply = (content: string) => ({ role: "assistant" as const, content });
const turn = (
  messages: ChatCompletionMessageParam[],
  extra: Record<string, unknown> = {},
) => ({ messages, ...extra });
const sourceChars = (
  input: Array<{ messages: ChatCompletionMessageParam[] }>,
) => input.reduce((sum, item) => sum + JSON.stringify(item.messages).length, 0);
const expectNumeric = (record: Record<string, unknown>) => {
  expect(Object.keys(record).sort()).toEqual(["event", ...KEYS].sort());
  for (const key of KEYS) {
    expect(Number.isSafeInteger(record[key])).toBe(true);
    expect(record[key] as number).toBeGreaterThanOrEqual(0);
  }
};

describe("prepareHistory metrics", () => {
  it("reports skipped, empty and full turns without text leakage", () => {
    const full = turn([user("Keep this"), reply("Task saved")], {
      status: "completed",
    });
    const input = [
      turn([user("Waiting")], { status: "awaiting_user" }),
      full,
      turn([], { status: "completed" }),
    ];
    const onMetrics = vi.fn<(metrics: HistoryMetrics) => void>();
    const history = prepareHistory(input, false, onMetrics);
    expect(onMetrics).toHaveBeenCalledTimes(1);
    expect(onMetrics).toHaveBeenCalledWith({
      inputTurns: 3,
      includedTurns: 1,
      summarizedTurns: 0,
      droppedTurns: 1,
      inputChars: sourceChars(input),
      outputChars: JSON.stringify(history).length,
    });
    expect(JSON.stringify(history)).not.toContain("Waiting");
  });

  it("counts a summarized turn and preserves an oversized proposal turn", () => {
    const input = [
      turn([user("Newest"), reply("Reply")], { status: "completed" }),
      turn(
        [
          user("PRIVATE_REQUEST " + "x".repeat(60000)),
          reply("PRIVATE_ANSWER " + "y".repeat(4000)),
        ],
        { status: "completed" },
      ),
    ];
    const onMetrics = vi.fn<(metrics: HistoryMetrics) => void>();
    const history = prepareHistory(input, false, onMetrics);
    expect(onMetrics).toHaveBeenCalledTimes(1);
    expect(onMetrics).toHaveBeenCalledWith({
      inputTurns: 2,
      includedTurns: 2,
      summarizedTurns: 1,
      droppedTurns: 0,
      inputChars: sourceChars(input),
      outputChars: JSON.stringify(history).length,
    });

    const proposal = turn([reply("p".repeat(61000))], { status: "completed" });
    const proposalMetrics = vi.fn<(metrics: HistoryMetrics) => void>();
    const preserved = prepareHistory([proposal], true, proposalMetrics);
    expect(proposalMetrics).toHaveBeenCalledTimes(1);
    expect(proposalMetrics).toHaveBeenCalledWith({
      inputTurns: 1,
      includedTurns: 1,
      summarizedTurns: 0,
      droppedTurns: 0,
      inputChars: sourceChars([proposal]),
      outputChars: JSON.stringify(preserved).length,
    });
    expect(JSON.stringify(preserved).length).toBeGreaterThan(60000);
  });

  it("passes numeric-only metrics and leaves callers without a callback unchanged", () => {
    const input = [turn([user("Secret")], { status: "completed" })];
    const onMetrics = vi.fn<(metrics: HistoryMetrics) => void>();
    const history = prepareHistory(input, false, onMetrics);
    const [metrics] = onMetrics.mock.calls[0];
    expect(Object.keys(metrics).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) expect(typeof metrics[key]).toBe("number");
    expect(JSON.stringify(metrics)).not.toContain("Secret");
    expect(prepareHistory(input)).toEqual(history);
  });
});

const serviceTurn = (overrides: Record<string, unknown> = {}) =>
  ({
    _id: "turn-current",
    conversationId: "conversation-1",
    requestId: "request-current",
    sequence: 3,
    userInput: "Follow up",
    status: "processing",
    mode: "auto",
    executionToken: "token-current",
    messages: [user("Follow up")],
    interactions: [],
    response: "",
    expiresAt: new Date(Date.now() + 60000),
    createdAt: new Date("2026-12-30T00:00:00Z"),
    updatedAt: new Date("2026-12-30T00:00:00Z"),
    ...overrides,
  }) as unknown as ChatTurn;
const context = {
  user: { _id: "user-1", role: "USER" },
  requestId: "request-current",
} as never;
const metricLogs = (info: { mock: { calls: unknown[][] } }) =>
  info.mock.calls
    .map(([entry]) => entry as Record<string, unknown>)
    .filter((entry) => entry?.event === "agent_history_metrics");

describe("conversation turn history metrics", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    chat.mockReset().mockResolvedValue("OK");
    finish.mockReset().mockResolvedValue(undefined);
    turns.mockReset();
    active.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it("logs one numeric record on the ordinary path", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const previous = [
      turn([user("Newest"), reply("Reply")], { status: "completed" }),
      turn(
        [
          user("PRIVATE_REQUEST " + "x".repeat(60000)),
          reply("PRIVATE_ANSWER " + "y".repeat(4000)),
        ],
        { status: "completed" },
      ),
      turn([user("PRIVATE_WAITING")], { status: "awaiting_user" }),
    ];
    turns.mockResolvedValue(previous);
    await runConversationTurn(serviceTurn(), context);
    const logs = metricLogs(info);
    expect(logs).toHaveLength(1);
    expectNumeric(logs[0]);
    expect(logs[0]).toMatchObject({
      event: "agent_history_metrics",
      inputTurns: 3,
      includedTurns: 2,
      summarizedTurns: 1,
      droppedTurns: 0,
      inputChars: sourceChars(previous),
    });
    const history = (chat.mock.calls[0][2] as { history: unknown[] }).history;
    expect(logs[0].outputChars).toBe(JSON.stringify(history).length);
    expect(JSON.stringify(logs[0])).not.toMatch(/PRIVATE_|conversation-1/);
  });

  it("logs one numeric record on the proposal path", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const source = {
      _id: "turn-source",
      sequence: 1,
      status: "completed",
      messages: [
        user("Propose tasks"),
        {
          role: "assistant" as const,
          content: null,
          tool_calls: [
            {
              id: "call-propose",
              type: "function" as const,
              function: { name: "propose_tasks", arguments: "{}" },
            },
          ],
        },
        {
          role: "tool" as const,
          tool_call_id: "call-propose",
          content: JSON.stringify({ status: "proposed", count: 1 }),
        },
      ],
    };
    const resolvedTool = {
      role: "tool" as const,
      tool_call_id: "call-propose",
      content: JSON.stringify({
        status: "created",
        proposalId: "proposal-1",
        createdTasks: [],
      }),
    };
    const resolved = turn([
      source.messages[0],
      source.messages[1],
      resolvedTool,
    ]);
    turns.mockResolvedValue([source]);
    await runConversationTurn(
      serviceTurn({
        proposalResolution: {
          proposalId: "proposal-1",
          sourceTurnId: "turn-source",
          toolCallId: "call-propose",
          status: "created",
          createdTasks: [],
        },
      }),
      context,
    );
    const logs = metricLogs(info);
    expect(logs).toHaveLength(1);
    expectNumeric(logs[0]);
    expect(logs[0]).toMatchObject({
      event: "agent_history_metrics",
      inputTurns: 1,
      includedTurns: 1,
      summarizedTurns: 0,
      droppedTurns: 0,
      inputChars: sourceChars([resolved]),
    });
    const history = (chat.mock.calls[0][2] as { history: unknown[] }).history;
    expect(history).toContainEqual(resolvedTool);
    expect(logs[0].outputChars).toBe(JSON.stringify(history).length);
    expect(active).not.toHaveBeenCalled();
  });
});
