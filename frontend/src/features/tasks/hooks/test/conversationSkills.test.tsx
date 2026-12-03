import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { aiService } from "@/shared/services/aiService";
import { useConversationSession } from "../useConversationSession";

describe("conversation skill read metadata", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps live skill reads on both answers and pending questions", () => {
    const { result } = renderHook(() =>
      useConversationSession({ skipInitialLoad: true }),
    );
    const skillsRead = [{ id: "skill-one", name: "Writing", version: 2 }];
    act(() =>
      result.current.receive(
        { success: true, message: "ok", data: "Answer", skillsRead },
        "first",
      ),
    );
    expect(result.current.messages.at(-1)?.skillsRead).toEqual(skillsRead);
    act(() =>
      result.current.receive(
        {
          success: true,
          message: "ok",
          data: "Choose",
          skillsRead,
          interaction: {
            id: "question",
            kind: "clarification",
            question: "Choose",
            options: [],
            allowCustomAnswer: true,
            status: "pending",
          },
        },
        "second",
      ),
    );
    expect(result.current.messages.at(-1)?.interaction?.id).toBe("question");
    expect(result.current.messages.at(-1)?.skillsRead).toEqual(skillsRead);
  });

  it("defaults suggestedReplies capability to false, loads server capabilities, and retains valid suggestions in receive", async () => {
    vi.spyOn(aiService, "getConversation").mockResolvedValue(null);
    vi.spyOn(aiService, "getConversationCapabilities").mockResolvedValue({
      taskProposals: true,
      suggestedReplies: true,
    });

    const { result } = renderHook(() =>
      useConversationSession({ skipInitialLoad: true }),
    );
    expect(result.current.capabilities.suggestedReplies).toBe(false);

    await waitFor(() =>
      expect(result.current.capabilities.suggestedReplies).toBe(true),
    );

    act(() =>
      result.current.receive(
        {
          success: true,
          message: "ok",
          data: "Redis is an in-memory store.",
          status: "completed",
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Compare Redis and MongoDB" }],
          },
        },
        "sr-msg-1",
      ),
    );
    expect(result.current.messages.at(-1)?.suggestedReplies).toEqual({
      version: 1,
      replies: [{ text: "Compare Redis and MongoDB" }],
    });

    // Pending question or malformed suggestions are omitted without breaking message
    act(() =>
      result.current.receive(
        {
          success: true,
          message: "ok",
          data: "Clarify",
          status: "completed",
          interaction: {
            id: "q-sr",
            kind: "clarification",
            question: "Which option?",
            options: [{ id: "a", label: "A" }],
            allowCustomAnswer: true,
            status: "pending",
          },
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Should omit" }],
          },
        },
        "sr-msg-2",
      ),
    );
    expect(result.current.messages.at(-1)?.suggestedReplies).toBeUndefined();
  });
});
