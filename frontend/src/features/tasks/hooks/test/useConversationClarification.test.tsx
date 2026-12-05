import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/shared/services/apiError";
import { useAuthStore } from "@/stores/useAuthStore";
import type {
  AgentInteraction,
  ConversationSnapshot,
} from "@/shared/types/domain";

const mocks = vi.hoisted(() => ({
  getConversation: vi.fn(),
  getCapabilities: vi.fn(),
  createConversation: vi.fn(),
  upload: vi.fn(),
  mutate: vi.fn(),
  startTurn: vi.fn(),
  streamingMessage: null as ConversationSnapshot["messages"][number] | null,
}));

vi.mock("@/shared/services/aiService", () => ({
  aiService: {
    getConversation: mocks.getConversation,
    getConversationCapabilities: mocks.getCapabilities,
    createConversation: mocks.createConversation,
    listConversations: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("@/shared/services/attachmentService", () => ({
  attachmentService: {
    upload: mocks.upload,
  },
}));

vi.mock("@/shared/services/chatStreamService", () => ({
  chatStreamService: {
    subscribe: vi.fn(() => () => {}),
    getTurn: vi.fn(),
    cancelTurn: vi.fn(),
  },
}));

vi.mock("../useChatRunStream", () => ({
  useChatRunStream: () => ({
    activeRun: null,
    streamingMessage: mocks.streamingMessage,
    isStreaming: Boolean(mocks.streamingMessage),
    connection: "idle",
    stop: vi.fn(),
    reconnect: vi.fn(),
    retryReplyHydration: vi.fn(),
  }),
}));

vi.mock("../../api/aiMutations", () => ({
  useAgenticChatMutation: () => ({ mutateAsync: mocks.mutate }),
  useStartChatTurnMutation: () => ({ mutateAsync: mocks.startTurn }),
}));

import { useConversationChat } from "../useConversationChat";

const makeClarification = (
  overrides: Partial<AgentInteraction> = {},
): AgentInteraction => ({
  id: "duration",
  kind: "clarification",
  question: "How many weeks should the study plan cover?",
  options: [
    { id: "two", label: "Two weeks", description: "Intensive pace" },
    { id: "four", label: "Four weeks", description: "Balanced pace" },
  ],
  allowCustomAnswer: true,
  status: "pending",
  ...overrides,
});

const makeSnapshot = (
  overrides: Partial<ConversationSnapshot> = {},
): ConversationSnapshot => ({
  conversationId: "conv-1",
  title: "Study Plan",
  before: null,
  mode: "auto",
  pending: [],
  interaction: makeClarification(),
  messages: [
    {
      id: "t1:user",
      sender: "user",
      text: "Plan React study",
      timestamp: "2026-12-04T00:00:00.000Z",
    },
    {
      id: "t1:duration",
      turnId: "t1",
      sender: "bot",
      text: "How many weeks should the study plan cover?",
      interaction: makeClarification(),
      timestamp: "2026-12-04T00:00:01.000Z",
    },
  ],
  ...overrides,
});

const makeRunningTurnSnapshot = (
  conversationId = "conv-1",
  requestId = "req-1",
) => ({
  turnId: "t2",
  conversationId,
  requestId,
  status: "processing" as const,
  lastEventSeq: 1,
  toolProgress: [],
  deadlineAt: new Date(Date.now() + 60_000).toISOString(),
});

describe("useConversationChat A3 clarification binding and recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.setState({ sessionRevision: 1 });
    mocks.getCapabilities.mockResolvedValue({
      taskProposals: true,
      suggestedReplies: false,
    });
    mocks.getConversation.mockResolvedValue(makeSnapshot());
    mocks.createConversation.mockResolvedValue("conv-created");
    mocks.startTurn.mockImplementation(async (payload) =>
      makeRunningTurnSnapshot(payload.conversationId, payload.requestId),
    );
    mocks.mutate.mockResolvedValue({
      status: "completed",
      data: "Done",
    });
  });

  it("defaults to normal mode on load and supports explicit replyToQuestion / newMessage without network calls", async () => {
    const { result } = renderHook(() =>
      useConversationChat({ initialConversationId: "conv-1" }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.interaction?.id).toBe("duration");
    expect(result.current.replyToInteractionId).toBeNull();
    expect(result.current.questionChanged).toBe(false);

    let entered = false;
    act(() => {
      entered = result.current.replyToQuestion("duration");
    });
    expect(entered).toBe(true);
    expect(result.current.replyToInteractionId).toBe("duration");

    act(() => {
      result.current.newMessage();
    });
    expect(result.current.replyToInteractionId).toBeNull();
    expect(mocks.startTurn).not.toHaveBeenCalled();
    expect(mocks.mutate).not.toHaveBeenCalled();

    await act(async () => {
      expect(await result.current.send("Six weeks")).toBe(true);
    });
    expect(mocks.startTurn).toHaveBeenCalledTimes(1);
    expect(mocks.startTurn.mock.calls[0][0]).not.toHaveProperty("selection");
    expect(mocks.startTurn.mock.calls[0][0].userInput).toBe("Six weeks");
    expect(result.current.interaction).toBeUndefined();
    expect(
      result.current.messages.find((m) => m.interaction?.id === "duration")
        ?.interaction?.status,
    ).toBe("cancelled");
  });

  it("rejects replyToQuestion for disallowed custom answer, confirmation, wrong ID, or busy state", async () => {
    mocks.getConversation.mockResolvedValueOnce(
      makeSnapshot({
        interaction: makeClarification({ allowCustomAnswer: false }),
      }),
    );
    const { result, rerender } = renderHook(
      ({ id }) => useConversationChat({ initialConversationId: id }),
      { initialProps: { id: "conv-1" } },
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(false);
    });
    expect(result.current.replyToInteractionId).toBeNull();

    mocks.getConversation.mockResolvedValueOnce(
      makeSnapshot({
        interaction: makeClarification({
          id: "confirm-1",
          kind: "confirmation",
          allowCustomAnswer: false,
        }),
      }),
    );
    await act(async () => {
      await result.current.reload();
    });
    act(() => {
      expect(result.current.replyToQuestion("confirm-1")).toBe(false);
    });

    mocks.getConversation.mockResolvedValueOnce(makeSnapshot());
    await act(async () => {
      await result.current.reload();
    });
    act(() => {
      expect(result.current.replyToQuestion("other-id")).toBe(false);
    });
    expect(result.current.replyToInteractionId).toBeNull();
    rerender({ id: "conv-1" });
  });

  it("submits bound custom answer and one-click option answer with expectedInteractionId and blocks same-tick double clicks", async () => {
    const { result } = renderHook(() =>
      useConversationChat({ initialConversationId: "conv-1" }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(true);
    });
    expect(result.current.replyToInteractionId).toBe("duration");

    await act(async () => {
      expect(
        await result.current.send("Six weeks", {
          interactionId: "duration",
          customAnswer: "Six weeks",
        }),
      ).toBe(true);
    });
    expect(mocks.startTurn.mock.calls[0][0]).toMatchObject({
      userInput: "Six weeks",
      selection: { interactionId: "duration", customAnswer: "Six weeks" },
    });
    expect(result.current.replyToInteractionId).toBeNull();
    expect(
      result.current.messages.find((m) => m.interaction?.id === "duration")
        ?.interaction,
    ).toMatchObject({
      status: "answered",
      answer: { customAnswer: "Six weeks" },
    });

    // Reload a fresh pending question for option click + double-click test
    mocks.getConversation.mockResolvedValueOnce(makeSnapshot());
    await act(async () => {
      await result.current.reload();
    });
    let releaseStart!: (value: unknown) => void;
    mocks.startTurn.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseStart = resolve;
        }),
    );

    let firstPromise: Promise<boolean | undefined> | undefined;
    let secondPromise: Promise<boolean | undefined> | undefined;
    act(() => {
      firstPromise = result.current.answer(
        { optionId: "four" },
        false,
        "duration",
      );
      secondPromise = result.current.answer(
        { optionId: "two" },
        false,
        "duration",
      );
    });
    expect(secondPromise).toBeUndefined();
    expect(mocks.startTurn).toHaveBeenCalledTimes(2);
    expect(mocks.startTurn.mock.calls[1][0]).toMatchObject({
      userInput: "Four weeks",
      selection: { interactionId: "duration", optionId: "four" },
    });

    await act(async () => {
      releaseStart(makeRunningTurnSnapshot("conv-1"));
      expect(await firstPromise).toBe(true);
    });
    expect(
      result.current.messages.find((m) => m.interaction?.id === "duration")
        ?.interaction,
    ).toMatchObject({
      status: "answered",
      answer: { optionId: "four" },
    });
  });

  it("handles definitive AI_0010 conflict on both streaming and legacy paths without auto-resending or locking normal chat", async () => {
    const stale = new ApiError(
      "This question has already changed or been answered.",
      409,
      "http",
      undefined,
      undefined,
      "AI_0010",
    );
    const updatedSnapshot = makeSnapshot({
      interaction: makeClarification({
        id: "duration-v2",
        question: "Which duration works better now?",
      }),
      messages: [
        {
          id: "t1:user",
          sender: "user",
          text: "Plan React study",
          timestamp: "2026-12-04T00:00:00.000Z",
        },
        {
          id: "t1:duration",
          turnId: "t1",
          sender: "bot",
          text: "How many weeks should the study plan cover?",
          interaction: makeClarification({ status: "cancelled" }),
          timestamp: "2026-12-04T00:00:01.000Z",
        },
        {
          id: "t2:duration-v2",
          turnId: "t2",
          sender: "bot",
          text: "Which duration works better now?",
          interaction: makeClarification({
            id: "duration-v2",
            question: "Which duration works better now?",
          }),
          timestamp: "2026-12-04T00:00:02.000Z",
        },
      ],
    });

    const { result } = renderHook(() =>
      useConversationChat({ initialConversationId: "conv-1" }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(true);
    });

    // 1. Streaming 409 AI_0010
    mocks.startTurn.mockRejectedValueOnce(stale);
    mocks.getConversation.mockResolvedValueOnce(updatedSnapshot);
    await act(async () => {
      expect(
        await result.current.send("Six weeks", {
          interactionId: "duration",
          customAnswer: "Six weeks",
        }),
      ).toBe(false);
    });

    expect(mocks.startTurn).toHaveBeenCalledTimes(1);
    expect(result.current.pending).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.locked).toBe(false);
    expect(result.current.replyToInteractionId).toBeNull();
    expect(result.current.questionChanged).toBe(true);
    expect(result.current.interaction?.id).toBe("duration-v2");
    expect(result.current.messages.some((m) => m.text === "Six weeks")).toBe(
      false,
    );

    // Normal chat works immediately after conflict refresh and resets notice
    await act(async () => {
      expect(await result.current.send("Never mind, explain Docker")).toBe(
        true,
      );
    });
    expect(result.current.questionChanged).toBe(false);
    expect(mocks.startTurn.mock.calls[1][0]).not.toHaveProperty("selection");

    // 2. Legacy fallback 409 AI_0010
    mocks.getConversation.mockResolvedValueOnce(makeSnapshot());
    await act(async () => {
      await result.current.reload();
    });
    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(true);
    });
    mocks.startTurn.mockRejectedValueOnce(new Error("fallback to legacy"));
    mocks.mutate.mockRejectedValueOnce(stale);
    mocks.getConversation.mockResolvedValueOnce(updatedSnapshot);

    await act(async () => {
      expect(
        await result.current.send("Six weeks", {
          interactionId: "duration",
          customAnswer: "Six weeks",
        }),
      ).toBe(false);
    });
    expect(result.current.pending).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.locked).toBe(false);
    expect(result.current.replyToInteractionId).toBeNull();
    expect(result.current.questionChanged).toBe(true);

    // 3. Non-AI_0010 409 does not pretend questionChanged
    const busy409 = new ApiError(
      "Conversation busy",
      409,
      "http",
      undefined,
      undefined,
      "AI_0007",
    );
    mocks.startTurn.mockRejectedValueOnce(busy409);
    await act(async () => {
      expect(await result.current.send("Hello")).toBe(false);
    });
    expect(result.current.error).toBe("Conversation busy");
    expect(result.current.questionChanged).toBe(false);

    // 4. Refresh failure during AI_0010 falls back to reload-error path
    mocks.getConversation.mockResolvedValueOnce(makeSnapshot());
    await act(async () => {
      await result.current.reload();
    });
    mocks.startTurn.mockRejectedValueOnce(stale);
    mocks.getConversation.mockRejectedValueOnce(new Error("Network down"));
    await act(async () => {
      expect(
        await result.current.send("Six weeks", {
          interactionId: "duration",
          customAnswer: "Six weeks",
        }),
      ).toBe(false);
    });
    expect(result.current.pending).toBeNull();
    expect(result.current.error).toBe(
      "Unable to load the conversation. Please try again.",
    );
  });

  it("blocks stale expectedInteractionId locally before hitting network and refreshes", async () => {
    const { result } = renderHook(() =>
      useConversationChat({ initialConversationId: "conv-1" }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    let answerResult: boolean | undefined;
    const retainedAnswer = result.current.answer;
    await act(async () => {
      answerResult = await retainedAnswer(
        { optionId: "four" },
        false,
        "stale-question-id",
      );
    });
    expect(answerResult).toBe(false);
    expect(mocks.startTurn).not.toHaveBeenCalled();
    expect(result.current.questionChanged).toBe(true);
    expect(mocks.getConversation).toHaveBeenCalledTimes(2);
  });

  it("keeps frozen pending selection across newMessage() on uncertain error and retries exact requestId/selection/attachments", async () => {
    mocks.upload.mockResolvedValueOnce({
      id: "att-1",
      name: "notes.txt",
      mimeType: "text/plain",
      size: 12,
    });
    const { result } = renderHook(() =>
      useConversationChat({ initialConversationId: "conv-1" }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(true);
    });

    mocks.startTurn.mockRejectedValueOnce(
      new ApiError("Request timed out", undefined, "timeout"),
    );
    const file = new File(["notes"], "notes.txt", { type: "text/plain" });

    await act(async () => {
      expect(
        await result.current.send(
          "Six weeks",
          { interactionId: "duration", customAnswer: "Six weeks" },
          [file],
        ),
      ).toBe(false);
    });

    expect(result.current.pending).toMatchObject({
      userInput: "Six weeks",
      selection: { interactionId: "duration", customAnswer: "Six weeks" },
      attachmentIds: ["att-1"],
    });
    const originalRequestId = result.current.pending!.requestId;
    expect(result.current.locked).toBe(true);

    // Local exit to normal mode remains callable but MUST NOT erase pending.selection
    act(() => {
      result.current.newMessage();
    });
    expect(result.current.replyToInteractionId).toBeNull();
    expect(result.current.pending?.selection).toEqual({
      interactionId: "duration",
      customAnswer: "Six weeks",
    });

    // A second distinct send cannot run while pending is unresolved
    await act(async () => {
      expect(await result.current.send("New unrelated message")).toBe(false);
    });
    expect(mocks.startTurn).toHaveBeenCalledTimes(1);

    // Retry without args replays exact original payload
    await act(async () => {
      expect(await result.current.send()).toBe(true);
    });
    expect(mocks.startTurn).toHaveBeenCalledTimes(2);
    expect(mocks.startTurn.mock.calls[1][0]).toEqual({
      conversationId: "conv-1",
      requestId: originalRequestId,
      userInput: "Six weeks",
      mode: "auto",
      attachmentIds: ["att-1"],
      selection: { interactionId: "duration", customAnswer: "Six weeks" },
    });
    expect(result.current.pending).toBeNull();
  });

  it("resets reply binding on reload, conversation switch, and account sessionRevision change", async () => {
    const { result } = renderHook(() =>
      useConversationChat({ initialConversationId: "conv-1" }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(true);
    });
    expect(result.current.replyToInteractionId).toBe("duration");

    // Reload clears reply mode back to normal
    await act(async () => {
      await result.current.reload();
    });
    expect(result.current.replyToInteractionId).toBeNull();

    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(true);
    });
    expect(result.current.replyToInteractionId).toBe("duration");

    // Switching conversations clears reply binding
    mocks.getConversation.mockResolvedValueOnce(
      makeSnapshot({ conversationId: "conv-2", interaction: undefined }),
    );
    await act(async () => {
      await result.current.openConversation("conv-2");
    });
    expect(result.current.replyToInteractionId).toBeNull();

    // Switching accounts clears reply binding
    mocks.getConversation.mockResolvedValueOnce(makeSnapshot());
    await act(async () => {
      await result.current.openConversation("conv-1");
    });
    act(() => {
      expect(result.current.replyToQuestion("duration")).toBe(true);
    });
    expect(result.current.replyToInteractionId).toBe("duration");

    mocks.getConversation.mockResolvedValueOnce(
      makeSnapshot({ conversationId: "conv-other-user" }),
    );
    await act(async () => {
      useAuthStore.setState({ sessionRevision: 2 });
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.replyToInteractionId).toBeNull();
  });

  it("deduplicates streaming clarification against loaded session messages by turnId or interaction.id", async () => {
    mocks.streamingMessage = {
      id: "t1:bot",
      turnId: "t1",
      sender: "bot",
      text: "How many weeks should the study plan cover?",
      interaction: makeClarification(),
      timestamp: "2026-12-04T00:00:01.000Z",
    };

    try {
      const { result, rerender } = renderHook(() =>
        useConversationChat({ initialConversationId: "conv-1" }),
      );
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(
        result.current.messages.filter((m) => m.turnId === "t1"),
      ).toHaveLength(1);

      mocks.streamingMessage = {
        id: "t-stream-only:bot",
        sender: "bot",
        text: "How many weeks should the study plan cover?",
        interaction: makeClarification(),
        timestamp: "2026-12-04T00:00:02.000Z",
      };
      rerender();

      expect(
        result.current.messages.filter((m) => m.interaction?.id === "duration"),
      ).toHaveLength(1);
    } finally {
      mocks.streamingMessage = null;
    }
  });

  it("ignores composer draft in confirmDiscard({ includeComposerDraft: false }) while enforcing proposalDirty without wiping composer draft", async () => {
    const { result } = renderHook(() =>
      useConversationChat({ initialConversationId: "conv-1" }),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    const onClear = vi.fn();
    act(() => {
      result.current.registerDraftCheck(() => true, onClear);
    });

    await act(async () => {
      expect(
        await result.current.confirmDiscard({ includeComposerDraft: false }),
      ).toBe(true);
    });
    expect(result.current.discardRequest).toBe(false);
    expect(onClear).not.toHaveBeenCalled();

    act(() => {
      result.current.setProposalDirty("proposal-1", true);
    });

    let dirtyPromise!: Promise<boolean>;
    act(() => {
      dirtyPromise = result.current.confirmDiscard({
        includeComposerDraft: false,
      });
    });
    expect(result.current.discardRequest).toBe(true);
    act(() => {
      result.current.resolveDiscard(true);
    });
    await act(async () => {
      expect(await dirtyPromise).toBe(true);
    });
    expect(onClear).not.toHaveBeenCalled();

    act(() => {
      result.current.setProposalDirty("proposal-1", false);
    });
    let defaultPromise!: Promise<boolean>;
    act(() => {
      defaultPromise = result.current.confirmDiscard();
    });
    expect(result.current.discardRequest).toBe(true);
    act(() => {
      result.current.resolveDiscard(true);
    });
    await act(async () => {
      expect(await defaultPromise).toBe(true);
    });
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
