import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";

const {
  chat,
  finish,
  historyPage,
  readContextSummary,
  clearStaleContextSummary,
  saveContextSummary,
  active,
} = vi.hoisted(() => ({
  chat: vi.fn(),
  finish: vi.fn(),
  historyPage: vi.fn(),
  readContextSummary: vi.fn(),
  clearStaleContextSummary: vi.fn(),
  saveContextSummary: vi.fn(),
  active: vi.fn(),
}));
vi.mock("../agent/services/agentService.js", () => ({
  agentService: { chatWithMcp: chat },
}));
vi.mock("../streaming/repositories/chatTurnRepository.js", () => ({
  chatTurnRepository: {
    historyPage,
    readContextSummary,
    clearStaleContextSummary,
    saveContextSummary,
    active,
    finish,
  },
}));

import {
  prepareHistory,
  type HistoryMetrics,
  type PreparedTurn,
} from "../utils/agentMessages.js";
import { runConversationTurn } from "../conversations/services/conversationTurnService.js";
import type { ChatTurn } from "../types/IChatTurn.js";
import type { AgentMemory } from "../types/IAgent.js";
import { createContextController } from "../agent/services/contextController.js";
import { createAgentBudget } from "../utils/agentBudget.js";
import { readContextConfig } from "../../../shared/config/aiContext.js";
import { createUsageGroup } from "../../../shared/libs/aiUsage.js";

const KEYS = [
  "inputTurns",
  "includedTurns",
  "summarizedTurns",
  "droppedTurns",
  "inputChars",
  "outputChars",
  "truncatedAssistantMessages",
  "estimatedHistoryTokens",
  "hasPersistedSummary",
] as const;
const user = (content: string) => ({ role: "user" as const, content });
const reply = (content: string) => ({ role: "assistant" as const, content });
const turn = (
  messages: ChatCompletionMessageParam[],
  extra: Record<string, unknown> = {},
) => ({ messages, ...extra });
const storedTurn = (
  sequence: number,
  messages: ChatCompletionMessageParam[],
  extra: Record<string, unknown> = {},
) => ({ _id: `turn-${sequence}`, sequence, messages, ...extra });
const sourceChars = (
  input: Array<{ messages: ChatCompletionMessageParam[] }>,
) => input.reduce((sum, item) => sum + JSON.stringify(item.messages).length, 0);
const estimatedTokens = (messages: unknown) =>
  Math.ceil(Buffer.byteLength(JSON.stringify(messages), "utf8") / 3.5);
const expectNumeric = (record: Record<string, unknown>) => {
  expect(Object.keys(record).sort()).toEqual(["event", ...KEYS].sort());
  for (const key of KEYS) {
    expect(Number.isSafeInteger(record[key])).toBe(true);
    expect(record[key] as number).toBeGreaterThanOrEqual(0);
  }
  expect([0, 1]).toContain(record.hasPersistedSummary);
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
      truncatedAssistantMessages: 0,
      estimatedHistoryTokens: estimatedTokens(history),
      hasPersistedSummary: 0,
    });
    expect(JSON.stringify(history)).not.toContain("Waiting");
  });

  it("reports trimmed assistant messages under pressure and preserves a protected turn", () => {
    const recent = Array.from({ length: 4 }, (_, index) =>
      turn([user(`Recent ${index}`), reply("Short answer")], {
        status: "completed",
      }),
    );
    const longOld = turn([user("Old question"), reply("a".repeat(10_000))], {
      status: "completed",
    });
    const oldest = turn([user("Oldest question"), reply("b".repeat(5_251))], {
      status: "completed",
    });
    const input = [...recent, longOld, oldest];
    const onMetrics = vi.fn<(metrics: HistoryMetrics) => void>();
    const history = prepareHistory(input, false, onMetrics, { input: 6_000 });
    expect(onMetrics).toHaveBeenCalledWith({
      inputTurns: 6,
      includedTurns: 6,
      summarizedTurns: 0,
      droppedTurns: 0,
      inputChars: sourceChars(input),
      outputChars: JSON.stringify(history).length,
      truncatedAssistantMessages: 2,
      estimatedHistoryTokens: estimatedTokens(history),
      hasPersistedSummary: 0,
    });
    expect(JSON.stringify(history)).not.toContain("a".repeat(5_000));
    expect(JSON.stringify(history)).not.toContain("b".repeat(5_000));

    const proposal = turn([reply("p".repeat(61_000))], {
      status: "completed",
    });
    const proposalMetrics = vi.fn<(metrics: HistoryMetrics) => void>();
    const preserved = prepareHistory([proposal], true, proposalMetrics);
    expect(proposalMetrics).toHaveBeenCalledWith({
      inputTurns: 1,
      includedTurns: 1,
      summarizedTurns: 0,
      droppedTurns: 0,
      inputChars: sourceChars([proposal]),
      outputChars: JSON.stringify(preserved).length,
      truncatedAssistantMessages: 0,
      estimatedHistoryTokens: estimatedTokens(preserved),
      hasPersistedSummary: 0,
    });
    expect(JSON.stringify(preserved).length).toBeGreaterThan(60_000);
  });

  it("passes numeric-only metrics and leaves callers without a callback unchanged", () => {
    const input = [turn([user("Secret")], { status: "completed" })];
    const onMetrics = vi.fn<(metrics: HistoryMetrics) => void>();
    const history = prepareHistory(input, false, onMetrics);
    const [metrics] = onMetrics.mock.calls[0];
    expect(Object.keys(metrics).sort()).toEqual([...KEYS].sort());
    for (const key of KEYS) expect(typeof metrics[key]).toBe("number");
    expect([0, 1]).toContain(metrics.hasPersistedSummary);
    expect(JSON.stringify(metrics)).not.toContain("Secret");
    expect(prepareHistory(input)).toEqual(history);
  });
});

const serviceTurn = (overrides: Record<string, unknown> = {}) =>
  ({
    _id: "turn-current",
    conversationId: "conversation-1",
    requestId: "request-current",
    sequence: 4,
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
  const collected: PreparedTurn[] = [];
  beforeEach(() => {
    vi.restoreAllMocks();
    collected.length = 0;
    readContextSummary.mockReset().mockResolvedValue(null);
    clearStaleContextSummary.mockReset().mockResolvedValue(true);
    saveContextSummary.mockReset().mockResolvedValue(true);
    historyPage.mockReset().mockResolvedValue([]);
    active.mockReset().mockResolvedValue(null);
    finish.mockReset().mockResolvedValue(undefined);
    chat
      .mockReset()
      .mockImplementation(
        async (_input: string, _context: unknown, memory: AgentMemory) => {
          const contextHistory = memory.contextHistory;
          if (!contextHistory) throw new Error("missing contextHistory");
          const turns = (async function* () {
            for await (const entry of contextHistory.turns) {
              collected.push(entry);
              yield entry;
            }
          })();
          const controller = createContextController({
            history: { ...contextHistory, turns },
            config: readContextConfig(),
            budget: createAgentBudget(),
            usageGroup: createUsageGroup("user-1"),
            baseURL: "https://fake.example/v1",
          });
          await controller.prepare(
            { role: "system", content: "Test system" },
            [{ role: "user", content: "Follow up" }],
            [],
          );
          return "OK";
        },
      );
  });
  afterEach(() => vi.restoreAllMocks());

  it("logs one numeric record on the ordinary path", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const previous = [
      storedTurn(1, [user("PRIVATE_WAITING")], {
        status: "awaiting_user",
      }),
      storedTurn(2, [user("PRIVATE_OLDER"), reply("PRIVATE_ANSWER")], {
        status: "completed",
      }),
      storedTurn(3, [user("PRIVATE_NEWEST"), reply("PRIVATE_REPLY")], {
        status: "completed",
      }),
    ];
    historyPage.mockResolvedValue(previous);
    await runConversationTurn(serviceTurn(), context);
    const logs = metricLogs(info);
    const history = collected.flatMap((entry) => entry.messages);
    expect(chat.mock.calls[0][2]).toHaveProperty("contextHistory");
    expect(logs).toHaveLength(1);
    expectNumeric(logs[0]);
    expect(logs[0]).toMatchObject({
      event: "agent_history_metrics",
      inputTurns: 3,
      includedTurns: 2,
      summarizedTurns: 0,
      droppedTurns: 0,
      inputChars: sourceChars(previous),
      outputChars: JSON.stringify(history).length,
      truncatedAssistantMessages: 0,
      estimatedHistoryTokens: estimatedTokens(history),
      hasPersistedSummary: 0,
    });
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
    historyPage.mockResolvedValue([source]);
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
    const history = collected.flatMap((entry) => entry.messages);
    expect(logs).toHaveLength(1);
    expectNumeric(logs[0]);
    expect(logs[0]).toMatchObject({
      event: "agent_history_metrics",
      inputTurns: 1,
      includedTurns: 1,
      summarizedTurns: 0,
      droppedTurns: 0,
      inputChars: sourceChars([resolved]),
      outputChars: JSON.stringify(history).length,
      truncatedAssistantMessages: 0,
      estimatedHistoryTokens: estimatedTokens(history),
      hasPersistedSummary: 0,
    });
    expect(history).toContainEqual(resolvedTool);
    expect(active).not.toHaveBeenCalled();
  });
});
