import mongoose from "mongoose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const completion = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/libs/aiClient.js", () => ({
  getAiClient: () => ({ chat: { completions: { create: completion } } }),
}));
vi.mock("../../../shared/config/env.js", () => ({
  getAiModel: () => "test-model",
}));
vi.mock("../../users/index.js", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    assertCurrentSession: vi.fn().mockResolvedValue(undefined),
  };
});
import { agentService } from "../agent/services/agentService.js";
import { taskCommandService } from "../../tasks/index.js";
import { taskService } from "../../tasks/index.js";
import { categoryService } from "../../categories/index.js";
import { projectService } from "../../projects/index.js";
import { personalSkillService } from "../../skills/index.js";
import type { McpContext } from "../../mcp/index.js";
const taskId = "0123456789abcdef01234567";
const dto = {
  id: taskId,
  title: "New",
  description: null,
  status: "pending" as const,
  priority: "High" as const,
  categoryId: null,
  projectId: null,
  startDate: null,
  dueDate: null,
  completedAt: null,
  createdAt: "2026-11-29T00:00:00.000Z",
  updatedAt: "2026-11-29T00:00:00.000Z",
};
const context = {
  user: {
    _id: new mongoose.Types.ObjectId(),
    role: "USER",
    status: "ACTIVE",
    sessionVersion: 0,
  },
  requestId: "workspace-test",
  scopes: ["tasks:write"],
} as unknown as McpContext;
const toolCall = {
  id: "change-priority",
  type: "function",
  function: {
    name: "orbit_update_task",
    arguments: JSON.stringify({
      taskId,
      changes: { priority: "High" },
      idempotencyKey: "priority-test-key-123",
    }),
  },
};
describe("workspace mode policy", () => {
  beforeEach(() => {
    vi.stubEnv("A2UI_COMPOSITION_ENABLED", "true");
    vi.stubEnv("A2UI_INTERACTIVE_ENABLED", "true");
    vi.spyOn(personalSkillService, "getEnabledSnapshot").mockResolvedValue([]);
    vi.spyOn(projectService, "getAll").mockResolvedValue([]);
    vi.spyOn(categoryService, "getAll").mockResolvedValue([]);
    vi.spyOn(taskService, "getReadableById").mockResolvedValue({
      _id: taskId,
    } as never);
    completion.mockResolvedValueOnce({
      choices: [
        {
          message: { role: "assistant", content: null, tool_calls: [toolCall] },
        },
      ],
    });
    completion.mockResolvedValueOnce({
      choices: [{ message: { role: "assistant", content: "Done" } }],
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    completion.mockReset();
  });
  it("Ask previews an explicit task update without executing the command", async () => {
    const write = vi
      .spyOn(taskCommandService, "update")
      .mockResolvedValue({ task: dto });
    const result = await agentService.chatWithMcp(
      "Set task priority High",
      context,
      { mode: "ask" },
    );
    expect(write).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      interactiveSurface: {
        catalogId: "urn:orbit:a2ui:workspace:v1",
        spec: {
          workspace: {
            resource: "changes",
            commands: [
              { action: "task.update", changes: { priority: "High" } },
            ],
          },
        },
      },
    });
  });
  it("Auto executes the same clear update directly", async () => {
    const write = vi
      .spyOn(taskCommandService, "update")
      .mockResolvedValue({ task: dto });
    await agentService.chatWithMcp("Set task priority High", context, {
      mode: "auto",
    });
    expect(write).toHaveBeenCalledOnce();
  });
  it("prioritizes clarification over a write emitted in the same provider batch", async () => {
    completion.mockReset();
    completion.mockResolvedValueOnce({
      choices: [
        {
          message: {
            role: "assistant",
            content: null,
            tool_calls: [
              toolCall,
              {
                id: "clarify",
                type: "function",
                function: {
                  name: "grill_user",
                  arguments: JSON.stringify({
                    question: "Which task?",
                    options: [
                      { id: "first", label: "First" },
                      { id: "second", label: "Second" },
                    ],
                    allowCustomAnswer: true,
                  }),
                },
              },
            ],
          },
        },
      ],
    });
    const write = vi
      .spyOn(taskCommandService, "update")
      .mockResolvedValue({ task: dto });
    const result = await agentService.chatWithMcp(
      "Change its priority",
      context,
      { mode: "auto" },
    );
    expect(write).not.toHaveBeenCalled();
    expect(result).toMatchObject({ interaction: { question: "Which task?" } });
  });
});
