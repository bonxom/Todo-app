import { describe, expect, it, vi } from "vitest";
import {
  configureA2uiChatPort,
  getA2uiChatPort,
  type A2uiChatPort,
} from "../a2ui.ports.js";

describe("A2uiChatPort", () => {
  it("stores and returns the configured chat port", () => {
    const port = {
      getConversation: vi.fn(),
      findActiveTurn: vi.fn(),
      findTurnByProposal: vi.fn(),
      findReplySurface: vi.fn(),
      persistWorkspaceView: vi.fn(),
      claimProposalContinuation: vi.fn(),
      startProposalContinuation: vi.fn(),
      getRunSnapshot: vi.fn(),
    } satisfies A2uiChatPort;

    configureA2uiChatPort(port);
    expect(getA2uiChatPort()).toBe(port);
  });
});
