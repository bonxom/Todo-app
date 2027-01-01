import mongoose from "mongoose";
import { OpenAI } from "openai";
import { describe, expect, it } from "vitest";
import { AppError } from "../../../shared/errors/AppError.js";
import { AI_ERROR } from "../../../shared/errors/definitions/aiErrors.js";
import {
  resultFor,
  sanitizeTerminalReason,
  terminalReasonFromError,
  turnMessages,
} from "../utils/conversationView.js";
import type { ChatTurn } from "../types/IChatTurn.js";

function makeTurn(overrides: Partial<ChatTurn> = {}): ChatTurn {
  const now = new Date("2026-11-21T10:00:00.000Z");
  return {
    _id: "turn-1",
    conversationId: "conv-1",
    userId: new mongoose.Types.ObjectId(),
    requestId: "req-1",
    sequence: 1,
    executionToken: "tok-1",
    status: "completed",
    mode: "auto",
    userInput: "List my tasks",
    response: "Here are your tasks.",
    messages: [],
    interactions: [],
    activities: [],
    skillsRead: [],
    toolProgress: [],
    createdAt: now,
    updatedAt: now,
    expiresAt: new Date(now.getTime() + 300_000),
    ...overrides,
  };
}

describe("turnMessages", () => {
  it("projects turnId on user messages so clients can target user turns for editing", () => {
    const turn = makeTurn({
      _id: "turn-editable-1",
      userInput: "Summarize this PDF",
    });

    const messages = turnMessages(turn);
    const user = messages.find((m) => m.sender === "user") as
      { id: string; turnId?: string; text?: string } | undefined;

    expect(user).toBeDefined();
    expect(user?.id).toBe("turn-editable-1:user");
    expect(user?.turnId).toBe("turn-editable-1");
    expect(user?.text).toBe("Summarize this PDF");
  });

  it("includes persisted toolProgress on completed bot messages", () => {
    const turn = makeTurn({
      toolProgress: [
        {
          toolCallId: "call-1",
          label: "Đang tìm kiếm công việc",
          status: "succeeded",
          summary: "Đã tìm kiếm công việc",
        },
      ],
    });

    const messages = turnMessages(turn);
    const bot = messages.find((m) => m.sender === "bot");
    expect(bot).toBeDefined();
    expect((bot as { toolProgress?: unknown }).toolProgress).toEqual([
      {
        toolCallId: "call-1",
        label: "Đang tìm kiếm công việc",
        status: "succeeded",
        summary: "Đã tìm kiếm công việc",
      },
    ]);
  });

  it("omits toolProgress when a turn has no tool calls", () => {
    const turn = makeTurn({ toolProgress: [] });
    const messages = turnMessages(turn);
    const bot = messages.find((m) => m.sender === "bot");
    expect(bot).toBeDefined();
    expect("toolProgress" in (bot as object)).toBe(false);
  });

  it("includes persisted reasoningBlocks on completed bot messages when present", () => {
    const turn = makeTurn({
      reasoningBlocks: [
        { blockId: "turn-1:r0", text: "Plan step 1", order: 1 },
      ],
    });
    const messages = turnMessages(turn);
    const bot = messages.find((m) => m.sender === "bot");
    expect((bot as { reasoningBlocks?: unknown }).reasoningBlocks).toEqual([
      { blockId: "turn-1:r0", text: "Plan step 1", order: 1 },
    ]);
  });

  it("includes companionText on bot messages when presentation envelope carries it", () => {
    const turn = makeTurn({
      response: "Mình đã tổng hợp lịch học của bạn bên dưới:",
    });
    const messages = turnMessages(turn, {
      text: "Fallback summary",
      companionText: "Mình đã tổng hợp lịch học của bạn bên dưới:",
    } as never);
    const bot = messages.find((m) => m.sender === "bot");
    expect(bot).toBeDefined();
    expect((bot as { companionText?: string }).companionText).toBe(
      "Mình đã tổng hợp lịch học của bạn bên dưới:",
    );
  });

  it("projects turnStatus completed on completed turns and sanitizes terminalReason on failed turns", () => {
    const completedMsgs = turnMessages(makeTurn({ status: "completed" }));
    const completedBot = completedMsgs.find((m) => m.sender === "bot") as
      { turnStatus?: string; terminalReason?: string } | undefined;
    expect(completedBot?.turnStatus).toBe("completed");
    expect(completedBot?.terminalReason).toBeUndefined();

    const failedRawMsgs = turnMessages(
      makeTurn({
        status: "failed",
        terminalReason: "OpenAI 502 raw upstream html body secret=xyz",
        activities: [
          {
            id: "act-1",
            requestId: "req-1",
            toolCallId: "tc-1",
            kind: "task_created",
            status: "succeeded",
            title: "Created: Benchmark",
            resourceType: "task",
            resourceId: "task-1",
            occurredAt: "2026-11-21T10:00:00.000Z",
          },
        ],
      }),
    );
    const failedBot = failedRawMsgs.find((m) => m.sender === "bot") as
      | {
          turnStatus?: string;
          terminalReason?: string;
          activities?: Array<{ id: string }>;
        }
      | undefined;
    expect(failedBot?.turnStatus).toBe("failed");
    expect(failedBot?.terminalReason).toBe("unknown_error");
    expect(failedBot?.activities).toHaveLength(1);

    const timedOutMsgs = turnMessages(
      makeTurn({
        status: "timed_out",
        terminalReason: "deadline_exceeded",
      }),
    );
    const timedOutBot = timedOutMsgs.find((m) => m.sender === "bot") as
      { turnStatus?: string; terminalReason?: string } | undefined;
    expect(timedOutBot?.turnStatus).toBe("timed_out");
    expect(timedOutBot?.terminalReason).toBe("deadline_exceeded");
  });

  it("returns empty text instead of hardcoded Vietnamese INTERRUPTED_REPLY on zero-tool failed turns (including seeded skill bootstrap calls)", () => {
    const msgs = turnMessages(
      makeTurn({
        status: "failed",
        terminalReason: "provider_error",
        response: "",
        partialResponse: "",
        messages: [
          { role: "user", content: "ê cu" },
          {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_seed_1",
                type: "function",
                function: {
                  name: "load_skill",
                  arguments: '{"skillId":"conversation"}',
                },
              },
            ],
          },
          { role: "tool", tool_call_id: "call_seed_1", content: "{}" },
          {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call_seed_2",
                type: "function",
                function: { name: "list_skills", arguments: "{}" },
              },
            ],
          },
          { role: "tool", tool_call_id: "call_seed_2", content: "[]" },
        ],
        toolProgress: [],
        activities: [],
      }),
    );
    const bot = msgs.find((m) => m.sender === "bot") as
      | { text?: string; turnStatus?: string; terminalReason?: string }
      | undefined;
    expect(bot?.turnStatus).toBe("failed");
    expect(bot?.terminalReason).toBe("provider_error");
    expect(bot?.text).toBe("");
  });

  it("retains interruptedReply summary when a failed turn actually had tool calls", () => {
    const msgs = turnMessages(
      makeTurn({
        status: "failed",
        terminalReason: "provider_error",
        response: "",
        messages: [
          { role: "user", content: "Create task" },
          {
            role: "assistant",
            content: null,
            tool_calls: [
              {
                id: "call-1",
                type: "function",
                function: { name: "orbit_create_task", arguments: "{}" },
              },
            ],
          },
        ],
      }),
    );
    const bot = msgs.find((m) => m.sender === "bot") as
      { text?: string } | undefined;
    expect(bot?.text).toContain("Phần trả lời bị gián đoạn");
  });
});

function sdkContextError(
  status: number,
  body: { code?: string; message?: string } = {
    code: "context_length_exceeded",
    message: "This model's maximum context length is 128000 tokens",
  },
): InstanceType<typeof OpenAI.APIError> {
  return OpenAI.APIError.generate(
    status,
    { error: body },
    undefined,
    new Headers(),
  );
}

describe("terminalReason context length mapping", () => {
  it("allows only the safe context_length_exceeded terminal reason", () => {
    expect(sanitizeTerminalReason("context_length_exceeded")).toBe(
      "context_length_exceeded",
    );
    expect(sanitizeTerminalReason("  context_length_exceeded  ")).toBe(
      "context_length_exceeded",
    );
    expect(
      sanitizeTerminalReason(
        "OpenAI 400 maximum context length exceeded secret=xyz",
      ),
    ).toBe("unknown_error");
  });

  it("maps classified and wrapped SDK context overflows to context_length_exceeded", () => {
    const sdk = sdkContextError(400);

    expect(
      terminalReasonFromError(new AppError(AI_ERROR.CONTEXT_LENGTH_EXCEEDED)),
    ).toBe("context_length_exceeded");
    expect(terminalReasonFromError(sdk)).toBe("context_length_exceeded");
    expect(
      terminalReasonFromError(new Error("gateway failed", { cause: sdk })),
    ).toBe("context_length_exceeded");
    expect(
      terminalReasonFromError(
        new AppError(AI_ERROR.PROVIDER_ERROR, { cause: sdk }),
      ),
    ).toBe("context_length_exceeded");
    expect(terminalReasonFromError(sdkContextError(413))).toBe(
      "context_length_exceeded",
    );
    expect(
      terminalReasonFromError(
        sdkContextError(422, {
          message: "prompt too long",
        }),
      ),
    ).toBe("context_length_exceeded");
  });

  it("does not map excluded provider failures to context_length_exceeded", () => {
    const rateLimit = sdkContextError(429);
    expect(terminalReasonFromError(rateLimit)).toBe("unknown_error");
    expect(
      terminalReasonFromError(
        new AppError(AI_ERROR.PROVIDER_ERROR, { cause: rateLimit }),
      ),
    ).toBe("provider_error");

    expect(
      terminalReasonFromError(
        sdkContextError(500, {
          code: "context_length_exceeded",
          message: "maximum context length",
        }),
      ),
    ).toBe("unknown_error");
    expect(
      terminalReasonFromError(
        sdkContextError(400, { message: "invalid request payload" }),
      ),
    ).toBe("unknown_error");
    expect(
      terminalReasonFromError(new OpenAI.APIConnectionTimeoutError()),
    ).toBe("unknown_error");
    expect(
      terminalReasonFromError(new AppError(AI_ERROR.PROVIDER_TIMEOUT)),
    ).toBe("provider_timeout");
  });

  it("projects context_length_exceeded on failed turns without leaking provider details", () => {
    const turn = makeTurn({
      status: "failed",
      terminalReason: "context_length_exceeded",
      response: "",
    });

    const bot = turnMessages(turn).find((m) => m.sender === "bot") as
      | { turnStatus?: string; terminalReason?: string; text?: string }
      | undefined;
    expect(bot?.turnStatus).toBe("failed");
    expect(bot?.terminalReason).toBe("context_length_exceeded");

    const res = resultFor(turn);
    expect(res.status).toBe("failed");
    expect(res.terminalReason).toBe("context_length_exceeded");
  });
});
