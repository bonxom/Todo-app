import { afterEach, describe, expect, it, vi } from "vitest";
import { readContextConfig } from "../../../shared/config/aiContext.js";
import {
  estimateRequestTokens,
  estimateTextTokens,
  stage,
} from "../utils/contextTokens.js";

const CONTEXT_ENV_KEYS = [
  "AI_CONTEXT_WINDOW_TOKENS",
  "AI_CONTEXT_OUTPUT_RESERVE_TOKENS",
  "AI_CONTEXT_SUMMARY_RATIO",
  "AI_CONTEXT_SUMMARY_TARGET_RATIO",
  "AI_SUMMARY_MODEL",
  "AI_SUMMARY_CONTEXT_WINDOW_TOKENS",
  "AI_SUMMARY_MAX_OUTPUT_TOKENS",
  "AI_MODEL_NAME",
] as const;

const ORIGINAL_CONTEXT_ENV = Object.fromEntries(
  CONTEXT_ENV_KEYS.map((key) => [key, process.env[key]]),
);

const restoreContextEnv = () => {
  vi.unstubAllEnvs();
  for (const key of CONTEXT_ENV_KEYS) {
    const original = ORIGINAL_CONTEXT_ENV[key];
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
};

describe("context token sizing", () => {
  afterEach(() => {
    restoreContextEnv();
  });

  describe("stage", () => {
    it("selects the highest stage at exact default boundaries", () => {
      expect(
        [170399, 170400, 213000, 255600].map((n) => stage(n, 284000, 0.75)),
      ).toEqual(["full", "trim", "fold", "emergency"]);
    });

    it("keeps one token below each boundary in the lower stage", () => {
      expect(stage(0, 284000, 0.75)).toBe("full");
      expect(stage(170399, 284000, 0.75)).toBe("full");
      expect(stage(212999, 284000, 0.75)).toBe("trim");
      expect(stage(255599, 284000, 0.75)).toBe("fold");
    });

    it("respects a custom input size and ratio", () => {
      expect(stage(649, 1000, 0.65)).toBe("trim");
      expect(stage(650, 1000, 0.65)).toBe("fold");
      expect(stage(899, 1000, 0.65)).toBe("fold");
      expect(stage(900, 1000, 0.65)).toBe("emergency");
    });

    it("applies the ratio override only to the fold threshold", () => {
      expect(stage(599, 1000, 0.8)).toBe("full");
      expect(stage(600, 1000, 0.8)).toBe("trim");
      expect(stage(799, 1000, 0.8)).toBe("trim");
      expect(stage(800, 1000, 0.8)).toBe("fold");
      expect(stage(899, 1000, 0.8)).toBe("fold");
      expect(stage(900, 1000, 0.8)).toBe("emergency");
    });

    it("rejects non-finite inputs or ratios", () => {
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
        expect(() => stage(bad, 284000, 0.75)).toThrow();
        expect(() => stage(10, bad, 0.75)).toThrow();
        expect(() => stage(10, 284000, bad)).toThrow();
      }
    });
  });

  describe("estimateTextTokens", () => {
    it("returns zero for empty text", () => {
      expect(estimateTextTokens("")).toBe(0);
    });

    it("rounds UTF-8 bytes up once using 3.5 bytes per token", () => {
      expect(estimateTextTokens("a")).toBe(1);
      expect(estimateTextTokens("abc")).toBe(1);
      expect(estimateTextTokens("abcd")).toBe(2);
    });

    it("counts Vietnamese accents and emoji by their UTF-8 byte length", () => {
      expect(estimateTextTokens("xin chào")).toBe(3);
      expect(estimateTextTokens("🚀")).toBe(2);
      expect(estimateTextTokens("😀 café")).toBe(3);
    });
  });

  describe("estimateRequestTokens", () => {
    it("sums serialized message and tool bytes and rounds up once", () => {
      const messages = [
        { role: "user", content: 'a"b\n' },
        { role: "assistant", content: "xin chào 🚀" },
      ];
      const tools = [{ type: "function", function: { name: "x" } }];
      expect(estimateRequestTokens(messages, tools)).toBe(37);
    });

    it("includes JSON escaping overhead and multibyte content", () => {
      const plain = estimateTextTokens(
        JSON.stringify([{ content: "a".repeat(7) }]),
      );
      const escaped = estimateRequestTokens([{ content: '"'.repeat(7) }], []);
      expect(escaped).toBeGreaterThan(plain);
      expect(estimateRequestTokens([{ content: "🚀" }], [])).toBe(
        Math.ceil(
          (Buffer.byteLength(JSON.stringify([{ content: "🚀" }]), "utf8") +
            Buffer.byteLength(JSON.stringify([]), "utf8")) /
            3.5,
        ),
      );
    });

    it("handles empty messages and tools", () => {
      expect(estimateRequestTokens([], [])).toBe(
        Math.ceil(
          (Buffer.byteLength("[]", "utf8") + Buffer.byteLength("[]", "utf8")) /
            3.5,
        ),
      );
    });

    it("does not substitute an empty payload on serialization errors", () => {
      const cyclic: Record<string, unknown> = {};
      cyclic.self = cyclic;
      expect(() => estimateRequestTokens([cyclic], [])).toThrow();
    });
  });
});

describe("readContextConfig", () => {
  afterEach(() => {
    restoreContextEnv();
  });

  it("returns the default windows, reserves, ratios and summary settings", () => {
    vi.stubEnv("AI_MODEL_NAME", "main-model");
    expect(readContextConfig()).toEqual({
      windowTokens: 300000,
      outputReserve: 16000,
      input: 284000,
      summaryRatio: 0.75,
      targetRatio: 0.5,
      summaryModel: "main-model",
      summaryWindow: 128000,
      summaryOutput: 4000,
      summaryInput: 124000,
    });
  });

  it("applies valid overrides and trims the summary model", () => {
    vi.stubEnv("AI_CONTEXT_WINDOW_TOKENS", "100000");
    vi.stubEnv("AI_CONTEXT_OUTPUT_RESERVE_TOKENS", "8000");
    vi.stubEnv("AI_CONTEXT_SUMMARY_RATIO", "0.8");
    vi.stubEnv("AI_CONTEXT_SUMMARY_TARGET_RATIO", "0.4");
    vi.stubEnv("AI_SUMMARY_MODEL", "  summary-model  ");
    vi.stubEnv("AI_SUMMARY_CONTEXT_WINDOW_TOKENS", "64000");
    vi.stubEnv("AI_SUMMARY_MAX_OUTPUT_TOKENS", "2000");

    expect(readContextConfig()).toEqual({
      windowTokens: 100000,
      outputReserve: 8000,
      input: 92000,
      summaryRatio: 0.8,
      targetRatio: 0.4,
      summaryModel: "summary-model",
      summaryWindow: 64000,
      summaryOutput: 2000,
      summaryInput: 62000,
    });
  });

  it("uses a blank AI_SUMMARY_MODEL override as the active model", () => {
    vi.stubEnv("AI_MODEL_NAME", "active-model");
    vi.stubEnv("AI_SUMMARY_MODEL", "   ");
    expect(readContextConfig().summaryModel).toBe("active-model");
  });

  it("clamps the summary window to the main window for the same model", () => {
    vi.stubEnv("AI_MODEL_NAME", "shared-model");
    vi.stubEnv("AI_SUMMARY_MODEL", "shared-model");
    vi.stubEnv("AI_CONTEXT_WINDOW_TOKENS", "64000");
    vi.stubEnv("AI_CONTEXT_OUTPUT_RESERVE_TOKENS", "8000");
    vi.stubEnv("AI_SUMMARY_MAX_OUTPUT_TOKENS", "4000");

    const config = readContextConfig();
    expect(config.summaryWindow).toBe(64000);
    expect(config.summaryInput).toBe(60000);
  });

  it("keeps the independent summary window for a different summary model", () => {
    vi.stubEnv("AI_MODEL_NAME", "main-model");
    vi.stubEnv("AI_SUMMARY_MODEL", "summary-model");
    vi.stubEnv("AI_CONTEXT_WINDOW_TOKENS", "64000");
    vi.stubEnv("AI_CONTEXT_OUTPUT_RESERVE_TOKENS", "8000");
    vi.stubEnv("AI_SUMMARY_CONTEXT_WINDOW_TOKENS", "128000");
    vi.stubEnv("AI_SUMMARY_MAX_OUTPUT_TOKENS", "4000");

    const config = readContextConfig();
    expect(config.summaryWindow).toBe(128000);
    expect(config.summaryInput).toBe(124000);
  });

  it.each([
    ["AI_CONTEXT_WINDOW_TOKENS", "7999"],
    ["AI_CONTEXT_WINDOW_TOKENS", "abc"],
    ["AI_CONTEXT_WINDOW_TOKENS", "300000.5"],
    ["AI_CONTEXT_OUTPUT_RESERVE_TOKENS", "0"],
    ["AI_CONTEXT_OUTPUT_RESERVE_TOKENS", "-1"],
    ["AI_CONTEXT_OUTPUT_RESERVE_TOKENS", "300000"],
    ["AI_CONTEXT_SUMMARY_RATIO", "0.6"],
    ["AI_CONTEXT_SUMMARY_RATIO", "0.9"],
    ["AI_CONTEXT_SUMMARY_RATIO", "NaN"],
    ["AI_CONTEXT_SUMMARY_TARGET_RATIO", "0"],
    ["AI_CONTEXT_SUMMARY_TARGET_RATIO", "0.6"],
    ["AI_CONTEXT_SUMMARY_TARGET_RATIO", "Infinity"],
    ["AI_SUMMARY_CONTEXT_WINDOW_TOKENS", "7999"],
    ["AI_SUMMARY_MAX_OUTPUT_TOKENS", "0"],
    ["AI_SUMMARY_MAX_OUTPUT_TOKENS", "128000"],
  ])("rejects invalid %s=%s", (key, value) => {
    vi.stubEnv(key, value);
    expect(() => readContextConfig()).toThrow(new RegExp(key));
  });

  it("rejects a reserve that is not strictly below the window and ratio order violations", () => {
    vi.stubEnv("AI_CONTEXT_WINDOW_TOKENS", "8000");
    vi.stubEnv("AI_CONTEXT_OUTPUT_RESERVE_TOKENS", "8000");
    expect(() => readContextConfig()).toThrow(
      /AI_CONTEXT_OUTPUT_RESERVE_TOKENS/,
    );

    restoreContextEnv();
    vi.stubEnv("AI_CONTEXT_SUMMARY_RATIO", "0.7");
    vi.stubEnv("AI_CONTEXT_SUMMARY_TARGET_RATIO", "0.7");
    expect(() => readContextConfig()).toThrow(
      /AI_CONTEXT_SUMMARY_TARGET_RATIO|AI_CONTEXT_SUMMARY_RATIO/,
    );

    restoreContextEnv();
    vi.stubEnv("AI_CONTEXT_SUMMARY_RATIO", "0.6");
    vi.stubEnv("AI_CONTEXT_SUMMARY_TARGET_RATIO", "0.61");
    expect(() => readContextConfig()).toThrow(
      /AI_CONTEXT_SUMMARY_TARGET_RATIO|AI_CONTEXT_SUMMARY_RATIO/,
    );
  });
});
