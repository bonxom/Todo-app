import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationMessage } from "@/shared/types/domain";
import type { TurnSnapshot } from "@/shared/types/chatStream";

const mocks = vi.hoisted(() => ({
  editTurn: vi.fn(),
  startTurn: vi.fn(),
  mutate: vi.fn(),
  load: vi.fn(),
  setActiveRun: vi.fn(),
  setError: vi.fn(),
  setPending: vi.fn(),
  setSending: vi.fn(),
  busy: { current: false },
  messagesState: [] as ConversationMessage[],
  setMessages: vi.fn(),
}));

vi.mock("@/shared/services/chatStreamService", () => ({
  chatStreamService: {
    editTurn: mocks.editTurn,
    retryTurn: vi.fn(),
    subscribeTurn: vi.fn(),
    getTurn: vi.fn(),
    cancelTurn: vi.fn(),
  },
}));

vi.mock("../../api/aiMutations", () => ({
  useAgenticChatMutation: () => ({ mutateAsync: mocks.mutate }),
  useStartChatTurnMutation: () => ({ mutateAsync: mocks.startTurn }),
}));

vi.mock("../useChatRunStream", () => ({
  useChatRunStream: () => ({
    snapshot: null,
    streamingMessage: null,
    isStreaming: false,
    connection: "idle",
    stop: vi.fn(),
    reconnect: vi.fn(),
    retryReplyHydration: vi.fn(),
  }),
}));

vi.mock("../useConversationSession", () => ({
  useConversationSession: () => ({
    messages: mocks.messagesState,
    setMessages: mocks.setMessages,
    conversationId: "conv-1",
    setConversationId: vi.fn(),
    mode: "auto" as const,
    setMode: vi.fn(),
    before: null,
    loading: false,
    sending: false,
    setSending: mocks.setSending,
    error: null,
    setError: mocks.setError,
    pending: null,
    setPending: mocks.setPending,
    activeRun: null,
    setActiveRun: mocks.setActiveRun,
    busy: mocks.busy,
    isCurrent: () => true,
    receive: vi.fn(),
    load: mocks.load,
    reload: vi.fn(),
    loadEarlier: vi.fn(),
    newConversation: vi.fn(),
    openConversation: vi.fn(),
    resetConversation: vi.fn(),
  }),
}));

import { useConversationChat } from "../useConversationChat";

describe("useConversationChat.editTurn", () => {
  const initialMessages: ConversationMessage[] = [
    {
      id: "turn-1:user",
      turnId: "turn-1",
      sender: "user",
      text: "Original prompt",
      timestamp: "2026-12-28T10:00:00.000Z",
      attachments: [
        {
          id: "att-1",
          name: "spec.pdf",
          mimeType: "application/pdf",
          size: 1024,
        },
      ],
    },
    {
      id: "turn-1:bot",
      turnId: "turn-1",
      sender: "bot",
      text: "Original answer",
      timestamp: "2026-12-28T10:00:05.000Z",
    },
    {
      id: "turn-2:user",
      turnId: "turn-2",
      sender: "user",
      text: "Follow up",
      timestamp: "2026-12-28T10:01:00.000Z",
    },
    {
      id: "turn-2:bot",
      turnId: "turn-2",
      sender: "bot",
      text: "Follow up answer",
      timestamp: "2026-12-28T10:01:05.000Z",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.busy.current = false;
    mocks.messagesState = [...initialMessages];
    mocks.setMessages.mockImplementation((updater) => {
      mocks.messagesState =
        typeof updater === "function" ? updater(mocks.messagesState) : updater;
    });
  });

  it("optimistically truncates downstream messages, preserves attachments, calls chatStreamService.editTurn, updates turnId, and sets activeRun", async () => {
    const newSnapshot: TurnSnapshot = {
      turnId: "turn-1-edited",
      conversationId: "conv-1",
      requestId: "req-edited",
      status: "processing",
      partialResponse: "",
      lastEventSeq: 1,
      toolProgress: [],
      deadlineAt: new Date().toISOString(),
    };
    mocks.editTurn.mockResolvedValue(newSnapshot);

    const { result } = renderHook(() => useConversationChat());

    let outcome: { ok: boolean; error?: string } | undefined;
    await act(async () => {
      outcome = await result.current.editTurn("turn-1", "Edited prompt");
    });

    expect(outcome).toEqual({ ok: true });
    expect(mocks.editTurn).toHaveBeenCalledWith(
      "conv-1",
      "turn-1",
      expect.objectContaining({
        userInput: "Edited prompt",
        mode: "auto",
        requestId: expect.any(String),
      }),
    );
    expect(mocks.messagesState).toHaveLength(1);
    expect(mocks.messagesState[0]).toMatchObject({
      id: "turn-1-edited:user",
      turnId: "turn-1-edited",
      sender: "user",
      text: "Edited prompt",
      attachments: [
        {
          id: "att-1",
          name: "spec.pdf",
          mimeType: "application/pdf",
          size: 1024,
        },
      ],
    });
    expect(mocks.setActiveRun).toHaveBeenCalledWith(newSnapshot);
  });

  it("rolls back messages and returns error message when chatStreamService.editTurn fails", async () => {
    mocks.editTurn.mockRejectedValue(new Error("Server unavailable"));

    const { result } = renderHook(() => useConversationChat());

    let outcome: { ok: boolean; error?: string } | undefined;
    await act(async () => {
      outcome = await result.current.editTurn("turn-1", "Edited prompt");
    });

    expect(outcome).toEqual({ ok: false, error: "Server unavailable" });
    expect(mocks.messagesState).toEqual(initialMessages);
    expect(mocks.setActiveRun).not.toHaveBeenCalled();
  });
});
