import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions.js";
import type { ContextConfig } from "../../../shared/config/aiContext.js";
import { AppError } from "../../../shared/errors/AppError.js";
import { createUsageGroup } from "../../../shared/libs/aiUsage.js";
import { createContextController } from "../agent/services/contextController.js";
import type * as ContextSummaryService from "../agent/services/contextSummaryService.js";
import type { ConversationContextSummary } from "../conversations/models/conversation.model.js";
import { createAgentBudget, type AgentBudget } from "../utils/agentBudget.js";
import {
  prepareContextTurn,
  type PreparedTurn,
} from "../utils/agentMessages.js";
import { estimateRequestTokens } from "../utils/contextTokens.js";

const summarizeMock = vi.hoisted(() => vi.fn());

vi.mock(
  "../agent/services/contextSummaryService.js",
  async (importOriginal) => {
    const actual = await importOriginal<typeof ContextSummaryService>();
    return { ...actual, summarize: summarizeMock };
  },
);

const DEFAULT_CONFIG: ContextConfig = {
  windowTokens: 300_000,
  outputReserve: 16_000,
  input: 284_000,
  summaryRatio: 0.75,
  targetRatio: 0.5,
  summaryModel: "summary-model",
  summaryWindow: 128_000,
  summaryOutput: 4_000,
  summaryInput: 124_000,
};

const PRESSURE_CONFIG: ContextConfig = {
  ...DEFAULT_CONFIG,
  windowTokens: 16_000,
  outputReserve: 2_000,
  input: 14_000,
};

const SYSTEM: ChatCompletionMessageParam = {
  role: "system",
  content: "System",
};
const CURRENT: ChatCompletionMessageParam[] = [
  { role: "user", content: "CURRENT_REQUEST" },
];

async function* stream(turns: PreparedTurn[]) {
  for (const turn of turns) yield turn;
}

const completed = (
  sequence: number,
  user: string,
  assistant = "ok",
  preserved = false,
): PreparedTurn =>
  prepareContextTurn(
    {
      sequence,
      status: "completed",
      messages: [
        { role: "user", content: user },
        { role: "assistant", content: assistant },
      ],
    },
    preserved,
  );

const pending = (sequence: number): PreparedTurn =>
  prepareContextTurn({
    sequence,
    status: "awaiting_user",
    messages: [{ role: "user", content: "PENDING_TURN" }],
  });

const memory = (upToSequence: number): ConversationContextSummary => ({
  goals: [],
  constraints: [],
  decisions: [],
  pendingQuestions: [],
  narrative: "memory",
  confirmedActions: [],
  uncertainActions: [],
  references: [],
  upToSequence,
  sourceTurnCount: upToSequence,
  estimatedTokens: 16,
  updatedAt: new Date("2027-01-01T00:00:00.000Z"),
});

const controller = (
  turns: PreparedTurn[],
  options: {
    config?: ContextConfig;
    save?: (
      expectedCursor: number,
      next: ConversationContextSummary,
    ) => Promise<boolean>;
    budget?: AgentBudget;
  } = {},
) => {
  const save = vi.fn(options.save ?? (async () => true));
  const context = createContextController({
    history: { summary: null, turns: stream(turns), save },
    config: options.config ?? DEFAULT_CONFIG,
    budget: options.budget ?? createAgentBudget(),
    usageGroup: createUsageGroup("507f1f77bcf86cd799439011"),
  });
  return { context, save };
};

const summaryCalls = () => summarizeMock.mock.calls.length;

const sequencesPassed = (callIndex: number): number[] => {
  const params = summarizeMock.mock.calls[callIndex][0] as {
    turns: PreparedTurn[];
  };
  return params.turns.map((turn) => turn.sequence);
};

describe("context controller staging", () => {
  beforeEach(() => {
    summarizeMock.mockReset();
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([500, 2100])(
    "keeps %i tiny turns below 60%% without loss or summaries",
    async (count) => {
      const turns = Array.from({ length: count }, (_, index) =>
        completed(index + 1, `TINY_TURN_${index + 1}_END`),
      );
      const { context, save } = controller(turns);

      const output = await context.prepare(SYSTEM, CURRENT, []);
      const serialized = JSON.stringify(output);

      expect(serialized.match(/TINY_TURN_\d+_END/g)?.length ?? 0).toBe(count);
      expect(serialized).toContain("CURRENT_REQUEST");
      expect(serialized).not.toContain("Earlier conversation memory");
      expect(estimateRequestTokens(output, [])).toBeLessThan(
        Math.floor(DEFAULT_CONFIG.input * 0.6),
      );
      expect(summaryCalls()).toBe(0);
      expect(save).not.toHaveBeenCalled();
    },
  );

  it("never folds across a history gap", async () => {
    summarizeMock.mockImplementation(
      async ({ turns }: { turns: PreparedTurn[] }) =>
        ({ ok: true, summary: memory(turns.at(-1)!.sequence) }) as const,
    );
    const turns = [
      completed(1, `GAP_OLD_1 ${"x".repeat(32_000)}`),
      completed(2, `GAP_OLD_2 ${"x".repeat(4_000)}`),
      completed(3, `GAP_OLD_3 ${"x".repeat(4_000)}`),
      // sequence 4 is missing
      ...Array.from({ length: 4 }, (_, index) =>
        completed(index + 5, `RECENT_${index + 5}`),
      ),
    ];
    const { context, save } = controller(turns, {
      config: PRESSURE_CONFIG,
    });

    await expect(context.prepare(SYSTEM, CURRENT, [])).resolves.toBeDefined();

    expect(summaryCalls()).toBe(1);
    expect(sequencesPassed(0)).toEqual([1, 2, 3]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ upToSequence: 3 }),
    );
  });

  it("never folds across a pending awaiting-user turn", async () => {
    summarizeMock.mockImplementation(
      async ({ turns }: { turns: PreparedTurn[] }) =>
        ({ ok: true, summary: memory(turns.at(-1)!.sequence) }) as const,
    );
    const turns = [
      completed(1, `PENDING_OLD ${"x".repeat(34_000)}`),
      pending(2),
      completed(3, `AFTER_PENDING ${"x".repeat(6_000)}`),
      ...Array.from({ length: 4 }, (_, index) =>
        completed(index + 4, `RECENT_${index + 4}`),
      ),
    ];
    const { context, save } = controller(turns, {
      config: PRESSURE_CONFIG,
    });

    await expect(context.prepare(SYSTEM, CURRENT, [])).resolves.toBeDefined();

    expect(summaryCalls()).toBe(1);
    expect(sequencesPassed(0)).toEqual([1]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ upToSequence: 1 }),
    );
  });

  it("fails closed when the history save returns false", async () => {
    summarizeMock.mockImplementation(
      async ({ turns }: { turns: PreparedTurn[] }) =>
        ({ ok: true, summary: memory(turns.at(-1)!.sequence) }) as const,
    );
    const save = vi.fn(async () => false);
    const turns = [
      completed(1, `LOST_FENCE ${"x".repeat(40_000)}`),
      ...Array.from({ length: 4 }, (_, index) =>
        completed(index + 2, `RECENT_${index + 2}`),
      ),
    ];
    const { context } = controller(turns, {
      config: PRESSURE_CONFIG,
      save,
    });

    await expect(context.prepare(SYSTEM, CURRENT, [])).rejects.toBeInstanceOf(
      AppError,
    );
    expect(summaryCalls()).toBe(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ upToSequence: 1 }),
    );
  });

  it("shares at most two summary calls across rounds", async () => {
    summarizeMock.mockImplementation(
      async ({ turns }: { turns: PreparedTurn[] }) =>
        ({ ok: true, summary: memory(turns[0].sequence) }) as const,
    );
    const turns = [
      ...Array.from({ length: 6 }, (_, index) =>
        completed(index + 1, `CALL_OLD_${index + 1} ${"x".repeat(10_500)}`),
      ),
      ...Array.from({ length: 4 }, (_, index) =>
        completed(index + 7, `RECENT_${index + 7}`),
      ),
    ];
    const { context, save } = controller(turns, {
      config: PRESSURE_CONFIG,
    });

    await context.prepare(SYSTEM, CURRENT, []);
    await context.prepare(SYSTEM, CURRENT, []);

    expect(summaryCalls()).toBe(2);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0][0]).toBe(0);
    expect(save.mock.calls[1][0]).toBe(1);
  });

  it("does not repeat a failed prefix across rounds", async () => {
    summarizeMock.mockResolvedValue({
      ok: false,
      reason: "provider_error",
    });
    const turns = [
      completed(1, `FAILED_PREFIX ${"x".repeat(40_000)}`),
      ...Array.from({ length: 4 }, (_, index) =>
        completed(index + 2, `RECENT_${index + 2}`),
      ),
    ];
    const { context, save } = controller(turns, {
      config: PRESSURE_CONFIG,
    });

    await context.prepare(SYSTEM, CURRENT, []);
    await context.prepare(SYSTEM, CURRENT, []);

    expect(summaryCalls()).toBe(1);
    expect(save).not.toHaveBeenCalled();
  });

  it("drops unprotected turns on overflow even when a protected proposal comes first", async () => {
    const turns = [
      completed(1, "PROTECTED_PROPOSAL_REQUEST", "proposal", true),
      ...Array.from({ length: 6 }, (_, index) =>
        completed(
          index + 2,
          `UNPROTECTED_${index + 2}_END ${"y".repeat(18_000)}`,
        ),
      ),
    ];
    const { context, save } = controller(turns, {
      config: PRESSURE_CONFIG,
    });

    const output = await context.prepare(SYSTEM, CURRENT, [], true);
    const serialized = JSON.stringify(output);

    expect(serialized).toContain("PROTECTED_PROPOSAL_REQUEST");
    expect(serialized).toContain("CURRENT_REQUEST");
    expect(serialized).not.toContain("UNPROTECTED_2_END");
    expect(serialized).not.toContain("UNPROTECTED_3_END");
    expect(serialized).toContain("UNPROTECTED_7_END");
    expect(estimateRequestTokens(output, [])).toBeLessThanOrEqual(
      PRESSURE_CONFIG.input,
    );
    expect(summaryCalls()).toBe(0);
    expect(save).not.toHaveBeenCalled();
  });
});
