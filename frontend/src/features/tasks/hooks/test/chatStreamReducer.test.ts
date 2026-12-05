import { describe, expect, it } from "vitest";
import {
  createInitialChatRunState,
  projectMessage,
  reduceChatRun,
  type ChatRunState,
} from "../chatStreamReducer";
import type { TurnSnapshot } from "@/shared/types/chatStream";
import type { PublicReply } from "@/shared/types/replyBlocks";
import rawReplyFixture from "@/test/fixtures/reply-blocks-v1.json";

const replyFixture = rawReplyFixture as unknown as {
  reply: PublicReply;
};

describe("chatStreamReducer", () => {
  const turnId = "turn-reducer-1";
  const conversationId = "conv-reducer-1";

  const initialSnapshot: TurnSnapshot = {
    turnId,
    conversationId,
    requestId: "req-1",
    status: "processing",
    partialResponse: "",
    lastEventSeq: 1,
    toolProgress: [],
    deadlineAt: new Date().toISOString(),
  };

  const initialState: ChatRunState = {
    snapshot: initialSnapshot,
    connection: "live",
    reconnectAttempts: 0,
    messages: [
      {
        id: `${turnId}:bot`,
        sender: "bot",
        text: "",
        timestamp: initialSnapshot.deadlineAt,
      },
    ],
  };

  it("appends assistant.delta text in sequence and keeps message id ${turnId}:bot", () => {
    const action1 = {
      type: "EVENT" as const,
      event: {
        id: "2",
        event: "assistant.delta",
        data: {
          version: 1 as const,
          turnId,
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: { text: "Xin " },
        },
      },
    };

    const state1 = reduceChatRun(initialState, action1);
    expect(state1.snapshot?.partialResponse).toBe("Xin ");
    expect(state1.snapshot?.lastEventSeq).toBe(2);
    expect(state1.messages[0].id).toBe(`${turnId}:bot`);
    expect(state1.messages[0].text).toBe("Xin ");

    const action2 = {
      type: "EVENT" as const,
      event: {
        id: "3",
        event: "assistant.delta",
        data: {
          version: 1 as const,
          turnId,
          seq: 3,
          occurredAt: new Date().toISOString(),
          payload: { text: "chào!" },
        },
      },
    };

    const state2 = reduceChatRun(state1, action2);
    expect(state2.snapshot?.partialResponse).toBe("Xin chào!");
    expect(state2.snapshot?.lastEventSeq).toBe(3);
    expect(state2.messages[0].text).toBe("Xin chào!");
  });

  it("updates toolProgress in place on tool.started and tool.finished", () => {
    const startAction = {
      type: "EVENT" as const,
      event: {
        id: "2",
        event: "tool.started",
        data: {
          version: 1 as const,
          turnId,
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: { toolCallId: "call-1", label: "Tạo công việc" },
        },
      },
    };

    const state1 = reduceChatRun(initialState, startAction);
    expect(state1.snapshot?.toolProgress).toHaveLength(1);
    expect(state1.snapshot?.toolProgress[0]).toMatchObject({
      toolCallId: "call-1",
      label: "Tạo công việc",
      status: "started",
    });
    expect(state1.messages[0]?.toolProgress).toEqual([
      expect.objectContaining({
        toolCallId: "call-1",
        label: "Tạo công việc",
        status: "started",
      }),
    ]);

    const finishAction = {
      type: "EVENT" as const,
      event: {
        id: "3",
        event: "tool.finished",
        data: {
          version: 1 as const,
          turnId,
          seq: 3,
          occurredAt: new Date().toISOString(),
          payload: {
            toolCallId: "call-1",
            status: "succeeded" as const,
            summary: "Đã tạo xong",
          },
        },
      },
    };

    const state2 = reduceChatRun(state1, finishAction);
    expect(state2.snapshot?.toolProgress).toHaveLength(1);
    expect(state2.snapshot?.toolProgress[0]).toMatchObject({
      toolCallId: "call-1",
      status: "succeeded",
      summary: "Đã tạo xong",
    });
    expect(state2.messages[0]?.toolProgress).toEqual([
      expect.objectContaining({
        toolCallId: "call-1",
        status: "succeeded",
        summary: "Đã tạo xong",
      }),
    ]);
  });

  it("detects sequence gap and sets connection to reconnecting while preserving cursor", () => {
    const gapAction = {
      type: "EVENT" as const,
      event: {
        id: "5",
        event: "assistant.delta",
        data: {
          version: 1 as const,
          turnId,
          seq: 5, // Gap: current lastEventSeq is 1, expected 2
          occurredAt: new Date().toISOString(),
          payload: { text: "Bị mất gói tin" },
        },
      },
    };

    const state = reduceChatRun(initialState, gapAction);
    expect(state.connection).toBe("reconnecting");
    // Cursor preserved at 1 to replay from 1
    expect(state.snapshot?.lastEventSeq).toBe(1);
    expect(state.snapshot?.partialResponse).toBe("");
  });

  it("ignores events from a different turnId or duplicate sequence numbers", () => {
    const wrongTurnAction = {
      type: "EVENT" as const,
      event: {
        id: "2",
        event: "assistant.delta",
        data: {
          version: 1 as const,
          turnId: "different-turn",
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: { text: "ignore me" },
        },
      },
    };

    const state1 = reduceChatRun(initialState, wrongTurnAction);
    expect(state1).toBe(initialState);

    const duplicateAction = {
      type: "EVENT" as const,
      event: {
        id: "1",
        event: "assistant.delta",
        data: {
          version: 1 as const,
          turnId,
          seq: 1, // already at seq 1
          occurredAt: new Date().toISOString(),
          payload: { text: "duplicate" },
        },
      },
    };

    const state2 = reduceChatRun(initialState, duplicateAction);
    expect(state2).toBe(initialState);
  });

  it("updates terminal status, result, and marks connection idle on turn.finished", () => {
    const finishAction = {
      type: "EVENT" as const,
      event: {
        id: "2",
        event: "turn.finished",
        data: {
          version: 1 as const,
          turnId,
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: {
            status: "completed" as const,
            result: {
              turnId,
              conversationId,
              status: "completed" as const,
              mode: "auto" as const,
              response: "Hoàn thành nhiệm vụ",
            },
          },
        },
      },
    };

    const state = reduceChatRun(initialState, finishAction);
    expect(state.snapshot?.status).toBe("completed");
    expect(state.connection).toBe("idle");
    expect(state.messages[0].text).toBe("Hoàn thành nhiệm vụ");
  });

  it("accepts turn.finished even when sequence gap occurs, avoiding endless reconnect", () => {
    const gapFinishAction = {
      type: "EVENT" as const,
      event: {
        id: "10",
        event: "turn.finished",
        data: {
          version: 1 as const,
          turnId,
          seq: 10, // Gap: current is 1, expected 2, but received 10
          occurredAt: new Date().toISOString(),
          payload: {
            status: "completed" as const,
            result: {
              turnId,
              conversationId,
              status: "completed" as const,
              mode: "auto" as const,
              response: "Kết quả cuối cùng đầy đủ",
            },
          },
        },
      },
    };

    const state = reduceChatRun(initialState, gapFinishAction);
    expect(state.snapshot?.status).toBe("completed");
    expect(state.connection).toBe("idle");
    expect(state.snapshot?.lastEventSeq).toBe(10);
    expect(state.messages[0].text).toBe("Kết quả cuối cùng đầy đủ");
  });

  it("SET_SNAPSHOT overwrites state cleanly", () => {
    const newSnapshot: TurnSnapshot = {
      turnId: "turn-new",
      conversationId: "conv-new",
      requestId: "req-new",
      status: "completed",
      partialResponse: "Tải lại trang",
      lastEventSeq: 4,
      toolProgress: [],
      deadlineAt: new Date().toISOString(),
    };

    const state = reduceChatRun(initialState, {
      type: "SET_SNAPSHOT",
      snapshot: newSnapshot,
    });

    expect(state.snapshot?.turnId).toBe("turn-new");
    expect(state.messages[0].id).toBe("turn-new:bot");
    expect(state.messages[0].text).toBe("Tải lại trang");
  });

  it("preserves companionText alongside A2UI surface when turn.finished arrives", () => {
    const withDelta = reduceChatRun(initialState, {
      type: "EVENT",
      event: {
        id: "2",
        event: "assistant.delta",
        data: {
          version: 1,
          turnId,
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: { text: "Mình đã tổng hợp tiến độ tuần này:" },
        },
      },
    });

    const finished = reduceChatRun(withDelta, {
      type: "EVENT",
      event: {
        id: "3",
        event: "turn.finished",
        data: {
          version: 1,
          turnId,
          seq: 3,
          occurredAt: new Date().toISOString(),
          payload: {
            status: "completed" as const,
            result: {
              turnId,
              conversationId,
              status: "completed" as const,
              mode: "auto" as const,
              response: "Fallback summary",
              companionText: "Mình đã tổng hợp tiến độ tuần này:",
              surface: {
                text: "Fallback summary",
                a2ui: {
                  protocolVersion: "v0.9",
                  catalogId: "urn:orbit:a2ui:ui-composition:v1",
                  surfaceId: "s1",
                  messages: [],
                },
              },
            },
          },
        },
      },
    });

    expect(finished.messages[0]?.surface).toBeDefined();
    expect(finished.messages[0]?.companionText).toBe(
      "Mình đã tổng hợp tiến độ tuần này:",
    );
  });

  it("preserves proposal alongside legacy a2ui envelope when turn.finished arrives", () => {
    const proposal = {
      id: "11111111-1111-4111-8111-111111111111",
      conversationId,
      turnId,
      revision: 1,
      status: "draft" as const,
      protocolVersion: "v0.9" as const,
      catalogId: "urn:orbit:a2ui:task-proposals:v1" as const,
      items: [
        {
          id: "22222222-2222-4222-8222-222222222222",
          title: "Khảo sát yêu cầu",
          priority: "High" as const,
        },
      ],
      selectedItemIds: ["22222222-2222-4222-8222-222222222222"],
      createdTasks: [],
    };
    const a2ui = {
      protocolVersion: "v0.9" as const,
      catalogId: "urn:orbit:a2ui:task-proposals:v1",
      surfaceId: "33333333-3333-4333-8333-333333333333",
      messages: [
        {
          version: "v0.9",
          createSurface: {
            surfaceId: "33333333-3333-4333-8333-333333333333",
            catalogId: "urn:orbit:a2ui:task-proposals:v1",
          },
        },
      ],
    };

    const finished = reduceChatRun(initialState, {
      type: "EVENT",
      event: {
        id: "2",
        event: "turn.finished",
        data: {
          version: 1,
          turnId,
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: {
            status: "completed" as const,
            result: {
              turnId,
              conversationId,
              status: "completed" as const,
              mode: "ask" as const,
              response: "Đề xuất công việc",
              proposal,
              a2ui,
            },
          },
        },
      },
    });

    expect(finished.messages[0]?.proposal).toEqual(proposal);
    expect(finished.messages[0]?.a2ui).toEqual(a2ui);
  });

  it("accumulates reasoning.delta blocks and preserves toolName and chronological order", () => {
    const r1 = reduceChatRun(initialState, {
      type: "EVENT",
      event: {
        id: "2",
        event: "reasoning.delta",
        data: {
          version: 1,
          turnId,
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: { blockId: "r0", text: "Checking " },
        },
      },
    });
    const r2 = reduceChatRun(r1, {
      type: "EVENT",
      event: {
        id: "3",
        event: "reasoning.delta",
        data: {
          version: 1,
          turnId,
          seq: 3,
          occurredAt: new Date().toISOString(),
          payload: { blockId: "r0", text: "your tasks." },
        },
      },
    });
    const t1 = reduceChatRun(r2, {
      type: "EVENT",
      event: {
        id: "4",
        event: "tool.started",
        data: {
          version: 1,
          turnId,
          seq: 4,
          occurredAt: new Date().toISOString(),
          payload: {
            toolCallId: "tc-1",
            toolName: "orbit_list_tasks",
            label: "Đang tìm kiếm công việc",
          },
        },
      },
    });
    const t2 = reduceChatRun(t1, {
      type: "EVENT",
      event: {
        id: "5",
        event: "tool.finished",
        data: {
          version: 1,
          turnId,
          seq: 5,
          occurredAt: new Date().toISOString(),
          payload: {
            toolCallId: "tc-1",
            toolName: "orbit_list_tasks",
            status: "succeeded",
            summary: "Đã tìm kiếm công việc",
          },
        },
      },
    });

    expect(t2.snapshot?.reasoningBlocks).toEqual([
      { blockId: "r0", text: "Checking your tasks.", order: 2 },
    ]);
    expect(t2.messages[0]?.reasoningBlocks).toEqual([
      { blockId: "r0", text: "Checking your tasks.", order: 2 },
    ]);
    expect(t2.snapshot?.toolProgress).toEqual([
      {
        toolCallId: "tc-1",
        toolName: "orbit_list_tasks",
        label: "Đang tìm kiếm công việc",
        status: "succeeded",
        summary: "Đã tìm kiếm công việc",
        order: 4,
      },
    ]);
  });

  it("replaces terminal presentation by turnId on resultRef hydration without duplicating bot messages", () => {
    const finished = reduceChatRun(initialState, {
      type: "EVENT",
      event: {
        id: "2",
        event: "turn.finished",
        data: {
          version: 1,
          turnId,
          seq: 2,
          occurredAt: new Date().toISOString(),
          payload: {
            status: "completed",
            result: {
              turnId,
              conversationId,
              status: "completed",
              data: "Safe summary",
            },
            resultRef: {
              turnId,
              replyVersion: 1,
            },
          },
        },
      },
    });

    expect(finished.messages).toHaveLength(1);
    expect(finished.messages[0].text).toBe("Safe summary");
    expect(finished.messages[0].resultRef).toEqual({ turnId, replyVersion: 1 });
    expect(finished.messages[0].reply).toBeUndefined();

    const failed = reduceChatRun(finished, {
      type: "HYDRATE_REPLY_FAILED",
      turnId,
    });
    expect(failed.messages).toHaveLength(1);
    expect(failed.messages[0].text).toBe("Safe summary");
    expect(failed.messages[0].replyLoadFailed).toBe(true);
    expect(failed.messages[0].reply).toBeUndefined();

    const hydrated = reduceChatRun(failed, {
      type: "HYDRATE_REPLY_SUCCESS",
      turnId,
      reply: replyFixture.reply,
    });
    expect(hydrated.messages).toHaveLength(1);
    expect(hydrated.messages[0].id).toBe(`${turnId}:bot`);
    expect(hydrated.messages[0].replyLoadFailed).toBeUndefined();
    expect(hydrated.messages[0].reply).toEqual(replyFixture.reply);
  });

  it("renders inline progressive reply blocks before completion and deduplicates delta text by sourceMessageId", () => {
    const turnId = "turn-prog-1";
    let state = createInitialChatRunState({
      turnId,
      conversationId: "conv-prog-1",
      requestId: "req-prog-1",
      status: "processing",
      partialResponse: "",
      lastEventSeq: 1,
      toolProgress: [],
      deadlineAt: "2026-11-28T05:00:00.000Z",
    });

    state = reduceChatRun(state, {
      type: "EVENT",
      event: {
        id: "2",
        event: "assistant.delta",
        data: {
          version: 1,
          turnId,
          seq: 2,
          occurredAt: "2026-11-28T04:00:00.000Z",
          payload: { messageId: `${turnId}:bot`, text: "Intro draft." },
        },
      },
    });
    expect(state.messages[0].text).toBe("Intro draft.");

    state = reduceChatRun(state, {
      type: "EVENT",
      event: {
        id: "3",
        event: "reply.block.committed",
        data: {
          version: 1,
          turnId,
          seq: 3,
          occurredAt: "2026-11-28T04:00:01.000Z",
          payload: {
            blockId: "b-text-1",
            kind: "text",
            revision: 1,
            sha256: "a".repeat(64),
            inline: true,
            block: {
              id: "b-text-1",
              kind: "text",
              text: "Intro draft.",
              sourceMessageId: `${turnId}:bot`,
            },
          },
        },
      },
    });

    expect(state.messages[0].reply?.blocks).toHaveLength(1);
    expect(state.messages[0].text).toBe("");

    // Subsequent delta after block commit appears without duplicating Intro draft
    state = reduceChatRun(state, {
      type: "EVENT",
      event: {
        id: "4",
        event: "assistant.delta",
        data: {
          version: 1,
          turnId,
          seq: 4,
          occurredAt: "2026-11-28T04:00:02.000Z",
          payload: { messageId: `${turnId}:bot`, text: "Outro chunk." },
        },
      },
    });
    expect(state.messages[0].text).toBe("Outro chunk.");
  });
});

describe("committed provider text preview", () => {
  const snapshot: TurnSnapshot = {
    turnId: "preview",
    conversationId: "conv",
    requestId: "req",
    status: "processing",
    partialResponse: "",
    lastEventSeq: 0,
    toolProgress: [],
    deadlineAt: "2026-11-28T00:00:00.000Z",
  };
  const delta = (seq: number, messageId: string, text: string) => ({
    type: "EVENT" as const,
    event: {
      id: String(seq),
      event: "assistant.delta",
      data: {
        version: 1 as const,
        turnId: "preview",
        seq,
        occurredAt: snapshot.deadlineAt,
        payload: { messageId, text },
      },
    },
  });
  it("removes each committed provider round from the live preview", () => {
    let state = createInitialChatRunState(snapshot);
    state = reduceChatRun(state, delta(1, "preview:m0", "First round."));
    state = reduceChatRun(state, {
      type: "COMMIT_REPLY_BLOCK",
      turnId: "preview",
      block: {
        id: "first",
        kind: "text",
        text: "First round.",
        sourceMessageId: "preview:m0",
      },
      revision: 1,
    });
    expect(state.messages[0].text).toBe("");
    state = reduceChatRun(state, delta(2, "preview:m1", " Second round."));
    expect(state.messages[0].text).toBe(" Second round.");
    state = reduceChatRun(state, {
      type: "COMMIT_REPLY_BLOCK",
      turnId: "preview",
      block: {
        id: "second",
        kind: "text",
        text: "Second round.",
        sourceMessageId: "preview:m1",
      },
      revision: 1,
    });
    state = reduceChatRun(state, delta(3, "preview:m2", " Closing."));
    expect(state.messages[0].text).toBe(" Closing.");
  });
  it("does not resurrect committed preview text when tool progress changes", () => {
    let state = createInitialChatRunState(snapshot);
    state = reduceChatRun(state, delta(1, "preview:m0", "First round."));
    state = reduceChatRun(state, {
      type: "COMMIT_REPLY_BLOCK",
      turnId: "preview",
      block: {
        id: "first",
        kind: "text",
        text: "First round.",
        sourceMessageId: "preview:m0",
      },
      revision: 1,
    });
    state = reduceChatRun(state, {
      type: "EVENT",
      event: {
        id: "2",
        event: "tool.started",
        data: {
          version: 1,
          turnId: "preview",
          seq: 2,
          occurredAt: snapshot.deadlineAt,
          payload: { toolCallId: "tool", label: "Reading" },
        },
      },
    });
    expect(state.messages[0].text).toBe("");
  });
});

it("restores the committed text prefix from a mid-turn snapshot without hiding pending text", () => {
  const snapshot: TurnSnapshot = {
    turnId: "resume-preview",
    conversationId: "conv",
    requestId: "req",
    status: "processing",
    partialResponse: "  First round.\n Pending text",
    lastEventSeq: 4,
    toolProgress: [],
    deadlineAt: "2026-11-28T00:00:00.000Z",
    reply: {
      version: 1,
      blocks: [
        {
          id: "round-one",
          kind: "text",
          text: "First round.",
          sourceMessageId: "resume-preview:m0",
        },
      ],
    },
  };
  const initial = createInitialChatRunState(snapshot);
  expect(initial.messages[0].text).toBe("\n Pending text");
  const restored = reduceChatRun(createInitialChatRunState(null), {
    type: "SET_SNAPSHOT",
    snapshot,
  });
  expect(restored.messages[0].text).toBe("\n Pending text");
});

it("does not consume snapshot preview text that does not match the committed provider prefix", () => {
  const snapshot: TurnSnapshot = {
    turnId: "resume-preview",
    conversationId: "conv",
    requestId: "req",
    status: "processing",
    partialResponse: "New text",
    lastEventSeq: 4,
    toolProgress: [],
    deadlineAt: "2026-11-28T00:00:00.000Z",
    reply: {
      version: 1,
      blocks: [
        {
          id: "round-one",
          kind: "text",
          text: "Old text",
          sourceMessageId: "resume-preview:m0",
        },
      ],
    },
  };
  expect(createInitialChatRunState(snapshot).messages[0].text).toBe("New text");
});

describe("chatStreamReducer A2 suggestedReplies projection and hydration", () => {
  const validSuggestions = {
    version: 1 as const,
    replies: [{ text: "Compare Redis and MongoDB" }],
  };

  it("projects validated suggestedReplies only on completed answers and omits on processing/non-completed/malformed", () => {
    const completedSnapshot: TurnSnapshot = {
      turnId: "turn-sr-done",
      conversationId: "conv-sr",
      requestId: "req-sr",
      status: "completed",
      partialResponse: "Redis is an in-memory store.",
      lastEventSeq: 3,
      toolProgress: [],
      deadlineAt: "2026-12-03T12:00:00.000Z",
      result: {
        success: true,
        message: "ok",
        data: "Redis is an in-memory store.",
        suggestedReplies: validSuggestions,
      },
    };

    expect(projectMessage(completedSnapshot, false).at(-1)).toMatchObject({
      suggestedReplies: validSuggestions,
    });

    for (const status of [
      "processing",
      "stopping",
      "failed",
      "cancelled",
      "timed_out",
      "interrupted",
    ] as const) {
      expect(
        projectMessage({ ...completedSnapshot, status }, false).at(-1)
          ?.suggestedReplies,
      ).toBeUndefined();
    }

    // Malformed metadata does not crash the message and is omitted
    const malformed = {
      ...completedSnapshot,
      result: {
        ...completedSnapshot.result!,
        suggestedReplies: {
          version: 1 as const,
          replies: [{ text: "Bad\nline" }],
        },
      },
    };
    const projectedMalformed = projectMessage(malformed, false).at(-1);
    expect(projectedMalformed?.text).toBe("Redis is an in-memory store.");
    expect(projectedMalformed?.suggestedReplies).toBeUndefined();
  });

  it("withholds suggestedReplies while resultRef hydration is pending and shows them once reply or fallback settles", () => {
    const baseState = createInitialChatRunState({
      turnId: "turn-sr-ref",
      conversationId: "conv-sr",
      requestId: "req-sr-ref",
      status: "processing",
      partialResponse: "",
      lastEventSeq: 1,
      toolProgress: [],
      deadlineAt: "2026-12-03T12:00:00.000Z",
    });

    const finishedWithRef = reduceChatRun(baseState, {
      type: "EVENT",
      event: {
        id: "2",
        event: "turn.finished",
        data: {
          version: 1,
          turnId: "turn-sr-ref",
          seq: 2,
          occurredAt: "2026-12-03T12:00:00.000Z",
          payload: {
            status: "completed",
            result: {
              turnId: "turn-sr-ref",
              conversationId: "conv-sr",
              status: "completed",
              data: "Safe summary",
              suggestedReplies: validSuggestions,
            },
            resultRef: {
              turnId: "turn-sr-ref",
              replyVersion: 1,
            },
          },
        },
      },
    });

    // While reply is not hydrated yet, suggestions are withheld
    expect(finishedWithRef.messages[0].suggestedReplies).toBeUndefined();

    // After hydration succeeds (even if hydrated result omits suggestedReplies, terminal metadata is preserved)
    const hydrated = reduceChatRun(finishedWithRef, {
      type: "HYDRATE_REPLY_SUCCESS",
      turnId: "turn-sr-ref",
      reply: replyFixture.reply,
    });
    expect(hydrated.messages[0].reply).toEqual(replyFixture.reply);
    expect(hydrated.messages[0].suggestedReplies).toEqual(validSuggestions);

    // Or if hydration fails and final fallback is rendered, suggestions may appear
    const fallbackFailed = reduceChatRun(finishedWithRef, {
      type: "HYDRATE_REPLY_FAILED",
      turnId: "turn-sr-ref",
    });
    expect(fallbackFailed.messages[0].replyLoadFailed).toBe(true);
    expect(fallbackFailed.messages[0].suggestedReplies).toEqual(
      validSuggestions,
    );
  });
});

it("discards staged transfer bytes at terminal status while preserving validated blocks", () => {
  const state = createInitialChatRunState({
    turnId: "terminal",
    conversationId: "conv",
    requestId: "req",
    status: "processing",
    lastEventSeq: 0,
    toolProgress: [],
    deadlineAt: "2026-12-02T00:00:00Z",
  });
  state.transfer!.transfers = {
    tx: {
      transferId: "tx",
      blockId: "b",
      revision: 1,
      totalParts: 2,
      parts: { 0: "YQ==" },
    },
  };
  const next = reduceChatRun(state, {
    type: "EVENT",
    event: {
      id: "1",
      event: "turn.finished",
      data: {
        version: 1,
        turnId: "terminal",
        seq: 1,
        occurredAt: "2026-12-02T00:00:00Z",
        payload: { status: "cancelled" },
      },
    },
  });
  expect(next.transfer?.transfers).toEqual({});
});
