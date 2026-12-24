import { afterEach, describe, expect, it, vi } from "vitest";
import { getAiReasoningEffort } from "../aiReasoning.js";

describe("AI_REASONING_EFFORT configuration", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns undefined when AI_REASONING_EFFORT is unset or blank", () => {
    vi.stubEnv("AI_REASONING_EFFORT", "");
    expect(getAiReasoningEffort()).toBeUndefined();

    vi.stubEnv("AI_REASONING_EFFORT", "   ");
    expect(getAiReasoningEffort()).toBeUndefined();
  });

  it("normalizes and accepts supported OpenAI reasoning effort values", () => {
    for (const effort of [
      "none",
      "minimal",
      "low",
      "medium",
      "high",
      "xhigh",
      "max",
    ] as const) {
      vi.stubEnv("AI_REASONING_EFFORT", ` ${effort.toUpperCase()} `);
      expect(getAiReasoningEffort()).toBe(effort);
    }
  });

  it("throws a clear validation error for unsupported values", () => {
    vi.stubEnv("AI_REASONING_EFFORT", "ultra");
    expect(() => getAiReasoningEffort()).toThrow(/AI_REASONING_EFFORT/);
  });
});
