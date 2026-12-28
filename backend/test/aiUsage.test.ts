import { afterEach, beforeEach, describe, it, vi, expect } from "vitest";
import {
  configureUsageWriter,
  type UsageStart,
  type UsageFinish,
} from "../src/shared/libs/usagePort.js";
import {
  createUsageGroup,
  measureCompletion,
} from "../src/shared/libs/aiUsage.js";
import { aiService } from "../src/modules/chat/agent/services/aiService.js";
import { categoryQueries } from "../src/modules/categories/index.js";

const owner = "507f1f77bcf86cd799439011";
const other = "507f1f77bcf86cd799439012";
const http = vi.fn<typeof fetch>();
const starts: UsageStart[] = [];
const results: UsageFinish[] = [];
const response = (usage?: unknown) =>
  Response.json({
    model: "untrusted-provider-name",
    choices: [
      { message: { content: "confidential reply" }, finish_reason: "stop" },
    ],
    usage,
  });

beforeEach(() => {
  vi.stubEnv("AI_API_KEY", "private-key");
  vi.stubEnv("AI_BASE_URL", "https://example.invalid/v1");
  vi.stubEnv("AI_MODEL_NAME", "model-v1");
  vi.stubGlobal("fetch", http);
  starts.length = 0;
  results.length = 0;
  configureUsageWriter({
    async start(event) {
      starts.push(event);
    },
    async finish(event) {
      results.push(event);
    },
  });
});
afterEach(() => {
  http.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("provider accounting", () => {
  it("tracks automatic SDK retries as distinct attempts but one direct chat turn", async () => {
    http
      .mockResolvedValueOnce(
        new Response("secret provider error", {
          status: 429,
          headers: { "retry-after-ms": "1" },
        }),
      )
      .mockResolvedValueOnce(
        response({ prompt_tokens: 0, completion_tokens: 17 }),
      );
    await expect(aiService.chatResponse("private prompt", owner)).resolves.toBe(
      "confidential reply",
    );
    expect(http).toHaveBeenCalledTimes(2);
    expect(starts).toHaveLength(2);
    expect(new Set(starts.map((s) => s.groupId)).size).toBe(1);
    expect(new Set(starts.map((s) => s.attemptId)).size).toBe(2);
    expect(starts[0]).toMatchObject({
      ownerId: owner,
      feature: "chat",
      model: "model-v1",
    });
    expect(results).toMatchObject([
      { outcome: "error", attemptId: starts[0].attemptId, inputTokens: null },
      {
        outcome: "success",
        attemptId: starts[1].attemptId,
        inputTokens: 0,
        outputTokens: 17,
      },
    ]);
    expect(JSON.stringify([starts, results])).not.toMatch(
      /secret|private|confidential|untrusted/,
    );
  });
  it("isolates owners, rejects invalid counts and never assumes missing usage is zero", async () => {
    http
      .mockResolvedValueOnce(
        response({ prompt_tokens: -2, completion_tokens: 1.5 }),
      )
      .mockResolvedValueOnce(response());
    await Promise.all([
      aiService.chatResponse("one", owner),
      aiService.chatResponse("two", other),
    ]);
    expect(starts.map((s) => s.ownerId).sort()).toEqual([owner, other]);
    expect(starts[0].groupId).not.toBe(starts[1].groupId);
    expect(results).toHaveLength(2);
    for (const result of results)
      expect(result).toMatchObject({ inputTokens: null, outputTokens: null });
  });
  it("separates provider success from task validation and projects a safe model alias", async () => {
    vi.stubEnv("AI_MODEL_NAME", "https://private.example/foo");
    vi.spyOn(categoryQueries, "findByUserId").mockResolvedValue([]);
    http.mockResolvedValueOnce(response({ prompt_tokens: 4 }));
    await expect(
      aiService.generateTasks("private prompt", owner),
    ).rejects.toThrow();
    expect(starts).toMatchObject([
      { feature: "generate_tasks", model: "unknown", ownerId: owner },
    ]);
    expect(results).toMatchObject([
      { outcome: "success", inputTokens: 4, outputTokens: null },
    ]);
  });
  it("counts no dispatch for local failure and preserves original error", async () => {
    const error = new Error("local failure");
    await expect(
      measureCompletion(
        { group: createUsageGroup(owner), model: "test", feature: "chat" },
        async () => {
          throw error;
        },
      ),
    ).rejects.toBe(error);
    expect(starts).toHaveLength(0);
  });
  it("does not change replies or log sensitive errors if storage fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    configureUsageWriter({
      async start() {
        throw new Error("secret");
      },
      finish: vi.fn(),
    });
    http.mockResolvedValueOnce(response());
    await expect(aiService.chatResponse("text", owner)).resolves.toBe(
      "confidential reply",
    );
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("secret");
  });
});
