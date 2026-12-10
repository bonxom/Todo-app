import { afterEach, describe, expect, it, vi } from "vitest";
import { isSuggestedRepliesEnabled } from "../../config/suggestedReplies.js";
import { parseSuggestRepliesInput } from "../../validations/suggestedReplyValidation.js";
import {
  publicSuggestedReplies,
  suggestedReplyPublication,
  suggestRepliesTool,
} from "../agentSuggestedReplyService.js";
import { UI_COMPOSITION_CATALOG_ID } from "../../types/A2UI/IUiSurface.js";
import { UI_INTERACTIVE_CATALOG_ID } from "../../types/A2UI/IUiAction.js";
import { UI_INTERACTIVE_V2_CATALOG_ID } from "../../types/A2UI/IUiForm.js";
import { UI_WORKSPACE_CATALOG_ID } from "../../validations/A2UI/workspaceUiValidation.js";

describe("suggested reply config, validation, tool, and publication policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    { label: "disabled", flag: "false", turn: {}, reason: "disabled" },
    {
      label: "incomplete",
      turn: { status: "failed" as const },
      reason: "incomplete",
    },
    { label: "proposal", turn: { proposalId: "proposal" }, reason: "proposal" },
    {
      label: "clarification",
      envelope: { interaction: {} },
      reason: "clarification",
    },
    {
      label: "editable UI",
      envelope: { surface: { a2ui: { catalogId: UI_WORKSPACE_CATALOG_ID } } },
      reason: "editable_ui",
    },
    { label: "empty answer", turn: { response: "" }, reason: "empty_answer" },
    {
      label: "invalid metadata",
      turn: {
        suggestedReplies: {
          version: 1 as const,
          replies: [{ text: "Bad\nline" }],
        },
      },
      reason: "invalid_metadata",
    },
    {
      label: "no candidate",
      turn: { suggestedReplies: null },
      reason: "no_candidate",
    },
  ])(
    "explains $label suppression without returning candidate text",
    ({ flag, turn, envelope, reason }) => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", flag ?? "true");
      expect(
        suggestedReplyPublication(
          {
            status: "completed",
            response: "Answer",
            suggestedReplies: {
              version: 1,
              replies: [{ text: "Private wording" }],
            },
            ...turn,
          },
          envelope,
        ),
      ).toEqual({ suppressionReason: reason });
    },
  );

  it("defaults CHAT_SUGGESTED_REPLIES_ENABLED to true with explicit opt-out", () => {
    vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", undefined);
    expect(isSuggestedRepliesEnabled()).toBe(true);
    vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "false");
    expect(isSuggestedRepliesEnabled()).toBe(false);
    vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "1");
    expect(isSuggestedRepliesEnabled()).toBe(false);
    vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
    expect(isSuggestedRepliesEnabled()).toBe(true);
  });

  it("keeps exact trimmed visible text and rejects normalization-equivalent duplicates", () => {
    expect(
      parseSuggestRepliesInput({
        replies: [{ text: "  Compare Redis and MongoDB  " }],
      }),
    ).toEqual({
      version: 1,
      replies: [{ text: "Compare Redis and MongoDB" }],
    });

    expect(() =>
      parseSuggestRepliesInput({
        replies: [{ text: "Compare Redis" }, { text: " compare   redis " }],
      }),
    ).toThrow();

    // NFKC equivalence: fullwidth 'Ｒedis' vs ASCII 'redis'
    expect(() =>
      parseSuggestRepliesInput({
        replies: [{ text: "\uFF32edis caching" }, { text: "redis caching" }],
      }),
    ).toThrow();
  });

  it.each([
    { label: "empty array", input: { replies: [] } },
    {
      label: "five entries",
      input: {
        replies: [
          { text: "One" },
          { text: "Two" },
          { text: "Three" },
          { text: "Four" },
          { text: "Five" },
        ],
      },
    },
    { label: "empty text", input: { replies: [{ text: "" }] } },
    { label: "whitespace-only text", input: { replies: [{ text: "   " }] } },
    {
      label: "201 characters after trim",
      input: { replies: [{ text: "a".repeat(201) }] },
    },
    { label: "non-string text", input: { replies: [{ text: 123 }] } },
    {
      label: "extra top-level key",
      input: { replies: [{ text: "Compare" }], hiddenPrompt: "x" },
    },
    {
      label: "extra item key",
      input: { replies: [{ text: "Compare", payload: "secret" }] },
    },
    {
      label: "newline in middle",
      input: { replies: [{ text: "Line one\nLine two" }] },
    },
    {
      label: "trailing newline before trim",
      input: { replies: [{ text: "Hello\n" }] },
    },
    {
      label: "leading carriage return before trim",
      input: { replies: [{ text: "\rHello" }] },
    },
    {
      label: "tab character",
      input: { replies: [{ text: "Tab\there" }] },
    },
    {
      label: "C0 control char",
      input: { replies: [{ text: "Null\u0000byte" }] },
    },
    {
      label: "C1 control char",
      input: { replies: [{ text: "Next\u0085line" }] },
    },
    {
      label: "Unicode line separator",
      input: { replies: [{ text: "Line\u2028sep" }] },
    },
    {
      label: "Unicode paragraph separator",
      input: { replies: [{ text: "Para\u2029sep" }] },
    },
  ])("rejects invalid input: $label", ({ input }) => {
    expect(() => parseSuggestRepliesInput(input)).toThrow();
  });

  it("accepts exact 200-character trimmed boundary and 4 distinct replies", () => {
    const exact200 = `  ${"x".repeat(200)}  `;
    const parsed = parseSuggestRepliesInput({
      replies: [
        { text: exact200 },
        { text: "So sánh Redis và MongoDB" },
        { text: "Cho tôi ví dụ thực tế" },
        { text: "Tạo công việc từ kế hoạch trên" },
      ],
    });
    expect(parsed.replies).toHaveLength(4);
    expect(parsed.replies[0].text).toHaveLength(200);
  });

  it("defines the internal suggest_replies tool with strict schema and user-perspective guidance", () => {
    expect(suggestRepliesTool.type).toBe("function");
    if (suggestRepliesTool.type !== "function") {
      throw new Error("Expected function tool definition");
    }
    expect(suggestRepliesTool.function.name).toBe("suggest_replies");
    expect(suggestRepliesTool.function.description).toMatch(/user/i);
    expect(suggestRepliesTool.function.parameters).toMatchObject({
      type: "object",
      additionalProperties: false,
      required: ["replies"],
    });
  });

  describe("publicSuggestedReplies publication policy", () => {
    const validSuggestions = {
      version: 1 as const,
      replies: [{ text: "Compare Redis and MongoDB" }],
    };

    it("publishes on completed useful answer when flag is enabled (independent of A2UI/block flags)", () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      vi.stubEnv("A2UI_COMPOSITION_ENABLED", "false");
      vi.stubEnv("CHAT_BLOCK_MESSAGES_ENABLED", "false");

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Redis is an in-memory store.",
          suggestedReplies: validSuggestions,
        }),
      ).toEqual(validSuggestions);
    });

    it("omits when flag is disabled", () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "false");
      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Redis is an in-memory store.",
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();
    });

    it.each([
      "processing",
      "stopping",
      "awaiting_user",
      "failed",
      "cancelled",
      "timed_out",
      "interrupted",
    ] as const)("omits when status is %s", (status) => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");
      expect(
        publicSuggestedReplies({
          status,
          response: "Partial or final text",
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();
    });

    it("omits on empty answer, pending question, explicit proposal, workspace preview, or editable form", () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "   ",
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Which task?",
          interactions: [
            {
              id: "q1",
              kind: "clarification",
              question: "Which task?",
              options: [{ id: "a", label: "A" }],
              allowCustomAnswer: true,
              status: "pending",
              toolCallId: "tc-1",
            },
          ],
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Draft proposal",
          intent: "task_proposal",
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Draft proposal",
          proposalId: "prop-1",
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Continuation",
          proposalResolution: {
            proposalId: "prop-1",
            sourceTurnId: "t-0",
            toolCallId: "c-0",
            status: "created",
            createdTasks: [],
          },
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Preview",
          uiSurface: {
            catalogId: UI_WORKSPACE_CATALOG_ID,
            surfaceId: "11111111-1111-4111-8111-111111111111",
            spec: {
              fallbackText: "Preview",
              components: [],
              displayData: {},
              workspace: {
                resource: "changes",
                title: "Preview",
                rows: [],
                projects: [],
                categories: [],
                state: "ready",
              },
            },
          },
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Edit form",
          uiSurface: {
            catalogId: UI_INTERACTIVE_V2_CATALOG_ID,
            surfaceId: "11111111-1111-4111-8111-111111111111",
            spec: {
              fallbackText: "Edit form",
              components: [],
              displayData: {},
              forms: {},
              actions: {},
            },
            actionBindings: [],
          },
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Proposal block",
          reply: {
            version: 1,
            blocks: [
              {
                id: "b1",
                kind: "ui",
                proposalId: "prop-2",
                surface: {
                  catalogId: UI_COMPOSITION_CATALOG_ID,
                  surfaceId: "11111111-1111-4111-8111-111111111111",
                  spec: {
                    fallbackText: "Proposal",
                    components: [{ id: "root", component: "TaskProposalForm" }],
                    displayData: {},
                  },
                },
              },
            ],
          },
          suggestedReplies: validSuggestions,
        }),
      ).toBeUndefined();
    });

    it("allows publication for eligible read-only UI and simple non-editable interactive UI", () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "",
          uiSurface: {
            catalogId: UI_COMPOSITION_CATALOG_ID,
            surfaceId: "11111111-1111-4111-8111-111111111111",
            spec: {
              fallbackText: "Study summary",
              components: [
                {
                  id: "root",
                  component: "Text",
                  value: { literal: "Study summary" },
                  emphasis: "normal",
                },
              ],
              displayData: {},
            },
          },
          suggestedReplies: validSuggestions,
        }),
      ).toEqual(validSuggestions);

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Task row",
          uiSurface: {
            catalogId: UI_INTERACTIVE_CATALOG_ID,
            surfaceId: "11111111-1111-4111-8111-111111111111",
            spec: {
              fallbackText: "Task row",
              components: [],
              displayData: {},
              actions: {},
            },
            actionBindings: [],
          },
          suggestedReplies: validSuggestions,
        }),
      ).toEqual(validSuggestions);
    });

    it("omits legacy absence and malformed stored metadata without throwing", () => {
      vi.stubEnv("CHAT_SUGGESTED_REPLIES_ENABLED", "true");

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Legacy answer",
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Answer with corrupt metadata",
          suggestedReplies: {
            version: 1,
            replies: [{ text: "Bad\nline" }],
          },
        }),
      ).toBeUndefined();

      expect(
        publicSuggestedReplies({
          status: "completed",
          response: "Answer with empty replies",
          suggestedReplies: {
            version: 1,
            replies: [],
          },
        }),
      ).toBeUndefined();
    });
  });
});
