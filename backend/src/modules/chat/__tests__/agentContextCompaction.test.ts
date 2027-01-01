import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatCompletionChunk } from "openai/resources/chat/completions.js";

const completionCreate = vi.hoisted(() => vi.fn());

vi.mock("../../../shared/libs/aiClient.js", () => ({
  getAiClient: () => ({
    baseURL: "https://fake.example/v1",
    chat: { completions: { create: completionCreate } },
  }),
}));

vi.mock("../../../shared/config/env.js", () => ({
  getAiModel: () => "main-model",
  getAiBaseUrl: () => "https://fake.example/v1",
}));

vi.mock("../../skills/personalSkillService.js", () => ({
  personalSkillService: { getEnabledSnapshot: async () => [] },
}));

import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { categoryService } from "../../categories/index.js";
import type { McpContext } from "../../mcp/index.js";
import { agentService } from "../agent/services/agentService.js";
import type { AgentMemory, AgentStreamHooks } from "../types/IAgent.js";
import type { ConversationContextSummary } from "../conversations/models/conversation.model.js";
import {
  prepareContextTurn,
  type PreparedTurn,
} from "../utils/agentMessages.js";
import type { ChatCompletionMessageParam as Message } from "openai/resources/chat/completions.js";

const OWNER_ID = "507f1f77bcf86cd799439011";
const CURRENT_SENTINEL = "CURRENT_REQUEST_SENTINEL";
const SUMMARY_SENTINEL = "SUMMARY_NARRATIVE_SENTINEL";
const PRIVATE_SKILL_BODY = "PRIVATE_SKILL_BODY_SHOULD_NOT_LEAK";

type Summary = ConversationContextSummary;
type ContextHistory = NonNullable<AgentMemory["contextHistory"]>;

const prepared = (
  sequence: number,
  messages: Message[],
  extra: Partial<PreparedTurn> = {},
): PreparedTurn => ({
  sequence,
  messages,
  preserved: false,
  estimatedTokens: Math.ceil(
    Buffer.byteLength(JSON.stringify(messages), "utf8") / 3.5,
  ),
  status: "completed",
  ...extra,
});

async function* streamOf(turns: PreparedTurn[]): AsyncGenerator<PreparedTurn> {
  for (const turn of turns) yield turn;
}

const summaryFixture = (overrides: Partial<Summary> = {}): Summary => ({
  goals: ["SUMMARY_GOAL_SENTINEL"],
  constraints: ["Keep writing in Vietnamese"],
  decisions: ["Use chapter two"],
  pendingQuestions: [],
  narrative: SUMMARY_SENTINEL,
  confirmedActions: [],
  uncertainActions: [],
  references: [],
  upToSequence: 3,
  sourceTurnCount: 3,
  estimatedTokens: 42,
  updatedAt: new Date("2027-01-01T00:00:00.000Z"),
  ...overrides,
});

const summaryCompletion = (narrative = SUMMARY_SENTINEL) => ({
  choices: [
    {
      finish_reason: "stop",
      message: {
        role: "assistant",
        content: JSON.stringify({
          goals: ["Fold old history"],
          constraints: ["Keep recent turns"],
          decisions: [],
          pendingQuestions: [],
          narrative,
        }),
      },
    },
  ],
  usage: { prompt_tokens: 40, completion_tokens: 20, total_tokens: 60 },
});

const textCompletion = (content: string) => ({
  choices: [{ message: { role: "assistant", content } }],
});

const toolCompletion = (id: string) => ({
  choices: [
    {
      message: {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id,
            type: "function",
            function: { name: "orbit_list_categories", arguments: "{}" },
          },
        ],
      },
    },
  ],
});

const overflowError = () =>
  Object.assign(new Error("maximum context length exceeded"), {
    status: 400,
    code: "context_length_exceeded",
  });

const streamChunk = (delta: object): ChatCompletionChunk => ({
  id: "chunk",
  object: "chat.completion.chunk",
  created: Date.now(),
  model: "main-model",
  choices: [
    {
      index: 0,
      delta: delta as unknown as ChatCompletionChunk.Choice.Delta,
      finish_reason: null,
      logprobs: null,
    },
  ],
});

function requestOf(call: unknown[]): {
  params: Record<string, unknown>;
  messages: Message[];
  tools: unknown[];
  model: unknown;
} {
  const params = (call[0] ?? {}) as Record<string, unknown>;
  const messages = (params.messages ?? []) as Message[];
  const tools = (params.tools ?? []) as unknown[];
  return { params, messages, tools, model: params.model };
}

const requestEstimate = (messages: Message[], tools: unknown[]) =>
  Math.ceil(
    (Buffer.byteLength(JSON.stringify(messages), "utf8") +
      Buffer.byteLength(JSON.stringify(tools), "utf8")) /
      3.5,
  );

const providerCalls = () => completionCreate.mock.calls.map(requestOf);
const mainRequests = () =>
  providerCalls().filter((call) => call.model === "main-model");
const summaryRequests = () =>
  providerCalls().filter((call) => call.model !== "main-model");

const context: McpContext = {
  user: {
    _id: OWNER_ID,
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  },
  requestId: "req-compaction",
  replyPolicy: { enabled: false, maxCount: 4, revision: 0 },
} as unknown as McpContext;

const bigOldTurn = (sequence: number, padding = 36_000) =>
  prepared(sequence, [
    {
      role: "user",
      content: `OLD_TURN_${sequence}_SENTINEL ${"x".repeat(padding)}`,
    },
    { role: "assistant", content: `Old answer ${sequence}` },
  ]);

const recentTurns = () =>
  [4, 5, 6, 7].map((sequence) =>
    prepared(sequence, [
      { role: "user", content: `RECENT_TURN_${sequence}_SENTINEL` },
      { role: "assistant", content: `Recent answer ${sequence}` },
    ]),
  );

const privateSkillTurn = (): PreparedTurn =>
  prepareContextTurn(
    {
      sequence: 1,
      status: "completed",
      messages: [
        { role: "user", content: "Load the old private skill" },
        {
          role: "assistant",
          content: null,
          tool_calls: [
            {
              id: "load-private",
              type: "function",
              function: {
                name: "load_skill",
                arguments: '{"skillId":"private"}',
              },
            },
          ],
        },
        {
          role: "tool",
          tool_call_id: "load-private",
          content: JSON.stringify({
            skillId: "private",
            document: "SKILL.md",
            version: "1",
            text: PRIVATE_SKILL_BODY + "y".repeat(36_000),
          }),
        },
        { role: "assistant", content: "Loaded the old skill" },
      ],
    },
    false,
  );

const captureCheckpoints = () => {
  const checkpoints: Message[][] = [];
  return {
    checkpoints,
    checkpoint: async (messages: Message[]) => {
      checkpoints.push(structuredClone(messages));
    },
  };
};

function stubContextEnv(
  values: {
    window?: number;
    reserve?: number;
    summaryModel?: string;
  } = {},
) {
  vi.stubEnv("AI_CONTEXT_WINDOW_TOKENS", String(values.window ?? 60_000));
  vi.stubEnv(
    "AI_CONTEXT_OUTPUT_RESERVE_TOKENS",
    String(values.reserve ?? 8_000),
  );
  vi.stubEnv("AI_SUMMARY_MODEL", values.summaryModel ?? "summary-model");
}

describe("agent context compaction", () => {
  beforeEach(() => {
    completionCreate.mockReset();
    vi.stubEnv("MCP_ENABLED", "false");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("A2UI_TASK_PROPOSALS_ENABLED", "false");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("folds old contextHistory turns proactively, persists the summary, and keeps checkpoints on the current turn", async () => {
    stubContextEnv({ window: 38_000, reserve: 4_000 });
    const saved: Array<{ expectedCursor: number; next: Summary }> = [];
    const saves = vi.fn(async (expectedCursor: number, next: Summary) => {
      saved.push({ expectedCursor, next });
      return true;
    });
    const history: ContextHistory = {
      summary: null,
      turns: streamOf([
        privateSkillTurn(),
        bigOldTurn(2),
        bigOldTurn(3),
        ...recentTurns(),
      ]),
      save: saves,
    };
    completionCreate.mockImplementation(async (params: { model?: string }) => {
      if (params.model !== "main-model") return summaryCompletion();
      return textCompletion("Done");
    });
    const { checkpoints, checkpoint } = captureCheckpoints();

    await expect(
      agentService.chatWithMcp(CURRENT_SENTINEL, context, {
        contextHistory: history,
        checkpoint,
      }),
    ).resolves.toBe("Done");

    expect(mainRequests()).toHaveLength(1);
    expect(summaryRequests().length).toBeGreaterThanOrEqual(1);
    expect(summaryRequests().length).toBeLessThanOrEqual(2);
    expect(saves).toHaveBeenCalledTimes(1);
    expect(saved[0].expectedCursor).toBe(0);
    expect(saved[0].next.upToSequence).toBe(3);
    expect(saved[0].next.sourceTurnCount).toBe(3);
    expect(saved[0].next.goals).toEqual(["Fold old history"]);

    const [main] = mainRequests();
    const serializedMain = JSON.stringify(main.messages);
    expect(serializedMain).toContain(CURRENT_SENTINEL);
    expect(serializedMain).toContain(SUMMARY_SENTINEL);
    expect(serializedMain).not.toContain("OLD_TURN_1_SENTINEL");
    expect(serializedMain).not.toContain("OLD_TURN_2_SENTINEL");
    expect(serializedMain).not.toContain("OLD_TURN_3_SENTINEL");
    for (const sequence of [4, 5, 6, 7]) {
      expect(serializedMain).toContain(`RECENT_TURN_${sequence}_SENTINEL`);
    }
    expect(serializedMain).not.toContain(PRIVATE_SKILL_BODY);
    const serializedSummary = JSON.stringify(
      summaryRequests().map((call) => call.messages),
    );
    expect(serializedSummary).not.toContain(PRIVATE_SKILL_BODY);
    expect(serializedSummary).toContain("OLD_TURN_2_SENTINEL");
    expect(serializedMain).not.toContain("PRIVATE_SKILL_BODY");

    expect(checkpoints.length).toBeGreaterThanOrEqual(2);
    for (const checkpointMessages of checkpoints) {
      const serialized = JSON.stringify(checkpointMessages);
      expect(serialized).toContain(CURRENT_SENTINEL);
      expect(serialized).not.toContain("OLD_TURN_1_SENTINEL");
      expect(serialized).not.toContain("RECENT_TURN_4_SENTINEL");
      expect(serialized).not.toContain(SUMMARY_SENTINEL);
      expect(serialized).not.toContain(PRIVATE_SKILL_BODY);
    }
    expect(JSON.stringify(checkpoints.at(-1))).toContain("Done");
  });

  it("keeps a protected proposal source turn out of the summary and leaves it in the provider view", async () => {
    stubContextEnv({ window: 60_000, reserve: 8_000 });
    const saves = vi.fn(async () => true);
    const proposalSource: Message[] = [
      { role: "user", content: "PROPOSAL_SOURCE_SENTINEL" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "propose-1",
            type: "function",
            function: {
              name: "propose_tasks",
              arguments: '{"items":[{"title":"Protected"}]}',
            },
          },
        ],
      },
      {
        role: "tool",
        tool_call_id: "propose-1",
        content: JSON.stringify({
          status: "proposed",
          proposalId: "proposal-protected",
          createdTasks: [],
        }),
      },
    ];
    const history: ContextHistory = {
      summary: summaryFixture({
        upToSequence: 1,
        sourceTurnCount: 1,
        narrative: `${SUMMARY_SENTINEL}_PROTECTED`,
      }),
      turns: streamOf([
        prepared(2, proposalSource, { preserved: true }),
        ...recentTurns(),
      ]),
      save: saves,
    };
    completionCreate.mockResolvedValueOnce(textCompletion("Kept"));
    const { checkpoints, checkpoint } = captureCheckpoints();

    await expect(
      agentService.chatWithMcp("What changed?", context, {
        contextHistory: history,
        checkpoint,
      }),
    ).resolves.toBe("Kept");

    expect(saves).not.toHaveBeenCalled();
    const [request] = mainRequests();
    const serialized = JSON.stringify(request.messages);
    expect(serialized).toContain("PROPOSAL_SOURCE_SENTINEL");
    expect(serialized).toContain("proposal-protected");
    expect(serialized).toContain(`${SUMMARY_SENTINEL}_PROTECTED`);
    expect(serialized).toContain("What changed?");
    expect(JSON.stringify(checkpoints)).toContain("What changed?");
    expect(JSON.stringify(checkpoints)).not.toContain(
      "PROPOSAL_SOURCE_SENTINEL",
    );
    expect(JSON.stringify(checkpoints)).not.toContain(SUMMARY_SENTINEL);
  });

  it("reuses an existing persisted summary without rewriting it and keeps legacy history working", async () => {
    stubContextEnv({ window: 300_000, reserve: 16_000 });
    const saves = vi.fn(async () => true);
    const history: ContextHistory = {
      summary: summaryFixture({ upToSequence: 5, sourceTurnCount: 5 }),
      turns: streamOf([
        prepared(6, [
          { role: "user", content: "AFTER_CURSOR_SENTINEL" },
          { role: "assistant", content: "After cursor answer" },
        ]),
      ]),
      save: saves,
    };
    completionCreate.mockResolvedValueOnce(textCompletion("Done"));
    const { checkpoints, checkpoint } = captureCheckpoints();

    await agentService.chatWithMcp(CURRENT_SENTINEL, context, {
      contextHistory: history,
      checkpoint,
    });
    expect(summaryRequests()).toHaveLength(0);
    expect(saves).not.toHaveBeenCalled();
    const [reused] = mainRequests();
    expect(JSON.stringify(reused.messages)).toContain(SUMMARY_SENTINEL);
    expect(JSON.stringify(reused.messages)).toContain("AFTER_CURSOR_SENTINEL");
    expect(JSON.stringify(checkpoints)).not.toContain("AFTER_CURSOR_SENTINEL");

    completionCreate.mockReset();
    completionCreate.mockResolvedValueOnce(textCompletion("Legacy done"));
    await expect(
      agentService.chatWithMcp(CURRENT_SENTINEL, context, {
        history: [
          { role: "user", content: "LEGACY_HISTORY_USER" },
          { role: "assistant", content: "LEGACY_HISTORY_REPLY" },
        ],
      }),
    ).resolves.toBe("Legacy done");
    expect(summaryRequests()).toHaveLength(0);
    const [legacy] = mainRequests();
    expect(JSON.stringify(legacy.messages)).toContain("LEGACY_HISTORY_USER");
    expect(JSON.stringify(legacy.messages)).toContain("LEGACY_HISTORY_REPLY");
  });

  it("does not replay a streaming round after reasoning.delta was published", async () => {
    stubContextEnv({ window: 60_000, reserve: 8_000 });
    completionCreate.mockImplementation(async (params: { model?: string }) => {
      if (params.model !== "main-model") return summaryCompletion();
      return (async function* () {
        yield streamChunk({ reasoning_content: "r".repeat(80) });
        throw overflowError();
      })();
    });
    const emitted: Array<{ type: string; payload: Record<string, unknown> }> =
      [];
    const stream: AgentStreamHooks = {
      signal: new AbortController().signal,
      emit: async (event) => {
        emitted.push(
          event as { type: string; payload: Record<string, unknown> },
        );
      },
    };
    const history: ContextHistory = {
      summary: null,
      turns: streamOf([bigOldTurn(1, 4_000), ...recentTurns()]),
      save: vi.fn(async () => true),
    };

    const failure = agentService.chatWithMcp(CURRENT_SENTINEL, context, {
      contextHistory: history,
      stream,
    });
    await expect(failure).rejects.toMatchObject({
      code: "AI_0018",
    });
    await expect(failure).rejects.toBeInstanceOf(AppError);
    expect(mainRequests()).toHaveLength(1);
    expect(summaryRequests()).toHaveLength(0);
    const reasoning = emitted.filter(
      (event) => event.type === "reasoning.delta",
    );
    expect(reasoning).toHaveLength(1);
    expect(reasoning[0].payload.text).toBe("r".repeat(80));
    expect(
      emitted.filter((event) => event.type === "assistant.delta"),
    ).toHaveLength(0);
  });

  it("does not replay a streaming round after assistant.delta text was published", async () => {
    stubContextEnv({ window: 60_000, reserve: 8_000 });
    completionCreate.mockImplementation(async (params: { model?: string }) => {
      if (params.model !== "main-model") return summaryCompletion();
      return (async function* () {
        yield streamChunk({ content: "VISIBLE_PARTIAL_TEXT" });
        throw overflowError();
      })();
    });
    const emitted: Array<{ type: string; payload: Record<string, unknown> }> =
      [];
    const history: ContextHistory = {
      summary: null,
      turns: streamOf([bigOldTurn(1, 4_000), ...recentTurns()]),
      save: vi.fn(async () => true),
    };

    await expect(
      agentService.chatWithMcp(CURRENT_SENTINEL, context, {
        contextHistory: history,
        stream: {
          signal: new AbortController().signal,
          emit: async (event) => {
            emitted.push(
              event as { type: string; payload: Record<string, unknown> },
            );
          },
        },
      }),
    ).rejects.toMatchObject({ code: AI_ERROR.CONTEXT_LENGTH_EXCEEDED.code });
    expect(mainRequests()).toHaveLength(1);
    expect(summaryRequests()).toHaveLength(0);
    expect(emitted.filter((event) => event.type === "assistant.delta")).toEqual(
      [
        expect.objectContaining({
          payload: expect.objectContaining({ text: "VISIBLE_PARTIAL_TEXT" }),
        }),
      ],
    );
  });

  it("does not replay a second provider overflow beyond the single retry", async () => {
    stubContextEnv({ window: 60_000, reserve: 8_000 });
    const saves = vi.fn(async () => true);
    const history: ContextHistory = {
      summary: null,
      turns: streamOf([bigOldTurn(1, 20_000), ...recentTurns()]),
      save: saves,
    };
    completionCreate.mockImplementation(async (params: { model?: string }) => {
      if (params.model !== "main-model") return summaryCompletion();
      throw overflowError();
    });

    await expect(
      agentService.chatWithMcp(CURRENT_SENTINEL, context, {
        contextHistory: history,
      }),
    ).rejects.toMatchObject({ code: AI_ERROR.CONTEXT_LENGTH_EXCEEDED.code });
    const main = mainRequests();
    expect(main).toHaveLength(2);
    expect(requestEstimate(main[1].messages, main[1].tools)).toBeLessThan(
      requestEstimate(main[0].messages, main[0].tools),
    );
    expect(summaryRequests().length).toBeLessThanOrEqual(2);
  });

  it("does not persist or repeat a summary that produces no token reduction", async () => {
    stubContextEnv({ window: 100_000, reserve: 8_000 });
    const saves = vi.fn(async () => true);
    const history: ContextHistory = {
      summary: null,
      turns: streamOf([
        prepared(1, [
          { role: "user", content: "OLD_TINY_1" },
          { role: "assistant", content: "Tiny answer 1" },
        ]),
        prepared(2, [
          { role: "user", content: "OLD_TINY_2" },
          { role: "assistant", content: "Tiny answer 2" },
        ]),
        prepared(3, [
          { role: "user", content: "RECENT_TINY_3" },
          { role: "assistant", content: "Tiny answer 3" },
        ]),
        prepared(4, [
          { role: "user", content: "RECENT_TINY_4" },
          { role: "assistant", content: "Tiny answer 4" },
        ]),
        prepared(5, [
          { role: "user", content: "RECENT_TINY_5" },
          { role: "assistant", content: "Tiny answer 5" },
        ]),
        prepared(6, [
          { role: "user", content: "RECENT_TINY_6" },
          { role: "assistant", content: "Tiny answer 6" },
        ]),
      ]),
      save: saves,
    };
    completionCreate.mockImplementation(async (params: { model?: string }) => {
      if (params.model !== "main-model") return summaryCompletion();
      return textCompletion("Handled without gain");
    });

    await expect(
      agentService.chatWithMcp(`PRESSURE_${"p".repeat(260_000)}`, context, {
        contextHistory: history,
      }),
    ).resolves.toBe("Handled without gain");

    expect(summaryRequests()).toHaveLength(1);
    expect(saves).not.toHaveBeenCalled();
    expect(mainRequests()).toHaveLength(1);
    expect(JSON.stringify(mainRequests()[0].messages)).toContain("PRESSURE_");
  });

  it("compacts over-budget mixed history and current tool exchanges on overflow, retries once, and preserves real checkpoints", async () => {
    stubContextEnv({ window: 40_000, reserve: 4_000 });
    const categoryA = {
      _id: "507f1f77bcf86cd799439021",
      name: "CATEGORY_RESULT_A " + "a".repeat(5_800),
      description: null,
    };
    const categoryB = {
      _id: "507f1f77bcf86cd799439022",
      name: "CATEGORY_RESULT_B " + "b".repeat(5_800),
      description: null,
    };
    const getAll = vi
      .spyOn(categoryService, "getAll")
      .mockResolvedValueOnce([categoryA] as never)
      .mockResolvedValueOnce([categoryB] as never);
    const saves = vi.fn(async () => true);
    const historyTurns = [
      bigOldTurn(1, 5_800),
      bigOldTurn(2, 5_800),
      bigOldTurn(3, 5_800),
      bigOldTurn(4, 5_800),
      bigOldTurn(5, 5_800),
      ...recentTurns(),
    ];
    const history: ContextHistory = {
      summary: null,
      turns: streamOf(historyTurns),
      save: saves,
    };
    let mainIndex = 0;
    let summaryCount = 0;
    completionCreate.mockImplementation(async (params: { model?: string }) => {
      if (params.model !== "main-model") {
        summaryCount++;
        return summaryCompletion(`${SUMMARY_SENTINEL}_${summaryCount}`);
      }
      const call = mainIndex++;
      if (call === 0) return toolCompletion("list-1");
      if (call === 1) return toolCompletion("list-2");
      if (call === 2) throw overflowError();
      return textCompletion("Recovered after overflow");
    });
    const { checkpoints, checkpoint } = captureCheckpoints();

    await expect(
      agentService.chatWithMcp(CURRENT_SENTINEL, context, {
        contextHistory: history,
        checkpoint,
      }),
    ).resolves.toBe("Recovered after overflow");

    expect(getAll).toHaveBeenCalledTimes(2);
    expect(summaryRequests().length).toBeLessThanOrEqual(2);
    expect(saves.mock.calls.length).toBeLessThanOrEqual(2);
    const main = mainRequests();
    expect(main).toHaveLength(4);
    const failed = main[2];
    const retry = main[3];
    expect(retry.messages.some((m) => m.role === "tool")).toBe(true);
    expect(JSON.stringify(retry.messages)).toContain(CURRENT_SENTINEL);
    expect(JSON.stringify(retry.messages)).toContain("CATEGORY_RESULT_B");
    expect(requestEstimate(retry.messages, retry.tools)).toBeLessThan(
      requestEstimate(failed.messages, failed.tools),
    );
    expect(JSON.stringify(retry.messages)).not.toContain("OLD_TURN_1_SENTINEL");

    const serializedCheckpoints = JSON.stringify(checkpoints);
    expect(serializedCheckpoints).toContain(CURRENT_SENTINEL);
    expect(serializedCheckpoints).not.toContain("OLD_TURN_1_SENTINEL");
    expect(serializedCheckpoints).not.toContain("RECENT_TURN_4_SENTINEL");
    expect(serializedCheckpoints).not.toContain(SUMMARY_SENTINEL);
    expect(serializedCheckpoints).toContain("CATEGORY_RESULT_A");
    expect(serializedCheckpoints).toContain("CATEGORY_RESULT_B");
    const toolCalls = checkpoints
      .at(-1)
      ?.filter(
        (message) => message.role === "assistant" && message.tool_calls?.length,
      );
    expect(
      (toolCalls ?? []).flatMap((message) =>
        (message.role === "assistant" ? message.tool_calls : [])?.map(
          (call) => call.id,
        ),
      ),
    ).toEqual(expect.arrayContaining(["list-1", "list-2"]));
  });
});
